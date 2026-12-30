//! Do not infer Tailscale from a CGNAT address alone. Pin the selected active
//! interface's LUID and fail closed on change, including a loss followed by a
//! quick re-add. No system configuration changes, subprocesses or polling.
use socket2::{Domain, Protocol, Socket, Type};
use std::{ffi::c_void, net::Ipv4Addr, os::windows::io::AsRawSocket, ptr, sync::LazyLock};
use tokio::{net::TcpListener, sync::broadcast};
use windows_sys::Win32::{
    NetworkManagement::{
        IpHelper::*,
        Ndis::{IfOperStatusUp, NET_IF_ADMIN_STATUS_UP},
    },
    Networking::WinSock::{setsockopt, IpDadStatePreferred, AF_INET, SOL_SOCKET, SO_EXCLUSIVEADDRUSE},
};

pub(super) const UNAVAILABLE: &str = "The selected Tailscale address is unavailable.";

#[derive(Clone, Copy, PartialEq, Eq)]
pub(super) struct Interface {
    pub ip: Ipv4Addr,
    luid: u64,
}

pub(super) fn is_tailnet(ip: Ipv4Addr) -> bool {
    matches!(ip.octets(), [100, 64..=127, _, _])
}

fn matches_name(wide: &[u16], name: &str) -> bool {
    wide.iter().copied().take_while(|v| *v != 0).eq(name.encode_utf16())
}

fn is_tailscale(adapter: &MIB_IF_ROW2) -> bool {
    adapter.OperStatus == IfOperStatusUp
        && adapter.AdminStatus == NET_IF_ADMIN_STATUS_UP
        && matches_name(&adapter.Alias, "Tailscale")
        && matches_name(&adapter.Description, "Tailscale Tunnel")
}

fn ipv4(row: &MIB_UNICASTIPADDRESS_ROW) -> Ipv4Addr {
    // Both the table query and notifications are restricted to AF_INET.
    Ipv4Addr::from(unsafe { row.Address.Ipv4.sin_addr.S_un.S_addr }.to_ne_bytes())
}

pub(super) fn interfaces() -> Result<Vec<Interface>, &'static str> {
    let mut result = Vec::new();
    adapters(|ip, adapter| {
        if is_tailnet(ip) && is_tailscale(adapter) {
            result.push(Interface {
                ip,
                luid: unsafe { adapter.InterfaceLuid.Value },
            });
        }
    })?;
    Ok(result)
}

fn adapters(mut visit: impl FnMut(Ipv4Addr, &MIB_IF_ROW2)) -> Result<(), &'static str> {
    let mut table = ptr::null_mut();
    // IP Helper owns the variable-length array until FreeMibTable.
    unsafe {
        if GetUnicastIpAddressTable(AF_INET, &mut table) != 0 || table.is_null() {
            return Err("Cannot inspect Windows network interfaces.");
        }
        let rows = std::slice::from_raw_parts(
            ptr::addr_of!((*table).Table).cast::<MIB_UNICASTIPADDRESS_ROW>(),
            (*table).NumEntries as usize,
        );
        for row in rows {
            let ip = ipv4(row);
            if (!is_tailnet(ip) && !ip.is_private()) || row.DadState != IpDadStatePreferred || row.ValidLifetime == 0 {
                continue;
            }
            let mut adapter = MIB_IF_ROW2 {
                InterfaceLuid: row.InterfaceLuid,
                ..Default::default()
            };
            if GetIfEntry2(&mut adapter) == 0 {
                visit(ip, &adapter);
            }
        }
        FreeMibTable(table.cast());
        Ok(())
    }
}

fn eligible_lan(ip: Ipv4Addr, row: &MIB_IF_ROW2) -> bool {
    ip.is_private()
        && row.InterfaceIndex != 0
        && row.OperStatus == IfOperStatusUp
        && row.AdminStatus == NET_IF_ADMIN_STATUS_UP
        && matches!(row.Type, IF_TYPE_ETHERNET_CSMACD | IF_TYPE_IEEE80211)
        && row.InterfaceAndOperStatusFlags._bitfield & 1 != 0 // HardwareInterface
}

