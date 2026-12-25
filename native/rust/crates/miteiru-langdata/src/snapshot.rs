//! Disposable, local derivatives of installed packs. Only a dictionary load
//! touches this cache. Never serialize settings, extra words, or input text.

use miteiru_tokenizer::chinese::{Language, OverlayStats, Tokenizer as Chinese};
use miteiru_tokenizer::japanese::{Token, Tokenizer as Japanese};
use miteiru_tokenizer::lexicon::ExtraWord;
use sha2::{Digest, Sha256};
use std::fs::{self, File, OpenOptions};
use std::io::{Read, Write};
use std::path::{Path, PathBuf};
#[cfg(windows)]
use std::sync::Arc;

#[cfg(test)]
mod tests;

const LIMIT: u64 = 128 << 20;
const IPADIC: &[&str] = &[
  "base.dat",
  "check.dat",
  "cc.dat",
  "tid.dat",
  "tid_pos.dat",
  "tid_map.dat",
  "unk.dat",
  "unk_pos.dat",
  "unk_map.dat",
  "unk_char.dat",
  "unk_compat.dat",
  "unk_invoke.dat",
];

/// The file guard must outlive the tokenizer, including any clones made for
/// vocabulary changes. Struct fields drop in declaration order. Keep the
/// tokenizer private: cloning it separately would bypass that guarantee.
#[derive(Clone)]
pub(crate) struct Analyzer<T> {
  inner: T,
  #[cfg(windows)]
  _guard: Option<Arc<File>>,
}

impl Analyzer<Japanese> {
  pub fn add_missing_lemma(&mut self, surface: &str, bits: u16) {
    self.inner.add_missing_lemma(surface, bits);
  }

  pub fn add_spoken_words(&mut self, words: Vec<(String, String)>) {
    self.inner.add_spoken_words(words);
  }

  pub fn set_user_words(&mut self, words: &[ExtraWord]) {
    self.inner.set_user_words(words);
  }

  pub fn tokenize_with_suffixes(&self, text: &str) -> Vec<Token> {
    self.inner.tokenize_with_suffixes(text)
  }
}

impl Analyzer<Chinese> {
  pub fn set_app_words<'a>(&mut self, words: impl IntoIterator<Item = &'a str>) -> OverlayStats {
    self.inner.set_app_words(words)
  }

  #[cfg(test)]
  pub fn app_word_count(&self) -> usize {
    self.inner.app_word_count()
  }

  pub fn replace_user_words(&mut self, words: &[ExtraWord]) -> Result<(), String> {
    self.inner.replace_user_words(words)
  }

  pub fn cut<'a>(&self, text: &'a str, hmm: bool) -> Vec<&'a str> {
    self.inner.cut(text, hmm)
  }

  pub fn tag(&self, word: &str) -> Option<&str> {
    self.inner.tag(word)
  }
}

impl<T> From<T> for Analyzer<T> {
  fn from(inner: T) -> Self {
    Self {
      inner,
      #[cfg(windows)]
      _guard: None,
    }
  }
}

fn app_dir() -> Option<PathBuf> {
  #[cfg(test)]
  if let Some(dir) = tests::APP.with(|app| app.borrow().clone()) {
    return Some(dir);
  }
  // The profile override is also used by portable builds and smoke tests.
  // Neither the caller's dictionary directory nor a custom profile is a
  // suitable place to create a mapping.
  if std::env::var_os("MITEIRU_USER_DATA_DIR").is_some_and(|dir| !dir.is_empty()) {
    return None;
  }
  let base = dirs::data_local_dir()?;
  base.is_absolute().then(|| base.join("id.hocky.miteiru"))
}

fn plain(path: &Path) -> Option<fs::Metadata> {
  let info = path.symlink_metadata().ok()?;
  #[cfg(windows)]
  {
    use std::os::windows::fs::MetadataExt;
    // FILE_ATTRIBUTE_REPARSE_POINT covers junctions as well as symlinks.
    if info.file_attributes() & 0x400 != 0 {
      return None;
    }
  }
  (!info.is_symlink()).then_some(info)
}

fn private_dir(path: &Path) -> Option<()> {
  let options = &mut fs::DirBuilder::new();
  #[cfg(unix)]
  {
    use std::os::unix::fs::DirBuilderExt;
    options.mode(0o700);
  }
  if let Err(error) = options.create(path) {
    if error.kind() != std::io::ErrorKind::AlreadyExists {
      return None;
    }
  }
  let info = plain(path)?;
  #[cfg(unix)]
  {
    use std::os::unix::fs::MetadataExt;
    if info.mode() & 0o077 != 0 {
      return None;
    }
  }
  info.is_dir().then_some(())
}

