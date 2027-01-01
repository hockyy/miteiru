//! Rust port of pinyin-pro 3.29.3 by zh-lx (https://github.com/zh-lx/pinyin-pro), MIT; see ../LICENSE.
//! Local changes from upstream:
//! - Embed the complete dict1–dict5 and number-rule data with zstd and index it on first use.
//! - Retain the normal-mode maximum-probability matcher, tone sandhi and numeric type-all output.
//! - Read subtitle lines through a character-aligned OpenCC t2s copy inside the native call.
//! - Return compact per-line readings for subtitles without materializing unused intermediate buffers.
//! - Expose batches of lines and both string tone conversions. Omit unused modes and mutable dictionaries.
//! - Report the whole words of a line that CC-CEDICT reads another way (words.tsv.zst; see ../NOTICE).

mod dictionary;
mod tones;
pub use tones::convert;

use dictionary::{Dictionary, DICTIONARY, WORDS};
use serde::ser::SerializeSeq;
use serde::{Serialize, Serializer};
use std::borrow::Cow;

#[inline]
fn single(
    dict: &Dictionary,
    ch: char,
    previous: Option<char>,
    next: Option<char>,
) -> Option<&'static str> {
    match ch {
        '々' => return Some(previous.and_then(|c| dict.first(c)).unwrap_or("tóng")),
        '了' if previous.and_then(|c| dict.first(c)).is_none() => return Some("liǎo"),
        '一' | '不' => {
            if previous == next && previous.and_then(|c| dict.first(c)).is_some() {
                return Some(if ch == '一' { "yi" } else { "bu" });
            }
            let not_ignored = |c: &char| {
                if ch == '一' {
                    !matches!(c, '的' | '而' | '之' | '后' | '也' | '还' | '是')
                } else {
                    !matches!(c, '的' | '而' | '之' | '后' | '也' | '还' | '地')
                }
            };
            if let Some(tone) = next
                .filter(not_ignored)
                .and_then(|c| dict.first(c))
                .and_then(tones::tone)
            {
                match (ch, tone) {
                    ('一', 4) => return Some("yí"),
                    ('一', 1..=3) => return Some("yì"),
                    ('不', 4) => return Some("bú"),
                    _ => {}
                }
            }
        }
        _ => {}
    }
    dict.first(ch)
}

fn visit(text: &str, emit: impl FnMut(char, Option<&'static str>)) {
    if text.is_empty() {
        return;
    }
    DICTIONARY.visit_text(text, single, emit);
}

enum InlineStr {
    Inline { len: u8, buf: [u8; 22] },
    Heap(String),
}

impl InlineStr {
    #[inline]
    fn from_str(s: &str) -> Self {
        let bytes = s.as_bytes();
        if bytes.len() <= 22 {
            let mut buf = [0u8; 22];
            buf[..bytes.len()].copy_from_slice(bytes);
            Self::Inline {
                len: bytes.len() as u8,
                buf,
            }
        } else {
            Self::Heap(s.to_owned())
        }
    }

    #[inline]
    fn from_char(ch: char) -> Self {
        let mut buf = [0u8; 22];
        let len = ch.encode_utf8(&mut buf).len() as u8;
        Self::Inline { len, buf }
    }

    #[inline]
    fn as_str(&self) -> &str {
        match self {
            Self::Inline { len, buf } => {
                // Only populated from valid UTF-8 `&str` or `char::encode_utf8`.
                std::str::from_utf8(&buf[..*len as usize]).expect("valid inline UTF-8")
            }
            Self::Heap(s) => s.as_str(),
        }
    }
}

impl Serialize for InlineStr {
    fn serialize<S: Serializer>(&self, serializer: S) -> Result<S::Ok, S::Error> {
        serializer.serialize_str(self.as_str())
    }
}

struct CharStr(Option<char>);

impl Serialize for CharStr {
    fn serialize<S: Serializer>(&self, serializer: S) -> Result<S::Ok, S::Error> {
        match self.0 {
            Some(ch) => {
                let mut buf = [0u8; 4];
                serializer.serialize_str(ch.encode_utf8(&mut buf))
            }
            None => serializer.serialize_str(""),
        }
    }
}

struct Polyphonic {
    chosen: InlineStr,
    all: Option<&'static str>,
}

impl Serialize for Polyphonic {
    fn serialize<S: Serializer>(&self, serializer: S) -> Result<S::Ok, S::Error> {
        let chosen = self.chosen.as_str();
        if chosen.is_empty() {
            return serializer.serialize_seq(Some(0))?.end();
        }
        let count = 1 + self
            .all
            .map_or(0, |all| all.split(' ').filter(|&o| o != chosen).count());
        let mut seq = serializer.serialize_seq(Some(count))?;
        seq.serialize_element(chosen)?;
        if let Some(all) = self.all {
            for other in all.split(' ') {
                if other != chosen {
                    seq.serialize_element(other)?;
                }
            }
        }
        seq.end()
    }
}

#[inline]
fn split_initial(pinyin: &str) -> &'static str {
    let bytes = pinyin.as_bytes();
    match bytes.first().copied() {
        Some(b'z') => {
            if bytes.get(1) == Some(&b'h') {
                "zh"
            } else {
                "z"
            }
        }
        Some(b'c') => {
            if bytes.get(1) == Some(&b'h') {
                "ch"
            } else {
                "c"
            }
        }
        Some(b's') => {
            if bytes.get(1) == Some(&b'h') {
                "sh"
            } else {
                "s"
            }
        }
        Some(b'b') => "b",
        Some(b'p') => "p",
        Some(b'm') => "m",
        Some(b'f') => "f",
        Some(b'd') => "d",
        Some(b't') => "t",
        Some(b'n') => "n",
        Some(b'l') => "l",
        Some(b'g') => "g",
        Some(b'k') => "k",
        Some(b'h') => "h",
        Some(b'j') => "j",
        Some(b'q') => "q",
        Some(b'x') => "x",
        Some(b'r') => "r",
        Some(b'y') => "y",
        Some(b'w') => "w",
        _ => "",
    }
}