/// Never pass 0 (every interface) to DNS-SD. Ambiguous LANs use manual pairing.
pub(super) fn discovery_interface() -> Option<u32> {
    let mut choices = std::collections::HashSet::new();
    adapters(|ip, row| {
        if eligible_lan(ip, row) {
            choices.insert(row.InterfaceIndex);
        }
    })
    .ok()?;
    if choices.len() == 1 {
        choices.into_iter().next()
    } else {
        None
    }
}

/// The Tailscale listener already owns these notifications. End the short
/// discovery window on a network change rather than roaming to another LAN.
pub(super) fn network_change() -> impl std::future::Future<Output = ()> {
    let mut changes = CHANGES.subscribe();
    async move {
        let _ = changes.recv().await;
    }
}

#[derive(Clone, Copy)]
enum Change {
    Inspect,
    Removed(u64, Option<Ipv4Addr>),
}

// No caller-owned pointer crosses the FFI boundary. A callback arriving while a
// subscription is being torn down can at most prompt a fresh interface check.
static CHANGES: LazyLock<broadcast::Sender<Change>> = LazyLock::new(|| broadcast::channel(64).0);

unsafe extern "system" fn address_changed(
    _: *const c_void,
    row: *const MIB_UNICASTIPADDRESS_ROW,
    kind: MIB_NOTIFICATION_TYPE,
) {
    let change = match row.as_ref() {
        Some(row) if kind == MibDeleteInstance => Change::Removed(row.InterfaceLuid.Value, Some(ipv4(row))),
        _ => Change::Inspect,
    };
    let _ = CHANGES.send(change);
}

unsafe extern "system" fn interface_changed(
    _: *const c_void,
    row: *const MIB_IPINTERFACE_ROW,
    kind: MIB_NOTIFICATION_TYPE,
) {
    let change = match row.as_ref() {
        Some(row) if kind == MibDeleteInstance => Change::Removed(row.InterfaceLuid.Value, None),
        _ => Change::Inspect,
    };
    let _ = CHANGES.send(change);
}

pub(super) struct Monitor {
    handles: [usize; 2],
    changes: broadcast::Receiver<Change>,
    selected: Interface,
}

impl Monitor {
    pub fn start(ip: Ipv4Addr) -> Result<Self, &'static str> {
        if !is_tailnet(ip) {
            return Err(UNAVAILABLE);
        }
        let selected = interfaces()?.into_iter().find(|i| i.ip == ip).ok_or(UNAVAILABLE)?;
        let mut monitor = Self {
            handles: [0; 2],
            changes: CHANGES.subscribe(),
            selected,
        };
        let mut handle = ptr::null_mut();
        unsafe {
            if NotifyUnicastIpAddressChange(AF_INET, Some(address_changed), ptr::null(), false, &mut handle) != 0 {
                return Err(UNAVAILABLE);
            }
            monitor.handles[0] = handle as usize;
            if NotifyIpInterfaceChange(AF_INET, Some(interface_changed), ptr::null(), false, &mut handle) != 0 {
                return Err(UNAVAILABLE);
            }
            monitor.handles[1] = handle as usize;
        }
        // Close the race between enumeration and installing both registrations.
        if !interfaces()?.contains(&selected) {
            return Err(UNAVAILABLE);
        }
        Ok(monitor)
    }

    #[cfg(test)]
    pub fn simulated() -> (Self, impl FnOnce()) {
        let (sender, changes) = broadcast::channel(1);
        let selected = Interface {
            ip: Ipv4Addr::new(100, 64, 0, 7),
            luid: 23,
        };
        let monitor = Self {
            handles: [0; 2],
            changes,
            selected,
        };
        (monitor, move || {
            let _ = sender.send(Change::Removed(selected.luid, Some(selected.ip)));
        })
    }

    async fn lost(&mut self) {
        while let Ok(change) = self.changes.recv().await {
            if !still_present(self.selected, change, interfaces) {
                return;
            }
        }
        // Overrun or channel loss means we cannot prove continuous membership.
    }
}

