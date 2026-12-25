//! JMdict's words and their inflection classes, which the suffix engine checks every join against.
//!
//! There are 430,000 of them and most lookups are misses: a line tries many possible dictionary forms
//! and few are words. So the index alone answers a miss, from one group of 16 bytes: where the
//! group's words start among the records, then a one-byte tag of each word's hash. Only a matching
//! tag leads to the records, which hold the class bits and the word itself, so a lookup is exact.

use super::text::{push_text, Text};
use crate::image::{u32_at, Table};
use std::collections::HashMap;

const GROUP: usize = 16;
const TAGS: usize = GROUP - 4;
/// Words per group on average. The rest is room for uneven groups, which spill into the next one.
const FILL: usize = 9;

/// Part of the snapshot format: change this and the version together.
fn hash(word: &str) -> u64 {
    let mix = |hash: u64, part: u64| {
        let product = u128::from(hash ^ part) * 0x9e37_79b9_7f4a_7c15;
        (product >> 64) as u64 ^ product as u64
    };
    let parts = word.as_bytes().chunks_exact(8);
    let mut last = [0; 8];
    last[..parts.remainder().len()].copy_from_slice(parts.remainder());
    let hash = parts.fold(word.len() as u64 + 1, |hash, part| {
        mix(hash, u64::from_le_bytes(part.try_into().unwrap()))
    });
    mix(mix(hash, u64::from_le_bytes(last)), 0xd6e8_feb8_6659_fd93)
}

/// The group a word belongs in. Rises with the hash, so words sorted by hash fill groups in order.
fn home(hash: u64, homes: usize) -> usize {
    ((hash >> 32) * homes as u64 >> 32) as usize
}

/// Zero marks a free place.
fn tag(hash: u64) -> u8 {
    (hash as u8).max(1)
}

/// Gathers words in any order, with repeats.
#[derive(Default)]
pub(super) struct Builder {
    text: String,
    words: Vec<Word>,
}

struct Word {
    hash: u64,
    start: u32,
    end: u32,
    conditions: u16,
}

impl Builder {
    pub fn add(&mut self, word: &str, conditions: u16) {
        let start = self.text.len() as u32;
        self.text.push_str(word);
        self.words.push(Word {
            hash: hash(word),
            start,
            end: self.text.len() as u32,
            conditions,
        });
    }

    /// A repeated word keeps the classes of all its entries.
    pub fn finish(self) -> Lemmas {
        let Self { text, mut words } = self;
        let spelling = |word: &Word| &text[word.start as usize..word.end as usize];
        words.sort_unstable_by(|left, right| {
            left.hash
                .cmp(&right.hash)
                .then_with(|| spelling(left).cmp(spelling(right)))
        });
        words.dedup_by(|later, earlier| {
            let same = later.hash == earlier.hash && spelling(later) == spelling(earlier);
            if same {
                earlier.conditions |= later.conditions;
            }
            same
        });
        let homes = words.len().div_ceil(FILL);
        let mut groups = Vec::with_capacity((homes + 1) * GROUP);
        let mut records = Vec::with_capacity(words.len() * 13);
        let mut free = 0;
        let open = |groups: &mut Vec<u8>, records: &[u8]| {
            groups.extend_from_slice(&(records.len() as u32).to_le_bytes());
            groups.extend_from_slice(&[0; TAGS]);
        };
        for word in &words {
            // A full group spills into the next, past the last home if it has to.
            while free == 0 || groups.len() / GROUP <= home(word.hash, homes) {
                open(&mut groups, &records);
                free = TAGS;
            }
            let place = groups.len() - free;
            groups[place] = tag(word.hash);
            free -= 1;
            records.extend_from_slice(&word.conditions.to_le_bytes());
            push_text(&mut records, spelling(word));
        }
        while groups.len() / GROUP < homes {
            open(&mut groups, &records);
        }
        Lemmas {
            groups: groups.into(),
            records: records.into(),
            homes,
            added: HashMap::new(),
        }
    }
}

