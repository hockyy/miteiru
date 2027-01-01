//! Words that IPADIC (2007) lacks: 令和, 洗濯物, 一晩中, the forms of 怖れる. In pieces they would read wrong or need two
//! lookups. The table is part of the program and is read where it lies, so it costs no loading time and
//! no memory of its own (data/ja-words.bin, made by scripts/data/buildJapaneseWords.ts, which says which
//! words of JMdict go in; licences in NOTICE).

use super::dictionary::Dictionary;
use crate::image::{i16_at, u32_at};
use std::cmp::Ordering;
use std::ops::Range;

static TABLE: &[u8] = include_bytes!("../../data/ja-words.bin");

/// Numbers before the tables: how many first characters, words, pairs of connection ids and bytes of
/// class text there are, and the pair of a plain noun.
const HEAD: usize = 5;
/// Bytes of a word's row: where its text starts, its pair, its cost, its class and two lengths.
const ROW: usize = 12;

pub(super) struct Words {
    table: &'static [u8],
    firsts: usize,
    /// Where the pairs, the rows and the texts start.
    pairs: usize,
    rows: usize,
    texts: usize,
    count: usize,
    /// Part of speech, and for an inflected form its ending and that of the dictionary form.
    classes: Vec<&'static str>,
}

/// A word as the lattice weighs it.
#[derive(Clone, Copy)]
pub(super) struct Word {
    pub index: u32,
    pub left: u16,
    pub right: u16,
    pub cost: i16,
}

fn pair(ids: u32) -> (u16, u16) {
    (ids as u16, (ids >> 16) as u16)
}

impl Words {
    /// The words for a dictionary. One with other connection ids than the table was made for gets none.
    pub fn new(dictionary: &Dictionary) -> Self {
        let noun = dictionary.word("猫").next();
        let noun = noun.map(|entry| (entry.left, entry.right));
        Self::of(TABLE, |ids| noun == Some(ids))
    }

    fn of(table: &'static [u8], usable: impl Fn((u16, u16)) -> bool) -> Self {
        let number = |index| u32_at(table, index).unwrap_or_default();
        let fits = usable(pair(number(4)));
        let [firsts, count, pairs, text] = [0, 1, 2, 3].map(|index| number(index) as usize);
        let pairs_at = (HEAD + firsts * 2) * 4;
        let rows = pairs_at + pairs * 4;
        let classes = rows + count * ROW;
        let text = table.get(classes..classes + text).unwrap_or_default();
        Self {
            table,
            firsts: if fits { firsts } else { 0 },
            pairs: pairs_at,
            rows,
            texts: classes + text.len(),
            count,
            classes: std::str::from_utf8(text)
                .map_or_else(|_| Vec::new(), |text| text.lines().collect()),
        }
    }

    /// The words whose first character this is.
    fn starting_with(&self, first: char) -> Range<usize> {
        let (mut low, mut high) = (0, self.firsts);
        while low < high {
            let middle = (low + high) / 2;
            let at = |offset| u32_at(self.table, HEAD + middle * 2 + offset);
            match at(0).cmp(&Some(first as u32)) {
                Ordering::Less => low = middle + 1,
                Ordering::Greater => high = middle,
                Ordering::Equal => {
                    let next = if middle + 1 < self.firsts {
                        at(3)
                    } else {
                        None
                    };
                    return at(1).unwrap_or(0) as usize..next.map_or(self.count, |n| n as usize);
                }
            }
        }
        0..0
    }

