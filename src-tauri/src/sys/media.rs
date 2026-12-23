//! Common track and subtitle contract. Keep the existing Tauri command names for older clients.
use super::{fs_err, mkv, mp4};
use serde::Serialize;
use std::fs::{File, OpenOptions};
use std::io::{self, BufWriter, Read, Write};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU64, Ordering};

#[derive(Serialize, Debug, PartialEq, Clone)]
#[serde(rename_all = "camelCase")]
pub struct MediaTrack {
  pub index: usize,
  #[serde(rename = "type")]
  pub kind: &'static str,
  pub codec: String,
  #[serde(skip_serializing_if = "Option::is_none")]
  pub language: Option<String>,
  #[serde(skip_serializing_if = "Option::is_none")]
  pub title: Option<String>,
  pub default: bool,
}

#[derive(Serialize, Debug, Default, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct MediaInfo {
  pub duration: f64,
  pub audio_tracks: Vec<MediaTrack>,
  pub subtitle_tracks: Vec<MediaTrack>,
  pub video_tracks: Vec<MediaTrack>,
}

/// Format directly into the file buffer without allocating a string per timestamp.
pub(super) enum Timestamp {
  Srt(i64),
  Vtt(i64),
  Ass(i64),
}

impl std::fmt::Display for Timestamp {
  fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
    let ms = match *self {
      Self::Srt(v) | Self::Vtt(v) | Self::Ass(v) => v.max(0),
    };
    let (h, m, s, frac) = (ms / 3_600_000, ms / 60_000 % 60, ms / 1000 % 60, ms % 1000);
    match self {
      Self::Srt(_) => write!(f, "{h:02}:{m:02}:{s:02},{frac:03}"),
      Self::Vtt(_) => write!(f, "{h:02}:{m:02}:{s:02}.{frac:03}"),
      Self::Ass(_) => write!(f, "{h}:{m:02}:{s:02}.{:02}", frac / 10),
    }
  }
}

/// A unique, exclusively created file. The worker only cleans up paths with this prefix.
pub(super) fn write_temp(
  index: usize,
  ext: &str,
  write: impl FnOnce(&mut BufWriter<File>) -> io::Result<()>,
) -> io::Result<PathBuf> {
  static SEQUENCE: AtomicU64 = AtomicU64::new(0);
  let id = std::process::id();
  let time = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).unwrap_or_default().as_nanos();
  let sequence = SEQUENCE.fetch_add(1, Ordering::Relaxed);
  let out = std::env::temp_dir().join(format!("miteiru_subtitle_{id}_{time}_{sequence}_{index}.{ext}"));
  let mut opts = OpenOptions::new();
  opts.create_new(true).write(true);
  #[cfg(unix)]
  {
    use std::os::unix::fs::OpenOptionsExt;
    opts.mode(0o600);
  }
  let mut writer = BufWriter::new(opts.open(&out)?);
  let result = write(&mut writer).and_then(|()| writer.flush());
  drop(writer);
  if let Err(error) = result {
    let _ = std::fs::remove_file(&out);
    return Err(error);
  }
  Ok(out)
}

enum Container {
  Matroska(File),
  Mp4(File),
  Other,
}

fn open(path: &Path) -> Result<Container, String> {
  let mut file = File::open(path).map_err(|e| fs_err(&e, "open", &path.to_string_lossy()))?;
  let mut magic = [0u8; 8];
  if let Err(error) = file.read_exact(&mut magic) {
    if error.kind() == io::ErrorKind::UnexpectedEof {
      return Ok(Container::Other);
    }
    return Err(fs_err(&error, "read", &path.to_string_lossy()));
  }
  // Both readers start with an absolute seek. An extension alone never selects a decoder.
  if magic[..4] == [0x1a, 0x45, 0xdf, 0xa3] {
    Ok(Container::Matroska(file))
  } else if matches!(&magic[4..], b"ftyp" | b"moov" | b"wide" | b"free" | b"mdat" | b"skip") {
    Ok(Container::Mp4(file))
  } else {
    Ok(Container::Other)
  }
}

pub(super) fn tracks(path: &Path) -> Result<Option<MediaInfo>, String> {
  match open(path)? {
    Container::Matroska(f) => mkv::tracks(f),
    Container::Mp4(f) => mp4::tracks(f).map(Some).map_err(|e| e.to_string()),
    Container::Other => Ok(None),
  }
}

pub(super) fn extract_subtitle(path: &Path, index: usize) -> Result<Option<PathBuf>, String> {
  match open(path)? {
    Container::Matroska(f) => mkv::extract_subtitle(f, index).map(Some),
    Container::Mp4(f) => mp4::extract_subtitle(f, index).map_err(|e| e.to_string()),
    Container::Other => Ok(None),
  }
}

#[tauri::command]
pub async fn mkv_tracks(path: String) -> Result<Option<MediaInfo>, String> {
  tauri::async_runtime::spawn_blocking(move || tracks(Path::new(&path)))
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn mkv_extract_subtitle(path: String, index: usize) -> Result<Option<String>, String> {
  tauri::async_runtime::spawn_blocking(move || extract_subtitle(Path::new(&path), index))
    .await
    .map_err(|e| e.to_string())?
    .map(|p| p.map(|v| v.to_string_lossy().into_owned()))
}

/// Original ASS only. Keep binary fonts in memory and off the JSON serialization path.
#[tauri::command]
pub async fn mkv_extract_fonts(path: String) -> Result<tauri::ipc::Response, String> {
  tauri::async_runtime::spawn_blocking(move || match open(Path::new(&path))? {
    Container::Matroska(f) => mkv::extract_fonts(f),
    _ => Ok(Vec::new()),
  })
  .await
  .map_err(|e| e.to_string())?
  .map(tauri::ipc::Response::new)
}
