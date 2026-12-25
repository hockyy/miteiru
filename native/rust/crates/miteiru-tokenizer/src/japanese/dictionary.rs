//! IPADIC as the lattice reads it: compact tables, in memory or in a mapped snapshot.
//!
//! kuromoji's files keep a 90-byte line of text for each of 392,000 entries, and reach an entry
//! through two more tables. Here a word's entries lie together, four bytes each, right behind the
//! trie, because the lattice weighs dozens of them for each one it picks. What only a picked word
//! needs (its forms, readings and id) is packed apart.
//!
//! Nothing in a table is trusted: a damaged one gives a wrong word or none, never a panic.

use super::kuromoji::{short, Entries, Files};
use super::text::{push_number, push_text, take_number, Text};
use crate::image::{i16_at, u32_at, Image, Table};
use std::collections::HashMap;
use std::ops::Range;

/// Cells that share a starting point for entry positions.
const BLOCK: usize = 4096;
/// Details from one listed position to the next.
const STRIDE: usize = 8;
/// Set on an entry when another one of the same word follows. The bits below it are its context.
const MORE: u32 = 0x8000;
/// Entries of one word: more than any dictionary has, few enough to bound a damaged table.
const MAX_WORD_ENTRIES: usize = 1024;
/// How far back a two-byte distance reaches. Children are nearly always further on, where the rest of
/// its range goes.
const BEHIND: i32 = 4096;
/// Characters on a page of `roots`, and the pages Unicode has.
const PAGE: usize = 0x100;
const PAGES: usize = 0x1100;
/// Three numbers: both connection ids, then where the text starts and ends.
const CONTEXT: usize = 12;

// Which strings an entry's details have.
const OWN_BASE: u8 = 1;
const READING: u8 = 2;
const OWN_PRONUNCIATION: u8 = 4;
/// It has a reading and no pronunciation. Without this, one that is missing equals the reading.
const NO_PRONUNCIATION: u8 = 8;

fn invalid(message: &str) -> String {
    format!("Invalid Japanese dictionary: {message}")
}

