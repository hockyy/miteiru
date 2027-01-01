//! Words with more than one reading whose neighbours tell which one it is: 間 (あいだ, ま, かん), 止める
//! (やめる, とめる), 描く (かく, えがく). The cases are rows of data/ja-homographs.txt, which explains their
//! form. They apply after the lattice and keep its word boundaries.

use super::{Token, Tokenizer};
use std::collections::HashMap;

static TABLE: &str = include_str!("../../data/ja-homographs.txt");

/// One thing that may stand before or after a word.
#[derive(Debug)]
enum Term {
    Text(&'static str),
    /// Anywhere in the same clause on that side.
    Near(&'static str),
    /// What the word and the text after it start with.
    Itself(&'static str),
    /// The end of the line or a punctuation mark.
    Edge,
    Number,
    Katakana,
    Kanji,
    /// A neighbour with this part of speech or detail.
    PartOfSpeech(&'static str),
}

/// A side of a case: one of the first must be there, if there are any, and none of the second.
#[derive(Debug, Default)]
struct Side {
    any: Vec<Term>,
    none: Vec<Term>,
}

struct Case {
    reading: &'static str,
    before: Side,
    after: Side,
}

pub(super) struct Homographs(HashMap<&'static str, Vec<Case>>);

/// Punctuation, space, an emoji: whatever no word is written with.
fn is_edge(character: char) -> bool {
    !character.is_alphanumeric()
}

fn is_number(character: char) -> bool {
    character.is_numeric() || "〇一二三四五六七八九十百千万億何数".contains(character)
}

fn is_kanji(character: char) -> bool {
    matches!(character, '\u{3400}'..='\u{9fff}' | '々' | '\u{20000}'..='\u{2ffff}')
}

impl Side {
    fn read(text: &'static str) -> Self {
        let mut side = Self::default();
        let mut excluded = false;
        for word in text.split_whitespace() {
            if word == "!" {
                excluded = true;
                continue;
            }
            let list = if excluded {
                &mut side.none
            } else {
                &mut side.any
            };
            list.push(match word {
                "^" | "$" => Term::Edge,
                "<n>" => Term::Number,
                "<k>" => Term::Katakana,
                "<c>" => Term::Kanji,
                _ => {
                    let name = word.strip_prefix('[').and_then(|w| w.strip_suffix(']'));
                    match (word.strip_prefix('~'), word.strip_prefix('='), name) {
                        (Some(near), _, _) => Term::Near(near),
                        (_, Some(own), _) => Term::Itself(own),
                        (_, _, Some(name)) => Term::PartOfSpeech(name),
                        _ => Term::Text(word),
                    }
                }
            });
        }
        side
    }

    fn fits(&self, holds: impl Fn(&Term) -> bool) -> bool {
        (self.any.is_empty() || self.any.iter().any(&holds)) && !self.none.iter().any(holds)
    }
}

/// What stands on one side of a word.
struct Context<'a> {
    text: &'a str,
    before: bool,
    /// The character and the word next to it.
    nearest: Option<char>,
    neighbour: Option<&'a Token>,
    /// The word and the rest of the line.
    here: &'a str,
}

impl Context<'_> {
    fn holds(&self, term: &Term) -> bool {
        match term {
            Term::Text(word) if self.before => self.text.ends_with(word),
            Term::Text(word) => self.text.starts_with(word),
            Term::Itself(word) => self.here.starts_with(word),
            Term::Near(word) => {
                let clause = if self.before {
                    self.text.rsplit(is_edge).next()
                } else {
                    self.text.split(is_edge).next()
                };
                clause.is_some_and(|clause| clause.contains(word))
            }
            Term::Edge => self.nearest.is_none_or(is_edge),
            Term::Number => self.nearest.is_some_and(is_number),
            Term::Katakana => self
                .nearest
                .is_some_and(|c| matches!(c, 'ァ'..='ヶ' | 'ー')),
            Term::Kanji => self.nearest.is_some_and(is_kanji),
            Term::PartOfSpeech(name) => self.neighbour.is_some_and(|token| {
                [&token.pos, &token.pos_detail_1, &token.pos_detail_2]
                    .iter()
                    .any(|detail| detail == name)
            }),
        }
    }
}

impl Homographs {
    pub fn new() -> Self {
        Self::read(TABLE)
    }

    fn read(table: &'static str) -> Self {
        let mut cases: HashMap<&str, Vec<Case>> = HashMap::new();
        for line in table.lines() {
            let mut sides = line.split('|');
            let mut head = sides.next().unwrap_or("").split_whitespace();
            let (Some(words), Some(reading)) = (head.next(), head.next()) else {
                continue;
            };
            if words.starts_with('#') {
                continue;
            }
            let (before, after) = (sides.next().unwrap_or(""), sides.next().unwrap_or(""));
            for word in words.split('/') {
                cases.entry(word).or_default().push(Case {
                    reading,
                    before: Side::read(before),
                    after: Side::read(after),
                });
            }
        }
        Self(cases)
    }

    fn cases(&self, token: &Token) -> Option<&Vec<Case>> {
        let inflects = matches!(token.pos.as_str(), "動詞" | "形容詞");
        self.0.get(if inflects {
            token.basic_form.as_str()
        } else {
            token.surface_form.as_str()
        })
    }

    pub fn concern(&self, tokens: &[Token]) -> bool {
        tokens.iter().any(|token| self.cases(token).is_some())
    }

    /// The reading the first fitting case gives the word, which starts at byte `start` of the line.
    fn reading(
        &self,
        line: &str,
        start: usize,
        tokens: &[Token],
        index: usize,
    ) -> Option<&'static str> {
        let cases = self.cases(&tokens[index])?;
        let (text, here) = line.split_at(start);
        let before = Context {
            text,
            before: true,
            nearest: text.chars().next_back(),
            neighbour: index.checked_sub(1).map(|index| &tokens[index]),
            here,
        };
        let text = &here[tokens[index].surface_form.len()..];
        let after = Context {
            text,
            before: false,
            nearest: text.chars().next(),
            neighbour: tokens.get(index + 1),
            here,
        };
        cases
            .iter()
            .find(|case| {
                case.before.fits(|term| before.holds(term))
                    && case.after.fits(|term| after.holds(term))
            })
            .map(|case| case.reading)
    }
}

impl Tokenizer {
    /// Gives each homograph the reading of its case. Returns which words are settled.
    pub(super) fn settle_homographs(&self, tokens: &mut [Token]) -> Vec<bool> {
        let mut settled = vec![false; tokens.len()];
        if !self.homographs.concern(tokens) {
            return settled;
        }
        let line: String = tokens.iter().map(|t| t.surface_form.as_str()).collect();
        let mut start = 0;
        for index in 0..tokens.len() {
            let here = start;
            start += tokens[index].surface_form.len();
            if tokens[index].word_id < 0 {
                continue;
            }
            let Some(reading) = self.homographs.reading(&line, here, tokens, index) else {
                continue;
            };
            // 入れ方, 見分け方: a way of doing it, whatever follows. Only あなた方 and 明け方 are がた.
            if tokens[index].surface_form == "方"
                && tokens[index].pos_detail_1 == "接尾"
                && reading != "ガタ"
            {
                continue;
            }
            settled[index] = true;
            if let Some(token) = self.with_reading(&tokens[index], reading) {
                tokens[index] = token;
            }
        }
        settled
    }

    /// The word with another reading: a noun's whole reading, the first kana of an inflected word's, or
    /// `old>new` for a part that changes. None if it reads so already.
    fn with_reading(&self, token: &Token, reading: &str) -> Option<Token> {
        let current = token.reading.as_deref().unwrap_or("");
        if let Some((old, new)) = reading.split_once('>') {
            let changed = current
                .strip_prefix(old)
                .map(|rest| format!("{new}{rest}"))?;
            return Some(Token {
                reading: Some(changed.clone()),
                pronunciation: Some(changed),
                ..token.clone()
            });
        }
        let (reading, detail) = reading
            .split_once('/')
            .map_or((reading, None), |(reading, detail)| (reading, Some(detail)));
        if matches!(token.pos.as_str(), "動詞" | "形容詞") {
            if current.starts_with(reading) {
                return None;
            }
            let same = self.known_token(&token.surface_form, token.word_position, |fields| {
                fields[1] == token.pos
                    && fields[6] == token.conjugated_form
                    && fields[8].starts_with(reading)
            });
            if same.is_some() {
                return same;
            }
        }
        if current == reading {
            return None;
        }
        // The plain noun before a name or a suffix that is read the same.
        let known = |plain: bool| {
            self.known_token(&token.surface_form, token.word_position, |fields| {
                fields[8] == reading
                    && match detail {
                        Some(detail) => fields[2..4].contains(&detail),
                        // 守り is no form of 守る here, but 臭い can be the noun におい.
                        None if fields[1] == "動詞" => false,
                        None => !plain || !matches!(fields[2], "固有名詞" | "接尾"),
                    }
            })
        };
        known(true).or_else(|| known(false)).or_else(|| {
            let noun = token.pos == "名詞";
            // A character IPADIC lacks (圧) has no dictionary form either.
            let unknown = token.basic_form == "*";
            Some(Token {
                basic_form: if unknown {
                    &token.surface_form
                } else {
                    &token.basic_form
                }
                .clone(),
                pos_detail_1: if noun { "一般" } else { &token.pos_detail_1 }.into(),
                pos_detail_2: if noun { "*" } else { &token.pos_detail_2 }.into(),
                pos_detail_3: if noun { "*" } else { &token.pos_detail_3 }.into(),
                reading: Some(reading.into()),
                pronunciation: Some(reading.into()),
                ..token.clone()
            })
        })
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn every_row_of_the_table_is_read() {
        let rows = TABLE
            .lines()
            .filter(|line| !line.trim().is_empty() && !line.starts_with('#'));
        for line in rows {
            let sides: Vec<&str> = line.split('|').collect();
            assert_eq!(sides.len(), 3, "{line}");
            let head: Vec<&str> = sides[0].split_whitespace().collect();
            assert_eq!(head.len(), 2, "{line}");
            assert!(
                head[1].split('/').next().is_some_and(|reading| reading
                    .chars()
                    .all(|c| matches!(c, 'ァ'..='ヶ' | 'ー' | '>'))),
                "{line}"
            );
        }
        assert!(Homographs::new().0.len() > 50);
    }

    #[test]
    fn sides_take_any_of_their_terms_and_none_of_the_excluded() {
        let side = Side::read("の ~ピアノ ^ <n> ! その この");
        let fits = |text: &str| {
            let context = Context {
                text,
                before: true,
                nearest: text.chars().next_back(),
                neighbour: None,
                here: "音がする",
            };
            side.fits(|term| context.holds(term))
        };
        for text in ["私の", "", "はい、", "ピアノがうまく", "3", "三"] {
            assert!(fits(text), "{text}");
        }
        for text in ["その", "この", "人が", "ピアノ。人が"] {
            assert!(!fits(text), "{text}");
        }
        assert!(Side::read("").fits(|_| false));
    }
}
