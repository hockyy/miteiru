# Share live captions from Windows

Miteiru shares active caption lines, including full phrases that may be clipped on the PC. Viewers receive no audio, history or playback controls. They can record what they see, including your speech if you caption your microphone. Keep the pairing window out of recordings.

To follow a voice assistant speaking on this PC, choose a supported Windows output or app audio source and check the words in Miteiru first. A phone receives only what the PC transcribes. It cannot supply audio from a call or assistant running on another device.

## Start on the PC

1. On Home, choose your language and **Live captions**, then select an audio source. **Start captions** (or **Start mic captions**) begins recognition independently of sharing.
2. Choose **Share**. In the video player, use **Live caption settings → Share with a phone or OBS**.
3. Choose **Only this PC** for local use. For a phone, connect both devices to the same Tailscale network, select **This PC and my Tailscale devices**, and choose the PC’s Tailscale IPv4 address. Use **Check again** if it is missing.
4. Choose any extras, then **Start sharing**. Use the exact addresses shown. The port can change if 47823 is busy.

Choose **Show a pairing code** for each new browser profile or client. The six digits work once, expire after two minutes and become invalid after five wrong guesses across all clients. **New code** replaces the previous code.

### Miteiru for iPhone

1. Start a Tailscale share on the PC. Check the **On your phone** address. Open **Captions** in Miteiru on the iPhone. Both devices need Tailscale, even on the same Wi-Fi.
2. On a trusted local network, choose **Make discoverable for 2 minutes** on Windows, then **Find Nearby** on iPhone. Allow Local Network access if you want to browse. Select the PC by its address and port. Discovery is off by default. **Stop discovery** hides the announcement and leaves paired viewers connected.
3. Away from home, or if discovery is unavailable, enter the displayed phone address directly, including its current port. You can remember one address on this iPhone. **Forget address** removes it. Check the address against the PC before each pairing. A nearby announcement is only a hint.
4. Choose **Show a pairing code** on the PC, type the six digits on the phone, then **Pair and watch**. Translation defaults to off. To request the existing PC translation, choose the exact language permitted on the PC and confirm the paid option. The phone makes no translation requests of its own to a provider.
5. Changing tabs or leaving the app clears the text and disconnects. Returning resumes with a fresh snapshot if the pairing is valid. **End** clears the in-memory key. After revocation or a new share, pair again. Only **Stop sharing** on Windows ends the broadcast for everyone.

When Local Network access is denied, enable it in **iPhone Settings → Apps → Miteiru**, or enter the phone address. If the port changed, use the address currently shown. The native client requires a direct IPv4 route with a Tailscale-range source address. A different VPN, unavailable route or unavailable Wi-Fi can prevent connection.

Windows uses DNS-SD on one eligible physical Wi-Fi or Ethernet interface with a private IPv4 address. With several eligible adapters or none, use manual entry. The temporary `_miteiru-cap._tcp.local` service uses a random name, the actual port and TXT fields `v=1`, `ip` and `port`. Devices on the LAN can see the Tailscale address and port. There is no LAN caption listener. No pairing data, computer name, captions or session identifier are put in the announcement. A network change, timeout, revocation or share stop withdraws it. Cached hints can linger. The phone ignores LAN hostnames and does not pair automatically.

### Phone browser

Open the **On your phone** address in the phone browser and enter the code. Use **あA** to change text size, enable **Readings** or choose a **Translation**. **Play a demo** uses sample text without audio. If the address fails, check Tailscale connectivity, access rules and Windows firewall permissions. Losing the selected Tailscale interface stops sharing.

Keep the viewer in the foreground. iPhone Auto-Lock can interrupt viewing. Unlock and return to the page to reconnect. If the PC goes to sleep, old captions disappear after their display lifetime even if the browser hasn't detected the network loss yet.

### OBS on this PC

**Do setup off air.** A pairing screen or a demo can appear in your scene.

1. Add a **Browser** source with the **setup address** (`/viewer`). Right-click it, choose **Interact**, enter a fresh code and choose display options. Pair inside OBS so the source has the cookie.
2. To position the overlay in silence, temporarily use **Copy sample address** (`/obs?preview=1`). This plays local sample captions without a subscription.
3. In the **same source**, set the URL from **Copy OBS address** (`/obs`) before going live. This transparent overlay stays blank when disconnected, unpaired or silent. Return to `/viewer` off air to pair again. Both overlay URLs are loopback only.

Choose text size, readings and translation on the setup page inside OBS. The page security policy blocks injected custom CSS. Enable **Shutdown source when not visible** to release the subscription when the source is hidden.

## Access and cost

- **Manage** counts authenticated streams, with separate counts for readings and translation. Two tabs can use one pairing and two of the 12 stream slots. Every paired client can request the extras you allow. Display preferences can persist between visits.
- **Words and readings** uses local language packs and CPU. **Paid translation with OpenRouter** needs a saved key and model in **Settings → AI**. Choose one target and **Start sharing with paid translation**. While requested, finished lines in another language can be sent to OpenRouter and charged, including lines already visible.
- Raw text goes out immediately, before script conversion, readings or translation. Subscribers share work. When the last subscriber for an extra leaves, Miteiru cancels its jobs and drops results. In-flight native work can finish, and sent requests can still cost money. With no viewers, sharing detaches from capture and stops its timer. Local recognition and loaded engines can remain active.
- Closing the dialog leaves sharing active. **Disconnect all viewers** invalidates credentials and codes, clears the feed and keeps the listener open. Issue fresh codes manually. **Stop sharing** also closes the listener. Stop and restart to change permissions.

Use trusted devices only. HTTP listens on loopback and optionally one Tailscale address. Remote encryption relies on Tailscale. Avoid proxies, public exposure and untrusted services on the same host because cookies ignore port numbers. Keep codes, credentials and captions out of URLs, logs and files.