macro_rules! tables {
    ($($(#[$note:meta])* $field:ident: $name:literal,)*) => {
        #[derive(Clone)]
        pub(super) struct Tables {
            $($(#[$note])* $field: Table,)*
        }

        impl Tables {
            pub fn from_image(image: &Image) -> Result<Self, String> {
                Ok(Self { $($field: image.table($name)?,)* })
            }

            /// Each table with its name in a snapshot.
            pub fn list(&self) -> Vec<(&'static [u8; 4], &Table)> {
                vec![$(($name, &self.$field),)*]
            }
        }
    };
}

// The small tables come first, so that opening a snapshot reads one part of it.
tables! {
    /// A pair of connection ids and the parts of speech it stands for, in `context_text`.
    contexts: b"ctxt",
    context_text: b"ctxs",
    /// The categories of unknown words: their first entry, then flags.
    categories: b"catg",
    /// The entry that the positions in each block of cells count from.
    blocks: b"blok",
    /// Where a word's first character leads: a cell, and the distance to its children's base. It
    /// starts with where each page of characters is, or zero for a page no word starts on. This
    /// saves three steps per word, and all the cells far from their children are among them.
    roots: b"root",
    /// Each character's category.
    characters: b"char",
    /// kuromoji's double array with the same cells, but each one says how far it is from its
    /// parent and from its children's base: two bytes for each, or four if any distance needs it.
    /// The cell where a word ends says where its entries start instead.
    cells: b"cell",
    /// Each entry's context, [`MORE`] and cost.
    entries: b"entr",
    /// Connection costs, a row for each left id.
    matrix: b"matr",
    /// Where every eighth entry's details start.
    detail_index: b"dtix",
    details: b"dtal",
}

/// The numbers a snapshot keeps beside the tables.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(super) struct Sizes {
    pub right_count: usize,
    pub default_category: usize,
    /// Cells take four bytes per distance rather than two.
    pub wide: bool,
}

pub(super) struct Dictionary {
    tables: Tables,
    sizes: Sizes,
    // Copied out of their tables once: the lattice needs them for every candidate.
    ids: Vec<(u16, u16)>,
    categories: Vec<Category>,
}

#[derive(Clone, Copy)]
pub(super) struct Category {
    pub invoke: bool,
    pub group: bool,
    /// The first entry for unknown words of this category.
    pub first: usize,
}

/// An entry the lattice weighs.
#[derive(Clone, Copy)]
pub(super) struct Entry {
    pub index: u32,
    pub left: u16,
    pub right: u16,
    pub cost: i16,
}

/// The rest of an entry, for a word the lattice picked.
#[derive(Default)]
pub(super) struct Details<'a> {
    /// Part of speech, its three details, conjugation type and form, with commas between.
    pub context: &'a str,
    /// kuromoji's word id.
    pub id: u32,
    /// The dictionary form, when it is not the word itself.
    pub base: Option<String>,
    pub reading: Option<String>,
    pub pronunciation: Option<String>,
}

impl Dictionary {
    pub fn pack(files: Files) -> Result<Self, String> {
        let Files {
            cells,
            known,
            unknown,
            matrix,
            right_count,
            characters,
            categories,
            default_category,
        } = files;
        let (trie, known) = (Trie(&cells), &known);
        let mut count = 0;
        let mut blocks = Vec::with_capacity(cells.len() / BLOCK + 1);
        let mut words = Vec::new();
        for end in 0..cells.len() {
            if end % BLOCK == 0 {
                blocks.push(count);
            }
            if let Some((last, key)) = trie.word_end(end) {
                let ids = known.targets(key);
                if !ids.is_empty() {
                    words.push(Word {
                        end,
                        last,
                        ids,
                        first: count,
                    });
                    count += ids.len() as u32;
                }
            }
        }
        // Reading 392,000 lines of text is nearly all the work. The parts are put together in order,
        // so the tables are the same however many there are.
        let threads = std::thread::available_parallelism().map_or(1, |count| count.get().min(8));
        let mut packer = Packer::default();
        std::thread::scope(|scope| {
            let parts: Vec<_> = words
                .chunks(words.len().div_ceil(threads).max(1))
                .map(|words| {
                    scope.spawn(move || {
                        let mut part = Packer::default();
                        for word in words {
                            part.word(known, word.ids, |form| trie.spells(word.last, form))?;
                        }
                        Ok(part)
                    })
                })
                .collect();
            for part in parts {
                let part: Result<_, String> = part.join().map_err(|_| invalid("cannot pack"))?;
                packer.append(part?)?;
            }
            Ok::<_, String>(())
        })?;
        let mut category_table = Vec::new();
        for (id, category) in categories.iter().enumerate() {
            let flags = u32::from(category.invoke) | u32::from(category.group) << 1;
            category_table.extend([packer.entries.len() as u32, flags]);
            packer.word(&unknown, unknown.targets(id), |_| false)?;
        }
        let (roots, places) = trie.first_characters();
        let (cells, wide) = trie.distances(&words, &blocks, &places);
        let (contexts, context_text) = packer.contexts();
        let detail_index: Vec<_> = packer.starts.iter().copied().step_by(STRIDE).collect();
        let tables = Tables {
            contexts: bytes(&contexts).into(),
            context_text: context_text.into_bytes().into(),
            categories: bytes(&category_table).into(),
            blocks: bytes(&blocks).into(),
            roots: bytes(&roots).into(),
            characters: characters.into(),
            cells: cells.into(),
            entries: bytes(&packer.entries).into(),
            matrix: matrix.into(),
            detail_index: bytes(&detail_index).into(),
            details: packer.details.into(),
        };
        let sizes = Sizes {
            right_count,
            default_category,
            wide,
        };
        Self::open(tables, sizes)
    }

    /// Checks the small tables: enough that every connection cost a lookup asks for is in the matrix.
    pub fn open(tables: Tables, sizes: Sizes) -> Result<Self, String> {
        let row = sizes
            .right_count
            .checked_mul(2)
            .filter(|row| *row > 0 && !tables.matrix.is_empty() && tables.matrix.len() % row == 0)
            .ok_or_else(|| invalid("bad connection dimensions"))?;
        let left_count = tables.matrix.len() / row;
        let text = std::str::from_utf8(&tables.context_text)
            .map_err(|_| invalid("parts of speech are not UTF-8"))?;
        let mut ids = Vec::with_capacity(tables.contexts.len() / CONTEXT);
        for context in tables.contexts.chunks(CONTEXT) {
            let (pair, _) = u32_at(context, 0)
                .zip(text_span(context))
                .filter(|(_, span)| text.get(span.clone()).is_some())
                .ok_or_else(|| invalid("bad parts of speech"))?;
            let (left, right) = (pair as u16, (pair >> 16) as u16);
            if usize::from(left) >= left_count || usize::from(right) >= sizes.right_count {
                return Err(invalid("context outside matrix"));
            }
            ids.push((left, right));
        }
        let category = |row: &[u8]| {
            let flags = u32_at(row, 1)?;
            Some(Category {
                invoke: flags & 1 != 0,
                group: flags & 2 != 0,
                first: u32_at(row, 0)? as usize,
            })
        };
        let categories: Vec<_> = tables.categories.chunks(8).filter_map(category).collect();
        if sizes.default_category >= categories.len() {
            return Err(invalid("missing DEFAULT category"));
        }
        Ok(Self {
            tables,
            sizes,
            ids,
            categories,
        })
    }

    pub fn tables(&self) -> &Tables {
        &self.tables
    }

    pub fn sizes(&self) -> Sizes {
        self.sizes
    }

    /// The tables as plain slices, for one call's worth of lookups.
    pub fn reader(&self) -> Reader<'_> {
        Reader {
            cells: &self.tables.cells,
            wide: self.sizes.wide,
            roots: &self.tables.roots,
            blocks: &self.tables.blocks,
            entries: &self.tables.entries,
            matrix: &self.tables.matrix,
            row: self.sizes.right_count * 2,
            characters: &self.tables.characters,
            ids: &self.ids,
            categories: &self.categories,
            default_category: self.sizes.default_category,
        }
    }

    /// The first entry of exactly this word.
    pub fn first_entry(&self, word: &str) -> Option<usize> {
        let mut found = None;
        self.reader().prefixes(word, |length, first| {
            if length == word.len() {
                found = Some(first);
            }
        });
        found
    }

    /// The entries of exactly this word.
    pub fn word(&self, word: &str) -> impl Iterator<Item = Entry> + '_ {
        let first = self.first_entry(word);
        first
            .into_iter()
            .flat_map(|first| self.reader().entries(first))
    }

    pub fn details(&self, index: u32) -> Details<'_> {
        self.stored_details(index as usize).unwrap_or_default()
    }

    fn stored_details(&self, index: usize) -> Option<Details<'_>> {
        let context = (u32_at(&self.tables.entries, index)? & (MORE - 1)) as usize;
        let context = self.tables.contexts.get(context * CONTEXT..)?;
        let context = self.tables.context_text.get(text_span(context)?)?;
        let start = u32_at(&self.tables.detail_index, index / STRIDE)?;
        let mut rest = self.tables.details.get(start as usize..)?;
        for _ in 0..index % STRIDE {
            let (_, parts) = take_header(&mut rest)?;
            for _ in 0..(parts & (OWN_BASE | READING | OWN_PRONUNCIATION)).count_ones() {
                Text::take(&mut rest)?;
            }
        }
        let (id, parts) = take_header(&mut rest)?;
        let mut part = |flag: u8| match parts & flag {
            0 => Some(None),
            _ => Text::take(&mut rest)?.decode().map(Some),
        };
        let base = part(OWN_BASE)?;
        let reading = part(READING)?;
        let mut pronunciation = part(OWN_PRONUNCIATION)?;
        if parts & (OWN_PRONUNCIATION | NO_PRONUNCIATION) == 0 {
            pronunciation.clone_from(&reading);
        }
        Some(Details {
            context: std::str::from_utf8(context).ok()?,
            id: u32::try_from(id).ok()?.checked_mul(10)?,
            base,
            reading,
            pronunciation,
        })
    }

    pub fn memory_bytes(&self) -> usize {
        let tables = self.tables.list();
        let tables: usize = tables.iter().map(|(_, table)| table.heap_bytes()).sum();
        tables
            + self.ids.len() * size_of::<(u16, u16)>()
            + self.categories.len() * size_of::<Category>()
    }
}

