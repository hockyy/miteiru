//! In-house Rust port of opencc-js 1.4.1 by The nk2028 Project (https://github.com/nk2028/opencc-js), MIT and Apache-2.0; see ./LICENSE.
//! Local changes from upstream:
//! - Rust port of the Unicode trie, segmentation and conversion chains in src/main.js.
//! - Expose only Miteiru's five whole-line conversions and index their bundled data on first use.
//! - Store the original dictionary entries in zstd frames. See ./THIRD_PARTY_LICENSES.md.
//! - Share indexes across routes, mark segmentation phrases, and borrow unchanged text.

use std::borrow::Cow;
use std::sync::LazyLock;

type Dictionary = &'static [u8];
macro_rules! dict {
    ($name:literal) => {
        include_bytes!(concat!("../data/", $name, ".zst"))
    };
}
const NORMALIZE: &[Dictionary] = &[dict!("CJK_Compatibility_Ideographs")];
const ST_PHRASES: &[Dictionary] = &[
    dict!("STPhrases"),
    dict!("STPhrases_GeneratedFromRegionalPhrases"),
];
const ST_CHARS: &[Dictionary] = &[dict!("STCharacters")];
const TS_PHRASES: &[Dictionary] = &[dict!("TSPhrases")];
const TS_CHARS: &[Dictionary] = &[dict!("TSCharacters")];
const HK: &[Dictionary] = &[dict!("HKVariantsPhrases"), dict!("HKVariants")];
const TW: &[Dictionary] = &[dict!("TWVariantsPhrases"), dict!("TWVariants")];
const TW_REV: &[Dictionary] = &[dict!("TWVariantsRevPhrases"), dict!("TWVariantsRev")];

const HAS_VALUE: u32 = 1 << 30;
const IS_PHRASE: u32 = 1 << 31;
const LEN_MASK: u32 = (1 << 30) - 1;

#[derive(Copy, Clone, Default)]
struct Node {
    edge_start: u32,
    val_start: u32,
    val_meta: u32,
}

impl Node {
    #[inline]
    fn pack_meta(len: usize, phrase: bool) -> u32 {
        debug_assert!(len <= LEN_MASK as usize);
        (len as u32) | HAS_VALUE | if phrase { IS_PHRASE } else { 0 }
    }

    #[inline]
    fn has_value(self) -> bool {
        self.val_meta & HAS_VALUE != 0
    }

    #[inline]
    fn is_phrase(self) -> bool {
        self.val_meta & IS_PHRASE != 0
    }

    #[inline]
    fn val_len(self) -> usize {
        (self.val_meta & LEN_MASK) as usize
    }
}

#[derive(Copy, Clone)]
struct RawEntry {
    first_u32: u32,
    key_start: u32,
    key_len: u16,
    val_len: u16,
    seq_phrase: u32,
}

impl RawEntry {
    #[inline]
    fn key(self, raw: &[u8]) -> &[u8] {
        let start = self.key_start as usize;
        &raw[start..start + self.key_len as usize]
    }

    #[inline]
    fn value(self, raw: &[u8]) -> &str {
        let start = self.key_start as usize + self.key_len as usize + 1;
        let bytes = &raw[start..start + self.val_len as usize];
        // Validated UTF-8 during parsing of each dictionary frame.
        std::str::from_utf8(bytes).expect("UTF-8 dictionary value")
    }

    #[inline]
    fn phrase(self) -> bool {
        self.seq_phrase & 1 != 0
    }
}

#[inline]
fn prefix_u32(bytes: &[u8]) -> u32 {
    let mut arr = [0u8; 4];
    let n = bytes.len().min(4);
    arr[..n].copy_from_slice(&bytes[..n]);
    u32::from_be_bytes(arr)
}

struct Trie {
    // 2-level BMP first-character index: 256-byte page directory plus only populated 256-entry pages.
    // BMP has at most 248 non-surrogate pages (<= u8::MAX) and 63,488 scalar values (< u16::MAX).
    // Index zero is reserved for a missing entry; child node IDs are implicit in BFS edge order.
    page_dir: [u8; 256],
    pages: Box<[[u16; 256]]>,
    astral: Box<[(char, u32)]>,
    child_base: u32,
    words_single_char: bool,
    nodes: Box<[Node]>,
    edge_chars: Box<[char]>,
    values: Box<str>,
}

