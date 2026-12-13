use super::{code_text, fs_err};
use serde::Serialize;
use std::fs;
use std::io::{Read, Seek, SeekFrom, Write};
use std::time::SystemTime;

#[derive(Serialize, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Stat {
  pub is_file: bool,
  pub is_directory: bool,
  pub is_symbolic_link: bool,
  pub size: u64,
  pub mtime_ms: f64,
  pub birthtime_ms: f64,
}

#[derive(Serialize, Debug)]
#[serde(rename_all = "camelCase")]
pub struct DirEntry {
  pub name: String,
  pub is_file: bool,
  pub is_directory: bool,
}

fn ms(t: std::io::Result<SystemTime>) -> Option<f64> {
  let d = t.ok()?.duration_since(SystemTime::UNIX_EPOCH).ok()?;
  Some(d.as_secs_f64() * 1000.0)
}

pub fn read_text(path: &str) -> Result<String, String> {
  let bytes = fs::read(path).map_err(|e| fs_err(&e, "open", path))?;
  Ok(String::from_utf8(bytes).unwrap_or_else(|e| String::from_utf8_lossy(e.as_bytes()).into_owned()))
}

pub fn read_bytes(path: &str) -> Result<Vec<u8>, String> {
  fs::read(path).map_err(|e| fs_err(&e, "open", path))
}

/// The largest range fs_read_range serves; a request for more is a bug in the caller.
pub const MAX_RANGE: usize = 64 * 1024 * 1024;
const SMALL_RANGE: usize = 8 * 1024;

#[cfg(unix)]
fn read_at_offset(file: &mut fs::File, buf: &mut [u8], offset: u64) -> std::io::Result<usize> {
  use std::os::unix::fs::FileExt;
  file.read_at(buf, offset)
}

#[cfg(windows)]
fn read_at_offset(file: &mut fs::File, buf: &mut [u8], offset: u64) -> std::io::Result<usize> {
  use std::os::windows::fs::FileExt;
  file.seek_read(buf, offset)
}

#[cfg(not(any(unix, windows)))]
fn read_at_offset(file: &mut fs::File, buf: &mut [u8], offset: u64) -> std::io::Result<usize> {
  file.seek(SeekFrom::Start(offset))?;
  file.read(buf)
}

/// Up to `length` bytes starting at `offset` (fewer at the end of the file), for reading one entry
/// of a pack (main/helpers/assetPack.ts) without loading the rest.
pub fn read_range(path: &str, offset: u64, length: usize) -> Result<Vec<u8>, String> {
  if length > MAX_RANGE {
    return Err(format!("EINVAL: invalid argument, read: length {length} is above the {MAX_RANGE} byte limit '{path}'"));
  }
  let mut file = fs::File::open(path).map_err(|e| fs_err(&e, "open", path))?;
  if length == 0 {
    file.seek(SeekFrom::Start(offset)).map_err(|e| fs_err(&e, "read", path))?;
    return Ok(Vec::new());
  }
  if length <= SMALL_RANGE {
    let mut bytes = vec![0u8; length];
    let mut filled = 0;
    while filled < length {
      let Some(pos) = offset.checked_add(filled as u64) else {
        break;
      };
      match read_at_offset(&mut file, &mut bytes[filled..], pos) {
        Ok(0) => break,
        Ok(n) => filled += n,
        Err(e) if e.kind() == std::io::ErrorKind::Interrupted => continue,
        Err(e) => return Err(fs_err(&e, "read", path)),
      }
    }
    bytes.truncate(filled);
    return Ok(if filled == 0 { Vec::new() } else { bytes });
  }
  // Size the buffer to the remaining file bytes (not the caller's upper bound `length`) so short
  // or past-EOF reads do not over-allocate up to MAX_RANGE, while `read_to_end` still handles
  // concurrently growing or zero-length virtual files without pre-zeroing the buffer.
  let cap = file
    .metadata()
    .ok()
    .filter(|m| m.is_file())
    .map(|m| m.len().saturating_sub(offset).min(length as u64) as usize)
    .unwrap_or(0);
  file.seek(SeekFrom::Start(offset)).map_err(|e| fs_err(&e, "read", path))?;
  let mut out = Vec::with_capacity(cap);
  file.take(length as u64).read_to_end(&mut out).map_err(|e| fs_err(&e, "read", path))?;
  Ok(out)
}

