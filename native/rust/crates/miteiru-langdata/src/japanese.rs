//! The Japanese tokenizer as the desktop app's commands (src-tauri/src/sys/japanese.rs) and the Node
//! addon (crates/miteiru-node) use it: one loaded dictionary, keyed by its folder, with the learner's
//! own words layered on top.

use crate::snapshot::{Analyzer, Source};
use miteiru_tokenizer::japanese::{parse_jmdict_words, suffix, Token, Tokenizer};
use miteiru_tokenizer::lexicon::{ExtraWord, WordSource};
use serde::Deserialize;
use std::path::Path;
use std::sync::{Arc, RwLock};

struct Loaded {
  path: String,
  jmdict_path: Option<String>,
  app_words: bool,
  spoken: String,
  source_key: Option<[u8; 32]>,
  tokenizer: Analyzer<Tokenizer>,
  revision: String,
}

#[derive(Default, Clone)]
pub struct JapaneseStore(Arc<RwLock<Option<Loaded>>>);

#[derive(Deserialize)]
pub struct UserWord {
  pub surface: String,
  pub source: String,
}

// Only explicit readings are candidates in the native lattice. Inflection
// tags alone add a lemma without changing unrelated segmentation.
#[derive(Deserialize)]
struct SpokenWord {
  surface: String,
  reading: Option<String>,
  #[serde(default, rename = "partOfSpeech")]
  tags: Vec<String>,
}

fn spoken_lemmas(json: &str) -> Result<Vec<SpokenWord>, String> {
  if json.len() > 2 * 1024 * 1024 {
    return Err("Japanese lemma list is too large".into());
  }
  let words: Vec<SpokenWord> = serde_json::from_str(json)
    .map_err(|error| format!("Invalid spoken Japanese dictionary: {error}"))?;
  if words.iter().any(|w| w.surface.is_empty() || w.surface.chars().count() > 100 ||
    w.reading.as_deref().is_some_and(|r| w.surface.chars().count() < 2 || r.is_empty() || r.chars().count() > 100
      || !r.chars().all(|c| matches!(c, 'ぁ'..='ゖ' | 'ー')))) {
    return Err("Invalid Japanese headword".into());
  }
  Ok(words)
}

fn load_base(
  directory: &Path,
  jmdict_path: Option<&str>,
  app_words: bool,
  source: Option<&Source>,
) -> Result<Analyzer<Tokenizer>, String> {
  let cache = source.and_then(Source::lock);
  if let Some(base) = cache.as_ref().and_then(|cache| cache.japanese()) {
    return Ok(base);
  }
  let mut tokenizer = Tokenizer::load_with(|name| {
    crate::asset::read_asset(&directory.join(format!("{name}.dat")).to_string_lossy())
  })?;
  if let Some(path) = jmdict_path.filter(|path| Path::new(path).is_file()) {
    let tables = crate::table::Tables::with_budget(512 * 1024);
    let handle = tables.open(path)?;
    let scanned = tokenizer.load_dictionary_words(app_words, |push| {
      tables.visit_values(handle, "raw/words/", |value| {
        for word in parse_jmdict_words(value)? {
          push(word);
        }
        Ok(())
      })
    });
    tables.close(handle);
    scanned?;
    // An install may have disappeared or been overridden during the scan.
    let unchanged = || Source::japanese(directory, jmdict_path, app_words).as_ref() == source;
    if let Some(cache) = cache.filter(|_| unchanged()) {
      // Only the ordinary IPADIC + JMdict lemma tables reach this point.
      // Spoken entries and learner vocabulary are added after publication.
      let saved = cache.publish(|path| {
        tokenizer.write_snapshot(path)?;
        Tokenizer::verify_snapshot(path)
      });
      if let Some(base) = saved.and_then(|_| cache.japanese()) {
        return Ok(base);
      }
    }
  }
  Ok(tokenizer.into())
}

