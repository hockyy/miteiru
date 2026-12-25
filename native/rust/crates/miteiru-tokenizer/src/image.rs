//! Read-only tables in one file, for a tokenizer that is built once and opened many times.
//!
//! A tokenizer loaded from a language pack builds its tables in memory. A phone keyboard has little
//! memory and starts often, so it maps the same tables from a file made in advance: the system reads
//! a page when something on it is first needed, and may drop it again. Both are a [`Table`] here, so
//! the same lookup code reads either.
//!
//! The file, with every number little-endian:
//!
//! | Bytes | Contents |
//! | --- | --- |
//! | 0..8 | `MTRIMAGE` |
//! | 8..16 | what the tables are, and their version ([`Kind`]) |
//! | 16..24 | length of the whole file |
//! | 24..28 | number of tables |
//! | 28..32 | CRC-32 of bytes 0..28 followed by the directory |
//! | 32.. | directory: each table's name (4), CRC-32 (4), offset (8) and length (8) |
//!
//! The tables follow in directory order, each at the next multiple of [`ALIGNMENT`].
//!
//! Opening checks the header and directory only, because checking the tables would read every page.
//! What is *inside* a table is therefore untrusted: read numbers with [`u32_at`] and its siblings,
//! which return None past the end, and never index with a stored number before checking it.
//! [`verify`] checks everything, for whoever makes or downloads the file.

use std::fs::{self, File};
use std::io::Write;
use std::ops::{Deref, Range};
use std::path::Path;
use std::sync::atomic::{AtomicU32, Ordering};
use std::sync::Arc;

const MAGIC: &[u8; 8] = b"MTRIMAGE";
const HEADER: usize = 32;
const ENTRY: usize = 24;
const ALIGNMENT: usize = 64;
const MAX_TABLES: usize = 64;

/// What an image holds. Raise `version` whenever a table changes meaning: a reader refuses any other.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(crate) struct Kind {
    pub name: [u8; 4],
    pub version: u32,
}

enum Storage {
    Heap(Vec<u8>),
    Mapped(memmap2::Mmap),
}

impl Storage {
    fn bytes(&self) -> &[u8] {
        match self {
            Storage::Heap(bytes) => bytes,
            Storage::Mapped(map) => map,
        }
    }
}

/// One table's bytes, in memory or in a mapped file that stays open as long as any of its tables.
/// Take `&table[..]` once before a hot loop rather than dereferencing on every read.
#[derive(Clone)]
pub(crate) struct Table {
    storage: Arc<Storage>,
    range: Range<usize>,
}

impl From<Vec<u8>> for Table {
    fn from(mut bytes: Vec<u8>) -> Self {
        bytes.shrink_to_fit();
        Self {
            range: 0..bytes.len(),
            storage: Arc::new(Storage::Heap(bytes)),
        }
    }
}

impl Deref for Table {
    type Target = [u8];

    fn deref(&self) -> &[u8] {
        &self.storage.bytes()[self.range.clone()]
    }
}

impl Table {
    /// Memory this table takes for itself. A mapped table takes none: its pages belong to the file.
    pub fn heap_bytes(&self) -> usize {
        match *self.storage {
            Storage::Heap(_) => self.range.len(),
            Storage::Mapped(_) => 0,
        }
    }
}

macro_rules! read_at {
    ($($name:ident: $number:ty),* $(,)?) => {$(
        /// The number at `index` in a table of nothing but these, or None past its end.
        #[inline]
        pub(crate) fn $name(table: &[u8], index: usize) -> Option<$number> {
            let start = index.checked_mul(size_of::<$number>())?;
            Some(<$number>::from_le_bytes(*table.get(start..)?.first_chunk()?))
        }
    )*};
}
read_at!(i16_at: i16, u32_at: u32, f64_at: f64);

fn invalid(message: &str) -> String {
    format!("Invalid tokenizer snapshot: {message}")
}

fn align(offset: usize) -> usize {
    offset.next_multiple_of(ALIGNMENT)
}

/// An opened file. Take the tables out of it by name; they keep the file open themselves.
pub(crate) struct Image {
    tables: Vec<([u8; 4], u32, Table)>,
}

impl Image {
    /// Maps `path` without reading its tables.
    ///
    /// # Safety
    ///
    /// Nothing may write to or truncate the file while a [`Table`] from it is alive: the bytes behind
    /// a `&[u8]` would change, and a page that no longer exists ends the process. Replacing the file
    /// by rename, as [`write`] does, leaves the mapped one as it was.
    pub unsafe fn map(path: &Path, kind: Kind) -> Result<Self, String> {
        let file = File::open(path).map_err(|error| format!("{}: {error}", path.display()))?;
        // SAFETY: the caller keeps the file unchanged for as long as the mapping lives.
        unsafe { Self::map_file(&file, kind) }
    }

