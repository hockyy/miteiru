//! Numbers and strings of varying length, as the compact tables store them. A string is its length and
//! then its bytes: UTF-8, or one byte per character when they all come from one kana block. Readings
//! do, and half of JMdict's words.

/// First character of each kana block. A string's coding is 0 for UTF-8, or its block's place here + 1.
const BLOCKS: [u16; 2] = [0x3040, 0x30a0];
const BLOCK_LENGTH: u16 = 0x60;

/// Seven bits per byte, lowest first; the top bit says that more follow.
pub(super) fn push_number(out: &mut Vec<u8>, mut number: usize) {
    while number >= 0x80 {
        out.push(number as u8 | 0x80);
        number >>= 7;
    }
    out.push(number as u8);
}

/// Takes one number off the front of `bytes`. None if it is cut short or longer than four bytes.
pub(super) fn take_number(bytes: &mut &[u8]) -> Option<usize> {
    let mut number = 0;
    for shift in [0, 7, 14, 21] {
        let (&byte, rest) = bytes.split_first()?;
        *bytes = rest;
        number |= usize::from(byte & 0x7f) << shift;
        if byte < 0x80 {
            return Some(number);
        }
    }
    None
}

/// The place of a three-byte character in the 4,096 from U+3000, where both kana blocks are.
fn place(character: &[u8]) -> Option<u16> {
    match *character {
        [0xe3, middle, last] => Some(u16::from(middle & 0x3f) << 6 | u16::from(last & 0x3f)),
        _ => None,
    }
}

pub(super) fn push_text(out: &mut Vec<u8>, text: &str) {
    let bytes = text.as_bytes();
    let first = bytes.get(..3).and_then(place).unwrap_or_default();
    let within = |start: &u16| (start - 0x3000..start - 0x3000 + BLOCK_LENGTH).contains(&first);
    if let Some(block) = BLOCKS.iter().position(within) {
        let before = out.len();
        push_number(out, bytes.len() / 3 << 2 | (block + 1));
        let start = BLOCKS[block] - 0x3000;
        let coded = bytes.chunks(3).all(|character| {
            let byte = place(character).map_or(BLOCK_LENGTH, |place| place.wrapping_sub(start));
            out.push(byte as u8);
            byte < BLOCK_LENGTH
        });
        if coded {
            return;
        }
        out.truncate(before);
    }
    push_number(out, bytes.len() << 2);
    out.extend_from_slice(bytes);
}

/// A stored string, still in its coding.
#[derive(Clone, Copy)]
pub(super) struct Text<'a> {
    coding: usize,
    bytes: &'a [u8],
}

impl<'a> Text<'a> {
    /// Takes one string off the front of `bytes`.
    pub fn take(bytes: &mut &'a [u8]) -> Option<Self> {
        let header = take_number(bytes)?;
        let (text, rest) = bytes.split_at_checked(header >> 2)?;
        *bytes = rest;
        Some(Self {
            coding: header & 3,
            bytes: text,
        })
    }

    pub fn is(&self, text: &str) -> bool {
        let Some(start) = self.block() else {
            return self.coding == 0 && self.bytes == text.as_bytes();
        };
        text.len() == self.bytes.len() * 3
            && text
                .as_bytes()
                .chunks(3)
                .zip(self.bytes)
                .all(|(character, byte)| {
                    place(character) == Some(start - 0x3000 + u16::from(*byte))
                })
    }

    /// None if the bytes are not what `push_text` writes.
    pub fn decode(&self) -> Option<String> {
        match self.block() {
            Some(start) => self
                .bytes
                .iter()
                .map(|byte| char::from_u32(u32::from(start + u16::from(*byte))))
                .collect(),
            None if self.coding == 0 => std::str::from_utf8(self.bytes).ok().map(str::to_string),
            None => None,
        }
    }

    fn block(&self) -> Option<u16> {
        BLOCKS.get(self.coding.checked_sub(1)?).copied()
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn numbers_round_trip_and_refuse_to_run_on() {
        for number in [0, 1, 127, 128, 16_383, 16_384, 392_125, (1 << 28) - 1] {
            let mut bytes = Vec::new();
            push_number(&mut bytes, number);
            let mut rest = &bytes[..];
            assert_eq!(take_number(&mut rest), Some(number));
            assert!(rest.is_empty());
            assert_eq!(take_number(&mut &bytes[..bytes.len() - 1]), None);
        }
        assert_eq!(take_number(&mut &[0xff; 9][..]), None);
    }

    #[test]
    fn text_round_trips_with_a_byte_per_kana() {
        for (text, size) in [
            ("", 1),
            ("アケッパナシ", 7),
            ("ヴェー・ヿ", 6),
            ("ひらがな", 5),
            ("ゟ", 2),
            ("かカ", 7),
            ("開けっぱなし", 19),
            ("〜", 4),
            ("*", 2),
            ("ABCdef", 7),
            ("𠮟る", 8),
        ] {
            let mut bytes = Vec::new();
            push_text(&mut bytes, text);
            assert_eq!(bytes.len(), size, "{text}");
            bytes.push(0xaa);
            let mut rest = &bytes[..];
            let stored = Text::take(&mut rest).unwrap();
            assert_eq!(rest, [0xaa], "{text}");
            assert_eq!(stored.decode().as_deref(), Some(text));
            assert!(stored.is(text));
            for other in [
                "",
                "ア",
                "あ",
                "アケッパナス",
                "アケッパナ",
                "ひらがナ",
                "B",
            ] {
                assert_eq!(stored.is(other), text == other, "{text} is {other}");
            }
            assert!(Text::take(&mut &bytes[..size - 1]).is_none(), "{text}");
        }
    }

    #[test]
    fn damaged_text_is_none() {
        let decode = |bytes: &[u8]| Text::take(&mut &*bytes).and_then(|text| text.decode());
        assert_eq!(decode(&[2 << 2, 0xff, 0xfe]), None, "not UTF-8");
        assert_eq!(decode(&[1 << 2 | 3, 0]), None, "no such coding");
        assert!(!Text::take(&mut &[1 << 2 | 3, 0][..]).unwrap().is("\0"));
        assert_eq!(decode(&[9 << 2, 0]), None, "cut short");
    }
}
