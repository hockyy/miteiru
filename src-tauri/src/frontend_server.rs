//! Release builds serve the bundled frontend on http://127.0.0.1:<port> instead of the `tauri://`
//! scheme. Pages on a custom scheme send YouTube no usable Referer on macOS and Linux, and its
//! player refuses such embeds (error 153). The files are the same embedded `frontendDist` the
//! custom protocol would serve, and only this exact origin is granted the app's commands.
//!
//! The port is saved in the data folder and reused on the next launch: the webview keeps
//! localStorage, IndexedDB and cookies (YouTube's too) per origin, and the origin includes the port.

use std::collections::HashMap;
use std::path::PathBuf;
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::{Arc, RwLock};
use std::time::{SystemTime, UNIX_EPOCH};

use tauri::ipc::CapabilityBuilder;
use tauri::{App, Manager, Url};

/// Upper bound on cached path metadata entries (Miteiru bundles ~400 assets; capping avoids
/// unbounded growth if arbitrary unknown paths fall back to index.html).
const MAX_META_CACHE: usize = 1024;
const MAX_CACHE_PATH_BYTES: usize = 1024;

/// Whether a request to one of Miteiru's local servers names that server as its host. A web page
/// can make the browser send requests to 127.0.0.1 under its own domain (DNS rebinding); those
/// carry that domain in Host and are refused.
pub(crate) fn is_local_request(request: &tiny_http::Request, port: u16) -> bool {
    let Some(host) = request.headers().iter().find(|h| h.field.equiv("Host")) else {
        return false;
    };
    is_local_host(host.value.as_str(), port)
}

fn is_local_host(host: &str, port: u16) -> bool {
    let Some((name, raw_port)) = host.split_once(':') else {
        return false;
    };
    if !(name == "127.0.0.1" || name.eq_ignore_ascii_case("localhost")) {
        return false;
    }
    // Match exact decimal formatting of `port` (no leading zeros, signs, or whitespace).
    raw_port.as_bytes().first().is_some_and(|b| b.is_ascii_digit() && (*b != b'0' || raw_port.len() == 1))
        && raw_port.parse::<u16>() == Ok(port)
}

fn make_etag() -> String {
    static COUNTER: AtomicU64 = AtomicU64::new(0);
    let nanos = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_nanos() as u64)
        .unwrap_or(0);
    let seq = COUNTER.fetch_add(1, Ordering::Relaxed);
    format!("\"{:x}-{:x}-{:x}\"", std::process::id(), nanos, seq)
}

fn etag_list_matches(header_value: &str, etag: &str) -> bool {
    header_value.split(',').any(|raw| {
        let candidate = raw.trim();
        candidate == "*" || candidate.strip_prefix("W/").unwrap_or(candidate) == etag
    })
}

fn if_none_match_matches(request: &tiny_http::Request, etag: &str) -> bool {
    request
        .headers()
        .iter()
        .filter(|h| h.field.equiv("If-None-Match"))
        .any(|h| etag_list_matches(h.value.as_str(), etag))
}

fn is_cacheable_csp(csp: Option<&str>) -> bool {
    // Tauri replaces `__TAURI_*_NONCE__` with a fresh random nonce per request; never cache
    // or emit an ETag for responses carrying per-request nonces.
    csp.is_none_or(|value| {
        !value
            .as_bytes()
            .windows(7)
            .any(|w| w.eq_ignore_ascii_case(b"'nonce-"))
    })
}

struct ResolvedAsset {
    bytes: Vec<u8>,
    mime_type: String,
    csp_header: Option<String>,
}

#[derive(Clone)]
struct CachedMeta {
    len: usize,
    content_type: Option<tiny_http::Header>,
    csp: Option<tiny_http::Header>,
}

struct ServerState<F> {
    port: u16,
    resolve: F,
    etag: Option<(String, tiny_http::Header)>,
    cache_control: tiny_http::Header,
    meta_cache: RwLock<HashMap<String, CachedMeta>>,
}

