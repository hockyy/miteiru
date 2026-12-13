// Order matters for numToSymbol: vowels before ui/iu, then i/u, then syllabic consonants.
const MARKS: &[(&str, [&str; 5])] = &[
    ("a", ["a", "ā", "á", "ǎ", "à"]),
    ("o", ["o", "ō", "ó", "ǒ", "ò"]),
    ("e", ["e", "ē", "é", "ě", "è"]),
    ("ü", ["ü", "ǖ", "ǘ", "ǚ", "ǜ"]),
    ("v", ["ü", "ǖ", "ǘ", "ǚ", "ǜ"]),
    ("ui", ["ui", "uī", "uí", "uǐ", "uì"]),
    ("iu", ["iu", "iū", "iú", "iǔ", "iù"]),
    ("i", ["i", "ī", "í", "ǐ", "ì"]),
    ("u", ["u", "ū", "ú", "ǔ", "ù"]),
    ("n", ["n", "n̄", "ń", "ň", "ǹ"]),
    ("m", ["m", "m̄", "ḿ", "m̌", "m̀"]),
    ("ê", ["ê", "ê̄", "ế", "ê̌", "ề"]),
];

const COMBINING_GRAVE: &[u8] = "\u{0300}".as_bytes();
const COMBINING_MACRON: &[u8] = "\u{0304}".as_bytes();
const COMBINING_CARON: &[u8] = "\u{030c}".as_bytes();

#[inline]
fn match_mark(rest: &str) -> Option<(&'static str, u8, usize)> {
    let bytes = rest.as_bytes();
    let b = *bytes.first()?;
    if b < 0x80 {
        return match b {
            b'n' if bytes.get(1..3) == Some(COMBINING_MACRON) => Some(("n", 1, 3)),
            b'm' => match bytes.get(1..3) {
                Some(s) if s == COMBINING_MACRON => Some(("m", 1, 3)),
                Some(s) if s == COMBINING_CARON => Some(("m", 3, 3)),
                Some(s) if s == COMBINING_GRAVE => Some(("m", 4, 3)),
                _ => None,
            },
            _ => None,
        };
    }
    let ch = rest.chars().next()?;
    let (base, tone) = match ch {
        'ā' => ("a", 1),
        'á' => ("a", 2),
        'ǎ' => ("a", 3),
        'à' => ("a", 4),
        'ō' => ("o", 1),
        'ó' => ("o", 2),
        'ǒ' => ("o", 3),
        'ò' => ("o", 4),
        'ē' => ("e", 1),
        'é' => ("e", 2),
        'ě' => ("e", 3),
        'è' => ("e", 4),
        'ī' => ("i", 1),
        'í' => ("i", 2),
        'ǐ' => ("i", 3),
        'ì' => ("i", 4),
        'ū' => ("u", 1),
        'ú' => ("u", 2),
        'ǔ' => ("u", 3),
        'ù' => ("u", 4),
        'ǖ' => ("ü", 1),
        'ǘ' => ("ü", 2),
        'ǚ' => ("ü", 3),
        'ǜ' => ("ü", 4),
        'ń' => ("n", 2),
        'ň' => ("n", 3),
        'ǹ' => ("n", 4),
        'ḿ' => ("m", 2),
        'ế' => ("ê", 2),
        'ề' => ("ê", 4),
        'ê' => {
            return match bytes.get(2..4) {
                Some(s) if s == COMBINING_MACRON => Some(("ê", 1, 4)),
                Some(s) if s == COMBINING_CARON => Some(("ê", 3, 4)),
                _ => None,
            };
        }
        _ => return None,
    };
    Some((base, tone, ch.len_utf8()))
}

