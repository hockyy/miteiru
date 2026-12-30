//! One bounded HTTP/1.1 request per connection, with no proxy, file server,
//! CORS, compression, chunked inputs or buffered response writers. An SSE
//! stream ends on EOF, cancellation, send timeout or a full subscriber queue.
use super::{network, Features, Hub, Shared, Subscription};
use serde::Deserialize;
use socket2::{SockRef, TcpKeepalive};
use std::{
    io,
    net::{IpAddr, SocketAddr},
    time::Duration,
};
use tokio::{
    io::{AsyncReadExt, AsyncWriteExt},
    net::{TcpListener, TcpStream},
    sync::oneshot,
    task::JoinSet,
    time::timeout,
};

const MAX_CONNECTIONS: usize = 32;
const MAX_HEADERS: usize = 8192;
const MAX_BODY: usize = 128;
const IO_LIMIT: Duration = Duration::from_secs(5);
const PAIR: &str = "/captions/v1/pair";
const EVENTS: &str = "/captions/v1/events";
const COOKIE: &str = "miteiru_caption";
const POLICY: &str = concat!(
    "Connection: close\r\nCache-Control: no-store, no-transform\r\n",
    "X-Content-Type-Options: nosniff\r\nX-Frame-Options: DENY\r\n",
    "Referrer-Policy: same-origin\r\nCross-Origin-Resource-Policy: same-origin\r\n",
    "Content-Security-Policy: default-src 'none'; script-src 'self'; style-src 'self'; ",
    "connect-src 'self'; base-uri 'none'; frame-ancestors 'none'; form-action 'none'\r\n",
);

async fn accept_remote(remote: &Option<TcpListener>) -> io::Result<(TcpStream, SocketAddr)> {
    match remote {
        Some(listener) => listener.accept().await,
        None => std::future::pending().await,
    }
}

pub(super) async fn serve(
    hub: Shared,
    local: TcpListener,
    remote: Option<TcpListener>,
    mut monitor: Option<network::Monitor>,
    mut stop: oneshot::Receiver<()>,
) {
    let mut requests = JoinSet::new();
    let reason = loop {
        let accepted = tokio::select! {
            biased;
            _ = &mut stop => break None,
            _ = network::lost(&mut monitor) => break Some(network::UNAVAILABLE),
            _ = requests.join_next(), if !requests.is_empty() => continue,
            local = local.accept() => local,
            remote = accept_remote(&remote) => remote,
        };
        let (socket, peer) = match accepted {
            Ok(connection) => connection,
            Err(e)
                if matches!(
                    e.kind(),
                    io::ErrorKind::ConnectionReset | io::ErrorKind::ConnectionAborted
                ) =>
            {
                continue
            }
            Err(_) => break Some("Caption listener stopped."),
        };
        if requests.len() >= MAX_CONNECTIONS {
            continue;
        }
        let Ok(listener) = socket.local_addr() else {
            continue;
        };
        if !valid_peer(listener.ip(), peer.ip()) {
            continue;
        }
        let hub = hub.clone();
        requests.spawn(async move { connection(socket, listener, hub).await });
    };
    hub.lock().unwrap().stop(reason);
    drop((local, remote));
    requests.shutdown().await;
}

fn valid_peer(listener: IpAddr, peer: IpAddr) -> bool {
    match (listener, peer) {
        (IpAddr::V4(local), IpAddr::V4(remote)) if local.is_loopback() => remote.is_loopback(),
        (IpAddr::V4(local), IpAddr::V4(remote)) => network::is_tailnet(local) && network::is_tailnet(remote),
        _ => false,
    }
}

pub(super) fn valid_target(target: &str) -> bool {
    !target.is_empty()
        && target.len() <= 35
        && target.as_bytes()[0].is_ascii_alphabetic()
        && target
            .split('-')
            .all(|part| !part.is_empty() && part.bytes().all(|b| b.is_ascii_alphanumeric()))
}