fn still_present(
    selected: Interface,
    change: Change,
    inspect: impl FnOnce() -> Result<Vec<Interface>, &'static str>,
) -> bool {
    if let Change::Removed(luid, ip) = change {
        if luid == selected.luid && ip.is_none_or(|ip| ip == selected.ip) {
            return false;
        }
    }
    inspect().is_ok_and(|available| available.contains(&selected))
}

impl Drop for Monitor {
    fn drop(&mut self) {
        for handle in self.handles {
            if handle != 0 {
                unsafe {
                    CancelMibChangeNotify2(handle as _);
                }
            }
        }
    }
}

pub(super) async fn lost(monitor: &mut Option<Monitor>) {
    match monitor {
        Some(watch) => watch.lost().await,
        None => std::future::pending().await,
    }
}

pub(super) fn bind(ip: Ipv4Addr, port: u16) -> std::io::Result<TcpListener> {
    let socket = Socket::new(Domain::IPV4, Type::STREAM, Some(Protocol::TCP))?;
    // Prevent an unrelated process from taking over the same port on Windows.
    let yes = 1i32.to_ne_bytes();
    if unsafe {
        setsockopt(
            socket.as_raw_socket() as _,
            SOL_SOCKET,
            SO_EXCLUSIVEADDRUSE,
            yes.as_ptr(),
            yes.len() as i32,
        )
    } != 0
    {
        return Err(std::io::Error::last_os_error());
    }
    socket.bind(&std::net::SocketAddrV4::new(ip, port).into())?;
    socket.listen(32)?;
    socket.set_nonblocking(true)?;
    TcpListener::from_std(socket.into())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn discovery_requires_one_specific_physical_lan() {
        let mut row = MIB_IF_ROW2 {
            InterfaceIndex: 3,
            OperStatus: IfOperStatusUp,
            AdminStatus: NET_IF_ADMIN_STATUS_UP,
            Type: IF_TYPE_IEEE80211,
            ..Default::default()
        };
        let ip = Ipv4Addr::new(192, 168, 1, 2);
        assert!(!eligible_lan(ip, &row));
        row.InterfaceAndOperStatusFlags._bitfield = 1;
        assert!(eligible_lan(ip, &row));
        assert!(!eligible_lan(Ipv4Addr::new(100, 80, 0, 1), &row));
        assert!(!eligible_lan(Ipv4Addr::LOCALHOST, &row));
        row.InterfaceIndex = 0;
        assert!(!eligible_lan(ip, &row));
    }

    #[test]
    fn requires_an_active_tailscale_adapter_and_the_original_luid() {
        let mut adapter = MIB_IF_ROW2 {
            OperStatus: IfOperStatusUp,
            AdminStatus: NET_IF_ADMIN_STATUS_UP,
            ..Default::default()
        };
        adapter.Alias[..9].copy_from_slice(&"Tailscale".encode_utf16().collect::<Vec<_>>());
        assert!(!is_tailscale(&adapter));
        adapter.Description[..16].copy_from_slice(&"Tailscale Tunnel".encode_utf16().collect::<Vec<_>>());
        assert!(is_tailscale(&adapter));
        adapter.OperStatus = 2;
        assert!(!is_tailscale(&adapter));

        assert!(!is_tailnet(Ipv4Addr::UNSPECIFIED));
        assert!(!is_tailnet(Ipv4Addr::new(192, 168, 1, 2)));
        assert!(!is_tailnet(Ipv4Addr::new(100, 128, 0, 1)));
        let selected = Interface {
            ip: Ipv4Addr::new(100, 64, 1, 2),
            luid: 5,
        };
        assert!(is_tailnet(selected.ip));
        assert!(still_present(selected, Change::Inspect, || Ok(vec![selected])));
        assert!(!still_present(selected, Change::Inspect, || Err(UNAVAILABLE)));
        assert!(!still_present(selected, Change::Inspect, || Ok(vec![Interface {
            luid: 6,
            ..selected
        }])));
        assert!(!still_present(selected, Change::Removed(5, None), || Ok(vec![
            selected
        ])));
        assert!(!still_present(selected, Change::Removed(5, Some(selected.ip)), || Ok(
            vec![selected]
        )));
    }
}
