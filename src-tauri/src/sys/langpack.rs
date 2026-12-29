//! On-demand language packs (docs/DATA_FORMAT.md, "Language packs"). A release carries
//! `language-packs.json` instead of the language data; each language's data is one MTRPACK2 file
//! (codec `file`: key = a path under language-assets/, value = the file's bytes) that the app downloads
//! the first time the language is used, checks against the manifest and unpacks under the app's local
//! data folder. The backend worker then reads `<install dir>/language-assets` as one more asset root.
//!
//! Install layout, under `<root>` (`$MITEIRU_USER_DATA_DIR/language-packs`, else the local app data
//! folder; never the roaming one, never the install folder):
//!   `<id>-<sha12>-<unix seconds>/`  `language-assets/...`, and `pack.json` written last: a folder
//!                                   without it is not an install
//!   `.downloads/<file>.part`        a download in progress
//!   `.partial-<id>-<nanos>/`        an unpacking in progress; renamed into place when whole
//!
//! The commands and errors are the contract the page codes against: every struct is camelCase and an
//! error is the string "<CODE>: <detail>" (ENOMANIFEST, EUNKNOWN, EBUSY, ENETWORK, EHTTP <status>,
//! ESIZE, ECHECKSUM, EVERSION, EBADPACK, ECANCELED, EIO).

use miteiru_langdata::table::check_schema;
use serde::{Deserialize, Serialize};
use serde_json::Value;
use sha2::{Digest, Sha256};
use std::collections::{HashMap, HashSet};
use std::fs::{self, File};
use std::io::{Read, Seek, SeekFrom, Write};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};
use tauri::ipc::Channel;
use tauri::{Manager, State};

pub mod study;

const MANIFEST_FILE: &str = "language-packs.json";
const TRANSLATION_ID: &str = "translation-en-ja-win-x64";
const CANTONESE_ID: &str = "translation-en-yue-win-x64";
const MANDARIN_ID: &str = "translation-en-zh-win-x64";
const RUNTIME_RELEASES: &str = "https://github.com/hockyy/miteiru/releases/download/";
const HAS_WINDOWS_RUNTIMES: bool = cfg!(all(target_os = "windows", target_arch = "x86_64"));
const PACK_JSON: &str = "pack.json";
const ASSETS_DIR: &str = "language-assets";
const DOWNLOADS_DIR: &str = ".downloads";
const PARTIAL_PREFIX: &str = ".partial-";
const MAGIC: &[u8; 8] = b"MTRPACK2";
const PREAMBLE_BYTES: u64 = 12;
const DATASET_PREFIX: &str = "language-pack/";
/// A block is about 1 MB, or one larger file; this only stops a corrupt block from filling memory.
const MAX_BLOCK_BYTES: u64 = 256 * 1024 * 1024;
const MAX_KEY_BYTES: usize = 512;
const PROGRESS_EVERY: Duration = Duration::from_millis(100);
const CONNECT_TIMEOUT: Duration = Duration::from_secs(20);
const READ_TIMEOUT: Duration = Duration::from_secs(60);

// ---- Contract types ------------------------------------------------------------------------

#[derive(Serialize, Clone, Copy, PartialEq, Eq, Debug)]
#[serde(rename_all = "lowercase")]
pub enum PackState {
  Bundled,
  Installed,
  Outdated,
  Missing,
}

#[derive(Serialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct LanguagePack {
  pub id: String,
  pub title: String,
  pub file: String,
  pub bytes: u64,
  pub sha256: String,
  pub plugins: Vec<String>,
  pub languages: Vec<String>,
  pub state: PackState,
  pub dir: Option<String>,
  pub installed_sha256: Option<String>,
  pub revision: Option<u32>,
  pub installed_revision: Option<u32>,
  #[serde(skip_serializing_if = "Option::is_none")]
  pub weight_version: Option<String>,
  /// A portable archive is available to try before downloading.
  pub local: bool,
  pub terms: Option<u64>,
  pub can_rollback: bool,
}

#[derive(Serialize, Debug)]
#[serde(rename_all = "camelCase")]
pub struct LanguagePackStatus {
  pub manifest_found: bool,
  pub root: String,
  pub base_url: String,
  pub app_version: String,
  pub packs: Vec<LanguagePack>,
  /// The installs running now, so a page that was reloaded can show them again.
  pub running: Vec<RunningInstall>,
}

#[derive(Serialize, Clone, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct RunningInstall {
  pub id: String,
  /// The latest report; none until the first one.
  pub progress: Option<LanguagePackProgress>,
}

#[derive(Serialize, Clone, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct LanguagePackProgress {
  pub id: String,
  pub phase: &'static str,
  pub done: u64,
  pub total: u64,
}

// ---- The manifest and what is installed ----------------------------------------------------

// Keep invalid metadata local to its own row. In particular an incompatible
// install from a newer app must not displace an older copy during cleanup.
#[derive(Serialize, Deserialize, Clone, Debug, Default)]
#[serde(rename_all = "camelCase")]
struct PackSchema {
  #[serde(default, deserialize_with = "present", skip_serializing_if = "Option::is_none")]
  schema_category: Option<Value>,
  #[serde(default, deserialize_with = "present", skip_serializing_if = "Option::is_none")]
  schema_version: Option<Value>,
}

fn present<'de, D: serde::Deserializer<'de>>(input: D) -> Result<Option<Value>, D::Error> {
  Value::deserialize(input).map(Some)
}

impl PackSchema {
  fn checked(&self, id: &str) -> Result<Self, String> {
    let dataset = format!("{DATASET_PREFIX}{id}");
    let (category, version) = check_schema(&dataset, self.schema_category.as_ref(), self.schema_version.as_ref())
      .map_err(|why| err("EVERSION", why))?;
    Ok(Self { schema_category: Some(category.into()), schema_version: Some(version.into()) })
  }
}

#[derive(Deserialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
struct ManifestPack {
  id: String,
  #[serde(flatten)]
  schema: PackSchema,
  title: String,
  file: String,
  release_tag: Option<String>,
  bytes: u64,
  sha256: String,
  plugins: Vec<String>,
  languages: Vec<String>,
  revision: Option<u32>,
  terms: Option<u64>,
}

#[derive(Deserialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
struct Manifest {
  app_version: String,
  base_url: String,
  packs: Vec<ManifestPack>,
}

/// `pack.json`: what an install folder holds.
#[derive(Serialize, Deserialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
struct PackInfo {
  id: String,
  #[serde(flatten)]
  schema: PackSchema,
  sha256: String,
  bytes: u64,
  version: String,
  installed_at: u64,
}

struct Installed {
  dir: PathBuf,
  info: PackInfo,
}

#[derive(Clone)]
struct Env {
  /// Where packs are installed.
  root: PathBuf,
  /// The resource folder: language-packs.json, and language-assets/ in a full build.
  resources: PathBuf,
}

fn err(code: &str, detail: impl std::fmt::Display) -> String {
  format!("{code}: {detail}")
}

fn io_err(e: &std::io::Error, action: &str, path: &Path) -> String {
  super::fs_err(e, action, &path.to_string_lossy())
}

/// `$MITEIRU_USER_DATA_DIR/language-packs`, else `<local app data>/language-packs`.
pub fn root_dir(app: &tauri::AppHandle) -> Result<PathBuf, String> {
  if let Some(dir) = std::env::var_os("MITEIRU_USER_DATA_DIR").filter(|v| !v.is_empty()) {
    return Ok(PathBuf::from(dir).join("language-packs"));
  }
  let base = app.path().app_local_data_dir().map_err(|e| err("EIO", format!("no local data folder: {e}")))?;
  Ok(base.join("language-packs"))
}

fn env_of(app: &tauri::AppHandle) -> Result<Env, String> {
  Ok(Env { root: root_dir(app)?, resources: app.path().resource_dir().unwrap_or_default() })
}

fn disk_manifest(resources: &Path) -> Option<Manifest> {
  let text = fs::read_to_string(resources.join(MANIFEST_FILE)).ok()?;
  match serde_json::from_str::<Manifest>(&text) {
    Ok(manifest) => Some(manifest),
    Err(e) => {
      log::warn!("langpack: {MANIFEST_FILE} is unreadable: {e}");
      None
    }
  }
}

// This pack contains executable code. Pin both the archive and the extracted
// worker in the application, independently of the language data release.
#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct TranslationPack {
  #[serde(flatten)]
  pack: ManifestPack,
  worker_sha256: String,
  version: String,
  model_sha256: String,
}

fn translation_packs() -> &'static [TranslationPack; 3] {
  static PINS: std::sync::OnceLock<[TranslationPack; 3]> = std::sync::OnceLock::new();
  PINS.get_or_init(|| [
    include_str!("../../../scripts/nmt/translation-pack.json"),
    include_str!("../../../scripts/nmt/yue-pack.json"),
    include_str!("../../../scripts/nmt/zh-pack.json"),
  ].map(|raw| serde_json::from_str(raw).expect("invalid embedded translation pack")))
}

fn translation_pin(id: &str) -> Option<&'static TranslationPack> {
  translation_packs().iter().find(|pin| pin.pack.id == id)
}

impl TranslationPack {
  // Portable previews can carry Chinese archives beside the app. Keep status
  // probes cheap and check the full digest only when installing.
  fn local_archive(&self, env: &Env) -> Option<PathBuf> {
    if self.pack.id == TRANSLATION_ID {
      return None;
    }
    let file = env.resources.join("translation-packs").join(&self.pack.file);
    let meta = file.metadata().ok()?;
    (meta.is_file() && meta.len() == self.pack.bytes).then_some(file)
  }

  fn intact(&self, dir: &Path, verify_model: bool) -> bool {
    let (folder, target) = match self.pack.id.as_str() {
      TRANSLATION_ID => ("en-ja", "ja"),
      CANTONESE_ID => ("en-yue", "yue"),
      MANDARIN_ID => ("en-zh", "zh-CN"),
      _ => return false,
    };
    let root = dir.join(ASSETS_DIR).join("translation").join(folder);
    let model = root.join("model");
    let matches = |path: &Path, expected: &str| {
      hash_file(path, &self.pack.id, &Reporter::new(|_| {})).is_ok_and(|sha| sha == expected)
    };
    if !["config.json", "model.bin", "shared_vocabulary.json", "source.spm"].iter().all(|name| model.join(name).is_file())
      || !matches(&root.join("miteiru-translate.exe"), &self.worker_sha256) {
      return false;
    }
    // Hash the large model at installation only, never during a status probe.
    if verify_model && !matches(&model.join("model.bin"), &self.model_sha256) {
      return false;
    }
    if self.pack.id == TRANSLATION_ID && self.version == "v1" {
      return true; // The original published archive predates weight metadata.
    }
    let Some(info) = fs::read(model.join("weights.json")).ok()
      .and_then(|raw| serde_json::from_slice::<serde_json::Value>(&raw).ok()) else { return false };
    (target == "ja" || model.join("target.spm").is_file())
      && info["schemaVersion"] == 1 && info["source"] == "en" && info["target"] == target
      && info["version"] == self.version && info["modelSha256"] == self.model_sha256
  }
}

// The optional caption runtime includes native DLLs. Neither the data manifest
// nor an install's pack.json can supply file hashes or choose the release.
#[derive(Deserialize)]
struct CaptionPack {
  #[serde(flatten)]
  pack: ManifestPack,
  files: HashMap<String, String>,
}

fn caption_packs() -> &'static [CaptionPack] {
  static PINS: std::sync::OnceLock<Vec<CaptionPack>> = std::sync::OnceLock::new();
  PINS.get_or_init(|| serde_json::from_str(include_str!("../../../scripts/captions-packs.json"))
    .expect("invalid embedded caption packs"))
}

fn caption_pin(id: &str) -> Option<&'static CaptionPack> {
  caption_packs().iter().find(|pin| pin.pack.id == id)
}

fn caption_dir(root: &Path, id: &str) -> Result<Option<String>, String> {
  let pin = caption_pin(id).ok_or_else(|| err("EUNKNOWN", format!("no caption pack named {id:?}")))?;
  pin.verified_dir(root)
}

impl CaptionPack {
  fn runtime(&self, dir: &Path, verify: bool) -> Option<PathBuf> {
    let assets = dir.join(ASSETS_DIR);
    let runtime = assets.join("live-captions");
    for path in [&assets, &runtime, &runtime.join("model"), &runtime.join("licenses")] {
      if !fs::symlink_metadata(path).ok()?.is_dir() {
        return None;
      }
    }
    // The helper loads dependencies from this folder. Reject additional DLLs.
    for entry in fs::read_dir(&runtime).ok()? {
      let name = entry.ok()?.file_name().into_string().ok()?;
      if name.to_ascii_lowercase().ends_with(".dll") && !self.files.contains_key(&name) {
        return None;
      }
    }
    // Status is polled by the picker. Use cheap metadata checks there and
    // verify the complete payload on install and before launching the helper.
    let installed = if verify { None } else { Some(fs::metadata(dir.join(PACK_JSON)).ok()?.modified().ok()?) };
    let quiet = Reporter::new(|_| {});
    for (name, expected) in &self.files {
      let file = runtime.join(name);
      let meta = fs::symlink_metadata(&file).ok()?;
      if !meta.is_file() || meta.len() == 0 {
        return None;
      }
      if let Some(time) = installed {
        if meta.modified().ok()? > time {
          return None;
        }
      } else if hash_file(&file, &self.pack.id, &quiet).ok()? != *expected {
        return None;
      }
    }
    Some(runtime)
  }

  fn verified_dir(&self, root: &Path) -> Result<Option<String>, String> {
    if !HAS_WINDOWS_RUNTIMES {
      return Ok(None);
    }
    let Some(found) = newest_install(root, &self.pack.id) else { return Ok(None) };
    let invalid = || err("ECHECKSUM", "the installed caption runtime does not match this build");
    if found.info.sha256 != self.pack.sha256 {
      return Err(invalid());
    }
    let path = self.runtime(&found.dir, true).ok_or_else(invalid)?;
    let absolute = std::path::absolute(&path).map_err(|e| io_err(&e, "resolve", &path))?;
    absolute.into_os_string().into_string().map(Some).map_err(|_| err("EIO", "invalid caption pack path"))
  }
}

fn read_manifest(resources: &Path) -> Option<Manifest> {
  let mut manifest = disk_manifest(resources);
  if let Some(data) = &mut manifest {
    data.packs.retain(|pack| !pack.id.starts_with("translation-") && !pack.id.starts_with("captions-")
      && pack.schema.checked(&pack.id).is_ok());
  }
  if HAS_WINDOWS_RUNTIMES {
    let data = manifest.get_or_insert_with(|| Manifest {
      app_version: env!("CARGO_PKG_VERSION").into(), base_url: String::new(), packs: Vec::new(),
    });
    let runtimes = translation_packs().iter().map(|pin| &pin.pack)
      .chain(caption_packs().iter().map(|pin| &pin.pack));
    data.packs.extend(runtimes.filter(|pack| pack.schema.checked(&pack.id).is_ok()).cloned());
  }
  manifest
}

fn pack_download_url(manifest: &Manifest, pack: &ManifestPack) -> String {
  if let Some(pin) = translation_pin(&pack.id) {
    let tag = match pin.pack.id.as_str() {
      TRANSLATION_ID => "translation-en-ja-v1",
      CANTONESE_ID => "translation-en-yue-v1",
      MANDARIN_ID => "translation-en-zh-v1",
      _ => unreachable!("unknown embedded translation pack"),
    };
    return format!("{RUNTIME_RELEASES}{tag}/{}", pin.pack.file);
  }
  if let Some(pin) = caption_pin(&pack.id) {
    let tag = pin.pack.release_tag.as_deref().expect("missing embedded caption release tag");
    return format!("{RUNTIME_RELEASES}{tag}/{}", pin.pack.file);
  }
  study::download_url(pack).unwrap_or_else(|| asset_url(manifest, pack, &base_url(Some(manifest))))
}