impl Trie {
    fn load(words: &[Dictionary], phrases: &[Dictionary]) -> Self {
        let mut raw = Vec::new();
        let mut ranges = Vec::with_capacity(words.len() + phrases.len());
        // Higher priority groups are inserted last. Segmentation and conversion share terminals.
        for (group, phrase) in [(words, false), (phrases, true)] {
            for dict in group.iter().rev() {
                let start = raw.len();
                zstd::stream::copy_decode(*dict, &mut raw).expect("embedded OpenCC dictionary");
                ranges.push((start, raw.len(), phrase));
            }
        }

        let mut entries: Vec<RawEntry> = Vec::with_capacity(raw.len() / 16);
        let mut seq = 0u32;
        let mut words_single_char = true;
        for (start, end, phrase) in ranges {
            let chunk = std::str::from_utf8(&raw[start..end]).expect("UTF-8 dictionary");
            let base = raw.as_ptr() as usize;
            for entry in chunk.split('|') {
                let (key, value) = entry.split_once(' ').expect("OpenCC word pair");
                if !phrase && key.chars().nth(1).is_some() {
                    words_single_char = false;
                }
                entries.push(RawEntry {
                    first_u32: prefix_u32(key.as_bytes()),
                    key_start: (key.as_ptr() as usize - base) as u32,
                    key_len: u16::try_from(key.len()).expect("OpenCC key length fits u16"),
                    val_len: u16::try_from(value.len()).expect("OpenCC value length fits u16"),
                    seq_phrase: (seq << 1) | u32::from(phrase),
                });
                seq += 1;
            }
        }
        // UTF-8 lexicographical order matches Unicode scalar order; keep the last (highest-priority) duplicate.
        entries.sort_unstable_by(|a, b| {
            a.first_u32
                .cmp(&b.first_u32)
                .then_with(|| a.key(&raw).cmp(b.key(&raw)))
                .then(a.seq_phrase.cmp(&b.seq_phrase))
        });
        let mut unique = 0usize;
        for i in 0..entries.len() {
            if i + 1 == entries.len() || entries[i].key(&raw) != entries[i + 1].key(&raw) {
                entries[unique] = entries[i];
                unique += 1;
            }
        }
        entries.truncate(unique);

        let mut page_dir = [0u8; 256];
        let mut pages: Vec<[u16; 256]> = Vec::new();
        let mut astral: Vec<(char, u32)> = Vec::new();
        let mut nodes: Vec<Node> = Vec::with_capacity(entries.len() + entries.len() / 2 + 2);
        nodes.push(Node::default());
        let mut queue: Vec<(u32, u32, u16)> = Vec::with_capacity(entries.len() + entries.len() / 2);

        let mut pos = 0usize;
        while pos < entries.len() {
            let key_bytes = entries[pos].key(&raw);
            let first = std::str::from_utf8(key_bytes)
                .expect("UTF-8 OpenCC key")
                .chars()
                .next()
                .expect("nonempty OpenCC key");
            let clen = first.len_utf8();
            let first_bytes = &key_bytes[..clen];
            let lo = pos;
            pos += 1;
            while pos < entries.len() && entries[pos].key(&raw).starts_with(first_bytes) {
                pos += 1;
            }
            let id = nodes.len() as u32;
            let code = first as u32;
            if code <= 0xFFFF {
                let page_idx = (code >> 8) as usize;
                let slot = if page_dir[page_idx] == 0 {
                    pages.push([0u16; 256]);
                    page_dir[page_idx] = pages.len() as u8;
                    pages.len() - 1
                } else {
                    page_dir[page_idx] as usize - 1
                };
                pages[slot][(code & 0xFF) as usize] =
                    u16::try_from(id).expect("BMP root id fits u16");
            } else {
                astral.push((first, id));
            }
            nodes.push(Node::default());
            queue.push((lo as u32, pos as u32, clen as u16));
        }
        let child_base = nodes.len() as u32;

        let mut edge_chars: Vec<char> = Vec::with_capacity(entries.len());
        let mut values = String::with_capacity(raw.len() / 2);
        let mut q_idx = 0usize;
        while q_idx < queue.len() {
            let (lo_u32, hi_u32, depth_u16) = queue[q_idx];
            let (mut lo, hi, depth) = (lo_u32 as usize, hi_u32 as usize, depth_u16 as usize);
            let node_id = q_idx + 1;
            q_idx += 1;
            nodes[node_id].edge_start = edge_chars.len() as u32;
            if entries[lo].key_len as usize == depth {
                let entry = entries[lo];
                let value = entry.value(&raw);
                let val_start = values.len() as u32;
                values.push_str(value);
                nodes[node_id].val_start = val_start;
                nodes[node_id].val_meta = Node::pack_meta(value.len(), entry.phrase());
                lo += 1;
            }
            let mut p = lo;
            while p < hi {
                let rest = &entries[p].key(&raw)[depth..];
                let ch = std::str::from_utf8(rest)
                    .expect("UTF-8 OpenCC key")
                    .chars()
                    .next()
                    .unwrap();
                let clen = ch.len_utf8();
                let ch_bytes = &rest[..clen];
                let sub_lo = p;
                p += 1;
                while p < hi && entries[p].key(&raw)[depth..].starts_with(ch_bytes) {
                    p += 1;
                }
                edge_chars.push(ch);
                nodes.push(Node::default());
                queue.push((sub_lo as u32, p as u32, (depth + clen) as u16));
            }
        }
        nodes.push(Node {
            edge_start: edge_chars.len() as u32,
            val_start: 0,
            val_meta: 0,
        });

        Self {
            page_dir,
            pages: pages.into_boxed_slice(),
            astral: astral.into_boxed_slice(),
            child_base,
            words_single_char,
            nodes: nodes.into_boxed_slice(),
            edge_chars: edge_chars.into_boxed_slice(),
            values: values.into_boxed_str(),
        }
    }

