//! The public HTTPS image fetcher has no cookies, proxy, redirect or arbitrary header support.
use reqwest::dns::{Addrs, Name, Resolve, Resolving};
use reqwest::Url;
use std::{net::IpAddr, sync::Arc, time::Duration};

use super::{SourceResult, MAX_IMPORT_BYTES};

const INVALID_URL: &str = "Use a public HTTPS image URL on port 443.";
const FETCH_ERROR: &str = "Could not download the image from a public HTTPS address.";

// Fail closed for non-global, documentation, transition and platform metadata ranges.
fn public_address(ip: IpAddr) -> bool {
  match ip {
    IpAddr::V4(v4) => !matches!(
      v4.octets(),
      [0 | 10 | 127 | 224..=255, ..]
        | [100, 64..=127, ..]
        | [168, 63, 129, 16]
        | [169, 254, ..]
        | [172, 16..=31, ..]
        | [192, 0, 0 | 2, _]
        | [192, 88, 99, _]
        | [192, 168, ..]
        | [198, 18 | 19, ..]
        | [198, 51, 100, _]
        | [203, 0, 113, _]
    ),
    IpAddr::V6(v6) => {
      let [first, second, ..] = v6.segments();
      (0x2000..=0x3fff).contains(&first)
        && !matches!((first, second), (0x2001, 0..=0x1ff | 0xdb8) | (0x2002, _) | (0x3fff, 0..=0xfff))
    }
  }
}

pub(super) fn parse(source: &str) -> SourceResult<Url> {
  let mut url = Url::parse(source).map_err(|_| INVALID_URL)?;
  if url.scheme() != "https"
    || url.port_or_known_default() != Some(443)
    || !url.username().is_empty()
    || url.password().is_some()
    || source.contains('\\')
  {
    return Err(INVALID_URL.into());
  }
  let host = url.host_str().ok_or(INVALID_URL)?;
  // Hyper may connect directly for literals, bypassing the DNS resolver.
  if let Ok(ip) = host.trim_matches(['[', ']']).parse::<IpAddr>() {
    if !public_address(ip) {
      return Err(INVALID_URL.into());
    }
  } else if !host.contains('.')
    || host.split('.').any(|part| part.is_empty())
    || matches!(
      host.rsplit('.').next(),
      Some("localhost" | "local" | "lan" | "internal" | "home" | "arpa" | "onion" | "test" | "invalid")
    )
  {
    return Err(INVALID_URL.into());
  }
  url.set_fragment(None);
  Ok(url)
}

// Validate the exact socket addresses handed to the connector. A separate preflight lookup
// followed by a normal GET would let a host change its answer between those operations.
struct PublicDns;

impl Resolve for PublicDns {
  fn resolve(&self, name: Name) -> Resolving {
    Box::pin(async move {
      let addresses: Vec<_> = tokio::net::lookup_host((name.as_str(), 443)).await?.collect();
      if addresses.is_empty() || addresses.iter().any(|a| !public_address(a.ip())) {
        return Err(INVALID_URL.into());
      }
      Ok(Box::new(addresses.into_iter()) as Addrs)
    })
  }
}

pub(super) async fn download(url: Url) -> SourceResult<Vec<u8>> {
  let client = crate::sys::http::client_builder()
    .https_only(true)
    .no_proxy()
    .dns_resolver(Arc::new(PublicDns))
    .redirect(reqwest::redirect::Policy::none())
    .connect_timeout(Duration::from_secs(8))
    .timeout(Duration::from_secs(25))
    .build()
    .map_err(|_| FETCH_ERROR)?;
  let mut response = client
    .get(url)
    .header(reqwest::header::ACCEPT, "image/png, image/jpeg, image/webp")
    .send()
    .await
    .map_err(|_| FETCH_ERROR)?;
  if response.status() != reqwest::StatusCode::OK {
    return Err("Use a direct image URL. Redirects are disabled.".into());
  }
  let content_type = response
    .headers()
    .get(reqwest::header::CONTENT_TYPE)
    .and_then(|h| h.to_str().ok())
    .and_then(|s| s.split(';').next())
    .unwrap_or("")
    .trim()
    .to_ascii_lowercase();
  if !matches!(content_type.as_str(), "image/png" | "image/jpeg" | "image/webp") {
    return Err(super::INVALID_IMAGE.into());
  }
  if response.content_length().is_some_and(|n| n > MAX_IMPORT_BYTES as u64) {
    return Err(super::TOO_LARGE.into());
  }
  let mut bytes = Vec::new();
  while let Some(chunk) = response.chunk().await.map_err(|_| FETCH_ERROR)? {
    if chunk.len() > MAX_IMPORT_BYTES - bytes.len() {
      return Err(super::TOO_LARGE.into());
    }
    bytes.extend_from_slice(&chunk);
  }
  Ok(bytes)
}

#[cfg(test)]
mod tests {
  use super::*;

  #[test]
  fn only_public_https() {
    for source in [
      "http://images.example.org/image.png",
      "https://private/image.png",
      "https://example.org:444/",
      "https://name:password@example.org/",
      "https://127.1/",
      "https://0x7f000001/",
      "https://localhost/",
      "https://printer.local/",
      "https://example.org./",
      "https://[::ffff:8.8.8.8]/",
      "https://[::1]/",
      "https://[2002:7f00:1::]/",
      "https://[64:ff9b::7f00:1]/",
    ] {
      assert!(parse(source).is_err(), "{source}");
    }
    for ip in [
      "0.1.2.3",
      "10.0.0.1",
      "100.100.100.200",
      "127.0.0.1",
      "168.63.129.16",
      "169.254.169.254",
      "172.31.0.7",
      "192.168.1.1",
      "192.0.2.1",
      "198.18.0.1",
      "203.0.113.4",
      "224.0.0.1",
      "255.255.255.255",
      "::1",
      "fe80::1",
      "fc00::1",
      "2001:db8::1",
      "2001::1",
      "3fff::2",
    ] {
      assert!(!public_address(ip.parse().unwrap()), "{ip}");
    }
    for source in ["https://images.example.org/a?b=c", "https://8.8.8.8/", "https://[2606:4700::1111]/"] {
      assert!(parse(source).is_ok(), "{source}");
    }
  }
}
