//! Announce one existing Tailscale listener on one LAN through Windows DNS-SD.
//! No additional socket, LAN caption service, persistent name or pairing material.
use super::{network, Hub, Shared, Status};
use serde::Serialize;
use std::{
    ffi::c_void,
    net::{Ipv4Addr, SocketAddrV4},
    ptr,
    sync::Weak,
    time::Duration,
};
use tokio::sync::oneshot;
use windows_sys::Win32::{Foundation::DNS_REQUEST_PENDING, NetworkManagement::Dns::*};

const ERROR: &str = "Nearby discovery is unavailable. Enter the phone address in Miteiru instead.";
const LIFETIME: Duration = Duration::from_secs(120);

#[derive(Default, Clone, Copy, PartialEq, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub(super) enum State {
    #[default]
    Off,
    Starting,
    Visible,
    Unavailable,
}

#[derive(Debug)]
struct Record {
    name: String,
    host: String,
    ip: Ipv4Addr,
    port: u16,
}

impl Record {
    fn new(address: SocketAddrV4) -> Option<Self> {
        if !network::is_tailnet(*address.ip()) || address.port() < 1024 {
            return None;
        }
        let mut bytes = [0; 6];
        getrandom::fill(&mut bytes).ok()?;
        let nonce: String = bytes.iter().map(|b| format!("{b:02x}")).collect();
        let label = format!("Miteiru-{nonce}");
        Some(Self {
            name: format!("{label}._miteiru-cap._tcp.local"),
            host: format!("{label}.local"),
            ip: *address.ip(),
            port: address.port(),
        })
    }

    fn instance(&self) -> Option<Instance> {
        let wide = |s: &str| s.encode_utf16().chain(Some(0)).collect::<Vec<_>>();
        let name = wide(&self.name);
        let host = wide(&self.host);
        let ip = u32::from_ne_bytes(self.ip.octets());
        let keys = [wide("v"), wide("ip"), wide("port")];
        let values = [wide("1"), wide(&self.ip.to_string()), wide(&self.port.to_string())];
        // DNSAPI makes its own copy. Never pass the computer name, pairing
        // grant, code, session identifier, transcript or local profile here.
        let raw = unsafe {
            DnsServiceConstructInstance(
                name.as_ptr(),
                host.as_ptr(),
                &ip,
                ptr::null(),
                self.port,
                0,
                0,
                3,
                keys.each_ref().map(|s| s.as_ptr()).as_ptr(),
                values.each_ref().map(|s| s.as_ptr()).as_ptr(),
            )
        };
        (!raw.is_null()).then(|| Instance(raw))
    }
}

struct Instance(*mut DNS_SERVICE_INSTANCE);
impl Drop for Instance {
    fn drop(&mut self) {
        unsafe { DnsServiceFreeInstance(self.0) }
    }
}

// Keep the instance and request at fixed addresses until the corresponding
// DNSAPI callback. Only the owner of the box can access them between calls.
struct Registration {
    instance: Instance,
    request: DNS_SERVICE_REGISTER_REQUEST,
    ready: Option<oneshot::Sender<Lease>>,
}
struct Lease(Option<Box<Registration>>);
// A lease exclusively owns its DNSAPI allocation. It can be withdrawn on any
// thread. It is never shared or accessed concurrently with a pending call.
unsafe impl Send for Lease {}

impl Drop for Lease {
    fn drop(&mut self) {
        if let Some(registration) = self.0.take() {
            submit(registration, false);
        }
    }
}

fn submit(mut registration: Box<Registration>, register: bool) {
    registration.request.pServiceInstance = registration.instance.0;
    let raw = Box::into_raw(registration);
    // DNS_REQUEST_PENDING transfers ownership to one completion. For any
    // synchronous failure there will be no callback to reclaim the box.
    unsafe {
        (*raw).request.pQueryContext = raw.cast();
        let request = ptr::addr_of!((*raw).request);
        let result = if register {
            DnsServiceRegister(request, ptr::null_mut())
        } else {
            DnsServiceDeRegister(request, ptr::null_mut())
        };
        if result != DNS_REQUEST_PENDING as u32 {
            drop(Box::from_raw(raw));
        }
    }
}

