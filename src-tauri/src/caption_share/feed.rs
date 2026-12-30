//! The only data allowed onto the wire. IDs, text and optional linguistic
//! fields are copied from the caption worker. No arbitrary IPC JSON passes
//! through, and only the visible state is kept for a fresh subscription.
use serde::{Deserialize, Serialize};
use serde_json::json;
use std::{collections::HashMap, sync::Arc};

// The worker limits a rolling segment to 4096 UTF-16 units. Leave headroom
// for token-level deltas, but bound the memory of each queue and snapshot.
const MAX_DELTA_BYTES: usize = 2 * 1024 * 1024;
// Same as captionLifetimeMs in the reducer. A suspended worker can miss the
// expiry wakeup, so never expose stale lines to a reconnecting client.
const VISIBLE_MS: u64 = 12_000;

#[derive(Clone, Default, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub(super) struct Features {
    pub analysis: bool,
    pub translation_target: Option<String>,
}

#[derive(Default, Clone, Serialize)]
pub(super) struct Counts {
    pub transcript: usize,
    pub analysis: usize,
    pub translations: HashMap<String, usize>,
}

impl Counts {
    pub fn add(&mut self, features: &Features) {
        self.transcript += 1;
        self.analysis += usize::from(features.analysis);
        if let Some(target) = &features.translation_target {
            *self.translations.entry(target.clone()).or_default() += 1;
        }
    }
}

#[derive(Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct Event {
    session_id: String,
    // Local worker epochs. Neither these nor previous jobs may cross a
    // zero-subscriber boundary, even within the same sharing session.
    #[serde(skip_serializing)]
    audience: u64,
    #[serde(skip_serializing)]
    analysis_audience: Option<u64>,
    #[serde(skip_serializing)]
    translation_audience: Option<u64>,
    at_ms: u64,
    #[serde(flatten)]
    delta: Delta,
}

#[derive(Deserialize, Serialize)]
#[serde(
    tag = "type",
    rename_all = "camelCase",
    rename_all_fields = "camelCase",
    deny_unknown_fields
)]
enum Delta {
    Appear { line: Line },
    Revise { line: Line },
    Final { line: Line },
    Remove { utterance_id: String },
    Reset,
    Status { lang: String, live: bool },
    Analysis(Analysis),
    Translation(Translation),
}

#[derive(Deserialize, Serialize, Clone)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct Line {
    utterance_id: String,
    revision: u64,
    text: String,
    started_at_ms: u64,
    updated_at_ms: u64,
    r#final: bool,
}

impl Line {
    fn fresh(&self, now: u64) -> bool {
        now.saturating_sub(self.updated_at_ms) < VISIBLE_MS
    }
}

#[derive(Deserialize, Serialize, Clone)]
#[serde(deny_unknown_fields)]
struct Token {
    id: String,
    text: String,
    start: usize,
    end: usize,
    #[serde(skip_serializing_if = "Option::is_none")]
    reading: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    base: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pos: Option<String>,
}

#[derive(Deserialize, Serialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct Analysis {
    utterance_id: String,
    revision: u64,
    base_revision: Option<u64>,
    tokens: Vec<Token>,
    insert: Vec<Token>,
    update: Vec<Token>,
    remove: Vec<String>,
}

#[derive(Deserialize, Serialize, Clone)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct Translation {
    utterance_id: String,
    revision: u64,
    target: String,
    text: String,
}

struct Visible {
    line: Line,
    tokens: Option<Vec<Token>>,
    translation: Option<Translation>,
}

#[derive(Default)]
pub(super) struct Feed {
    seq: u64,
    lang: String,
    live: bool,
    visible: Vec<Visible>,
}

pub(super) type Frame = Arc<[u8]>;

impl Feed {
    fn frame(&mut self, session: &str, mut data: serde_json::Value) -> Frame {
        self.seq += 1;
        data["v"] = json!(1);
        data["seq"] = json!(self.seq);
        let kind = data["type"].as_str().unwrap();
        // Both kind and session are chosen by Rust. JSON escapes CR/LF in user text.
        format!("event: {kind}\nid: {session}:{}\ndata: {data}\n\n", self.seq)
            .into_bytes()
            .into()
    }

    pub fn snapshot(&mut self, session: &str, features: &Features, now: u64) -> Frame {
        self.visible.retain(|v| v.line.fresh(now));
        let mut analysis = Vec::new();
        let mut translations = Vec::new();
        for item in &self.visible {
            if let Some(tokens) = item.tokens.as_ref().filter(|_| features.analysis) {
                analysis.push(json!({
                    "utteranceId": item.line.utterance_id, "revision": item.line.revision,
                    "baseRevision": null, "tokens": tokens, "insert": tokens, "update": [], "remove": []
                }));
            }
            if let Some(t) = &item.translation {
                if features.translation_target.as_ref() == Some(&t.target) {
                    translations.push(t);
                }
            }
        }
        let data = json!({
            "type":"snapshot", "sessionId":session, "atMs":now,
            "features": features, "lang": self.lang, "live": self.live,
            "lines":self.visible.iter().map(|v| &v.line).collect::<Vec<_>>(),
            "analysis":analysis, "translations":translations,
        });
        self.frame(session, data)
    }

