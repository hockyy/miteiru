use super::*;
use crate::chinese::{JiebaStore, UserWord};
use crate::test_support::tmp;
use std::cell::RefCell;

// Never write tests' snapshots to the actual profile, or change process-wide
// environment variables while other tests are reading them.
thread_local! {
  pub(super) static APP: RefCell<Option<PathBuf>> = const { RefCell::new(None) };
}

const ZH: &str = "我 100 r\n愛 100 v\n星際 10 n\n薯片 20 n\n";

fn fixture(name: &str, id: &str, folder: &str) -> PathBuf {
  let app = tmp(name);
  let install = app.join("language-packs").join(format!("{id}-aaaaaaaaaaaa-42"));
  let dir = install.join("language-assets").join(id).join(folder);
  fs::create_dir_all(&dir).unwrap();
  let marker = serde_json::json!({
    "id": id, "sha256": "a".repeat(64), "bytes": 500, "version": "v1", "installedAt": 42,
  });
  fs::write(install.join("pack.json"), marker.to_string()).unwrap();
  APP.with(|root| root.replace(Some(app)));
  dir
}

fn chinese(name: &str) -> PathBuf {
  let dir = fixture(name, "mandarin", "chinese");
  fs::write(dir.join("zh.jieba.txt.zst"), zstd::bulk::compress(ZH.as_bytes(), 1).unwrap()).unwrap();
  dir.join("zh.jieba.txt")
}

