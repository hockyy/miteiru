//! Versioned data-only supplements. These stay compressed in the install folder.
//! A dictionary lookup opens one indexed block. No user store is involved.
use super::*;
use miteiru_langdata::table::Tables;
use serde_json::Value;
use std::sync::LazyLock;

pub mod catalog;
pub mod examples;
pub(super) use catalog::{download_url, Catalog};

const MAX_BYTES: u64 = 10_000_000;
const SPOKEN: &str = "spoken";
const SPOKEN_KEY: &str = "spoken/data.json";
const IDS: [&str; 4] = [SPOKEN, "notes-ja", "notes-yue", "notes-zh"];

pub(super) fn known(id: &str) -> bool {
  IDS.contains(&id)
}

fn version(rev: u32) -> String {
  format!("v1-r{rev}")
}

pub(super) fn revision(value: &str) -> Option<u32> {
  let n: u32 = value.strip_prefix("v1-r")?.parse().ok()?;
  (n > 0 && n <= i32::MAX as u32 && value == version(n)).then_some(n)
}

fn data_path(dir: &Path, id: &str) -> PathBuf {
  dir.join(ASSETS_DIR).join(id).join("data.mtrpack")
}

pub(super) struct Source {
  path: PathBuf,
  pub dir: Option<PathBuf>,
  pub revision: u32,
  pub sha256: String,
  pub terms: u64,
  pub bytes: u64,
}

fn lookup(path: &Path, key: &str) -> Result<Option<String>, String> {
  let tables = Tables::with_budget(256 * 1024);
  let handle = tables.open(&path.to_string_lossy())?;
  let result = tables.get_many(handle, &[key.to_owned()]);
  tables.close(handle);
  Ok(result?.pop().flatten())
}

fn nonempty(value: &Value) -> bool {
  value.as_str().is_some_and(|s| !s.trim().is_empty() && s.encode_utf16().count() <= 2048)
}

fn valid_label(key: &str) -> bool {
  !key.trim().is_empty() && key.encode_utf16().count() <= 100 &&
    !matches!(key, "constructor" | "__proto__" | "toString" | "toLocaleString" | "valueOf" | "hasOwnProperty" |
      "isPrototypeOf" | "propertyIsEnumerable" | "__defineGetter__" | "__defineSetter__" | "__lookupGetter__" | "__lookupSetter__")
}

fn strings(value: &Value) -> bool {
  value.as_array().is_some_and(|list| list.iter().all(nonempty))
}

fn dictionary(value: &Value) -> bool {
  value.as_object().is_some_and(|map| map.values().all(nonempty))
}

fn valid_term(term: &str) -> bool {
  valid_label(term) && term.trim() == term && !term.chars().any(|c| c.is_control() || c == '<' || c == '>')
}

fn valid_links(term: &str, links: &[Value]) -> bool {
  links.len() <= 2 && (links.len() != 2 || links[0] != links[1]) &&
    links.iter().all(|t| t.as_str().is_some_and(|s| s != term && valid_term(s)))
}

fn valid_note(term: &str, value: &Value, mandarin: bool) -> bool {
  let Some(links) = value["relatedTerms"].as_array() else { return false };
  let Some(rows) = value["examples"].as_array() else { return false };
  let mut seen = HashSet::new();
  if !valid_term(term) || !valid_links(term, links) || !(2..=6).contains(&rows.len())
    || !["definition", "usageNote", "grammar"].iter().all(|k| nonempty(&value[k]))
    || !value.get("funFact").is_none_or(nonempty)
    || !rows.iter().all(|r| nonempty(&r["sentence"]) && nonempty(&r["meaning"]) && seen.insert(r["sentence"].as_str().unwrap()))
    || !seen.iter().any(|s| s.contains(term))
  {
    return false;
  }
  if let Some(script) = value.get("script") {
    return mandarin && script == "Hant" && value.get("traditional").is_none();
  }
  let Some(form) = value.get("traditional") else { return true };
  let Some(word) = form["term"].as_str() else { return false };
  let Some(sentences) = form["sentences"].as_array() else { return false };
  seen.clear();
  mandarin && valid_term(word)
    && ["definition", "usageNote", "grammar"].iter().all(|k| form.get(k).is_none_or(nonempty))
    && form["relatedTerms"].as_array().is_some_and(|v| v.len() == links.len() && valid_links(word, v))
    && sentences.len() == rows.len() && sentences.iter().all(|s| nonempty(s) && seen.insert(s.as_str().unwrap()))
    && seen.iter().any(|s| s.contains(word))
    && form.get("meanings").is_none_or(|v| v.as_array().is_some_and(|a| a.len() == rows.len() && a.iter().all(nonempty)))
}