    pub fn release(&mut self, counts: &Counts) {
        if counts.transcript == 0 {
            self.visible.clear();
            self.lang.clear();
            self.live = false;
        }
        for item in &mut self.visible {
            if counts.analysis == 0 {
                item.tokens = None;
            }
            if counts.translations.is_empty() {
                item.translation = None;
            }
        }
    }

    fn current(&mut self, id: &str, revision: u64) -> Option<&mut Visible> {
        self.visible
            .iter_mut()
            .find(|v| v.line.utterance_id == id && v.line.revision == revision)
    }

    pub fn publish(&mut self, event: &Event, counts: &Counts) -> Option<Frame> {
        use Delta::*;
        if counts.transcript == 0 {
            return None;
        }
        let now = super::now_ms();
        self.visible.retain(|v| v.line.fresh(now));
        // Check the entire outgoing frame before committing it to the
        // reconnect snapshot. Sequence gaps are valid for filtered events.
        let frame = self.frame(&event.session_id, serde_json::to_value(event).ok()?);
        if frame.len() > MAX_DELTA_BYTES {
            return None;
        }
        match &event.delta {
            Status { lang, live } => {
                self.lang.clone_from(lang);
                self.live = *live;
            }
            Reset => self.visible.clear(),
            Remove { utterance_id } => self.visible.retain(|v| v.line.utterance_id != *utterance_id),
            Appear { line } | Revise { line } | Final { line } => {
                if !line.fresh(now) {
                    return None;
                }
                if let Some(v) = self
                    .visible
                    .iter_mut()
                    .find(|v| v.line.utterance_id == line.utterance_id)
                {
                    if line.revision < v.line.revision
                        || (line.revision == v.line.revision && line.text != v.line.text)
                        || (v.line.r#final && !line.r#final)
                    {
                        return None;
                    }
                    if line.revision != v.line.revision {
                        v.tokens = None;
                        v.translation = None;
                    }
                    v.line = line.clone();
                } else {
                    // A reattached worker may start with a complete revision or final.
                    if self.visible.len() == 3 {
                        return None;
                    }
                    self.visible.push(Visible {
                        line: line.clone(),
                        tokens: None,
                        translation: None,
                    });
                }
            }
            Analysis(a) => {
                if counts.analysis == 0 {
                    return None;
                }
                self.current(&a.utterance_id, a.revision)?.tokens = Some(a.tokens.clone());
            }
            Translation(t) => {
                if !counts.translations.contains_key(&t.target) {
                    return None;
                }
                self.current(&t.utterance_id, t.revision)?.translation = Some(t.clone());
            }
        }
        Some(frame)
    }
}

impl Event {
    pub(super) fn current(&self, status: &super::Status) -> bool {
        if status.session_id.as_ref() != Some(&self.session_id) || self.audience != status.audience {
            return false;
        }
        match self.delta {
            Delta::Analysis(_) => self.analysis_audience == Some(status.analysis_audience),
            Delta::Translation(_) => self.translation_audience == Some(status.translation_audience),
            _ => true,
        }
    }

    pub(super) fn wanted(&self, features: &Features) -> bool {
        match &self.delta {
            Delta::Analysis(_) => features.analysis,
            Delta::Translation(t) => features.translation_target.as_ref() == Some(&t.target),
            _ => true,
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn delayed_worker_expiry_cannot_replay_expired_lines_or_their_extras() {
        let mut feed = Feed::default();
        let features = Features {
            analysis: true,
            translation_target: Some("en".into()),
        };
        let mut counts = Counts::default();
        counts.add(&features);
        let now = super::super::now_ms();
        let submit = |feed: &mut Feed, mut value: serde_json::Value| {
            value["sessionId"] = json!("test");
            value["audience"] = json!(1);
            value["atMs"] = json!(now);
            feed.publish(&serde_json::from_value(value).unwrap(), &counts)
        };
        let line = |time| {
            json!({"type":"final","line":{"utteranceId":"1","revision":1,
            "startedAtMs":time,"updatedAtMs":time,"text":"試験","final":true}})
        };
        assert!(submit(&mut feed, line(now - VISIBLE_MS)).is_none());
        assert!(submit(&mut feed, line(now)).is_some());
        let translation = json!({"type":"translation","utteranceId":"1","revision":1,"target":"en","text":"test"});
        assert!(submit(&mut feed, translation.clone()).is_some());
        assert!(submit(
            &mut feed,
            json!({"type":"analysis","utteranceId":"1","revision":1,
            "baseRevision":null,"tokens":[],"insert":[],"update":[],"remove":[]})
        )
        .is_some());
        let snapshot = |feed: &mut Feed, time| {
            let bytes = feed.snapshot("test", &features, time);
            let data = std::str::from_utf8(&bytes).unwrap().split_once("data: ").unwrap().1;
            serde_json::from_str::<serde_json::Value>(data.trim()).unwrap()
        };
        let before = snapshot(&mut feed, now + VISIBLE_MS - 1);
        let after = snapshot(&mut feed, now + VISIBLE_MS);
        for field in ["lines", "analysis", "translations"] {
            assert_eq!(before[field].as_array().unwrap().len(), 1);
            assert_eq!(after[field], json!([]));
        }
        assert!(submit(&mut feed, translation).is_none());
    }
}