fn bytes(numbers: &[u32]) -> Vec<u8> {
    numbers.iter().flat_map(|n| n.to_le_bytes()).collect()
}

/// Where a context's parts of speech are in their text.
fn text_span(context: &[u8]) -> Option<Range<usize>> {
    Some(u32_at(context, 1)? as usize..u32_at(context, 2)? as usize)
}

/// Takes an entry's id, a tenth of kuromoji's, and which strings follow it.
fn take_header(rest: &mut &[u8]) -> Option<(usize, u8)> {
    let id = take_number(rest)?;
    let (parts, strings) = rest.split_first()?;
    *rest = strings;
    Some((id, *parts))
}

#[derive(Clone, Copy)]
pub(super) struct Reader<'a> {
    cells: &'a [u8],
    wide: bool,
    roots: &'a [u8],
    blocks: &'a [u8],
    entries: &'a [u8],
    matrix: &'a [u8],
    row: usize,
    characters: &'a [u8],
    ids: &'a [(u16, u16)],
    categories: &'a [Category],
    default_category: usize,
}

impl<'a> Reader<'a> {
    /// How far a cell is from its parent, and from its children's base. A cell that nothing steps to
    /// has the lowest number for the first, which no step reaches.
    #[inline(always)]
    fn cell(&self, index: usize) -> Option<(i32, i32)> {
        if self.wide {
            let cell = self.cells.get(index.checked_mul(8)?..)?;
            let ([a, b, c, d], rest) = cell.split_first_chunk()?;
            let to = i32::from_le_bytes(*rest.first_chunk()?);
            Some((i32::from_le_bytes([*a, *b, *c, *d]), to))
        } else {
            let [a, b, c, d] = *self.cells.get(index.checked_mul(4)?..)?.first_chunk()?;
            let distance = |bytes| i32::from(u16::from_le_bytes(bytes)) - BEHIND;
            Some((distance([a, b]), distance([c, d])))
        }
    }