    fn row(&self, index: usize) -> &'static [u8] {
        let start = self.rows + index * ROW;
        self.table.get(start..start + ROW).unwrap_or(&[0; ROW])
    }

    /// A word's spelling, and the kana of its reading as one byte each.
    fn text(&self, index: usize) -> (&'static [u8], &'static [u8]) {
        let row = self.row(index);
        let start = self.texts + u32_at(row, 0).unwrap_or(0) as usize;
        let (spelling, reading) = (usize::from(row[10]), usize::from(row[11]));
        self.table
            .get(start..start + spelling + reading)
            .map_or((&[], &[]), |text| text.split_at(spelling))
    }

    fn word(&self, index: usize) -> Word {
        let row = self.row(index);
        let ids = self.pairs / 4 + usize::from(u16::from_le_bytes([row[4], row[5]]));
        let (left, right) = pair(u32_at(self.table, ids).unwrap_or_default());
        Word {
            index: index as u32,
            left,
            right,
            cost: i16_at(row, 3).unwrap_or_default(),
        }
    }

    /// Every word that `tail` starts with, and its length in bytes.
    pub fn prefixes(&self, tail: &str, mut found: impl FnMut(usize, Word)) {
        let mut characters = tail.char_indices();
        let Some((_, first)) = characters.next() else {
            return;
        };
        let Some((start, second)) = characters.next() else {
            return;
        };
        let words = self.starting_with(first);
        // All words have two characters or more, and those that share two lie together.
        let two = &tail.as_bytes()[..start + second.len_utf8()];
        let (mut low, mut high) = (words.start, words.end);
        while low < high {
            let middle = (low + high) / 2;
            if self.text(middle).0 < two {
                low = middle + 1;
            } else {
                high = middle;
            }
        }
        for index in low..words.end {
            let (spelling, _) = self.text(index);
            if !spelling.starts_with(two) {
                break;
            }
            if tail.as_bytes().starts_with(spelling) {
                found(spelling.len(), self.word(index));
            }
        }
    }

    /// A word's part of speech, its dictionary form if that is another one, and its reading in katakana.
    pub fn details(&self, index: u32) -> (&'static str, Option<String>, String) {
        let index = index as usize;
        let row = self.row(index);
        let class = usize::from(u16::from_le_bytes([row[8], row[9]]));
        let mut class = self.classes.get(class).unwrap_or(&"名詞,一般").split('|');
        let (spelling, kana) = self.text(index);
        let base = (class.next().unwrap_or(""), class.next().zip(class.next()));
        let reading = kana
            .iter()
            .filter_map(|kana| char::from_u32(0x30a0 + u32::from(*kana)))
            .collect();
        let (part_of_speech, endings) = base;
        let base = endings.and_then(|(ending, plain)| {
            let stem = std::str::from_utf8(spelling).ok()?.strip_suffix(ending)?;
            Some(format!("{stem}{plain}"))
        });
        (part_of_speech, base, reading)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn words() -> Words {
        Words::of(TABLE, |_| true)
    }

    #[test]
    fn the_table_is_sorted_and_every_word_is_found() {
        let words = words();
        assert!(words.count > 10_000, "{}", words.count);
        let mut before: &[u8] = &[];
        for index in 0..words.count {
            let (spelling, reading) = words.text(index);
            assert!(before <= spelling, "row {index}");
            before = spelling;
            let spelling = std::str::from_utf8(spelling).unwrap();
            assert!(
                spelling.chars().count() >= 2 && !reading.is_empty(),
                "{spelling}"
            );
            let (part_of_speech, base, kana) = words.details(index as u32);
            let inflects = ["動詞", "形容詞", "助動詞"]
                .iter()
                .any(|class| part_of_speech.starts_with(class));
            assert_eq!(inflects, base.is_some(), "{spelling}");
            assert_eq!(
                part_of_speech.split(',').count(),
                if inflects { 6 } else { 2 },
                "{spelling}"
            );
            assert!(
                kana.chars().all(|c| matches!(c, 'ァ'..='ヶ' | 'ー')),
                "{spelling} {kana}"
            );
            let mut found = Vec::new();
            words.prefixes(&format!("{spelling}が"), |length, word| {
                assert!(word.left > 0 && word.right > 0, "{spelling}");
                found.push((length, word.index as usize));
            });
            assert!(found.contains(&(spelling.len(), index)), "{spelling}");
        }
    }

    #[test]
    fn prefixes_are_whole_characters_and_nothing_else_is_found() {
        let found = |tail: &str| {
            let mut found = Vec::new();
            words().prefixes(tail, |length, _| found.push(tail[..length].to_string()));
            found
        };
        assert_eq!(found("洗濯物を干す"), ["洗濯物"]);
        assert_eq!(found("令和の時代"), ["令和"]);
        for tail in ["", "令", "がある", "令夏", "\u{10ffff}a", "\0\0"] {
            assert!(found(tail).is_empty(), "{tail}");
        }
    }

    #[test]
    fn another_dictionary_gets_no_words() {
        let words = Words::of(TABLE, |_| false);
        words.prefixes("令和の時代", |_, _| panic!("found a word"));
    }
}
