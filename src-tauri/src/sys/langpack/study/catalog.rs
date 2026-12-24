//! Manual checks for the four compatible pack IDs. The page supplies neither a URL
//! nor an expected hash. Only uploaded assets on the official data release qualify.
use super::*;

const API: &str = "https://api.github.com/repos/hockyy/miteiru/releases/tags/study-packs-v1";
const RELEASE: &str = "https://github.com/hockyy/miteiru/releases/download/study-packs-v1/";
const TAG: &str = "study-packs-v1";
const MAX_RESPONSE: usize = 2 * 1024 * 1024;

#[derive(Clone, Default)]
pub(in crate::sys::langpack) struct Catalog(Arc<Mutex<HashMap<String, ManifestPack>>>);

impl Catalog {
  pub(in crate::sys::langpack) fn offers(&self, mut manifest: Manifest) -> Manifest {
    let checked = self.0.lock().unwrap();
    for pack in &mut manifest.packs {
      if let Some(update) = checked.get(&pack.id) {
        if update.revision > pack.revision {
          *pack = update.clone();
        }
      }
    }
    manifest
  }

  pub(in crate::sys::langpack) fn update_status(&self, env: &Env, status: &mut LanguagePackStatus) {
    let checked = self.0.lock().unwrap().clone();
    for row in &mut status.packs {
      if let Some(update) = checked.get(&row.id) {
        if update.revision > row.revision {
          *row = view(env, update);
        }
      }
    }
  }
}

fn file_name(id: &str, rev: u32) -> String {
  format!("Miteiru-language-{id}-{}.mtrpack", version(rev))
}

pub(in crate::sys::langpack) fn download_url(pack: &ManifestPack) -> Option<String> {
  let canonical = file_name(&pack.id, pack.revision?);
  (known(&pack.id) && pack.file == canonical).then(|| format!("{RELEASE}{canonical}"))
}

#[derive(Deserialize)]
struct Release {
  tag_name: String,
  draft: bool,
  assets: Vec<Asset>,
}

#[derive(Deserialize)]
struct Asset {
  name: String,
  state: String,
  size: u64,
  digest: Option<String>,
}

fn parse(raw: &[u8], manifest: &Manifest) -> Result<HashMap<String, ManifestPack>, String> {
  let release: Release = serde_json::from_slice(raw).map_err(bad_pack)?;
  if release.tag_name != TAG || release.draft {
    return Err(bad_pack("unexpected study release"));
  }
  let mut updates: HashMap<String, ManifestPack> = HashMap::new();
  let mut seen = HashSet::new();
  for pack in &manifest.packs {
    let Some(current) = pack.revision.filter(|_| known(&pack.id)) else { continue };
    let prefix = format!("Miteiru-language-{}-", pack.id);
    for asset in &release.assets {
      if asset.state != "uploaded" {
        continue;
      }
      let Some(rev) = asset.name.strip_prefix(&prefix).and_then(|s| s.strip_suffix(".mtrpack")).and_then(revision) else {
        continue;
      };
      if rev < current {
        continue;
      }
      if !seen.insert((&pack.id, rev)) || asset.size < PREAMBLE_BYTES || asset.size > MAX_BYTES {
        return Err(bad_pack("duplicate or oversized study release asset"));
      }
      let hash = asset.digest.as_deref().and_then(|d| d.strip_prefix("sha256:"))
        .filter(|d| d.len() == 64 && d.bytes().all(|byte| byte.is_ascii_hexdigit()))
        .ok_or_else(|| bad_pack("missing study asset SHA-256"))?.to_ascii_lowercase();
      if rev == current {
        if hash != pack.sha256 {
          return Err(err("EVERSION", "study release reused a revision for different data"));
        }
        continue;
      }
      if updates.get(&pack.id).is_none_or(|p| p.revision < Some(rev)) {
        updates.insert(pack.id.clone(), ManifestPack {
          revision: Some(rev), terms: None, file: file_name(&pack.id, rev), bytes: asset.size, sha256: hash, ..pack.clone()
        });
      }
    }
  }
  Ok(updates)
}

async fn fetch(manifest: &Manifest) -> Result<HashMap<String, ManifestPack>, String> {
  let client = crate::sys::http::client_builder()
    .connect_timeout(CONNECT_TIMEOUT)
    .timeout(Duration::from_secs(30))
    .redirect(reqwest::redirect::Policy::none())
    .user_agent(concat!("Miteiru/", env!("CARGO_PKG_VERSION")))
    .build().map_err(|e| err("EIO", e))?;
  let mut response = client.get(API).header("Accept", "application/vnd.github+json").send().await
    .map_err(|e| network_error(API, &e))?;
  let status = response.status();
  // No standalone data release has been published yet. The app manifest is still valid.
  if status == reqwest::StatusCode::NOT_FOUND {
    return Ok(HashMap::new());
  }
  if !status.is_success() {
    return Err(err(&format!("EHTTP {}", status.as_u16()), "could not check study packs"));
  }
  let mut data = Vec::new();
  while let Some(chunk) = response.chunk().await.map_err(|e| network_error(API, &e))? {
    if data.len() + chunk.len() > MAX_RESPONSE {
      return Err(bad_pack("study release response is too large"));
    }
    data.extend_from_slice(&chunk);
  }
  parse(&data, manifest)
}

