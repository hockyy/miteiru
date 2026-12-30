//! Fixed local diagnostic for the installed app. No parameters, redirects,
//! proxies, real sharing state, viewer, profile, microphone or recognition.
use super::{Event, Features, Share};
use serde::Serialize;
use serde_json::{json, Value};
use std::{
    io,
    net::SocketAddr,
    sync::{Arc, Weak},
    time::{Duration, Instant},
};
use tauri::{Emitter, WebviewWindow};
use tokio::{
    io::{AsyncBufReadExt, AsyncReadExt, AsyncWriteExt, BufReader},
    net::TcpStream,
    sync::Mutex,
    time::timeout,
};

static GATE: Mutex<()> = Mutex::const_new(());
// A probe has its own isolated hub, independent of any real sharing session.
// This weak handle cannot extend the lifetime of the diagnostic or its listener.
static PROBE: std::sync::Mutex<Weak<std::sync::Mutex<super::Hub>>> = std::sync::Mutex::new(Weak::new());
const FAILED: &str = "The local caption sharing test failed.";
const SAMPLES: usize = 100;
type Reader = BufReader<TcpStream>;

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct Report {
    ok: bool,
    lines: usize,
    reconnect: bool,
    revoked: bool,
    discovery_record: bool,
    p50_us: u64,
    p95_us: u64,
}

pub(super) fn publish(event: &Event) {
    if let Some(hub) = PROBE.lock().unwrap().upgrade() {
        hub.lock().unwrap().publish(event);
    }
}

pub(super) async fn run(window: Option<&WebviewWindow>) -> Result<Report, &'static str> {
    let _gate = GATE
        .try_lock()
        .map_err(|_| "A local caption sharing test is already running.")?;
    let share = Share::default();
    let result = timeout(Duration::from_secs(5), exercise(&share, window)).await;
    *PROBE.lock().unwrap() = Weak::new();
    if let Some(task) = share.stop() {
        task.await.map_err(|_| FAILED)?;
    }
    result.map_err(|_| FAILED)?.map_err(|_| FAILED)
}

fn invalid() -> io::Error {
    io::Error::other(FAILED)
}

fn check(condition: bool) -> io::Result<()> {
    if condition {
        Ok(())
    } else {
        Err(invalid())
    }
}

pub(super) async fn send(addr: SocketAddr, method: &str, path: &str, headers: &str, body: &str) -> io::Result<Reader> {
    check(addr.ip().is_loopback())?;
    let mut socket = TcpStream::connect(addr).await?;
    let request = format!("{method} {path} HTTP/1.1\r\nHost: {addr}\r\n{headers}\r\n{body}");
    socket.write_all(request.as_bytes()).await?;
    Ok(BufReader::new(socket))
}

async fn line(reader: &mut Reader) -> io::Result<String> {
    let mut row = String::new();
    (&mut *reader).take(8192).read_line(&mut row).await?;
    check(row.ends_with('\n'))?;
    Ok(row)
}

pub(super) async fn headers(reader: &mut Reader, status: u16) -> io::Result<()> {
    check(line(reader).await?.starts_with(&format!("HTTP/1.1 {status} ")))?;
    while line(reader).await? != "\r\n" {}
    Ok(())
}

pub(super) async fn receive(reader: &mut Reader) -> io::Result<Value> {
    let kind = line(reader).await?;
    let id = line(reader).await?;
    let data = line(reader).await?;
    let value: Value = serde_json::from_str(data.strip_prefix("data: ").ok_or_else(invalid)?)?;
    let name = value["type"].as_str().ok_or_else(invalid)?;
    let session = value["sessionId"].as_str().ok_or_else(invalid)?;
    let seq = value["seq"].as_u64().ok_or_else(invalid)?;
    check(
        value["v"] == 1
            && kind == format!("event: {name}\n")
            && id == format!("id: {session}:{seq}\n")
            && line(reader).await? == "\n",
    )?;
    Ok(value)
}