    fn root(&self, first: char) -> Option<(usize, i32)> {
        let character = first as usize;
        let page = u32_at(self.roots, character / PAGE).filter(|page| *page != 0)?;
        let place = page as usize + character % PAGE * 2;
        let cell = u32_at(self.roots, place).filter(|cell| *cell != 0)?;
        Some((cell as usize, u32_at(self.roots, place + 1)? as i32))
    }

    /// Every dictionary word that `tail` starts with, shortest first: its length and first entry.
    pub fn prefixes(&self, tail: &str, mut found: impl FnMut(usize, usize)) {
        let Some(first) = tail.chars().next() else {
            return;
        };
        let Some((mut cell, mut base)) = self.root(first) else {
            return;
        };
        let mut end = first.len_utf8();
        loop {
            if tail.is_char_boundary(end) {
                if let Some(entry) = self.word_end(cell, base) {
                    found(end, entry);
                }
            }
            // A zero byte in the text must not step to the cell where a word ends.
            let Some(byte) = tail.as_bytes().get(end).filter(|byte| **byte != 0) else {
                return;
            };
            let step = base.wrapping_add(i32::from(*byte));
            let next = cell.wrapping_add_signed(step as isize);
            match self.cell(next) {
                Some((from, to)) if from == step => (cell, base) = (next, to),
                _ => return,
            }
            end += 1;
        }
    }

    /// The first entry of the word whose last byte leads to `cell`.
    #[inline(always)]
    fn word_end(&self, cell: usize, base: i32) -> Option<usize> {
        let end = cell.wrapping_add_signed(base as isize);
        let (from, entry) = self.cell(end)?;
        if from != base {
            return None;
        }
        let block = u32_at(self.blocks, end / BLOCK)? as usize;
        block.checked_add(usize::try_from(entry).ok()?)
    }