/// A bundled language asset's bytes, plain or from its `.zst` / `.gz` copy (miteiru-langdata, shared
/// with the headless language server's addon).
pub use miteiru_langdata::asset::read_asset;

/// Writes `data` so that at no moment can anyone but `mode` allows read it: a new file is made with
/// `mode` beside `path` and moved over it (an existing file's wider permissions never cover the new
/// text), and an append narrows the file before writing.
#[cfg(unix)]
pub fn write_bytes_with_mode(path: &str, data: &[u8], append: bool, mode: u32) -> Result<(), String> {
  use std::os::unix::fs::{OpenOptionsExt, PermissionsExt};
  use std::sync::atomic::{AtomicU64, Ordering};
  static NEXT_TEMP: AtomicU64 = AtomicU64::new(0);
  let permissions = || fs::Permissions::from_mode(mode);
  if append {
    let mut f = fs::OpenOptions::new()
      .create(true)
      .append(true)
      .mode(mode)
      .open(path)
      .map_err(|e| fs_err(&e, "open", path))?;
    f.set_permissions(permissions()).map_err(|e| fs_err(&e, "chmod", path))?;
    return f.write_all(data).map_err(|e| fs_err(&e, "write", path));
  }
  let temp = format!("{path}.{}-{}.tmp", std::process::id(), NEXT_TEMP.fetch_add(1, Ordering::Relaxed));
  let written = (|| {
    let mut f = fs::OpenOptions::new()
      .write(true)
      .create_new(true)
      .mode(mode)
      .open(&temp)
      .map_err(|e| fs_err(&e, "open", &temp))?;
    // The umask can only narrow `mode`; this makes it exact.
    f.set_permissions(permissions()).map_err(|e| fs_err(&e, "chmod", &temp))?;
    f.write_all(data).map_err(|e| fs_err(&e, "write", &temp))?;
    fs::rename(&temp, path).map_err(|e| fs_err(&e, "rename", path))
  })();
  if written.is_err() {
    let _ = fs::remove_file(&temp);
  }
  written
}

pub fn write_bytes(path: &str, data: &[u8], append: bool) -> Result<(), String> {
  if append {
    let mut f = fs::OpenOptions::new()
      .create(true)
      .append(true)
      .open(path)
      .map_err(|e| fs_err(&e, "open", path))?;
    f.write_all(data).map_err(|e| fs_err(&e, "write", path))
  } else {
    fs::write(path, data).map_err(|e| fs_err(&e, "open", path))
  }
}

pub fn stat(path: &str) -> Result<Option<Stat>, String> {
  let link = match fs::symlink_metadata(path) {
    Ok(m) => m,
    Err(e) if e.kind() == std::io::ErrorKind::NotFound => return Ok(None),
    Err(e) => return Err(fs_err(&e, "stat", path)),
  };
  let is_symlink = link.file_type().is_symlink();
  // Follow the link for everything but the flag; a dangling link falls back to the link itself.
  let m = if is_symlink { fs::metadata(path).unwrap_or(link) } else { link };
  let mtime = ms(m.modified()).unwrap_or(0.0);
  Ok(Some(Stat {
    is_file: m.is_file(),
    is_directory: m.is_dir(),
    is_symbolic_link: is_symlink,
    size: m.len(),
    mtime_ms: mtime,
    birthtime_ms: ms(m.created()).unwrap_or(mtime),
  }))
}

pub fn mkdir(path: &str, recursive: bool) -> Result<(), String> {
  let r = if recursive { fs::create_dir_all(path) } else { fs::create_dir(path) };
  r.map_err(|e| fs_err(&e, "mkdir", path))
}

pub fn readdir(path: &str) -> Result<Vec<DirEntry>, String> {
  let rd = fs::read_dir(path).map_err(|e| fs_err(&e, "scandir", path))?;
  let mut out = Vec::new();
  for entry in rd {
    let entry = entry.map_err(|e| fs_err(&e, "scandir", path))?;
    let mut ft = entry.file_type().map_err(|e| fs_err(&e, "scandir", path))?;
    if ft.is_symlink() {
      if let Ok(m) = fs::metadata(entry.path()) {
        ft = m.file_type();
      }
    }
    out.push(DirEntry {
      name: entry
        .file_name()
        .into_string()
        .unwrap_or_else(|os| os.to_string_lossy().into_owned()),
      is_file: ft.is_file(),
      is_directory: ft.is_dir(),
    });
  }
  Ok(out)
}

