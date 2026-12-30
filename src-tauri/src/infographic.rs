//! Study infographic media. Imported images are normalized into the current profile. Export
//! accepts a rendered PNG over binary IPC and only writes a newly encoded AVIF still image.
#[path = "infographic_files.rs"]
mod files;
#[cfg(test)]
#[path = "infographic_tests.rs"]
mod tests;
#[path = "infographic_web.rs"]
mod web;

use image::codecs::{
  jpeg::JpegDecoder,
  png::{PngDecoder, PngEncoder},
  webp::WebPDecoder,
};
use image::{DynamicImage, ImageDecoder, ImageEncoder, ImageFormat, Limits};
use rgb::FromSlice;
use serde::Serialize;
use sha2::{Digest, Sha256};
use std::io::Cursor;
use std::path::{Path, PathBuf};
use tauri::ipc::{InvokeBody, Request, Response};
use tauri_plugin_dialog::{DialogExt, MessageDialogButtons};
use tokio::sync::Semaphore;

type SourceResult<T> = Result<T, String>;
const MAX_IMPORT_BYTES: usize = 12 * 1024 * 1024;
const MAX_IMAGE_EDGE: u32 = 8192;
const MAX_IMAGE_PIXELS: u64 = 16_000_000;
const CACHE_EDGE: u32 = 2880;
const MAX_CACHE_BYTES: usize = 34 * 1024 * 1024;
const MAX_CANVAS_BYTES: usize = 96 * 1024 * 1024;
const INVALID_IMAGE: &str = "Choose a valid, non-animated PNG, JPEG or WebP image.";
const TOO_LARGE: &str = "Choose an image up to 12 MiB, 8192 pixels per edge and 16 megapixels.";
const INVALID_CANVAS: &str = "Use a PNG canvas up to 1440 × 16000 pixels.";
const INVALID_DRAFT: &str = "Invalid infographic draft or revision.";
const BUSY: &str = "An infographic export is already in progress.";

// Bound memory use and avoid overlapping native approval dialogs from batch imports.
static IMPORT: Semaphore = Semaphore::const_new(1);
static EXPORT: Semaphore = Semaphore::const_new(1);

#[derive(Serialize)]
pub struct ImportedImage {
  id: String,
  width: u32,
  height: u32,
}

#[derive(Serialize)]
pub struct Export {
  path: String,
  width: u32,
  height: u32,
  bytes: usize,
}

async fn blocking<T: Send + 'static>(
  task: impl FnOnce() -> SourceResult<T> + Send + 'static,
) -> SourceResult<T> {
  tauri::async_runtime::spawn_blocking(task).await.map_err(|_| "Could not process the infographic image.")?
}

fn profile() -> SourceResult<PathBuf> {
  std::path::absolute(crate::sys::info::user_data_dir()).map_err(|_| "Invalid profile directory.".into())
}

#[tauri::command]
pub async fn infographic_import_directory() -> SourceResult<String> {
  blocking(|| Ok(files::imports(&profile()?)?.to_string_lossy().into_owned())).await
}

enum Source {
  Local(PathBuf),
  Web(reqwest::Url),
}

/// Approval happens before DNS resolution, metadata checks or opening a local path.
fn authorize(profile: &Path, source: &str, approve: impl FnOnce(String) -> bool) -> SourceResult<Source> {
  if source.is_empty()
    || source.len() > 4096
    || source
      .chars()
      .any(|c| c.is_control() || matches!(c, '\u{2028}'..='\u{202e}' | '\u{2066}'..='\u{2069}'))
  {
    return Err("Invalid image source.".into());
  }
  let (input, message) = if source.get(..8).is_some_and(|s| s.eq_ignore_ascii_case("https://")) {
    let url = web::parse(source)?;
    let origin = url.origin().ascii_serialization();
    let message = format!(
      "Download an image from {origin} for this infographic?\n\n\
       The site will receive your IP address and the requested URL. Miteiru will store a local copy."
    );
    (Source::Web(url), message)
  } else {
    let path = PathBuf::from(source);
    if files::staged(profile, &path)? {
      return Ok(Source::Local(path));
    }
    let message = format!("Read this image and store a copy for this infographic?\n\n{source}");
    (Source::Local(path), message)
  };
  if !approve(message) {
    return Err("Image import was denied.".into());
  }
  Ok(input)
}