pub(crate) struct Lemmas {
    groups: Table,
    records: Table,
    homes: usize,
    /// Words added later. They never replace one in the tables.
    added: HashMap<Box<str>, u16>,
}

impl Default for Lemmas {
    fn default() -> Self {
        Builder::default().finish()
    }
}

impl Lemmas {
    /// Tables from a snapshot. Their contents are checked as they are read.
    pub fn open(groups: Table, records: Table, homes: usize) -> Result<Self, String> {
        if homes > groups.len() / GROUP {
            return Err("Invalid Japanese lemma table".into());
        }
        Ok(Self {
            groups,
            records,
            homes,
            added: HashMap::new(),
        })
    }

    pub fn groups(&self) -> &Table {
        &self.groups
    }

    pub fn records(&self) -> &Table {
        &self.records
    }

    pub fn homes(&self) -> usize {
        self.homes
    }

    pub fn is_empty(&self) -> bool {
        self.homes == 0 && self.added.is_empty()
    }

    pub fn contains_key(&self, word: &str) -> bool {
        self.get(word).is_some()
    }

    /// The word's class bits. A word can have none, such as a particle.
    pub fn get(&self, word: &str) -> Option<u16> {
        self.stored(word).or_else(|| {
            if self.added.is_empty() {
                return None;
            }
            self.added.get(word).copied()
        })
    }

    fn stored(&self, word: &str) -> Option<u16> {
        let hash = hash(word);
        let wanted = tag(hash);
        let start = home(hash, self.homes).checked_mul(GROUP)?;
        for group in self.groups.get(start..)?.chunks_exact(GROUP) {
            for (place, tag) in group[4..].iter().enumerate() {
                if *tag == 0 {
                    return None;
                }
                if *tag == wanted {
                    let mut records = self.group_records(group)?;
                    let (conditions, stored) = records.nth(place)?;
                    if stored.is(word) {
                        return Some(conditions);
                    }
                }
            }
        }
        None
    }

    fn group_records(&self, group: &[u8]) -> Option<impl Iterator<Item = (u16, Text<'_>)>> {
        let mut rest = self.records.get(u32_at(group, 0)? as usize..)?;
        Some(std::iter::from_fn(move || {
            let (conditions, text) = rest.split_first_chunk()?;
            rest = text;
            Some((u16::from_le_bytes(*conditions), Text::take(&mut rest)?))
        }))
    }

    /// Adds a word the tables do not have. One they do have keeps its own classes.
    pub fn add_missing(&mut self, word: &str, conditions: u16) {
        if self.stored(word).is_none() {
            self.added.entry(word.into()).or_insert(conditions);
        }
    }

    /// The same words with the added ones in the tables too, for writing a snapshot.
    pub fn merged(&self) -> Result<Lemmas, String> {
        let mut words = Builder::default();
        let mut records = &self.records[..];
        while !records.is_empty() {
            let word = records.split_first_chunk().and_then(|(conditions, rest)| {
                records = rest;
                let word = Text::take(&mut records)?.decode()?;
                Some((word, u16::from_le_bytes(*conditions)))
            });
            let (word, conditions) = word.ok_or("Invalid Japanese lemma table")?;
            words.add(&word, conditions);
        }
        for (word, conditions) in &self.added {
            words.add(word, *conditions);
        }
        Ok(words.finish())
    }

    pub fn has_added(&self) -> bool {
        !self.added.is_empty()
    }

    pub fn memory_bytes(&self) -> usize {
        self.groups.heap_bytes()
            + self.records.heap_bytes()
            + self.added.capacity() * (size_of::<(Box<str>, u16)>() + 1)
            + self.added.keys().map(|word| word.len()).sum::<usize>()
    }
}

