use super::*;
use std::fs;

fn scratch() -> tempfile::TempDir {
  let base = std::env::var_os("MITEIRU_USER_DATA_DIR")
    .filter(|p| !p.is_empty())
    .map(PathBuf::from)
    .unwrap_or_else(std::env::temp_dir);
  fs::create_dir_all(&base).unwrap();
  #[cfg(unix)]
  let base = fs::canonicalize(base).unwrap();
  tempfile::Builder::new().prefix("infographic-").tempdir_in(base).unwrap()
}

fn sample(format: ImageFormat, width: u32, height: u32) -> Vec<u8> {
  let image = image::RgbImage::from_fn(width, height, |x, y| {
    if y % 100 < 6 && x % 31 < 16 {
      image::Rgb([24, 61, 128])
    } else {
      image::Rgb([255, 248, 239])
    }
  });
  let mut output = Cursor::new(Vec::new());
  image.write_to(&mut output, format).unwrap();
  output.into_inner()
}

#[test]
fn approval_precedes_io_and_hides_url_secrets() {
  let root = scratch();
  let profile = root.path().join("profile");
  let external = root.path().join("outside.png");
  let path = external.to_str().unwrap();
  assert!(authorize(&profile, path, |message| {
    assert!(message.contains(path));
    false
  })
  .is_err());
  assert!(matches!(authorize(&profile, path, |_| true), Ok(Source::Local(p)) if p == external));
  let url = "https://images.example.org/photo?token=redacted#id";
  let result = authorize(&profile, url, |message| {
    assert!(message.contains("https://images.example.org"));
    assert!(!message.contains("redacted"));
    false
  });
  assert_eq!(result.err().unwrap(), "Image import was denied.");
  for invalid in [
    "images/photo.png",
    "file:///c:/photo.png",
    "data:image/png;base64,abc",
    "http://host/a",
    "https://user:pw@host.example.org/photo",
    "https://localhost/photo",
    "https://127.0.0.1/image",
  ] {
    assert!(authorize(&profile, invalid, |_| panic!("unexpected prompt")).is_err());
  }
  for bad in
    ["../secret.png", ".hidden.jpg", "movie.gif", "code.svg", "photo.jpg.exe", "a\nb.png", "x\u{202e}.png"]
  {
    let path = profile.join(files::IMPORTS).join(bad);
    assert!(authorize(&profile, path.to_str().unwrap(), |_| panic!("unexpected prompt")).is_err());
  }
}

#[cfg(windows)]
#[test]
fn rejects_windows_devices_network_paths_streams_and_aliases() {
  let root = scratch();
  for path in [
    r"\\server\share\photo.png",
    r"\\?\C:\photo.png",
    r"\\.\C:\photo.png",
    r"\\?\UNC\server\share\a.webp",
    r"C:foo.png",
    r"\photo.png",
    r"C:\NUL.png",
    r"C:\com1.png",
    r"C:\LPT¹.jpg",
    r"C:\PRN .png",
    r"C:\file.txt:secret.png",
    r"C:\.ssh\secret.png",
    r"C:\foo. \photo.png",
    r"C:\..\photo.png",
  ] {
    assert!(authorize(root.path(), path, |_| panic!("unexpected prompt for {path}")).is_err());
  }
}

#[test]
fn staging_is_profile_specific_and_link_free() {
  let root = scratch();
  let profile = root.path().join("profile");
  let first = files::imports(&profile).unwrap();
  let path = first.join("photo.png");
  let bytes = sample(ImageFormat::Png, 100, 70);
  fs::write(&path, &bytes).unwrap();
  let source = authorize(&profile, path.to_str().unwrap(), |_| panic!("unexpected prompt")).unwrap();
  assert!(matches!(source, Source::Local(p) if p == path));
  assert!(authorize(&root.path().join("other"), path.to_str().unwrap(), |_| false).is_err());
  assert_eq!(files::read(&path, MAX_IMPORT_BYTES).unwrap(), bytes);
  assert!(files::read(&path, bytes.len() - 1).is_err());
  let link = first.join("hard.png");
  fs::hard_link(&path, &link).unwrap();
  assert!(files::read(&link, MAX_IMPORT_BYTES).is_err());
  let dir_link = root.path().join("linked");
  #[cfg(windows)]
  let linked = std::os::windows::fs::symlink_dir(&first, &dir_link);
  #[cfg(unix)]
  let linked = std::os::unix::fs::symlink(&first, &dir_link);
  // Some Windows accounts cannot create symbolic links.
  if linked.is_ok() {
    assert!(files::save(&dir_link.join("out.avif"), &bytes).is_err());
    assert!(!first.join("out.avif").exists());
  }
}

#[test]
fn normalizes_raster_inputs_and_strips_extra_content() {
  let root = scratch();
  for format in [ImageFormat::Png, ImageFormat::Jpeg, ImageFormat::WebP] {
    let mut input = sample(format, 61, 79);
    input.extend_from_slice(b"<script>private-metadata</script>");
    let item = normalize(root.path(), &input).unwrap();
    assert_eq!((item.width, item.height), (61, 79));
    assert_eq!(item.id.len(), 32);
    let png = cached_image(root.path(), &item.id).unwrap();
    assert_eq!(image::guess_format(&png).unwrap(), ImageFormat::Png);
    assert!(!String::from_utf8_lossy(&png).contains("private-metadata"));
    assert_eq!(normalize(root.path(), &input).unwrap().id, item.id);
    assert!(cached_image(&root.path().join("different"), &item.id).is_err());
  }
  let item = normalize(root.path(), &sample(ImageFormat::Png, CACHE_EDGE * 2, 12)).unwrap();
  assert_eq!((item.width, item.height), (CACHE_EDGE, 6));
  let path = root.path().join(files::IMAGES).join(format!("{}.png", item.id));
  fs::write(&path, b"tampered").unwrap();
  assert!(cached_image(root.path(), &item.id).is_err());
  for bad in ["", "../private", "0000000000000000000000000000000Z", "112233"] {
    assert!(cached_image(root.path(), bad).is_err());
  }
}