fn valid_jyutping(syllable: &str) -> bool {
  let mut chars = syllable.chars();
  matches!(chars.next_back(), Some('1'..='6')) && !chars.as_str().is_empty() && chars.all(|c| c.is_ascii_lowercase())
}

// Keep one Latin run together (cap圖, OT). Every other code point
// receives exactly one syllable. The renderer applies the same limits.
fn valid_jyutping_alignment(key: &str, reading: &str) -> bool {
  let letters = key.chars().filter(char::is_ascii_alphabetic).count();
  let total = key.chars().count();
  if letters > 0 && key.split(|c: char| !c.is_ascii_alphabetic()).filter(|s| !s.is_empty()).count() > 1 {
    return false;
  }
  let minimum = total - letters.saturating_sub(1);
  let mut syllables = reading.split(' ');
  (minimum..=total).contains(&syllables.clone().count()) && syllables.all(valid_jyutping)
}

fn valid_pinyin(key: &str, reading: &str) -> bool {
  let syllables = reading.split(' ');
  key.chars().any(|c| !c.is_ascii_uppercase()) && syllables.clone().count() == key.chars().count() && key.chars().zip(syllables).all(|(glyph, syllable)| {
    if glyph.is_ascii_uppercase() {
      return syllable.len() == 1 && syllable.as_bytes()[0] == glyph as u8;
    }
    let mut chars = syllable.chars();
    matches!(chars.next_back(), Some('1'..='5')) && !chars.as_str().is_empty()
      && chars.all(|c| c.is_ascii_lowercase() || c == 'ü')
  })
}

fn valid_example(lang: &str, key: &str, row: &Value, example: &Value) -> bool {
  nonempty(&example["example"]) && example["example"].as_str().is_some_and(|s| s.contains(key))
    && example.get("traditionalExample").is_none_or(|v| {
      let form = row["traditional"].as_str().or_else(|| (lang == "zh").then_some(key));
      nonempty(v) && form.is_some_and(|form| v.as_str().is_some_and(|s| s.contains(form)))
    })
}

// The split and span tables must agree with the dictionary, including
// Traditional spellings. They may never define competing cuts.
fn valid_boundaries(value: &Value, words: &HashSet<&str>, seen: &mut HashSet<String>, allow_join: bool) -> bool {
  let Some(rows) = value.as_array() else { return false };
  rows.iter().all(|row| {
    let Some(parts) = row.as_array() else { return false };
    // A single multi-character part joins complete tokens, e.g. 後 + 年.
    // A split always needs at least two parts.
    if parts.is_empty() || parts.len() > 5 || (parts.len() == 1 && !allow_join) { return false; }
    let mut word = String::new();
    for part in parts {
      let Some(text) = part.as_str() else { return false };
      if !(1..=8).contains(&text.chars().count())
        || !text.chars().all(|c| c == '〇' || miteiru_tokenizer::chinese::is_han(c))
      {
        return false;
      }
      word.push_str(text);
    }
    word.chars().count() >= 2 && !words.contains(word.as_str()) && seen.insert(word)
  })
}