    /// A word's entries, from its first.
    pub fn entries(&self, first: usize) -> impl Iterator<Item = Entry> + 'a {
        let Self { entries, ids, .. } = *self;
        let mut next = Some(first);
        std::iter::from_fn(move || {
            let index = next?;
            let entry = u32_at(entries, index)?;
            next = (entry & MORE != 0).then_some(index + 1);
            Self::unpack(ids, index, entry)
        })
        .take(MAX_WORD_ENTRIES)
    }

    pub fn entry(&self, index: u32) -> Option<Entry> {
        let index = index as usize;
        Self::unpack(self.ids, index, u32_at(self.entries, index)?)
    }

    fn unpack(ids: &[(u16, u16)], index: usize, entry: u32) -> Option<Entry> {
        let (left, right) = *ids.get((entry & (MORE - 1)) as usize)?;
        Some(Entry {
            index: index as u32,
            left,
            right,
            cost: (entry >> 16) as i16,
        })
    }

    /// A character's category, with its number: neighbours of the same one group together.
    pub fn category(&self, character: char) -> (usize, Category) {
        let id = self
            .characters
            .get(character as usize)
            .map(|id| usize::from(*id))
            .filter(|id| *id < self.categories.len())
            .unwrap_or(self.default_category);
        (id, self.categories[id])
    }

    /// The costs of putting a word with this left id after each right id.
    #[inline(always)]
    pub fn connections(&self, left: u16) -> Connections<'a> {
        let start = usize::from(left) * self.row;
        Connections(self.matrix.get(start..start + self.row).unwrap_or_default())
    }
}

#[derive(Clone, Copy)]
pub(super) struct Connections<'a>(&'a [u8]);

impl Connections<'_> {
    #[inline(always)]
    pub fn after(&self, right: u16) -> i32 {
        i16_at(self.0, usize::from(right))
            .unwrap_or_default()
            .into()
    }
}

/// A word to pack: the cell it ends in, the cell of its last byte, kuromoji's ids of its entries, and
/// where the first of them goes.
struct Word<'a> {
    end: usize,
    last: usize,
    ids: &'a [u32],
    first: u32,
}

/// Entries and what belongs to them, gathered word by word.
#[derive(Default)]
struct Packer<'a> {
    entries: Vec<u32>,
    details: Vec<u8>,
    /// Where each entry's details start.
    starts: Vec<u32>,
    /// Every pair of connection ids with parts of speech, in the order they came up.
    contexts: Vec<(u16, u16, &'a str)>,
    numbers: HashMap<(u16, u16, &'a str), u32>,
}

impl<'a> Packer<'a> {
    /// Adds a word's entries. `is_word` says whether a dictionary form is the word itself.
    fn word(
        &mut self,
        source: &'a Entries,
        ids: &[u32],
        is_word: impl Fn(&str) -> bool,
    ) -> Result<(), String> {
        if ids.len() > MAX_WORD_ENTRIES {
            return Err(invalid("too many entries for one word"));
        }
        for (place, id) in ids.iter().enumerate() {
            let at = *id as usize;
            let feature = Feature::of(source.feature(*id));
            let number = |offset| short(&source.data, at + offset) as u16;
            let context = self.context((number(0), number(2), feature.context))?;
            let more = if place + 1 < ids.len() { MORE } else { 0 };
            self.entries
                .push(context | more | u32::from(number(4)) << 16);
            self.starts.push(self.details.len() as u32);

            let base = Some(feature.base).filter(|base| !is_word(base));
            let pronunciation = feature
                .pronunciation
                .filter(|_| feature.pronunciation != feature.reading);
            let silent = feature.pronunciation.is_none() && feature.reading.is_some();
            let parts = [
                (OWN_BASE, base),
                (READING, feature.reading),
                (OWN_PRONUNCIATION, pronunciation),
            ];
            let mut flags = if silent { NO_PRONUNCIATION } else { 0 };
            for (flag, text) in parts {
                flags |= if text.is_some() { flag } else { 0 };
            }
            push_number(&mut self.details, at / 10);
            self.details.push(flags);
            for text in parts.into_iter().filter_map(|(_, text)| text) {
                push_text(&mut self.details, text);
            }
        }
        Ok(())
    }

    fn context(&mut self, context: (u16, u16, &'a str)) -> Result<u32, String> {
        let count = self.contexts.len() as u32;
        let number = *self.numbers.entry(context).or_insert(count);
        if number == count {
            if count >= MORE {
                return Err(invalid("too many contexts"));
            }
            self.contexts.push(context);
        }
        Ok(number)
    }

    fn append(&mut self, part: Packer<'a>) -> Result<(), String> {
        let contexts = part
            .contexts
            .into_iter()
            .map(|context| self.context(context));
        let numbers = contexts.collect::<Result<Vec<_>, _>>()?;
        self.entries.extend(part.entries.into_iter().map(|entry| {
            let context = (entry & (MORE - 1)) as usize;
            entry & !(MORE - 1) | numbers[context]
        }));
        let start = self.details.len() as u32;
        self.starts
            .extend(part.starts.into_iter().map(|at| start + at));
        self.details.extend_from_slice(&part.details);
        Ok(())
    }

    /// The `contexts` table and its text, where each distinct string is once.
    fn contexts(&self) -> (Vec<u32>, String) {
        let mut text = String::new();
        let mut spans = HashMap::new();
        let mut table = Vec::with_capacity(self.contexts.len() * CONTEXT / 4);
        for (left, right, parts_of_speech) in &self.contexts {
            let span = *spans.entry(*parts_of_speech).or_insert_with(|| {
                let start = text.len() as u32;
                text.push_str(parts_of_speech);
                [start, text.len() as u32]
            });
            table.push(u32::from(*left) | u32::from(*right) << 16);
            table.extend(span);
        }
        (table, text)
    }
}

/// One line of kuromoji's features: the word, six fields of context, then its forms. A field the
/// line lacks reads as `*`, except for the reading and pronunciation.
struct Feature<'a> {
    context: &'a str,
    base: &'a str,
    reading: Option<&'a str>,
    pronunciation: Option<&'a str>,
}

impl<'a> Feature<'a> {
    fn of(line: &'a str) -> Self {
        let rest = line.split_once(',').map_or("*", |(_, rest)| rest);
        let (context, forms) = match rest.match_indices(',').nth(5) {
            Some((end, _)) => (&rest[..end], Some(&rest[end + 1..])),
            None => (rest, None),
        };
        let mut forms = forms.into_iter().flat_map(|forms| forms.split(','));
        Self {
            context,
            base: forms.next().unwrap_or("*"),
            reading: forms.next(),
            pronunciation: forms.next(),
        }
    }
}

/// kuromoji's double array: each cell's base and parent. A byte leads from a cell to its base plus
/// that byte, if the cell there has it as its parent. Byte zero leads to where a word ends.
#[derive(Clone, Copy)]
struct Trie<'a>(&'a [(i32, i32)]);