#[tauri::command]
pub async fn infographic_import_image(
  window: tauri::WebviewWindow,
  source: String,
) -> SourceResult<ImportedImage> {
  let _permit = IMPORT.acquire().await.map_err(|_| "Image import unavailable.")?;
  let input = blocking(move || {
    authorize(&profile()?, &source, |message| {
      window
        .dialog()
        .message(message)
        .title("Miteiru · Import infographic image")
        .parent(&window)
        .buttons(MessageDialogButtons::YesNo)
        .blocking_show()
    })
  })
  .await?;
  let bytes = match input {
    Source::Local(path) => blocking(move || files::read(&path, MAX_IMPORT_BYTES)).await?,
    Source::Web(url) => web::download(url).await?,
  };
  blocking(move || normalize(&profile()?, &bytes)).await
}

fn limits(width: u32, height: u32) -> Limits {
  let mut limits = Limits::default();
  limits.max_image_width = Some(width);
  limits.max_image_height = Some(height);
  limits.max_alloc = Some(128 * 1024 * 1024);
  limits
}

fn still_png(data: &[u8], limits: Limits) -> SourceResult<PngDecoder<Cursor<&[u8]>>> {
  let decoder = PngDecoder::with_limits(Cursor::new(data), limits).map_err(|_| INVALID_IMAGE)?;
  if decoder.is_apng().map_err(|_| INVALID_IMAGE)? {
    return Err(INVALID_IMAGE.into());
  }
  Ok(decoder)
}

// The WebP decoder may allocate EXIF from the RIFF chunk length, and decode a lossy frame
// before comparing its dimensions to the outer VP8X canvas. Bound both before decoding.
fn bounded_webp(data: &[u8]) -> SourceResult<&[u8]> {
  fn chunk_len(header: &[u8]) -> SourceResult<usize> {
    let bytes = header.get(4..8).ok_or(INVALID_IMAGE)?.try_into().map_err(|_| INVALID_IMAGE)?;
    Ok(u32::from_le_bytes(bytes) as usize)
  }
  let riff = data.get(..chunk_len(data)?.saturating_add(8)).ok_or(INVALID_IMAGE)?;
  let mut chunks = riff.get(12..).ok_or(INVALID_IMAGE)?;
  while let Some(header) = chunks.get(..8) {
    let size = chunk_len(header)?;
    let body = chunks[8..].get(..size).ok_or(INVALID_IMAGE)?;
    match &header[..4] {
      b"ANIM" | b"ANMF" => return Err(INVALID_IMAGE.into()),
      b"VP8 " => {
        let dims = body.get(6..10).ok_or(INVALID_IMAGE)?;
        let w = u16::from_le_bytes([dims[0], dims[1]]) & 0x3fff;
        let h = u16::from_le_bytes([dims[2], dims[3]]) & 0x3fff;
        check_import_size(w.into(), h.into())?;
      }
      _ => {}
    }
    chunks = chunks.get(8 + size + (size & 1)..).ok_or(INVALID_IMAGE)?;
  }
  Ok(riff)
}

fn check_import_size(width: u32, height: u32) -> SourceResult<()> {
  if width == 0
    || height == 0
    || width.max(height) > MAX_IMAGE_EDGE
    || u64::from(width) * u64::from(height) > MAX_IMAGE_PIXELS
  {
    return Err(TOO_LARGE.into());
  }
  Ok(())
}

fn decode(data: &[u8]) -> SourceResult<DynamicImage> {
  if data.len() > MAX_IMPORT_BYTES {
    return Err(TOO_LARGE.into());
  }
  let limits = limits(MAX_IMAGE_EDGE, MAX_IMAGE_EDGE);
  let mut decoder: Box<dyn ImageDecoder + '_> = match image::guess_format(data) {
    Ok(ImageFormat::Png) => Box::new(still_png(data, limits.clone())?),
    Ok(ImageFormat::Jpeg) => Box::new(JpegDecoder::new(Cursor::new(data)).map_err(|_| INVALID_IMAGE)?),
    Ok(ImageFormat::WebP) => {
      let webp = WebPDecoder::new(Cursor::new(bounded_webp(data)?)).map_err(|_| INVALID_IMAGE)?;
      if webp.has_animation() {
        return Err(INVALID_IMAGE.into());
      }
      Box::new(webp)
    }
    _ => return Err(INVALID_IMAGE.into()),
  };
  let (width, height) = decoder.dimensions();
  check_import_size(width, height)?;
  decoder.set_limits(limits).map_err(|_| TOO_LARGE)?;
  let orientation = decoder.orientation().map_err(|_| INVALID_IMAGE)?;
  let mut image = DynamicImage::from_decoder(decoder).map_err(|_| INVALID_IMAGE)?;
  image.apply_orientation(orientation);
  if width.max(height) > CACHE_EDGE {
    image = image.resize(CACHE_EDGE, CACHE_EDGE, image::imageops::FilterType::Triangle);
  }
  Ok(image)
}

