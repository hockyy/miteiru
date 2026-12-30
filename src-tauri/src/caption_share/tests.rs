use super::*;
use serde_json::{json, Value};
use std::time::{Duration, Instant};
use tokio::{
    io::{AsyncReadExt, AsyncWriteExt, BufReader},
    net::TcpStream,
    time::timeout,
};

const EVENTS: &str = "/captions/v1/events";
type Stream = BufReader<TcpStream>;

struct TestShare {
    share: Share,
    status: Status,
    addr: SocketAddr,
}

impl TestShare {
    fn new(features: Features) -> Self {
        let share = Share::default();
        assert!(!share.status().active);
        let status = share.start_on(None, features, 0).unwrap();
        let addr: SocketAddr = status
            .local_url
            .as_ref()
            .unwrap()
            .strip_prefix("http://")
            .unwrap()
            .strip_suffix("/viewer")
            .unwrap()
            .parse()
            .unwrap();
        assert!(addr.ip().is_loopback());
        assert!(status.phone_url.is_none());
        assert!(status.tailscale_ip.is_none());
        Self { share, status, addr }
    }

    fn code(&self) -> String {
        self.share.hub().unwrap().lock().unwrap().pairing.issue().unwrap().code
    }

    async fn call(&self, method: &str, path: &str, headers: &str, body: &str) -> Stream {
        self_test::send(self.addr, method, path, headers, body).await.unwrap()
    }

    async fn pair(&self, browser: bool) -> String {
        let code = self.code();
        let (body, origin) = if browser {
            (json!({"code":code}), format!("Origin: http://{}\r\n", self.addr))
        } else {
            (json!({"code":code,"mode":"token"}), String::new())
        };
        let body = body.to_string();
        let headers = format!(
            "{origin}Content-Type: application/json\r\nContent-Length: {}\r\n",
            body.len()
        );
        let mut socket = self.call("POST", "/captions/v1/pair", &headers, &body).await;
        let mut response = String::new();
        timeout(Duration::from_secs(2), socket.read_to_string(&mut response))
            .await
            .unwrap()
            .unwrap();
        assert!(!response.contains("\"code\""));
        if browser {
            assert!(response.starts_with("HTTP/1.1 204"));
            assert!(response.contains("; Path=/captions/v1/; HttpOnly; SameSite=Strict"));
            let cookie = response
                .split_once("Set-Cookie: ")
                .unwrap()
                .1
                .split(';')
                .next()
                .unwrap();
            format!("Cookie: {cookie}\r\nOrigin: http://{}\r\n", self.addr)
        } else {
            assert!(response.starts_with("HTTP/1.1 200"));
            let token: Value = serde_json::from_str(response.split_once("\r\n\r\n").unwrap().1).unwrap();
            format!("Authorization: Bearer {}\r\n", token["token"].as_str().unwrap())
        }
    }

    async fn get(&self, path: &str, headers: &str, expected: u16) -> Stream {
        let mut socket = self.call("GET", path, headers, "").await;
        timeout(Duration::from_secs(2), self_test::headers(&mut socket, expected))
            .await
            .unwrap()
            .unwrap();
        socket
    }

    async fn subscribe(&self, auth: &str, query: &str) -> Stream {
        self.get(
            &format!("{EVENTS}{query}"),
            &format!("{auth}Accept: text/event-stream\r\n"),
            200,
        )
        .await
    }

    fn emit(&self, mut fields: Value) {
        let current = self.share.status();
        if fields.get("audience").is_none() {
            fields["audience"] = json!(current.audience);
        }
        if fields["type"] == "analysis" && fields.get("analysisAudience").is_none() {
            fields["analysisAudience"] = json!(current.analysis_audience);
        }
        if fields["type"] == "translation" && fields.get("translationAudience").is_none() {
            fields["translationAudience"] = json!(current.translation_audience);
        }
        fields["sessionId"] = json!(self.status.session_id);
        fields["atMs"] = json!(now_ms());
        let event: Event = serde_json::from_value(fields).unwrap();
        self.share.hub().unwrap().lock().unwrap().publish(&event);
    }

    async fn stop(&self) {
        timeout(Duration::from_secs(2), self.share.stop().unwrap())
            .await
            .unwrap()
            .unwrap();
        assert!(!self.share.status().active);
    }
}