fn spoken_terms(text: &str, rev: u32) -> Result<u64, String> {
  let value: Value = serde_json::from_str(text).map_err(bad_pack)?;
  let invalid = || bad_pack("invalid spoken dictionary");
  if value["format"] != 1 || value["id"] != SPOKEN || value["revision"] != rev {
    return Err(invalid());
  }
  let mut count = 0;
  for lang in ["ja", "yue", "zh"] {
    // Older revisions do not have the optional Mandarin supplement.
    if lang == "zh" && value.get("zh").is_none() {
      continue;
    }
    let data = &value[lang];
    let mut seen = HashSet::new();
    let mut phrases = HashSet::new();
    for list in ["entries", "phrases"] {
      if lang == "zh" && list == "phrases" && data.get(list).is_none() {
        continue;
      }
      let rows = data[list].as_array().ok_or_else(invalid)?;
      if list == "entries" && rows.is_empty() {
        return Err(invalid());
      }
      for row in rows {
        let key = row["surface"].as_str().ok_or_else(invalid)?;
        let required = if list == "entries" { "meaning" } else { "translation" };
        if !valid_label(key) || !seen.insert(key) || !["reading", "hint", required].iter().all(|k| nonempty(&row[k]))
          || !row.get("pos").is_none_or(nonempty)
          || !valid_example(lang, key, row, row)
        {
          return Err(invalid());
        }
        let extra = row.get("additionalReading");
        if lang == "yue" && !row["reading"].as_str().is_some_and(|s| valid_jyutping_alignment(key, s)) {
          return Err(invalid());
        }
        if !extra.is_none_or(Value::is_boolean) {
          return Err(invalid());
        }
        if let Some(join) = row.get("joinWhenSplit") {
          if !join.is_boolean() || row.get("senseKeywords").is_none() || key.chars().count() < 2 {
            return Err(invalid());
          }
        }
        if let Some(words) = row.get("senseKeywords") {
          let words = words.as_array().ok_or_else(invalid)?;
          let mut seen_words = HashSet::new();
          if extra == Some(&Value::Bool(true)) || !(1..=12).contains(&words.len()) ||
            !words.iter().all(|v| v.as_str().is_some_and(|s| s.len() <= 64 && seen_words.insert(s) &&
              s.split(' ').all(|w| !w.is_empty() && w.bytes().all(|b| b.is_ascii_lowercase()))))
          {
            return Err(invalid());
          }
        }
        if extra == Some(&Value::Bool(true)) || row.get("senseKeywords").is_some() {
          let allowed = lang == "yue" || (lang == "zh" && extra != Some(&Value::Bool(true)));
          if !allowed || list != "entries"
            || !key.chars().all(miteiru_tokenizer::chinese::is_han)
            || row.get("traditional").is_some_and(|v| !v.as_str().is_some_and(|s| s.chars().all(miteiru_tokenizer::chinese::is_han)))
            || row.get("translation").is_some()
            || row["preferReading"] == true || row.get("otherReadings").is_some() {
            return Err(invalid());
          }
        }
        if let Some(enabled) = row.get("nativeWord") {
          if !enabled.is_boolean() || (enabled == true && (key.chars().count() < 2
            || row.get("parts").is_some() || row.get("definition").is_some()
            || !row["reading"].as_str().is_some_and(|s| s.chars().count() <= 100
              && s.chars().all(|c| matches!(c, 'ぁ'..='ゖ' | 'ー'))))) {
            return Err(invalid());
          }
        }
        if let Some(spellings) = row.get("spellings") {
          let forms = spellings.as_array().ok_or_else(invalid)?;
          if lang != "ja" || !(1..=12).contains(&forms.len()) || row.get("parts").is_some()
            || row.get("definition").is_some() {
            return Err(invalid());
          }
          for form in forms {
            let form = form.as_str().ok_or_else(invalid)?;
            if !(2..=24).contains(&form.chars().count()) || !seen.insert(form)
              || !form.chars().all(|c| matches!(c, 'ぁ'..='ゖ' | 'ァ'..='ヺ' | 'ー' | '㐀'..='䶿' | '一'..='鿿')) {
              return Err(invalid());
            }
          }
        }
        if lang == "zh" {
          let reading = row["reading"].as_str().ok_or_else(invalid)?;
          if !valid_pinyin(key, reading) {
            return Err(invalid());
          }
          if let Some(alias) = row.get("traditional") {
            let form = alias.as_str().ok_or_else(invalid)?;
            if !valid_label(form) || !valid_pinyin(form, reading) || !seen.insert(form) {
              return Err(invalid());
            }
          }
        }
        if list == "entries" {
          if !["partOfSpeech", "misc", "otherReadings"].iter().all(|field| row.get(field).is_none_or(strings))
            || !row.get("preferReading").is_none_or(Value::is_boolean)
          {
            return Err(invalid());
          }
        } else {
          phrases.insert(key);
          if let Some(variants) = row.get("usageExamples") {
            let forms = variants.as_object().ok_or_else(invalid)?;
            if !forms.iter().all(|(name, v)| valid_label(name) && valid_example(lang, key, row, v) && nonempty(&v["translation"])) {
              return Err(invalid());
            }
          }
          if !row.get("definition").is_none_or(nonempty)
            || !row.get("preferReading").is_none_or(Value::is_boolean)
            || !row.get("packReading").is_none_or(nonempty) || !row.get("parts").is_none_or(|parts| {
            strings(parts) && parts.as_array().is_some_and(|list| list.len() > 1 &&
              list.iter().filter_map(Value::as_str).collect::<String>() == key)
          }) {
            return Err(invalid());
          }
        }
        count += 1;
      }
    }
    let mut cuts = HashSet::new();
    if lang == "zh" {
      if let Some(value) = data.get("readings") {
        let readings = value.as_object().ok_or_else(invalid)?;
        for (key, reading) in readings {
          if !(2..=12).contains(&key.chars().count()) || !key.chars().all(|c| matches!(c, '㐀'..='䶿' | '一'..='鿿'))
            || seen.contains(key.as_str()) || !nonempty(reading)
            || !reading.as_str().is_some_and(|s| valid_pinyin(key, s)) {
            return Err(invalid());
          }
        }
      }
      if !data.get("splits").is_none_or(|rows| valid_boundaries(rows, &seen, &mut cuts, false)) {
        return Err(invalid());
      }
      if let Some(value) = data.get("variants") {
        let variants = value.as_object().ok_or_else(invalid)?;
        for (form, target) in variants {
          let key = target.as_str().ok_or_else(invalid)?;
          if !(2..=12).contains(&form.chars().count()) || form.chars().count() != key.chars().count()
            || !form.chars().chain(key.chars()).all(|c| matches!(c, '㐀'..='䶿' | '一'..='鿿'))
            || seen.contains(form.as_str()) || cuts.contains(form) || variants.contains_key(key) {
            return Err(invalid());
          }
        }
      }
    }
    if lang != "ja" && !data.get("boundaries").is_none_or(|rows| valid_boundaries(rows, &seen, &mut cuts, true)) {
      return Err(invalid());
    }
    if (lang != "zh" || data.get("hints").is_some()) && !dictionary(&data["hints"]) {
      return Err(invalid());
    }
    if lang == "zh" && data.get("links").is_none() {
      continue;
    }
    let links = data["links"].as_object().ok_or_else(invalid)?;
    if !links.iter().all(|(key, targets)| valid_label(key) &&
      targets.as_array().is_some_and(|list| list.iter().all(|target| target.as_str().is_some_and(|s| phrases.contains(s))))) {
      return Err(invalid());
    }
  }
  if !dictionary(&value["ja"]["counters"]) || !dictionary(&value["ja"]["adjectives"]) {
    return Err(invalid());
  }
  Ok(count)
}

