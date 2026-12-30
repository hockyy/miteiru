//! Windows live caption sharing. This service can receive caption deltas from
//! the main webview. It has no capture, translation, filesystem or MCP APIs.
mod discovery;
mod feed;
mod http;
mod network;
mod pairing;
mod self_test;
#[cfg(test)]
mod tests;

use feed::{Counts, Event, Features, Feed, Frame};
use pairing::{PairCode, Pairing};
use serde::Serialize;
use std::{
    collections::HashMap,
    net::{Ipv4Addr, SocketAddr},
    sync::{Arc, Mutex},
    time::{SystemTime, UNIX_EPOCH},
};
use tauri::{AppHandle, Emitter, Manager, WebviewWindow};
use tokio::{
    sync::{mpsc, oneshot, watch},
    task::JoinHandle,
};

const OFF: &str = "Caption sharing is off.";
const MAX_CLIENTS: usize = 12;
const QUEUE_SIZE: usize = 16;
type Shared = Arc<Mutex<Hub>>;

fn now_ms() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap_or_default()
        .as_millis() as u64
}

#[derive(Clone, Default, Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct Status {
    active: bool,
    session_id: Option<String>,
    local_url: Option<String>,
    phone_url: Option<String>,
    obs_url: Option<String>,
    tailscale_ip: Option<Ipv4Addr>,
    discovery: discovery::State,
    #[serde(flatten)]
    features: Features,
    subscribers: Counts,
    // A fast disconnect + reconnect can coalesce into one UI wakeup.
    audience: u64,
    analysis_audience: u64,
    translation_audience: u64,
    reason: Option<&'static str>,
}

struct Subscriber {
    features: Features,
    queue: mpsc::Sender<Frame>,
    // Drop cancels a blocked write too, without draining old frames.
    _cancel: oneshot::Sender<()>,
}

struct Subscription {
    id: u64,
    hub: Shared,
    queue: mpsc::Receiver<Frame>,
    cancel: oneshot::Receiver<()>,
}

impl Drop for Subscription {
    fn drop(&mut self) {
        let mut hub = self.hub.lock().unwrap();
        if hub.clients.remove(&self.id).is_some() {
            hub.changed();
        }
    }
}

// No network I/O or waits under the lock. Snapshot + subscription is one
// transaction with respect to publication, including concurrent reconnects.
struct Hub {
    status: Status,
    updates: watch::Sender<Status>,
    pairing: Pairing,
    feed: Feed,
    clients: HashMap<u64, Subscriber>,
    next_id: u64,
    discovery_stop: Option<oneshot::Sender<()>>,
    discovery_generation: u64,
}

impl Hub {
    fn new(status: Status, updates: watch::Sender<Status>) -> Shared {
        Arc::new(Mutex::new(Hub {
            status,
            updates,
            pairing: Pairing::default(),
            feed: Feed::default(),
            clients: HashMap::new(),
            next_id: 0,
            discovery_stop: None,
            discovery_generation: 0,
        }))
    }

    fn changed(&mut self) {
        let mut counts = Counts::default();
        for client in self.clients.values() {
            counts.add(&client.features);
        }
        if counts.transcript > 0 && self.status.subscribers.transcript == 0 {
            self.status.audience += 1;
        }
        if counts.analysis > 0 && self.status.subscribers.analysis == 0 {
            self.status.analysis_audience += 1;
        }
        if !counts.translations.is_empty() && self.status.subscribers.translations.is_empty() {
            self.status.translation_audience += 1;
        }
        self.feed.release(&counts);
        self.status.subscribers = counts;
        self.updates.send_replace(self.status.clone());
    }