#[inline]
pub(crate) fn tone_char(ch: char) -> Option<u8> {
    match ch {
        'ā' | 'ō' | 'ē' | 'ī' | 'ū' | 'ǖ' => Some(1),
        'á' | 'ó' | 'é' | 'í' | 'ú' | 'ǘ' | 'ń' | 'ḿ' | 'ế' => Some(2),
        'ǎ' | 'ǒ' | 'ě' | 'ǐ' | 'ǔ' | 'ǚ' | 'ň' => Some(3),
        'à' | 'ò' | 'è' | 'ì' | 'ù' | 'ǜ' | 'ǹ' | 'ề' => Some(4),
        'a' | 'o' | 'e' | 'i' | 'u' | 'ü' | 'ê' | 'n' | 'm' => Some(0),
        _ => None,
    }
}

#[inline]
fn ascii_neutral_tone(bytes: &[u8]) -> Option<u8> {
    (bytes
        .iter()
        .any(|&b| matches!(b, b'a' | b'o' | b'e' | b'i' | b'u'))
        || matches!(bytes.last(), Some(b'n' | b'm')))
    .then_some(0)
}

pub(crate) fn tone(text: &str) -> Option<u8> {
    let bytes = text.as_bytes();
    if text.is_ascii() {
        return ascii_neutral_tone(bytes);
    }
    let mut min_tone = 5u8;
    let mut has_neutral_vowel = false;
    let mut i = 0usize;
    while i < bytes.len() {
        if let Some((_, t, len)) = match_mark(&text[i..]) {
            if t < min_tone {
                min_tone = t;
                if t == 1 {
                    return Some(1);
                }
            }
            i += len;
        } else {
            let b = bytes[i];
            if b < 0x80 {
                if min_tone == 5 && matches!(b, b'a' | b'o' | b'e' | b'i' | b'u') {
                    has_neutral_vowel = true;
                }
                i += 1;
            } else {
                let ch = text[i..].chars().next().unwrap();
                if min_tone == 5 && matches!(ch, 'ü' | 'ê') {
                    has_neutral_vowel = true;
                }
                i += ch.len_utf8();
            }
        }
    }
    if min_tone < 5 {
        Some(min_tone)
    } else if has_neutral_vowel || matches!(bytes.last(), Some(b'n' | b'm')) {
        Some(0)
    } else {
        None
    }
}

pub(crate) fn push_without_tone(text: &str, out: &mut String) -> Option<u8> {
    let bytes = text.as_bytes();
    if text.is_ascii() {
        out.push_str(text);
        return ascii_neutral_tone(bytes);
    }
    // Each source mark is consumed once, like upstream's global regexp. A second combining
    // mark following the replacement remains part of the caller's original string.
    let mut min_tone = 5u8;
    let mut has_neutral_vowel = false;
    let mut copy_from = 0usize;
    let mut i = 0usize;
    while i < bytes.len() {
        if let Some((base, t, len)) = match_mark(&text[i..]) {
            if copy_from < i {
                out.push_str(&text[copy_from..i]);
            }
            out.push_str(base);
            if t < min_tone {
                min_tone = t;
            }
            i += len;
            copy_from = i;
        } else {
            let b = bytes[i];
            if b < 0x80 {
                if min_tone == 5 && matches!(b, b'a' | b'o' | b'e' | b'i' | b'u') {
                    has_neutral_vowel = true;
                }
                i += 1;
            } else {
                let ch = text[i..].chars().next().unwrap();
                if min_tone == 5 && matches!(ch, 'ü' | 'ê') {
                    has_neutral_vowel = true;
                }
                i += ch.len_utf8();
            }
        }
    }
    if copy_from < bytes.len() {
        out.push_str(&text[copy_from..]);
    }
    if min_tone < 5 {
        Some(min_tone)
    } else if has_neutral_vowel || matches!(bytes.last(), Some(b'n' | b'm')) {
        Some(0)
    } else {
        None
    }
}

pub(crate) fn push_numbered(text: &str, out: &mut String) -> Option<u8> {
    let t = push_without_tone(text, out);
    if let Some(tone) = t {
        out.push(char::from(b'0' + tone));
    }
    t
}

pub(crate) fn numbered_and_tone(text: &str) -> (String, Option<u8>) {
    let mut result = String::with_capacity(text.len() + 1);
    let t = push_numbered(text, &mut result);
    (result, t)
}

