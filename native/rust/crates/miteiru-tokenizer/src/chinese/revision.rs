//! What Miteiru changes in jieba's word list for Mandarin: entries no dictionary explains (批作业, 铺满) go,
//! and dictionary words the list cuts apart (微信, 淡定, 群眾, 当地) are added. Both files are made by
//! scripts/data/buildMandarinList.ts for the list in the Mandarin pack and skip any other list.

use flate2::read::GzDecoder;
use std::io::{BufRead, BufReader};

/// Lines of the list that are checked and cut together.
pub const BLOCK: usize = 1024;
const ROW: usize = 4 + BLOCK / 8;

/// For each block the FNV-1a hash of its bytes, then a bit for every line.
static CUTS: &[u8] = include_bytes!("../../data/zh-cuts.bin");
static ADDED: &[u8] = include_bytes!("../../data/zh-added.txt.gz");

/// The lines of one block that go.
#[derive(Clone, Copy)]
pub struct Cuts(&'static [u8]);

impl Cuts {
    pub fn contains(self, line: usize) -> bool {
        self.0[line / 8] >> (line % 8) & 1 == 1
    }
}

/// None when these aren't the lines the file was made for, and for the empty block behind the last one.
pub fn cuts(block: usize, lines: &[u8]) -> Option<Cuts> {
    if lines.is_empty() {
        // The list has to be whole before words are added to it.
        return (block * ROW == CUTS.len()).then_some(Cuts(&[]));
    }
    let row = CUTS.get(block * ROW..(block + 1) * ROW)?;
    let hash = lines.iter().fold(0x811c_9dc5_u32, |hash, &byte| {
        (hash ^ u32::from(byte)).wrapping_mul(0x0100_0193)
    });
    (row[..4] == hash.to_le_bytes()).then_some(Cuts(&row[4..]))
}

/// The added words, in the format of the list.
#[derive(Default)]
pub struct Added(Option<BufReader<GzDecoder<&'static [u8]>>>);

impl Added {
    pub fn read(&mut self, lines: &mut String) -> Result<(), String> {
        let reader = self
            .0
            .get_or_insert_with(|| BufReader::new(GzDecoder::new(ADDED)));
        for _ in 0..BLOCK {
            if reader.read_line(lines).map_err(|error| error.to_string())? == 0 {
                break;
            }
        }
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn another_list_is_left_alone() {
        assert!(cuts(0, "北京 1000 ns\n".as_bytes()).is_none());
        assert!(cuts(0, b"").is_none());
        assert!(cuts(CUTS.len() / ROW, b"").is_some());
        assert!(cuts(CUTS.len() / ROW, b"more\n").is_none());
    }

    #[test]
    fn added_words_have_a_count() {
        let (mut added, mut lines) = (Added::default(), String::new());
        while {
            let before = lines.len();
            added.read(&mut lines).unwrap();
            lines.len() > before
        } {}
        assert!(lines.lines().count() > 20_000);
        for line in lines.lines() {
            let mut fields = line.split(' ');
            assert!(fields.next().is_some_and(|word| !word.is_empty()), "{line}");
            assert!(
                fields
                    .next()
                    .and_then(|count| count.parse::<u64>().ok())
                    .is_some_and(|count| count > 0),
                "{line}"
            );
        }
    }
}
