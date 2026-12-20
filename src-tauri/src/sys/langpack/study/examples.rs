//! Small, lazy reverse index for the character tree. The original pack is
//! still the only copy of the example sentences. Never index the user store.
use super::*;

type ByCharacter = HashMap<char, Vec<String>>;
struct Index {
  sha: String,
  words: ByCharacter,
  aliases: HashMap<String, String>,
}

// At most one installed revision per display region. The current verified
// source is resolved on every request, including after rollback or removal.
static INDEXES: LazyLock<Mutex<HashMap<String, Arc<Index>>>> = LazyLock::new(Mutex::default);

// Read just the spelling on the first visit. Full sentences stay on disk.
#[derive(Deserialize)]
struct Spelling {
  script: Option<String>,
  traditional: Option<Variant>,
}

#[derive(Deserialize)]
struct Variant {
  term: String,
}

#[derive(Debug, Serialize)]
pub struct WordExample {
  pub term: String,
  pub definition: String,
  pub sentence: String,
  pub meaning: String,
}

fn display(text: &str, traditional: bool) -> Result<String, String> {
  if !traditional { return Ok(text.to_owned()); }
  Ok(miteiru_langdata::opencc::converter("s2tw")?.convert(text))
}

fn index_for(source: &Source, region: &str, tables: &Tables, handle: u32) -> Result<Arc<Index>, String> {
  let mut indexes = INDEXES.lock().unwrap();
  if let Some(index) = indexes.get(region).filter(|i| i.sha == source.sha256) {
    return Ok(index.clone());
  }
  let traditional = region == "zhHant";
  let mut words = ByCharacter::new();
  let mut aliases = HashMap::new();
  let mut exact = HashSet::new();
  let mut forms = Vec::new();
  tables.visit_entries(handle, "", |key, raw| {
    let term = std::str::from_utf8(key).map_err(bad_pack)?;
    let mut shown = term.to_owned();
    if traditional || region == "zh" {
      let spelling: Spelling = serde_json::from_str(raw).map_err(bad_pack)?;
      if spelling.script.as_deref() == Some("Hant") {
        if !traditional { return Ok(()); }
      } else if traditional {
        if let Some(form) = spelling.traditional {
          shown = form.term;
          if shown != term { aliases.insert(shown.clone(), term.to_owned()); }
        } else {
          // Compatibility with packs that predate alternate display fields.
          shown = display(term, true)?;
          if miteiru_langdata::opencc::converter("t2s")?.convert(&shown) != term { return Ok(()); }
        }
      }
      if traditional { exact.insert(term.to_owned()); }
    }
    if (2..=6).contains(&shown.chars().count()) { forms.push((term.to_owned(), shown)); }
    Ok(())
  })?;
  // A direct lesson such as 點讚 has priority over a script switch on 点赞.
  aliases.retain(|form, _| !exact.contains(form));
  for (term, shown) in forms {
    if term != shown && (exact.contains(&shown) || aliases.get(&shown).is_some_and(|key| *key != term)) { continue; }
    for ch in shown.chars().filter(|c| miteiru_tokenizer::chinese::is_han(*c)) {
      let values = words.entry(ch).or_default();
      if values.last() != Some(&term) { values.push(term.clone()); }
    }
  }
  for list in words.values_mut() {
    // Prefer short, reusable words over long constructions. Retain a few
    // extra candidates in case the example uses another regional spelling.
    list.sort_by_key(|s| s.chars().count());
    list.truncate(8);
  }
  let index = Arc::new(Index {sha: source.sha256.clone(), words, aliases});
  indexes.insert(region.to_owned(), index.clone());
  Ok(index)
}