pub fn rm(path: &str, recursive: bool, force: bool) -> Result<(), String> {
  let meta = match fs::symlink_metadata(path) {
    Ok(m) => m,
    Err(e) if e.kind() == std::io::ErrorKind::NotFound && force => return Ok(()),
    Err(e) => return Err(fs_err(&e, "rm", path)),
  };
  let r = if meta.is_dir() {
    if !recursive {
      return Err(format!("EISDIR: {}, rm '{path}'", code_text("EISDIR")));
    }
    fs::remove_dir_all(path)
  } else {
    // Directory symlinks on Windows need remove_dir.
    fs::remove_file(path).or_else(|e| {
      if meta.file_type().is_symlink() {
        fs::remove_dir(path)
      } else {
        Err(e)
      }
    })
  };
  match r {
    Err(e) if e.kind() == std::io::ErrorKind::NotFound && force => Ok(()),
    r => r.map_err(|e| fs_err(&e, "rm", path)),
  }
}

pub fn rename(from: &str, to: &str) -> Result<(), String> {
  fs::rename(from, to).map_err(|e| fs_err(&e, "rename", from))
}

pub fn copy(from: &str, to: &str) -> Result<(), String> {
  fs::copy(from, to).map(|_| ()).map_err(|e| fs_err(&e, "copyfile", from))
}

pub fn mkdtemp(prefix: &str) -> Result<String, String> {
  use std::sync::atomic::{AtomicU64, Ordering};
  static COUNTER: AtomicU64 = AtomicU64::new(0);
  const CHARS: &[u8] = b"abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789";
  let mut path = String::with_capacity(prefix.len() + 6);
  path.push_str(prefix);
  for _ in 0..64 {
    let nanos = SystemTime::now()
      .duration_since(SystemTime::UNIX_EPOCH)
      .map(|d| d.as_nanos() as u64)
      .unwrap_or(0);
    let mut x = nanos
      ^ (u64::from(std::process::id()) << 32)
      ^ COUNTER.fetch_add(1, Ordering::Relaxed).wrapping_mul(0x9E37_79B9_7F4A_7C15);
    x |= 1;
    path.truncate(prefix.len());
    for _ in 0..6 {
      x ^= x << 13;
      x ^= x >> 7;
      x ^= x << 17;
      path.push(CHARS[(x % CHARS.len() as u64) as usize] as char);
    }
    match fs::create_dir(&path) {
      Ok(()) => return Ok(path),
      Err(e) if e.kind() == std::io::ErrorKind::AlreadyExists => continue,
      Err(e) => return Err(fs_err(&e, "mkdtemp", &format!("{prefix}XXXXXX"))),
    }
  }
  Err(format!("EEXIST: {}, mkdtemp '{prefix}XXXXXX'", code_text("EEXIST")))
}

pub fn percent_decode(s: &str) -> String {
  let b = s.as_bytes();
  if !b.contains(&b'%') {
    return s.to_owned();
  }
  let mut out = Vec::with_capacity(b.len());
  let mut i = 0;
  while i < b.len() {
    if b[i] == b'%' && i + 2 < b.len() {
      if let Some(v) = s.get(i + 1..i + 3).and_then(|h| u8::from_str_radix(h, 16).ok()) {
        out.push(v);
        i += 3;
        continue;
      }
    }
    out.push(b[i]);
    i += 1;
  }
  String::from_utf8(out).unwrap_or_else(|e| String::from_utf8_lossy(e.as_bytes()).into_owned())
}

async fn run_blocking<T, F>(f: F) -> Result<T, String>
where
  T: Send + 'static,
  F: FnOnce() -> Result<T, String> + Send + 'static,
{
  tauri::async_runtime::spawn_blocking(f)
    .await
    .map_err(|e| format!("EIO: i/o error, fs: {e}"))?
}

#[tauri::command]
pub async fn fs_read_text(path: String) -> Result<String, String> {
  run_blocking(move || read_text(&path)).await
}

#[tauri::command]
pub async fn fs_read_bytes(path: String) -> Result<tauri::ipc::Response, String> {
  run_blocking(move || read_bytes(&path)).await.map(tauri::ipc::Response::new)
}

#[tauri::command]
pub async fn fs_read_range(path: String, offset: u64, length: usize) -> Result<tauri::ipc::Response, String> {
  run_blocking(move || read_range(&path, offset, length)).await.map(tauri::ipc::Response::new)
}