fn features(query: Option<&str>) -> Result<Features, u16> {
    let mut features = Features::default();
    if let Some(query) = query {
        for part in query.split('&') {
            match part.split_once('=') {
                Some(("analysis", "1")) if !features.analysis => features.analysis = true,
                Some(("translate", target)) if features.translation_target.is_none() && valid_target(target) => {
                    features.translation_target = Some(target.to_owned());
                }
                _ => return Err(400),
            }
        }
    }
    Ok(features)
}

enum Request {
    Asset(&'static str, &'static [u8]),
    Pair {
        len: usize,
        browser: bool,
    },
    Events {
        token: String,
        bearer: bool,
        features: Features,
    },
}

fn parse(bytes: &[u8], listener: SocketAddr) -> Result<Request, u16> {
    let mut slots = [httparse::EMPTY_HEADER; 48];
    let mut request = httparse::Request::new(&mut slots);
    if request.parse(bytes).map_err(|_| 400u16)? != httparse::Status::Complete(bytes.len())
        || request.version != Some(1)
    {
        return Err(400);
    }
    let header = |name: &str| -> Result<Option<&str>, u16> {
        let mut values = request.headers.iter().filter(|h| h.name.eq_ignore_ascii_case(name));
        let value = values
            .next()
            .map(|h| std::str::from_utf8(h.value))
            .transpose()
            .map_err(|_| 400u16)?;
        if values.next().is_some() {
            return Err(400);
        }
        Ok(value)
    };
    if header("Host")? != Some(listener.to_string().as_str()) {
        return Err(421);
    }
    let origin = format!("http://{listener}");
    let from = header("Origin")?;
    if from.is_some_and(|value| value != origin) {
        return Err(403);
    }
    if header("Transfer-Encoding")?.is_some() || header("Expect")?.is_some() {
        return Err(400);
    }
    let length = header("Content-Length")?.unwrap_or("0");
    if !length.bytes().all(|b| b.is_ascii_digit()) {
        return Err(400);
    }
    let len = length.parse::<usize>().map_err(|_| 400u16)?;
    if len > MAX_BODY {
        return Err(413);
    }
    let path = request.path.ok_or(400u16)?;
    if request.method == Some("GET") {
        if len != 0 {
            return Err(400);
        }
        match path {
            "/viewer" => {
                return Ok(Request::Asset(
                    "text/html",
                    include_bytes!("../../caption-viewer/viewer.html"),
                ))
            }
            "/obs" | "/obs?preview=1" if listener.ip().is_loopback() => {
                return Ok(Request::Asset(
                    "text/html",
                    include_bytes!("../../caption-viewer/obs.html"),
                ));
            }
            "/viewer.css" => {
                return Ok(Request::Asset(
                    "text/css",
                    include_bytes!("../../caption-viewer/viewer.css"),
                ))
            }
            "/viewer.js" => {
                return Ok(Request::Asset(
                    "text/javascript",
                    include_bytes!("../../caption-viewer/viewer.js"),
                ))
            }
            _ => (),
        }
    }
    let site = header("Sec-Fetch-Site")?;
    let referer = header("Referer")?;
    if site.is_some_and(|s| s != "same-origin") || referer.is_some_and(|r| !r.starts_with(&format!("{origin}/"))) {
        return Err(403);
    }
    if request.method == Some("POST") && path == PAIR {
        let media = header("Content-Type")?.unwrap_or("").split(';').next().unwrap_or("");
        if !media.eq_ignore_ascii_case("application/json") {
            return Err(415);
        }
        if from.is_none() && (site.is_some() || referer.is_some()) {
            return Err(403);
        }
        return Ok(Request::Pair {
            len,
            browser: from.is_some(),
        });
    }
    let (base, query) = path.split_once('?').map_or((path, None), |(p, q)| (p, Some(q)));
    if request.method != Some("GET") || base != EVENTS {
        return Err(404);
    }
    if header("Accept")? != Some("text/event-stream") {
        return Err(406);
    }
    let features = features(query)?;
    let (token, bearer) = if let Some(auth) = header("Authorization")? {
        if from.is_some() || site.is_some() || referer.is_some() {
            return Err(403);
        }
        (auth.strip_prefix("Bearer ").ok_or(401u16)?, true)
    } else {
        // Same-origin EventSource may omit Origin. Require positive browser
        // provenance even then, including on non-secure-context Tailnet HTTP.
        if from.is_none() && site.is_none() && referer.is_none() {
            return Err(403);
        }
        let mut cookies = header("Cookie")?
            .unwrap_or("")
            .split(';')
            .filter_map(|c| c.trim().split_once('='))
            .filter(|(k, _)| *k == COOKIE);
        let (_, token) = cookies.next().ok_or(401u16)?;
        if cookies.next().is_some() {
            return Err(401);
        }
        (token, false)
    };
    Ok(Request::Events {
        token: token.to_owned(),
        bearer,
        features,
    })
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Exchange {
    code: String,
    mode: Option<String>,
}

enum Response {
    Reply(u16, &'static str, Vec<u8>, String),
    Stream(Subscription),
}

async fn request(socket: &mut TcpStream, listener: SocketAddr, hub: &Shared) -> Result<Response, u16> {
    let mut bytes = [0; MAX_HEADERS];
    let mut used: usize = 0;
    let end = loop {
        let start = used.saturating_sub(3);
        let n = socket.read(&mut bytes[used..]).await.map_err(|_| 400u16)?;
        if n == 0 {
            return Err(400);
        }
        used += n;
        if let Some(offset) = bytes[start..used].windows(4).position(|b| b == b"\r\n\r\n") {
            break start + offset + 4;
        }
        if used == MAX_HEADERS {
            return Err(431);
        }
    };
    let request = parse(&bytes[..end], listener)?;
    let already = &bytes[end..used];
    match request {
        Request::Pair { len, browser } => {
            if already.len() > len {
                return Err(400);
            }
            let mut body = [0; MAX_BODY];
            body[..already.len()].copy_from_slice(already);
            socket
                .read_exact(&mut body[already.len()..len])
                .await
                .map_err(|_| 400u16)?;
            let exchange: Exchange = serde_json::from_slice(&body[..len]).map_err(|_| 400u16)?;
            let bearer = match (browser, exchange.mode.as_deref()) {
                (true, None) => false,
                (false, Some("token")) => true,
                _ => return Err(403),
            };
            let token = hub
                .lock()
                .unwrap()
                .pairing
                .exchange(&exchange.code, listener, bearer)
                .ok_or(401u16)?;
            if bearer {
                let json = serde_json::json!({ "token": token }).to_string();
                Ok(Response::Reply(
                    200,
                    "application/json",
                    json.into_bytes(),
                    String::new(),
                ))
            } else {
                let cookie = format!("Set-Cookie: {COOKIE}={token}; Path=/captions/v1/; HttpOnly; SameSite=Strict\r\n");
                Ok(Response::Reply(204, "text/plain", Vec::new(), cookie))
            }
        }
        _ if !already.is_empty() => Err(400),
        Request::Asset(media, asset) => Ok(Response::Reply(200, media, asset.to_vec(), String::new())),
        Request::Events {
            features,
            token,
            bearer,
        } => Hub::subscribe(hub, features, &token, bearer, listener).map(Response::Stream),
    }
}

async fn connection(mut socket: TcpStream, listener: SocketAddr, hub: Shared) {
    let Ok(result) = timeout(IO_LIMIT, request(&mut socket, listener, &hub)).await else {
        return;
    };
    match result.unwrap_or_else(|status| Response::Reply(status, "text/plain", Vec::new(), String::new())) {
        Response::Reply(status, media, body, extra) => {
            let reason = match status {
                200 => "OK",
                204 => "No Content",
                _ => "Rejected",
            };
            let length = if status == 204 {
                String::new()
            } else {
                format!("Content-Length: {}\r\n", body.len())
            };
            let header = format!(
                "HTTP/1.1 {status} {reason}\r\n{POLICY}{extra}Content-Type: {media}; charset=utf-8\r\n{length}\r\n"
            );
            let _ = timeout(IO_LIMIT, async {
                socket.write_all(header.as_bytes()).await?;
                socket.write_all(&body).await
            })
            .await;
        }
        Response::Stream(mut subscription) => {
            // Kernel probes detect silent network loss. No periodic SSE
            // events, application-level pings or upstream work while idle.
            let keepalive = TcpKeepalive::new()
                .with_time(Duration::from_secs(30))
                .with_interval(Duration::from_secs(5))
                .with_retries(3);
            let sock = SockRef::from(&socket);
            if socket.set_nodelay(true).is_err()
                || sock.set_tcp_keepalive(&keepalive).is_err()
                || sock.set_send_buffer_size(32 * 1024).is_err()
            {
                return;
            }
            let (mut reader, mut writer) = socket.split();
            let mut byte = [0u8; 1];
            let header = format!("HTTP/1.1 200 OK\r\n{POLICY}Content-Type: text/event-stream; charset=utf-8\r\nX-Accel-Buffering: no\r\n\r\n");
            tokio::select! {
                biased;
                _ = &mut subscription.cancel => (),
                _ = reader.read(&mut byte) => (),
                _ = async {
                    if !matches!(timeout(IO_LIMIT, writer.write_all(header.as_bytes())).await, Ok(Ok(()))) { return; }
                    while let Some(frame) = subscription.queue.recv().await {
                        if subscription.queue.is_closed() { break; }
                        // Tokio's TCP writer is unbuffered: return each complete
                        // frame to the kernel immediately, never wait for a batch.
                        if !matches!(timeout(IO_LIMIT, writer.write_all(&frame)).await, Ok(Ok(()))) { break; }
                    }
                } => (),
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn strict_route_host_origin_and_framing_rules() {
        let remote: SocketAddr = "100.64.4.1:47823".parse().unwrap();
        let local: SocketAddr = "127.0.0.1:47823".parse().unwrap();
        assert!(valid_peer(remote.ip(), "100.65.1.2".parse().unwrap()));
        assert!(!valid_peer(remote.ip(), "192.168.1.9".parse().unwrap()));
        assert!(!valid_peer(local.ip(), remote.ip()));
        let check = |method: &str, host: &str, path: &str, other: &str| {
            let bytes = format!("{method} {path} HTTP/1.1\r\nHost: {host}\r\n{other}\r\n");
            parse(bytes.as_bytes(), remote).err()
        };
        let host = remote.to_string();
        for path in [
            "/obs",
            "/obs?preview=1",
            "/viewer?code=123456",
            "/../viewer",
            "/captions/v1/pair?token=x",
        ] {
            assert_eq!(check("GET", &host, path, ""), Some(404));
        }
        for bad in [
            "100.64.4.1:047823",
            "100.64.4.1:47822",
            "localhost:47823",
            "127.0.0.1:47823",
            "example.com:47823",
        ] {
            assert_eq!(check("GET", bad, "/viewer", ""), Some(421));
        }
        let sse = "Accept: text/event-stream\r\nCookie: miteiru_caption=synthetic\r\n";
        for bad in [
            "Origin: null",
            "Origin: https://100.64.4.1:47823",
            "Referer: http://100.64.4.1:47823.invalid/",
            "Sec-Fetch-Site: cross-site",
            "Origin: http://100.64.4.1:47823\r\nOrigin: null",
        ] {
            assert!(check("GET", &host, EVENTS, &format!("{sse}{bad}\r\n")).is_some());
        }
        assert_eq!(check("GET", &host, EVENTS, sse), Some(403));
        assert_eq!(
            check("GET", &host, EVENTS, &format!("{sse}Referer: http://{host}/viewer\r\n")),
            None
        );
        assert_eq!(
            check("GET", &host, EVENTS, &format!("{sse}Sec-Fetch-Site: same-origin\r\n")),
            None
        );
        for query in [
            "analysis=0",
            "analysis=1&analysis=1",
            "translate=en&translate=ja",
            "translate=",
            "translate=a%20b",
        ] {
            assert!(features(Some(query)).is_err());
        }
        for bad in [
            "Transfer-Encoding: chunked",
            "Content-Length: 129",
            "Content-Length: 10\r\nContent-Length: 10",
            "Content-Length: +4",
            "Origin: http://127.0.0.1:47823",
        ] {
            assert!(check(
                "POST",
                &host,
                PAIR,
                &format!("Content-Type: application/json\r\n{bad}\r\n")
            )
            .is_some());
        }
    }
}