    /// Maps a file that is already open, for a caller that locked or checked that very one. The
    /// mapping stays after `file` is closed.
    ///
    /// # Safety
    ///
    /// As for [`Image::map`].
    pub unsafe fn map_file(file: &File, kind: Kind) -> Result<Self, String> {
        // SAFETY: the caller keeps the file unchanged for as long as the mapping lives.
        let map =
            unsafe { memmap2::Mmap::map(file) }.map_err(|error| invalid(&error.to_string()))?;
        Self::parse(Storage::Mapped(map), kind)
    }

    /// Reads all of `path` into memory. Safe whatever happens to the file later.
    pub fn read(path: &Path, kind: Kind) -> Result<Self, String> {
        let bytes = fs::read(path).map_err(|error| format!("{}: {error}", path.display()))?;
        Self::parse(Storage::Heap(bytes), kind)
    }

    /// An image without a file, for tests that damage one.
    #[cfg(test)]
    pub fn from_bytes(bytes: Vec<u8>, kind: Kind) -> Result<Self, String> {
        Self::parse(Storage::Heap(bytes), kind)
    }

    fn parse(storage: Storage, kind: Kind) -> Result<Self, String> {
        let bytes = storage.bytes();
        if bytes.len() < HEADER || &bytes[..8] != MAGIC {
            return Err(invalid("not a snapshot"));
        }
        let word = |index| u32_at(bytes, index).unwrap_or_default();
        let long = |start: usize| {
            let low = u32_at(&bytes[start..], 0)?;
            let high = u32_at(&bytes[start..], 1)?;
            usize::try_from(u64::from(low) | u64::from(high) << 32).ok()
        };
        if bytes[8..12] != kind.name {
            return Err(invalid("made for another tokenizer"));
        }
        if word(3) != kind.version {
            return Err(invalid(&format!(
                "version {} instead of {}",
                word(3),
                kind.version
            )));
        }
        if long(16) != Some(bytes.len()) {
            return Err(invalid("incomplete file"));
        }
        let count = word(6) as usize;
        let directory = HEADER + count.min(MAX_TABLES) * ENTRY;
        if count > MAX_TABLES || directory > bytes.len() {
            return Err(invalid("bad directory"));
        }
        if word(7) != checksum(&[&bytes[..28], &bytes[HEADER..directory]]) {
            return Err(invalid("damaged header"));
        }
        // The only layout `write` makes: in order, aligned, and nothing left over. Holding every
        // offset to it rules out overlapping and out-of-range tables together.
        let mut expected = align(directory);
        let mut ranges = Vec::with_capacity(count);
        for start in (HEADER..directory).step_by(ENTRY) {
            let range = long(start + 8)
                .zip(long(start + 16))
                .and_then(|(offset, length)| Some(offset..offset.checked_add(length)?))
                .filter(|range| range.start == expected && range.end <= bytes.len())
                .ok_or_else(|| invalid("table outside file"))?;
            expected = align(range.end);
            let name = [
                bytes[start],
                bytes[start + 1],
                bytes[start + 2],
                bytes[start + 3],
            ];
            ranges.push((name, word(start / 4 + 1), range));
        }
        if expected != bytes.len() {
            return Err(invalid("table outside file"));
        }
        let storage = Arc::new(storage);
        let tables = ranges
            .into_iter()
            .map(|(name, sum, range)| {
                let storage = storage.clone();
                (name, sum, Table { storage, range })
            })
            .collect();
        Ok(Self { tables })
    }

    pub fn table(&self, name: &[u8; 4]) -> Result<Table, String> {
        self.tables
            .iter()
            .find(|(found, _, _)| found == name)
            .map(|(_, _, table)| table.clone())
            .ok_or_else(|| invalid(&format!("no {} table", name.escape_ascii())))
    }
}

/// Reads all of `path` and checks every table against its checksum.
pub(crate) fn verify(path: &Path, kind: Kind) -> Result<Image, String> {
    let image = Image::read(path, kind)?;
    for (name, sum, table) in &image.tables {
        if checksum(&[table]) != *sum {
            return Err(invalid(&format!("damaged {} table", name.escape_ascii())));
        }
    }
    Ok(image)
}

fn checksum(parts: &[&[u8]]) -> u32 {
    let mut sum = flate2::Crc::new();
    for part in parts {
        sum.update(part);
    }
    sum.sum()
}