/// A language asset's decompressed bytes (see read_asset).
#[tauri::command]
pub async fn fs_read_asset(path: String) -> Result<tauri::ipc::Response, String> {
  run_blocking(move || read_asset(&path)).await.map(tauri::ipc::Response::new)
}

/// `mode` (Node's writeFile option) sets the file's Unix permissions (write_bytes_with_mode). Unlike
/// Node, it applies to a file that already exists too, so a secret rewritten in place
/// (analyzer-server.json's token) doesn't keep the wider permissions an older version gave it.
/// Windows keeps the folder's per-user access.
#[tauri::command]
pub async fn fs_write_text(path: String, text: String, append: bool, mode: Option<u32>) -> Result<(), String> {
  run_blocking(move || {
    #[cfg(unix)]
    if let Some(mode) = mode {
      return write_bytes_with_mode(&path, text.as_bytes(), append, mode);
    }
    #[cfg(not(unix))]
    let _ = mode;
    write_bytes(&path, text.as_bytes(), append)
  })
  .await
}

#[tauri::command]
pub async fn fs_write_bytes(request: tauri::ipc::Request<'_>) -> Result<(), String> {
  let data = super::raw_body(request.body(), "write")?;
  let path = request
    .headers()
    .get("x-path")
    .and_then(|v| v.to_str().ok())
    .map(percent_decode)
    .ok_or_else(|| "EINVAL: invalid argument, write: missing x-path header".to_string())?;
  let append = request
    .headers()
    .get("x-append")
    .and_then(|v| v.to_str().ok())
    .is_some_and(|v| v == "1");
  // `request.body()` borrows from `Request<'_>`, so writing inline avoids cloning the payload into `spawn_blocking`.
  write_bytes(&path, &data, append)
}

#[tauri::command]
pub async fn fs_stat(path: String) -> Result<Option<Stat>, String> {
  run_blocking(move || stat(&path)).await
}

#[tauri::command]
pub async fn fs_mkdir(path: String, recursive: bool) -> Result<(), String> {
  run_blocking(move || mkdir(&path, recursive)).await
}

#[tauri::command]
pub async fn fs_readdir(path: String) -> Result<Vec<DirEntry>, String> {
  run_blocking(move || readdir(&path)).await
}

#[tauri::command]
pub async fn fs_rm(path: String, recursive: bool, force: bool) -> Result<(), String> {
  run_blocking(move || rm(&path, recursive, force)).await
}

#[tauri::command]
pub async fn fs_rename(from: String, to: String) -> Result<(), String> {
  run_blocking(move || rename(&from, &to)).await
}

#[tauri::command]
pub async fn fs_copy(from: String, to: String) -> Result<(), String> {
  run_blocking(move || copy(&from, &to)).await
}

#[tauri::command]
pub async fn fs_mkdtemp(prefix: String) -> Result<String, String> {
  run_blocking(move || mkdtemp(&prefix)).await
}

#[cfg(test)]
pub mod tests {
  use super::*;
  use std::path::Path;

  pub fn tmp(name: &str) -> std::path::PathBuf {
    let p = std::env::temp_dir().join(format!("miteiru-test-{}-{name}", std::process::id()));
    let _ = fs::remove_dir_all(&p);
    fs::create_dir_all(&p).unwrap();
    p
  }

  #[test]
  fn missing_file_is_enoent() {
    let d = tmp("fs-enoent");
    let p = d.join("nope.txt").to_string_lossy().into_owned();
    let e = read_text(&p).unwrap_err();
    assert!(e.starts_with("ENOENT: no such file or directory, open '"), "{e}");
    assert_eq!(stat(&p).unwrap(), None);
    assert!(rm(&p, false, true).is_ok());
    assert!(rm(&p, false, false).unwrap_err().starts_with("ENOENT"));
  }

  #[test]
  fn read_range_middle_eof_missing_and_cap() {
    let d = tmp("fs-range");
    let f = d.join("r.bin").to_string_lossy().into_owned();
    write_bytes(&f, b"0123456789", false).unwrap();
    assert_eq!(read_range(&f, 3, 4).unwrap(), b"3456");
    assert_eq!(read_range(&f, 8, 100).unwrap(), b"89");
    assert_eq!(read_range(&f, 50, 4).unwrap(), b"");
    assert_eq!(read_range(&f, 0, 0).unwrap(), b"");
    let missing = d.join("nope.bin").to_string_lossy().into_owned();
    let e = read_range(&missing, 0, 1).unwrap_err();
    assert!(e.starts_with("ENOENT: no such file or directory, open '"), "{e}");
    let e = read_range(&f, 0, MAX_RANGE + 1).unwrap_err();
    assert!(e.starts_with("EINVAL: invalid argument, read: "), "{e}");
    assert_eq!(read_range(&f, 0, MAX_RANGE).unwrap().len(), 10);
  }