impl Trie<'_> {
    fn parent(&self, cell: usize) -> Option<usize> {
        let parent = usize::try_from(self.0[cell].1).ok()?;
        (parent != cell && parent < self.0.len()).then_some(parent)
    }

    /// The byte that leads to `cell` from its parent.
    fn byte(&self, parent: usize, cell: usize) -> i64 {
        cell as i64 - i64::from(self.0[parent].0)
    }

    fn step(&self, from: usize, byte: u8) -> Option<usize> {
        let next = usize::try_from(i64::from(self.0[from].0) + i64::from(byte)).ok()?;
        (next < self.0.len() && self.parent(next) == Some(from)).then_some(next)
    }

    /// If a word ends in `cell`, the cell of its last byte and the key of its entries.
    fn word_end(&self, cell: usize) -> Option<(usize, usize)> {
        let (value, _) = self.0[cell];
        let last = self.parent(cell).filter(|_| value < 0)?;
        (self.byte(last, cell) == 0).then_some((last, (-i64::from(value) - 1) as usize))
    }

    /// Whether the bytes that lead to `cell` are `text`.
    fn spells(&self, mut cell: usize, text: &str) -> bool {
        for byte in text.bytes().rev() {
            match self.parent(cell) {
                Some(parent) if self.byte(parent, cell) == i64::from(byte) => cell = parent,
                _ => return false,
            }
        }
        cell == 0
    }

    /// The `roots` table, and the place each cell's children count their distance from: the cell
    /// itself, or for a first character far from its children, a stand-in beside them. None for a
    /// cell inside a first character's bytes, which nothing reads any more.
    ///
    /// A stand-in is a cell that no byte leads on from, and stands in only once. So a place still
    /// belongs to one cell, and a distance to one parent.
    fn first_characters(&self) -> (Vec<u32>, Vec<Option<usize>>) {
        let cells = self.0.len();
        let mut taken = vec![false; cells];
        for parent in (0..cells).filter_map(|cell| self.parent(cell)) {
            taken[parent] = true;
        }
        let mut places: Vec<_> = (0..cells).map(Some).collect();
        places[0] = None;
        let mut roots = vec![0; PAGES];
        // Four-byte characters are most of Unicode, and IPADIC has no word that starts with one.
        let last = if (0xf0..=0xf4).any(|lead| self.step(0, lead).is_some()) {
            char::MAX
        } else {
            '\u{ffff}'
        };
        for character in '\u{1}'..=last {
            let mut buffer = [0; 4];
            let mut bytes = character.encode_utf8(&mut buffer).bytes();
            let mut cell = 0;
            while let Some(next) = bytes.next().and_then(|byte| self.step(cell, byte)) {
                cell = next;
                if bytes.len() > 0 {
                    places[cell] = None;
                    continue;
                }
                let base = i64::from(self.0[cell].0);
                let mut place = cell;
                if !near(base + i64::from(u8::MAX) - cell as i64) {
                    let beside = (0..i64::from(BEHIND) / 2).flat_map(|n| [base + n, base - n]);
                    let free = beside
                        .filter_map(|place| usize::try_from(place).ok())
                        .find(|place| taken.get(*place) == Some(&false));
                    if let Some(free) = free {
                        taken[free] = true;
                        place = free;
                    }
                }
                places[cell] = Some(place);
                let page = character as usize / PAGE;
                if roots[page] == 0 {
                    roots[page] = roots.len() as u32;
                    roots.resize(roots.len() + PAGE * 2, 0);
                }
                let at = roots[page] as usize + character as usize % PAGE * 2;
                roots[at] = place as u32;
                roots[at + 1] = (base - place as i64) as i32 as u32;
                break;
            }
        }
        (roots, places)
    }

    /// The `cells` table, and whether it takes four bytes per distance.
    fn distances(
        &self,
        words: &[Word],
        blocks: &[u32],
        places: &[Option<usize>],
    ) -> (Vec<u8>, bool) {
        let mut words = words.iter().peekable();
        let distances: Vec<(Option<i64>, i64)> = (0..self.0.len())
            .map(|cell| {
                let word = words.next_if(|word| word.end == cell);
                let parent = self
                    .parent(cell)
                    .filter(|parent| word.is_some() || self.byte(*parent, cell) != 0);
                let Some(place) = parent.and_then(|parent| places[parent]) else {
                    return (None, 0);
                };
                let to = match word {
                    Some(word) => i64::from(word.first - blocks[cell / BLOCK]),
                    None => i64::from(self.0[cell].0) - cell as i64,
                };
                (Some(cell as i64 - place as i64), to)
            })
            .collect();
        let wide = !distances
            .iter()
            .all(|(from, to)| from.is_none_or(near) && near(*to));
        let mut cells = Vec::with_capacity(distances.len() * if wide { 8 } else { 4 });
        for (from, to) in distances {
            if wide {
                let from = from.map_or(i32::MIN, |from| from as i32);
                cells.extend_from_slice(&from.to_le_bytes());
                cells.extend_from_slice(&(to as i32).to_le_bytes());
            } else {
                let stored = |distance: i64| ((distance + i64::from(BEHIND)) as u16).to_le_bytes();
                cells.extend_from_slice(&from.map_or([0; 2], stored));
                cells.extend_from_slice(&stored(to));
            }
        }
        (cells, wide)
    }
}