// Reuse a verified asset on an earlier release. A local mirror (including
// the release smoke test) supplies all files in a single directory.
fn asset_url(manifest: &Manifest, pack: &ManifestPack, base: &str) -> String {
  if let Some(tag) = pack.release_tag.as_deref() {
    let version: Vec<_> = tag.strip_prefix('v').unwrap_or("").split('.').collect();
    let suffix = format!("/releases/download/v{}/", manifest.app_version);
    if version.len() == 3 && version.iter().all(|part| !part.is_empty() && part.bytes().all(|b| b.is_ascii_digit())) {
      if let Some(repo) = base.strip_suffix(&suffix).filter(|_| base == manifest.base_url) {
        return format!("{repo}/releases/download/{tag}/{}", pack.file);
      }
    }
  }
  format!("{base}{}", pack.file)
}

fn require_manifest(env: &Env) -> Result<Manifest, String> {
  read_manifest(&env.resources).ok_or_else(|| err("ENOMANIFEST", "this build has no language-packs.json"))
}

fn base_url(manifest: Option<&Manifest>) -> String {
  let from_env = std::env::var("MITEIRU_LANGUAGE_PACK_URL").ok().filter(|v| !v.trim().is_empty());
  let mut url = from_env.or_else(|| manifest.map(|m| m.base_url.clone())).unwrap_or_default();
  if !url.is_empty() && !url.ends_with('/') {
    url.push('/');
  }
  url
}

/// The install folder's pack.json, when the folder is a whole install.
fn read_install(dir: &Path) -> Option<PackInfo> {
  let info: PackInfo = serde_json::from_slice(&fs::read(dir.join(PACK_JSON)).ok()?).ok()?;
  (!info.id.is_empty() && dir.join(ASSETS_DIR).is_dir()).then_some(info)
}

/// Every install folder under the root that has a valid pack.json.
fn installs(root: &Path) -> Vec<Installed> {
  let Ok(entries) = fs::read_dir(root) else { return Vec::new() };
  entries
    .flatten()
    .filter(|entry| entry.file_type().is_ok_and(|t| t.is_dir()))
    // An unpack folder left behind by a failed rename is not an install.
    .filter(|entry| !entry.file_name().to_string_lossy().starts_with(PARTIAL_PREFIX))
    .filter_map(|entry| {
      let dir = entry.path();
      read_install(&dir).filter(|info| info.schema.checked(&info.id).is_ok()).map(|info| Installed { dir, info })
    })
    .collect()
}

/// The newest install of a pack: the latest `installedAt`, the folder name breaking a tie.
fn newest_install(root: &Path, id: &str) -> Option<Installed> {
  installs(root).into_iter().filter(|i| i.info.id == id).max_by(|a, b| {
    (a.info.installed_at, a.dir.file_name()).cmp(&(b.info.installed_at, b.dir.file_name()))
  })
}

/// A full build carries the pack's data itself: every plugin folder is in the resources.
fn is_bundled(env: &Env, pack: &ManifestPack) -> bool {
  !pack.plugins.is_empty()
    && pack.plugins.iter().all(|plugin| env.resources.join(ASSETS_DIR).join(plugin).join("asset-manifest.json").is_file())
}

fn view(env: &Env, pack: &ManifestPack) -> LanguagePack {
  let pin = translation_pin(&pack.id);
  let mut installed_revision = None;
  let mut can_rollback = false;
  let mut terms = pack.terms;
  let mut bytes = pack.bytes;
  let (state, dir, installed_sha256) = if study::known(&pack.id) {
    let sources = study::sources(env, &pack.id);
    can_rollback = sources.len() > 1;
    if let Some(active) = sources.first() {
      installed_revision = Some(active.revision);
      let state = if pack.revision > installed_revision {
        PackState::Outdated
      } else if active.dir.is_none() {
        PackState::Bundled
      } else {
        PackState::Installed
      };
      if state != PackState::Outdated {
        terms = Some(active.terms);
        bytes = active.bytes;
      }
      (state, active.dir.as_ref().map(|p| p.to_string_lossy().into_owned()), Some(active.sha256.clone()))
    } else {
      (PackState::Missing, None, None)
    }
  } else if is_bundled(env, pack) {
    (PackState::Bundled, None, None)
  } else if let Some(found) = newest_install(&env.root, &pack.id) {
    let current = found.info.sha256 == pack.sha256
      && pin.is_none_or(|pin| pin.intact(&found.dir, false))
      && caption_pin(&pack.id).is_none_or(|pin| pin.runtime(&found.dir, false).is_some());
    let state = if current { PackState::Installed } else { PackState::Outdated };
    (state, Some(found.dir.to_string_lossy().into_owned()), Some(found.info.sha256))
  } else {
    (PackState::Missing, None, None)
  };
  LanguagePack {
    id: pack.id.clone(),
    title: pack.title.clone(),
    file: pack.file.clone(),
    bytes,
    sha256: pack.sha256.clone(),
    plugins: pack.plugins.clone(),
    languages: pack.languages.clone(),
    state,
    dir,
    installed_sha256,
    revision: pack.revision,
    installed_revision,
    weight_version: pin.map(|pin| pin.version.clone()),
    local: pin.and_then(|pin| pin.local_archive(env)).is_some(),
    terms,
    can_rollback,
  }
}

fn status_of(env: &Env, app_version: &str) -> LanguagePackStatus {
  let manifest = read_manifest(&env.resources);
  LanguagePackStatus {
    manifest_found: manifest.is_some(),
    root: env.root.to_string_lossy().into_owned(),
    base_url: base_url(manifest.as_ref()),
    app_version: manifest.as_ref().map_or_else(|| app_version.to_string(), |m| m.app_version.clone()),
    packs: manifest.as_ref().map_or_else(Vec::new, |m| m.packs.iter().map(|p| view(env, p)).collect()),
    running: Vec::new(),
  }
}

// ---- Progress ------------------------------------------------------------------------------

/// Sends progress to the page at most every 100 ms; the last event of a phase (done == total) always goes.
#[derive(Clone)]
struct Reporter {
  sink: Arc<dyn Fn(LanguagePackProgress) + Send + Sync>,
  last: Arc<Mutex<Option<Instant>>>,
}

impl Reporter {
  fn new(sink: impl Fn(LanguagePackProgress) + Send + Sync + 'static) -> Self {
    Reporter { sink: Arc::new(sink), last: Arc::new(Mutex::new(None)) }
  }

  fn channel(channel: Channel<LanguagePackProgress>) -> Self {
    Reporter::new(move |progress| {
      let _ = channel.send(progress);
    })
  }

  fn report(&self, id: &str, phase: &'static str, done: u64, total: u64) {
    let mut last = self.last.lock().unwrap();
    let now = Instant::now();
    if done < total && (*last).is_some_and(|t| now.duration_since(t) < PROGRESS_EVERY) {
      return;
    }
    *last = Some(now);
    drop(last);
    (self.sink)(LanguagePackProgress { id: id.to_string(), phase, done, total });
  }
}

// ---- Which installs are running ------------------------------------------------------------

struct Job {
  cancel: Arc<AtomicBool>,
  /// Stops a download that is waiting on the network (the flag alone would wait for the next byte).
  abort: Mutex<Option<Box<dyn Fn() + Send + Sync>>>,
  /// The latest progress, for a page that asks while the install runs.
  progress: Mutex<Option<LanguagePackProgress>>,
}

/// The ids being installed. Cloning shares the list, so a blocking thread can hold its own handle.
#[derive(Default, Clone)]
pub struct Installs(Arc<Mutex<HashMap<String, Arc<Job>>>>, study::Catalog);

/// Holds an id's slot while it installs; dropping it frees the slot.
struct Slot {
  installs: Installs,
  id: String,
  job: Arc<Job>,
}

impl Installs {
  fn begin(&self, id: &str) -> Result<Slot, String> {
    let mut running = self.0.lock().unwrap();
    if running.contains_key(id) {
      return Err(err("EBUSY", format!("the {id} pack is already being installed")));
    }
    let job = Arc::new(Job { cancel: Arc::new(AtomicBool::new(false)), abort: Mutex::new(None), progress: Mutex::new(None) });
    running.insert(id.to_string(), job.clone());
    Ok(Slot { installs: self.clone(), id: id.to_string(), job })
  }

  fn cancel(&self, id: &str) {
    let job = self.0.lock().unwrap().get(id).cloned();
    if let Some(job) = job {
      job.cancel.store(true, Ordering::SeqCst);
      if let Some(abort) = job.abort.lock().unwrap().as_ref() {
        abort();
      }
    }
  }

  fn running(&self) -> Vec<RunningInstall> {
    let mut list: Vec<RunningInstall> = self
      .0
      .lock()
      .unwrap()
      .iter()
      .map(|(id, job)| RunningInstall { id: id.clone(), progress: job.progress.lock().unwrap().clone() })
      .collect();
    list.sort_by(|a, b| a.id.cmp(&b.id));
    list
  }
}

impl Drop for Slot {
  fn drop(&mut self) {
    self.installs.0.lock().unwrap().remove(&self.id);
  }
}

// ---- Reading a pack ------------------------------------------------------------------------

struct Header {
  dataset: String,
  version: String,
  codec: String,
  entries: u64,
  /// (offset in the data section, compressed length, entry count)
  blocks: Vec<(u64, u64, u64)>,
  data_start: u64,
}

fn bad_pack(why: impl std::fmt::Display) -> String {
  err("EBADPACK", why)
}

/// Check the schema before touching any blocks. Callers also verify the expected dataset and codec.
fn read_header(file: &mut (impl Read + Seek), size: u64, name: &str) -> Result<Header, String> {
  let not_a_pack = |why: &str| bad_pack(format!("{name} is not a Miteiru language pack ({why})"));
  if size < PREAMBLE_BYTES {
    return Err(not_a_pack("too short"));
  }
  let mut preamble = [0u8; PREAMBLE_BYTES as usize];
  file.seek(SeekFrom::Start(0)).and_then(|_| file.read_exact(&mut preamble)).map_err(|_| not_a_pack("unreadable"))?;
  if &preamble[..8] != MAGIC {
    return Err(not_a_pack("bad magic"));
  }
  let header_length = u32::from_le_bytes(preamble[8..12].try_into().unwrap()) as u64;
  let data_start = PREAMBLE_BYTES + header_length;
  if data_start > size {
    return Err(not_a_pack("the header does not fit"));
  }
  let mut raw = vec![0u8; header_length as usize];
  file.read_exact(&mut raw).map_err(|_| not_a_pack("truncated"))?;
  let value: serde_json::Value = serde_json::from_slice(&raw).map_err(|_| not_a_pack("unreadable header"))?;
  let object = value.as_object().ok_or_else(|| not_a_pack("header is not an object"))?;
  if object.get("format").and_then(|v| v.as_u64()) != Some(2) {
    return Err(not_a_pack("unsupported format"));
  }
  if object.get("compression").and_then(|v| v.as_str()) != Some("zstd") {
    return Err(not_a_pack("unsupported compression"));
  }
  let text = |field: &str| object.get(field).and_then(|v| v.as_str()).map(str::to_string).ok_or_else(|| not_a_pack("incomplete header"));
  let dataset = text("dataset")?;
  check_schema(&dataset, object.get("schemaCategory"), object.get("schemaVersion")).map_err(|why| err("EVERSION", why))?;
  let entries = object.get("entries").and_then(|v| v.as_u64()).ok_or_else(|| not_a_pack("bad entry count"))?;
  let list = object.get("blocks").and_then(|v| v.as_array()).ok_or_else(|| not_a_pack("no block list"))?;
  let data_length = size - data_start;
  let mut blocks = Vec::with_capacity(list.len());
  let mut total = 0u64;
  for block in list {
    let parts = block.as_array().filter(|p| p.len() == 4).ok_or_else(|| not_a_pack("bad block"))?;
    let number = |i: usize| parts[i].as_u64().ok_or_else(|| not_a_pack("bad block"));
    let (offset, length, count) = (number(1)?, number(2)?, number(3)?);
    if offset.checked_add(length).is_none_or(|end| end > data_length) {
      return Err(not_a_pack("a block is outside the file"));
    }
    total = total.checked_add(count).ok_or_else(|| not_a_pack("bad entry counts"))?;
    blocks.push((offset, length, count));
  }
  if total != entries {
    return Err(not_a_pack("the block entry counts do not add up"));
  }
  Ok(Header { dataset, version: text("version")?, codec: text("codec")?, entries, blocks, data_start })
}

fn check_nested_table(key: &str, value: &[u8]) -> Result<(), String> {
  if !key.ends_with(".pack") && !key.ends_with(".mtrpack") {
    return Ok(());
  }
  let header = read_header(&mut std::io::Cursor::new(value), value.len() as u64, key)?;
  let (dataset, codec) = match key {
    "japanese/dict/jmdict.pack" => ("japanese/jmdict", "text"),
    "japanese/dict/kanjidic.pack" => ("japanese/kanjidic", "text"),
    "mandarin/chinese/chinese.pack" => ("mandarin/cc-cedict", "text"),
    "cantonese/cantonese/cantodict.pack" => ("cantonese/cantodict", "text"),
    "han-character-core/kanji.pack" => ("han-character-core/kanji", "text"),
    "han-character-core/hanzi.pack" => ("han-character-core/hanzi", "mmah-svg-1"),
    "notes-en/dictionary.mtrpack" => ("english/definitions", "text"),
    _ => return Err(bad_pack(format!("unknown nested table {key}"))),
  };
  if header.dataset != dataset || header.codec != codec {
    return Err(bad_pack(format!("wrong dataset or codec for {key}")));
  }
  Ok(())
}

/// A key must be a plain relative path: no empty, `.` or `..` segment, no `\`, no `:`, nothing absolute.
fn validate_key(key: &str) -> Result<(), String> {
  let bad = |why: &str| bad_pack(format!("bad key {key:?}: {why}"));
  if key.is_empty() {
    return Err(bad("empty"));
  }
  if key.len() > MAX_KEY_BYTES {
    return Err(bad("too long"));
  }
  if key.starts_with('/') {
    return Err(bad("absolute"));
  }
  if key.contains('\\') {
    return Err(bad("has a backslash"));
  }
  if key.contains(':') {
    return Err(bad("has a colon"));
  }
  if key.split('/').any(|segment| segment.is_empty() || segment == "." || segment == "..") {
    return Err(bad("has an empty, . or .. segment"));
  }
  Ok(())
}

fn decompress(frame: &[u8]) -> Result<Vec<u8>, String> {
  let fail = |e: std::io::Error| bad_pack(format!("a block does not decompress: {e}"));
  let decoder = zstd::stream::read::Decoder::new(frame).map_err(fail)?;
  let mut out = Vec::new();
  decoder.take(MAX_BLOCK_BYTES + 1).read_to_end(&mut out).map_err(fail)?;
  if out.len() as u64 > MAX_BLOCK_BYTES {
    return Err(bad_pack(format!("a block is larger than {MAX_BLOCK_BYTES} bytes")));
  }
  Ok(out)
}