fn header(path: &Path, id: &str, rev: u32) -> Result<Header, String> {
  let mut file = File::open(path).map_err(|e| io_err(&e, "open", path))?;
  let size = file.metadata().map_err(|e| io_err(&e, "stat", path))?.len();
  if size > MAX_BYTES {
    return Err(err("ESIZE", "study pack exceeds 10 MB"));
  }
  let h = read_header(&mut file, size, id)?;
  let codec = if id == SPOKEN { "file" } else { "text" };
  if h.dataset != format!("{DATASET_PREFIX}{id}") || h.codec != codec || revision(&h.version) != Some(rev) {
    return Err(bad_pack("study pack, format or revision does not match"));
  }
  if h.entries == 0 || h.entries > 100_000 || (id == SPOKEN && h.entries != 1) {
    return Err(bad_pack("invalid study pack size"));
  }
  Ok(h)
}

// Check the staged copy itself, including local files that could change after the picker opened.
// Keys in study tables are never used as file names.
pub(super) fn stage(
  file: &Path, pack: &ManifestPack, partial: &Path, cancel: &AtomicBool, reporter: &Reporter,
) -> Result<String, String> {
  let rev = pack.revision.ok_or_else(|| bad_pack("missing study revision"))?;
  let from = File::open(file).map_err(|e| io_err(&e, "open", file))?;
  let mut bytes = Vec::new();
  from.take(MAX_BYTES + 1).read_to_end(&mut bytes).map_err(|e| io_err(&e, "read", file))?;
  if bytes.len() as u64 != pack.bytes || pack.bytes > MAX_BYTES {
    return Err(err("ESIZE", "wrong study pack size"));
  }
  if hex(&Sha256::digest(&bytes)) != pack.sha256 {
    return Err(err("ECHECKSUM", "study pack has changed"));
  }
  let path = data_path(partial, &pack.id);
  let parent = path.parent().unwrap();
  fs::create_dir_all(parent).map_err(|e| io_err(&e, "mkdir", parent))?;
  fs::write(&path, bytes).map_err(|e| io_err(&e, "write", &path))?;
  let h = header(&path, &pack.id, rev)?;
  let mut terms = 0;
  if pack.id == SPOKEN {
    let text = lookup(&path, SPOKEN_KEY)?.ok_or_else(|| bad_pack("missing spoken dictionary"))?;
    terms = spoken_terms(&text, rev)?;
  } else {
    let tables = Tables::with_budget(256 * 1024);
    let handle = tables.open(&path.to_string_lossy())?;
    let result = tables.visit_entries(handle, "", |key, raw| {
      if cancel.load(Ordering::SeqCst) {
        return Err(err("ECANCELED", "the install was cancelled"));
      }
      let term = std::str::from_utf8(key).map_err(bad_pack)?;
      if raw.len() > 32 * 1024 || !valid_note(term, &serde_json::from_str(raw).map_err(bad_pack)?, pack.id == "notes-zh") {
        return Err(bad_pack("invalid study note"));
      }
      terms += 1;
      reporter.report(&pack.id, "install", terms, h.entries);
      Ok(())
    });
    tables.close(handle);
    result?;
    if terms != h.entries {
      return Err(bad_pack("missing study notes"));
    }
  }
  if pack.terms.is_some_and(|expected| expected != terms) {
    return Err(bad_pack("unexpected study term count"));
  }
  reporter.report(&pack.id, "install", terms, terms);
  Ok(h.version)
}