## Standalone client

With Node.js 22 or later, run [captionClient.mjs](../scripts/captionClient.mjs) in an interactive terminal from the checkout. Substitute the displayed numeric setup or phone address.

```sh
node scripts/captionClient.mjs http://127.0.0.1:47823/viewer
```

Type the code at the hidden prompt and press Enter. The example uses the built-in fetch API, requests transcript only, and replaces the terminal display with the latest visible line. It clears on expiry or disconnect. **Ctrl+C** exits. Run it again with a fresh code to reconnect.

## HTTP and SSE v1

This is a one-way feed. A single HTTP connection carries UTF-8 Server-Sent Events (SSE) with no client commands, signaling server or additional ports. The built-in pages use streaming fetch so they can distinguish pairing and permission errors from temporary network loss. They reconnect with backoff and replace local state from a snapshot.

Use HTTP/1.1 with the displayed numeric `Host` including port. Send `POST /captions/v1/pair` with `Content-Type: application/json`, a fixed content length and a six-digit **string** preserving leading zeros.

| Client | JSON body | Success |
| --- | --- | --- |
| Same-origin browser | `{"code":"<digits>"}` | 204 and an HttpOnly, SameSite=Strict cookie scoped to `/captions/v1/` |
| Native | `{"code":"<digits>","mode":"token"}` | 200 with `{"token":"…"}`. Keep it in memory and send `Authorization: Bearer <token>` on the stream |

A grant is valid only on its original address and port, using the original authentication method. Closing a stream keeps the grant. After 32 successful pairings, use **Disconnect all viewers** to revoke them before issuing a new code. Browsers pair with the exact `Origin` and stream from the same origin. Native requests omit `Origin`, `Referer` and `Sec-Fetch-Site`. Never follow redirects with credentials.

Open **one** `GET /captions/v1/events` with `Accept: text/event-stream`. Transcript is always included. Append `?analysis=1`, `?translate=en` or both as `?translate=en&analysis=1`. Targets are `en`, `ja`, `zh-Hans`, `zh-Hant`, `yue` and `vi`. Close and reopen to change the subscription. A 401 requires pairing, 403 indicates a denied scope or origin, and 503 can mean all stream slots are in use.

The server sends each UTF-8 event immediately and ends it with a blank line. Network chunks can split or combine events.

```text
event: status
id: example:7
data: {"v":1,"type":"status","sessionId":"example","seq":7,"atMs":1000,"lang":"ja","live":true}

```

All events carry `v`, `type`, `sessionId`, `seq` and `atMs` (host time in milliseconds). IDs are `sessionId:seq`. Sequence numbers increase within a session. Gaps are normal.

| Event | Additional fields and handling |
| --- | --- |
| `snapshot` | Replace all state with `lang`, `live`, `features: {analysis, translationTarget}`, `lines[]`, `analysis[]`, `translations[]`. Features reflect this subscription. An absent target is null. |
| `status` | `lang` is the BCP-47 source tag, `live` indicates capture. The initial snapshot can have an empty tag and `live: false`. |
| `appear`, `revise`, `final` | Upsert `line: {utteranceId, revision, text, startedAtMs, updatedAtMs, final}`. Text changes increase the revision. An unchanged final can keep it. |
| `remove`, `reset` | Remove the named `utteranceId` and its extras, or clear all lines and extras on reset. A clear does not imply a final. |
| `translation` | Top-level `utteranceId, revision, target, text`. |
| `analysis` | Top-level `utteranceId, revision, baseRevision, tokens[], insert[], update[], remove[]`. |

Clear superseded extras on a text change. Show extras only for the matching session, utterance and revision. Snapshot extras use the same payloads. For analysis, use the full ordered `tokens` list whenever `baseRevision` is null or differs from your previous analysis revision. Otherwise remove listed IDs, replace whole updated tokens, add inserts and order by start. Tokens carry `id, text, start, end` and optional `reading, base, pos`. Offsets count UTF-16 units in the exact line, with the end excluded. Render all text as untrusted plain text.

Keep at most three visible lines. Drop each after 12 seconds without an update, accounting for snapshot age with `atMs - updatedAtMs`. Local recognition can mark phrase boundaries. Windows rolling captions use observed changes and punctuation, so a final is not guaranteed. Clear immediately on disconnect or hide. The pages close their stream when hidden, including on OBS visibility notifications, and reconnect when shown. Each connection starts with a fresh snapshot. Use bounded backoff on loss. Silence is normal, with no application heartbeat or polling. A full queue or five-second write timeout drops a slow client.

Times indicate observations on the PC, not acoustic word boundaries. A new audience can get an empty snapshot followed by the current phrase. Only the newest sentence of a still-fresh Windows buffer seeds that audience. Earlier rows may predate the session. Within a session, rolling text is joined by overlap before display cropping. An identical buffer with no intervening blank, boundary or new copy cannot establish that a sentence was repeated. A final can arrive without an interim. A later correction to a Windows final may advance the revision. Text the operating system never reported cannot be reconstructed.

## Check without capturing audio

With sharing off, [run the MCP diagnostic](LOCAL_API.md) using `captions.share`, `captionShare.test` and `captionShare.close`. The test runs 100 synthetic Japanese samples through a disposable localhost listener, verifies a reconnect snapshot and revocation, then closes its sockets. Its p50 and p95 include dispatch to the app worker, the caption reducer, native IPC, server framing and parsing at a local reader. Recognition, enrichment, phone networking and display are outside this measurement. For transport-only timing run `cargo test --locked --manifest-path src-tauri/Cargo.toml synthetic_loopback_latency_and_idle -- --nocapture` on Windows.