async fn event(socket: &mut Stream) -> Value {
    let data = timeout(Duration::from_secs(2), self_test::receive(socket))
        .await
        .unwrap()
        .unwrap();
    for key in ["audience", "analysisAudience", "translationAudience"] {
        assert!(data.get(key).is_none());
    }
    data
}

fn line(kind: &str, revision: usize, text: &str) -> Value {
    let now = now_ms();
    json!({"type":kind, "line":{"utteranceId":"u1", "revision":revision, "startedAtMs":now,
        "updatedAtMs":now, "final":kind=="final", "text":text}})
}

#[tokio::test]
async fn loopback_accepts_only_paired_scoped_readers() {
    let app = TestShare::new(Features::default());
    let sse = "Accept: text/event-stream\r\n";
    app.get(EVENTS, &format!("{sse}Origin: http://{}\r\n", app.addr), 401)
        .await;
    app.get(EVENTS, &format!("{sse}Origin: https://example.invalid\r\n"), 403)
        .await;
    app.get(EVENTS, &format!("{sse}Host: {}\r\n", app.addr), 400).await;
    app.get("/v1/events", sse, 404).await;
    app.get("/captions/v1/events?token=forbidden", sse, 400).await;
    let bearer = app.pair(false).await;
    let cookie = app.pair(true).await;
    app.get(EVENTS, &bearer, 406).await;
    for query in ["?analysis=1", "?translate=en"] {
        app.get(&format!("{EVENTS}{query}"), &format!("{bearer}{sse}"), 403)
            .await;
    }
    assert_eq!(app.share.status().subscribers.transcript, 0);
    let mut browser = app.subscribe(&cookie, "").await;
    assert_eq!(event(&mut browser).await["lines"], json!([]));
    let mut client = app.subscribe(&bearer, "").await;
    assert_eq!(event(&mut client).await["features"]["analysis"], false);
    assert_eq!(app.share.status().subscribers.transcript, 2);
    app.emit(line("appear", 1, "試験\nid: 777"));
    let first = event(&mut browser).await;
    assert_eq!(first, event(&mut client).await);
    assert_eq!(first["line"]["text"], "試験\nid: 777");
    let next = app.share.revoke().unwrap();
    assert_ne!(next.session_id, app.status.session_id);
    assert_eq!(next.subscribers.transcript, 0);
    for (mut socket, auth) in [(browser, cookie), (client, bearer)] {
        let mut byte = [0u8; 1];
        assert_eq!(
            timeout(Duration::from_secs(2), socket.read(&mut byte))
                .await
                .unwrap()
                .unwrap(),
            0
        );
        app.get(EVENTS, &format!("{auth}{sse}"), 401).await;
    }
    let mut fresh = app.subscribe(&app.pair(false).await, "").await;
    app.emit(line("appear", 1, "obsolete session"));
    assert_eq!(event(&mut fresh).await["lines"], json!([]));
    app.stop().await;
    assert_eq!(fresh.read(&mut [0]).await.unwrap(), 0);
}

async fn counts(app: &TestShare, n: usize) {
    let mut updates = app.share.updates.subscribe();
    timeout(Duration::from_secs(2), async {
        while updates.borrow_and_update().subscribers.transcript != n {
            updates.changed().await.unwrap();
        }
    })
    .await
    .unwrap();
}