/// Splits a decoded block: repeated [u32 key length][key][u32 value length][value].
fn block_entries(raw: &[u8]) -> Result<Vec<(&[u8], &[u8])>, String> {
  fn piece<'a>(raw: &'a [u8], at: &mut usize) -> Result<&'a [u8], String> {
    let truncated = || bad_pack("a block ends inside an entry");
    let length_end = at.checked_add(4).filter(|end| *end <= raw.len()).ok_or_else(truncated)?;
    let length = u32::from_le_bytes(raw[*at..length_end].try_into().unwrap()) as usize;
    let end = length_end.checked_add(length).filter(|end| *end <= raw.len()).ok_or_else(truncated)?;
    *at = end;
    Ok(&raw[length_end..end])
  }
  let mut at = 0usize;
  let mut entries = Vec::new();
  while at < raw.len() {
    let key = piece(raw, &mut at)?;
    let value = piece(raw, &mut at)?;
    entries.push((key, value));
  }
  Ok(entries)
}

/// Unpacks the pack's files into `<dest>/language-assets/`, checking the header and every key first.
/// Returns the pack's version. `dest` is a folder the caller made and removes on failure.
fn extract(pack_file: &Path, id: &str, dest: &Path, cancel: &AtomicBool, reporter: &Reporter) -> Result<String, String> {
  let name = pack_file.file_name().map_or_else(String::new, |n| n.to_string_lossy().into_owned());
  let mut file = File::open(pack_file).map_err(|e| io_err(&e, "open", pack_file))?;
  let size = file.metadata().map_err(|e| io_err(&e, "stat", pack_file))?.len();
  let header = read_header(&mut file, size, &name)?;
  if header.codec != "file" {
    return Err(bad_pack(format!("{name} has codec {:?}, not \"file\"", header.codec)));
  }
  if header.dataset != format!("{DATASET_PREFIX}{id}") {
    return Err(bad_pack(format!("{name} holds {:?}, not the {id} pack", header.dataset)));
  }
  let assets = dest.join(ASSETS_DIR);
  fs::create_dir_all(&assets).map_err(|e| io_err(&e, "mkdir", &assets))?;
  let mut seen: HashSet<String> = HashSet::new();
  let mut written = 0u64;
  for (offset, length, count) in &header.blocks {
    if cancel.load(Ordering::SeqCst) {
      return Err(err("ECANCELED", "the install was cancelled"));
    }
    let mut frame = vec![0u8; *length as usize];
    file
      .seek(SeekFrom::Start(header.data_start + offset))
      .and_then(|_| file.read_exact(&mut frame))
      .map_err(|e| io_err(&e, "read", pack_file))?;
    let raw = decompress(&frame)?;
    let entries = block_entries(&raw)?;
    if entries.len() as u64 != *count {
      return Err(bad_pack(format!("a block holds {} entries, not {count}", entries.len())));
    }
    for (key, value) in entries {
      if cancel.load(Ordering::SeqCst) {
        return Err(err("ECANCELED", "the install was cancelled"));
      }
      let key = std::str::from_utf8(key).map_err(|_| bad_pack("a key is not UTF-8"))?;
      validate_key(key)?;
      check_nested_table(key, value)?;
      if !seen.insert(key.to_string()) {
        return Err(bad_pack(format!("duplicate entry {key:?}")));
      }
      let target = key.split('/').fold(assets.clone(), |path, part| path.join(part));
      if let Some(parent) = target.parent() {
        fs::create_dir_all(parent).map_err(|e| io_err(&e, "mkdir", parent))?;
      }
      fs::write(&target, value).map_err(|e| io_err(&e, "write", &target))?;
      written += 1;
      reporter.report(id, "install", written, header.entries);
    }
  }
  if written != header.entries {
    return Err(bad_pack(format!("{name} holds {written} entries, but its header says {}", header.entries)));
  }
  if header.entries == 0 {
    reporter.report(id, "install", 0, 0);
  }
  Ok(header.version)
}

fn unix_secs() -> u64 {
  SystemTime::now().duration_since(UNIX_EPOCH).map_or(0, |d| d.as_secs())
}

fn sha_prefix(sha256: &str) -> &str {
  &sha256[..sha256.len().min(12)]
}

/// Unpacks a verified pack file into `.partial-…` and renames it to its install folder (pack.json last).
fn install_blocking(
  root: &Path,
  pack: &ManifestPack,
  file: &Path,
  cancel: &AtomicBool,
  reporter: &Reporter,
) -> Result<PathBuf, String> {
  let schema = pack.schema.checked(&pack.id)?;
  fs::create_dir_all(root).map_err(|e| io_err(&e, "mkdir", root))?;
  let nanos = SystemTime::now().duration_since(UNIX_EPOCH).map_or(0, |d| d.as_nanos());
  let partial = root.join(format!("{PARTIAL_PREFIX}{}-{nanos}", pack.id));
  let outcome = (|| {
    let version = if study::known(&pack.id) {
      study::stage(file, pack, &partial, cancel, reporter)?
    } else {
      extract(file, &pack.id, &partial, cancel, reporter)?
    };
    if let Some(pin) = translation_pin(&pack.id) {
      if pack.sha256 != pin.pack.sha256 || !pin.intact(&partial, true) {
        return Err(err("ECHECKSUM", "the translator or its weights do not match this build"));
      }
    }
    if let Some(pin) = caption_pin(&pack.id) {
      if pack.sha256 != pin.pack.sha256 || pin.runtime(&partial, true).is_none() {
        return Err(err("ECHECKSUM", "the caption runtime or its models do not match this build"));
      }
    }
    let mut installed_at = unix_secs();
    if let Some(previous) = newest_install(root, &pack.id) {
      installed_at = installed_at.max(previous.info.installed_at.saturating_add(1));
    }
    let mut dir = root.join(format!("{}-{}-{installed_at}", pack.id, sha_prefix(&pack.sha256)));
    while dir.exists() {
      installed_at += 1;
      dir = root.join(format!("{}-{}-{installed_at}", pack.id, sha_prefix(&pack.sha256)));
    }
    let info = PackInfo { id: pack.id.clone(), schema, sha256: pack.sha256.clone(), bytes: pack.bytes, version, installed_at };
    let json = serde_json::to_vec_pretty(&info).map_err(|e| err("EIO", e))?;
    let info_path = partial.join(PACK_JSON);
    fs::write(&info_path, json).map_err(|e| io_err(&e, "write", &info_path))?;
    if cancel.load(Ordering::SeqCst) {
      return Err(err("ECANCELED", "the install was cancelled"));
    }
    fs::rename(&partial, &dir).map_err(|e| io_err(&e, "rename", &partial))?;
    Ok(dir)
  })();
  if outcome.is_err() {
    let _ = fs::remove_dir_all(&partial);
  }
  outcome
}

/// sha256 of a file, reporting the bytes read as the `verify` phase.
fn hash_file(path: &Path, id: &str, reporter: &Reporter) -> Result<String, String> {
  let mut file = File::open(path).map_err(|e| io_err(&e, "open", path))?;
  let total = file.metadata().map_err(|e| io_err(&e, "stat", path))?.len();
  let mut hasher = Sha256::new();
  let mut buffer = vec![0u8; 1 << 20];
  let mut done = 0u64;
  loop {
    let n = file.read(&mut buffer).map_err(|e| io_err(&e, "read", path))?;
    if n == 0 {
      break;
    }
    hasher.update(&buffer[..n]);
    done += n as u64;
    reporter.report(id, "verify", done, total);
  }
  if total == 0 {
    reporter.report(id, "verify", 0, 0);
  }
  Ok(hex(&hasher.finalize()))
}

fn hex(bytes: &[u8]) -> String {
  bytes.iter().map(|b| format!("{b:02x}")).collect()
}

/// What to say about a file that is not any pack this version lists: another version of a Miteiru
/// language pack (EVERSION, naming it), or something else (EBADPACK).
fn explain_foreign_file(path: &Path, app_version: &str) -> String {
  let name = path.file_name().map_or_else(String::new, |n| n.to_string_lossy().into_owned());
  let header = File::open(path)
    .map_err(|e| io_err(&e, "open", path))
    .and_then(|mut file| {
      let size = file.metadata().map_err(|e| io_err(&e, "stat", path))?.len();
      read_header(&mut file, size, &name)
    });
  match header {
    Ok(header) => match header.dataset.strip_prefix(DATASET_PREFIX) {
      Some(id) if !id.is_empty() => err(
        "EVERSION",
        format!("{name} is the {id} language pack, but not the version Miteiru {app_version} expects; download the one from this release"),
      ),
      _ => bad_pack(format!("{name} is a data table, but not a Miteiru language pack")),
    },
    Err(message) => message,
  }
}

/// `langpack_install_file`, minus the page: hashes the file, finds the manifest pack it is, installs it.
fn install_file_blocking(
  env: &Env,
  manifest: &Manifest,
  path: &Path,
  installs: &Installs,
  reporter: &Reporter,
) -> Result<LanguagePack, String> {
  let probe = path.file_name().map_or_else(String::new, |n| n.to_string_lossy().into_owned());
  let sha = hash_file(path, &probe, reporter)?;
  let Some(pack) = manifest.packs.iter().find(|p| p.sha256.eq_ignore_ascii_case(&sha)) else {
    return Err(explain_foreign_file(path, &manifest.app_version));
  };
  let slot = installs.begin(&pack.id)?;
  if study::already_current(env, pack)? {
    return Ok(view(env, pack));
  }
  install_blocking(&env.root, pack, path, &slot.job.cancel, reporter)?;
  Ok(view(env, pack))
}

/// A stale or unreadable portable archive falls back to the pinned release.
/// Once verified, propagate any unpacking or runtime validation error.
fn try_install_local_archive(
  env: &Env,
  pack: &ManifestPack,
  path: &Path,
  cancel: &AtomicBool,
  reporter: &Reporter,
) -> Result<Option<LanguagePack>, String> {
  let sha = hash_file(path, &pack.id, reporter);
  if cancel.load(Ordering::SeqCst) {
    return Err(err("ECANCELED", "the install was cancelled"));
  }
  if !sha.is_ok_and(|sha| sha == pack.sha256) {
    return Ok(None);
  }
  install_blocking(&env.root, pack, path, cancel, reporter)?;
  Ok(Some(view(env, pack)))
}

// ---- Downloading ---------------------------------------------------------------------------

fn network_error(url: &str, e: &reqwest::Error) -> String {
  let detail = if e.is_timeout() {
    "no data arrived for 60 seconds".to_string()
  } else {
    e.to_string()
  };
  err("ENETWORK", format!("{url}: {detail}"))
}

/// Streams the pack to `part`, hashing as it goes. Fails as soon as more than `pack.bytes` arrives.
async fn download(
  url: &str,
  pack: &ManifestPack,
  part: &Path,
  cancel: &AtomicBool,
  reporter: &Reporter,
) -> Result<(), String> {
  let client = super::http::client_builder()
    .connect_timeout(CONNECT_TIMEOUT)
    .read_timeout(READ_TIMEOUT)
    .redirect(reqwest::redirect::Policy::limited(10))
    .user_agent(concat!("Miteiru/", env!("CARGO_PKG_VERSION")))
    .build()
    .map_err(|e| err("EIO", format!("http client: {e}")))?;
  let mut response = client.get(url).send().await.map_err(|e| network_error(url, &e))?;
  let status = response.status();
  if !status.is_success() {
    return Err(err(&format!("EHTTP {}", status.as_u16()), format!("{} for {url}", status.canonical_reason().unwrap_or("error"))));
  }
  if response.content_length().is_some_and(|length| length > pack.bytes) {
    return Err(err("ESIZE", format!("the server announced more than the {} bytes the manifest lists", pack.bytes)));
  }
  let mut out = File::create(part).map_err(|e| io_err(&e, "open", part))?;
  let mut hasher = Sha256::new();
  let mut received = 0u64;
  loop {
    let chunk = response.chunk().await.map_err(|e| network_error(url, &e))?;
    if cancel.load(Ordering::SeqCst) {
      return Err(err("ECANCELED", "the install was cancelled"));
    }
    let Some(chunk) = chunk else { break };
    received += chunk.len() as u64;
    if received > pack.bytes {
      return Err(err("ESIZE", format!("more than the {} bytes the manifest lists arrived", pack.bytes)));
    }
    hasher.update(&chunk);
    out.write_all(&chunk).map_err(|e| io_err(&e, "write", part))?;
    reporter.report(&pack.id, "download", received, pack.bytes);
  }
  out.flush().map_err(|e| io_err(&e, "write", part))?;
  drop(out);
  if received != pack.bytes {
    return Err(err("ESIZE", format!("{received} bytes arrived, the manifest lists {}", pack.bytes)));
  }
  reporter.report(&pack.id, "download", received, pack.bytes);
  let sha = hex(&hasher.finalize());
  if !sha.eq_ignore_ascii_case(&pack.sha256) {
    return Err(err("ECHECKSUM", format!("the download's sha256 is {sha}, the manifest lists {}", pack.sha256)));
  }
  reporter.report(&pack.id, "verify", received, received);
  Ok(())
}

/// Download, then unpack. Removes the `.part` file whatever happens.
async fn download_and_install(
  env: Env,
  pack: ManifestPack,
  url: String,
  cancel: Arc<AtomicBool>,
  reporter: Reporter,
) -> Result<(), String> {
  let downloads = env.root.join(DOWNLOADS_DIR);
  fs::create_dir_all(&downloads).map_err(|e| io_err(&e, "mkdir", &downloads))?;
  let part = downloads.join(format!("{}.part", pack.file));
  let _ = fs::remove_file(&part);
  let outcome = match download(&url, &pack, &part, &cancel, &reporter).await {
    Ok(()) => {
      let (root, pack, part, cancel, reporter) = (env.root.clone(), pack.clone(), part.clone(), cancel.clone(), reporter.clone());
      tauri::async_runtime::spawn_blocking(move || install_blocking(&root, &pack, &part, &cancel, &reporter))
        .await
        .map_err(|e| err("EIO", format!("the unpacking task failed: {e}")))
        .and_then(|result| result.map(|_| ()))
    }
    Err(message) => Err(message),
  };
  let _ = fs::remove_file(&part);
  outcome
}

// ---- Removing and cleaning up --------------------------------------------------------------

/// Takes the pack out of use at once (pack.json first), then tries to delete the folders; a table that
/// is still open on Windows blocks the delete, and the next start's cleanup finishes it.
fn remove_pack(root: &Path, id: &str) {
  let found: Vec<PathBuf> = installs(root).into_iter().filter(|i| i.info.id == id).map(|i| i.dir).collect();
  for dir in &found {
    let _ = fs::remove_file(dir.join(PACK_JSON));
  }
  for dir in &found {
    let _ = fs::remove_dir_all(dir);
  }
}

