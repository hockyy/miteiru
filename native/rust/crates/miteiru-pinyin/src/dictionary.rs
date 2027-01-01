use std::sync::LazyLock;

const LEN_BITS: u32 = 10;
const LEN_MASK: u32 = (1 << LEN_BITS) - 1;

#[derive(Copy, Clone, Default)]
struct Span(u32);

impl Span {
    #[inline]
    fn new(start: usize, len: usize) -> Self {
        assert!(len > 0 && len <= LEN_MASK as usize);
        assert!(start < (1usize << (32 - LEN_BITS)));
        Self(((start as u32) << LEN_BITS) | (len as u32))
    }

    #[inline]
    fn is_empty(self) -> bool {
        self.0 == 0
    }

    #[inline]
    fn resolve(self, source: &'static str) -> &'static str {
        let start = (self.0 >> LEN_BITS) as usize;
        let len = (self.0 & LEN_MASK) as usize;
        &source[start..start + len]
    }
}

#[derive(Copy, Clone)]
struct PatternEntry {
    pinyin: Span,
    length: u16,
    is_rule: bool,
    next_output: u32,
}

impl PatternEntry {
    #[inline]
    fn probability(self) -> f64 {
        if self.is_rule {
            1e-12
        } else {
            2e-8
        }
    }
}

#[derive(Copy, Clone, Default)]
struct Node {
    edge_start: u32,
    fail: u32,
    output: u32,
}

pub(crate) struct Dictionary {
    source: &'static str,
    char_page_dir: [u8; 256],
    char_pages: Box<[[Span; 256]]>,
    char_astral: Box<[(char, Span)]>,
    root_page_dir: [u8; 256],
    root_pages: Box<[[u16; 256]]>,
    root_astral: Box<[(char, u32)]>,
    child_base: u32,
    nodes: Box<[Node]>,
    edge_chars: Box<[char]>,
    patterns: Box<[PatternEntry]>,
}

fn unpack(data: &[u8]) -> Box<str> {
    let bytes = zstd::stream::decode_all(data).expect("embedded pinyin dictionary");
    String::from_utf8(bytes)
        .expect("pinyin dictionary UTF-8")
        .into_boxed_str()
}

static SOURCE: LazyLock<Box<str>> =
    LazyLock::new(|| unpack(include_bytes!("../dictionary.tsv.zst")));
pub(crate) static DICTIONARY: LazyLock<Dictionary> = LazyLock::new(|| Dictionary::build(&SOURCE));

static WORD_SOURCE: LazyLock<Box<str>> =
    LazyLock::new(|| unpack(include_bytes!("../words.tsv.zst")));
/// Whole words and how CC-CEDICT reads them (scripts/data/buildMandarinWords.ts). They are for words
/// a tokenizer has cut, and never choose where a phrase begins or ends.
pub(crate) static WORDS: LazyLock<Dictionary> = LazyLock::new(|| Dictionary::build(&WORD_SOURCE));

/// A word of the dictionary in a text: where it starts and ends, in characters, and its reading.
pub(crate) struct Found {
    pub start: usize,
    pub end: usize,
    pub reading: &'static str,
}

#[derive(Copy, Clone)]
struct Hit {
    start: u32,
    pattern: u32,
}

#[derive(Copy, Clone)]
struct Path {
    probability: f64,
    decimal: u32,
    hit_idx: u32,
}

impl Path {
    const UNSET: Self = Self {
        probability: 0.0,
        decimal: u32::MAX,
        hit_idx: u32::MAX,
    };
}

#[inline]
fn choose(slot: &mut Path, mut candidate: Path) {
    if candidate.probability < 1e-300 {
        candidate.probability *= 1e300;
        candidate.decimal += 1;
    }
    if candidate.decimal < slot.decimal
        || (candidate.decimal == slot.decimal && candidate.probability >= slot.probability)
    {
        *slot = candidate;
    }
}

struct RawPattern {
    word: &'static str,
    pinyin: Span,
    length: u16,
    is_rule: bool,
    seq: u32,
}

const STACK_CHARS: usize = 64;
const STACK_HITS: usize = 64;

#[allow(clippy::large_enum_variant)]
enum HitsBuf {
    Stack { buf: [Hit; STACK_HITS], len: usize },
    Heap(Vec<Hit>),
}

impl HitsBuf {
    #[inline]
    fn new() -> Self {
        Self::Stack {
            buf: [Hit {
                start: 0,
                pattern: 0,
            }; STACK_HITS],
            len: 0,
        }
    }