    fn subscribe(
        shared: &Shared,
        features: Features,
        token: &str,
        bearer: bool,
        listener: SocketAddr,
    ) -> Result<Subscription, u16> {
        let mut hub = shared.lock().unwrap();
        if !hub.status.active || !hub.pairing.authorized(token, listener, bearer) {
            return Err(401);
        }
        if (features.analysis && !hub.status.features.analysis)
            || (features.translation_target.is_some()
                && features.translation_target != hub.status.features.translation_target)
        {
            return Err(403);
        }
        if hub.clients.len() >= MAX_CLIENTS {
            return Err(503);
        }
        let session = hub.status.session_id.clone().ok_or(401u16)?;
        let snapshot = hub.feed.snapshot(&session, &features, now_ms());
        let (send, queue) = mpsc::channel(QUEUE_SIZE);
        let (revoke, cancel) = oneshot::channel();
        send.try_send(snapshot).map_err(|_| 503u16)?;
        hub.next_id += 1;
        let id = hub.next_id;
        hub.clients.insert(
            id,
            Subscriber {
                features,
                queue: send,
                _cancel: revoke,
            },
        );
        hub.changed();
        Ok(Subscription {
            id,
            hub: shared.clone(),
            queue,
            cancel,
        })
    }

    fn publish(&mut self, event: &Event) {
        if !event.current(&self.status) {
            return;
        }
        let Some(frame) = self.feed.publish(event, &self.status.subscribers) else {
            return;
        };
        let before = self.clients.len();
        self.clients
            .retain(|_, client| !event.wanted(&client.features) || client.queue.try_send(frame.clone()).is_ok());
        if before != self.clients.len() {
            self.changed();
        }
    }

    fn clear(&mut self) {
        self.hide();
        self.clients.clear();
        self.pairing = Pairing::default();
        self.feed = Feed::default();
        self.status.audience = 0;
        self.status.analysis_audience = 0;
        self.status.translation_audience = 0;
    }

    fn stop(&mut self, reason: Option<&'static str>) {
        if !self.status.active {
            return;
        }
        self.clear();
        self.status = Status {
            reason,
            ..Status::default()
        };
        self.changed();
    }

    fn revoke(&mut self) -> Result<Status, &'static str> {
        if !self.status.active {
            return Err(OFF);
        }
        self.clear();
        match pairing::session_id() {
            Ok(id) => {
                self.status.session_id = Some(id);
                self.changed();
                Ok(self.status.clone())
            }
            Err(e) => {
                self.stop(Some(e));
                Err(e)
            }
        }
    }
}

struct Running {
    hub: Shared,
    _shutdown: oneshot::Sender<()>,
    task: JoinHandle<()>,
}

struct Share {
    running: Mutex<Option<Running>>,
    updates: watch::Sender<Status>,
}

impl Default for Share {
    fn default() -> Self {
        Self {
            running: Mutex::default(),
            updates: watch::channel(Status::default()).0,
        }
    }
}

impl Share {
    fn status(&self) -> Status {
        self.updates.borrow().clone()
    }

    fn start(&self, tailscale_ip: Option<Ipv4Addr>, features: Features) -> Result<Status, &'static str> {
        self.start_on(tailscale_ip, features, 47823)
    }

    fn start_on(
        &self,
        tailscale_ip: Option<Ipv4Addr>,
        features: Features,
        preferred_port: u16,
    ) -> Result<Status, &'static str> {
        let mut running = self.running.lock().unwrap();
        if self.status().active {
            return Err("Caption sharing is already active.");
        }
        if features
            .translation_target
            .as_deref()
            .is_some_and(|target| !http::valid_target(target))
        {
            return Err("Invalid caption translation target.");
        }
        let monitor = tailscale_ip.map(network::Monitor::start).transpose()?;
        let local = network::bind(Ipv4Addr::LOCALHOST, preferred_port)
            .or_else(|_| network::bind(Ipv4Addr::LOCALHOST, 0))
            .map_err(|_| "Cannot bind caption loopback listener.")?;
        let address = local
            .local_addr()
            .map_err(|_| "Cannot determine caption loopback port.")?;
        let port = address.port();
        // Both or neither. Never fall back to a different address or interface.
        let remote = tailscale_ip
            .map(|ip| network::bind(ip, port))
            .transpose()
            .map_err(|_| network::UNAVAILABLE)?;
        let status = Status {
            active: true,
            session_id: Some(pairing::session_id()?),
            local_url: Some(format!("http://{address}/viewer")),
            phone_url: tailscale_ip.map(|ip| format!("http://{ip}:{port}/viewer")),
            obs_url: Some(format!("http://{address}/obs")),
            tailscale_ip,
            features,
            ..Status::default()
        };
        let hub = Hub::new(status.clone(), self.updates.clone());
        let (shutdown, done) = oneshot::channel();
        self.updates.send_replace(status.clone());
        let task = tokio::spawn(http::serve(hub.clone(), local, remote, monitor, done));
        *running = Some(Running {
            hub,
            _shutdown: shutdown,
            task,
        });
        Ok(status)
    }

    fn stop(&self) -> Option<JoinHandle<()>> {
        let mut running = self.running.lock().unwrap();
        let active = running.take()?;
        active.hub.lock().unwrap().stop(None);
        Some(active.task)
    }

    fn hub(&self) -> Result<Shared, &'static str> {
        self.running.lock().unwrap().as_ref().map(|r| r.hub.clone()).ok_or(OFF)
    }

    fn revoke(&self) -> Result<Status, &'static str> {
        let mut running = self.running.lock().unwrap();
        let result = running.as_ref().ok_or(OFF)?.hub.lock().unwrap().revoke();
        if result.is_err() {
            *running = None;
        }
        result
    }
}