/// Keep the previous verified study revision as well, for offline rollback.
/// Returns what it removed, for the log.
pub fn collect_garbage(root: &Path) -> Vec<String> {
  let mut removed = Vec::new();
  let mut remove = |path: &Path| {
    let outcome = if path.is_dir() { fs::remove_dir_all(path) } else { fs::remove_file(path) };
    removed.push(format!("{} ({})", path.display(), outcome.as_ref().map_or_else(|e| e.to_string(), |_| "removed".into())));
  };
  let Ok(entries) = fs::read_dir(root) else { return removed };
  let mut whole: Vec<(PathBuf, PackInfo)> = Vec::new();
  for entry in entries.flatten() {
    let path = entry.path();
    let name = entry.file_name().to_string_lossy().into_owned();
    if name == DOWNLOADS_DIR || name.starts_with(PARTIAL_PREFIX) {
      remove(&path);
    } else if path.is_dir() {
      match read_install(&path) {
        Some(info) if info.schema.checked(&info.id).is_err() => continue,
        Some(info) => whole.push((path, info)),
        None => remove(&path),
      }
    }
  }
  // Keep the same two revisions that study::sources would select even if the
  // system clock changed. Core packs still follow newest_install's time order.
  let rank = |(path, info): &(PathBuf, PackInfo)| {
    let rev = if study::known(&info.id) { study::revision(&info.version) } else { None };
    (rev, info.installed_at, path.file_name().map(|n| n.to_os_string()))
  };
  whole.sort_by_key(|item| std::cmp::Reverse(rank(item)));
  let mut kept = HashSet::new();
  let mut revisions: HashMap<&str, HashSet<u32>> = HashMap::new();
  for (path, info) in &whole {
    if study::known(&info.id) {
      let seen = revisions.entry(&info.id).or_default();
      if let Some(source) = study::installed(path, info) {
        if seen.len() < 2 && seen.insert(source.revision) {
          continue;
        }
      }
      remove(path);
    } else if !kept.insert(&info.id) {
      remove(path);
    }
  }
  removed
}

// ---- Commands ------------------------------------------------------------------------------

/// The worker only needs existence, in input order. Like fs_stat, count a symlink
/// itself even when dangling. Unreadable candidates are skipped by the resolver.
#[tauri::command]
pub async fn langpack_probe(paths: Vec<String>) -> Result<Vec<bool>, String> {
  tauri::async_runtime::spawn_blocking(move || {
    paths.iter().map(|path| fs::symlink_metadata(path).is_ok()).collect()
  }).await.map_err(|error| format!("EIO: language asset lookup failed: {error}"))
}

#[tauri::command]
pub async fn langpack_caption_dir(app: tauri::AppHandle, id: String) -> Result<Option<String>, String> {
  let root = root_dir(&app)?;
  tauri::async_runtime::spawn_blocking(move || caption_dir(&root, &id))
    .await.map_err(|error| err("EIO", format!("caption pack verification failed: {error}")))?
}

#[tauri::command]
pub async fn langpack_status(app: tauri::AppHandle, installs: State<'_, Installs>) -> Result<LanguagePackStatus, String> {
  let env = env_of(&app)?;
  let mut status = status_of(&env, &app.package_info().version.to_string());
  installs.1.update_status(&env, &mut status);
  status.running = installs.running();
  Ok(status)
}

#[tauri::command]
pub async fn langpack_install(
  app: tauri::AppHandle,
  installs: State<'_, Installs>,
  id: String,
  on_progress: Channel<LanguagePackProgress>,
) -> Result<LanguagePack, String> {
  // Take the slot first, so a cancel that arrives while the manifest is read still finds the job.
  let slot = installs.begin(&id)?;
  let env = env_of(&app)?;
  let manifest = installs.1.offers(require_manifest(&env)?);
  let pack = manifest
    .packs
    .iter()
    .find(|p| p.id == id)
    .cloned()
    .ok_or_else(|| err("EUNKNOWN", format!("no language pack named {id:?}")))?;
  if study::already_current(&env, &pack)? {
    return Ok(view(&env, &pack));
  }
  if slot.job.cancel.load(Ordering::SeqCst) {
    return Err(err("ECANCELED", "the install was cancelled"));
  }
  let reporter = Reporter::new({
    let job = slot.job.clone();
    move |progress| {
      *job.progress.lock().unwrap() = Some(progress.clone());
      let _ = on_progress.send(progress);
    }
  });
  if let Some(path) = translation_pin(&id).and_then(|pin| pin.local_archive(&env)) {
    let (env, pack, cancel, reporter) = (env.clone(), pack.clone(), slot.job.cancel.clone(), reporter.clone());
    let installed = tauri::async_runtime::spawn_blocking(move || {
      try_install_local_archive(&env, &pack, &path, &cancel, &reporter)
    }).await.map_err(|e| err("EIO", format!("the install task failed: {e}")))??;
    if let Some(installed) = installed {
      return Ok(installed);
    }
  }
  let url = pack_download_url(&manifest, &pack);
  let task = tauri::async_runtime::spawn(download_and_install(
    env.clone(),
    pack.clone(),
    url,
    slot.job.cancel.clone(),
    reporter,
  ));
  let handle = task.inner().abort_handle();
  *slot.job.abort.lock().unwrap() = Some(Box::new(move || handle.abort()));
  // A cancel that came in before the abort was in place.
  if slot.job.cancel.load(Ordering::SeqCst) {
    task.abort();
  }
  let outcome = task.await;
  let part = env.root.join(DOWNLOADS_DIR).join(format!("{}.part", pack.file));
  let _ = fs::remove_file(&part);
  match outcome {
    Ok(Ok(())) => Ok(view(&env, &pack)),
    Ok(Err(message)) => Err(message),
    Err(_) if slot.job.cancel.load(Ordering::SeqCst) => Err(err("ECANCELED", "the install was cancelled")),
    Err(e) => Err(err("EIO", format!("the install task failed: {e}"))),
  }
}

#[tauri::command]
pub async fn langpack_install_file(
  app: tauri::AppHandle,
  installs: State<'_, Installs>,
  path: String,
  on_progress: Channel<LanguagePackProgress>,
) -> Result<LanguagePack, String> {
  let env = env_of(&app)?;
  let manifest = installs.1.offers(require_manifest(&env)?);
  let reporter = Reporter::channel(on_progress);
  let installs = installs.inner().clone();
  let path = PathBuf::from(path);
  tauri::async_runtime::spawn_blocking(move || install_file_blocking(&env, &manifest, &path, &installs, &reporter))
    .await
    .map_err(|e| err("EIO", format!("the install task failed: {e}")))?
}

#[tauri::command]
pub async fn langpack_cancel(installs: State<'_, Installs>, id: String) -> Result<(), String> {
  installs.cancel(&id);
  Ok(())
}

#[tauri::command]
pub async fn langpack_remove(app: tauri::AppHandle, installs: State<'_, Installs>, id: String) -> Result<(), String> {
  let env = env_of(&app)?;
  let _slot = installs.begin(&id)?;
  remove_pack(&env.root, &id);
  Ok(())
}

#[cfg(test)]
mod tests {
  use super::*;

  /// A temp folder that goes away with the test.
  struct Temp(PathBuf);

  impl Temp {
    fn new(name: &str) -> Temp {
      let nanos = SystemTime::now().duration_since(UNIX_EPOCH).unwrap().as_nanos();
      let dir = std::env::temp_dir().join(format!("miteiru-langpack-{name}-{}-{nanos}", std::process::id()));
      fs::create_dir_all(&dir).unwrap();
      Temp(dir)
    }

    fn path(&self) -> &Path {
      &self.0
    }
  }

  impl Drop for Temp {
    fn drop(&mut self) {
      let _ = fs::remove_dir_all(&self.0);
    }
  }

  /// A minimal MTRPACK2 writer: one block per `per_block` entries, in the order given (not sorted).
  fn pack_bytes(dataset: &str, codec: &str, entries: &[(&str, &[u8])], per_block: usize) -> Vec<u8> {
    versioned_bytes(dataset, codec, entries, per_block, "abc123abc123")
  }

  fn versioned_bytes(dataset: &str, codec: &str, entries: &[(&str, &[u8])], per_block: usize, version: &str) -> Vec<u8> {
    let mut data = Vec::new();
    let mut blocks = Vec::new();
    for chunk in entries.chunks(per_block.max(1)) {
      let mut raw = Vec::new();
      for (key, value) in chunk {
        raw.extend((key.len() as u32).to_le_bytes());
        raw.extend(key.as_bytes());
        raw.extend((value.len() as u32).to_le_bytes());
        raw.extend(*value);
      }
      let frame = zstd::encode_all(&raw[..], 3).unwrap();
      blocks.push(serde_json::json!([chunk[0].0, data.len(), frame.len(), chunk.len()]));
      data.extend(frame);
    }
    let header = serde_json::json!({
      "format": 2, "dataset": dataset, "version": version, "codec": codec, "compression": "zstd",
      "source": {"name": "t", "url": "https://example.test/", "license": "CC0"},
      "entries": entries.len(), "blocks": blocks,
    });
    let header = serde_json::to_vec(&header).unwrap();
    let mut out = MAGIC.to_vec();
    out.extend((header.len() as u32).to_le_bytes());
    out.extend(header);
    out.extend(data);
    out
  }

  fn sha(bytes: &[u8]) -> String {
    hex(&Sha256::digest(bytes))
  }

  fn with_schema(bytes: &[u8], category: Value, version: Value) -> Vec<u8> {
    let start = 12 + u32::from_le_bytes(bytes[8..12].try_into().unwrap()) as usize;
    let mut header: Value = serde_json::from_slice(&bytes[12..start]).unwrap();
    header["schemaCategory"] = category;
    header["schemaVersion"] = version;
    let raw = serde_json::to_vec(&header).unwrap();
    let mut changed = MAGIC.to_vec();
    changed.extend((raw.len() as u32).to_le_bytes());
    changed.extend(raw);
    changed.extend(&bytes[start..]);
    changed
  }

  fn manifest_pack(id: &str, bytes: &[u8]) -> ManifestPack {
    ManifestPack {
      schema: PackSchema::default(),
      id: id.into(),
      title: id.into(),
      file: format!("Miteiru-language-{id}.mtrpack"),
      release_tag: None,
      bytes: bytes.len() as u64,
      sha256: sha(bytes),
      plugins: vec![id.into()],
      languages: vec![format!("{id}-lang")],
      revision: None,
      terms: None,
    }
  }

  fn quiet() -> Reporter {
    Reporter::new(|_| {})
  }

  fn no_cancel() -> AtomicBool {
    AtomicBool::new(false)
  }

  const SAMPLE: &[(&str, &[u8])] = &[
    ("vietnamese/asset-manifest.json", b"{}"),
    ("vietnamese/vietnamese/vnedict.txt.zst", b"nuoc\nxin chao"),
    ("vietnamese/vietnamese/empty.bin", b""),
    ("vietnamese/日本.txt", b"unicode name"),
  ];

  fn sample_pack() -> Vec<u8> {
    pack_bytes("language-pack/vietnamese", "file", SAMPLE, 2)
  }

  fn extract_bytes(bytes: &[u8], id: &str) -> (Temp, Result<String, String>) {
    let temp = Temp::new("extract");
    let file = temp.path().join("pack.mtrpack");
    fs::write(&file, bytes).unwrap();
    let result = extract(&file, id, &temp.path().join("out"), &no_cancel(), &quiet());
    (temp, result)
  }

  fn rejected(entries: &[(&str, &[u8])]) -> String {
    let (_temp, result) = extract_bytes(&pack_bytes("language-pack/vietnamese", "file", entries, 10), "vietnamese");
    result.expect_err("the pack should be rejected")
  }

  #[test]
  fn extracts_every_file_byte_for_byte() {
    let (temp, result) = extract_bytes(&sample_pack(), "vietnamese");
    assert_eq!(result.unwrap(), "abc123abc123");
    for (key, value) in SAMPLE {
      let path = key.split('/').fold(temp.path().join("out").join(ASSETS_DIR), |p, part| p.join(part));
      assert_eq!(&fs::read(&path).unwrap(), value, "{key}");
    }
  }

  #[test]
  fn category_versions_are_checked_before_an_archive_or_nested_dictionary_goes_live() {
    let temp = Temp::new("schema");
    let file = temp.path().join("test.mtrpack");
    let root = temp.path().join("root");
    let install = |bytes: &[u8]| {
      fs::write(&file, bytes).unwrap();
      install_blocking(&root, &manifest_pack("notes-en", bytes), &file, &no_cancel(), &quiet())
    };
    let wrap = |inner: &[u8]| pack_bytes("language-pack/notes-en", "file", &[("notes-en/dictionary.mtrpack", inner)], 1);
    let table = pack_bytes("english/definitions", "text", &[("a", b"one")], 1);
    let legacy = wrap(&table);
    let previous = install(&legacy).unwrap();
    let marker = read_install(&previous).unwrap();
    assert_eq!(marker.schema.schema_category, Some("english-dictionary".into()));
    assert_eq!(marker.schema.schema_version, Some(1.into()));
    for invalid in [Value::Null, 0.into(), 2.into(), (-1).into(), "1".into(), false.into(), 1.5.into()] {
      let outer = with_schema(&legacy, "english-dictionary".into(), invalid.clone());
      let inner = wrap(&with_schema(&table, "english-definitions".into(), invalid));
      for bytes in [outer, inner] {
        assert!(install(&bytes).unwrap_err().starts_with("EVERSION"));
      }
    }
    assert!(install(&with_schema(&legacy, "study-notes".into(), 1.into())).unwrap_err().starts_with("EVERSION"));
    assert!(install(&wrap(&pack_bytes("japanese/jmdict", "text", &[], 1))).unwrap_err().starts_with("EBADPACK"));
    assert_eq!(newest_install(&root, "notes-en").unwrap().dir, previous);
    assert_eq!(fs::read_dir(&root).unwrap().count(), 1);
    let inner = with_schema(&table, "english-definitions".into(), 1.into());
    install(&with_schema(&wrap(&inner), "english-dictionary".into(), 1.into())).unwrap();
  }

  #[test]
  fn incompatible_catalog_rows_do_not_hide_compatible_packs() {
    let temp = Temp::new("schema-catalog");
    let (env, _) = env_in(&temp, &[manifest_pack("spoken", b"a"), manifest_pack("notes-ja", b"b")]);
    let path = env.resources.join(MANIFEST_FILE);
    let mut catalog: Value = serde_json::from_slice(&fs::read(&path).unwrap()).unwrap();
    catalog["packs"][1]["schemaCategory"] = "study-notes".into();
    catalog["packs"][1]["schemaVersion"] = 1.into();
    for invalid in [2.into(), Value::Null, "1".into()] {
      catalog["packs"][0]["schemaVersion"] = invalid;
      fs::write(&path, serde_json::to_vec(&catalog).unwrap()).unwrap();
      let current = read_manifest(&env.resources).unwrap();
      assert!(!current.packs.iter().any(|p| p.id == "spoken"));
      assert!(current.packs.iter().any(|p| p.id == "notes-ja"));
    }
  }

  #[test]
  fn rejects_keys_that_could_escape_or_confuse() {
    for key in ["../x", "/x", "a\\b", "C:x", "a/../x", "a//b", "./a", "a/", "", &"k".repeat(513)] {
      let message = rejected(&[("ok/file", b"fine"), (key, b"bad")]);
      assert!(message.starts_with("EBADPACK"), "{key:?}: {message}");
    }
    let message = rejected(&[("a/b", b"1"), ("a/b", b"2")]);
    assert!(message.starts_with("EBADPACK") && message.contains("duplicate"), "{message}");
  }

  #[test]
  fn rejects_the_wrong_codec_dataset_and_counts() {
    let temp = Temp::new("wrong");
    let file = temp.path().join("p.mtrpack");
    let try_it = |bytes: Vec<u8>, id: &str| {
      fs::write(&file, bytes).unwrap();
      extract(&file, id, &temp.path().join("out"), &no_cancel(), &quiet()).expect_err("rejected")
    };
    assert!(try_it(pack_bytes("language-pack/vietnamese", "text", SAMPLE, 2), "vietnamese").contains("codec"));
    assert!(try_it(sample_pack(), "mandarin").contains("not the mandarin pack"));
    assert!(try_it(b"not a pack at all, only text".to_vec(), "vietnamese").starts_with("EBADPACK"));
    // A header that promises more entries than the blocks hold.
    let mut tampered = sample_pack();
    let header_end = 12 + u32::from_le_bytes(tampered[8..12].try_into().unwrap()) as usize;
    let header = String::from_utf8(tampered[12..header_end].to_vec()).unwrap().replace("\"entries\":4", "\"entries\":5");
    tampered[12..header_end].copy_from_slice(header.as_bytes());
    assert!(try_it(tampered, "vietnamese").starts_with("EBADPACK"));
  }