#[tokio::test]
async fn reconnect_gets_current_filtered_state_and_disconnect_releases_demand() {
    let app = TestShare::new(Features {
        analysis: true,
        translation_target: Some("en".to_string()),
    });
    let auth = app.pair(false).await;
    let query = "?translate=en&analysis=1";
    let mut all = app.subscribe(&auth, query).await;
    let snapshot = event(&mut all).await;
    assert_eq!(snapshot["type"], "snapshot");
    assert_eq!(snapshot["live"], false);
    assert_eq!(snapshot["lang"], "");
    assert_eq!(snapshot["features"], json!({"analysis":true, "translationTarget":"en"}));
    let mut raw = app.subscribe(&auth, "").await;
    event(&mut raw).await;
    let counts_now = app.share.status().subscribers;
    assert_eq!(
        (
            counts_now.transcript,
            counts_now.analysis,
            counts_now.translations["en"]
        ),
        (2, 1, 1)
    );
    let status = json!({"type":"status","lang":"ja","live":true});
    app.emit(status.clone());
    app.emit(line("appear", 1, "猫"));
    app.emit(line("revise", 2, "猫 猫"));
    app.emit(line("final", 2, "猫 猫"));
    let mut seq = 0;
    for kind in ["status", "appear", "revise", "final"] {
        let data = event(&mut all).await;
        assert_eq!(data, event(&mut raw).await);
        assert_eq!(data["type"], kind);
        assert!(data["seq"].as_u64().unwrap() > seq);
        seq = data["seq"].as_u64().unwrap();
    }
    let tokens = json!([{"id":"a", "text":"猫","start":0,"end":1},{"id":"b", "text":"猫","start":2,"end":3}]);
    let analysis = json!({"type":"analysis","utteranceId":"u1","revision":2,"baseRevision":1,
        "tokens":tokens,"insert":tokens,"update":[],"remove":[]});
    let translation = json!({"type":"translation","utteranceId":"u1","revision":2,"target":"en","text":"cat cat"});
    app.emit(json!({"type":"translation","utteranceId":"u1","revision":1,"target":"en","text":"obsolete"}));
    app.emit(json!({"type":"translation","utteranceId":"u1","revision":2,"target":"ja","text":"not subscribed"}));
    app.emit(analysis.clone());
    app.emit(translation.clone());
    assert_eq!(event(&mut all).await["tokens"], tokens);
    assert_eq!(event(&mut all).await["text"], "cat cat");
    let reconnect = format!("{auth}Last-Event-ID: old:1\r\n");
    let mut extra = app.subscribe(&reconnect, query).await;
    let fresh = event(&mut extra).await;
    assert_eq!(fresh["live"], true);
    assert_eq!(fresh["lang"], "ja");
    assert_eq!(fresh["lines"][0]["text"], "猫 猫");
    assert_eq!(fresh["analysis"][0]["tokens"], tokens);
    assert_eq!(fresh["analysis"][0]["baseRevision"], Value::Null);
    assert_eq!(fresh["translations"][0]["text"], "cat cat");
    let mut basic = app.subscribe(&reconnect, "").await;
    let fresh = event(&mut basic).await;
    assert_eq!(fresh["analysis"], json!([]));
    assert_eq!(fresh["translations"], json!([]));
    drop((basic, extra, all));
    counts(&app, 1).await;
    let reduced = app.share.status().subscribers;
    assert_eq!(reduced.analysis, 0);
    assert!(reduced.translations.is_empty());
    app.emit(analysis.clone());
    app.emit(translation.clone());
    let mut again = app.subscribe(&auth, query).await;
    let fresh = event(&mut again).await;
    assert_eq!(fresh["analysis"], json!([]));
    assert_eq!(fresh["translations"], json!([]));
    assert_eq!(app.share.status().analysis_audience, 2);
    assert_eq!(app.share.status().translation_audience, 2);
    let mut old_analysis = analysis.clone();
    old_analysis["analysisAudience"] = json!(1);
    let mut old_translation = translation.clone();
    old_translation["translationAudience"] = json!(1);
    app.emit(old_analysis);
    app.emit(old_translation);
    app.emit(json!({"type":"remove","utteranceId":"u1"}));
    app.emit(translation);
    app.emit(analysis);
    app.emit(json!({"type":"reset"}));
    for expected in ["remove", "reset"] {
        assert_eq!(event(&mut raw).await["type"], expected);
        assert_eq!(event(&mut again).await["type"], expected);
    }
    app.emit(line("appear", 3, "visible"));
    event(&mut raw).await;
    event(&mut again).await;
    drop((raw, again));
    counts(&app, 0).await;
    app.emit(status);
    app.emit(line("final", 4, "private during idle"));
    let mut after_idle = app.subscribe(&auth, "").await;
    let fresh = event(&mut after_idle).await;
    assert_eq!(fresh["lang"], "");
    assert_eq!(fresh["live"], false);
    assert_eq!(fresh["lines"], json!([]));
    assert_eq!(app.share.status().audience, 2);
    let mut stale_line = line("final", 1, "stale");
    stale_line["audience"] = json!(1);
    app.emit(stale_line);
    app.emit(json!({"type":"status","lang":"ja","live":true}));
    assert_eq!(event(&mut after_idle).await["type"], "status");
    app.stop().await;
}