// Some authored spellings such as 暱稱 and 想像 cannot be recovered using
// plain script conversion. Use the same revision as the dictionary lookup.
pub(super) fn alternate_key(source: &Source, term: &str) -> Result<Option<String>, String> {
  let tables = Tables::with_budget(256 * 1024);
  let handle = tables.open(&source.path.to_string_lossy())?;
  let index = index_for(source, "zhHant", &tables, handle);
  tables.close(handle);
  Ok(index?.aliases.get(term).cloned())
}

fn examples(source: &Source, region: &str, glyph: char, tables: &Tables, handle: u32) -> Result<Vec<WordExample>, String> {
  let index = index_for(source, region, tables, handle)?;
  let Some(terms) = index.words.get(&glyph) else { return Ok(Vec::new()) };
  let raw = tables.get_many(handle, terms)?;
  let traditional = region == "zhHant";
  let mut found = Vec::new();
  for (key, row) in terms.iter().zip(raw) {
    let Some(raw) = row else { continue };
    let value: Value = serde_json::from_str(&raw).map_err(bad_pack)?;
    if !valid_note(key, &value, traditional || region == "zh") { return Err(bad_pack("invalid character example")); }
    let form = value.get("traditional").filter(|_| traditional);
    let convert = traditional && form.is_none() && value["script"] != "Hant";
    let term = match form {
      Some(v) => v["term"].as_str().unwrap().to_owned(),
      None => display(key, convert)?,
    };
    for (i, sample) in value["examples"].as_array().unwrap().iter().enumerate() {
      let original = sample["sentence"].as_str().unwrap();
      let sentence = match form {
        Some(v) => v["sentences"][i].as_str().unwrap().to_owned(),
        None if original.contains(key) => display(original, convert)?,
        None => continue,
      };
      if !sentence.contains(&term) { continue; }
      found.push(WordExample {
        term,
        definition: form.and_then(|v| v["definition"].as_str()).unwrap_or_else(|| value["definition"].as_str().unwrap()).to_owned(),
        sentence,
        meaning: form.and_then(|v| v["meanings"][i].as_str()).unwrap_or_else(|| sample["meaning"].as_str().unwrap()).to_owned(),
      });
      break;
    }
    if found.len() == 3 { break; }
  }
  Ok(found)
}

pub(in crate::sys::langpack) fn character_words(env: &Env, region: &str, glyph: &str) -> Result<Vec<WordExample>, String> {
  let id = match region {
    "ja" => "notes-ja",
    "yue" => "notes-yue",
    "zh" | "zhHant" => "notes-zh",
    _ => return Ok(Vec::new()),
  };
  let mut chars = glyph.chars();
  let Some(ch) = chars.next() else { return Ok(Vec::new()) };
  if chars.next().is_some() || !miteiru_tokenizer::chinese::is_han(ch) { return Ok(Vec::new()); }
  let Some(source) = sources(env, id).into_iter().next() else { return Ok(Vec::new()) };
  let tables = Tables::with_budget(256 * 1024);
  let handle = tables.open(&source.path.to_string_lossy())?;
  let result = examples(&source, region, ch, &tables, handle);
  tables.close(handle);
  result
}

/// Enumerate the real reverse index for the offline installation test.
#[cfg(test)]
pub(in crate::sys::langpack) fn indexed_glyphs(env: &Env, id: &str, region: &str) -> Vec<char> {
  let source = sources(env, id).into_iter().next().unwrap();
  let tables = Tables::with_budget(256 * 1024);
  let handle = tables.open(&source.path.to_string_lossy()).unwrap();
  let index = index_for(&source, region, &tables, handle).unwrap();
  tables.close(handle);
  let mut glyphs: Vec<_> = index.words.keys().copied().collect();
  glyphs.sort_unstable();
  glyphs
}

#[tauri::command]
pub async fn langpack_character_words(app: tauri::AppHandle, region: String, glyph: String) -> Result<Vec<WordExample>, String> {
  let env = env_of(&app)?;
  tauri::async_runtime::spawn_blocking(move || character_words(&env, &region, &glyph)).await.map_err(|e| err("EIO", e))?
}
