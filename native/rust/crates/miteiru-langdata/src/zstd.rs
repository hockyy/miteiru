//! zstd for the backend worker and the Node addon: the browser's DecompressionStream has no zstd, so a data table's
//! blocks (docs/DATA_FORMAT.md) are decompressed here.

use std::io::Read;

/// The most a decompressed answer may hold: a block is about 128 KB, so this only stops a corrupt or
/// hostile input from filling memory.
pub const MAX_OUTPUT: u64 = 64 * 1024 * 1024;

pub fn decompress(input: &[u8], cap: u64) -> Result<Vec<u8>, String> {
  let fail = |e: std::io::Error| format!("EINVAL: invalid argument, zstd decompress: {e}");
  // The pack writer records the exact output size in a single frame. Decode it
  // directly into its final allocation, avoiding the stream buffer and Vec growth.
  // Unknown sizes and concatenated frames still need the bounded streaming path.
  if let Ok(Some(size)) = zstd::zstd_safe::get_frame_content_size(input) {
    if size <= cap && zstd::zstd_safe::find_frame_compressed_size(input) == Ok(input.len()) {
      return zstd::bulk::decompress(input, size as usize).map_err(fail);
    }
  }
  let decoder = zstd::stream::read::Decoder::with_buffer(input).map_err(fail)?;
  let mut out = Vec::new();
  // One byte past the cap tells "exactly the cap" from "more than the cap".
  decoder.take(cap + 1).read_to_end(&mut out).map_err(fail)?;
  if out.len() as u64 > cap {
    return Err(format!("EINVAL: invalid argument, zstd decompress: output is larger than {cap} bytes"));
  }
  Ok(out)
}

#[cfg(test)]
mod tests {
  use super::*;

  #[test]
  fn round_trips() {
    let text = "日本語 stroke data ".repeat(5000);
    let packed = zstd::encode_all(text.as_bytes(), 19).unwrap();
    assert!(packed.len() < text.len() / 10);
    assert_eq!(decompress(&packed, MAX_OUTPUT).unwrap(), text.as_bytes());
    assert_eq!(decompress(&zstd::encode_all(&b""[..], 3).unwrap(), MAX_OUTPUT).unwrap(), b"");
  }

  #[test]
  fn corrupt_input_is_an_error() {
    assert!(decompress(b"definitely not zstd", MAX_OUTPUT).is_err());
    let packed = zstd::encode_all(&b"hello hello hello hello"[..], 3).unwrap();
    assert!(decompress(&packed[..packed.len() - 3], MAX_OUTPUT).is_err());
  }

  #[test]
  fn sized_frames_and_concatenated_frames_respect_the_same_limit() {
    let first = zstd::bulk::compress(b"alpha", 3).unwrap();
    let second = zstd::bulk::compress(b"beta", 3).unwrap();
    assert_eq!(decompress(&first, 5).unwrap(), b"alpha");
    assert!(decompress(&first, 4).unwrap_err().contains("larger than"));
    let joined = [first, second].concat();
    assert_eq!(decompress(&joined, 9).unwrap(), b"alphabeta");
    assert!(decompress(&joined, 8).unwrap_err().contains("larger than"));
  }

  #[test]
  fn output_over_the_cap_is_refused() {
    let packed = zstd::encode_all(&[7u8; 10_000][..], 3).unwrap();
    assert_eq!(decompress(&packed, 10_000).unwrap().len(), 10_000);
    assert!(decompress(&packed, 9_999).unwrap_err().contains("larger than"));
  }
}
