//! Read-only base lexicon for processes that cannot afford to build a Cedar trie.
//! The ends of sorted UTF-8 keys, their exact f64 costs and POS IDs share one
//! word index. Only the small metadata table needs decoding on a mapped open.

use super::{Base, Language, Lexicon, Tag, Tokenizer};
use crate::image::{self, f64_at, u32_at, Image, Kind, Table};
use serde::{Deserialize, Serialize};
use std::collections::BTreeMap;
use std::fs::File;
use std::io::BufRead;
use std::path::Path;
use std::sync::Arc;

#[cfg(test)]
mod tests;

const MAX_META: usize = 1 << 20;
const MAX_KEYS: usize = 128 << 20;
const MAX_WORDS: usize = 8 << 20;
const MAX_TAGS: usize = 65536;
const INVALID: &str = "Invalid Chinese tokenizer snapshot";

fn kind(language: Language) -> Kind {
    Kind {
        name: match language {
            Language::Mandarin => *b"MAND",
            Language::Cantonese => *b"CANT",
        },
        version: 1,
    }
}

// Preserve exact floating point values across hosts, including the infinity
// that marks a filtered edge. Ties can affect which path the lattice selects.
#[derive(Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
struct Metadata {
    unknown_cost: u64,
    extra_caps: [u64; 4],
    tags: Vec<String>,
    name_weights: BTreeMap<char, u64>,
    name_median: u64,
    lexical_exceptions: BTreeMap<String, u64>,
}

impl Tokenizer {
    /// Compile the base dictionary at build time, publishing it by atomic rename.
    /// No app or user overlay is ever included.
    pub fn compile_snapshot(
        reader: &mut impl BufRead,
        language: Language,
        path: &Path,
    ) -> Result<(), String> {
        // A single ordered index handles duplicate rows and emits keys in file order.
        let mut keys = BTreeMap::<Box<str>, u32>::new();
        let mut bytes = 0;
        let tokenizer = Self::from_dictionary(reader, language, |_, word, next| {
            use std::collections::btree_map::Entry;
            match keys.entry(word.into()) {
                Entry::Occupied(entry) => Ok(*entry.get() as usize),
                Entry::Vacant(entry) => {
                    if next >= MAX_WORDS || word.len() > MAX_KEYS - bytes {
                        return Err("Chinese tokenizer snapshot exceeds size limit".into());
                    }
                    bytes += word.len();
                    entry.insert(next as u32);
                    Ok(next)
                }
            }
        })?;
        let base = &tokenizer.base;
        let meta = serde_json::to_vec(&Metadata {
            unknown_cost: base.unknown_cost.to_bits(),
            extra_caps: base.extra_caps.map(f64::to_bits),
            tags: base.tags.iter().map(|t| t.raw.to_string()).collect(),
            name_weights: base
                .name_weights
                .iter()
                .map(|(&c, x)| (c, x.to_bits()))
                .collect(),
            name_median: base.name_median.to_bits(),
            lexical_exceptions: base
                .lexical_exceptions
                .iter()
                .map(|(s, x)| (s.clone(), x.to_bits()))
                .collect(),
        })
        .map_err(|e| e.to_string())?;
        if meta.len() > MAX_META || base.tags.len() > MAX_TAGS {
            return Err("Chinese tokenizer snapshot exceeds size limit".into());
        }
        let mut pool = Vec::with_capacity(bytes);
        let mut ends = Vec::with_capacity(keys.len() * 4);
        let mut ids = Vec::with_capacity(keys.len() * 4);
        let mut costs = Vec::with_capacity(keys.len() * 8);
        for (word, index) in keys {
            let index = index as usize;
            pool.extend_from_slice(word.as_bytes());
            ends.extend_from_slice(&(pool.len() as u32).to_le_bytes());
            ids.extend_from_slice(&base.tag_ids[index].to_le_bytes());
            costs.extend_from_slice(&base.lexicon.costs[index].to_le_bytes());
        }
        image::write(
            path,
            kind(language),
            &[
                (b"meta", &meta),
                (b"keys", &pool),
                (b"ends", &ends),
                (b"tags", &ids),
                (b"cost", &costs),
            ],
        )
    }

    /// Check every table and record before accepting a new cache entry.
    pub fn verify_snapshot(path: &Path, language: Language) -> Result<(), String> {
        Self::read_snapshot(path, language).map(drop)
    }

    /// Load a checked, private copy when another process could edit the file.
    pub fn read_snapshot(path: &Path, language: Language) -> Result<Self, String> {
        Self::from_image(image::verify(path, kind(language))?, language, true)
    }

    /// Map an immutable base dictionary, retaining the usual overlay and lattice logic.
    /// This reads records on demand. Use [Self::verify_snapshot] when publishing a cache
    /// or bundling a dictionary to check all contents before the first lookup.
    ///
    /// # Safety
    /// The file must not be modified or truncated during this call or while any
    /// clone of the returned tokenizer exists. Use a read-only application bundle.
    pub unsafe fn open_snapshot(path: &Path, language: Language) -> Result<Self, String> {
        // SAFETY: the caller guarantees that the file remains immutable.
        Self::from_image(
            unsafe { Image::map(path, kind(language)) }?,
            language,
            false,
        )
    }

    /// Map the exact file handle used to check a cached dictionary, regardless
    /// of its current seek position or any subsequent changes to its path.
    ///
    /// # Safety
    /// The file must remain immutable during this call and for the lifetime
    /// of the tokenizer and its clones. Retain any required write guard.
    pub unsafe fn open_snapshot_file(file: &File, language: Language) -> Result<Self, String> {
        // SAFETY: the caller protects the same file for the mapping's lifetime.
        let data = unsafe { Image::map_file(file, kind(language)) }?;
        Self::from_image(data, language, false)
    }