    #[inline]
    fn push(&mut self, hit: Hit) {
        match self {
            Self::Stack { buf, len } => {
                if *len < STACK_HITS {
                    buf[*len] = hit;
                    *len += 1;
                } else {
                    let mut v = Vec::with_capacity(STACK_HITS * 2);
                    v.extend_from_slice(buf);
                    v.push(hit);
                    *self = Self::Heap(v);
                }
            }
            Self::Heap(v) => v.push(hit),
        }
    }

    #[inline]
    fn as_slice(&self) -> &[Hit] {
        match self {
            Self::Stack { buf, len } => &buf[..*len],
            Self::Heap(v) => v.as_slice(),
        }
    }
}

impl Dictionary {
    #[cfg(test)]
    pub fn syllables(&self) -> impl Iterator<Item = &'static str> + '_ {
        let source = self.source;
        self.char_pages
            .iter()
            .flat_map(|page| page.iter().copied())
            .filter(|span| !span.is_empty())
            .chain(self.char_astral.iter().map(|&(_, span)| span))
            .chain(self.patterns.iter().map(|p| p.pinyin))
            .map(move |span| span.resolve(source))
            .flat_map(|readings| readings.split(' '))
            .chain(["", "yi", "bu", "yí", "yì", "bú", "liǎo", "tóng"])
    }