  #[test]
  fn read_asset_prefers_plain_then_zst_then_gz() {
    let d = tmp("fs-asset");
    let base = d.join("a.txt").to_string_lossy().into_owned();
    let gz = {
      let mut e = flate2::write::GzEncoder::new(Vec::new(), flate2::Compression::default());
      e.write_all(b"from gz").unwrap();
      e.finish().unwrap()
    };
    let e = read_asset(&base).unwrap_err();
    assert!(e.starts_with("ENOENT: no such file or directory, open '"), "{e}");
    write_bytes(&format!("{base}.gz"), &gz, false).unwrap();
    assert_eq!(read_asset(&base).unwrap(), b"from gz");
    write_bytes(&format!("{base}.zst"), &zstd::encode_all(&b"from zst"[..], 3).unwrap(), false).unwrap();
    assert_eq!(read_asset(&base).unwrap(), b"from zst");
    write_bytes(&base, b"plain", false).unwrap();
    assert_eq!(read_asset(&base).unwrap(), b"plain");
    // A corrupt .zst is an error, not a silent fall back to the .gz.
    fs::remove_file(&base).unwrap();
    write_bytes(&format!("{base}.zst"), b"not zstd", false).unwrap();
    assert!(read_asset(&base).unwrap_err().starts_with("EINVAL"));
  }

  #[test]
  fn mkdir_exists_and_dir_errors() {
    let d = tmp("fs-mkdir");
    let sub = d.join("a/b").to_string_lossy().into_owned();
    mkdir(&sub, true).unwrap();
    mkdir(&sub, true).unwrap();
    assert!(mkdir(&sub, false).unwrap_err().starts_with("EEXIST"));
    let f = d.join("f.txt").to_string_lossy().into_owned();
    write_bytes(&f, b"x", false).unwrap();
    assert!(readdir(&f).is_err());
    let a = d.join("a").to_string_lossy().into_owned();
    assert!(rm(&a, false, false).unwrap_err().starts_with("EISDIR"));
    rm(&a, true, false).unwrap();
  }

  #[test]
  fn write_append_stat_readdir_temp() {
    let d = tmp("fs-rw");
    let f = d.join("f.txt").to_string_lossy().into_owned();
    write_bytes(&f, "こんにちは".as_bytes(), false).unwrap();
    write_bytes(&f, b"!", true).unwrap();
    assert_eq!(read_text(&f).unwrap(), "こんにちは!");
    let s = stat(&f).unwrap().unwrap();
    assert!(s.is_file && !s.is_directory && s.size == 16 && s.mtime_ms > 0.0);
    let names: Vec<_> = readdir(d.to_str().unwrap()).unwrap().into_iter().map(|e| e.name).collect();
    assert_eq!(names, vec!["f.txt"]);
    let t = mkdtemp(&format!("{}/pre-", d.to_str().unwrap())).unwrap();
    assert!(Path::new(&t).is_dir());
    assert_eq!(percent_decode("C%3A%5Cmy%20dir%5C%E3%81%82.txt"), "C:\\my dir\\あ.txt");
    assert_eq!(percent_decode("100%"), "100%");
    assert_eq!(percent_decode("plain/path.txt"), "plain/path.txt");
    assert_eq!(percent_decode("bad%FFutf8"), "bad\u{FFFD}utf8");
  }

  #[test]
  fn read_text_handles_valid_and_invalid_utf8() {
    let d = tmp("fs-utf8");
    let valid = d.join("valid.txt").to_string_lossy().into_owned();
    write_bytes(&valid, "日本語テスト".as_bytes(), false).unwrap();
    assert_eq!(read_text(&valid).unwrap(), "日本語テスト");
    let invalid = d.join("invalid.txt").to_string_lossy().into_owned();
    write_bytes(&invalid, b"ok\xFF\xFEend", false).unwrap();
    assert_eq!(read_text(&invalid).unwrap(), "ok\u{FFFD}\u{FFFD}end");
  }