#[test]
fn installed_base_is_reused_without_saving_overlays() {
  let path = chinese("mapped-overlays");
  let source = Source::chinese(&path, Language::Mandarin).unwrap();
  let headwords = path.with_file_name("words.json");
  fs::write(&headwords, r#"{"words":[{"content":"星際薯片","simplified":"星际薯片"}]}"#).unwrap();
  let store = JiebaStore::default();
  store.load_with_headwords("zh", path.to_str().unwrap(), headwords.to_str()).unwrap();
  let image = source.folder.join("base.bin");
  let bytes = fs::read(&image).unwrap();
  let modified = image.metadata().unwrap().modified().unwrap();
  let segments = || store.cut("zh", "我愛星際薯片", true).unwrap();
  assert_eq!(segments(), ["我", "愛", "星際薯片"]);
  store.replace_user_words("zh", vec![UserWord { surface: "愛星際".into(), source: "manual".into() }]).unwrap();
  assert_eq!(segments(), ["我", "愛星際", "薯片"]);
  #[cfg(windows)]
  {
    assert!(OpenOptions::new().write(true).open(&image).is_err());
    assert!(fs::rename(&image, image.with_extension("old")).is_err());
  }
  let other = JiebaStore::default();
  other.load("zh", path.to_str().unwrap()).unwrap();
  assert_eq!(other.cut("zh", "我愛星際薯片", true).unwrap(), ["我", "愛", "星際", "薯片"]);
  assert_eq!(other.cut_tagged("zh", "薯片", false).unwrap()[0].tag.as_deref(), Some("n"));
  assert_eq!(fs::read(&image).unwrap(), bytes);
  assert_eq!(image.metadata().unwrap().modified().unwrap(), modified);
  drop((store, other));
  let clone = source.lock().unwrap().chinese(Language::Mandarin).unwrap().clone();
  #[cfg(windows)]
  assert!(OpenOptions::new().write(true).open(&image).is_err());
  drop(clone);
  assert!(OpenOptions::new().write(true).open(&image).is_ok());
}

#[test]
fn rejects_damaged_snapshots_and_changed_inputs_and_repairs_on_load() {
  let path = chinese("mapped-stale");
  let load = || {
    let store = JiebaStore::default();
    store.load("zh", path.to_str().unwrap()).unwrap();
    store.cut_tagged("zh", "薯片", false).unwrap().remove(0).tag.unwrap()
  };
  assert_eq!(load(), "n");
  let source = Source::chinese(&path, Language::Mandarin).unwrap();
  let image = source.folder.join("base.bin");
  let mut damaged = fs::read(&image).unwrap();
  *damaged.last_mut().unwrap() ^= 1;
  fs::write(&image, damaged).unwrap();
  assert!(source.lock().unwrap().chinese(Language::Mandarin).is_none());
  assert_eq!(load(), "n");
  assert!(source.lock().unwrap().chinese(Language::Mandarin).is_some());
  // Even an equal-length change with the original pack.json must invalidate.
  let changed = ZH.replace("薯片 20 n", "薯片 20 v");
  fs::write(path.with_extension("txt.zst"), zstd::bulk::compress(changed.as_bytes(), 1).unwrap()).unwrap();
  assert_ne!(Source::chinese(&path, Language::Mandarin).unwrap().key, source.key);
  assert_eq!(load(), "v");
  fs::write(path.with_extension("txt.zst"), b"damaged").unwrap();
  assert!(JiebaStore::default().load("zh", path.to_str().unwrap()).is_err());
}

#[test]
fn blocked_or_nonstandard_cache_leaves_the_regular_loader_available() {
  let path = chinese("mapped-fallback");
  let source = Source::chinese(&path, Language::Mandarin).unwrap();
  assert!(Source::chinese(&path, Language::Cantonese).is_none());
  let lock = source.lock().unwrap();
  assert!(source.lock().is_none());
  JiebaStore::default().load("zh", path.to_str().unwrap()).unwrap();
  assert!(!lock.image().exists());
  drop(lock);
  fs::write(&path, "普通 7 n\n").unwrap();
  assert!(Source::chinese(&path, Language::Mandarin).is_none());
  let store = JiebaStore::default();
  store.load("zh", path.to_str().unwrap()).unwrap();
  assert_eq!(store.cut("zh", "普通", false).unwrap(), ["普通"]);
  fs::remove_file(&path).unwrap();
  let marker = path.ancestors().nth(4).unwrap().join("pack.json");
  let mut pack: serde_json::Value = serde_json::from_slice(&fs::read(&marker).unwrap()).unwrap();
  for (field, value) in [
    ("schemaVersion", serde_json::Value::Null),
    ("schemaVersion", 2.into()),
    ("schemaCategory", "japanese".into()),
    ("installedAt", 41.into()),
    ("sha256", "b".repeat(64).into()),
    ("id", "cantonese".into()),
  ] {
    let original = pack.clone();
    pack[field] = value;
    fs::write(&marker, pack.to_string()).unwrap();
    assert!(Source::chinese(&path, Language::Mandarin).is_none());
    pack = original;
  }
  fs::remove_file(marker).unwrap();
  assert!(Source::chinese(&path, Language::Mandarin).is_none());
  assert!(!source.folder.join("base.bin").exists());
}

#[test]
fn interrupted_publication_and_upgrades_use_one_slot() {
  let path = chinese("mapped-upgrade");
  let load = || JiebaStore::default().load("zh", path.to_str().unwrap()).unwrap();
  let source = Source::chinese(&path, Language::Mandarin).unwrap();
  let lock = source.lock().unwrap();
  let stage = source.folder.join("building");
  fs::create_dir(&stage).unwrap();
  fs::write(stage.join("base.bin.123-4.tmp"), "partial").unwrap();
  drop(lock);
  load();
  assert!(!stage.exists());
  let mut upgraded = Source::chinese(&path, Language::Mandarin).unwrap();
  upgraded.key[0] ^= 1;
  let cache = upgraded.lock().unwrap();
  assert!(cache.chinese(Language::Mandarin).is_none());
  assert!(cache
    .publish(|pending| {
      fs::write(pending, b"incomplete").unwrap();
      Err("interrupted".into())
    })
    .is_none());
  drop(cache);
  assert!(source.lock().unwrap().chinese(Language::Mandarin).is_some());
  fs::write(source.folder.join("digest"), b"bad stamp").unwrap();
  load();
  assert_eq!(fs::read_dir(&source.folder).unwrap().count(), 3);
  assert!(source.lock().unwrap().chinese(Language::Mandarin).is_some());
}

#[test]
fn japanese_key_covers_every_asset_and_excludes_custom_modes() {
  let dir = fixture("mapped-ipadic", "japanese", "dict");
  let jmdict = dir.join("jmdict.pack");
  let source = || Source::japanese(&dir, jmdict.to_str(), false);
  for name in IPADIC {
    fs::write(dir.join(format!("{name}.zst")), [1]).unwrap();
  }
  assert!(source().is_none());
  fs::write(&jmdict, [1]).unwrap();
  let initial = source().unwrap().key;
  assert!(Source::japanese(&dir, jmdict.to_str(), true).is_none());
  assert!(Source::japanese(&dir, None, false).is_none());
  assert!(Source::japanese(&dir, Some("custom.pack"), false).is_none());
  for path in IPADIC.iter().map(|name| dir.join(format!("{name}.zst"))).chain([jmdict.clone()]) {
    fs::write(&path, [2]).unwrap();
    assert_ne!(source().unwrap().key, initial);
    fs::write(&path, [1]).unwrap();
  }
  APP.with(|root| root.replace(Some(tmp("unrelated-profile"))));
  assert!(source().is_none());
}

/// Optional end-to-end check against an existing installation. Copy only the
/// base dictionary inputs to a fresh profile. No writes to the original app.
/// MITEIRU_TEST_PACKS=<language-packs> cargo test -p miteiru-langdata --release
///   installed_packs -- --ignored --nocapture
#[test]
#[ignore]
fn installed_packs_match_ordinary_load() {
  use crate::japanese::{JapaneseStore, UserWord as JapaneseWord};
  use std::time::Instant;
  let packs = PathBuf::from(std::env::var_os("MITEIRU_TEST_PACKS").expect("MITEIRU_TEST_PACKS"));
  let app = tmp("mapped-real");
  for (id, folder, file) in [
    ("mandarin", "chinese", "zh.jieba.txt"),
    ("cantonese", "cantonese", "yue.jieba.txt"),
    ("japanese", "dict", "jmdict.pack"),
  ] {
    let install = fs::read_dir(&packs)
      .unwrap()
      .flatten()
      .find(|entry| entry.file_name().to_string_lossy().starts_with(&format!("{id}-")))
      .unwrap();
    let target = app.join("language-packs").join(install.file_name());
    let relative = Path::new("language-assets").join(id).join(folder);
    let dir = target.join(&relative);
    fs::create_dir_all(&dir).unwrap();
    fs::copy(install.path().join("pack.json"), target.join("pack.json")).unwrap();
    let copy = |name: &str| {
      fs::copy(install.path().join(&relative).join(name), dir.join(name)).unwrap();
    };
    if id == "japanese" {
      copy(file);
      for name in IPADIC {
        copy(&format!("{name}.zst"));
      }
    } else {
      copy(&format!("{file}.zst"));
    }
    let dictionary = dir.join(file);
    let path = dictionary.to_str().unwrap();
    let image = app.join("tokenizer-cache").join(id).join("base.bin");
    APP.with(|root| root.replace(None));
    if app_dir().is_some_and(|root| root.join("language-packs") == packs) {
      // Check real Tauri/Node paths without taking a lock or writing there.
      let installed = install.path().join(&relative);
      let dictionary = installed.join(file);
      let installed_source = match id {
        "japanese" => Source::japanese(&installed, dictionary.to_str(), false),
        "mandarin" => Source::chinese(&dictionary, Language::Mandarin),
        _ => Source::chinese(&dictionary, Language::Cantonese),
      };
      assert!(installed_source.is_some());
    }
    let run = |mode: &str| {
      APP.with(|root| root.replace((mode != "ordinary").then(|| app.clone())));
      let start = Instant::now();
      let loaded = || {
        println!("{id} {mode}: {:?}", start.elapsed());
        #[cfg(windows)]
        if mode != "ordinary" {
          // ERROR_SHARING_VIOLATION proves this store really mapped the file.
          let error = OpenOptions::new().write(true).open(&image).unwrap_err();
          assert_eq!(error.raw_os_error(), Some(32));
        }
      };
      if id == "japanese" {
        let store = JapaneseStore::default();
        let base = dir.to_str().unwrap();
        store.load(base, Some(path), false, r#"[{"surface":"おつ","reading":"おつ"}]"#).unwrap();
        loaded();
        store
          .update(base, "1", vec![JapaneseWord { surface: "星詠み図書館".into(), source: "manual".into() }])
          .unwrap();
        let tokens = store
          .tokenize_many(base, &["寿司を食べられなかった。", "編集おつです", "星詠み図書館に３回行った", "おはよう😊"])
          .unwrap();
        serde_json::to_value(tokens).unwrap()
      } else {
        let store = JiebaStore::default();
        store.load("zh", path).unwrap();
        loaded();
        store.replace_user_words("zh", vec![UserWord { surface: "星際薯片".into(), source: "manual".into() }]).unwrap();
        serde_json::to_value(store.cut_tagged("zh", "我愛星際薯片，今晚去邊度食飯？北京天安门", true).unwrap()).unwrap()
      }
    };
    let expected = run("ordinary");
    assert_eq!(run("cold"), expected);
    let published = image.metadata().unwrap().modified().unwrap();
    assert_eq!(run("warm"), expected);
    assert_eq!(image.metadata().unwrap().modified().unwrap(), published);
    println!("{id} snapshot: {} bytes", image.metadata().unwrap().len());
    if id == "japanese" {
      // Damage to the real JMdict input must still surface through Tables.
      fs::write(&dictionary, b"corrupt").unwrap();
      assert!(JapaneseStore::default().load(dir.to_str().unwrap(), Some(path), false, "[]").is_err());
    }
  }
  fs::remove_dir_all(app).unwrap();
}