    fn build(data: &'static str) -> Self {
        let base = data.as_ptr() as usize;
        let mut char_page_dir = [0u8; 256];
        let mut char_pages: Vec<[Span; 256]> = Vec::new();
        let mut char_astral_raw: Vec<(char, Span, u32)> = Vec::new();
        let mut raw_patterns: Vec<RawPattern> = Vec::with_capacity(4200);
        let mut seq = 0u32;

        for line in data.lines() {
            let mut fields = line.split('\t');
            let size = fields.next().unwrap();
            let word = fields.next().unwrap();
            let pinyin = fields.next().unwrap();
            let py_span = Span::new(pinyin.as_ptr() as usize - base, pinyin.len());
            if size == "1" {
                let ch = word.chars().next().unwrap();
                let code = ch as u32;
                if code <= 0xFFFF {
                    let page_idx = (code >> 8) as usize;
                    let slot = if char_page_dir[page_idx] == 0 {
                        char_pages.push([Span::default(); 256]);
                        char_page_dir[page_idx] = char_pages.len() as u8;
                        char_pages.len() - 1
                    } else {
                        char_page_dir[page_idx] as usize - 1
                    };
                    char_pages[slot][(code & 0xFF) as usize] = py_span;
                } else {
                    char_astral_raw.push((ch, py_span, seq));
                }
                seq += 1;
                continue;
            }
            let is_rule = size == "0";
            let length: u16 = if is_rule {
                word.chars().count() as u16
            } else {
                size.parse().unwrap()
            };
            raw_patterns.push(RawPattern {
                word,
                pinyin: py_span,
                length,
                is_rule,
                seq,
            });
            seq += 1;
        }

        char_astral_raw.sort_unstable_by(|a, b| a.0.cmp(&b.0).then(a.2.cmp(&b.2)));
        let mut char_astral: Vec<(char, Span)> = Vec::with_capacity(char_astral_raw.len());
        for i in 0..char_astral_raw.len() {
            if i + 1 == char_astral_raw.len() || char_astral_raw[i].0 != char_astral_raw[i + 1].0 {
                char_astral.push((char_astral_raw[i].0, char_astral_raw[i].1));
            }
        }

        // For duplicate patterns, non-rules (2e-8) beat rules (1e-12), and ties go to the later entry.
        raw_patterns.sort_unstable_by(|a, b| {
            a.word
                .cmp(b.word)
                .then((!a.is_rule).cmp(&(!b.is_rule)))
                .then(a.seq.cmp(&b.seq))
        });
        let mut unique = 0usize;
        for i in 0..raw_patterns.len() {
            if i + 1 == raw_patterns.len() || raw_patterns[i].word != raw_patterns[i + 1].word {
                raw_patterns.swap(unique, i);
                unique += 1;
            }
        }
        raw_patterns.truncate(unique);

        let mut root_page_dir = [0u8; 256];
        let mut root_pages: Vec<[u16; 256]> = Vec::new();
        let mut root_astral: Vec<(char, u32)> = Vec::new();
        let mut nodes: Vec<Node> = Vec::with_capacity(raw_patterns.len() * 2 + 2);
        nodes.push(Node::default());
        let mut queue: Vec<(usize, usize, usize)> = Vec::with_capacity(raw_patterns.len() * 2);

        let mut pos = 0usize;
        while pos < raw_patterns.len() {
            let first = raw_patterns[pos].word.chars().next().unwrap();
            let clen = first.len_utf8();
            let first_bytes = &raw_patterns[pos].word.as_bytes()[..clen];
            let lo = pos;
            pos += 1;
            while pos < raw_patterns.len()
                && raw_patterns[pos].word.as_bytes().starts_with(first_bytes)
            {
                pos += 1;
            }
            let id = nodes.len() as u32;
            let code = first as u32;
            if code <= 0xFFFF {
                let page_idx = (code >> 8) as usize;
                let slot = if root_page_dir[page_idx] == 0 {
                    root_pages.push([0u16; 256]);
                    root_page_dir[page_idx] = root_pages.len() as u8;
                    root_pages.len() - 1
                } else {
                    root_page_dir[page_idx] as usize - 1
                };
                root_pages[slot][(code & 0xFF) as usize] =
                    u16::try_from(id).expect("BMP root id fits u16");
            } else {
                root_astral.push((first, id));
            }
            nodes.push(Node::default());
            queue.push((lo, pos, clen));
        }
        let child_base = nodes.len() as u32;

        let mut edge_chars: Vec<char> = Vec::with_capacity(raw_patterns.len() * 2);
        let mut patterns: Vec<PatternEntry> = Vec::with_capacity(raw_patterns.len());
        let mut q_idx = 0usize;
        while q_idx < queue.len() {
            let (mut lo, hi, depth) = queue[q_idx];
            let node_id = q_idx + 1;
            q_idx += 1;
            nodes[node_id].edge_start = edge_chars.len() as u32;
            if raw_patterns[lo].word.len() == depth {
                let pat = &raw_patterns[lo];
                patterns.push(PatternEntry {
                    pinyin: pat.pinyin,
                    length: pat.length,
                    is_rule: pat.is_rule,
                    next_output: 0,
                });
                nodes[node_id].output = patterns.len() as u32;
                lo += 1;
            }
            let mut p = lo;
            while p < hi {
                let rest = &raw_patterns[p].word[depth..];
                let ch = rest.chars().next().unwrap();
                let clen = ch.len_utf8();
                let ch_bytes = &rest.as_bytes()[..clen];
                let sub_lo = p;
                p += 1;
                while p < hi && raw_patterns[p].word.as_bytes()[depth..].starts_with(ch_bytes) {
                    p += 1;
                }
                edge_chars.push(ch);
                nodes.push(Node::default());
                queue.push((sub_lo, p, depth + clen));
            }
        }
        let num_nodes = nodes.len();
        nodes.push(Node {
            edge_start: edge_chars.len() as u32,
            fail: 0,
            output: 0,
        });

        let mut dict = Self {
            source: data,
            char_page_dir,
            char_pages: char_pages.into_boxed_slice(),
            char_astral: char_astral.into_boxed_slice(),
            root_page_dir,
            root_pages: root_pages.into_boxed_slice(),
            root_astral: root_astral.into_boxed_slice(),
            child_base,
            nodes: nodes.into_boxed_slice(),
            edge_chars: edge_chars.into_boxed_slice(),
            patterns: patterns.into_boxed_slice(),
        };

        // Aho-Corasick suffix and output links in BFS order (every parent precedes its children).
        for parent in 1..num_nodes {
            let edge_start = dict.nodes[parent].edge_start as usize;
            let edge_end = dict.nodes[parent + 1].edge_start as usize;
            let parent_fail = dict.nodes[parent].fail;
            for edge_idx in edge_start..edge_end {
                let ch = dict.edge_chars[edge_idx];
                let child = dict.child_base as usize + edge_idx;
                let mut suffix = parent_fail;
                let fail = loop {
                    if let Some(next) = dict.goto(suffix, ch) {
                        break next;
                    }
                    if suffix == 0 {
                        break 0;
                    }
                    suffix = dict.nodes[suffix as usize].fail;
                };
                dict.nodes[child].fail = fail;
                let fail_out = dict.nodes[fail as usize].output;
                let own_out = dict.nodes[child].output;
                if own_out != 0 {
                    dict.patterns[own_out as usize - 1].next_output = fail_out;
                } else {
                    dict.nodes[child].output = fail_out;
                }
            }
        }

        dict
    }