#[derive(PartialEq, Eq)]
struct Fingerprint {
  modified: SystemTime,
  size: u64,
  digest: String,
  id: String,
  revision: u32,
}

// The first use after launch (or a change on disk) checks the entire compressed file.
// Subsequent word lookups only decompress the block containing the requested term.
static VERIFIED: LazyLock<Mutex<HashMap<PathBuf, (Fingerprint, u64)>>> = LazyLock::new(Mutex::default);

fn verify(path: &Path, id: &str, rev: u32, size: u64, sha: &str) -> Option<u64> {
  let meta = fs::metadata(path).ok()?;
  if size > MAX_BYTES || meta.len() != size || !meta.is_file() {
    return None;
  }
  let stamp = Fingerprint { modified: meta.modified().ok()?, size, digest: sha.into(), id: id.into(), revision: rev };
  if let Some((cached, terms)) = VERIFIED.lock().unwrap().get(path) {
    if *cached == stamp {
      return Some(*terms);
    }
  }
  if hash_file(path, id, &Reporter::new(|_| {})).ok()? != sha {
    return None;
  }
  let h = header(path, id, rev).ok()?;
  let terms = if id == SPOKEN {
    spoken_terms(&lookup(path, SPOKEN_KEY).ok()??, rev).ok()?
  } else {
    h.entries
  };
  let mut cache = VERIFIED.lock().unwrap();
  if cache.len() >= 32 {
    cache.clear();
  }
  cache.insert(path.into(), (stamp, terms));
  Some(terms)
}

pub(super) fn installed(dir: &Path, info: &PackInfo) -> Option<Source> {
  if !known(&info.id) {
    return None;
  }
  let revision = revision(&info.version)?;
  let path = data_path(dir, &info.id);
  let terms = verify(&path, &info.id, revision, info.bytes, &info.sha256)?;
  Some(Source { path, dir: Some(dir.into()), revision, sha256: info.sha256.clone(), terms, bytes: info.bytes })
}

fn bundled(env: &Env) -> Option<Source> {
  let seed = read_manifest(&env.resources)?.packs.into_iter().find(|p| p.id == SPOKEN)?;
  let path = env.resources.join("Miteiru-language-spoken.mtrpack");
  let revision = seed.revision?;
  let terms = verify(&path, SPOKEN, revision, seed.bytes, &seed.sha256)?;
  Some(Source { path, dir: None, revision, sha256: seed.sha256, terms, bytes: seed.bytes })
}

pub(super) fn sources(env: &Env, id: &str) -> Vec<Source> {
  if !known(id) {
    return Vec::new();
  }
  let seed = (id == SPOKEN).then(|| bundled(env)).flatten();
  let mut list: Vec<_> = installs(&env.root).iter().filter(|i| i.info.id == id)
    .filter_map(|i| installed(&i.dir, &i.info))
    .filter(|s| seed.as_ref().is_none_or(|base| s.revision > base.revision)).collect();
  list.sort_by_key(|s| std::cmp::Reverse(s.revision));
  list.dedup_by_key(|s| s.revision);
  list.extend(seed);
  list
}

pub(super) fn already_current(env: &Env, pack: &ManifestPack) -> Result<bool, String> {
  if let Some(current) = sources(env, &pack.id).first() {
    if pack.revision.is_none_or(|r| r < current.revision || (r == current.revision && pack.sha256 != current.sha256)) {
      return Err(err("EVERSION", "a newer or conflicting study pack is already installed"));
    }
    return Ok(pack.revision == Some(current.revision));
  }
  Ok(false)
}