    #[inline]
    fn root_id(&self, first: char) -> u32 {
        let code = first as u32;
        if code <= 0xFFFF {
            let page = self.page_dir[(code >> 8) as usize];
            if page == 0 {
                return 0;
            }
            self.pages[page as usize - 1][(code & 0xFF) as usize] as u32
        } else if self.astral.is_empty() {
            0
        } else {
            match self.astral.binary_search_by_key(&first, |&(c, _)| c) {
                Ok(at) => self.astral[at].1,
                Err(_) => 0,
            }
        }
    }

    #[inline]
    fn match_prefix_with_single(
        &self,
        text: &str,
        first: char,
    ) -> (Option<(usize, &str)>, Option<&str>) {
        let mut id = self.root_id(first) as usize;
        if id == 0 {
            return (None, None);
        }
        let root = self.nodes[id];
        let single_val = if root.has_value() && !root.is_phrase() {
            let start = root.val_start as usize;
            Some(&self.values[start..start + root.val_len()])
        } else {
            None
        };
        let mut longest_phrase = None;
        let mut end = first.len_utf8();
        loop {
            let node = self.nodes[id];
            if node.has_value() && node.is_phrase() {
                let start = node.val_start as usize;
                longest_phrase = Some((end, &self.values[start..start + node.val_len()]));
            }
            let edge_start = node.edge_start as usize;
            let edge_end = self.nodes[id + 1].edge_start as usize;
            if edge_start == edge_end {
                break;
            }
            let Some(ch) = text[end..].chars().next() else {
                break;
            };
            let edges = &self.edge_chars[edge_start..edge_end];
            let at = if edges.len() <= 8 {
                edges.iter().position(|&c| c == ch)
            } else {
                edges.binary_search(&ch).ok()
            };
            let Some(at) = at else {
                break;
            };
            id = self.child_base as usize + edge_start + at;
            end += ch.len_utf8();
        }
        (longest_phrase, single_val)
    }

    #[inline]
    fn match_prefix(&self, text: &str, first: char, phrases_only: bool) -> Option<(usize, &str)> {
        let mut id = self.root_id(first) as usize;
        if id == 0 {
            return None;
        }
        let mut longest = None;
        let mut end = first.len_utf8();
        loop {
            let node = self.nodes[id];
            if node.has_value() && (!phrases_only || node.is_phrase()) {
                let start = node.val_start as usize;
                longest = Some((end, &self.values[start..start + node.val_len()]));
            }
            let edge_start = node.edge_start as usize;
            let edge_end = self.nodes[id + 1].edge_start as usize;
            if edge_start == edge_end {
                break;
            }
            let Some(ch) = text[end..].chars().next() else {
                break;
            };
            let edges = &self.edge_chars[edge_start..edge_end];
            let at = if edges.len() <= 8 {
                edges.iter().position(|&c| c == ch)
            } else {
                edges.binary_search(&ch).ok()
            };
            let Some(at) = at else {
                break;
            };
            id = self.child_base as usize + edge_start + at;
            end += ch.len_utf8();
        }
        longest
    }

