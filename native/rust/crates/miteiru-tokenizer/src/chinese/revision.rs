//! What Miteiru changes in the word lists of the Chinese packs: entries no dictionary explains (批作业, 就好)
//! go, and dictionary words a list cuts apart (微信, 群眾, 落班) are added. scripts/data/buildMandarinList.ts and
//! buildCantoneseList.ts make the files for the lists in the packs, and any other list is left as it is.

use super::Language;
use flate2::read::GzDecoder;
use std::io::{BufRead, BufReader};

/// Lines of a list that are checked and cut together.
pub const BLOCK: usize = 1024;
const ROW: usize = 4 + BLOCK / 8;

/// For each block the FNV-1a hash of its bytes, then a bit for every line.
fn all_cuts(language: Language) -> &'static [u8] {
    match language {
        Language::Mandarin => include_bytes!("../../data/zh-cuts.bin"),
        Language::Cantonese => include_bytes!("../../data/yue-cuts.bin"),
    }
}

/// The lines of one block that go.
#[derive(Clone, Copy)]
pub struct Cuts(&'static [u8]);

impl Cuts {
    pub fn contains(self, line: usize) -> bool {
        self.0[line / 8] >> (line % 8) & 1 == 1
    }
}

/// None when these aren't the lines the file was made for. Behind the last block `lines` is empty.
pub fn cuts(language: Language, block: usize, lines: &[u8]) -> Option<Cuts> {
    let all = all_cuts(language);
    if lines.is_empty() {
        // The list has to be whole before words are added to it.
        return (block * ROW == all.len()).then_some(Cuts(&[]));
    }
    let row = all.get(block * ROW..(block + 1) * ROW)?;
    let hash = lines.iter().fold(0x811c_9dc5_u32, |hash, &byte| {
        (hash ^ u32::from(byte)).wrapping_mul(0x0100_0193)
    });
    (row[..4] == hash.to_le_bytes()).then_some(Cuts(&row[4..]))
}

/// The added words, in the format of the lists.
pub struct Added(BufReader<GzDecoder<&'static [u8]>>);

impl Added {
    pub fn new(language: Language) -> Self {
        let words: &[u8] = match language {
            Language::Mandarin => include_bytes!("../../data/zh-added.txt.gz"),
            Language::Cantonese => include_bytes!("../../data/yue-added.txt.gz"),
        };
        Self(BufReader::new(GzDecoder::new(words)))
    }

    pub fn read(&mut self, lines: &mut String) -> Result<(), String> {
        for _ in 0..BLOCK {
            if self.0.read_line(lines).map_err(|error| error.to_string())? == 0 {
                break;
            }
        }
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    const LANGUAGES: [(Language, usize); 2] =
        [(Language::Mandarin, 20_000), (Language::Cantonese, 20_000)];

    #[test]
    fn another_list_is_left_alone() {
        for (language, _) in LANGUAGES {
            let blocks = all_cuts(language).len() / ROW;
            assert!(cuts(language, 0, "北京 1000 ns\n".as_bytes()).is_none());
            assert!(cuts(language, 0, b"").is_none());
            assert!(cuts(language, blocks, b"").is_some());
            assert!(cuts(language, blocks, b"more\n").is_none());
        }
    }

    #[test]
    fn added_words_have_a_count() {
        for (language, least) in LANGUAGES {
            let (mut added, mut lines) = (Added::new(language), String::new());
            while {
                let before = lines.len();
                added.read(&mut lines).unwrap();
                lines.len() > before
            } {}
            assert!(lines.lines().count() > least);
            for line in lines.lines() {
                let mut fields = line.split(' ');
                assert!(fields.next().is_some_and(|word| !word.is_empty()), "{line}");
                let count = fields.next().and_then(|count| count.parse::<u64>().ok());
                assert!(count.is_some_and(|count| count > 0), "{line}");
            }
        }
    }
}