    fn from_image(data: Image, language: Language, verify: bool) -> Result<Self, String> {
        let raw = data.table(b"meta")?;
        if raw.len() > MAX_META {
            return Err(INVALID.into());
        }
        let meta: Metadata = serde_json::from_slice(&raw).map_err(|_| INVALID)?;
        let unknown_cost = f64::from_bits(meta.unknown_cost);
        let extra_caps = meta.extra_caps.map(f64::from_bits);
        let name_median = f64::from_bits(meta.name_median);
        let positive = |value: f64| value.is_finite() && value > 0.0;
        if !unknown_cost.is_finite()
            || unknown_cost < 0.0
            || extra_caps
                .iter()
                .any(|&cost| !cost.is_finite() || cost < 0.0)
            || !positive(name_median)
            || meta
                .name_weights
                .values()
                .any(|&x| !positive(f64::from_bits(x)))
            || meta
                .lexical_exceptions
                .values()
                .any(|&x| f64::from_bits(x).is_nan() || f64::from_bits(x) < 0.0)
            || meta.tags.len() > MAX_TAGS
        {
            return Err(INVALID.into());
        }
        let words = Words {
            pool: data.table(b"keys")?,
            ends: data.table(b"ends")?,
            ids: data.table(b"tags")?,
            costs: data.table(b"cost")?,
        };
        if words.pool.len() > MAX_KEYS
            || words.len() > MAX_WORDS
            || words.ends.len() != words.len() * 4
            || words.ids.len() != words.ends.len()
            || words.costs.len() != words.len() * 8
            || (words.len() > 0 && meta.tags.is_empty())
        {
            return Err(INVALID.into());
        }
        if verify {
            words.validate(meta.tags.len())?;
        }
        let base = Base {
            lexicon: Lexicon {
                mapped: Some(Arc::new(words)),
                ..Lexicon::default()
            },
            unknown_cost,
            extra_caps,
            tag_ids: Vec::new(),
            tags: meta.tags.iter().map(|s| Tag::new(s)).collect(),
            name_weights: meta
                .name_weights
                .into_iter()
                .map(|(c, x)| (c, f64::from_bits(x)))
                .collect(),
            name_median,
            lexical_exceptions: meta
                .lexical_exceptions
                .into_iter()
                .map(|(s, x)| (s, f64::from_bits(x)))
                .collect(),
        };
        Ok(Self {
            base: Arc::new(base),
            app: Arc::new(Lexicon::default()),
            user: Lexicon::default(),
            language,
        })
    }
}

pub(super) struct Words {
    pool: Table,
    ends: Table,
    ids: Table,
    costs: Table,
}

impl Words {
    fn validate(&self, tag_count: usize) -> Result<(), String> {
        let mut previous: &[u8] = &[];
        let mut bytes = 0;
        for i in 0..self.len() {
            let key = self.key(i).ok_or(INVALID)?;
            if key <= previous
                || key.contains(&0)
                || std::str::from_utf8(key).is_err()
                || self.tag_id(i).ok_or(INVALID)? as usize >= tag_count
                || self.checked_cost(i).is_none()
            {
                return Err(INVALID.into());
            }
            bytes += key.len();
            previous = key;
        }
        if bytes != self.pool.len() {
            return Err(INVALID.into());
        }
        Ok(())
    }

    pub(super) fn len(&self) -> usize {
        self.ends.len() / 4
    }

    fn key(&self, i: usize) -> Option<&[u8]> {
        let start = if i == 0 {
            0
        } else {
            u32_at(&self.ends, i - 1)? as usize
        };
        self.pool.get(start..u32_at(&self.ends, i)? as usize)
    }

    pub(super) fn tag_id(&self, i: usize) -> Option<u32> {
        u32_at(&self.ids, i)
    }

    fn checked_cost(&self, i: usize) -> Option<f64> {
        // Includes filtered edges (+infinity) but excludes NaN and negative costs.
        f64_at(&self.costs, i).filter(|&x| x >= 0.0)
    }

    pub(super) fn cost(&self, i: usize) -> f64 {
        self.checked_cost(i).unwrap_or(f64::INFINITY)
    }

    fn lower_bound(&self, mut low: usize, key: &[u8]) -> Option<usize> {
        let mut high = self.len();
        while low < high {
            let mid = low + (high - low) / 2;
            if self.key(mid)? < key {
                low = mid + 1;
            } else {
                high = mid;
            }
        }
        Some(low)
    }

    pub(super) fn index(&self, word: &str) -> Option<i32> {
        let i = self.lower_bound(0, word.as_bytes())?;
        (self.key(i)? == word.as_bytes()).then_some(i as i32)
    }

    pub(super) fn prefixes<'a>(
        &'a self,
        suffix: &'a str,
    ) -> impl Iterator<Item = (i32, usize)> + 'a {
        let mut next = suffix.char_indices();
        let mut low = 0;
        // Match Cedar's ordering and inclusive byte offsets. Stop once no
        // dictionary key can start with this prefix, even on very long input.
        std::iter::from_fn(move || loop {
            let (start, ch) = next.next()?;
            let end = start + ch.len_utf8();
            let prefix = &suffix.as_bytes()[..end];
            low = self.lower_bound(low, prefix)?;
            let key = self.key(low)?;
            if !key.starts_with(prefix) {
                return None;
            }
            if key.len() == end {
                low += 1;
                return Some(((low - 1) as i32, end - 1));
            }
        })
    }
}