    fn matches(&self, text: &str, phrases_only: bool, mut emit: impl FnMut(usize, usize, &str)) {
        let bytes = text.as_bytes();
        let no_ascii = self.page_dir[0] == 0;
        let mut i = 0;
        let mut description_ends = None;
        while i < bytes.len() {
            let b = bytes[i];
            if b < 0x80 {
                if no_ascii {
                    i += 1;
                    continue;
                }
                if let Some((length, value)) =
                    self.match_prefix(&text[i..], b as char, phrases_only)
                {
                    emit(i, i + length, value);
                    i += length;
                } else {
                    i += 1;
                }
                continue;
            }
            let ch = text[i..].chars().next().unwrap();
            if let Some((length, value)) = self.match_prefix(&text[i..], ch, phrases_only) {
                emit(i, i + length, value);
                i += length;
            } else if description_arity(ch) != 0 {
                i = description_ends.get_or_insert_with(|| description_boundaries(text))[i];
            } else {
                i += ch.len_utf8();
            }
        }
    }

    // Copy only up to the last changed match. A line with no replacements stays borrowed.
    fn write_changes(&self, text: &str, out: &mut String) -> usize {
        let mut last = 0;
        self.matches(text, false, |start, end, replacement| {
            if &text[start..end] != replacement {
                if out.capacity() == 0 {
                    out.reserve(text.len());
                }
                out.push_str(&text[last..start]);
                out.push_str(replacement);
                last = end;
            }
        });
        last
    }

    fn replace<'a>(&self, text: &'a str) -> Cow<'a, str> {
        let mut out = String::new();
        let last = self.write_changes(text, &mut out);
        if last == 0 {
            return Cow::Borrowed(text);
        }
        out.push_str(&text[last..]);
        Cow::Owned(out)
    }
}

fn description_arity(ch: char) -> usize {
    match ch {
        '⿲' | '⿳' => 3,
        '⿰'..='⿿' => 2,
        _ => 0,
    }
}

// Compute nested description ends from right to left when a line contains an operator. An
// incomplete expression consumes only the operator, exactly as upstream's recursive fallback.
fn description_boundaries(text: &str) -> Vec<usize> {
    let mut ends = vec![text.len(); text.len() + 1];
    for (i, ch) in text.char_indices().rev() {
        let next = i + ch.len_utf8();
        let mut end = next;
        for _ in 0..description_arity(ch) {
            if end == text.len() {
                end = next;
                break;
            }
            end = ends[end];
        }
        ends[i] = end;
    }
    ends
}

/// CJK Compatibility Ideographs live exclusively in U+F900..=U+FAFF (UTF-8 `EF A4..=AB ..`)
/// and U+2F800..=U+2FA1D (UTF-8 `F0 AF ..`). Skip the normalization pass when absent.
#[inline]
fn may_need_normalization(text: &str) -> bool {
    let bytes = text.as_bytes();
    let mut i = 0;
    while i + 1 < bytes.len() {
        let b = bytes[i];
        if (b == 0xEF && (0xA4..=0xAB).contains(&bytes[i + 1]))
            || (b == 0xF0 && bytes[i + 1] == 0xAF)
        {
            return true;
        }
        i += 1;
    }
    false
}

static NORMALIZATION: LazyLock<Trie> = LazyLock::new(|| {
    let trie = Trie::load(NORMALIZE, &[]);
    debug_assert!((0..256).all(|p| (0xF9..=0xFA).contains(&p) || trie.page_dir[p] == 0));
    debug_assert!(trie
        .astral
        .iter()
        .all(|&(c, _)| (0x2F000..=0x2FFFF).contains(&(c as u32))));
    trie
});
static TRADITIONAL: LazyLock<Trie> = LazyLock::new(|| Trie::load(ST_CHARS, ST_PHRASES));
static SIMPLIFIED: LazyLock<Trie> = LazyLock::new(|| Trie::load(TS_CHARS, TS_PHRASES));
static HONG_KONG: LazyLock<Trie> = LazyLock::new(|| Trie::load(HK, &[]));
static TAIWAN: LazyLock<Trie> = LazyLock::new(|| Trie::load(TW, &[]));
static FROM_TAIWAN: LazyLock<Trie> = LazyLock::new(|| Trie::load(TW_REV, &[]));