pub(super) fn read(env: &Env, id: &str, term: &str) -> Result<Option<String>, String> {
  let Some(source) = sources(env, id).into_iter().next() else { return Ok(None) };
  lookup(&source.path, term)
}

pub(super) fn rollback(env: &Env, id: &str) -> Result<(), String> {
  let sources = sources(env, id);
  if sources.len() < 2 {
    return Err(err("EVERSION", "no previous study revision is available"));
  }
  let dir = sources[0].dir.as_ref().ok_or_else(|| err("EVERSION", "the bundled dictionary cannot be removed"))?;
  let marker = dir.join(PACK_JSON);
  fs::remove_file(&marker).map_err(|e| io_err(&e, "remove", &marker))?;
  let _ = fs::remove_dir_all(dir);
  Ok(())
}

#[tauri::command]
pub async fn langpack_rollback(app: tauri::AppHandle, installs: State<'_, Installs>, id: String) -> Result<(), String> {
  let env = env_of(&app)?;
  let _slot = installs.begin(&id)?;
  rollback(&env, &id)
}

#[tauri::command]
pub async fn langpack_study_data(app: tauri::AppHandle) -> Result<Option<String>, String> {
  let env = env_of(&app)?;
  tauri::async_runtime::spawn_blocking(move || read(&env, SPOKEN, SPOKEN_KEY)).await.map_err(|e| err("EIO", e))?
}

pub(super) fn note(env: &Env, lang: &str, term: &str) -> Result<Option<Value>, String> {
  let id = match lang {
    "ja" => "notes-ja",
    "yue" => "notes-yue",
    "zh" | "zh-CN" | "zh-TW" | "zh-Hant" | "zh-Hans" => "notes-zh",
    _ => return Ok(None),
  };
  if term.trim().is_empty() || term.len() > MAX_KEY_BYTES {
    return Ok(None);
  }
  let Some(source) = sources(env, id).into_iter().next() else { return Ok(None) };
  let mut raw = lookup(&source.path, term)?;
  let mut matched = term.to_string();
  if raw.is_none() && id == "notes-zh" {
    // Try the exact spelling first, including independent lessons for 著 and 白乾.
    // Taiwan's 著 in 試著 becomes 着 only in the second conversion chain.
    for mode in ["t2s", "tw2s"] {
      let simplified = miteiru_langdata::opencc::converter(mode)?.convert(term);
      if simplified != term && simplified != matched {
        raw = lookup(&source.path, &simplified)?;
        matched = simplified;
        if raw.is_some() { break; }
      }
    }
    if raw.is_none() {
      if let Some(key) = examples::alternate_key(&source, term)? {
        raw = lookup(&source.path, &key)?;
        matched = key;
      }
    }
  }
  match raw {
    None => Ok(None),
    Some(value) => {
      let mut note: Value = serde_json::from_str(&value).map_err(bad_pack)?;
      if !valid_note(&matched, &note, id == "notes-zh") {
        return Err(bad_pack("invalid study note"));
      }
      // The line can say 學習 while the pack examples say 学习. Derive the
      // focus from the lookup key, never from a field supplied by the pack.
      note["matchedTerm"] = Value::String(matched);
      Ok(Some(note))
    }
  }
}

#[tauri::command]
pub async fn langpack_note(app: tauri::AppHandle, lang: String, term: String) -> Result<Option<Value>, String> {
  let env = env_of(&app)?;
  tauri::async_runtime::spawn_blocking(move || note(&env, &lang, &term)).await.map_err(|e| err("EIO", e))?
}

#[cfg(test)]
mod tests {
  use super::*;
  use serde_json::json;

  #[test]
  fn cantonese_letter_runs_keep_their_own_syllables() {
    assert!(valid_jyutping_alignment("cap圖", "kep1 tou4"));
    assert!(valid_jyutping_alignment("OT", "ou1 ti1"));
    assert!(valid_jyutping_alignment("開live", "hoi1 laai1"));
    assert!(valid_jyutping_alignment("𠵱家", "ji4 gaa1"));
    assert!(!valid_jyutping_alignment("cap圖", "kep1"));
    assert!(!valid_jyutping_alignment("OT", "ou1 ti1 aa1"));
    assert!(!valid_jyutping_alignment("cap張cap", "kep1 zoeng1 kep1"));
    assert!(!valid_jyutping_alignment("芒貼", "mon1 tip7"));
  }