// Hash without allocating a second copy of a dictionary or mapped image.
fn hash_file(hash: &mut Sha256, file: &File) -> Option<()> {
  let info = file.metadata().ok()?;
  if !info.is_file() || !(1..=LIMIT).contains(&info.len()) {
    return None;
  }
  hash.update(info.len().to_le_bytes());
  let read = std::io::copy(&mut file.take(info.len() + 1), hash).ok()?;
  (read == info.len()).then_some(())
}

/// The installer verifies the archive and writes pack.json last. Require its
/// exact layout and completion marker, including the legacy v1 schema. Hash
/// the actual files too, so a stale marker cannot hide changed or damaged data.
#[derive(PartialEq, Eq)]
pub(crate) struct Source {
  folder: PathBuf,
  pub key: [u8; 32],
}

impl Source {
  pub fn japanese(dir: &Path, jmdict: Option<&str>, app_words: bool) -> Option<Self> {
    if app_words || Path::new(jmdict?) != dir.join("jmdict.pack") {
      return None;
    }
    Self::installed(&app_dir()?, dir, "japanese", "dict", IPADIC)
  }

  pub fn chinese(path: &Path, language: Language) -> Option<Self> {
    let (id, folder, file) = match language {
      Language::Mandarin => ("mandarin", "chinese", "zh.jieba.txt"),
      Language::Cantonese => ("cantonese", "cantonese", "yue.jieba.txt"),
    };
    if path.file_name()? != file {
      return None;
    }
    Self::installed(&app_dir()?, path.parent()?, id, folder, &[file])
  }

  fn installed(app: &Path, dir: &Path, id: &str, folder: &str, assets: &[&str]) -> Option<Self> {
    let install = dir.ancestors().nth(3)?;
    if install.parent()? != app.join("language-packs") || dir != install.join("language-assets").join(id).join(folder) {
      return None;
    }
    for parent in dir.ancestors().take_while(|parent| Some(*parent) != app.parent()) {
      if !plain(parent)?.is_dir() {
        return None;
      }
    }
    let marker = install.join("pack.json");
    let info = plain(&marker)?;
    if !info.is_file() || info.len() > 4096 {
      return None;
    }
    let mut raw = vec![0; info.len() as usize];
    File::open(marker).ok()?.read_exact(&mut raw).ok()?;
    let pack: serde_json::Value = serde_json::from_slice(&raw).ok()?;
    let sha = pack["sha256"].as_str()?;
    let time = pack["installedAt"].as_u64()?;
    if pack["id"] != id
      || sha.len() != 64
      || !sha.bytes().all(|b| b.is_ascii_hexdigit())
      || pack["bytes"].as_u64()? == 0
      || pack["version"].as_str()?.is_empty()
      || install.file_name()?.to_str()? != format!("{id}-{}-{time}", &sha[..12])
    {
      return None;
    }
    crate::table::check_schema(&format!("language-pack/{id}"), pack.get("schemaCategory"), pack.get("schemaVersion"))
      .ok()?;
    let mut hash = Sha256::new();
    hash.update(env!("MITEIRU_ANALYZER_BUILD"));
    hash.update(Sha256::digest(raw));
    for name in assets {
      // read_asset prefers an uncompressed override. Such a setup, or a
      // legacy gzip-only install, always goes through the ordinary loader.
      if dir.join(name).try_exists().ok()? {
        return None;
      }
      let path = dir.join(format!("{name}.zst"));
      if !plain(&path)?.is_file() {
        return None;
      }
      hash_file(&mut hash, &File::open(path).ok()?)?;
    }
    if id == "japanese" {
      let path = dir.join("jmdict.pack");
      if !plain(&path)?.is_file() {
        return None;
      }
      hash_file(&mut hash, &File::open(path).ok()?)?;
    }
    Some(Self { folder: app.join("tokenizer-cache").join(id), key: hash.finalize().into() })
  }