#[tokio::test]
async fn full_queue_sheds_only_the_slow_subscriber() {
    let app = TestShare::new(Features::default());
    let auth = app.pair(false).await;
    let mut fast = app.subscribe(&auth, "").await;
    event(&mut fast).await;
    let token = auth.trim().strip_prefix("Authorization: Bearer ").unwrap();
    let hub = app.share.hub().unwrap();
    let mut stalled = Hub::subscribe(&hub, Features::default(), token, true, app.addr).unwrap();
    assert_eq!(app.share.status().subscribers.transcript, 2);
    // Leave the second receiver deliberately undrained. This avoids any
    // dependency on Windows' negotiated TCP receive window.
    for revision in 1..=QUEUE_SIZE {
        app.emit(line("revise", revision, "認識"));
        assert_eq!(event(&mut fast).await["line"]["revision"], revision);
    }
    assert!(stalled
        .cancel
        .try_recv()
        .is_err_and(|e| e == oneshot::error::TryRecvError::Closed));
    assert_eq!(app.share.status().subscribers.transcript, 1);
    app.emit(line("final", QUEUE_SIZE, "認識"));
    assert_eq!(event(&mut fast).await["type"], "final");
    app.stop().await;
}

#[tokio::test]
async fn synthetic_loopback_latency_and_idle() {
    let app = TestShare::new(Features::default());
    let auth = app.pair(false).await;
    let mut receiver = app.subscribe(&auth, "").await;
    let initial = event(&mut receiver).await;
    let mut byte = [0u8; 1];
    let mut updates = app.share.updates.subscribe();
    assert!(timeout(Duration::from_millis(250), receiver.read(&mut byte))
        .await
        .is_err());
    assert!(!updates.has_changed().unwrap());
    let mut samples = Vec::new();
    for i in 1..=200 {
        let input = line(
            if i == 1 { "appear" } else { "revise" },
            i,
            &format!("音声認識のテスト {i}"),
        );
        let start = Instant::now();
        app.emit(input);
        let received = event(&mut receiver).await;
        samples.push(start.elapsed().as_micros());
        assert_eq!(received["seq"], initial["seq"].as_u64().unwrap() + i as u64);
    }
    samples.sort_unstable();
    println!("200 synthetic Rust publish-to-parsed-event loopback samples: p50 {} us, p95 {} us. Idle 250 ms: zero SSE bytes, zero demand changes.", samples[99], samples[189]);
    drop(receiver);
    updates.changed().await.unwrap();
    counts(&app, 0).await;
    app.stop().await;
}

#[tokio::test]
async fn interface_removal_closes_all_clients_and_clears_status() {
    // Inject only the OS notification. All real sockets stay on loopback.
    let local = network::bind(Ipv4Addr::LOCALHOST, 0).unwrap();
    let addr = local.local_addr().unwrap();
    let (monitor, remove) = network::Monitor::simulated();
    let status = Status {
        active: true,
        session_id: Some("simulation".into()),
        ..Status::default()
    };
    let (updates, observer) = watch::channel(status.clone());
    let hub = Hub::new(status, updates);
    let token = {
        let mut state = hub.lock().unwrap();
        let code = state.pairing.issue().unwrap();
        state.pairing.exchange(&code.code, addr, true).unwrap()
    };
    let (_stop, done) = oneshot::channel();
    let task = tokio::spawn(http::serve(hub, local, None, Some(monitor), done));
    let fields = format!("Accept: text/event-stream\r\nAuthorization: Bearer {token}\r\n");
    let mut socket = self_test::send(addr, "GET", EVENTS, &fields, "").await.unwrap();
    self_test::headers(&mut socket, 200).await.unwrap();
    event(&mut socket).await;
    assert_eq!(observer.borrow().subscribers.transcript, 1);
    remove();
    timeout(Duration::from_secs(2), task).await.unwrap().unwrap();
    let status = observer.borrow().clone();
    assert_eq!(status.reason, Some(network::UNAVAILABLE));
    assert!(!status.active && status.session_id.is_none());
    assert_eq!(status.subscribers.transcript, 0);
    assert_eq!(socket.read(&mut [0]).await.unwrap(), 0);
}