#[test]
fn rejects_unsafe_or_oversized_content() {
  for data in [b"<svg><script/></svg>".as_slice(), b"GIF89a", b"not an image", b"\x89PNG\r\n\x1a\n"] {
    assert!(decode(data).is_err());
  }
  let mut animated = Vec::new();
  {
    let mut enc = png::Encoder::new(&mut animated, 1, 1);
    enc.set_animated(2, 0).unwrap();
    let mut writer = enc.write_header().unwrap();
    writer.write_image_data(&[255]).unwrap();
    writer.write_image_data(&[128]).unwrap();
  }
  assert!(decode(&animated).is_err());
  assert!(decode(&vec![0; MAX_IMPORT_BYTES + 1]).is_err());
  assert!(decode(&sample(ImageFormat::Png, MAX_IMAGE_EDGE + 1, 1)).is_err());
  assert!(decode(&sample(ImageFormat::Jpeg, 1, MAX_IMAGE_EDGE + 1)).is_err());
  assert!(check_import_size(4001, 4000).is_err());
  assert!(check_import_size(4000, 4000).is_ok());
  assert!(bounded_webp(b"RIFF\x0c\0\0\0WEBPEXIF\xff\xff\xff\xff").is_err());
  assert!(bounded_webp(b"RIFF\x0c\0\0\0WEBPANIM\0\0\0\0").is_err());
  assert!(bounded_webp(b"RIFF\x16\0\0\0WEBPVP8 \x0a\0\0\0\0\0\0\0\0\0\xff\x3f\xff\x3f").is_err());
}

#[test]
fn export_validation_and_no_overwrite() {
  for bad in ["", "a..b", "d/e", "d\\e", "draft.avif", &"a".repeat(65)] {
    assert!(validate_draft(bad, "1").is_err());
  }
  for bad in ["", "-1", "+1", "1.0", "9007199254740992"] {
    assert!(validate_draft("draft", bad).is_err());
  }
  assert_eq!(validate_draft("study-A_1", "0").unwrap(), 0);
  let root = scratch();
  for (format, w, h) in
    [(ImageFormat::Png, 1441, 6), (ImageFormat::Png, 6, 16001), (ImageFormat::Jpeg, 10, 20)]
  {
    assert!(export(root.path(), &sample(format, w, h)).is_err());
  }
  assert!(!root.path().join(files::EXPORTS).exists());
  let path = root.path().join(files::EXPORTS).join("same.avif");
  files::save(&path, b"first").unwrap();
  assert!(files::save(&path, b"second").is_err());
  assert_eq!(fs::read(&path).unwrap(), b"first");
}

fn assert_avif(root: &Path, result: &Export, w: u32, h: u32) {
  let path = Path::new(&result.path);
  assert_eq!(path.parent().unwrap(), root.join(files::EXPORTS));
  assert_eq!(path.extension().unwrap(), "avif");
  let token = path.file_stem().unwrap().to_str().unwrap().strip_prefix("Infographic-").unwrap();
  assert_eq!(token.len(), 32);
  assert!(token.bytes().all(|b| matches!(b, b'0'..=b'9' | b'a'..=b'f')));
  assert_eq!((result.width, result.height), (w, h));
  let file = fs::read(path).unwrap();
  assert_eq!(file.len(), result.bytes);
  let avif = avif_parse::read_avif(&mut file.as_slice()).unwrap();
  let av1 = avif.primary_item_metadata().unwrap();
  assert!(av1.still_picture);
  assert_eq!(av1.max_frame_width.get(), w);
  assert_eq!(av1.max_frame_height.get(), h);
  assert_eq!(av1.bit_depth, 8);
  assert_eq!(av1.chroma_subsampling, (false, false));
  assert!(!av1.monochrome);
}

#[test]
fn repeated_exports_are_distinct_av1_stills() {
  let root = scratch();
  let png = sample(ImageFormat::Png, 137, 211);
  let a = export(root.path(), &png).unwrap();
  let b = export(root.path(), &png).unwrap();
  assert_ne!(a.path, b.path);
  assert_avif(root.path(), &a, 137, 211);
  assert_avif(root.path(), &b, 137, 211);
}

#[test]
fn rgba_canvas_keeps_alpha() {
  let root = scratch();
  let mut png = Vec::new();
  PngEncoder::new(&mut png).write_image(&[22, 60, 134, 127], 1, 1, image::ExtendedColorType::Rgba8).unwrap();
  let result = export(root.path(), &png).unwrap();
  assert_avif(root.path(), &result, 1, 1);
  let file = fs::read(result.path).unwrap();
  let avif = avif_parse::read_avif(&mut file.as_slice()).unwrap();
  assert!(avif.alpha_item_metadata().unwrap().is_some());
}

#[test]
#[ignore = "large canvas performance and memory check"]
fn maximum_size_export() {
  let root = scratch();
  let png = sample(ImageFormat::Png, 1440, 16000);
  let start = std::time::Instant::now();
  let result = export(root.path(), &png).unwrap();
  eprintln!("Maximum size AVIF took {:?}, {} bytes", start.elapsed(), result.bytes);
  assert_avif(root.path(), &result, 1440, 16000);
}