#[inline]
fn is_double_final(s: &str) -> bool {
    matches!(
        s,
        "ia" | "ian"
            | "iang"
            | "iao"
            | "ie"
            | "iu"
            | "iong"
            | "ua"
            | "uai"
            | "uan"
            | "uang"
            | "ue"
            | "ui"
            | "uo"
            | "üan"
            | "üe"
            | "van"
            | "ve"
    )
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Reading {
    origin: char,
    pub pinyin: String,
    initial: &'static str,
    #[serde(rename = "final")]
    final_: InlineStr,
    first: CharStr,
    final_head: CharStr,
    final_body: CharStr,
    final_tail: InlineStr,
    num: u8,
    is_zh: bool,
    polyphonic: Polyphonic,
    in_zh_range: bool,
    result: InlineStr,
}

fn full_reading(origin: char, source: Option<&str>) -> Reading {
    let (pinyin, num) = match source {
        Some(src) => {
            let (py, tone) = tones::numbered_and_tone(src);
            (py, tone.unwrap_or(0))
        }
        None => (String::new(), tones::tone_char(origin).unwrap_or(0)),
    };
    let initial = split_initial(&pinyin);
    let final_raw = &pinyin[initial.len()..];
    let final_part = if matches!(initial, "j" | "q" | "x")
        && matches!(
            final_raw,
            "uān"
                | "uán"
                | "uǎn"
                | "uàn"
                | "uan"
                | "uē"
                | "ué"
                | "uě"
                | "uè"
                | "ue"
                | "ūn"
                | "ún"
                | "ǔn"
                | "ùn"
                | "un"
                | "ū"
                | "ú"
                | "ǔ"
                | "ù"
                | "u"
        )
    {
        let mut s = String::with_capacity(final_raw.len() + 1);
        let mut chars = final_raw.chars();
        let repl = match chars.next().unwrap() {
            'u' => 'ü',
            'ū' => 'ǖ',
            'ú' => 'ǘ',
            'ǔ' => 'ǚ',
            'ù' => 'ǜ',
            c => c,
        };
        s.push(repl);
        s.push_str(chars.as_str());
        InlineStr::from_str(&s)
    } else {
        InlineStr::from_str(final_raw)
    };
    let fp = final_part.as_str();
    let double_final = if fp.is_ascii() {
        is_double_final(fp)
    } else {
        let mut plain = String::with_capacity(fp.len());
        tones::push_without_tone(fp, &mut plain);
        is_double_final(&plain)
    };
    let mut parts = fp.chars();
    let head = if double_final { parts.next() } else { None };
    let body = parts.next();
    let final_tail = InlineStr::from_str(parts.as_str());
    let all = DICTIONARY.all(origin);
    let is_zh = source.is_some();
    let result = if is_zh {
        InlineStr::from_str(&pinyin)
    } else {
        InlineStr::from_char(origin)
    };
    let first = CharStr(result.as_str().chars().next());
    let polyphonic = Polyphonic {
        chosen: InlineStr::from_str(&pinyin),
        all,
    };
    Reading {
        origin,
        pinyin,
        initial,
        first,
        final_head: CharStr(head),
        final_body: CharStr(body),
        final_tail,
        final_: final_part,
        num,
        is_zh,
        polyphonic,
        in_zh_range: all.is_some(),
        result,
    }
}

pub fn full(text: &str) -> Vec<Reading> {
    let mut items = Vec::with_capacity(text.len() / 2);
    visit(text, |origin, reading| {
        items.push(full_reading(origin, reading))
    });
    items
}

/// Keep offsets in Unicode characters. Some OpenCC phrase substitutions can change the length.
fn reading_source(text: &str, simplify: bool) -> Cow<'_, str> {
    if simplify && !text.is_empty() {
        if let Cow::Owned(converted) = miteiru_opencc::converter("t2s")
            .expect("built-in t2s route")
            .convert_cow(text)
        {
            if converted != text && converted.chars().count() == text.chars().count() {
                return Cow::Owned(converted);
            }
        }
    }
    Cow::Borrowed(text)
}