pub struct Converter {
    first: &'static Trie,
    regional: Option<RegionalPass>,
}

struct RegionalPass {
    segmentation: &'static Trie,
    second: &'static Trie,
}

impl Converter {
    fn simple(first: &'static Trie) -> Self {
        Self {
            first,
            regional: None,
        }
    }

    fn regional(segmentation: &'static Trie, first: &'static Trie, second: &'static Trie) -> Self {
        Self {
            first,
            regional: Some(RegionalPass {
                segmentation,
                second,
            }),
        }
    }

    pub fn convert_cow<'a>(&self, text: &'a str) -> Cow<'a, str> {
        let normalized = if may_need_normalization(text) {
            NORMALIZATION.replace(text)
        } else {
            Cow::Borrowed(text)
        };
        let Some(region) = &self.regional else {
            return match self.first.replace(&normalized) {
                Cow::Borrowed(_) => normalized,
                Cow::Owned(out) => Cow::Owned(out),
            };
        };
        let mut out = String::new();
        let mut first_buf = String::new();
        let mut changed = false;
        let same_first = std::ptr::eq(region.segmentation, self.first);
        let mut push_second = |src_start: usize, first_str: &str, first_changed: bool| {
            if !changed && first_changed {
                out.reserve(normalized.len());
                out.push_str(&normalized[..src_start]);
                changed = true;
            }
            if changed {
                let last = region.second.write_changes(first_str, &mut out);
                out.push_str(&first_str[last..]);
            } else {
                let mut last = 0;
                region
                    .second
                    .matches(first_str, false, |start, end, replacement| {
                        if &first_str[start..end] != replacement {
                            if !changed {
                                out.reserve(normalized.len());
                                out.push_str(&normalized[..src_start]);
                                changed = true;
                            }
                            out.push_str(&first_str[last..start]);
                            out.push_str(replacement);
                            last = end;
                        }
                    });
                if changed {
                    out.push_str(&first_str[last..]);
                }
            }
        };

        if same_first && self.first.words_single_char {
            // Single pass: resolve both phrase segmentation and single-character first-stage
            // replacements in one traversal of `self.first`.
            let bytes = normalized.as_bytes();
            let no_ascii = self.first.page_dir[0] == 0;
            let mut i = 0usize;
            let mut gap_start = 0usize;
            let mut gap_changed = false;
            let mut description_ends = None;
            while i < bytes.len() {
                let b = bytes[i];
                if b < 0x80 && no_ascii {
                    if gap_changed {
                        first_buf.push(b as char);
                    }
                    i += 1;
                    continue;
                }
                let (ch, clen) = if b < 0x80 {
                    (b as char, 1)
                } else {
                    let ch = normalized[i..].chars().next().unwrap();
                    (ch, ch.len_utf8())
                };
                let (phrase, single_val) = self.first.match_prefix_with_single(&normalized[i..], ch);
                if let Some((plen, pval)) = phrase {
                    if gap_start < i {
                        let gap_str = if gap_changed {
                            first_buf.as_str()
                        } else {
                            &normalized[gap_start..i]
                        };
                        push_second(gap_start, gap_str, gap_changed);
                        first_buf.clear();
                        gap_changed = false;
                    }
                    let src = &normalized[i..i + plen];
                    push_second(i, pval, pval != src);
                    i += plen;
                    gap_start = i;
                } else if single_val.is_none() && description_arity(ch) != 0 {
                    let end = description_ends
                        .get_or_insert_with(|| description_boundaries(&normalized))[i];
                    if gap_changed {
                        first_buf.push_str(&normalized[i..end]);
                    }
                    i = end;
                } else {
                    let src = &normalized[i..i + clen];
                    if let Some(val) = single_val {
                        if val != src {
                            if !gap_changed {
                                first_buf.clear();
                                if first_buf.capacity() == 0 {
                                    first_buf.reserve(normalized.len());
                                }
                                first_buf.push_str(&normalized[gap_start..i]);
                                gap_changed = true;
                            }
                            first_buf.push_str(val);
                        } else if gap_changed {
                            first_buf.push_str(src);
                        }
                    } else if gap_changed {
                        first_buf.push_str(src);
                    }
                    i += clen;
                }
            }
            if gap_start < normalized.len() {
                let gap_str = if gap_changed {
                    first_buf.as_str()
                } else {
                    &normalized[gap_start..]
                };
                push_second(gap_start, gap_str, gap_changed);
            }
            if !changed {
                return normalized;
            }
            return Cow::Owned(out);
        }

        let mut last = 0;
        region
            .segmentation
            .matches(&normalized, true, |start, end, val| {
                if last < start {
                    let src = &normalized[last..start];
                    first_buf.clear();
                    let flast = self.first.write_changes(src, &mut first_buf);
                    if flast == 0 {
                        push_second(last, src, false);
                    } else {
                        first_buf.push_str(&src[flast..]);
                        push_second(last, first_buf.as_str(), true);
                    }
                }
                if same_first {
                    let src = &normalized[start..end];
                    push_second(start, val, val != src);
                } else {
                    let src = &normalized[start..end];
                    first_buf.clear();
                    let flast = self.first.write_changes(src, &mut first_buf);
                    if flast == 0 {
                        push_second(start, src, false);
                    } else {
                        first_buf.push_str(&src[flast..]);
                        push_second(start, first_buf.as_str(), true);
                    }
                }
                last = end;
            });
        if last < normalized.len() {
            let src = &normalized[last..];
            first_buf.clear();
            let flast = self.first.write_changes(src, &mut first_buf);
            if flast == 0 {
                push_second(last, src, false);
            } else {
                first_buf.push_str(&src[flast..]);
                push_second(last, first_buf.as_str(), true);
            }
        }
        if !changed {
            return normalized;
        }
        Cow::Owned(out)
    }

    pub fn convert(&self, text: &str) -> String {
        self.convert_cow(text).into_owned()
    }

    /// JavaScript strings can contain lone UTF-16 surrogates. Like U+FFFD they are unmatched
    /// single code points. Restore each original code unit after conversion, including literal
    /// replacement characters (none of the twelve dictionaries consumes or produces U+FFFD).
    pub fn convert_utf16(&self, units: &[u16]) -> Vec<u16> {
        if let Ok(text) = String::from_utf16(units) {
            return match self.convert_cow(&text) {
                Cow::Borrowed(_) => units.to_vec(),
                Cow::Owned(converted) => {
                    let mut out = Vec::with_capacity(units.len());
                    out.extend(converted.encode_utf16());
                    out
                }
            };
        }
        let mut originals = char::decode_utf16(units.iter().copied()).filter_map(|ch| match ch {
            Ok(char::REPLACEMENT_CHARACTER) => Some(0xfffd),
            Err(e) => Some(e.unpaired_surrogate()),
            _ => None,
        });
        let lossy = String::from_utf16_lossy(units);
        let converted = self.convert_cow(&lossy);
        let mut out = Vec::with_capacity(units.len());
        out.extend(converted.encode_utf16().map(|unit| {
            if unit == 0xfffd {
                originals.next().unwrap()
            } else {
                unit
            }
        }));
        out
    }
}

