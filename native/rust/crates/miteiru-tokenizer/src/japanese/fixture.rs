//! A small dictionary in kuromoji's format, for tests that run without a language pack.

use super::kuromoji::Files;
use super::{DictionaryWord, Tokenizer};
use std::collections::{BTreeMap, HashMap};

/// A word, its left and right ids and cost, and its features after the word itself.
type Row = (&'static str, u16, u16, i16, &'static str);

pub(super) const WORDS: &[Row] = &[
    ("猫", 1, 1, 900, "名詞,一般,*,*,*,*,猫,ネコ,ネコ"),
    ("猫", 2, 1, 1500, "名詞,接尾,一般,*,*,*,猫,ビョウ,ビョー"),
    ("猫", 1, 1, 1600, "名詞,固有名詞,人名,名,*,*,猫,ネコ,ネコ"),
    (
        "猫舌",
        1,
        1,
        700,
        "名詞,一般,*,*,*,*,猫舌,ネコジタ,ネコジタ",
    ),
    ("が", 3, 3, 100, "助詞,格助詞,一般,*,*,*,が,ガ,ガ"),
    (
        "食べ",
        4,
        4,
        300,
        "動詞,自立,*,*,一段,連用形,食べる,タベ,タベ",
    ),
    (
        "食べる",
        4,
        4,
        400,
        "動詞,自立,*,*,一段,基本形,食べる,タベル,タベル",
    ),
    ("た", 5, 5, 200, "助動詞,*,*,*,特殊・タ,基本形,た,タ,タ"),
    (
        "すごい",
        6,
        6,
        500,
        "形容詞,自立,*,*,形容詞・イ段,基本形,すごい,スゴイ,スゴイ",
    ),
    (
        "パソコン",
        1,
        1,
        600,
        "名詞,一般,*,*,*,*,パソコン,パソコン,パソコン",
    ),
    (
        "ＰＣ",
        1,
        1,
        800,
        "名詞,固有名詞,組織,*,*,*,ＰＣ,ピーシー,ピーシー",
    ),
    ("PC", 1, 1, 650, "名詞,一般,*,*,*,*,PC,ピーシー,ピーシー"),
    (
        "𠮟る",
        4,
        4,
        350,
        "動詞,自立,*,*,五段・ラ行,基本形,叱る,シカル,シカル",
    ),
    ("〆", 1, 1, 950, "記号,一般,*,*,*,*,〆,シメ"),
    ("・", 1, 1, 50, "記号,一般"),
];

pub(super) const TEXTS: &[&str] = &[
    "猫が食べた",
    "猫舌がすごい猫",
    "ﾊﾟｿｺﾝとＰＣとPC",
    "𠮟るが𠮟らない",
    "〆・猫\0が食べる",
    "ラグいって食べた",
    "未知のことば123と😊",
    "",
];

fn little_endian<const N: usize>(numbers: impl IntoIterator<Item = [u8; N]>) -> Vec<u8> {
    numbers.into_iter().flatten().collect()
}

