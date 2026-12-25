//! The Chinese tokenizers (Mandarin and Cantonese) as the desktop app's commands
//! (src-tauri/src/sys/jieba.rs) and the Node addon (crates/miteiru-node) use them, keyed by name.

use crate::snapshot::{Analyzer, Source};
use miteiru_tokenizer::chinese::{Language, Tokenizer};
use miteiru_tokenizer::lexicon::{ExtraWord, WordSource};
use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::io::{BufReader, Read};
use std::path::Path;
use std::sync::{Arc, Mutex};

#[derive(Default)]
pub struct JiebaStore(Mutex<HashMap<String, Arc<Analyzer<Tokenizer>>>>);

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct UserWord {
  pub surface: String,
  pub source: String,
}

#[derive(Serialize)]
pub struct TaggedWord {
  pub s: String,
  #[serde(skip_serializing_if = "Option::is_none")]
  pub tag: Option<String>,
}

fn headwords(path: &str) -> Result<Vec<String>, String> {
  let pack = Path::new(path).with_extension("pack");
  if pack
    .try_exists()
    .map_err(|error| crate::errors::fs_err(&error, "stat", path))?
  {
    return crate::table::chinese_headwords(&pack.to_string_lossy());
  }
  #[derive(Deserialize)]
  struct Word {
    content: String,
    simplified: Option<String>,
  }
  #[derive(Deserialize)]
  struct Dictionary {
    words: Vec<Word>,
  }
  let bytes = crate::asset::read_asset(path)?;
  let dictionary: Dictionary = serde_json::from_slice(&bytes)
    .map_err(|error| format!("EINVAL: dictionary '{path}': {error}"))?;
  Ok(
    dictionary
      .words
      .into_iter()
      .flat_map(|word| std::iter::once(word.content).chain(word.simplified))
      .collect(),
  )
}

fn load_base(dict_path: &str, language: Language) -> Result<Analyzer<Tokenizer>, String> {
  let source = || Source::chinese(Path::new(dict_path), language);
  let inputs = source();
  let cache = inputs.as_ref().and_then(Source::lock);
  if let Some(base) = cache.as_ref().and_then(|cache| cache.chinese(language)) {
    return Ok(base);
  }
  if let Some(cache) = cache {
    let saved = cache.publish(|path| {
      // Only the installer's zstd word list is eligible. Avoid keeping the
      // entire decompressed list alongside the compiler's trie and keys.
      let file = std::fs::File::open(format!("{dict_path}.zst")).map_err(|e| e.to_string())?;
      let decoder = zstd::stream::read::Decoder::new(file).map_err(|e| e.to_string())?;
      let mut words = BufReader::new(decoder.take(crate::asset::MAX_ASSET + 1));
      Tokenizer::compile_snapshot(&mut words, language, path)?;
      if words.get_ref().limit() == 0 || source() != inputs {
        return Err("Chinese dictionary changed or exceeds the asset limit".into());
      }
      Tokenizer::verify_snapshot(path, language)
    });
    if let Some(base) = saved.and_then(|_| cache.chinese(language)) {
      return Ok(base);
    }
  }
  let bytes = crate::asset::read_asset(dict_path)?;
  Tokenizer::with_dict(&mut bytes.as_slice(), language)
    .map(Analyzer::from)
    .map_err(|e| format!("EINVAL: invalid argument, jieba dictionary '{dict_path}': {e}"))
}

impl JiebaStore {
  /// Builds the tokenizer from the supplied language asset (plain, zstd or gzip).
  #[cfg(test)]
  pub fn load(&self, key: &str, dict_path: &str) -> Result<(), String> {
    self.load_with_headwords(key, dict_path, None)
  }

  pub fn load_with_headwords(
    &self,
    key: &str,
    dict_path: &str,
    dictionary_path: Option<&str>,
  ) -> Result<(), String> {
    let started = std::time::Instant::now();
    let language = if dict_path.contains("yue.jieba") {
      Language::Cantonese
    } else {
      Language::Mandarin
    };
    let mut jieba = load_base(dict_path, language)?;
    let base_ms = started.elapsed().as_secs_f64() * 1000.0;
    if let Some(path) = dictionary_path {
      let words = headwords(path)?;
      let stats = jieba.set_app_words(words.iter().map(String::as_str));
      log::info!("Chinese tokenizer: base {base_ms:.1} ms, headwords+overlay {:.1} ms, {} added, {} lexical restorations, {} filtered", started.elapsed().as_secs_f64() * 1000.0 - base_ms, stats.added, stats.restored, stats.filtered);
    }
    self
      .0
      .lock()
      .unwrap()
      .insert(key.to_string(), Arc::new(jieba));
    Ok(())
  }