  #[test]
  fn read_range_avoids_over_allocation_and_double_growth() {
    let d = tmp("fs-range-cap");
    let small = d.join("small.bin").to_string_lossy().into_owned();
    write_bytes(&small, b"0123456789", false).unwrap();
    let max_on_small = read_range(&small, 0, MAX_RANGE).unwrap();
    assert_eq!(max_on_small, b"0123456789");
    assert!(max_on_small.capacity() < 1024);

    let past_eof = read_range(&small, 100, MAX_RANGE).unwrap();
    assert!(past_eof.is_empty());
    assert_eq!(past_eof.capacity(), 0);

    let past_eof_small = read_range(&small, 100, 1024).unwrap();
    assert!(past_eof_small.is_empty());
    assert_eq!(past_eof_small.capacity(), 0);

    // Large (> SMALL_RANGE) exact-length, middle, and tail reads stay tightly sized (no 2x growth).
    let payload: Vec<u8> = (0..128 * 1024usize).map(|i| (i % 251) as u8).collect();
    let big = d.join("big.bin").to_string_lossy().into_owned();
    write_bytes(&big, &payload, false).unwrap();

    let exact = read_range(&big, 0, 64 * 1024).unwrap();
    assert_eq!(exact, &payload[..64 * 1024]);
    assert!(exact.capacity() < 65 * 1024);

    let mid = read_range(&big, 12_345, 32 * 1024).unwrap();
    assert_eq!(mid, &payload[12_345..12_345 + 32 * 1024]);
    assert!(mid.capacity() < 33 * 1024);

    let tail = read_range(&big, 120 * 1024, 64 * 1024).unwrap();
    assert_eq!(tail, &payload[120 * 1024..]);
    assert!(tail.capacity() < 9 * 1024);

    let small_exact = read_range(&big, 100, 4096).unwrap();
    assert_eq!(small_exact, &payload[100..4196]);
    assert_eq!(small_exact.capacity(), 4096);
  }

  #[test]
  fn async_commands_run_through_blocking_pool() {
    let d = tmp("fs-async");
    let f = d.join("a.txt").to_string_lossy().into_owned();
    let f2 = d.join("b.txt").to_string_lossy().into_owned();
    tauri::async_runtime::block_on(async {
      fs_write_text(f.clone(), "hello".into(), false, None).await.unwrap();
      fs_write_text(f.clone(), " world".into(), true, None).await.unwrap();
      assert_eq!(fs_read_text(f.clone()).await.unwrap(), "hello world");
      fs_copy(f.clone(), f2.clone()).await.unwrap();
      let st = fs_stat(f2.clone()).await.unwrap().unwrap();
      assert_eq!(st.size, 11);
      let entries = fs_readdir(d.to_string_lossy().into_owned()).await.unwrap();
      assert_eq!(entries.len(), 2);
      fs_rm(f2, false, false).await.unwrap();
      fs_rm(f, false, false).await.unwrap();
    });
  }

  #[cfg(unix)]
  #[test]
  fn a_write_with_a_mode_is_never_wider_than_the_mode() {
    use std::os::unix::fs::PermissionsExt;
    let d = tmp("fs-mode");
    let f = d.join("secret.json").to_string_lossy().into_owned();
    let mode_of = |p: &str| fs::metadata(p).unwrap().permissions().mode() & 0o777;
    // An older version's file, readable by everyone, is replaced by one only its owner reads.
    write_bytes(&f, b"old", false).unwrap();
    fs::set_permissions(&f, fs::Permissions::from_mode(0o644)).unwrap();
    write_bytes_with_mode(&f, b"{\"token\":1}", false, 0o600).unwrap();
    assert_eq!(mode_of(&f), 0o600);
    assert_eq!(read_text(&f).unwrap(), "{\"token\":1}");
    // An append narrows the file before adding to it.
    fs::set_permissions(&f, fs::Permissions::from_mode(0o644)).unwrap();
    write_bytes_with_mode(&f, b"!", true, 0o600).unwrap();
    assert_eq!(mode_of(&f), 0o600);
    assert_eq!(read_text(&f).unwrap(), "{\"token\":1}!");
    // No temporary file is left beside it.
    let names: Vec<_> = readdir(d.to_str().unwrap()).unwrap().into_iter().map(|e| e.name).collect();
    assert_eq!(names, vec!["secret.json"]);
  }
}