#[tokio::test]
async fn listener_rejects_invalid_choices_limits_clients_and_cancels_partial_requests() {
    let occupied = network::bind(Ipv4Addr::LOCALHOST, 0).unwrap();
    let reserved = occupied.local_addr().unwrap().port();
    let share = Share::default();
    for ip in [
        Ipv4Addr::UNSPECIFIED,
        Ipv4Addr::LOCALHOST,
        Ipv4Addr::new(192, 168, 1, 9),
    ] {
        assert!(share.start_on(Some(ip), Features::default(), 0).is_err());
        assert!(!share.status().active);
    }
    let status = share.start_on(None, Features::default(), reserved).unwrap();
    assert!(!status.local_url.unwrap().contains(&format!(":{reserved}/")));
    share.stop().unwrap().await.unwrap();

    let app = TestShare::new(Features::default());
    let auth = app.pair(false).await;
    let mut readers = Vec::new();
    for _ in 0..MAX_CLIENTS {
        let mut reader = app.subscribe(&auth, "").await;
        event(&mut reader).await;
        readers.push(reader);
    }
    app.get(EVENTS, &format!("Accept: text/event-stream\r\n{auth}"), 503)
        .await;
    assert_eq!(app.share.status().subscribers.transcript, MAX_CLIENTS);
    let mut partial = TcpStream::connect(app.addr).await.unwrap();
    partial.write_all(b"POST /captions/v1/pair HTTP/1.1\r\n").await.unwrap();
    app.stop().await;
    assert!(!matches!(
        timeout(Duration::from_secs(1), partial.read(&mut [0])).await,
        Err(_) | Ok(Ok(1))
    ));
}

#[tokio::test]
async fn only_bundled_assets_with_no_cache_or_cross_origin_access() {
    let app = TestShare::new(Features::default());
    for (path, media) in [
        ("/viewer", "text/html"),
        ("/obs", "text/html"),
        ("/obs?preview=1", "text/html"),
        ("/viewer.css", "text/css"),
        ("/viewer.js", "text/javascript"),
    ] {
        let mut socket = app.call("GET", path, "", "").await;
        let mut response = String::new();
        timeout(Duration::from_secs(2), socket.read_to_string(&mut response))
            .await
            .unwrap()
            .unwrap();
        let (head, body) = response.split_once("\r\n\r\n").unwrap();
        assert!(head.starts_with("HTTP/1.1 200"));
        assert!(head.contains(&format!("Content-Type: {media}; charset=utf-8")));
        assert!(head.contains("Cache-Control: no-store"));
        assert!(head.contains("frame-ancestors 'none'"));
        assert!(!head.contains("Access-Control-Allow-Origin"));
        assert!(!head.contains("Set-Cookie"));
        assert!(!body.is_empty());
        if media == "text/html" {
            assert!(body.contains("src=\"/viewer.js\""));
            assert!(body.contains("href=\"/viewer.css\""));
        }
    }
    assert_eq!(app.share.status().subscribers.transcript, 0);
    app.stop().await;
}

#[tokio::test]
async fn browser_exchange_requires_exact_origin_and_a_fresh_challenge() {
    let app = TestShare::new(Features::default());
    let code = app.code();
    let body = json!({"code":code}).to_string();
    let fields = format!("Content-Type: application/json\r\nContent-Length: {}\r\n", body.len());
    let exchange = |fields| app.call("POST", "/captions/v1/pair", fields, &body);
    self_test::headers(&mut exchange(&fields).await, 403).await.unwrap();
    let foreign = format!("{fields}Origin: https://elsewhere.invalid\r\n");
    self_test::headers(&mut exchange(&foreign).await, 403).await.unwrap();
    let matching = format!("{fields}Origin: http://{}\r\n", app.addr);
    self_test::headers(&mut exchange(&matching).await, 204).await.unwrap();
    self_test::headers(&mut exchange(&matching).await, 401).await.unwrap();
    let outstanding = json!({"code":app.code()}).to_string();
    app.share.revoke().unwrap();
    let mut after_revoke = app.call("POST", "/captions/v1/pair", &matching, &outstanding).await;
    self_test::headers(&mut after_revoke, 401).await.unwrap();
    assert_eq!(app.share.status().subscribers.transcript, 0);
    app.stop().await;
}