/// Whether a distance fits two bytes, without the lowest one: that means no parent.
fn near(distance: i64) -> bool {
    (1..=i64::from(u16::MAX)).contains(&(distance + i64::from(BEHIND)))
}

#[cfg(test)]
mod tests {
    use super::super::fixture::{load, TEXTS, WORDS};
    use super::*;

    /// Every word, entry and detail the dictionary finds, against a plain search of the list.
    fn check(dictionary: &Dictionary) {
        let reader = dictionary.reader();
        for text in TEXTS {
            for (start, _) in text.char_indices() {
                let tail = &text[start..];
                let mut expected: Vec<_> =
                    WORDS.iter().filter(|row| tail.starts_with(row.0)).collect();
                expected.sort_by_key(|row| row.0.len());
                let mut found = Vec::new();
                reader.prefixes(tail, |length, first| {
                    found.extend(reader.entries(first).map(|entry| (length, entry)));
                });
                assert_eq!(found.len(), expected.len(), "{tail:?}");
                for ((length, entry), (word, left, right, cost, features)) in
                    found.iter().zip(expected)
                {
                    assert_eq!(
                        (&tail[..*length], entry.left, entry.right, entry.cost),
                        (*word, *left, *right, *cost)
                    );
                    let details = dictionary.details(entry.index);
                    let fields: Vec<_> = features.split(',').collect();
                    assert_eq!(
                        details.context,
                        fields[..fields.len().min(6)].join(","),
                        "{word}"
                    );
                    let base = details.base.as_deref().unwrap_or(word);
                    assert_eq!(base, *fields.get(6).unwrap_or(&"*"), "{word}");
                    assert_eq!(details.reading.as_deref(), fields.get(7).copied(), "{word}");
                    assert_eq!(
                        details.pronunciation.as_deref(),
                        fields.get(8).copied(),
                        "{word}"
                    );
                    assert_eq!(WORDS[details.id as usize / 10].4, *features, "{word}");
                }
            }
        }
        for (word, ..) in WORDS {
            assert!(dictionary.first_entry(word).is_some());
            assert!(dictionary.first_entry(&format!("{word}猫")).is_none());
        }
        assert!(["", "\0", "猫\0", "𠮟", "食", "\u{10ffff}"]
            .iter()
            .all(|word| dictionary.first_entry(word).is_none()));
    }