/// For tests that list their words.
#[cfg(test)]
impl<'a> FromIterator<(&'a str, u16)> for Lemmas {
    fn from_iter<T: IntoIterator<Item = (&'a str, u16)>>(words: T) -> Self {
        let mut lemmas = Builder::default();
        for (word, conditions) in words {
            lemmas.add(word, conditions);
        }
        lemmas.finish()
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn words() -> impl Iterator<Item = (String, u16)> {
        (0..20_000u32).map(|n| {
            let word: String = format!("{:o}", n.wrapping_mul(2_654_435_761))
                .bytes()
                .map(|digit| {
                    ['食', 'べ', 'る', 'カ', 'A', 'ン', '行', 'く'][usize::from(digit - b'0')]
                })
                .collect();
            (word, n as u16)
        })
    }

    #[test]
    fn finds_every_word_and_no_other() {
        let mut expected = HashMap::<String, u16>::new();
        let mut builder = Builder::default();
        for (word, conditions) in words() {
            builder.add(&word, conditions);
            *expected.entry(word).or_default() |= conditions;
        }
        let lemmas = builder.finish();
        for (word, conditions) in &expected {
            assert_eq!(lemmas.get(word), Some(*conditions), "{word}");
            let longer = format!("{word}た");
            assert_eq!(lemmas.get(&longer), expected.get(&longer).copied());
            let shorter: String = word.chars().skip(1).collect();
            assert_eq!(lemmas.get(&shorter), expected.get(&shorter).copied());
        }
    }

    #[test]
    fn tables_do_not_depend_on_the_order_words_came_in() {
        let tables = |mut words: Vec<(String, u16)>, reverse: bool| {
            if reverse {
                words.reverse();
            }
            let mut builder = Builder::default();
            for (word, conditions) in &words {
                builder.add(word, *conditions);
            }
            let lemmas = builder.finish();
            (lemmas.groups.to_vec(), lemmas.records.to_vec())
        };
        let words: Vec<_> = words()
            .chain([("食べる".into(), 1), ("食べる".into(), 8)])
            .collect();
        assert!(tables(words.clone(), false) == tables(words, true));
    }

    #[test]
    fn an_added_word_never_replaces_a_known_one() {
        let mut lemmas = Lemmas::from_iter([("は", 0), ("食べる", 1)]);
        assert_eq!((lemmas.get("は"), lemmas.get("メロい")), (Some(0), None));
        lemmas.add_missing("は", 32);
        lemmas.add_missing("メロい", 32);
        lemmas.add_missing("メロい", 1);
        for lemmas in [&lemmas, &lemmas.merged().unwrap()] {
            assert_eq!(lemmas.get("は"), Some(0));
            assert_eq!(lemmas.get("食べる"), Some(1));
            assert_eq!(lemmas.get("メロい"), Some(32));
        }
        assert!(lemmas.has_added() && !lemmas.merged().unwrap().has_added());
    }

    #[test]
    fn an_empty_table_has_no_words() {
        let mut lemmas = Lemmas::default();
        assert!(lemmas.is_empty());
        assert_eq!((lemmas.get(""), lemmas.get("食べる")), (None, None));
        lemmas.add_missing("食べる", 1);
        assert!(!lemmas.is_empty() && lemmas.contains_key("食べる"));
    }

    #[test]
    fn damaged_tables_miss_without_panicking() {
        let whole = Lemmas::from_iter([("食べる", 1), ("たべる", 1), ("タベル", 1), ("a", 2)]);
        let words = ["食べる", "たべる", "タベル", "a", "", "飲む"];
        for index in 0..whole.groups.len() + whole.records.len() {
            for flip in [0x01, 0x80, 0xff] {
                let mut groups = whole.groups.to_vec();
                let mut records = whole.records.to_vec();
                match index.checked_sub(groups.len()) {
                    Some(record) => records[record] ^= flip,
                    None => groups[index] ^= flip,
                }
                let damaged = Lemmas::open(groups.into(), records.into(), whole.homes).unwrap();
                for word in words {
                    let _ = damaged.get(word);
                }
                let _ = damaged.merged();
            }
        }
        let open = |homes| Lemmas::open(whole.groups.clone(), whole.records.clone(), homes);
        assert!(open(0).unwrap().get("食べる").is_none_or(|bits| bits == 1));
        assert!(open(whole.groups.len() / GROUP + 1).is_err() && open(usize::MAX).is_err());
    }
}