fn static_response(status: u16, body: &'static [u8]) -> tiny_http::Response<std::io::Cursor<&'static [u8]>> {
    tiny_http::Response::new(
        tiny_http::StatusCode(status),
        Vec::new(),
        std::io::Cursor::new(body),
        Some(body.len()),
        None,
    )
    .with_chunked_threshold(usize::MAX)
}

fn empty_asset_response(
    status: u16,
    meta: &CachedMeta,
    cache_control: &tiny_http::Header,
    etag: Option<&tiny_http::Header>,
) -> tiny_http::Response<std::io::Empty> {
    let mut headers = Vec::with_capacity(4);
    if let Some(ct) = &meta.content_type {
        headers.push(ct.clone());
    }
    headers.push(cache_control.clone());
    if let Some(etag) = etag {
        headers.push(etag.clone());
    }
    if let Some(csp) = &meta.csp {
        headers.push(csp.clone());
    }
    // RFC 9110 §8.6: on 304 and HEAD, Content-Length matches the 200 representation length,
    // and tiny_http suppresses the body for 304 and HEAD requests.
    tiny_http::Response::new(
        tiny_http::StatusCode(status),
        headers,
        std::io::empty(),
        Some(meta.len),
        None,
    )
    .with_chunked_threshold(usize::MAX)
}

impl<F> ServerState<F>
where
    F: Fn(String) -> Option<ResolvedAsset>,
{
    fn handle_request(&self, request: tiny_http::Request) {
        if !is_local_request(&request, self.port) {
            let _ = request.respond(static_response(421, b"Misdirected request"));
            return;
        }
        let path = request.url().split(['?', '#']).next().unwrap_or("/");
        let is_head = *request.method() == tiny_http::Method::Head;
        let is_get_or_head = is_head || *request.method() == tiny_http::Method::Get;
        let etag_matched = is_get_or_head
            && self
                .etag
                .as_ref()
                .is_some_and(|(tag, _)| if_none_match_matches(&request, tag));

        // Fast path: serve 304 Not Modified or HEAD 200 directly from metadata without
        // decompressing the embedded asset or allocating a body buffer.
        let cache_path = self.etag.is_some() && path.len() <= MAX_CACHE_PATH_BYTES;
        if (etag_matched || is_head) && cache_path {
            let cached_response = {
                let cache = self.meta_cache.read().unwrap_or_else(|e| e.into_inner());
                cache.get(path).map(|meta| {
                    let status = if etag_matched { 304 } else { 200 };
                    empty_asset_response(
                        status,
                        meta,
                        &self.cache_control,
                        self.etag.as_ref().map(|(_, h)| h),
                    )
                })
            };
            if let Some(response) = cached_response {
                let _ = request.respond(response);
                return;
            }
        }

        match (self.resolve)(path.to_owned()) {
            Some(asset) => {
                let cacheable = self.etag.is_some() && is_cacheable_csp(asset.csp_header.as_deref());
                let content_type = tiny_http::Header::from_bytes("Content-Type", asset.mime_type).ok();
                let csp = asset
                    .csp_header
                    .and_then(|value| tiny_http::Header::from_bytes("Content-Security-Policy", value).ok());
                let meta = CachedMeta {
                    len: asset.bytes.len(),
                    content_type,
                    csp,
                };

                if cacheable && cache_path {
                    let mut cache = self.meta_cache.write().unwrap_or_else(|e| e.into_inner());
                    if cache.len() < MAX_META_CACHE && !cache.contains_key(path) {
                        cache.insert(path.to_owned(), meta.clone());
                    }
                }

                if etag_matched && cacheable {
                    let response = empty_asset_response(
                        304,
                        &meta,
                        &self.cache_control,
                        self.etag.as_ref().map(|(_, h)| h),
                    );
                    let _ = request.respond(response);
                    return;
                }

                let mut response = tiny_http::Response::from_data(asset.bytes)
                    .with_chunked_threshold(usize::MAX);
                if let Some(ct) = meta.content_type {
                    response.add_header(ct);
                }
                response.add_header(self.cache_control.clone());
                if cacheable {
                    if let Some((_, etag_header)) = &self.etag {
                        response.add_header(etag_header.clone());
                    }
                }
                if let Some(csp) = meta.csp {
                    response.add_header(csp);
                }
                let _ = request.respond(response);
            }
            None => {
                let _ = request.respond(static_response(404, b"Not found"));
            }
        }
    }
}

fn worker_count() -> usize {
    std::thread::available_parallelism()
        .map(|n| n.get().clamp(2, 4))
        .unwrap_or(4)
}

fn spawn_workers<F>(
    server: Arc<tiny_http::Server>,
    port: u16,
    workers: usize,
    enable_etag: bool,
    resolve: F,
) -> Result<Vec<std::thread::JoinHandle<()>>, String>
where
    F: Fn(String) -> Option<ResolvedAsset> + Send + Sync + 'static,
{
    let workers = workers.max(1);
    let etag = enable_etag.then(|| {
        let tag = make_etag();
        let header = tiny_http::Header::from_bytes("ETag", tag.as_bytes()).unwrap();
        (tag, header)
    });
    let cache_control = tiny_http::Header::from_bytes("Cache-Control", "no-cache").unwrap();
    let state = Arc::new(ServerState {
        port,
        resolve,
        etag,
        cache_control,
        meta_cache: RwLock::new(HashMap::new()),
    });
    let mut handles = Vec::with_capacity(workers);
    for i in 0..workers {
        let server = Arc::clone(&server);
        let state = Arc::clone(&state);
        match std::thread::Builder::new()
            .name(format!("miteiru-frontend-{i}"))
            .spawn(move || {
                for request in server.incoming_requests() {
                    state.handle_request(request);
                }
            }) {
            Ok(handle) => handles.push(handle),
            Err(e) if handles.is_empty() => return Err(e.to_string()),
            Err(e) => {
                log::warn!("could not spawn frontend server worker {i}: {e}");
                break;
            }
        }
    }
    Ok(handles)
}

fn port_file() -> PathBuf {
    crate::sys::info::user_data_dir().join("frontend-port")
}

/// The saved port if it is still free, otherwise any free one.
fn bind() -> Result<tiny_http::Server, String> {
    let saved = std::fs::read_to_string(port_file()).ok().and_then(|text| text.trim().parse::<u16>().ok());
    if let Some(port) = saved.filter(|port| *port != 0) {
        match tiny_http::Server::http(("127.0.0.1", port)) {
            Ok(server) => return Ok(server),
            Err(e) => log::warn!("port {port} is unavailable ({e}); the page's web storage starts empty"),
        }
    }
    tiny_http::Server::http("127.0.0.1:0").map_err(|e| format!("frontend server: {e}"))
}

fn save_port(port: u16) {
    let path = port_file();
    let written = path
        .parent()
        .map_or(Ok(()), std::fs::create_dir_all)
        .and_then(|_| std::fs::write(&path, port.to_string()));
    if let Err(e) = written {
        log::warn!("could not save the frontend port to {}: {e}", path.display());
    }
}

/// Starts serving and returns the URL of the home page.
pub fn start(app: &App) -> Result<Url, String> {
    let server = bind()?;
    let port = server.server_addr().to_ip().map(|a| a.port()).ok_or("frontend server has no TCP address")?;
    save_port(port);
    let origin = format!("http://127.0.0.1:{port}");

    // The page is a "remote" origin to Tauri, so it gets the same permissions as the bundled
    // frontend (capabilities/default.json), for this port only.
    app.add_capability(
        CapabilityBuilder::new("frontend-server")
            .remote(origin.clone())
            .window("main")
            .permission("core:default")
            .permission("core:window:allow-set-fullscreen")
            .permission("core:webview:allow-set-webview-zoom")
            .permission("app-commands")
            .permission("updater:default")
            .permission("process:allow-restart"),
    )
    .map_err(|e| format!("frontend capability: {e}"))?;

    let assets = app.asset_resolver();
    let server = Arc::new(server);
    let _ = spawn_workers(server, port, worker_count(), !tauri::is_dev(), move |path| {
        assets.get_for_scheme(path, false).map(|asset| ResolvedAsset {
            bytes: asset.bytes,
            mime_type: asset.mime_type,
            csp_header: asset.csp_header,
        })
    })?;
    format!("{origin}/home/").parse().map_err(|e| format!("frontend URL: {e}"))
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::{Read, Write};
    use std::net::TcpStream;
    use std::sync::atomic::AtomicUsize;
    use std::sync::{Condvar, Mutex};
    use std::time::Duration;

    struct TestServer {
        server: Arc<tiny_http::Server>,
        port: u16,
        handles: Vec<std::thread::JoinHandle<()>>,
    }

    impl TestServer {
        fn start<F>(workers: usize, enable_etag: bool, resolve: F) -> Self
        where
            F: Fn(String) -> Option<ResolvedAsset> + Send + Sync + 'static,
        {
            let server = Arc::new(tiny_http::Server::http("127.0.0.1:0").unwrap());
            let port = server.server_addr().to_ip().unwrap().port();
            let handles = spawn_workers(Arc::clone(&server), port, workers, enable_etag, resolve).unwrap();
            Self { server, port, handles }
        }
    }

    impl Drop for TestServer {
        fn drop(&mut self) {
            for _ in &self.handles {
                self.server.unblock();
            }
            for handle in self.handles.drain(..) {
                let _ = handle.join();
            }
        }
    }

    fn send_http(port: u16, raw_request: &str) -> (String, Vec<u8>) {
        let mut stream = TcpStream::connect(("127.0.0.1", port)).unwrap();
        stream.set_read_timeout(Some(Duration::from_secs(5))).unwrap();
        stream.write_all(raw_request.as_bytes()).unwrap();
        let mut raw = Vec::new();
        stream.read_to_end(&mut raw).unwrap();
        let split = raw
            .windows(4)
            .position(|w| w == b"\r\n\r\n")
            .expect("HTTP response should contain header terminator");
        let head = String::from_utf8(raw[..split].to_vec()).unwrap();
        let body = raw[split + 4..].to_vec();
        (head, body)
    }

    fn header_value<'a>(head: &'a str, name: &str) -> Option<&'a str> {
        head.lines().skip(1).find_map(|line| {
            let (k, v) = line.split_once(':')?;
            k.eq_ignore_ascii_case(name).then(|| v.trim())
        })
    }

    #[test]
    fn is_local_host_matches_exact_host_and_port() {
        assert!(is_local_host("127.0.0.1:8080", 8080));
        assert!(is_local_host("localhost:8080", 8080));
        assert!(is_local_host("LOCALHOST:8080", 8080));
        assert!(is_local_host("127.0.0.1:0", 0));
        assert!(!is_local_host("127.0.0.1:8081", 8080));
        assert!(!is_local_host("127.0.0.1:08080", 8080));
        assert!(!is_local_host("127.0.0.1:+8080", 8080));
        assert!(!is_local_host("127.0.0.1:00", 0));
        assert!(!is_local_host("127.0.0.1", 8080));
        assert!(!is_local_host("evil.example:8080", 8080));
        assert!(!is_local_host("127.0.0.1:8080:extra", 8080));
        assert!(!is_local_host("", 8080));
    }

    #[test]
    fn etag_matching_supports_strong_weak_lists_and_wildcard() {
        let tag = "\"1-2-3\"";
        assert!(etag_list_matches("\"1-2-3\"", tag));
        assert!(etag_list_matches("W/\"1-2-3\"", tag));
        assert!(etag_list_matches("\"old\", W/\"1-2-3\", \"other\"", tag));
        assert!(etag_list_matches("*", tag));
        assert!(!etag_list_matches("\"1-2-4\"", tag));
        assert!(!etag_list_matches("w/\"1-2-3\"", tag));
        assert!(!etag_list_matches("", tag));
    }

    #[test]
    fn serves_identity_content_length_and_304_without_reresolving() {
        let calls = Arc::new(AtomicUsize::new(0));
        let payload = vec![b'a'; 64 * 1024];
        let calls_ref = Arc::clone(&calls);
        let payload_ref = payload.clone();
        let srv = TestServer::start(2, true, move |path| {
            calls_ref.fetch_add(1, Ordering::SeqCst);
            if path == "/bundle.js" {
                Some(ResolvedAsset {
                    bytes: payload_ref.clone(),
                    mime_type: "application/javascript".into(),
                    csp_header: Some("default-src 'self'".into()),
                })
            } else {
                None
            }
        });

        // Cold GET (> 32 KiB) must send Content-Length (no chunked transfer encoding) and ETag.
        let (head, body) = send_http(
            srv.port,
            &format!("GET /bundle.js?v=1 HTTP/1.1\r\nHost: 127.0.0.1:{}\r\nConnection: close\r\n\r\n", srv.port),
        );
        assert!(head.starts_with("HTTP/1.1 200 OK"), "{head}");
        assert_eq!(body, payload);
        assert_eq!(header_value(&head, "Content-Length"), Some("65536"));
        assert!(header_value(&head, "Transfer-Encoding").is_none(), "{head}");
        assert_eq!(header_value(&head, "Cache-Control"), Some("no-cache"));
        assert_eq!(header_value(&head, "Content-Type"), Some("application/javascript"));
        assert_eq!(header_value(&head, "Content-Security-Policy"), Some("default-src 'self'"));
        let etag = header_value(&head, "ETag").expect("ETag should be set").to_owned();
        assert_eq!(calls.load(Ordering::SeqCst), 1);

        // Warm revalidation with matching If-None-Match returns 304, exact Content-Length, empty body,
        // and skips resolving/decompressing the asset completely.
        let (head_304, body_304) = send_http(
            srv.port,
            &format!(
                "GET /bundle.js?v=2 HTTP/1.1\r\nHost: localhost:{}\r\nIf-None-Match: {etag}\r\nConnection: close\r\n\r\n",
                srv.port
            ),
        );
        assert!(head_304.starts_with("HTTP/1.1 304 Not Modified"), "{head_304}");
        assert!(body_304.is_empty());
        assert_eq!(header_value(&head_304, "Content-Length"), Some("65536"));
        assert_eq!(header_value(&head_304, "ETag"), Some(etag.as_str()));
        assert_eq!(header_value(&head_304, "Cache-Control"), Some("no-cache"));
        assert_eq!(header_value(&head_304, "Content-Security-Policy"), Some("default-src 'self'"));
        assert_eq!(calls.load(Ordering::SeqCst), 1);

        // HEAD also hits metadata cache without resolving.
        let (head_only, body_head) = send_http(
            srv.port,
            &format!("HEAD /bundle.js HTTP/1.1\r\nHost: 127.0.0.1:{}\r\nConnection: close\r\n\r\n", srv.port),
        );
        assert!(head_only.starts_with("HTTP/1.1 200 OK"), "{head_only}");
        assert!(body_head.is_empty());
        assert_eq!(header_value(&head_only, "Content-Length"), Some("65536"));
        assert_eq!(calls.load(Ordering::SeqCst), 1);

        // Stale ETag (e.g. after an app update restarts on the same port) gets a fresh 200.
        let (head_stale, body_stale) = send_http(
            srv.port,
            &format!(
                "GET /bundle.js HTTP/1.1\r\nHost: 127.0.0.1:{}\r\nIf-None-Match: \"previous-launch\"\r\nConnection: close\r\n\r\n",
                srv.port
            ),
        );
        assert!(head_stale.starts_with("HTTP/1.1 200 OK"), "{head_stale}");
        assert_eq!(body_stale.len(), payload.len());
        assert_eq!(calls.load(Ordering::SeqCst), 2);

        // Missing path never returns 304, even with If-None-Match: *.
        let (head_404, body_404) = send_http(
            srv.port,
            &format!(
                "GET /missing HTTP/1.1\r\nHost: 127.0.0.1:{}\r\nIf-None-Match: *\r\nConnection: close\r\n\r\n",
                srv.port
            ),
        );
        assert!(head_404.starts_with("HTTP/1.1 404 Not Found"), "{head_404}");
        assert_eq!(body_404, b"Not found");

        // Non-local Host is refused with 421 even with matching If-None-Match.
        let (head_421, body_421) = send_http(
            srv.port,
            &format!(
                "GET /bundle.js HTTP/1.1\r\nHost: evil.example:{}\r\nIf-None-Match: {etag}\r\nConnection: close\r\n\r\n",
                srv.port
            ),
        );
        assert!(head_421.starts_with("HTTP/1.1 421"), "{head_421}");
        assert_eq!(body_421, b"Misdirected request");
    }

    #[test]
    fn nonce_csp_responses_are_never_cached_or_tagged() {
        let calls = Arc::new(AtomicUsize::new(0));
        let calls_ref = Arc::clone(&calls);
        let srv = TestServer::start(2, true, move |_| {
            let n = calls_ref.fetch_add(1, Ordering::SeqCst) + 1;
            Some(ResolvedAsset {
                bytes: format!("<script nonce=\"{n}\"></script>").into_bytes(),
                mime_type: "text/html".into(),
                csp_header: Some(format!("script-src 'self' 'nonce-{n}'")),
            })
        });

        let (head1, body1) = send_http(
            srv.port,
            &format!("GET /index.html HTTP/1.1\r\nHost: 127.0.0.1:{}\r\nConnection: close\r\n\r\n", srv.port),
        );
        assert!(head1.starts_with("HTTP/1.1 200 OK"), "{head1}");
        assert!(header_value(&head1, "ETag").is_none(), "{head1}");
        assert_eq!(body1, b"<script nonce=\"1\"></script>");

        let (head2, body2) = send_http(
            srv.port,
            &format!(
                "GET /index.html HTTP/1.1\r\nHost: 127.0.0.1:{}\r\nIf-None-Match: *\r\nConnection: close\r\n\r\n",
                srv.port
            ),
        );
        assert!(head2.starts_with("HTTP/1.1 200 OK"), "{head2}");
        assert_eq!(body2, b"<script nonce=\"2\"></script>");
        assert_eq!(calls.load(Ordering::SeqCst), 2);
    }

    #[test]
    fn worker_pool_serves_concurrent_requests_in_parallel() {
        let arrived = Mutex::new(0);
        let ready = Condvar::new();
        let srv = TestServer::start(2, true, move |path| {
            // Fail the request if the other worker never arrives, so teardown can still join.
            let mut count = arrived.lock().unwrap();
            *count += 1;
            ready.notify_all();
            let (count, _) = ready.wait_timeout_while(count, Duration::from_secs(3), |n| *n < 2).unwrap();
            if *count < 2 {
                return None;
            }
            Some(ResolvedAsset {
                bytes: path.into_bytes(),
                mime_type: "text/plain".into(),
                csp_header: None,
            })
        });

        let port = srv.port;
        let t1 = std::thread::spawn(move || {
            send_http(port, &format!("GET /a HTTP/1.1\r\nHost: 127.0.0.1:{port}\r\nConnection: close\r\n\r\n"))
        });
        let t2 = std::thread::spawn(move || {
            send_http(port, &format!("GET /b HTTP/1.1\r\nHost: 127.0.0.1:{port}\r\nConnection: close\r\n\r\n"))
        });
        let (h1, b1) = t1.join().unwrap();
        let (h2, b2) = t2.join().unwrap();
        assert!(h1.starts_with("HTTP/1.1 200 OK"));
        assert!(h2.starts_with("HTTP/1.1 200 OK"));
        assert_eq!(b1, b"/a");
        assert_eq!(b2, b"/b");
    }

    #[test]
    fn keep_alive_connection_handles_200_304_200_sequence() {
        let payload = vec![b'x'; 48 * 1024];
        let payload_ref = payload.clone();
        let srv = TestServer::start(2, true, move |path| {
            let bytes = if path == "/big.js" {
                payload_ref.clone()
            } else {
                b"small".to_vec()
            };
            Some(ResolvedAsset {
                bytes,
                mime_type: "application/javascript".into(),
                csp_header: None,
            })
        });

        let mut stream = TcpStream::connect(("127.0.0.1", srv.port)).unwrap();
        stream.set_read_timeout(Some(Duration::from_secs(5))).unwrap();

        fn read_one(stream: &mut TcpStream, expect_body: bool) -> (String, Vec<u8>) {
            let mut buf = Vec::new();
            let mut byte = [0u8; 1];
            let head_end = loop {
                stream.read_exact(&mut byte).unwrap();
                buf.push(byte[0]);
                if buf.ends_with(b"\r\n\r\n") {
                    break buf.len() - 4;
                }
            };
            let head = String::from_utf8(buf[..head_end].to_vec()).unwrap();
            let len: usize = header_value(&head, "Content-Length").unwrap().parse().unwrap();
            let mut body = Vec::new();
            if expect_body && len > 0 {
                body.resize(len, 0);
                stream.read_exact(&mut body).unwrap();
            }
            (head, body)
        }

        // 1. Cold 200 on keep-alive connection.
        write!(stream, "GET /big.js HTTP/1.1\r\nHost: 127.0.0.1:{}\r\nConnection: keep-alive\r\n\r\n", srv.port).unwrap();
        let (h1, b1) = read_one(&mut stream, true);
        assert!(h1.starts_with("HTTP/1.1 200 OK"), "{h1}");
        assert_eq!(b1.len(), payload.len());
        let etag = header_value(&h1, "ETag").unwrap().to_owned();

        // 2. 304 on the SAME keep-alive connection (must send 0 body bytes despite Content-Length).
        write!(
            stream,
            "GET /big.js HTTP/1.1\r\nHost: 127.0.0.1:{}\r\nIf-None-Match: {etag}\r\nConnection: keep-alive\r\n\r\n",
            srv.port
        )
        .unwrap();
        let (h2, b2) = read_one(&mut stream, false);
        assert!(h2.starts_with("HTTP/1.1 304 Not Modified"), "{h2}");
        assert!(b2.is_empty());
        assert_eq!(header_value(&h2, "Content-Length"), Some("49152"));

        // 3. Another 200 on the SAME keep-alive connection proves stream framing stayed intact.
        write!(stream, "GET /small.js HTTP/1.1\r\nHost: 127.0.0.1:{}\r\nConnection: close\r\n\r\n", srv.port).unwrap();
        let (h3, b3) = read_one(&mut stream, true);
        assert!(h3.starts_with("HTTP/1.1 200 OK"), "{h3}");
        assert_eq!(b3, b"small");
    }

    #[test]
    fn meta_cache_is_bounded_at_max_entries() {
        let server = Arc::new(tiny_http::Server::http("127.0.0.1:0").unwrap());
        let port = server.server_addr().to_ip().unwrap().port();
        let tag = make_etag();
        let header = tiny_http::Header::from_bytes("ETag", tag.as_bytes()).unwrap();
        let state = Arc::new(ServerState {
            port,
            resolve: |path: String| {
                Some(ResolvedAsset {
                    bytes: path.into_bytes(),
                    mime_type: "text/plain".into(),
                    csp_header: None,
                })
            },
            etag: Some((tag, header)),
            cache_control: tiny_http::Header::from_bytes("Cache-Control", "no-cache").unwrap(),
            meta_cache: RwLock::new(HashMap::new()),
        });
        let worker_server = Arc::clone(&server);
        let worker_state = Arc::clone(&state);
        let worker = std::thread::spawn(move || {
            for request in worker_server.incoming_requests() {
                worker_state.handle_request(request);
            }
        });

        let mut stream = TcpStream::connect(("127.0.0.1", port)).unwrap();
        stream.set_read_timeout(Some(Duration::from_secs(10))).unwrap();
        for i in 0..(MAX_META_CACHE + 20) {
            let path = if i == 0 { format!("/{}", "x".repeat(MAX_CACHE_PATH_BYTES)) } else { format!("/p/{i}") };
            write!(
                stream,
                "GET {path} HTTP/1.1\r\nHost: 127.0.0.1:{port}\r\nConnection: keep-alive\r\n\r\n"
            )
            .unwrap();
            let mut buf = Vec::new();
            let mut byte = [0u8; 1];
            let head_end = loop {
                stream.read_exact(&mut byte).unwrap();
                buf.push(byte[0]);
                if buf.ends_with(b"\r\n\r\n") {
                    break buf.len() - 4;
                }
            };
            let head = String::from_utf8(buf[..head_end].to_vec()).unwrap();
            let len: usize = header_value(&head, "Content-Length").unwrap().parse().unwrap();
            let mut body = vec![0u8; len];
            stream.read_exact(&mut body).unwrap();
            assert_eq!(body, path.as_bytes());
        }
        drop(stream);
        server.unblock();
        worker.join().unwrap();

        let cache = state.meta_cache.read().unwrap();
        assert_eq!(cache.len(), MAX_META_CACHE);
        assert!(cache.keys().all(|path| path.len() <= MAX_CACHE_PATH_BYTES));
    }
}