unsafe extern "system" fn completed(status: u32, context: *const c_void, result: *const DNS_SERVICE_INSTANCE) {
    let mut registration = unsafe { Box::from_raw(context.cast_mut().cast::<Registration>()) };
    if !result.is_null() && result != registration.instance.0 {
        // The completion's copy contains the actual registered name.
        registration.instance = Instance(result.cast_mut());
    }
    if let Some(ready) = registration.ready.take() {
        if status == 0 {
            // If the user already stopped, send returns the lease and its drop
            // withdraws the late registration immediately.
            let _ = ready.send(Lease(Some(registration)));
        }
    }
}

fn register(record: Record, index: u32) -> Option<oneshot::Receiver<Lease>> {
    if index == 0 {
        return None;
    }
    let (ready, result) = oneshot::channel();
    let registration = Box::new(Registration {
        instance: record.instance()?,
        request: DNS_SERVICE_REGISTER_REQUEST {
            Version: DNS_QUERY_REQUEST_VERSION1,
            InterfaceIndex: index,
            pRegisterCompletionCallback: Some(completed),
            ..Default::default()
        },
        ready: Some(ready),
    });
    submit(registration, true);
    Some(result)
}

type Owner = Weak<std::sync::Mutex<Hub>>;

fn update(owner: &Owner, generation: u64, state: State) {
    if let Some(hub) = owner.upgrade() {
        let mut hub = hub.lock().unwrap();
        if hub.discovery_generation == generation && hub.discovery_stop.is_some() {
            if state != State::Visible {
                hub.discovery_stop = None;
            }
            hub.status.discovery = state;
            hub.changed();
        }
    }
}

async fn announce(
    owner: Owner,
    generation: u64,
    stop: impl std::future::Future<Output = Result<(), oneshot::error::RecvError>>,
    ready: oneshot::Receiver<Lease>,
    change: impl std::future::Future<Output = ()>,
    lifetime: Duration,
) {
    let result = tokio::select! {
        biased;
        _ = stop => return,
        _ = change => State::Off,
        _ = tokio::time::sleep(lifetime) => State::Off,
        result = async {
            let Ok(Ok(_lease)) = tokio::time::timeout(Duration::from_secs(10), ready).await else {
                return State::Unavailable;
            };
            update(&owner, generation, State::Visible);
            std::future::pending::<State>().await
        } => result,
    };
    update(&owner, generation, result);
}

impl Hub {
    pub(super) fn hide(&mut self) {
        self.discovery_stop = None;
        self.status.discovery = State::Off;
    }

    fn start_discovery(&mut self) -> (u64, oneshot::Receiver<()>) {
        let (stop, stopped) = oneshot::channel();
        self.discovery_generation += 1;
        self.discovery_stop = Some(stop);
        self.status.discovery = State::Starting;
        self.changed();
        (self.discovery_generation, stopped)
    }
}

pub(super) fn set(shared: &Shared, session: &str, enabled: bool) -> Result<Status, &'static str> {
    let mut hub = shared.lock().unwrap();
    if !hub.status.active || hub.status.session_id.as_deref() != Some(session) {
        return Err("Sharing changed. Reopen Share to check the current session.");
    }
    if !enabled {
        hub.hide();
        hub.changed();
        return Ok(hub.status.clone());
    }
    if hub.discovery_stop.is_some() {
        return Err("Nearby discovery has already started.");
    }
    let address = hub
        .status
        .phone_url
        .as_deref()
        .and_then(|url| {
            url.strip_prefix("http://")?
                .strip_suffix("/viewer")?
                .parse::<SocketAddrV4>()
                .ok()
        })
        .filter(|addr| Some(*addr.ip()) == hub.status.tailscale_ip)
        .ok_or(ERROR)?;
    let record = Record::new(address).ok_or(ERROR)?;
    let (generation, stop) = hub.start_discovery();
    let owner = std::sync::Arc::downgrade(shared);
    let change = network::network_change();
    // Enumerate and start registration away from the caption mutex. A stop
    // during enumeration must not start a later advertisement.
    tokio::spawn(async move {
        let Some(index) = network::discovery_interface() else {
            update(&owner, generation, State::Unavailable);
            return;
        };
        tokio::pin!(change, stop);
        tokio::select! {
            biased;
            _ = &mut stop => return,
            _ = &mut change => return update(&owner, generation, State::Off),
            _ = std::future::ready(()) => {}
        }
        let Some(ready) = register(record, index) else {
            update(&owner, generation, State::Unavailable);
            return;
        };
        announce(owner, generation, stop, ready, change, LIFETIME).await;
    });
    Ok(hub.status.clone())
}