    #[inline]
    fn root_goto(&self, ch: char) -> Option<u32> {
        let code = ch as u32;
        if code <= 0xFFFF {
            let page = self.root_page_dir[(code >> 8) as usize];
            if page == 0 {
                return None;
            }
            let id = self.root_pages[page as usize - 1][(code & 0xFF) as usize] as u32;
            (id != 0).then_some(id)
        } else if self.root_astral.is_empty() {
            None
        } else {
            self.root_astral
                .binary_search_by_key(&ch, |&(c, _)| c)
                .ok()
                .map(|at| self.root_astral[at].1)
        }
    }

    #[inline]
    fn goto(&self, node: u32, ch: char) -> Option<u32> {
        if node == 0 {
            return self.root_goto(ch);
        }
        let start = self.nodes[node as usize].edge_start as usize;
        let end = self.nodes[node as usize + 1].edge_start as usize;
        if start == end {
            return None;
        }
        let edges = &self.edge_chars[start..end];
        let at = if edges.len() <= 8 {
            edges.iter().position(|&c| c == ch)
        } else {
            edges.binary_search(&ch).ok()
        };
        at.map(|k| self.child_base + start as u32 + k as u32)
    }

    #[inline]
    pub fn all(&self, ch: char) -> Option<&'static str> {
        let code = ch as u32;
        let span = if code <= 0xFFFF {
            let page = self.char_page_dir[(code >> 8) as usize];
            if page == 0 {
                return None;
            }
            self.char_pages[page as usize - 1][(code & 0xFF) as usize]
        } else if self.char_astral.is_empty() {
            return None;
        } else {
            let at = self
                .char_astral
                .binary_search_by_key(&ch, |&(c, _)| c)
                .ok()?;
            self.char_astral[at].1
        };
        (!span.is_empty()).then(|| span.resolve(self.source))
    }