fn last_number(text: &str) -> Option<(usize, usize)> {
    let bytes = text.as_bytes();
    let &last = bytes.last()?;
    if last < 0x80 {
        return match last {
            b'0'..=b'4' => Some((bytes.len() - 1, (last - b'0') as usize)),
            0x09..=0x0d | b' ' => Some((bytes.len() - 1, 0)),
            _ => None,
        };
    }
    let (offset, ch) = text.char_indices().next_back()?;
    match ch {
        // JS Number(<one UTF-16 code unit>) also accepts ECMAScript whitespace as zero.
        '\u{00a0}'
        | '\u{1680}'
        | '\u{2000}'..='\u{200a}'
        | '\u{2028}'
        | '\u{2029}'
        | '\u{202f}'
        | '\u{205f}'
        | '\u{3000}'
        | '\u{feff}' => Some((offset, 0)),
        _ => None,
    }
}

fn push_num_to_symbol(syllable: &str, out: &mut String) {
    let (text, has_r, last) = if let Some(stem) = syllable.strip_suffix('r') {
        let mut chars = stem.chars();
        let long_enough = chars
            .next()
            .is_some_and(|c| c.len_utf16() > 1 || chars.next().is_some());
        if long_enough {
            if let Some(found) = last_number(stem) {
                (stem, true, Some(found))
            } else {
                (syllable, false, last_number(syllable))
            }
        } else {
            (syllable, false, last_number(syllable))
        }
    } else {
        (syllable, false, last_number(syllable))
    };
    if let Some((offset, number)) = last {
        let prefix = &text[..offset];
        let bytes = prefix.as_bytes();
        let mut best_prio = usize::MAX;
        let mut best_pos = 0usize;
        let mut i = 0usize;
        while i < bytes.len() {
            let b = bytes[i];
            let (prio, step) = if b < 0x80 {
                let prio = match b {
                    b'a' => 0,
                    b'o' => 1,
                    b'e' => 2,
                    b'v' => 4,
                    b'u' => {
                        if bytes.get(i + 1) == Some(&b'i') {
                            5
                        } else {
                            8
                        }
                    }
                    b'i' => {
                        if bytes.get(i + 1) == Some(&b'u') {
                            6
                        } else {
                            7
                        }
                    }
                    b'n' => 9,
                    b'm' => 10,
                    _ => usize::MAX,
                };
                (prio, 1)
            } else if b == 0xC3 {
                let prio = match bytes.get(i + 1) {
                    Some(&0xBC) => 3,  // 'ü'
                    Some(&0xAA) => 11, // 'ê'
                    _ => usize::MAX,
                };
                (prio, 2)
            } else {
                (usize::MAX, prefix[i..].chars().next().unwrap().len_utf8())
            };
            if prio < best_prio {
                best_prio = prio;
                best_pos = i;
                if prio == 0 {
                    break;
                }
            }
            i += step;
        }
        if best_prio != usize::MAX {
            let (key, row) = MARKS[best_prio];
            out.push_str(&prefix[..best_pos]);
            out.push_str(row[number]);
            out.push_str(&prefix[best_pos + key.len()..]);
            if has_r {
                out.push('r');
            }
            return;
        }
    }
    out.push_str(syllable);
}

fn push_symbol_to_num(syllable: &str, out: &mut String) {
    if syllable.ends_with('r') && !matches!(syllable, "er" | "ēr" | "ér" | "ěr" | "èr") {
        let stem = &syllable[..syllable.len() - 1];
        let saved = out.len();
        if push_numbered(stem, out).is_some_and(|n| n != 0) {
            out.push('r');
            return;
        }
        out.truncate(saved);
    }
    push_numbered(syllable, out);
}

pub fn convert(text: &str, to_symbols: bool) -> String {
    let mut out = String::with_capacity(text.len() + text.len() / 4);
    let mut first = true;
    for syllable in text.split(' ') {
        if !first {
            out.push(' ');
        }
        first = false;
        if to_symbols {
            push_num_to_symbol(syllable, &mut out);
        } else {
            push_symbol_to_num(syllable, &mut out);
        }
    }
    out
}