#[derive(Serialize)]
pub struct OriginalReading {
    origin: char,
    pinyin: InlineStr,
}

#[derive(Serialize)]
#[serde(untagged)]
pub enum Line {
    Full(Vec<Reading>),
    Original(Vec<OriginalReading>),
}

/// Match sentencePinyin: a converted line keeps only its original characters and their chosen pinyin.
pub fn line(text: &str, simplify: bool) -> Line {
    match reading_source(text, simplify) {
        Cow::Borrowed(source) => Line::Full(full(source)),
        Cow::Owned(source) => {
            let mut originals = text.chars();
            let mut items = Vec::with_capacity(source.len() / 2);
            let mut scratch = String::with_capacity(16);
            visit(&source, |_, reading| {
                let pinyin = match reading {
                    Some(src) => {
                        scratch.clear();
                        tones::push_numbered(src, &mut scratch);
                        InlineStr::from_str(&scratch)
                    }
                    None => InlineStr::from_str(""),
                };
                items.push(OriginalReading {
                    origin: originals.next().expect("character-aligned reading source"),
                    pinyin,
                })
            });
            Line::Original(items)
        }
    }
}

/// Space-separated fields preserve empty readings. The JS caller already has the original characters.
pub fn readings(text: &str, symbols: bool, simplify: bool) -> String {
    let source = reading_source(text, simplify);
    let mut output = String::with_capacity(text.len() * 2);
    let mut first = true;
    visit(&source, |_, syllable| {
        if !first {
            output.push(' ');
        }
        first = false;
        if let Some(syllable) = syllable {
            if symbols {
                output.push_str(syllable);
            } else {
                tones::push_numbered(syllable, &mut output);
            }
        }
    });
    output
}