  pub fn lock(&self) -> Option<Cache<'_>> {
    private_dir(self.folder.parent()?)?;
    private_dir(&self.folder)?;
    let path = self.folder.join("lock");
    let lock = match path.symlink_metadata() {
      Ok(_) if plain(&path)?.is_file() => OpenOptions::new().read(true).write(true).open(path).ok()?,
      Err(error) if error.kind() == std::io::ErrorKind::NotFound => File::create_new(&path).ok()?,
      _ => return None,
    };
    fs2::FileExt::try_lock_exclusive(&lock).ok()?;
    Some(Cache { source: self, _lock: lock })
  }
}

/// One slot per language, shared across releases and processes. Contention,
/// read-only storage, stale data and failed writes are ordinary cache misses.
pub(crate) struct Cache<'a> {
  source: &'a Source,
  _lock: File,
}

impl Cache<'_> {
  fn image(&self) -> PathBuf {
    self.source.folder.join("base.bin")
  }

  fn digest(&self, file: &File) -> Option<[u8; 32]> {
    let mut hash = Sha256::new();
    hash.update(self.source.key);
    hash_file(&mut hash, file)?;
    Some(hash.finalize().into())
  }

  fn open<T>(&self, load: impl FnOnce(&File, &Path) -> Result<T, String>) -> Option<Analyzer<T>> {
    let path = self.image();
    let stamp = self.source.folder.join("digest");
    let info = plain(&stamp)?;
    if !plain(&path)?.is_file() || !info.is_file() || info.len() != 32 {
      return None;
    }
    let mut options = OpenOptions::new();
    options.read(true);
    #[cfg(windows)]
    {
      use std::os::windows::fs::OpenOptionsExt;
      // FILE_SHARE_READ only. Even a different process may neither open the
      // file for writing nor replace it between validation and mapping.
      options.share_mode(1);
    }
    let file = options.open(&path).ok()?;
    let mut expected = [0; 32];
    File::open(stamp).ok()?.read_exact(&mut expected).ok()?;
    if self.digest(&file)? != expected {
      return None;
    }
    let inner = load(&file, &path).ok()?;
    Some(Analyzer {
      inner,
      #[cfg(windows)]
      _guard: Some(Arc::new(file)),
    })
  }

  pub fn japanese(&self) -> Option<Analyzer<Japanese>> {
    #[cfg(windows)]
    // SAFETY: open pins this exact handle against writes and deletion until
    // after the analyzer is dropped. A POSIX lock cannot enforce this.
    return self.open(|file, _| unsafe { Japanese::open_snapshot_file(file) });
    #[cfg(not(windows))]
    self.open(|_, path| Japanese::read_snapshot(path))
  }

  pub fn chinese(&self, language: Language) -> Option<Analyzer<Chinese>> {
    #[cfg(windows)]
    // SAFETY: same guard as Japanese, cloned along with the analyzer.
    return self.open(|file, _| unsafe { Chinese::open_snapshot_file(file, language) });
    #[cfg(not(windows))]
    self.open(|_, path| Chinese::read_snapshot(path, language))
  }

  /// Publish by rename only. A crash between the two renames leaves a digest
  /// mismatch, never a partially valid entry. The lock excludes other writers.
  pub fn publish(&self, build: impl FnOnce(&Path) -> Result<(), String>) -> Option<()> {
    let folder = &self.source.folder;
    let pending = folder.join("building");
    if pending.try_exists().ok()? {
      if !plain(&pending)?.is_dir() {
        return None;
      }
      // A crashed writer can leave a temporary from image::write. Only
      // reclaim our own filenames, never recursively delete a directory.
      for entry in fs::read_dir(&pending).ok()? {
        let entry = entry.ok()?;
        let name = entry.file_name();
        let name = name.to_str()?;
        if matches!(name, "base.bin" | "digest") || (name.starts_with("base.bin.") && name.ends_with(".tmp")) {
          fs::remove_file(entry.path()).ok()?;
        }
      }
      fs::remove_dir(&pending).ok()?;
    }
    private_dir(&pending)?;
    let write = || {
      let image = pending.join("base.bin");
      build(&image).ok()?;
      let digest = self.digest(&File::open(&image).ok()?)?;
      let stamp = pending.join("digest");
      File::create_new(&stamp).ok()?.write_all(&digest).ok()?;
      fs::rename(image, self.image()).ok()?;
      fs::rename(stamp, folder.join("digest")).ok()
    };
    let result = write();
    let _ = fs::remove_file(pending.join("base.bin"));
    let _ = fs::remove_file(pending.join("digest"));
    let _ = fs::remove_dir(pending);
    result
  }
}