  #[test]
  fn mixed_button_names_and_examples_match_their_script_and_sense() {
    let language = json!({
      "entries":[{"surface":"好","reading":"hou2","meaning":"good","hint":"good","example":"好呀"}],
      "phrases":[], "links":{}, "hints":{}, "counters":{}, "adjectives":{},
      "boundaries":[["電競","選手"]]
    });
    let pack = json!({
      "id":"spoken","format":1,"revision":1,"ja":language,"yue":language,
      "zh":{
        "splits":[["今天","天气"], ["我","會"]],
        "boundaries":[["普攻","打"],["後年"]],
        "readings":{"故事":"gu4 shi5"},
        "entries":[{"surface":"横B","traditional":"橫B","reading":"heng2 B","hint":"side special",
          "meaning":"side special move","example":"他又用了横B。","traditionalExample":"他又用了橫B。"}],
        "phrases":[{"surface":"弹幕","traditional":"彈幕","reading":"dan4 mu4","hint":"comments",
          "example":"我看弹幕。","traditionalExample":"我看彈幕。","translation":"I'm reading the comments.",
          "usageExamples":{"barrage":{"example":"躲开弹幕。","traditionalExample":"躲開彈幕。","translation":"Dodge the barrage."}}}]
      }
    });
    assert_eq!(spoken_terms(&pack.to_string(), 1).unwrap(), 4);
    let mut japanese = pack.clone();
    japanese["ja"]["entries"][0]["spellings"] = json!(["つええ", "強ぇ"]);
    assert_eq!(spoken_terms(&japanese.to_string(), 1).unwrap(), 4);
    for invalid in [json!([]), json!(["語"]), json!(["て すと"]), json!(["強ぇ","強ぇ"]), json!(["x2"])] {
      japanese["ja"]["entries"][0]["spellings"] = invalid;
      assert!(spoken_terms(&japanese.to_string(), 1).is_err());
    }
    let mut other = pack.clone();
    other["yue"]["entries"][0]["spellings"] = json!(["強ぇ"]);
    assert!(spoken_terms(&other.to_string(), 1).is_err());
    let mut shared = pack.clone();
    shared["zh"]["phrases"][0] = json!({"surface":"直播","reading":"zhi2 bo1","hint":"stream",
      "example":"几点直播？","traditionalExample":"幾點直播？","translation":"What time is the stream?"});
    assert_eq!(spoken_terms(&shared.to_string(), 1).unwrap(), 4);
    shared["zh"]["phrases"][0]["traditionalExample"] = json!("幾點開播？");
    assert!(spoken_terms(&shared.to_string(), 1).is_err());
    let mut date = pack.clone();
    date["zh"]["entries"][0] = json!({"surface":"几号","traditional":"幾號","reading":"ji3 hao4",
      "meaning":"which day of the month","hint":"what date?","example":"今天几号？",
      "senseKeywords":["what date","which day"],"joinWhenSplit":true});
    assert_eq!(spoken_terms(&date.to_string(), 1).unwrap(), 4);
    let mut forms = date.clone();
    forms["zh"]["variants"] = json!({"捱打":"挨打", "上週":"上周"});
    assert_eq!(spoken_terms(&forms.to_string(), 1).unwrap(), 4);
    for invalid in [json!({"捱打":"挨"}), json!({"幾號":"几号"}), json!({"我會":"我会"}),
      json!({"捱打":"挨打","挨打":"捱打"}), json!({"捱打":"挨A"}), json!([])] {
      forms["zh"]["variants"] = invalid;
      assert!(spoken_terms(&forms.to_string(), 1).is_err());
    }
    for (key, value) in [("additionalReading", json!(true)), ("traditional", json!("幾A")),
      ("preferReading", json!(true)), ("reading", json!("ji3"))] {
      let mut invalid = date.clone();
      invalid["zh"]["entries"][0][key] = value;
      assert!(spoken_terms(&invalid.to_string(), 1).is_err());
    }
    let mut supplementary = pack.clone();
    supplementary["yue"]["boundaries"] = json!([["𠵱家", "先"]]);
    assert_eq!(spoken_terms(&supplementary.to_string(), 1).unwrap(), 4);
    for invalid in [json!([["𠵱"]]), json!([["🍜", "飯"]]), json!([["𠵱𠵱𠵱𠵱𠵱𠵱𠵱𠵱𠵱", "先"]])] {
      supplementary["yue"]["boundaries"] = invalid;
      assert!(spoken_terms(&supplementary.to_string(), 1).is_err());
    }
    let mut pronunciation = pack.clone();
    pronunciation["yue"]["entries"][0]["additionalReading"] = json!(true);
    assert_eq!(spoken_terms(&pronunciation.to_string(), 1).unwrap(), 4);
    let mut sense = pronunciation.clone();
    sense["yue"]["entries"][0]["senseKeywords"] = json!(["toward", "with respect to"]);
    assert!(spoken_terms(&sense.to_string(), 1).is_err());
    sense["yue"]["entries"][0]["additionalReading"] = json!(false);
    assert_eq!(spoken_terms(&sense.to_string(), 1).unwrap(), 4);
    let mut joined_sense = sense.clone();
    joined_sense["yue"]["entries"][0]["joinWhenSplit"] = json!(true);
    assert!(spoken_terms(&joined_sense.to_string(), 1).is_err());
    let joined_item = &mut joined_sense["yue"]["entries"][0];
    joined_item["surface"] = json!("大獎");
    joined_item["example"] = json!("抽大獎。");
    joined_item["reading"] = json!("daai6 zoeng2");
    joined_item["senseKeywords"] = json!(["grand prize"]);
    assert_eq!(spoken_terms(&joined_sense.to_string(), 1).unwrap(), 4);
    joined_sense["yue"]["entries"][0]["joinWhenSplit"] = json!("true");
    assert!(spoken_terms(&joined_sense.to_string(), 1).is_err());
    for words in [json!([]), json!([""]), json!(["a  b"]), json!(["x", "x"]), json!([".*"]), json!("toward")] {
      sense["yue"]["entries"][0]["senseKeywords"] = words;
      assert!(spoken_terms(&sense.to_string(), 1).is_err());
    }
    let mut grade = pronunciation.clone();
    let item = &mut grade["yue"]["entries"][0];
    item["surface"] = json!("小二");
    item["example"] = json!("我讀小二。");
    item["reading"] = json!("siu2 ji6");
    assert_eq!(spoken_terms(&grade.to_string(), 1).unwrap(), 4);
    for reading in ["siu2", "siu2 ji9", "siu2  ji6", "siu2 ji6 aa1"] {
      grade["yue"]["entries"][0]["reading"] = json!(reading);
      assert!(spoken_terms(&grade.to_string(), 1).is_err());
    }
    for (key, value) in [
      ("preferReading", json!(true)), ("otherReadings", json!(["hou3"])),
      ("reading", json!("hou7")), ("additionalReading", json!("true")), ("surface", json!("好呀")),
    ] {
      let mut invalid = pronunciation.clone();
      invalid["yue"]["entries"][0][key] = value;
      assert!(spoken_terms(&invalid.to_string(), 1).is_err(), "{key}");
    }
    pronunciation["ja"]["entries"][0]["additionalReading"] = json!(true);
    assert!(spoken_terms(&pronunciation.to_string(), 1).is_err());
    for (path, bad) in [
      ("/zh/splits", json!(null)),
      ("/zh/splits", json!([["天氣"]])),
      ("/zh/splits", json!([["我", ""]])),
      ("/zh/splits", json!([["我", " 会"]])),
      ("/zh/splits", json!([["第", "一", "二", "三", "四", "五"]])),
      ("/zh/splits", json!([["我","會"], ["我","會"]])),
      ("/zh/splits", json!([["弹","幕"]])),
      ("/zh/splits", json!([["彈","幕"]])),
      ("/zh/boundaries", json!([["今天","天气"]])),
      ("/zh/boundaries", json!([["彈","幕"]])),
      ("/zh/boundaries", json!([["年"]])),
      ("/zh/readings", json!([])),
      ("/zh/readings", json!({"故事":"gu4"})),
      ("/zh/readings", json!({"好":"hao3"})),
      ("/zh/readings", json!({"彈幕":"dan4 mu4"})),
      ("/zh/readings", json!({"故事":"gu4 shi6"})),
      ("/yue/boundaries", json!([["電競","選手"],["電","競選","手"]])),
      ("/yue/boundaries", json!([["電", "競+"]])),
      ("/zh/entries/0/reading", json!("heng2 C")),
      ("/zh/entries/0/reading", json!("heng2 bi1")),
      ("/zh/entries/0/traditionalExample", json!("横B")),
      ("/zh/phrases/0/usageExamples", json!([])),
      ("/zh/phrases/0/usageExamples/barrage/example", json!("躲开。")),
      ("/zh/phrases/0/usageExamples/barrage/translation", json!(" ")),
      ("/zh/phrases/0/usageExamples/barrage/traditionalExample", json!("躲开弹幕。")),
    ] {
      let mut altered = pack.clone();
      *altered.pointer_mut(path).unwrap() = bad;
      assert!(spoken_terms(&altered.to_string(), 1).is_err(), "{path}");
    }
  }
}