/// Exercise the same Windows instance construction, never registration or multicast.
pub(super) fn diagnostic() -> bool {
    let Some(record) = Record::new(SocketAddrV4::new(Ipv4Addr::new(100, 65, 2, 1), 51234)) else {
        return false;
    };
    let Some(instance) = record.instance() else {
        return false;
    };
    let raw = unsafe { &*instance.0 };
    if raw.wPort != 51234 || raw.dwPropertyCount != 3 || raw.keys.is_null() || raw.values.is_null() {
        return false;
    }
    // Verify the actual DNSAPI material, including the TXT fields consumed by iOS.
    let matches = |value: *const u16, expected: &str| {
        !value.is_null()
            && expected
                .encode_utf16()
                .chain(Some(0))
                .enumerate()
                .all(|(i, unit)| unsafe { *value.add(i) } == unit)
    };
    record.name.ends_with("._miteiru-cap._tcp.local")
        && matches(raw.pszInstanceName, &record.name)
        && [("v", "1"), ("ip", "100.65.2.1"), ("port", "51234")]
            .iter()
            .enumerate()
            .all(|(i, (key, value))| unsafe { matches(*raw.keys.add(i), key) && matches(*raw.values.add(i), value) })
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::sync::Arc;

    #[test]
    fn only_the_selected_tailnet_address_and_dynamic_port_can_be_announced() {
        assert!(diagnostic());
        for bad in ["127.0.0.1:51234", "192.168.0.1:51234", "0.0.0.0:0", "100.64.1.2:80"] {
            assert!(Record::new(bad.parse().unwrap()).is_none());
        }
        let record = Record::new("100.65.2.1:51234".parse().unwrap()).unwrap();
        assert!(register(record, 0).is_none());
    }

    #[tokio::test]
    async fn timeout_and_hide_discard_late_registrations() {
        let share = super::super::Share::default();
        let status = share.start_on(None, Default::default(), 0).unwrap();
        let hub = share.hub().unwrap();
        for hide in [false, true] {
            let (generation, stop) = hub.lock().unwrap().start_discovery();
            let (sent, ready) = oneshot::channel();
            if hide {
                set(&hub, status.session_id.as_deref().unwrap(), false).unwrap();
            }
            announce(
                Arc::downgrade(&hub),
                generation,
                stop,
                ready,
                std::future::pending(),
                Duration::ZERO,
            )
            .await;
            assert!(sent.send(Lease(None)).is_err());
            assert_eq!(share.status().discovery, State::Off);
            assert!(share.status().active);
        }
        share.stop().unwrap().await.unwrap();
    }

    #[tokio::test]
    async fn discovery_is_opt_in_session_bound_and_cannot_outlive_sharing() {
        let share = super::super::Share::default();
        let status = share.start_on(None, Default::default(), 0).unwrap();
        let hub = share.hub().unwrap();
        assert!(set(&hub, "stale", true).is_err());
        assert!(set(&hub, status.session_id.as_deref().unwrap(), true).is_err());
        assert_eq!(share.status().discovery, State::Off);
        let (generation, stop) = hub.lock().unwrap().start_discovery();
        let (sent, ready) = oneshot::channel();
        sent.send(Lease(None)).ok().unwrap();
        let (network, change) = oneshot::channel();
        let task = tokio::spawn(announce(
            Arc::downgrade(&hub),
            generation,
            stop,
            ready,
            async {
                let _ = change.await;
            },
            LIFETIME,
        ));
        tokio::task::yield_now().await;
        assert_eq!(share.status().discovery, State::Visible);
        network.send(()).unwrap();
        task.await.unwrap();
        assert_eq!(share.status().discovery, State::Off);
        let (generation, _stop) = hub.lock().unwrap().start_discovery();
        share.revoke().unwrap();
        update(&Arc::downgrade(&hub), generation, State::Visible);
        assert_eq!(share.status().discovery, State::Off);
        let (_, stopped) = hub.lock().unwrap().start_discovery();
        share.stop().unwrap().await.unwrap();
        assert!(stopped.await.is_err());
        assert_eq!(share.status().discovery, State::Off);
    }
}