  #[test]
  fn a_failed_extraction_leaves_no_install_and_cancel_stops_it() {
    let temp = Temp::new("cancel");
    let file = temp.path().join("p.mtrpack");
    let bytes = sample_pack();
    fs::write(&file, &bytes).unwrap();
    let pack = manifest_pack("vietnamese", &bytes);
    let cancelled = AtomicBool::new(true);
    let message = install_blocking(&temp.path().join("root"), &pack, &file, &cancelled, &quiet()).unwrap_err();
    assert!(message.starts_with("ECANCELED"), "{message}");
    let left: Vec<_> = fs::read_dir(temp.path().join("root")).unwrap().flatten().collect();
    assert!(left.is_empty(), "left behind: {left:?}");
  }

  fn env_in(temp: &Temp, manifest: &[ManifestPack]) -> (Env, Manifest) {
    let resources = temp.path().join("resources");
    fs::create_dir_all(&resources).unwrap();
    let manifest = Manifest { app_version: "9.9.9".into(), base_url: "https://example.test/dl/".into(), packs: manifest.to_vec() };
    let json = serde_json::json!({
      "format": 1, "appVersion": manifest.app_version, "baseUrl": manifest.base_url,
      "packs": manifest.packs.iter().map(|p| serde_json::json!({
        "id": p.id, "title": p.title, "file": p.file, "bytes": p.bytes, "sha256": p.sha256,
        "plugins": p.plugins, "languages": p.languages, "revision": p.revision, "terms": p.terms,
      })).collect::<Vec<_>>(),
    });
    fs::write(resources.join(MANIFEST_FILE), serde_json::to_vec(&json).unwrap()).unwrap();
    (Env { root: temp.path().join("root"), resources }, manifest)
  }

  #[test]
  fn installs_from_a_file_and_reports_states() {
    let temp = Temp::new("install");
    let bytes = sample_pack();
    let pack = manifest_pack("vietnamese", &bytes);
    let (env, manifest) = env_in(&temp, &[pack.clone()]);
    let status = status_of(&env, "9.9.9");
    assert!(status.manifest_found);
    assert_eq!(status.base_url, "https://example.test/dl/");
    assert_eq!(status.packs[0].state, PackState::Missing);

    let file = temp.path().join("downloaded.mtrpack");
    fs::write(&file, &bytes).unwrap();
    let events = Arc::new(Mutex::new(Vec::new()));
    let sink = events.clone();
    let reporter = Reporter::new(move |p| sink.lock().unwrap().push(p));
    let installed = install_file_blocking(&env, &manifest, &file, &Installs::default(), &reporter).unwrap();
    assert_eq!(installed.state, PackState::Installed);
    assert_eq!(installed.installed_sha256.as_deref(), Some(pack.sha256.as_str()));
    let dir = PathBuf::from(installed.dir.unwrap());
    assert!(dir.starts_with(&env.root));
    assert!(dir.file_name().unwrap().to_string_lossy().starts_with(&format!("vietnamese-{}-", sha_prefix(&pack.sha256))));
    assert_eq!(fs::read(dir.join("language-assets/vietnamese/vietnamese/vnedict.txt.zst")).unwrap(), b"nuoc\nxin chao");
    assert!(dir.join(PACK_JSON).is_file());
    assert!(fs::read_dir(&env.root).unwrap().flatten().all(|e| !e.file_name().to_string_lossy().starts_with(PARTIAL_PREFIX)));
    let events = events.lock().unwrap();
    assert!(events.iter().any(|e| e.phase == "verify" && e.done == e.total));
    let last = events.last().unwrap();
    assert_eq!((last.phase, last.done, last.total), ("install", 4, 4));

    // A newer manifest with other bytes makes it outdated; removing it makes it missing at once.
    let newer = ManifestPack { sha256: "f".repeat(64), ..pack.clone() };
    let (env2, _) = env_in(&temp, &[newer]);
    assert_eq!(status_of(&env2, "9.9.9").packs[0].state, PackState::Outdated);
    remove_pack(&env.root, "vietnamese");
    assert_eq!(status_of(&env, "9.9.9").packs[0].state, PackState::Missing);
    assert!(!dir.join(PACK_JSON).exists());
  }

  #[test]
  fn a_file_that_is_not_listed_is_a_version_or_a_bad_pack() {
    let temp = Temp::new("foreign");
    let bytes = sample_pack();
    let (env, manifest) = env_in(&temp, &[manifest_pack("vietnamese", &bytes)]);
    let try_file = |name: &str, content: Vec<u8>| {
      let file = temp.path().join(name);
      fs::write(&file, content).unwrap();
      install_file_blocking(&env, &manifest, &file, &Installs::default(), &quiet()).unwrap_err()
    };
    // Another build of the same pack: valid, but its sha256 is not the manifest's.
    let other = pack_bytes("language-pack/vietnamese", "file", &[("vietnamese/x", b"other build")], 1);
    let message = try_file("other.mtrpack", other);
    assert!(message.starts_with("EVERSION") && message.contains("vietnamese"), "{message}");
    // A pack of an id this version does not list.
    let message = try_file("korean.mtrpack", pack_bytes("language-pack/korean", "file", &[("korean/x", b"1")], 1));
    assert!(message.starts_with("EVERSION") && message.contains("korean"), "{message}");
    // A data table that is not a language pack, and a file that is not a table.
    let message = try_file("dict.pack", pack_bytes("japanese/jmdict", "jmdict-1", &[("a", b"1")], 1));
    assert!(message.starts_with("EBADPACK"), "{message}");
    assert!(try_file("text.txt", b"hello".to_vec()).starts_with("EBADPACK"));
    assert!(try_file("empty.bin", Vec::new()).starts_with("EBADPACK"));
    assert!(fs::read_dir(&env.root).map_or(true, |mut d| d.next().is_none()));
  }

  #[test]
  fn a_file_with_an_unlisted_sha256_is_not_unpacked() {
    // The manifest lists other bytes than the file holds, so the file is not that pack: nothing is unpacked.
    let temp = Temp::new("sha");
    let bytes = sample_pack();
    let wrong = ManifestPack { sha256: sha(b"something else"), ..manifest_pack("vietnamese", &bytes) };
    let (env, manifest) = env_in(&temp, &[wrong]);
    let file = temp.path().join("p.mtrpack");
    fs::write(&file, &bytes).unwrap();
    let message = install_file_blocking(&env, &manifest, &file, &Installs::default(), &quiet()).unwrap_err();
    assert!(message.starts_with("EVERSION"), "{message}");
    assert!(newest_install(&env.root, "vietnamese").is_none());
  }

  fn study_pack(id: &str, revision: u32, key: &str, data: &[u8]) -> (ManifestPack, Vec<u8>) {
    let codec = if id == "spoken" { "file" } else { "text" };
    let bytes = versioned_bytes(&format!("language-pack/{id}"), codec, &[(key, data)], 1, &format!("v1-r{revision}"));
    let pack = ManifestPack {
      revision: Some(revision), languages: vec![], plugins: vec![], ..manifest_pack(id, &bytes)
    };
    (pack, bytes)
  }

  fn sample_note(rev: u32) -> (ManifestPack, Vec<u8>) {
    let note = serde_json::json!({
      "definition": format!("learn {rev}"), "usageNote": "Talk about a skill.", "grammar": "学习汉语",
      "examples": [{"sentence":"我想学习。","meaning":"I want to learn."},{"sentence":"他在学习。","meaning":"He is studying."}],
      "relatedTerms":["复习"]
    });
    study_pack("notes-zh", rev, "学习", &serde_json::to_vec(&note).unwrap())
  }

  fn study_install(env: &Env, item: &(ManifestPack, Vec<u8>)) -> Result<LanguagePack, String> {
    let (pack, bytes) = item;
    let path = env.resources.join("from-disk.mtrpack");
    fs::write(&path, bytes).unwrap();
    let mut manifest = require_manifest(env)?;
    manifest.packs = vec![pack.clone()];
    install_file_blocking(env, &manifest, &path, &Installs::default(), &quiet())
  }

  fn check_character_examples(env: &Env, id: &str, region: &str, expected: char) {
    let glyphs = study::examples::indexed_glyphs(env, id, region);
    assert!(glyphs.contains(&expected), "{region} missing {expected}");
    let lang = if region == "zhHant" { "zh-Hant" } else { region };
    let mut count = 0;
    for glyph in &glyphs {
      let words = study::examples::character_words(env, region, &glyph.to_string()).unwrap();
      assert!((1..=3).contains(&words.len()), "{region} {glyph}");
      let mut seen = HashSet::new();
      for word in &words {
        let term = &word.term;
        assert!(seen.insert(term) && term.contains(*glyph) && word.sentence.contains(term), "{region} {glyph} {term}");
        let note = study::note(env, lang, term).unwrap().unwrap_or_else(|| panic!("{region} missing {term}"));
        let form = note.get("traditional").filter(|_| region == "zhHant");
        assert_eq!(form.map_or(&note["matchedTerm"], |v| &v["term"]), term, "{region} {glyph}");
        assert_eq!(form.and_then(|v| v.get("definition")).unwrap_or(&note["definition"]), &word.definition, "{term}");
        let matches = note["examples"].as_array().unwrap().iter().enumerate().any(|(i, row)| {
          let sentence = form.map_or(&row["sentence"], |v| &v["sentences"][i]);
          let meaning = form.and_then(|v| v.get("meanings")).map_or(&row["meaning"], |v| &v[i]);
          sentence == &word.sentence && meaning == &word.meaning
        });
        assert!(matches, "{region} mismatched example for {term}");
        count += 1;
      }
    }
    println!("{region}: {} indexed characters, {count} examples", glyphs.len());
  }

  /// Exercise the production validator against the actual files built by
  /// build:study-packs (also supports the --spoken-only build).
  #[test]
  #[ignore = "requires MITEIRU_STUDY_PACKS pointing to a local build"]
  fn real_study_packs_install_and_load_offline() {
    let source = PathBuf::from(std::env::var("MITEIRU_STUDY_PACKS").expect("MITEIRU_STUDY_PACKS"));
    let catalog: serde_json::Value = serde_json::from_slice(&fs::read(source.join("study-packs.json")).unwrap()).unwrap();
    let packs: Vec<ManifestPack> = serde_json::from_value(catalog["packs"].clone()).unwrap();
    let temp = Temp::new("study-build");
    let (env, manifest) = env_in(&temp, &packs);
    let installs = Installs::default();
    assert!(packs.iter().any(|p| p.id == "spoken"));
    assert!(matches!(packs.len(), 1 | 4));
    for pack in &packs {
      assert!(study::known(&pack.id));
      assert_eq!(pack.file, format!("Miteiru-language-{}.mtrpack", pack.id));
      let file = source.join(&pack.file);
      let result = install_file_blocking(&env, &manifest, &file, &installs, &quiet()).unwrap();
      assert_eq!(result.state, PackState::Installed);
      assert_eq!(result.installed_revision, pack.revision);
      assert_eq!(result.terms, pack.terms);
      assert_eq!(view(&env, pack).installed_sha256.as_ref(), Some(&pack.sha256));
      println!("{}: {:?} ({} bytes)", pack.id, result.terms, pack.bytes);
      if pack.id == "spoken" {
        let raw = study::read(&env, &pack.id, "spoken/data.json").unwrap().unwrap();
        remove_pack(&env.root, &pack.id);
        fs::copy(&file, env.resources.join(&pack.file)).unwrap();
        assert_eq!(view(&env, pack).state, PackState::Bundled);
        assert_eq!(study::read(&env, &pack.id, "spoken/data.json").unwrap().unwrap(), raw);
      } else {
        let (lang, term) = match pack.id.as_str() {
          "notes-ja" => ("ja", "ありがとう"),
          "notes-zh" => ("zh-Hant", "學習"),
          "notes-yue" => ("yue", "唔該"),
          _ => unreachable!(),
        };
        let note = study::note(&env, lang, term).unwrap().unwrap();
        assert!(note["examples"].as_array().unwrap().len() >= 2);
        assert!(result.terms.unwrap() >= 6000);
        if pack.id == "notes-zh" {
          for (query, key) in [("試著", "试着"), ("別著急", "别着急"), ("暱稱", "昵称"), ("想像", "想象"),
            ("學習", "学习"), ("白幹", "白干"), ("白乾", "白乾"), ("著", "著"), ("點讚", "點讚")] {
            let lesson = study::note(&env, lang, query).unwrap().unwrap_or_else(|| panic!("Missing {query}"));
            assert_eq!(lesson["matchedTerm"], key, "{query}");
            if key != query { assert_eq!(lesson["traditional"]["term"], query); }
          }
          let phrases = study::examples::character_words(&env, "zhHant", "暱").unwrap();
          let name = phrases.iter().find(|row| row.term == "暱稱").unwrap();
          assert!(name.sentence.contains("暱稱"));
        }
        match lang {
          "ja" => check_character_examples(&env, &pack.id, "ja", '読'),
          "yue" => check_character_examples(&env, &pack.id, "yue", '睇'),
          _ => {
            check_character_examples(&env, &pack.id, "zh", '学');
            check_character_examples(&env, &pack.id, "zhHant", '學');
          }
        }
      }
    }
  }

  #[test]
  fn traditional_study_fields_are_aligned_checked_and_reversible() {
    use study::examples::character_words;
    let temp = Temp::new("study-variants");
    let first = sample_note(1);
    let (env, _) = env_in(&temp, &[first.0.clone()]);
    study_install(&env, &first).unwrap();
    let next = serde_json::json!({
      "definition":"enclosing square as in 国", "usageNote":"Close it last.", "grammar":"国字框里面",
      "examples":[{"sentence":"国字框里面写个玉，就是国。","meaning":"Put 玉 inside 囗 to write 国."},
        {"sentence":"国字框里是什么？","meaning":"What's inside?"}],
      "relatedTerms":["笔顺"],
      "traditional":{
        "term":"國字框", "grammar":"國字框裡面", "definition":"enclosing square as in 國",
        "sentences":["國字框裡面寫個或，就是國。","國字框裡是什麼？"],
        "meanings":["Put 或 inside 囗 to write 國.","What's inside?"], "relatedTerms":["筆順"]
      }
    });
    let build = |row: &serde_json::Value| study_pack("notes-zh", 2, "国字框", &serde_json::to_vec(row).unwrap());
    for (field, bad) in [
      ("term", serde_json::json!("constructor")), ("term", serde_json::json!("無關")),
      ("relatedTerms", serde_json::json!(["國字框"])), ("relatedTerms", serde_json::json!([])),
      ("sentences", serde_json::json!(["國字框"])), ("sentences", serde_json::json!(["國字框","國字框"])),
      ("meanings", serde_json::json!(["one",""])), ("definition", serde_json::json!(" "))
    ] {
      let mut row = next.clone();
      row["traditional"][field] = bad;
      assert!(study_install(&env, &build(&row)).unwrap_err().starts_with("EBADPACK"));
    }
    study_install(&env, &build(&next)).unwrap();
    let word = character_words(&env, "zhHant", "國").unwrap().pop().unwrap();
    assert_eq!(word.term, "國字框");
    assert_eq!(word.sentence, "國字框裡面寫個或，就是國。");
    assert_eq!(word.meaning, "Put 或 inside 囗 to write 國.");
    assert_eq!(word.definition, "enclosing square as in 國");
    assert_eq!(character_words(&env, "zh", "国").unwrap()[0].meaning, "Put 玉 inside 囗 to write 国.");
    study::rollback(&env, "notes-zh").unwrap();
    assert!(character_words(&env, "zhHant", "國").unwrap().is_empty());
    assert_eq!(character_words(&env, "zhHant", "學").unwrap()[0].term, "學習");
  }