/// [`readings`], and behind a tab each dictionary word the line may hold whose reading differs from
/// the line's: where it starts, its length, and its syllables. A word that is read like the line but
/// has such a word inside comes without syllables, so that its reader leaves it alone.
/// The caller knows which of them are words of the line: 长叹 isn't one in 店长叹气.
/// Last comes `=` and the simplified copy the line was read through, when that isn't the line itself.
pub fn readings_and_words(text: &str, symbols: bool, simplify: bool) -> String {
    let source = reading_source(text, simplify);
    let mut output = String::with_capacity(text.len() * 2);
    let mut syllables = Vec::with_capacity(text.len() / 3);
    let push = |syllable: &str, output: &mut String| {
        if symbols {
            output.push_str(syllable);
        } else if tones::push_numbered(syllable, output).is_none() && syllable == "r" {
            output.push('0'); // The ending 儿 is light: zhèr is zhe4 r0.
        }
    };
    visit(&source, |_, syllable| {
        if !syllables.is_empty() {
            output.push(' ');
        }
        let syllable = syllable.unwrap_or("");
        push(syllable, &mut output);
        syllables.push(syllable);
    });
    let chars: Vec<char> = source.chars().collect();
    let words: Vec<_> = WORDS
        .words_in(&chars)
        .into_iter()
        .map(|word| {
            let line = syllables[word.start..word.end].iter().copied();
            let differs = !word.reading.split(' ').eq(line);
            (word, differs)
        })
        .collect();
    // They are in the order of their ends.
    let holds_another = |index: usize| {
        let (start, end) = (words[index].0.start, words[index].0.end);
        words[..index]
            .iter()
            .rev()
            .take_while(|(word, _)| word.end > start)
            .chain(
                words[index + 1..]
                    .iter()
                    .take_while(|(word, _)| word.end == end),
            )
            .any(|(word, differs)| *differs && word.start >= start)
    };
    for (index, (word, differs)) in words.iter().enumerate() {
        if !differs && !holds_another(index) {
            continue;
        }
        output.push('\t');
        output.push_str(&word.start.to_string());
        output.push(' ');
        output.push_str(&(word.end - word.start).to_string());
        if *differs {
            for syllable in word.reading.split(' ') {
                output.push(' ');
                push(syllable, &mut output);
            }
        }
    }
    if let Cow::Owned(copy) = &source {
        output.push_str("\t=");
        output.push_str(copy);
    }
    output
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn words_of_the_line_come_with_their_own_reading() {
        let line = readings_and_words("店长叹气", false, true);
        let mut parts = line.split('\t');
        assert_eq!(parts.next(), Some("dian4 chang2 tan4 qi4"));
        assert!(parts.any(|word| word == "0 2 dian4 zhang3"), "{line}");
        // The offsets are those of the text, in either script, and a light syllable has no digit to guess.
        let line = readings_and_words("🙂，局长的葡萄！", false, true);
        assert!(line.contains("\t2 2 ju2 zhang3"), "{line}");
        assert!(line.contains("\t5 2 pu2 tao0"), "{line}");
        assert!(readings_and_words("他是局長", true, true).contains("\t2 2 jú zhǎng"));
        assert!(readings_and_words("在這兒", false, true).contains("\t1 2 zhe4 r0"));
        assert!(readings_and_words("在這兒", true, true).contains("\t1 2 zhè r"));
        assert!(readings_and_words("他是局長\t", false, true).ends_with("\t=他是局长\t"));
        assert!(!readings_and_words("他是局长", false, true).contains('='));
        assert_eq!(readings_and_words("", false, true), "");
        assert_eq!(
            readings_and_words("你好", false, true),
            readings("你好", false, true)
        );
    }

    #[test]
    fn a_longer_word_shields_the_word_inside_it() {
        // 一会儿 is read as the line reads it or differently, but 会儿 never decides for it.
        for text in ["等一会儿再说", "统一大业"] {
            let line = readings_and_words(text, false, true);
            for word in line.split('\t').skip(1) {
                let fields: Vec<_> = word.split(' ').collect();
                let length: usize = fields[1].parse().unwrap();
                assert!(fields.len() == 2 || fields.len() == 2 + length, "{line}");
            }
        }
    }
    #[test]
    fn whole_line_polyphones_and_tone_sandhi() {
        let values: Vec<_> = full("吃了饭，银行行长说不说𬺓🙂")
            .into_iter()
            .map(|item| item.pinyin)
            .collect();
        assert_eq!(
            values,
            [
                "chi1", "le0", "fan4", "", "yin2", "hang2", "hang2", "zhang3", "shuo1", "bu0",
                "shuo1", "chu3", ""
            ]
        );
    }
    #[test]
    fn conversions_keep_spacing_erhua_and_neutral_tone_rules() {
        assert_eq!(convert("ḿ̌ ê̄̌ m̄̀", false), "m̌2 ê̌1 m̀1");
        assert_eq!(
            convert("  nü3 dian3r er2 ma0 ma5", true),
            "  nǚ diǎnr ér ma ma5"
        );
        assert_eq!(convert("nǚ diǎnr ér  m̌", false), "nü3 dian3r er2  m3");
    }

    #[test]
    fn all_dictionary_syllables_are_canonical_marked_forms() {
        let mut count = 0usize;
        let mut numbered = String::new();
        for syllable in DICTIONARY.syllables() {
            numbered.clear();
            tones::push_numbered(syllable, &mut numbered);
            assert_eq!(
                convert(&numbered, true),
                syllable,
                "syllable {syllable:?} did not round-trip via numbered {numbered:?}"
            );
            count += 1;
        }
        assert!(count > 20_000);
    }

    #[test]
    fn long_lines_overflow_stack_buffers_with_exact_readings() {
        // 72 chars (> STACK_CHARS = 64) with 36 phrases ((2e-8)^36 > 1e-300, so no decimal rollover).
        let unit = "银行行长重庆音乐";
        let single_num = readings(unit, false, false);
        let single_sym = readings(unit, true, false);
        let long_72 = unit.repeat(9);
        assert_eq!(
            readings(&long_72, false, false),
            [single_num.as_str(); 9].join(" ")
        );
        assert_eq!(
            readings(&long_72, true, false),
            [single_sym.as_str(); 9].join(" ")
        );

        // 280 chars and > 100 Aho-Corasick hits (overflows STACK_CHARS, STACK_HITS, and 1e-300 decimal).
        let repeated = "银行行长重庆音乐一不做二不休".repeat(20);
        let num = readings(&repeated, false, false);
        let sym = readings(&repeated, true, false);
        assert_eq!(num.split(' ').count(), 280);
        assert_eq!(sym.split(' ').count(), 280);
        assert_eq!(convert(&num, true), sym);
        assert!(num.starts_with("yin2 hang2 hang2 zhang3 chong2 qing4 yin1 yue4 yi1 bu2 zuo4 er4 bu4 xiu1"));
        assert!(num.ends_with("yin2 hang2 hang2 zhang3 chong2 qing4 yin1 yue4 yi1 bu2 zuo4 er4 bu4 xiu1"));
    }

    #[test]
    fn tone_edge_cases_combining_marks_and_priority() {
        // All combining marks and multiple marks in a single token (lowest tone number wins).
        assert_eq!(convert("n̄ m̄ m̌ m̀ ê̄ ê̌", false), "n1 m1 m3 m4 ê1 ê3");
        assert_eq!(convert("n1 m1 m3 m4 ê1 ê3", true), "n̄ m̄ m̌ m̀ ê̄ ê̌");
        assert_eq!(convert("m̀m̄ àā", false), "mm1 aa1");
        // ui / iu priority and v -> ü.
        assert_eq!(
            convert("hui4 qiu2 iui1 uiiu1 uui1 lv3 nü3", true),
            "huì qiú iuī uīiu uuī lǚ nǚ"
        );
        // Erhua and ECMAScript whitespace as tone 0.
        assert_eq!(convert("ér er2 r a1r ar", false), "er2 er20 r a1r0 ar0");
        assert_eq!(convert("a1r a\u{00a0} a\u{3000}", true), "ār a a");
        // Neutral tone detection for single chars in full().
        assert_eq!(tones::tone_char('a'), Some(0));
        assert_eq!(tones::tone_char('n'), Some(0));
        assert_eq!(tones::tone_char('m'), Some(0));
        assert_eq!(tones::tone_char('ā'), Some(1));
        assert_eq!(tones::tone_char('ḿ'), Some(2));
        assert_eq!(tones::tone_char('x'), None);
        assert_eq!(tones::tone_char('🙂'), None);
    }

    #[test]
    fn line_and_readings_serialization_parity() {
        // Line::Full for simplified/non-simplified input including polyphonic char and ASCII char.
        let full_json = serde_json::to_string(&line("行a", false)).unwrap();
        assert_eq!(
            full_json,
            r#"[{"origin":"行","pinyin":"xing2","initial":"x","final":"ing2","first":"x","finalHead":"","finalBody":"i","finalTail":"ng2","num":2,"isZh":true,"polyphonic":["xing2","xíng","háng","hàng","héng"],"inZhRange":true,"result":"xing2"},{"origin":"a","pinyin":"","initial":"","final":"","first":"a","finalHead":"","finalBody":"","finalTail":"","num":0,"isZh":false,"polyphonic":[],"inZhRange":false,"result":"a"}]"#
        );

        // Line::Original when simplify=true changes Traditional to Simplified with equal char count.
        let orig_json = serde_json::to_string(&line("頭髮!", true)).unwrap();
        assert_eq!(
            orig_json,
            r#"[{"origin":"頭","pinyin":"tou2"},{"origin":"髮","pinyin":"fa0"},{"origin":"!","pinyin":""}]"#
        );

        // Unchanged text with simplify=true stays Line::Full.
        assert!(matches!(line("你好", true), Line::Full(_)));
        // readings() with symbols=true vs symbols=false and simplify=true.
        assert_eq!(readings("頭髮!", true, true), "tóu fa ");
        assert_eq!(readings("頭髮!", false, true), "tou2 fa0 ");
    }
}