impl JapaneseStore {
  pub fn load(&self, path: &str, jmdict_path: Option<&str>, app_words: bool, spoken: &str) -> Result<(), String> {
    let directory = Path::new(path);
    let source = Source::japanese(directory, jmdict_path, app_words);
    let source_key = source.as_ref().map(|source| source.key);
    let mut state = self
      .0
      .write()
      .map_err(|_| "Japanese tokenizer lock poisoned")?;
    if state.as_ref().is_some_and(|loaded| {
      loaded.path == path
        && loaded.jmdict_path.as_deref() == jmdict_path
        && loaded.app_words == app_words
        && loaded.spoken == spoken
        && loaded.source_key == source_key
    }) {
      return Ok(());
    }
    let lemmas = spoken_lemmas(spoken)?;
    let mut tokenizer = load_base(directory, jmdict_path, app_words, source.as_ref())?;
    let mut candidates = Vec::new();
    for word in lemmas {
      tokenizer.add_missing_lemma(&word.surface, suffix::pos_bits(word.tags));
      if let Some(reading) = word.reading {
        candidates.push((word.surface, reading));
      }
    }
    tokenizer.add_spoken_words(candidates);
    *state = Some(Loaded {
      path: path.into(),
      jmdict_path: jmdict_path.map(str::to_string),
      app_words,
      spoken: spoken.into(),
      source_key,
      tokenizer,
      revision: String::new(),
    });
    Ok(())
  }

  pub fn update(&self, path: &str, revision: &str, words: Vec<UserWord>) -> Result<(), String> {
    let mut state = self
      .0
      .write()
      .map_err(|_| "Japanese tokenizer lock poisoned")?;
    let loaded = state
      .as_mut()
      .filter(|loaded| loaded.path == path)
      .ok_or("Japanese dictionary is not loaded")?;
    if loaded.revision != revision {
      if words.len() > 2000 {
        return Err("Too many Japanese user words".into());
      }
      let words = words
        .into_iter()
        .map(|word| {
          Ok(ExtraWord {
            surface: word.surface,
            source: match word.source.as_str() {
              "manual" => WordSource::UserManual,
              "ai" => WordSource::UserAi,
              _ => return Err("Invalid Japanese word source".to_string()),
            },
          })
        })
        .collect::<Result<Vec<_>, String>>()?;
      loaded.tokenizer.set_user_words(&words);
      loaded.revision = revision.into();
    }
    Ok(())
  }

  pub fn tokenize(&self, path: &str, text: &str) -> Result<Vec<Token>, String> {
    Ok(self.tokenize_many(path, &[text])?.remove(0))
  }

  pub fn tokenize_many(&self, path: &str, texts: &[&str]) -> Result<Vec<Vec<Token>>, String> {
    if texts.len() > 128 || texts.iter().map(|text| text.len()).sum::<usize>() > 1024 * 1024 {
      return Err("Japanese batch exceeds 128 lines or one MiB".into());
    }
    let state = self
      .0
      .read()
      .map_err(|_| "Japanese tokenizer lock poisoned")?;
    let loaded = state
      .as_ref()
      .filter(|loaded| loaded.path == path)
      .ok_or("Japanese dictionary is not loaded")?;
    Ok(
      texts
        .iter()
        .map(|text| loaded.tokenizer.tokenize_with_suffixes(text))
        .collect(),
    )
  }
}

#[cfg(test)]
mod tests {
  use super::*;

  #[test]
  fn reads_spoken_inflection_tags() {
    let words = spoken_lemmas(r#"[{"surface":"メロい","partOfSpeech":["adj-i"]},{"surface":"呼び続ける","partOfSpeech":["v1"]}]"#).unwrap();
    assert!(spoken_lemmas("[]").unwrap().is_empty());
    assert!(spoken_lemmas(r#"[{"surface":""}]"#).is_err());
    assert!(spoken_lemmas("not JSON").is_err());
    assert!(spoken_lemmas(r#"[{"surface":"おつ","reading":"おつ"}]"#).is_ok());
    assert!(spoken_lemmas(r#"[{"surface":"おつ","reading":"otsu"}]"#).is_err());
    for (surface, class) in [("メロい", suffix::ADJI), ("呼び続ける", suffix::V1)] {
      let word = words.iter().find(|word| word.surface == surface).unwrap();
      assert_eq!(suffix::pos_bits(&word.tags), class);
    }
  }

  #[test]
  fn refuses_unloaded_paths_and_missing_dictionary() {
    let store = JapaneseStore::default();
    assert!(store.tokenize("missing", "日本語").is_err());
    assert!(store.update("missing", "1", Vec::new()).is_err());
    assert!(store.load("missing", None, false, "[]").is_err());
  }
}