  #[test]
  fn character_words_use_only_the_current_pack_and_selected_script() {
    use study::examples::character_words;
    let temp = Temp::new("study-characters");
    let first = sample_note(1);
    let (env, _) = env_in(&temp, &[first.0.clone()]);
    assert!(character_words(&env, "zh", "学").unwrap().is_empty());
    study_install(&env, &first).unwrap();
    for (region, glyph) in [("ja", "学"), ("yue", "學"), ("zhHant", "学"), ("zh", "學"),
                            ("zh", ""), ("zh", "学习"), ("zh", "X"), ("../notes-zh", "学")] {
      assert!(character_words(&env, region, glyph).unwrap().is_empty());
    }
    let word = character_words(&env, "zhHant", "習").unwrap().pop().unwrap();
    assert_eq!(word.term, "學習");
    assert_eq!(word.sentence, "我想學習。");
    assert_eq!(word.meaning, "I want to learn.");
    assert_eq!(character_words(&env, "zh", "学").unwrap()[0].term, "学习");
    let next = serde_json::json!({
      "definition": "school", "usageNote": "A place of study.", "grammar": "去学校",
      "examples": [{"sentence":"去学校。","meaning":"Go to school."},{"sentence":"这是学校。","meaning":"This is a school."}],
      "relatedTerms": ["学习"]
    });
    let second = study_pack("notes-zh", 2, "学校", &serde_json::to_vec(&next).unwrap());
    study_install(&env, &second).unwrap();
    assert!(character_words(&env, "zhHant", "習").unwrap().is_empty());
    assert_eq!(character_words(&env, "zh", "学").unwrap()[0].term, "学校");
    study::rollback(&env, "notes-zh").unwrap();
    assert_eq!(character_words(&env, "zhHant", "學").unwrap()[0].term, "學習");
    remove_pack(&env.root, "notes-zh");
    assert!(character_words(&env, "zhHant", "習").unwrap().is_empty());
  }

  #[test]
  fn optional_notes_follow_revisions_across_restarts_and_roll_back_offline() {
    let temp = Temp::new("notes-upgrade");
    let first = sample_note(1);
    let (env, _) = env_in(&temp, &[first.0.clone()]);
    let user = temp.path().join("user.notes");
    fs::write(&user, b"my own notes").unwrap();
    assert_eq!(view(&env, &first.0).state, PackState::Missing);
    assert!(study::note(&env, "zh-CN", "学习").unwrap().is_none());
    assert!(!study_install(&env, &first).unwrap().can_rollback);
    let second = sample_note(2);
    assert_eq!(view(&env, &second.0).state, PackState::Outdated);
    let upgraded = study_install(&env, &second).unwrap();
    assert_eq!(upgraded.installed_revision, Some(2));
    assert!(upgraded.can_rollback);
    assert_eq!(study_install(&env, &second).unwrap().dir, upgraded.dir);
    assert_eq!(installs(&env.root).len(), 2);
    assert!(study_install(&env, &first).unwrap_err().starts_with("EVERSION"));
    assert_eq!(status_of(&env, "test").packs[0].state, PackState::Installed);
    assert_eq!(study::note(&env, "zh-CN", "學習").unwrap().unwrap()["definition"], "learn 2");
    assert_eq!(study::note(&env, "zh-CN", "學習").unwrap().unwrap()["matchedTerm"], "学习");
    for lang in ["ja", "yue", "vi", "../notes-zh"] {
      assert!(study::note(&env, lang, "学习").unwrap().is_none());
    }
    assert!(study::note(&env, "zh-CN", "学").unwrap().is_none());
    let third = sample_note(3);
    study_install(&env, &third).unwrap();
    // A clock correction or a restored backup can leave older revisions with
    // newer install dates. Startup must preserve the active and fallback data.
    for mut installed in installs(&env.root) {
      installed.info.installed_at = match installed.info.version.as_str() {
        "v1-r1" => 300, "v1-r2" => 200, _ => 100,
      };
      fs::write(installed.dir.join(PACK_JSON), serde_json::to_vec(&installed.info).unwrap()).unwrap();
    }
    collect_garbage(&env.root);
    assert_eq!(installs(&env.root).len(), 2);
    assert_eq!(study::note(&env, "zh", "学习").unwrap().unwrap()["definition"], "learn 3");
    study::rollback(&env, "notes-zh").unwrap();
    assert_eq!(study::note(&env, "zh-Hant", "學習").unwrap().unwrap()["definition"], "learn 2");
    assert!(study::rollback(&env, "notes-zh").is_err());
    assert!(study::rollback(&env, "japanese").is_err());
    remove_pack(&env.root, "notes-zh");
    assert!(study::note(&env, "zh", "学习").unwrap().is_none());
    assert_eq!(fs::read(user).unwrap(), b"my own notes");
  }

  #[test]
  fn malformed_cancelled_and_damaged_notes_leave_the_last_good_data_active() {
    let temp = Temp::new("notes-damaged");
    let first = sample_note(1);
    let (env, _) = env_in(&temp, &[first.0.clone()]);
    study_install(&env, &first).unwrap();
    let second = sample_note(2);
    let path = env.resources.join("part");
    fs::write(&path, &second.1).unwrap();
    let attempt = |pack: &ManifestPack, cancel| {
      install_blocking(&env.root, pack, &path, &AtomicBool::new(cancel), &quiet()).unwrap_err()
    };
    assert!(attempt(&second.0, true).starts_with("ECANCELED"));
    assert!(attempt(&ManifestPack {revision: Some(3), ..second.0.clone()}, false).starts_with("EBADPACK"));
    assert!(attempt(&ManifestPack {id: "notes-ja".into(), ..second.0.clone()}, false).starts_with("EBADPACK"));
    assert!(attempt(&ManifestPack {sha256: "0".repeat(64), ..second.0.clone()}, false).starts_with("ECHECKSUM"));
    assert!(study_install(&env, &study_pack("notes-zh", 2, "学习", b"{}")).unwrap_err().starts_with("EBADPACK"));
    let misplaced = serde_json::json!({
      "definition": "learn", "usageNote": "A skill.", "grammar": "学习汉语", "relatedTerms": ["复习"],
      "examples": [{"sentence":"他在学习。","meaning":"He is studying."},{"sentence":"我想学习。","meaning":"I want to learn."}]
    });
    let wrong_key = study_pack("notes-zh", 2, "吃饭", &serde_json::to_vec(&misplaced).unwrap());
    assert!(study_install(&env, &wrong_key).unwrap_err().starts_with("EBADPACK"));
    assert_eq!(installs(&env.root).len(), 1);
    let dir = PathBuf::from(study_install(&env, &second).unwrap().dir.unwrap());
    fs::write(dir.join("language-assets/notes-zh/data.mtrpack"), b"truncated").unwrap();
    assert_eq!(view(&env, &second.0).installed_revision, Some(1));
    assert_eq!(study::note(&env, "zh", "学习").unwrap().unwrap()["definition"], "learn 1");
    collect_garbage(&env.root);
    assert_eq!(installs(&env.root).len(), 1);
  }

  #[test]
  fn spoken_defaults_are_available_offline_and_can_be_restored() {
    let temp = Temp::new("spoken-seed");
    let make = |rev| {
      let language = serde_json::json!({
        "entries":[{"surface":"好","reading":"hou2","meaning":"good","hint":"good","example":"好呀"}],
        "phrases":[], "links":{}, "hints":{}, "counters":{}, "adjectives":{}
      });
      let mut obj = serde_json::json!({"id":"spoken","format":1,"revision":rev,"ja":language,"yue":language});
      if rev > 1 {
        obj["zh"] = serde_json::json!({"entries":[{
          "surface":"取件码","traditional":"取件碼","reading":if rev == 2 { "qu3 jian4 ma3" } else { "qu3 jian4 ma6" },
          "meaning":"a code for collecting a parcel","hint":"pickup code","example":"取件码发了吗？"
        }]});
      }
      study_pack("spoken", rev, "spoken/data.json", &serde_json::to_vec(&obj).unwrap())
    };
    let first = make(1);
    let (env, _) = env_in(&temp, &[first.0.clone()]);
    fs::write(env.resources.join(&first.0.file), &first.1).unwrap();
    assert_eq!(view(&env, &first.0).state, PackState::Bundled);
    let second = make(2);
    assert_eq!(view(&env, &second.0).state, PackState::Outdated);
    assert!(study_install(&env, &second).unwrap().can_rollback);
    assert!(study_install(&env, &make(3)).unwrap_err().starts_with("EBADPACK"));
    let active = || {
      let raw = study::read(&env, "spoken", "spoken/data.json").unwrap().unwrap();
      serde_json::from_str::<serde_json::Value>(&raw).unwrap()["revision"].as_u64()
    };
    assert_eq!(active(), Some(2));
    let bad = serde_json::json!({
      "id": "spoken", "format": 1, "revision": 3,
      "ja": {"entries":[{"surface":"好","reading":"こう","meaning":"good","hint":"good","example":"好","misc":false}],
        "phrases":[], "links":{}, "hints":{}, "counters":{}, "adjectives":{}},
      "yue": {"entries":[{"surface":"好","reading":"hou2","meaning":"good","hint":"good","example":"好呀"}],
        "phrases":[], "links":{}, "hints":{}}
    });
    let malformed = study_pack("spoken", 3, "spoken/data.json", &serde_json::to_vec(&bad).unwrap());
    assert!(study_install(&env, &malformed).unwrap_err().starts_with("EBADPACK"));
    assert!(study_install(&env, &study_pack("spoken", 3, "japanese/file", b"bad")).is_err());
    assert_eq!(active(), Some(2));
    study::rollback(&env, "spoken").unwrap();
    assert_eq!(active(), Some(1));
    assert_eq!(view(&env, &first.0).state, PackState::Bundled);
    assert!(study::rollback(&env, "spoken").is_err());
  }

  fn fake_install(root: &Path, name: &str, id: &str, sha: &str, at: u64, whole: bool) -> PathBuf {
    let dir = root.join(name);
    fs::create_dir_all(dir.join(ASSETS_DIR)).unwrap();
    if whole {
      let info = PackInfo { id: id.into(), schema: PackSchema::default(), sha256: sha.into(), bytes: 1, version: "v".into(), installed_at: at };
      fs::write(dir.join(PACK_JSON), serde_json::to_vec(&info).unwrap()).unwrap();
    }
    dir
  }

  #[test]
  fn the_newest_valid_install_is_the_one_used() {
    let temp = Temp::new("newest");
    let root = temp.path();
    fake_install(root, "mandarin-aaaaaaaaaaaa-100", "mandarin", "a", 100, true);
    let newest = fake_install(root, "mandarin-bbbbbbbbbbbb-200", "mandarin", "b", 200, true);
    // Newer by name, but not a whole install (no pack.json): ignored.
    fake_install(root, "mandarin-cccccccccccc-300", "mandarin", "c", 300, false);
    fake_install(root, "hanzi-dddddddddddd-50", "hanzi", "d", 50, true);
    assert_eq!(newest_install(root, "mandarin").unwrap().dir, newest);
    assert_eq!(newest_install(root, "hanzi").unwrap().info.sha256, "d");
    assert!(newest_install(root, "cantonese").is_none());
    // A tie in time is broken by the folder name, so the choice never flips between runs.
    let tie = fake_install(root, "mandarin-eeeeeeeeeeee-200", "mandarin", "e", 200, true);
    assert_eq!(newest_install(root, "mandarin").unwrap().dir, tie);
  }

  #[test]
  fn an_install_from_a_future_client_is_ignored_and_preserved_during_cleanup() {
    let temp = Temp::new("schema-gc");
    let root = temp.path();
    let previous = fake_install(root, "ja-old", "japanese", "a", 100, true);
    let future = fake_install(root, "ja-new", "japanese", "b", 200, true);
    let mut info = read_install(&future).unwrap();
    info.schema.schema_version = Some(2.into());
    fs::write(future.join(PACK_JSON), serde_json::to_vec(&info).unwrap()).unwrap();
    assert_eq!(newest_install(root, "japanese").unwrap().dir, previous);
    assert!(collect_garbage(root).is_empty());
    assert!(previous.is_dir() && future.is_dir());
  }

  #[test]
  fn a_leftover_unpack_folder_is_not_an_install() {
    let temp = Temp::new("partial");
    let root = temp.path();
    fake_install(root, ".partial-mandarin-123", "mandarin", "a", 999, true);
    assert!(installs(root).is_empty());
    assert!(newest_install(root, "mandarin").is_none());
    let whole = fake_install(root, "mandarin-bbbbbbbbbbbb-200", "mandarin", "b", 200, true);
    assert_eq!(newest_install(root, "mandarin").unwrap().dir, whole);
  }

  #[test]
  fn cleanup_keeps_only_the_newest_whole_install_of_each_pack() {
    let temp = Temp::new("gc");
    let root = temp.path();
    let old = fake_install(root, "mandarin-aaaaaaaaaaaa-100", "mandarin", "a", 100, true);
    let new = fake_install(root, "mandarin-bbbbbbbbbbbb-200", "mandarin", "b", 200, true);
    let hanzi = fake_install(root, "hanzi-dddddddddddd-50", "hanzi", "d", 50, true);
    let broken = fake_install(root, "vietnamese-ffffffffffff-10", "vietnamese", "f", 10, false);
    fs::create_dir_all(root.join(".partial-mandarin-123/language-assets")).unwrap();
    fs::create_dir_all(root.join(DOWNLOADS_DIR)).unwrap();
    fs::write(root.join(DOWNLOADS_DIR).join("x.part"), b"half").unwrap();
    let removed = collect_garbage(root);
    assert_eq!(removed.len(), 4, "{removed:?}");
    assert!(new.is_dir() && hanzi.is_dir());
    assert!(!old.exists() && !broken.exists());
    assert!(!root.join(".partial-mandarin-123").exists() && !root.join(DOWNLOADS_DIR).exists());
    // Nothing left to do on a second run, and a missing root is fine.
    assert!(collect_garbage(root).is_empty());
    assert!(collect_garbage(&root.join("nope")).is_empty());
  }

  #[test]
  fn bundled_means_every_plugin_folder_is_in_the_resources() {
    let temp = Temp::new("bundled");
    let bytes = sample_pack();
    let mut pack = manifest_pack("japanese", &bytes);
    pack.plugins = vec!["japanese".into(), "han-character-core".into()];
    let (env, _) = env_in(&temp, &[pack.clone()]);
    let assets = env.resources.join(ASSETS_DIR);
    fs::create_dir_all(assets.join("japanese")).unwrap();
    fs::write(assets.join("japanese/asset-manifest.json"), b"{}").unwrap();
    assert_eq!(view(&env, &pack).state, PackState::Missing);
    fs::create_dir_all(assets.join("han-character-core")).unwrap();
    fs::write(assets.join("han-character-core/asset-manifest.json"), b"{}").unwrap();
    let bundled = view(&env, &pack);
    assert_eq!((bundled.state, bundled.dir), (PackState::Bundled, None));
  }