#[tauri::command]
pub async fn langpack_check_updates(app: tauri::AppHandle, installs: State<'_, Installs>) -> Result<LanguagePackStatus, String> {
  let env = env_of(&app)?;
  let updates = fetch(&require_manifest(&env)?).await?;
  for pack in updates.values() {
    if let Some(active) = sources(&env, &pack.id).first() {
      if Some(active.revision) == pack.revision && active.sha256 != pack.sha256 {
        return Err(err("EVERSION", "published revision conflicts with installed data"));
      }
    }
  }
  *installs.1.0.lock().unwrap() = updates;
  let mut status = status_of(&env, &app.package_info().version.to_string());
  installs.1.update_status(&env, &mut status);
  status.running = installs.running();
  Ok(status)
}

#[cfg(test)]
mod tests {
  use super::*;
  use serde_json::json;

  fn manifest() -> Manifest {
    let pack = |id: &str| ManifestPack {
      schema: PackSchema::default(),
      id: id.into(), title: id.into(), file: format!("Miteiru-language-{id}.mtrpack"), release_tag: None,
      bytes: 100, sha256: "a".repeat(64), plugins: vec![], languages: vec![], revision: Some(1), terms: Some(6100),
    };
    Manifest { base_url: "https://example.test/".into(), app_version: "1".into(),
      packs: vec![pack("notes-ja"), pack("spoken"), pack("japanese")] }
  }

  fn asset(id: &str, r: u32) -> Value {
    json!({"name": file_name(id, r), "state":"uploaded", "size":500, "digest": format!("sha256:{}", "f".repeat(64)),
      "browser_download_url":"https://example.invalid/untrusted"})
  }

  fn parse_assets(assets: Vec<Value>) -> Result<HashMap<String, ManifestPack>, String> {
    let response = json!({"tag_name":TAG, "draft":false, "assets":assets});
    parse(&serde_json::to_vec(&response).unwrap(), &manifest())
  }

  #[test]
  fn selects_highest_compatible_revision_and_keeps_core_downloads_pinned() {
    let mut foreign = asset("notes-ja", 7);
    foreign["name"] = json!("Miteiru-language-notes-ja-v2-r7.mtrpack");
    let mut unfinished = asset("notes-ja", 10);
    unfinished["state"] = json!("new");
    let updates = parse_assets(vec![
      asset("japanese", 4), asset("notes-ja", 3), asset("notes-ja", 2), asset("notes-vi", 5), foreign, unfinished,
    ]).unwrap();
    assert_eq!(updates.len(), 1);
    let catalog = Catalog::default();
    *catalog.0.lock().unwrap() = updates;
    let offers = catalog.offers(manifest());
    let pack = &offers.packs[0];
    assert_eq!(pack.revision, Some(3));
    assert_eq!(pack.sha256, "f".repeat(64));
    assert_eq!(download_url(pack).unwrap(), format!("{RELEASE}Miteiru-language-notes-ja-v1-r3.mtrpack"));
    assert_eq!(offers.packs[1].revision, Some(1));
    assert!(download_url(&offers.packs[2]).is_none());
    assert_eq!(manifest().packs[0].revision, Some(1));
  }

  #[test]
  fn refuses_ambiguous_or_unverifiable_releases() {
    assert!(parse_assets(vec![asset("notes-ja", 2), asset("notes-ja", 2)]).is_err());
    assert!(parse_assets(vec![asset("spoken", 1)]).is_err());
    let mut same = asset("spoken", 1);
    same["digest"] = json!(format!("sha256:{}", "a".repeat(64)));
    assert!(parse_assets(vec![same]).unwrap().is_empty());
    for (field, bad) in [("size", json!(MAX_BYTES + 1)), ("size", json!(0)), ("digest", Value::Null),
      ("digest", json!("sha256:1234")), ("digest", json!(format!("sha256:{}", "z".repeat(64))))] {
      let mut invalid = asset("notes-ja", 2);
      invalid[field] = bad;
      assert!(parse_assets(vec![invalid]).is_err());
    }
    for bad in ["v1-r0", "v1-r-1", "v1-r02", "v1-r2147483648", "../v1-r2", "v2-r1"] {
      assert!(revision(bad).is_none());
    }
    let other = json!({"tag_name":"other","draft":false,"assets":[]});
    assert!(parse(&serde_json::to_vec(&other).unwrap(), &manifest()).is_err());
  }
}