/// kuromoji's files for [`WORDS`]. `gap` is how many cells to leave before the children of a cell
/// this many bytes into a word, to put them near or far.
pub(super) fn files(gap: impl Fn(usize) -> usize) -> HashMap<&'static str, Vec<u8>> {
    let mut keys: Vec<(&str, Vec<u32>)> = Vec::new();
    let (mut entries, mut features) = (Vec::new(), Vec::new());
    for (index, (word, left, right, cost, feature)) in WORDS.iter().enumerate() {
        let id = index as u32 * 10;
        match keys.iter_mut().find(|(key, _)| key == word) {
            Some((_, ids)) => ids.push(id),
            None => keys.push((word, vec![id])),
        }
        entries.extend(little_endian(
            [*left, *right, *cost as u16].map(u16::to_le_bytes),
        ));
        entries.extend((features.len() as u32).to_le_bytes());
        features.extend(format!("{word},{feature}\0").into_bytes());
    }

    let mut cells = BTreeMap::from([(0usize, (0i32, 0i32))]);
    let mut queue = std::collections::VecDeque::from([(0usize, String::new().into_bytes())]);
    let mut free = 0;
    while let Some((cell, prefix)) = queue.pop_front() {
        let mut children = BTreeMap::new();
        for (key, (word, _)) in keys.iter().enumerate() {
            if let Some(rest) = word.as_bytes().strip_prefix(&prefix[..]) {
                children.insert(rest.first().copied().unwrap_or(0), key);
            }
        }
        let mut base = if prefix.is_empty() {
            0
        } else {
            free + gap(prefix.len())
        };
        while children
            .keys()
            .any(|byte| cell + base > 0 && cells.contains_key(&(base + usize::from(*byte))))
        {
            base += 1;
        }
        cells.get_mut(&cell).unwrap().0 = base as i32;
        for (byte, key) in children {
            let next = base + usize::from(byte);
            let value = if byte == 0 { -(key as i32) - 1 } else { 1 };
            cells.insert(next, (value, cell as i32));
            if byte != 0 {
                queue.push_back((next, [&prefix[..], &[byte]].concat()));
            }
        }
        free = free.max(base);
    }
    let last = *cells.last_key_value().unwrap().0;
    let cell = |index| cells.get(&index).copied().unwrap_or((1, -1));
    let mut map = vec![keys.len() as u32];
    for (key, (_, ids)) in keys.iter().enumerate() {
        map.extend([key as u32, ids.len() as u32]);
        map.extend(ids);
    }
    let connections = (0..64).map(|n: i16| (n * 37 % 400).to_le_bytes());
    // Katakana group apart from everything else.
    let unknown = [1u16, 1, 4000, 0, 0, 1, 1, 4500, 32, 0].map(u16::to_le_bytes);
    let mut characters = vec![0; 65536];
    characters[0x30a1..=0x30fc].fill(1);
    HashMap::from([
        (
            "base",
            little_endian((0..=last).map(|index| cell(index).0.to_le_bytes())),
        ),
        (
            "check",
            little_endian((0..=last).map(|index| cell(index).1.to_le_bytes())),
        ),
        ("tid", entries),
        ("tid_pos", features),
        (
            "tid_map",
            little_endian(map.into_iter().map(u32::to_le_bytes)),
        ),
        ("unk", little_endian(unknown)),
        (
            "unk_pos",
            "DEFAULT,名詞,一般,*,*,*,*,*\0KATAKANA,名詞,一般,*,*,*,*,*\0".into(),
        ),
        (
            "unk_map",
            little_endian([2, 0, 1, 0, 1, 1, 10].map(u32::to_le_bytes)),
        ),
        (
            "cc",
            little_endian([[8, 0], [8, 0]].into_iter().chain(connections)),
        ),
        ("unk_char", characters),
        ("unk_compat", vec![0; 65536 * 4]),
        (
            "unk_invoke",
            b"\0\x01\0\0\0\0DEFAULT\0\x01\x01\0\0\0\0KATAKANA\0".to_vec(),
        ),
    ])
}

pub(super) fn load(gap: impl Fn(usize) -> usize) -> Files {
    let files = files(gap);
    Files::load(|name| Ok(files[name].clone())).unwrap()
}

pub(super) fn tokenizer() -> Tokenizer {
    let files = files(|_| 1);
    let mut tokenizer = Tokenizer::load_with(|name| Ok(files[name].clone())).unwrap();
    let word = |surface: &str, conditions| DictionaryWord {
        surface: surface.into(),
        reading: String::new(),
        conditions,
        noun: false,
    };
    tokenizer.set_dictionary_words([
        word("食べる", 1),
        word("猫", 128),
        word("ラグい", 32),
        word("が", 0),
    ]);
    tokenizer
}
