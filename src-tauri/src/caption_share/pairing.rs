//! Pairing is deliberately separate from the caption protocol. A short-lived
//! code is shown only by the main app. Tokens live until stop or revocation.
use base64::{engine::general_purpose::URL_SAFE_NO_PAD, Engine};
use serde::Serialize;
use sha2::{Digest, Sha256};
use std::{
    net::SocketAddr,
    time::{Duration, Instant},
};
use subtle::ConstantTimeEq;

const LIFETIME: Duration = Duration::from_secs(120);
const MAX_PAIRS: usize = 32;

fn random<const N: usize>() -> Result<[u8; N], &'static str> {
    let mut bytes = [0u8; N];
    getrandom::fill(&mut bytes).map_err(|_| "Secure random numbers are unavailable.")?;
    Ok(bytes)
}

pub(super) fn session_id() -> Result<String, &'static str> {
    Ok(URL_SAFE_NO_PAD.encode(random::<16>()?))
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct PairCode {
    pub(super) code: String,
    expires_at_ms: u64,
}

struct Pending {
    code: String,
    deadline: Instant,
    attempts: usize,
}

struct Grant {
    digest: [u8; 32],
    listener: SocketAddr,
    bearer: bool,
}

#[derive(Default)]
pub(super) struct Pairing {
    pending: Option<Pending>,
    grants: Vec<Grant>,
}

impl Pairing {
    pub fn issue(&mut self) -> Result<PairCode, &'static str> {
        self.pending = None;
        if self.grants.len() >= MAX_PAIRS {
            return Err("Revoke existing access before pairing more devices.");
        }
        let n = loop {
            let value = u32::from_ne_bytes(random()?);
            if value < 4_294_000_000 {
                break value % 1_000_000;
            }
        };
        let code = format!("{n:06}");
        self.pending = Some(Pending {
            code: code.clone(),
            deadline: Instant::now() + LIFETIME,
            attempts: 5,
        });
        Ok(PairCode {
            code,
            expires_at_ms: super::now_ms() + LIFETIME.as_millis() as u64,
        })
    }

    pub fn exchange(&mut self, code: &str, listener: SocketAddr, bearer: bool) -> Option<String> {
        // Five guesses across ALL clients. Expiry, exhaustion and success
        // consume the challenge atomically, even if the response is lost.
        let mut pending = self.pending.take()?;
        if Instant::now() >= pending.deadline {
            return None;
        }
        if !bool::from(pending.code.as_bytes().ct_eq(code.as_bytes())) {
            pending.attempts -= 1;
            if pending.attempts > 0 {
                self.pending = Some(pending);
            }
            return None;
        }
        let token = URL_SAFE_NO_PAD.encode(random::<32>().ok()?);
        self.grants.push(Grant {
            digest: Sha256::digest(token.as_bytes()).into(),
            listener,
            bearer,
        });
        Some(token)
    }

    pub fn authorized(&self, token: &str, listener: SocketAddr, bearer: bool) -> bool {
        let digest: [u8; 32] = Sha256::digest(token.as_bytes()).into();
        self.grants
            .iter()
            .any(|g| g.listener == listener && g.bearer == bearer && bool::from(g.digest.ct_eq(&digest)))
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn bounded_single_use_scoped_challenges() {
        let mut pairing = Pairing::default();
        let local = "127.0.0.1:45678".parse().unwrap();
        let tail = "100.64.0.1:45678".parse().unwrap();
        let expired = pairing.issue().unwrap();
        pairing.pending.as_mut().unwrap().deadline = Instant::now();
        assert!(pairing.exchange(&expired.code, local, true).is_none());
        let guessed = pairing.issue().unwrap();
        for _ in 0..5 {
            assert!(pairing.exchange("bad", local, true).is_none());
        }
        assert!(pairing.exchange(&guessed.code, local, true).is_none());
        let code = pairing.issue().unwrap().code;
        let token = pairing.exchange(&code, local, false).unwrap();
        assert!(pairing.exchange(&code, local, false).is_none());
        assert!(!pairing.authorized(&token, local, true));
        assert!(!pairing.authorized(&token, tail, false));
        assert!(pairing.authorized(&token, local, false));
    }
}