  const CAPTION_IDS: [&str; 4] = [
    "captions-sensevoice-win-x64", "captions-sensevoice-yue-win-x64",
    "captions-sensevoice-zh-win-x64", "captions-sensevoice-ja-win-x64",
  ];

  #[test]
  fn a_build_without_a_data_manifest_only_offers_compatible_optional_runtimes() {
    let temp = Temp::new("nomanifest");
    let env = Env { root: temp.path().join("root"), resources: temp.path().join("resources") };
    let status = status_of(&env, "9.9.9");
    assert_eq!(status.manifest_found, HAS_WINDOWS_RUNTIMES);
    if HAS_WINDOWS_RUNTIMES {
      let expected = [TRANSLATION_ID, CANTONESE_ID, MANDARIN_ID].into_iter().chain(CAPTION_IDS);
      assert!(status.packs.iter().map(|p| p.id.as_str()).eq(expected));
      assert!(status.packs.iter().all(|p| p.state == PackState::Missing && !p.local));
    } else {
      assert!(status.packs.is_empty());
      assert_eq!(status.app_version, "9.9.9");
      assert!(require_manifest(&env).unwrap_err().starts_with("ENOMANIFEST"));
    }
  }

  #[test]
  fn caption_runtimes_are_optional_and_only_trust_their_embedded_releases() {
    let temp = Temp::new("caption-catalog");
    let disk: Vec<_> = CAPTION_IDS.into_iter().chain(["captions-other"]).map(|id| manifest_pack(id, b"wrong")).collect();
    let (env, _) = env_in(&temp, &disk);
    let manifest = require_manifest(&env).unwrap();
    let rows: Vec<_> = manifest.packs.iter().filter(|p| p.id.starts_with("captions-")).collect();
    assert_eq!(rows.len(), if HAS_WINDOWS_RUNTIMES { CAPTION_IDS.len() } else { 0 });
    assert!(caption_packs().iter().map(|pin| pin.pack.id.as_str()).eq(CAPTION_IDS));
    for (i, id) in CAPTION_IDS.into_iter().enumerate() {
      let pin = caption_pin(id).unwrap();
      assert!(pin.pack.languages.is_empty() && pin.pack.plugins.is_empty());
      pin.pack.schema.checked(id).unwrap();
      for file in ["sherpa-onnx.dll", "sherpa-onnx-c-api.dll", "onnxruntime.dll",
        "model/model.int8.onnx", "model/silero_vad.onnx", "model/tokens.txt"] {
        assert!(pin.files.contains_key(file), "missing {id} pin for {file}");
      }
      for digest in pin.files.values().chain([&pin.pack.sha256]) {
        assert!(digest.len() == 64 && digest.bytes().all(|b| b.is_ascii_hexdigit()));
      }
      if HAS_WINDOWS_RUNTIMES {
        assert_eq!(rows[i].sha256, pin.pack.sha256);
        assert_eq!(view(&env, rows[i]).state, PackState::Missing);
      }
      assert_eq!(pack_download_url(&manifest, &pin.pack),
        format!("https://github.com/hockyy/miteiru/releases/download/v8.12.1/Miteiru-language-{id}.mtrpack"));
      let archive = temp.path().join(&pin.pack.file);
      let invalid = pack_bytes(&format!("{DATASET_PREFIX}{id}"), "file", &[("live-captions/onnxruntime.dll", b"changed")], 1);
      fs::write(&archive, &invalid).unwrap();
      let error = install_blocking(&env.root, &pin.pack, &archive, &no_cancel(), &quiet()).unwrap_err();
      assert!(error.starts_with("ECHECKSUM"), "{error}");
      assert!(fs::read_dir(&env.root).unwrap().next().is_none());
      assert!(caption_dir(&env.root, id).unwrap().is_none());
    }
    for id in ["", "captions-other", "captions-../japanese", "japanese", TRANSLATION_ID] {
      assert!(caption_dir(&env.root, id).unwrap_err().starts_with("EUNKNOWN"));
    }
  }

  #[test]
  fn caption_packs_require_their_own_weights_even_with_matching_runtime_files() {
    let temp = Temp::new("caption-pins");
    let root = temp.path();
    let mut pins = Vec::new();
    for id in CAPTION_IDS {
      let pack = manifest_pack(id, id.as_bytes());
      let dir = fake_install(root, id, id, &pack.sha256, 1, true);
      let runtime = dir.join(ASSETS_DIR).join("live-captions");
      fs::create_dir_all(runtime.join("model")).unwrap();
      fs::create_dir_all(runtime.join("licenses")).unwrap();
      let mut files = HashMap::new();
      for (name, value) in [("onnxruntime.dll", "shared"), ("model/model.int8.onnx", id)] {
        fs::write(runtime.join(name), value).unwrap();
        files.insert(name.to_string(), sha(value.as_bytes()));
      }
      pins.push((CaptionPack { pack, files }, dir));
    }
    assert!(collect_garbage(root).is_empty());
    for (pin, _) in &pins {
      for (other, path) in &pins {
        assert_eq!(pin.runtime(path, true).is_some(), pin.pack.id == other.pack.id);
      }
    }
    let (pin, dir) = &pins[0];
    fs::write(dir.join(ASSETS_DIR).join("live-captions/onnxruntime.dll"), b"edited").unwrap();
    assert!(pin.runtime(dir, true).is_none());
    remove_pack(root, &pin.pack.id);
    assert!(!dir.exists());
    for (remaining, path) in &pins[1..] {
      assert!(remaining.runtime(path, true).is_some());
    }
  }

  #[cfg(all(target_os = "windows", target_arch = "x86_64"))]
  #[test]
  #[ignore = "requires the pinned SenseVoice archives in dist/captions"]
  fn installs_real_caption_packs_independently() {
    let temp = Temp::new("caption-archive");
    let (env, _) = env_in(&temp, &[]);
    let manifest = require_manifest(&env).unwrap();
    let installs = Installs::default();
    let mut paths = HashMap::new();
    // Install the specialists before the general model: none depends on it.
    for pin in caption_packs().iter().rev() {
      let pack = &pin.pack;
      let archive = Path::new(env!("CARGO_MANIFEST_DIR")).join("../dist/captions").join(&pack.file);
      assert_eq!(archive.metadata().unwrap().len(), pack.bytes);
      let result = install_file_blocking(&env, &manifest, &archive, &installs, &quiet()).unwrap();
      assert_eq!(result.id, pack.id);
      assert_eq!(result.state, PackState::Installed);
      let runtime = PathBuf::from(result.dir.unwrap()).join(ASSETS_DIR).join("live-captions");
      assert!(paths.insert(pack.id.as_str(), runtime).is_none());
      println!("Installed {} ({} bytes)", pack.id, pack.bytes);
    }
    assert!(collect_garbage(&env.root).is_empty());
    for (i, id) in CAPTION_IDS.into_iter().enumerate() {
      let pack = &caption_pin(id).unwrap().pack;
      let runtime = &paths[id];
      assert_eq!(PathBuf::from(caption_dir(&env.root, id).unwrap().unwrap()), *runtime);
      let extra = runtime.join("other.DLL");
      fs::write(&extra, b"unlisted").unwrap();
      assert!(caption_dir(&env.root, id).unwrap_err().starts_with("ECHECKSUM"));
      assert_eq!(view(&env, pack).state, PackState::Outdated);
      fs::remove_file(&extra).unwrap();
      let file = runtime.join(if i == 0 { "onnxruntime.dll" } else { "model/model.int8.onnx" });
      fs::write(&file, b"changed").unwrap();
      assert!(caption_dir(&env.root, id).unwrap_err().starts_with("ECHECKSUM"));
      fs::remove_file(&file).unwrap();
      assert_eq!(view(&env, pack).state, PackState::Outdated);
      remove_pack(&env.root, id);
      assert_eq!(view(&env, pack).state, PackState::Missing);
      assert!(caption_dir(&env.root, id).unwrap().is_none());
      assert!(!runtime.exists());
      for remaining in &CAPTION_IDS[i + 1..] {
        assert_eq!(view(&env, &caption_pin(remaining).unwrap().pack).state, PackState::Installed);
      }
    }
  }

  #[test]
  fn translation_is_pinned_separately_and_does_not_gate_japanese() {
    let temp = Temp::new("translation");
    let (env, _) = env_in(&temp, &[manifest_pack(TRANSLATION_ID, b"wrong")]);
    let manifest = require_manifest(&env).unwrap();
    let pin = translation_pin(TRANSLATION_ID).unwrap();
    assert_eq!(pin.pack.id, TRANSLATION_ID);
    assert!(pin.pack.languages.is_empty() && pin.pack.plugins.is_empty());
    assert_eq!(pin.pack.file, format!("Miteiru-language-{TRANSLATION_ID}.mtrpack"));
    for sha in [&pin.pack.sha256, &pin.worker_sha256] {
      assert!(sha.len() == 64 && sha.bytes().all(|b| b.is_ascii_hexdigit()));
    }
    assert_eq!(pack_download_url(&manifest, &pin.pack),
      format!("https://github.com/hockyy/miteiru/releases/download/translation-en-ja-v1/{}", pin.pack.file));
    assert_eq!(manifest.packs.iter().filter(|p| p.id == TRANSLATION_ID).count(), usize::from(HAS_WINDOWS_RUNTIMES));
    if HAS_WINDOWS_RUNTIMES {
      assert_eq!(manifest.packs[0].sha256, pin.pack.sha256);
      assert_eq!(view(&env, &pin.pack).weight_version.as_deref(), Some("v1"));
    }
    let dir = env.root.join("installed");
    let runtime = dir.join(ASSETS_DIR).join("translation/en-ja");
    fs::create_dir_all(runtime.join("model")).unwrap();
    for file in ["model/config.json", "model/model.bin", "model/shared_vocabulary.json", "model/source.spm", "miteiru-translate.exe"] {
      fs::write(runtime.join(file), b"changed").unwrap();
    }
    let info = PackInfo {id: pin.pack.id.clone(), schema: PackSchema::default(), sha256: pin.pack.sha256.clone(), installed_at: 1, bytes: pin.pack.bytes, version: "1".into()};
    fs::write(dir.join(PACK_JSON), serde_json::to_vec(&info).unwrap()).unwrap();
    assert_eq!(view(&env, &pin.pack).state, PackState::Outdated);
  }

  fn previous_translation(env: &Env, id: &str) {
    let dir = env.root.join(format!("{id}-previous"));
    fs::create_dir_all(dir.join(ASSETS_DIR)).unwrap();
    let info = PackInfo { id: id.into(), schema: PackSchema::default(), sha256: sha(b"previous"), bytes: 8, installed_at: 1, version: "old".into() };
    fs::write(dir.join(PACK_JSON), serde_json::to_vec(&info).unwrap()).unwrap();
  }

  #[test]
  fn chinese_translators_offer_pinned_downloads_and_updates_without_local_files() {
    let temp = Temp::new("translation-downloads");
    let (env, _) = env_in(&temp, &[
      manifest_pack(CANTONESE_ID, b"wrong"), manifest_pack(MANDARIN_ID, b"wrong"),
      manifest_pack("translation-unknown", b"wrong"),
    ]);
    let manifest = require_manifest(&env).unwrap();
    assert_eq!(manifest.packs.iter().filter(|p| p.id.starts_with("translation-")).count(),
      if HAS_WINDOWS_RUNTIMES { 3 } else { 0 });
    for (id, tag) in [(CANTONESE_ID, "translation-en-yue-v1"), (MANDARIN_ID, "translation-en-zh-v1")] {
      let pin = translation_pin(id).unwrap();
      assert!(pin.pack.plugins.is_empty() && pin.pack.languages.is_empty());
      assert_eq!(pack_download_url(&manifest, &pin.pack),
        format!("https://github.com/hockyy/miteiru/releases/download/{tag}/Miteiru-language-{id}.mtrpack"));
      let row = || status_of(&env, "9.9.9").packs.into_iter().find(|p| p.id == id);
      if !HAS_WINDOWS_RUNTIMES {
        assert!(row().is_none());
        continue;
      }
      let missing = row().unwrap();
      assert_eq!(missing.sha256, pin.pack.sha256);
      assert_eq!(missing.weight_version.as_ref(), Some(&pin.version));
      assert_eq!(missing.state, PackState::Missing);
      assert!(!missing.local);
      previous_translation(&env, id);
      let outdated = row().unwrap();
      assert_eq!(outdated.state, PackState::Outdated);
      assert_ne!(outdated.installed_sha256.as_ref(), Some(&pin.pack.sha256));
      assert!(!study::already_current(&env, &pin.pack).unwrap());

      // An old portable archive of a different size must not hide the update.
      let path = env.resources.join("translation-packs").join(&pin.pack.file);
      fs::create_dir_all(path.parent().unwrap()).unwrap();
      fs::write(&path, b"wrong").unwrap();
      assert!(!row().unwrap().local);
      assert!(install_file_blocking(&env, &manifest, &path, &Installs::default(), &quiet()).is_err());
      assert_eq!(row().unwrap().dir, outdated.dir);
    }
  }

  #[test]
  fn portable_archives_fall_back_only_before_unpacking() {
    let temp = Temp::new("portable-translators");
    let (env, _) = env_in(&temp, &[]);
    let pin = TranslationPack {
      pack: manifest_pack(MANDARIN_ID, b"right"),
      worker_sha256: sha(b"worker"), model_sha256: sha(b"weights"), version: "test".into(),
    };
    let path = env.resources.join("translation-packs").join(&pin.pack.file);
    fs::create_dir_all(path.parent().unwrap()).unwrap();
    let attempt = |cancel| try_install_local_archive(&env, &pin.pack, &path, &AtomicBool::new(cancel), &quiet());
    fs::write(&path, b"wrong").unwrap();
    assert_eq!(pin.local_archive(&env).as_ref(), Some(&path));
    assert!(attempt(false).unwrap().is_none());
    assert!(attempt(true).unwrap_err().starts_with("ECANCELED"));
    fs::remove_file(&path).unwrap();
    assert!(attempt(false).unwrap().is_none());
    fs::write(&path, b"right").unwrap();
    assert!(attempt(false).unwrap_err().starts_with("EBADPACK"));
    assert!(installs(&env.root).is_empty());
  }

  #[test]
  fn a_translator_requires_the_right_worker_tokenizers_and_weight_metadata() {
    let temp = Temp::new("translation-metadata");
    let pin = TranslationPack {
      pack: manifest_pack(MANDARIN_ID, b"archive"),
      worker_sha256: sha(b"worker"), model_sha256: sha(b"weights"), version: "test".into(),
    };
    let runtime = temp.path().join(ASSETS_DIR).join("translation/en-zh");
    let model = runtime.join("model");
    fs::create_dir_all(&model).unwrap();
    for file in ["config.json", "shared_vocabulary.json", "source.spm", "target.spm"] {
      fs::write(model.join(file), b"file").unwrap();
    }
    fs::write(runtime.join("miteiru-translate.exe"), b"worker").unwrap();
    fs::write(model.join("model.bin"), b"weights").unwrap();
    assert!(!pin.intact(temp.path(), false));
    let metadata = serde_json::json!({
      "schemaVersion": 1, "source": "en", "target": "zh-CN", "version": "test", "modelSha256": sha(b"weights")
    });
    let write = |value: &serde_json::Value| fs::write(model.join("weights.json"), serde_json::to_vec(value).unwrap()).unwrap();
    for field in ["source", "target", "version", "modelSha256"] {
      let mut wrong = metadata.clone();
      wrong[field] = "wrong".into();
      write(&wrong);
      assert!(!pin.intact(temp.path(), false), "{field}");
    }
    write(&metadata);
    assert!(pin.intact(temp.path(), true));
    fs::write(model.join("model.bin"), b"changed").unwrap();
    assert!(!pin.intact(temp.path(), true));
    fs::remove_file(model.join("target.spm")).unwrap();
    assert!(!pin.intact(temp.path(), false));
    fs::write(model.join("target.spm"), b"file").unwrap();
    fs::write(runtime.join("miteiru-translate.exe"), b"changed").unwrap();
    assert!(!pin.intact(temp.path(), false));
  }