    #[inline]
    pub fn first(&self, ch: char) -> Option<&'static str> {
        let readings = self.all(ch)?;
        Some(match readings.as_bytes().iter().position(|&b| b == b' ') {
            Some(pos) => &readings[..pos],
            None => readings,
        })
    }

    fn collect_hits(&self, chars: &[char]) -> HitsBuf {
        let mut node = 0u32;
        let mut hits = HitsBuf::new();
        for (i, &ch) in chars.iter().enumerate() {
            node = loop {
                if let Some(next) = self.goto(node, ch) {
                    break next;
                }
                if node == 0 {
                    break 0;
                }
                node = self.nodes[node as usize].fail;
            };
            let mut out = self.nodes[node as usize].output;
            while out != 0 {
                let pat = self.patterns[out as usize - 1];
                hits.push(Hit {
                    start: (i + 1 - pat.length as usize) as u32,
                    pattern: out - 1,
                });
                out = pat.next_output;
            }
        }
        hits
    }

    /// Every word of the dictionary in `chars`, by where it ends.
    pub fn words_in(&self, chars: &[char]) -> Vec<Found> {
        self.collect_hits(chars)
            .as_slice()
            .iter()
            .map(|hit| {
                let pattern = self.patterns[hit.pattern as usize];
                let start = hit.start as usize;
                Found {
                    start,
                    end: start + pattern.length as usize,
                    reading: pattern.pinyin.resolve(self.source),
                }
            })
            .collect()
    }

    fn solve_paths(&self, chars: &[char], hits: &[Hit], paths: &mut [Path]) {
        let len = chars.len();
        paths[len] = Path {
            probability: 1.0,
            decimal: 0,
            hit_idx: u32::MAX,
        };
        let mut hit_pos = hits.len();
        for i in (0..len).rev() {
            let suffix = paths[i + 1];
            while hit_pos > 0 {
                let hit = hits[hit_pos - 1];
                let pat = self.patterns[hit.pattern as usize];
                if hit.start as usize + pat.length as usize != i + 1 {
                    break;
                }
                choose(
                    &mut paths[hit.start as usize],
                    Path {
                        probability: pat.probability() * suffix.probability,
                        decimal: suffix.decimal,
                        hit_idx: (hit_pos - 1) as u32,
                    },
                );
                hit_pos -= 1;
            }
            // The unknown-character branch in 3.29.3 starts its decimal counter at zero.
            choose(
                &mut paths[i],
                Path {
                    probability: 1e-13 * suffix.probability,
                    decimal: 0,
                    hit_idx: u32::MAX,
                },
            );
        }
    }

    pub fn visit_text(
        &self,
        text: &str,
        mut single: impl FnMut(&Self, char, Option<char>, Option<char>) -> Option<&'static str>,
        mut emit: impl FnMut(char, Option<&'static str>),
    ) {
        if text.is_empty() {
            return;
        }
        let mut stack_chars = ['\0'; STACK_CHARS];
        let mut heap_chars: Vec<char> = Vec::new();
        let mut count = 0usize;
        for ch in text.chars() {
            if heap_chars.is_empty() && count < STACK_CHARS {
                stack_chars[count] = ch;
                count += 1;
            } else {
                if heap_chars.is_empty() {
                    heap_chars.reserve(STACK_CHARS * 2);
                    heap_chars.extend_from_slice(&stack_chars[..count]);
                }
                heap_chars.push(ch);
            }
        }
        let chars: &[char] = if heap_chars.is_empty() {
            &stack_chars[..count]
        } else {
            &heap_chars
        };

        let hits_buf = self.collect_hits(chars);
        let hits = hits_buf.as_slice();
        if hits.is_empty() {
            for (i, &ch) in chars.iter().enumerate() {
                emit(
                    ch,
                    single(
                        self,
                        ch,
                        i.checked_sub(1).map(|j| chars[j]),
                        chars.get(i + 1).copied(),
                    ),
                );
            }
            return;
        }

        let mut stack_paths = [Path::UNSET; STACK_CHARS + 1];
        let mut heap_paths: Vec<Path> = Vec::new();
        let paths: &mut [Path] = if chars.len() <= STACK_CHARS {
            &mut stack_paths[..=chars.len()]
        } else {
            heap_paths.resize(chars.len() + 1, Path::UNSET);
            &mut heap_paths
        };
        self.solve_paths(chars, hits, paths);

        let mut i = 0usize;
        while i < chars.len() {
            let path = paths[i];
            if path.hit_idx != u32::MAX {
                let hit = hits[path.hit_idx as usize];
                let pat = self.patterns[hit.pattern as usize];
                let plen = pat.length as usize;
                if plen > 1 {
                    let mut readings = pat.pinyin.resolve(self.source).split(' ');
                    for &ch in &chars[i..i + plen] {
                        emit(ch, Some(readings.next().unwrap_or("")));
                    }
                    i += plen;
                    continue;
                }
            }
            emit(
                chars[i],
                single(
                    self,
                    chars[i],
                    i.checked_sub(1).map(|j| chars[j]),
                    chars.get(i + 1).copied(),
                ),
            );
            i += 1;
        }
    }
}