// Content IDs let repeated attachments share one sanitized copy and detect modified cache files.
fn image_id(png: &[u8]) -> String {
  format!("{:x}", Sha256::digest(png))[..32].to_owned()
}

fn normalize(profile: &Path, data: &[u8]) -> SourceResult<ImportedImage> {
  let image = decode(data)?.into_rgba8();
  let (width, height) = image.dimensions();
  let mut png = Vec::new();
  PngEncoder::new(&mut png)
    .write_image(&image, width, height, image::ExtendedColorType::Rgba8)
    .map_err(|_| "Could not normalize the image.")?;
  let id = image_id(&png);
  let path = profile.join(files::IMAGES).join(format!("{id}.png"));
  if let Err(e) = files::save(&path, &png) {
    if !files::read(&path, MAX_CACHE_BYTES).is_ok_and(|existing| existing == png) {
      return Err(e);
    }
  }
  Ok(ImportedImage { id, width, height })
}

fn cached_image(profile: &Path, id: &str) -> SourceResult<Vec<u8>> {
  if id.len() != 32 || !id.bytes().all(|b| matches!(b, b'0'..=b'9' | b'a'..=b'f')) {
    return Err("Invalid infographic image ID.".into());
  }
  let path = profile.join(files::IMAGES).join(format!("{id}.png"));
  let png = files::read(&path, MAX_CACHE_BYTES)?;
  if image_id(&png) != id || image::guess_format(&png).ok() != Some(ImageFormat::Png) {
    return Err("The infographic image has changed.".into());
  }
  Ok(png)
}

#[tauri::command]
pub async fn infographic_read_image(id: String) -> SourceResult<Response> {
  blocking(move || cached_image(&profile()?, &id).map(Response::new)).await
}

fn validate_draft(id: &str, revision: &str) -> SourceResult<u64> {
  if !(1..=64).contains(&id.len())
    || !id.bytes().all(|c| c.is_ascii_alphanumeric() || matches!(c, b'-' | b'_'))
    || !revision.bytes().all(|c| c.is_ascii_digit())
  {
    return Err(INVALID_DRAFT.into());
  }
  revision.parse::<u64>().ok().filter(|&r| r <= 9_007_199_254_740_991).ok_or_else(|| INVALID_DRAFT.into())
}

fn export(profile: &Path, id: &str, revision: u64, png: &[u8]) -> SourceResult<Export> {
  let decoder = still_png(png, limits(1440, 16000)).map_err(|_| INVALID_CANVAS)?;
  let (width, height) = decoder.dimensions();
  if width == 0
    || height == 0
    || !matches!(decoder.color_type(), image::ColorType::Rgb8 | image::ColorType::Rgba8)
  {
    return Err(INVALID_CANVAS.into());
  }
  let pixels = DynamicImage::from_decoder(decoder).map_err(|_| INVALID_CANVAS)?.into_rgba8();
  // Full-resolution chroma keeps small colored text legible. Reuse the decoded RGBA buffer.
  let threads = std::thread::available_parallelism().map_or(1, |n| n.get().min(8));
  let encoded = ravif::Encoder::new()
    .with_quality(90.)
    .with_alpha_quality(95.)
    .with_speed(10)
    .with_bit_depth(ravif::BitDepth::Eight)
    .with_alpha_color_mode(ravif::AlphaColorMode::UnassociatedDirty)
    .with_num_threads(Some(threads))
    .encode_rgba(ravif::Img::new(pixels.as_rgba(), width as usize, height as usize))
    .map_err(|_| "Could not encode this infographic as AVIF.")?;
  let mut token = [0u8; 16];
  getrandom::fill(&mut token).map_err(|_| "Could not create a unique export name.")?;
  let unique = u128::from_le_bytes(token);
  let path = profile.join(files::EXPORTS).join(format!("Infographic-{id}-r{revision}-{unique:032x}.avif"));
  files::save(&path, &encoded.avif_file)?;
  Ok(Export { path: path.to_string_lossy().into_owned(), width, height, bytes: encoded.avif_file.len() })
}

#[tauri::command]
pub async fn infographic_export(request: Request<'_>) -> SourceResult<Export> {
  let _permit = EXPORT.try_acquire().map_err(|_| BUSY)?;
  let header = |key: &str| request.headers().get(key).and_then(|v| v.to_str().ok()).ok_or(INVALID_DRAFT);
  let id = header("x-draft-id")?.to_owned();
  let revision = validate_draft(&id, header("x-revision")?)?;
  let png = match request.body() {
    InvokeBody::Raw(bytes) if bytes.len() <= MAX_CANVAS_BYTES => bytes.clone(),
    _ => return Err(INVALID_CANVAS.into()),
  };
  blocking(move || export(&profile()?, &id, revision, &png)).await
}
