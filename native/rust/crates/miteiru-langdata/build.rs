// The crates' versions are always 0.0.0. Invalidate derived tables when their
// generator, schema, or built-in data (e.g. IPADIC cost corrections) changes.
use sha2::{Digest, Sha256};
use std::{fs, io, path::Path};

fn fingerprint(path: &Path, hash: &mut Sha256) -> io::Result<()> {
  if path.is_dir() {
    let mut entries = fs::read_dir(path)?.collect::<io::Result<Vec<_>>>()?;
    entries.sort_by_key(|entry| entry.file_name());
    for entry in entries {
      fingerprint(&entry.path(), hash)?;
    }
  } else {
    hash.update(path.to_string_lossy().as_bytes());
    hash.update([0]);
    hash.update(Sha256::digest(fs::read(path)?));
  }
  Ok(())
}

fn main() -> io::Result<()> {
  let mut hash = Sha256::new();
  for path in
    ["../miteiru-tokenizer/Cargo.toml", "../miteiru-tokenizer/src", "../miteiru-tokenizer/data", "Cargo.toml", "src"]
  {
    println!("cargo:rerun-if-changed={path}");
    fingerprint(Path::new(path), &mut hash)?;
  }
  println!("cargo:rustc-env=MITEIRU_ANALYZER_BUILD={:x}", hash.finalize());
  Ok(())
}