/// Writes an image beside `path` and renames it into place, so a reader sees the old file or the new
/// one and never half of either. The same tables always give the same bytes.
pub(crate) fn write(path: &Path, kind: Kind, tables: &[(&[u8; 4], &[u8])]) -> Result<(), String> {
    static WRITES: AtomicU32 = AtomicU32::new(0);
    if tables.len() > MAX_TABLES {
        return Err(invalid("too many tables"));
    }
    let mut directory = Vec::with_capacity(tables.len() * ENTRY);
    let mut end = align(HEADER + tables.len() * ENTRY);
    for (name, bytes) in tables {
        directory.extend_from_slice(*name);
        directory.extend_from_slice(&checksum(&[bytes]).to_le_bytes());
        directory.extend_from_slice(&(end as u64).to_le_bytes());
        directory.extend_from_slice(&(bytes.len() as u64).to_le_bytes());
        end = align(end + bytes.len());
    }
    let mut header = Vec::with_capacity(HEADER + directory.len());
    header.extend_from_slice(MAGIC);
    header.extend_from_slice(&kind.name);
    header.extend_from_slice(&kind.version.to_le_bytes());
    header.extend_from_slice(&(end as u64).to_le_bytes());
    header.extend_from_slice(&(tables.len() as u32).to_le_bytes());
    let sum = checksum(&[&header, &directory]);
    header.extend_from_slice(&sum.to_le_bytes());
    header.extend_from_slice(&directory);

    let mut name = path.file_name().unwrap_or_default().to_os_string();
    let write = WRITES.fetch_add(1, Ordering::Relaxed);
    name.push(format!(".{}-{write}.tmp", std::process::id()));
    let temporary = path.with_file_name(name);
    let save = || {
        let mut file = File::create(&temporary)?;
        for part in std::iter::once(&header[..]).chain(tables.iter().map(|(_, bytes)| *bytes)) {
            file.write_all(part)?;
            file.write_all(&[0; ALIGNMENT][..align(part.len()) - part.len()])?;
        }
        file.sync_all()?;
        drop(file);
        fs::rename(&temporary, path)
    };
    save().map_err(|error| {
        let _ = fs::remove_file(&temporary);
        format!("{}: {error}", path.display())
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    const KIND: Kind = Kind {
        name: *b"TEST",
        version: 3,
    };

    /// A file in its own folder, removed with it.
    struct Scratch(std::path::PathBuf);

    impl Scratch {
        fn new(name: &str) -> Self {
            let folder =
                std::env::temp_dir().join(format!("miteiru-image-{}-{name}", std::process::id()));
            fs::create_dir_all(&folder).unwrap();
            Self(folder)
        }

        fn path(&self) -> std::path::PathBuf {
            self.0.join("tables.bin")
        }
    }

    impl Drop for Scratch {
        fn drop(&mut self) {
            let _ = fs::remove_dir_all(&self.0);
        }
    }

    fn numbers() -> Vec<u8> {
        (0..1000u32).flat_map(u32::to_le_bytes).collect()
    }

    fn sample(path: &Path) -> Vec<u8> {
        write(
            path,
            KIND,
            &[
                (b"nums", &numbers()),
                (b"none", &[]),
                (b"text", b"\xe7\x8c\xab"),
            ],
        )
        .unwrap();
        fs::read(path).unwrap()
    }

    fn parse(bytes: Vec<u8>) -> Result<Image, String> {
        Image::from_bytes(bytes, KIND)
    }

    /// Fixes the header checksum, so a test reaches the checks behind it.
    fn resign(bytes: &mut [u8]) {
        let directory = HEADER + 3 * ENTRY;
        let sum = checksum(&[&bytes[..28], &bytes[HEADER..directory]]);
        bytes[28..32].copy_from_slice(&sum.to_le_bytes());
    }

    #[test]
    fn mapped_and_read_tables_are_the_ones_written() {
        let scratch = Scratch::new("round-trip");
        let first = sample(&scratch.path());
        assert_eq!(first, sample(&scratch.path()), "the same bytes every time");
        let file = File::open(scratch.path()).unwrap();
        // SAFETY: nothing writes to the file while it is mapped.
        let handle = unsafe { Image::map_file(&file, KIND) }.unwrap();
        drop(file);
        // SAFETY: as above.
        let mapped = unsafe { Image::map(&scratch.path(), KIND) }.unwrap();
        for image in [handle, mapped, verify(&scratch.path(), KIND).unwrap()] {
            assert_eq!(&image.table(b"nums").unwrap()[..], numbers());
            assert!(image.table(b"none").unwrap().is_empty());
            assert_eq!(&image.table(b"text").unwrap()[..], "猫".as_bytes());
            assert!(image.table(b"gone").is_err());
        }
        let left = fs::read_dir(&scratch.0).unwrap().count();
        assert_eq!(left, 1, "no temporary file stays behind");
    }

    #[test]
    fn tables_outlive_their_image_and_mapped_ones_take_no_memory() {
        let scratch = Scratch::new("lifetime");
        sample(&scratch.path());
        // SAFETY: nothing writes to the file while it is mapped.
        let table = unsafe { Image::map(&scratch.path(), KIND) }
            .unwrap()
            .table(b"nums")
            .unwrap();
        assert_eq!(u32_at(&table, 999), Some(999));
        assert_eq!(table.heap_bytes(), 0);
        assert_eq!(Table::from(numbers()).heap_bytes(), 4000);
    }

    #[test]
    fn numbers_past_the_end_are_none() {
        let table = [1, 0, 2, 0, 3];
        assert_eq!((i16_at(&table, 1), i16_at(&table, 2)), (Some(2), None));
        assert_eq!(
            (u32_at(&table, 0), u32_at(&table, 1)),
            (Some(0x2_0001), None)
        );
        assert_eq!(u32_at(&table, usize::MAX), None);
        assert_eq!(i16_at(&(-7i16).to_le_bytes(), 0), Some(-7));
        assert_eq!(f64_at(&0.1f64.to_le_bytes(), 0), Some(0.1));
    }

    #[test]
    fn refuses_other_kinds_versions_and_files() {
        let scratch = Scratch::new("kinds");
        let bytes = sample(&scratch.path());
        for kind in [
            Kind { version: 4, ..KIND },
            Kind {
                name: *b"ELSE",
                ..KIND
            },
        ] {
            assert!(Image::from_bytes(bytes.clone(), kind).is_err());
        }
        assert!(parse(Vec::new()).is_err());
        assert!(parse(b"not a snapshot, but longer than one header".to_vec()).is_err());
        assert!(Image::read(&scratch.0.join("missing"), KIND).is_err());
    }

    #[test]
    fn refuses_every_truncation_and_every_changed_header_byte() {
        let scratch = Scratch::new("damage");
        let bytes = sample(&scratch.path());
        for length in 0..bytes.len() {
            assert!(parse(bytes[..length].to_vec()).is_err(), "{length} bytes");
        }
        for index in 0..HEADER + 3 * ENTRY {
            let mut damaged = bytes.clone();
            damaged[index] ^= 0x40;
            assert!(parse(damaged).is_err(), "byte {index}");
        }
    }

    #[test]
    fn refuses_tables_outside_the_file_even_with_a_valid_checksum() {
        let scratch = Scratch::new("ranges");
        let bytes = sample(&scratch.path());
        let (offset, length) = (HEADER + 8, HEADER + 16);
        for (at, value) in [
            (offset, 0),
            (offset, u64::MAX),
            (offset, bytes.len() as u64),
            (length, u64::MAX),
            (length, bytes.len() as u64),
            (24, u64::from(u32::MAX)),
        ] {
            let mut damaged = bytes.clone();
            damaged[at..at + 8].copy_from_slice(&value.to_le_bytes());
            resign(&mut damaged);
            assert!(parse(damaged).is_err(), "{value} at {at}");
        }
        let mut same = bytes;
        resign(&mut same);
        assert!(parse(same).is_ok(), "signing again changes nothing");
    }

    #[test]
    fn only_verify_reads_the_tables() {
        let scratch = Scratch::new("verify");
        let mut bytes = sample(&scratch.path());
        let inside = align(HEADER + 3 * ENTRY) + 100;
        bytes[inside] ^= 1;
        fs::write(scratch.path(), &bytes).unwrap();
        assert!(Image::read(&scratch.path(), KIND).is_ok());
        assert!(verify(&scratch.path(), KIND).is_err_and(|error| error.contains("nums")));
    }

    #[test]
    fn a_mapped_file_is_never_changed_by_writing_its_path_again() {
        let scratch = Scratch::new("replace");
        sample(&scratch.path());
        // SAFETY: `write` replaces the file by rename and never touches the mapped one.
        let table = unsafe { Image::map(&scratch.path(), KIND) }
            .unwrap()
            .table(b"nums")
            .unwrap();
        // Windows may refuse to replace a mapped file. The writer then keeps the old one.
        let replaced = write(&scratch.path(), KIND, &[(b"nums", b"new")]);
        eprintln!("replacing a mapped file: {replaced:?}");
        assert_eq!(&table[..], numbers());
        let now = Image::read(&scratch.path(), KIND).unwrap().table(b"nums");
        assert_eq!(now.unwrap().len(), if replaced.is_ok() { 3 } else { 4000 });
        assert_eq!(fs::read_dir(&scratch.0).unwrap().count(), 1);
    }

    #[test]
    fn a_failed_write_leaves_the_old_file_and_nothing_else() {
        let scratch = Scratch::new("failure");
        let folder = scratch.0.join("taken");
        fs::create_dir_all(folder.join("inside")).unwrap();
        assert!(write(&folder, KIND, &[(b"text", b"new")]).is_err());
        assert!(folder.join("inside").is_dir());
        assert_eq!(fs::read_dir(&scratch.0).unwrap().count(), 1);
    }
}