  /// Run with both Chinese release archives in dist/translation-packs on Windows x64.
  #[cfg(all(target_os = "windows", target_arch = "x86_64"))]
  #[test]
  #[ignore]
  fn installs_real_translation_archives_by_file_and_local_button() {
    let temp = Temp::new("translation-archives");
    let (env, _) = env_in(&temp, &[]);
    let manifest = require_manifest(&env).unwrap();
    for id in [CANTONESE_ID, MANDARIN_ID] {
      let pin = translation_pin(id).unwrap();
      let file = Path::new(env!("CARGO_MANIFEST_DIR")).join("../dist/translation-packs").join(&pin.pack.file);
      let row = || status_of(&env, "9.9.9").packs.into_iter().find(|p| p.id == id).unwrap();
      assert_eq!(row().state, PackState::Missing);
      assert!(!row().local);
      let imported = install_file_blocking(&env, &manifest, &file, &Installs::default(), &quiet()).unwrap();
      assert_eq!(imported.state, PackState::Installed);
      assert_eq!(row().weight_version.as_ref(), Some(&pin.version));
      remove_pack(&env.root, id);
      assert_eq!(row().state, PackState::Missing);
      previous_translation(&env, id);
      let archive = env.resources.join("translation-packs").join(&pin.pack.file);
      fs::create_dir_all(archive.parent().unwrap()).unwrap();
      fs::copy(&file, &archive).unwrap();
      assert_eq!(row().state, PackState::Outdated);
      assert!(row().local);
      let installed = try_install_local_archive(&env, &pin.pack, &archive, &no_cancel(), &quiet()).unwrap().unwrap();
      assert_eq!(installed.state, PackState::Installed);
      assert_eq!(installed.installed_sha256.as_ref(), Some(&pin.pack.sha256));
      fs::remove_file(&archive).unwrap();
      assert_eq!(row().state, PackState::Installed);
      assert!(!row().local);
    }
  }

  #[test]
  fn an_install_in_progress_blocks_a_second_one_and_can_be_cancelled() {
    let installs = Installs::default();
    let slot = installs.begin("japanese").unwrap();
    assert!(installs.begin("japanese").err().unwrap().starts_with("EBUSY"));
    assert!(installs.begin("hanzi").is_ok());
    assert!(!slot.job.cancel.load(Ordering::SeqCst));
    installs.cancel("japanese");
    assert!(slot.job.cancel.load(Ordering::SeqCst));
    drop(slot);
    assert!(installs.begin("japanese").is_ok());
  }

  #[test]
  fn running_installs_report_their_latest_progress() {
    let installs = Installs::default();
    assert!(installs.running().is_empty());
    let slot = installs.begin("hanzi").unwrap();
    assert_eq!(installs.running(), vec![RunningInstall { id: "hanzi".into(), progress: None }]);
    let progress = LanguagePackProgress { id: "hanzi".into(), phase: "download", done: 5, total: 10 };
    *slot.job.progress.lock().unwrap() = Some(progress.clone());
    assert_eq!(installs.running(), vec![RunningInstall { id: "hanzi".into(), progress: Some(progress) }]);
    drop(slot);
    assert!(installs.running().is_empty());
  }

  #[test]
  fn progress_is_throttled_but_the_last_event_always_goes() {
    let events = Arc::new(Mutex::new(Vec::new()));
    let sink = events.clone();
    let reporter = Reporter::new(move |p| sink.lock().unwrap().push(p));
    for done in 0..=1000 {
      reporter.report("x", "install", done, 1000);
    }
    let events = events.lock().unwrap();
    assert!(events.len() < 50, "{} events", events.len());
    assert_eq!(events.last().unwrap().done, 1000);
  }

  #[test]
  fn individual_assets_reuse_releases_without_changing_the_host_or_local_mirror() {
    let manifest = Manifest { app_version: "8.11.1".into(),
      base_url: "https://github.com/example/app/releases/download/v8.11.1/".into(), packs: vec![] };
    let mut pack = manifest_pack("japanese", b"test");
    let current = format!("{}{}", manifest.base_url, pack.file);
    assert_eq!(asset_url(&manifest, &pack, &manifest.base_url), current);
    pack.release_tag = Some("v8.10.0".into());
    assert_eq!(asset_url(&manifest, &pack, &manifest.base_url),
      "https://github.com/example/app/releases/download/v8.10.0/Miteiru-language-japanese.mtrpack");
    assert_eq!(asset_url(&manifest, &pack, "http://localhost:8765/"), "http://localhost:8765/Miteiru-language-japanese.mtrpack");
    for invalid in ["", "v8..0", "v1.0", "../v1.0.0", "v1.0.0?query", "https://example.org/"] {
      pack.release_tag = Some(invalid.into());
      assert_eq!(asset_url(&manifest, &pack, &manifest.base_url), current);
    }
  }

  #[test]
  fn the_base_url_ends_with_a_slash() {
    let manifest = Manifest { app_version: "1".into(), base_url: "https://example.test/dl".into(), packs: vec![] };
    // MITEIRU_LANGUAGE_PACK_URL is not set in the test run; the manifest's URL gets its slash.
    if std::env::var_os("MITEIRU_LANGUAGE_PACK_URL").is_none() {
      assert_eq!(base_url(Some(&manifest)), "https://example.test/dl/");
      assert_eq!(base_url(None), "");
    }
  }

  /// Serves `routes` ((status, extra header, body) by path) on a local port until the process ends.
  fn serve(routes: Vec<(&'static str, u16, Option<(&'static str, String)>, Vec<u8>)>) -> String {
    let server = tiny_http::Server::http("127.0.0.1:0").unwrap();
    let base = format!("http://{}/", server.server_addr().to_ip().unwrap());
    std::thread::spawn(move || {
      for request in server.incoming_requests() {
        let url = request.url().to_string();
        let route = routes.iter().find(|r| r.0 == url);
        let mut response = tiny_http::Response::from_data(route.map_or(Vec::new(), |r| r.3.clone()))
          .with_status_code(route.map_or(404, |r| r.1));
        if let Some((name, value)) = route.and_then(|r| r.2.clone()) {
          response = response.with_header(tiny_http::Header::from_bytes(name, value).unwrap());
        }
        let _ = request.respond(response);
      }
    });
    base
  }

  fn run_download(env: &Env, pack: &ManifestPack, url: String) -> Result<(), String> {
    tauri::async_runtime::block_on(download_and_install(env.clone(), pack.clone(), url, Arc::new(no_cancel()), quiet()))
  }

  #[test]
  fn downloads_follow_redirects_and_check_size_and_sha256() {
    let temp = Temp::new("http");
    let bytes = sample_pack();
    let pack = manifest_pack("vietnamese", &bytes);
    let (env, _) = env_in(&temp, &[pack.clone()]);
    let file = pack.file.clone();
    let same_length_other_bytes = vec![7u8; bytes.len()];
    let base = serve(vec![
      ("/ok/Miteiru-language-vietnamese.mtrpack", 200, None, bytes.clone()),
      ("/moved/Miteiru-language-vietnamese.mtrpack", 302, Some(("Location", "/ok/Miteiru-language-vietnamese.mtrpack".to_string())), Vec::new()),
      ("/flipped/Miteiru-language-vietnamese.mtrpack", 200, None, same_length_other_bytes),
      ("/long/Miteiru-language-vietnamese.mtrpack", 200, None, [bytes.clone(), vec![0u8; 10]].concat()),
      ("/short/Miteiru-language-vietnamese.mtrpack", 200, None, bytes[..bytes.len() - 5].to_vec()),
    ]);
    let url = |dir: &str| format!("{base}{dir}/{file}");

    let message = run_download(&env, &pack, url("flipped")).unwrap_err();
    assert!(message.starts_with("ECHECKSUM"), "{message}");
    assert!(run_download(&env, &pack, url("long")).unwrap_err().starts_with("ESIZE"));
    assert!(run_download(&env, &pack, url("short")).unwrap_err().starts_with("ESIZE"));
    assert!(run_download(&env, &pack, url("missing")).unwrap_err().starts_with("EHTTP 404:"));
    // Nothing is left behind by the failures: no install, no .part file.
    assert!(newest_install(&env.root, "vietnamese").is_none());
    let parts: Vec<_> = fs::read_dir(env.root.join(DOWNLOADS_DIR)).unwrap().flatten().collect();
    assert!(parts.is_empty(), "left behind: {parts:?}");

    run_download(&env, &pack, url("moved")).unwrap();
    let installed = newest_install(&env.root, "vietnamese").unwrap();
    assert_eq!(installed.info.sha256, pack.sha256);
    assert_eq!(fs::read(installed.dir.join("language-assets/vietnamese/asset-manifest.json")).unwrap(), b"{}");
    assert!(fs::read_dir(env.root.join(DOWNLOADS_DIR)).unwrap().next().is_none());
  }

  #[test]
  fn a_server_that_is_not_there_is_a_network_error() {
    let temp = Temp::new("down");
    let bytes = sample_pack();
    let pack = manifest_pack("vietnamese", &bytes);
    let (env, _) = env_in(&temp, &[pack.clone()]);
    let port = std::net::TcpListener::bind("127.0.0.1:0").unwrap().local_addr().unwrap().port();
    let message = run_download(&env, &pack, format!("http://127.0.0.1:{port}/x")).unwrap_err();
    assert!(message.starts_with("ENETWORK"), "{message}");
  }

  #[test]
  fn a_cancelled_download_stops_before_writing_an_install() {
    let temp = Temp::new("cancelled-download");
    let bytes = sample_pack();
    let pack = manifest_pack("vietnamese", &bytes);
    let (env, _) = env_in(&temp, &[pack.clone()]);
    let base = serve(vec![("/f", 200, None, bytes)]);
    let cancelled = Arc::new(AtomicBool::new(true));
    let message = tauri::async_runtime::block_on(download_and_install(env.clone(), pack, format!("{base}f"), cancelled, quiet())).unwrap_err();
    assert!(message.starts_with("ECANCELED"), "{message}");
    assert!(newest_install(&env.root, "vietnamese").is_none());
  }

  /// Downloads a real file from a GitHub release the way an install does before unpacking: HTTPS,
  /// GitHub's redirect to its asset host, then the size and sha256 checks. A wrong sha256 must fail,
  /// and a missing asset must answer 404 rather than hang. Run it with:
  ///   MITEIRU_REAL_DOWNLOAD_URL=<release asset url> MITEIRU_REAL_DOWNLOAD_BYTES=<size> MITEIRU_REAL_DOWNLOAD_SHA256=<hex>
  ///   cargo test --lib langpack::tests::downloads_a_real_release_asset -- --ignored --nocapture
  #[test]
  #[ignore]
  fn downloads_a_real_release_asset() {
    let url = std::env::var("MITEIRU_REAL_DOWNLOAD_URL").expect("MITEIRU_REAL_DOWNLOAD_URL");
    let bytes: u64 = std::env::var("MITEIRU_REAL_DOWNLOAD_BYTES").expect("MITEIRU_REAL_DOWNLOAD_BYTES").parse().unwrap();
    let sha256 = std::env::var("MITEIRU_REAL_DOWNLOAD_SHA256").expect("MITEIRU_REAL_DOWNLOAD_SHA256");
    let temp = Temp::new("real-download");
    let part = temp.path().join("download.part");
    let pack = ManifestPack {
      id: "real".into(),
      schema: PackSchema::default(),
      title: "real".into(),
      file: "real".into(),
      release_tag: None,
      bytes,
      sha256: sha256.to_lowercase(),
      plugins: Vec::new(),
      languages: Vec::new(),
      revision: None,
      terms: None,
    };
    let reports = Arc::new(Mutex::new(Vec::<(String, u64)>::new()));
    let seen = reports.clone();
    let reporter = Reporter::new(move |p| seen.lock().unwrap().push((p.phase.to_string(), p.done)));
    let started = Instant::now();
    tauri::async_runtime::block_on(download(&url, &pack, &part, &no_cancel(), &reporter)).unwrap();
    let reports = reports.lock().unwrap().clone();
    println!("{url}: {bytes} bytes in {} ms, {} progress reports, last {:?}", started.elapsed().as_millis(), reports.len(), reports.last());
    assert_eq!(fs::metadata(&part).unwrap().len(), bytes);
    assert_eq!(reports.last().map(|(phase, done)| (phase.as_str(), *done)), Some(("verify", bytes)));

    let wrong = ManifestPack { sha256: "0".repeat(64), ..pack.clone() };
    let message = tauri::async_runtime::block_on(download(&url, &wrong, &part, &no_cancel(), &quiet())).unwrap_err();
    println!("wrong sha256: {message}");
    assert!(message.starts_with("ECHECKSUM"), "{message}");

    let missing = format!("{url}-not-there");
    let message = tauri::async_runtime::block_on(download(&missing, &pack, &part, &no_cancel(), &quiet())).unwrap_err();
    println!("missing asset: {message}");
    assert!(message.starts_with("EHTTP 404"), "{message}");
  }

  /// Installs the five real packs from a folder (the output of `bun run build:language-packs`) into a
  /// temp root and leaves the installs in place for a byte comparison. Run it with:
  ///   MITEIRU_REAL_PACKS=<dir with the .mtrpack files and language-packs.json> MITEIRU_REAL_PACKS_OUT=<empty dir>
  ///   cargo test --lib langpack::tests::installs_the_real_packs -- --ignored --nocapture
  #[test]
  #[ignore]
  fn installs_the_real_packs() {
    let source = PathBuf::from(std::env::var("MITEIRU_REAL_PACKS").expect("MITEIRU_REAL_PACKS"));
    let out = PathBuf::from(std::env::var("MITEIRU_REAL_PACKS_OUT").expect("MITEIRU_REAL_PACKS_OUT"));
    let resources = out.join("resources");
    fs::create_dir_all(&resources).unwrap();
    fs::copy(source.join(MANIFEST_FILE), resources.join(MANIFEST_FILE)).unwrap();
    let env = Env { root: out.join("root"), resources };
    let manifest = require_manifest(&env).unwrap();
    let installs = Installs::default();
    for pack in &manifest.packs {
      if (translation_pin(&pack.id).is_some() || caption_pin(&pack.id).is_some()) && !source.join(&pack.file).is_file() { continue; }
      let started = Instant::now();
      let installed = install_file_blocking(&env, &manifest, &source.join(&pack.file), &installs, &quiet()).unwrap();
      println!("{}: {:?} in {} ms -> {}", pack.id, installed.state, started.elapsed().as_millis(), installed.dir.clone().unwrap());
      assert_eq!(installed.state, PackState::Installed);
    }
    assert!(status_of(&env, "9.9.9").packs.iter().all(|p|
      translation_pin(&p.id).is_some() || caption_pin(&p.id).is_some() || p.state == PackState::Installed));
  }
}