pub fn register(app: &tauri::App) {
    let share = Share::default();
    let mut updates = share.updates.subscribe();
    app.manage(share);
    let app = app.handle().clone();
    tauri::async_runtime::spawn(async move {
        while updates.changed().await.is_ok() {
            let status = updates.borrow_and_update().clone();
            let _ = app.emit_to("main", "caption-share-status", status);
        }
    });
}

pub fn reset(app: &AppHandle) {
    if let Some(share) = app.try_state::<Share>() {
        // The page is leaving. Cancel immediately without blocking WebView2.
        drop(share.stop());
    }
}

fn main_window(window: &WebviewWindow) -> Result<tauri::State<'_, Share>, &'static str> {
    if window.label() != "main" {
        return Err("Only the main window can manage caption sharing.");
    }
    Ok(window.state::<Share>())
}

#[tauri::command]
pub async fn caption_share_addresses(window: WebviewWindow) -> Result<Vec<Ipv4Addr>, &'static str> {
    main_window(&window)?;
    Ok(network::interfaces()?.into_iter().map(|item| item.ip).collect())
}

#[tauri::command]
pub async fn caption_share_discovery(
    window: WebviewWindow,
    session_id: String,
    enabled: bool,
) -> Result<Status, &'static str> {
    discovery::set(&main_window(&window)?.hub()?, &session_id, enabled)
}

#[tauri::command]
pub async fn caption_share_status(window: WebviewWindow) -> Result<Status, &'static str> {
    Ok(main_window(&window)?.status())
}

#[tauri::command]
pub async fn caption_share_start(
    window: WebviewWindow,
    tailscale_ip: Option<Ipv4Addr>,
    translation_target: Option<String>,
    analysis: bool,
) -> Result<Status, &'static str> {
    main_window(&window)?.start(
        tailscale_ip,
        Features {
            translation_target,
            analysis,
        },
    )
}

#[tauri::command]
pub async fn caption_share_stop(window: WebviewWindow) -> Result<Status, &'static str> {
    let share = main_window(&window)?;
    if let Some(task) = share.stop() {
        let _ = task.await;
    }
    Ok(share.status())
}

#[tauri::command]
pub async fn caption_share_revoke(window: WebviewWindow) -> Result<Status, &'static str> {
    main_window(&window)?.revoke()
}

#[tauri::command]
pub async fn caption_share_pair_code(window: WebviewWindow) -> Result<PairCode, &'static str> {
    let shared = main_window(&window)?.hub()?;
    let mut hub = shared.lock().unwrap();
    if !hub.status.active {
        return Err(OFF);
    }
    hub.pairing.issue()
}

#[tauri::command]
pub async fn caption_share_publish(
    window: WebviewWindow,
    event: Event,
    diagnostic: Option<bool>,
) -> Result<(), &'static str> {
    let share = main_window(&window)?;
    if diagnostic == Some(true) {
        self_test::publish(&event);
    } else if let Ok(hub) = share.hub() {
        hub.lock().unwrap().publish(&event);
    }
    Ok(())
}

#[tauri::command]
pub async fn caption_share_test(window: WebviewWindow) -> Result<self_test::Report, &'static str> {
    main_window(&window)?;
    self_test::run(Some(&window)).await
}