  pub fn replace_user_words(&self, key: &str, words: Vec<UserWord>) -> Result<(), String> {
    if words.len() > 10_000 {
      return Err("EINVAL: too many user words".into());
    }
    let mut store = self.0.lock().unwrap();
    let loaded = store.get_mut(key)
      .ok_or_else(|| format!("EINVAL: jieba '{key}' is not loaded"))?;
    let extra: Result<Vec<_>, _> = words
      .into_iter()
      .map(|word| {
        let source = match word.source.as_str() {
          "manual" => WordSource::UserManual,
          "ai" => WordSource::UserAi,
          _ => return Err("EINVAL: invalid user word source".to_string()),
        };
        Ok(ExtraWord {
          surface: word.surface,
          source,
        })
      })
      .collect();
    // Clone only for cuts still using the previous vocabulary. In the
    // common case replacement needn't copy the outgoing user trie at all.
    let extra = extra?;
    Arc::make_mut(loaded)
      .replace_user_words(&extra)
      .map_err(|error| format!("EINVAL: {error}"))
  }

  fn tokenizer(&self, key: &str) -> Result<Arc<Analyzer<Tokenizer>>, String> {
    self.0.lock().unwrap().get(key).cloned()
      .ok_or_else(|| format!("EINVAL: invalid argument, jieba '{key}' is not loaded"))
  }

  pub fn cut_tagged(&self, key: &str, text: &str, hmm: bool) -> Result<Vec<TaggedWord>, String> {
    let jieba = self.tokenizer(key)?;
    Ok(jieba.cut(text, hmm).into_iter()
      .map(|word| TaggedWord {
        s: word.to_owned(),
        tag: jieba.tag(word).map(str::to_owned),
      })
      .collect())
  }

  pub fn cut(&self, key: &str, text: &str, hmm: bool) -> Result<Vec<String>, String> {
    let jieba = self.tokenizer(key)?;
    Ok(
      jieba
        .cut(text, hmm)
        .into_iter()
        .map(str::to_string)
        .collect(),
    )
  }
}

#[cfg(test)]
mod tests {
  use super::*;

  #[test]
  fn runtime_dictionary_and_user_words_do_not_replace_base_data() {
    let directory = crate::test_support::tmp("chinese-extra");
    let list = directory.join("list.txt");
    let dictionary = directory.join("chinese.json");
    std::fs::write(&list, "我 100\n愛 100\n星際 10\n薯片 20\n").unwrap();
    std::fs::write(
      &dictionary,
      r#"{"words":[{"content":"星際薯片","simplified":"星际薯片"}],"characters":[]}"#,
    )
    .unwrap();
    let store = JiebaStore::default();
    store
      .load_with_headwords(
        "zh",
        list.to_str().unwrap(),
        Some(dictionary.to_str().unwrap()),
      )
      .unwrap();
    assert_eq!(store.0.lock().unwrap()["zh"].app_word_count(), 2);
    let original = store.cut("zh", "我愛星際薯片", true).unwrap();
    let in_flight = store.tokenizer("zh").unwrap();
    store
      .replace_user_words(
        "zh",
        vec![UserWord {
          surface: "愛星際".into(),
          source: "manual".into(),
        }],
      )
      .unwrap();
    assert_eq!(
      store.cut("zh", "我愛星際薯片", true).unwrap(),
      ["我", "愛星際", "薯片"]
    );
    assert_eq!(in_flight.cut("我愛星際薯片", true), original);
    store.replace_user_words("zh", vec![]).unwrap();
    assert_eq!(store.cut("zh", "我愛星際薯片", true).unwrap(), original);
    assert!(store
      .replace_user_words(
        "zh",
        vec![UserWord {
          surface: "字".into(),
          source: "invalid".into()
        }]
      )
      .is_err());
    assert!(store.replace_user_words("missing", vec![]).is_err());
  }

  #[test]
  fn uses_only_the_given_dictionary() {
    let d = crate::test_support::tmp("jieba");
    let dict = d.join("dict.txt");
    std::fs::write(&dict, "我 100 r\n爱 100 v\n北京 1000 ns\n天安门 1000 ns\n").unwrap();
    let store = JiebaStore::default();
    store.load("zh", dict.to_str().unwrap()).unwrap();
    assert_eq!(
      store.cut("zh", "我爱北京天安门", false).unwrap(),
      ["我", "爱", "北京", "天安门"]
    );
    assert!(store.cut("other", "x", false).is_err());
    assert!(store
      .load("bad", d.join("missing.txt").to_str().unwrap())
      .unwrap_err()
      .starts_with("ENOENT"));
  }

  #[test]
  fn reads_the_gzipped_dictionary_packaged_builds_ship() {
    use std::io::Write;
    let d = crate::test_support::tmp("jieba-gz");
    // Only zh.jieba.txt.gz exists, as in an installed app; the page asks for zh.jieba.txt.
    let gz = std::fs::File::create(d.join("zh.jieba.txt.gz")).unwrap();
    let mut encoder = flate2::write::GzEncoder::new(gz, flate2::Compression::fast());
    encoder
      .write_all("北京 1000 ns\n天安门 1000 ns\n".as_bytes())
      .unwrap();
    encoder.finish().unwrap();
    let store = JiebaStore::default();
    store
      .load("zh", d.join("zh.jieba.txt").to_str().unwrap())
      .unwrap();
    assert_eq!(
      store.cut("zh", "北京天安门", false).unwrap(),
      ["北京", "天安门"]
    );
  }
}