    #[test]
    fn packing_keeps_every_word_entry_and_detail() {
        let dictionary = Dictionary::pack(load(|_| 1)).unwrap();
        assert!(!dictionary.sizes().wide);
        check(&dictionary);
    }

    #[test]
    fn first_characters_far_from_their_children_still_fit_two_bytes() {
        // Three bytes in, a kana or kanji is complete; four bytes in, a rarer one.
        let far = load(|bytes| if matches!(bytes, 1..=4) { 90_000 } else { 1 });
        assert!(far.cells.len() > 1_000_000);
        let dictionary = Dictionary::pack(far).unwrap();
        check(&dictionary);
    }

    #[test]
    fn any_other_distant_cell_makes_the_table_wide() {
        let dictionary =
            Dictionary::pack(load(|bytes| if bytes == 6 { 70_000 } else { 1 })).unwrap();
        assert!(dictionary.sizes().wide);
        check(&dictionary);
    }

    #[test]
    fn a_stand_in_belongs_to_one_first_character() {
        let files = load(|bytes| if bytes == 3 { 70_000 } else { 1 });
        let (roots, places) = Trie(&files.cells).first_characters();
        let parents: Vec<_> = (0..files.cells.len())
            .filter_map(|cell| Trie(&files.cells).parent(cell))
            .collect();
        let stood_in: Vec<_> = places
            .iter()
            .enumerate()
            .filter_map(|(cell, place)| place.filter(|place| *place != cell))
            .collect();
        assert!(!stood_in.is_empty());
        for (index, place) in stood_in.iter().enumerate() {
            assert!(!parents.contains(place) && !stood_in[..index].contains(place));
            assert!(roots.contains(&(*place as u32)));
        }
    }

    #[test]
    fn open_refuses_connections_outside_the_matrix() {
        let dictionary = Dictionary::pack(load(|_| 1)).unwrap();
        let open = |change: &dyn Fn(&mut Tables, &mut Sizes)| {
            let (mut tables, mut sizes) = (dictionary.tables().clone(), dictionary.sizes());
            change(&mut tables, &mut sizes);
            Dictionary::open(tables, sizes).is_ok()
        };
        assert!(open(&|_, _| ()));
        assert!(!open(&|_, sizes| sizes.right_count = 0));
        assert!(!open(&|_, sizes| sizes.right_count = usize::MAX));
        assert!(!open(&|_, sizes| sizes.right_count = 2));
        assert!(!open(&|_, sizes| sizes.default_category = 9));
        assert!(!open(&|tables, _| tables.matrix = Vec::new().into()));
        assert!(!open(
            &|tables, _| tables.context_text = vec![0xff; 400].into()
        ));
        assert!(!open(
            &|tables, _| tables.contexts = tables.contexts[1..].to_vec().into()
        ));
        for (at, value) in [(0, 200), (2, 200), (4, 0xff), (9, 0xff), (11, 0xff)] {
            assert!(
                !open(&|tables, _| {
                    let mut contexts = tables.contexts.to_vec();
                    contexts[at] = value;
                    tables.contexts = contexts.into();
                }),
                "byte {at}"
            );
        }
    }
}