static T2S: LazyLock<Converter> = LazyLock::new(|| Converter::simple(&SIMPLIFIED));
static S2T: LazyLock<Converter> = LazyLock::new(|| Converter::simple(&TRADITIONAL));
static S2HK: LazyLock<Converter> =
    LazyLock::new(|| Converter::regional(&TRADITIONAL, &TRADITIONAL, &HONG_KONG));
static S2TW: LazyLock<Converter> =
    LazyLock::new(|| Converter::regional(&TRADITIONAL, &TRADITIONAL, &TAIWAN));
static TW2S: LazyLock<Converter> =
    LazyLock::new(|| Converter::regional(&SIMPLIFIED, &FROM_TAIWAN, &SIMPLIFIED));

pub fn converter(mode: &str) -> Result<&'static Converter, String> {
    Ok(match mode {
        "t2s" => &T2S,
        "s2t" => &S2T,
        "s2hk" => &S2HK,
        "s2tw" => &S2TW,
        "tw2s" => &TW2S,
        _ => return Err(format!("EINVAL: unknown OpenCC conversion {mode}")),
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn phrases_regions_and_scalar_boundaries() {
        for (mode, input, expected) in [
            ("t2s", "頭髮乾淨", "头发干净"),
            ("s2t", "一只手表", "一隻手錶"),
            ("s2hk", "里面", "裏面"),
            ("s2tw", "台湾语言", "臺灣語言"),
            ("tw2s", "臺灣語言", "台湾语言"),
            ("s2t", "𠮷⿰言马车", "𠮷⿰言马車"),
        ] {
            let cc = converter(mode).unwrap();
            assert_eq!(cc.convert(input), expected);
            assert_eq!(cc.convert(""), "");
        }
        assert!(converter("unknown").is_err());
    }

    #[test]
    fn complete_and_incomplete_nested_descriptions_keep_their_original_boundaries() {
        let cc = converter("s2t").unwrap();
        assert_eq!(cc.convert("⿰⿱车"), "⿰⿱车");
        let expression = "⿰".repeat(256) + &"车".repeat(257);
        assert_eq!(cc.convert(&(expression.clone() + "龙")), expression + "龍");
    }

    #[test]
    fn normalization_fast_path_covers_all_compatibility_keys() {
        let bytes = zstd::decode_all(NORMALIZE[0]).unwrap();
        let raw = std::str::from_utf8(&bytes).unwrap();
        let t2s = converter("t2s").unwrap();
        let mut count = 0usize;
        for entry in raw.split('|') {
            let (key, expected_norm) = entry.split_once(' ').unwrap();
            assert!(
                may_need_normalization(key),
                "fast path missed compatibility key {key:?}"
            );
            assert_eq!(NORMALIZATION.replace(key).as_ref(), expected_norm);
            count += 1;
        }
        assert_eq!(count, 1002);
        assert!(!may_need_normalization("今天天气很好，Hello! 🙂"));
        // Compatibility ideograph inside vs outside an Ideographic Description Sequence.
        assert_eq!(t2s.convert("豈"), "岂");
        assert_eq!(t2s.convert("⿰豈車"), "⿰豈車");
    }

    #[test]
    fn regional_single_pass_cow_borrowing_and_utf16_surrogates() {
        for mode in ["t2s", "s2t", "s2hk", "s2tw", "tw2s"] {
            let cc = converter(mode).unwrap();
            assert!(matches!(cc.convert_cow("Hello 123! 🙂"), Cow::Borrowed(_)));
            assert!(matches!(cc.convert_cow(""), Cow::Borrowed(_)));
        }
        // Regional conversions with phrases, single-char gaps, identity phrases, and IDS.
        assert_eq!(converter("s2hk").unwrap().convert("里面一只手表𠮷⿰言马车"), "裏面一隻手錶𠮷⿰言马車");
        assert_eq!(converter("s2tw").unwrap().convert("里面一只手表台湾语言𠮷⿰言马车"), "裡面一隻手錶臺灣語言𠮷⿰言马車");
        assert_eq!(converter("tw2s").unwrap().convert("裡面一隻手錶臺灣語言"), "里面一只手表台湾语言");
        // Verify ASCII-prefixed phrase keys in STPhrases_GeneratedFromRegionalPhrases work.
        let bytes = zstd::decode_all(ST_PHRASES[1]).unwrap();
        let raw = std::str::from_utf8(&bytes).unwrap();
        let s2t = converter("s2t").unwrap();
        let s2tw = converter("s2tw").unwrap();
        for entry in raw.split('|') {
            let (key, _) = entry.split_once(' ').unwrap();
            if key.as_bytes()[0] < 0x80 {
                assert_eq!(s2t.convert(key), s2tw.convert(key));
            }
        }

        // UTF-16 valid unchanged fast path, converted path, and lone surrogates + literal U+FFFD.
        let s2t = converter("s2t").unwrap();
        let unchanged: Vec<u16> = "Hello 🙂".encode_utf16().collect();
        assert_eq!(s2t.convert_utf16(&unchanged), unchanged);

        let mut units: Vec<u16> = "一只".encode_utf16().collect();
        units.push(0xD800); // lone high surrogate
        units.push(0xFFFD); // literal replacement char
        units.extend("手表".encode_utf16());
        units.push(0xDC00); // lone low surrogate
        let mut expected: Vec<u16> = "一隻".encode_utf16().collect();
        expected.push(0xD800);
        expected.push(0xFFFD);
        expected.extend("手錶".encode_utf16());
        expected.push(0xDC00);
        assert_eq!(s2t.convert_utf16(&units), expected);
    }
}