async fn exercise(share: &Share, window: Option<&WebviewWindow>) -> io::Result<Report> {
    check(super::discovery::diagnostic())?;
    let status = share.start_on(None, Features::default(), 0).map_err(|_| invalid())?;
    let addr = status
        .local_url
        .as_deref()
        .and_then(|url| url.strip_prefix("http://"))
        .and_then(|host| host.strip_suffix("/viewer"))
        .and_then(|s| s.parse().ok())
        .ok_or_else(invalid)?;
    let hub = share.hub().map_err(|_| invalid())?;
    let code = hub.lock().unwrap().pairing.issue().map_err(|_| invalid())?.code;
    let body = json!({"code":code,"mode":"token"}).to_string();
    let fields = format!("Content-Type: application/json\r\nContent-Length: {}\r\n", body.len());
    let mut pair = send(addr, "POST", "/captions/v1/pair", &fields, &body).await?;
    headers(&mut pair, 200).await?;
    let mut response = String::new();
    pair.take(1024).read_to_string(&mut response).await?;
    let auth: Value = serde_json::from_str(&response)?;
    let token = auth["token"].as_str().ok_or_else(invalid)?;
    let fields = format!("Accept: text/event-stream\r\nAuthorization: Bearer {token}\r\n");
    let connect = || send(addr, "GET", "/captions/v1/events", &fields, "");
    let mut first = connect().await?;
    headers(&mut first, 200).await?;
    let initial = receive(&mut first).await?;
    check(initial["type"] == "snapshot" && initial["lines"] == json!([]))?;
    let audience = share.status().audience;
    if window.is_some() {
        *PROBE.lock().unwrap() = Arc::downgrade(&hub);
    }
    let publish = |mut data: Value| -> io::Result<()> {
        data["sessionId"] = json!(status.session_id);
        data["audience"] = json!(audience);
        data["atMs"] = json!(super::now_ms());
        let event: Event = serde_json::from_value(data)?;
        hub.lock().unwrap().publish(&event);
        Ok(())
    };
    let mut samples = [0; SAMPLES];
    let mut current = Value::Null;
    for (i, sample) in samples.iter_mut().enumerate() {
        let now = super::now_ms();
        current = json!({
            "utteranceId":"1", "revision":1, "text":format!("字幕テスト {i}"),
            "startedAtMs":now, "updatedAtMs":now, "final":true,
        });
        let start = Instant::now();
        if let Some(window) = window {
            // Same native event, worker reducer and asynchronous publication
            // path as real captions. No bridge to a microphone or user text.
            window
                .emit_to(
                    "main",
                    "caption-share-sample",
                    json!({
                        "sessionId":status.session_id,"audience":audience,"atMs":now,"index":i
                    }),
                )
                .map_err(|_| invalid())?;
        } else {
            // The Rust test measures transport without a webview.
            publish(json!({"type":"final","line":current}))?;
        }
        let event = receive(&mut first).await?;
        *sample = start.elapsed().as_micros() as u64;
        check(event["type"] == "final" && event["line"] == current)?;
        if i + 1 < SAMPLES {
            publish(json!({"type":"remove","utteranceId":"1"}))?;
            check(receive(&mut first).await?["type"] == "remove")?;
        }
    }
    // Keep one reader while reconnecting. Releasing the very last reader
    // intentionally clears the visible state and ends upstream demand.
    let mut anchor = connect().await?;
    headers(&mut anchor, 200).await?;
    check(receive(&mut anchor).await?["lines"] == json!([current]))?;
    drop(first);
    let mut again = connect().await?;
    headers(&mut again, 200).await?;
    let snapshot = receive(&mut again).await?;
    check(snapshot["type"] == "snapshot" && snapshot["lines"] == json!([current]))?;
    share.revoke().map_err(|_| invalid())?;
    check(again.read(&mut [0]).await? == 0 && anchor.read(&mut [0]).await? == 0)?;
    headers(&mut connect().await?, 401).await?;
    samples.sort_unstable();
    Ok(Report {
        ok: true,
        lines: SAMPLES,
        reconnect: true,
        revoked: true,
        discovery_record: true,
        p50_us: samples[SAMPLES / 2 - 1],
        p95_us: samples[SAMPLES * 95 / 100 - 1],
    })
}

#[cfg(test)]
#[tokio::test]
async fn diagnostic_is_private_and_leaves_an_existing_listener_alone() {
    let real = Share::default();
    let before = real.start_on(None, Features::default(), 0).unwrap();
    let (a, b) = tokio::join!(run(None), run(None));
    assert!(a.is_err() ^ b.is_err());
    let report = a.or(b).unwrap();
    assert!(report.ok && report.reconnect && report.revoked && report.lines == SAMPLES);
    assert!(report.p95_us >= report.p50_us);
    println!("Private diagnostic: p50 {} us, p95 {} us", report.p50_us, report.p95_us);
    assert_eq!(real.status().session_id, before.session_id);
    assert_eq!(real.status().subscribers.transcript, 0);
    real.stop().unwrap().await.unwrap();
}
