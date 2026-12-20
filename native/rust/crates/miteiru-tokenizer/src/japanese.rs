//! A byte-indexed, minimum-cost IPADIC lattice with independent app and user lexicons.

mod costs;
mod dictionary;
mod extras;
mod readings;
pub mod suffix;

use crate::lexicon::{ExtraWord, WordSource};
use dictionary::{short, Dictionary};
pub use extras::{jmdict_words, parse_jmdict_words, DictionaryWord};
use extras::{word_cost, ExtraLexicon};
use std::collections::{BTreeMap, HashMap};
use std::path::Path;
use unicode_normalization::UnicodeNormalization;

#[derive(Clone, Debug, PartialEq, Eq, serde::Serialize, serde::Deserialize)]
pub struct Token {
    pub word_id: i64,
    pub word_type: String,
    pub word_position: usize,
    pub surface_form: String,
    pub pos: String,
    pub pos_detail_1: String,
    pub pos_detail_2: String,
    pub pos_detail_3: String,
    pub conjugated_type: String,
    pub conjugated_form: String,
    pub basic_form: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub reading: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub pronunciation: Option<String>,
    /// Pronunciation of an isolated numeral and counter together, attached to the counter.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub counter_reading: Option<CounterReading>,
}

#[derive(Clone, Debug, PartialEq, Eq, serde::Serialize, serde::Deserialize)]
pub struct CounterReading {
    pub number: String,
    pub counter: String,
    /// The counter before sound changes, for matching the right dictionary entry.
    pub base: String,
}

#[derive(Clone, Copy)]
enum Kind {
    Known,
    Unknown,
    KanaAdjective,
    App,
    User,
}

struct Node {
    id: u32,
    kind: Kind,
    end: usize,
    right: u16,
    cost: i64,
    previous: usize,
    same_end: usize,
}

const NO_NODE: usize = usize::MAX;

fn short_hiragana(surface: &str) -> bool {
    surface.len() == 2 * 'あ'.len_utf8() && surface.chars().all(|c| matches!(c, 'ぁ'..='ゖ'))
}

// In rapid speech the subject particle often drops. IPADIC's cheap つつ
// can then straddle the end of こいつ and the start of つよい, yielding
// こい / つつ / よい. Keep つつ available in e.g. 乞いつつ and こいつつある.
fn pronoun_before_predicate(tail: &str) -> bool {
    tail.strip_prefix("こいつつ").is_some_and(|rest| {
        [
            "よ",
            "えー",
            "ええ",
            "えぇ",
            "まんね",
            "いて",
            "かえ",
            "かま",
        ]
        .iter()
        .any(|prefix| rest.starts_with(prefix))
    })
}

fn predecessors(nodes: &[Node], mut index: usize) -> impl Iterator<Item = usize> + '_ {
    std::iter::from_fn(move || {
        let current = index;
        index = nodes.get(current)?.same_end;
        Some(current)
    })
}

struct Candidate {
    id: u32,
    kind: Kind,
    end: usize,
    left: u16,
    right: u16,
    cost: i32,
}

pub struct Tokenizer {
    dictionary: Dictionary,
    app: ExtraLexicon,
    user: ExtraLexicon,
    pub(crate) lemmas: HashMap<Box<str>, u16>,
    app_readings: Vec<Box<str>>,
    noun_context: (u16, u16),
    adjective_template: Option<u32>,
}

impl Tokenizer {
    pub fn from_directory(directory: &Path) -> Result<Self, String> {
        Self::load_with(|name| dictionary::gzip_asset(directory, name))
    }

    pub fn load_with(read: impl FnMut(&str) -> Result<Vec<u8>, String>) -> Result<Self, String> {
        let mut dictionary = Dictionary::load(read)?;
        costs::apply(&mut dictionary, costs::TABLE);
        let mut noun_context = (0, 0);
        dictionary.prefixes("猫", |length, key| {
            if length != "猫".len() {
                return;
            }
            for id in dictionary.known.targets(key) {
                if dictionary.known.feature(*id).starts_with("猫,名詞,一般,") {
                    noun_context = (
                        short(&dictionary.known.data, *id as usize) as u16,
                        short(&dictionary.known.data, *id as usize + 2) as u16,
                    );
                }
            }
        });
        // Use the IPADIC connection costs of a regular i-adjective. This
        // lets the lattice read って as a quotation in ラグいって言った.
        let mut adjective_template = None;
        dictionary.prefixes("すごい", |length, key| {
            if length == "すごい".len() {
                for id in dictionary.known.targets(key) {
                    if dictionary
                        .known
                        .feature(*id)
                        .starts_with("すごい,形容詞,自立,")
                    {
                        adjective_template = Some(*id);
                    }
                }
            }
        });
        Ok(Self {
            dictionary,
            app: ExtraLexicon::default(),
            user: ExtraLexicon::default(),
            lemmas: HashMap::new(),
            app_readings: Vec::new(),
            noun_context,
            adjective_template,
        })
    }

    pub fn has_surface(&self, surface: &str) -> bool {
        self.dictionary.has_surface(surface)
    }

    pub fn set_user_words(&mut self, words: &[ExtraWord]) {
        self.user = ExtraLexicon::new(
            words
                .iter()
                .filter(|word| word.source != WordSource::AppDictionary)
                .cloned(),
        );
    }

    pub fn set_dictionary_words(&mut self, words: impl IntoIterator<Item = DictionaryWord>) {
        self.set_dictionary_words_with_app(words, false);
    }

    pub fn set_dictionary_words_with_app(
        &mut self,
        words: impl IntoIterator<Item = DictionaryWord>,
        app_words: bool,
    ) {
        self.load_dictionary_words(app_words, |push| {
            for word in words {
                push(word);
            }
            Ok(())
        })
        .expect("infallible dictionary scan");
    }

    pub fn load_dictionary_words(
        &mut self,
        app_words: bool,
        scan: impl FnOnce(&mut dyn FnMut(DictionaryWord)) -> Result<(), String>,
    ) -> Result<(), String> {
        let mut lemmas = HashMap::<Box<str>, u16>::new();
        let mut candidates = BTreeMap::<String, (Box<str>, bool)>::new();
        scan(&mut |word| {
            let length = word.surface.chars().count();
            if app_words
                && (2..=8).contains(&length)
                && word.surface.chars().all(is_kanji)
                && !looks_counted(&word.surface)
                && !self.dictionary.has_surface(&word.surface)
            {
                candidates
                    .entry(word.surface.clone())
                    .and_modify(|(_, noun)| *noun &= word.noun)
                    .or_insert((word.reading.into_boxed_str(), word.noun));
            }
            lemmas
                .entry(word.surface.into_boxed_str())
                .and_modify(|bits| *bits |= word.conditions)
                .or_insert(word.conditions);
        })?;
        let (words, readings): (Vec<_>, Vec<_>) = candidates
            .into_iter()
            .filter(|(_, (_, noun))| *noun)
            .map(|(surface, (reading, _))| {
                (
                    ExtraWord {
                        surface,
                        source: WordSource::AppDictionary,
                    },
                    reading,
                )
            })
            .unzip();
        self.lemmas = lemmas;
        self.app = ExtraLexicon::new(words);
        self.app_readings = readings;
        Ok(())
    }

    pub fn app_word_count(&self) -> usize {
        self.app.words.len()
    }

    /// Supply a small set of reviewed candidates before segmentation. An
    /// ordinary join cannot recover 編集 / おつです from 編 / 集お / つ / です.
    /// Preserve existing app readings and keep user words on their own layer.
    pub fn add_spoken_words(&mut self, words: Vec<(String, String)>) {
        if words.is_empty() {
            return;
        }
        let mut candidates: BTreeMap<_, _> = std::mem::take(&mut self.app)
            .words
            .into_iter()
            .map(|word| word.surface)
            .zip(std::mem::take(&mut self.app_readings))
            .collect();
        for (surface, reading) in words {
            // IPADIC can know a homograph of a reaction such as すこ.
            // Keep its original analysis in the lattice, too.
            if short_hiragana(&surface) || !self.dictionary.has_surface(&surface) {
                candidates
                    .entry(surface)
                    .or_insert_with(|| reading.into_boxed_str());
            }
        }
        let (words, readings): (Vec<_>, Vec<_>) = candidates
            .into_iter()
            .map(|(surface, reading)| {
                (
                    ExtraWord {
                        surface,
                        source: WordSource::AppDictionary,
                    },
                    reading,
                )
            })
            .unzip();
        self.app = ExtraLexicon::new(words);
        self.app_readings = readings;
    }

    /// Supplement the lemma table without overriding a spelling (including
    /// a non-inflecting one) that the pack already knows.
    pub fn add_missing_lemma(&mut self, surface: &str, conditions: u16) {
        if conditions != 0 {
            self.lemmas.entry(surface.into()).or_insert(conditions);
        }
    }

    pub fn memory_bytes(&self) -> usize {
        self.dictionary.memory_bytes()
            + self.app.memory_bytes()
            + self.user.memory_bytes()
            + self.lemmas.capacity() * (std::mem::size_of::<(Box<str>, u16)>() + 1)
            + self.lemmas.keys().map(|key| key.len()).sum::<usize>()
            + self.app_readings.capacity() * std::mem::size_of::<Box<str>>()
            + self
                .app_readings
                .iter()
                .map(|reading| reading.len())
                .sum::<usize>()
    }

    /// The lattice's words for `text`, with readings settled in context (numbers and counters, and the
    /// words whose neighbours decide their reading: japanese/readings.rs).
    pub fn tokenize(&self, text: &str) -> Vec<Token> {
        readings::refine(self, self.lattice(text))
    }

    fn lattice(&self, text: &str) -> Vec<Token> {
        if text.is_empty() {
            return Vec::new();
        }
        let mut group_ends = vec![0; text.len() + 1];
        let mut following = None;
        for (start, character) in text.char_indices().rev() {
            let (category, definition) = self.dictionary.category(character);
            let end = match following {
                Some((next_category, next_end))
                    if definition.group && category == next_category =>
                {
                    next_end
                }
                _ => start + character.len_utf8(),
            };
            group_ends[start] = end;
            following = Some((category, end));
        }
        // Each end position heads a list of nodes in reverse insertion order.
        // This avoids allocating a separate vector at every reachable byte.
        let mut ends = vec![NO_NODE; text.len() + 1];
        let mut nodes = Vec::with_capacity(text.len().min(1024) + 1);
        nodes.push(Node {
            id: 0,
            kind: Kind::Known,
            end: 0,
            right: 0,
            cost: 0,
            previous: 0,
            same_end: NO_NODE,
        });
        ends[0] = 0;
        let mut candidates = Vec::with_capacity(32);
        for (start, character) in text.char_indices() {
            if ends[start] == NO_NODE {
                continue;
            }
            candidates.clear();
            let tail = &text[start..];
            let prefer_pronoun = pronoun_before_predicate(tail);
            self.dictionary.prefixes(tail, |length, key| {
                let adjustment = if prefer_pronoun && length == "こいつ".len() {
                    -8000
                } else {
                    0
                };
                for id in self.dictionary.known.targets(key) {
                    candidates.push(self.candidate(*id, Kind::Known, start + length, adjustment));
                }
            });
            let known = !candidates.is_empty();
            if matches!(character, 'ァ'..='ヶ') {
                if let Some(word) = self.kana_adjective(text, start, group_ends[start], &candidates)
                {
                    candidates.push(word);
                }
            }
            if needs_normalization(character) {
                let (normalized, offsets) = normalized_prefix(tail);
                self.dictionary.prefixes(&normalized, |length, key| {
                    if let Some(Some(original)) = offsets.get(length) {
                        for id in self.dictionary.known.targets(key) {
                            candidates.push(self.candidate(
                                *id,
                                Kind::Known,
                                start + original,
                                200,
                            ));
                        }
                    }
                });
            }
            for (lexicon, kind) in [(&self.app, Kind::App), (&self.user, Kind::User)] {
                lexicon.prefixes(tail, |length, index| {
                    // Short kana reactions like おつ must not steal the
                    // beginning of おつかい. Longer entries such as おつです
                    // and the learner's personal words still compete.
                    let count = tail[..length].chars().count();
                    let mut cost = word_cost(lexicon.words[index].source, count);
                    if matches!(kind, Kind::App) && short_hiragana(&tail[..length]) {
                        match tail[length..].chars().next() {
                            Some('ぁ'..='ゖ') => return,
                            // Favour an attested standalone reaction over
                            // spurious verb fragments (と / こす / こ).
                            None | Some('。' | '、' | '！' | '？' | '!' | '?' | '…') => {
                                cost = 0
                            }
                            _ => {}
                        }
                    }
                    candidates.push(Candidate {
                        id: index as u32,
                        kind,
                        end: start + length,
                        left: self.noun_context.0,
                        right: self.noun_context.1,
                        cost,
                    })
                });
            }
            let (category_id, category) = self.dictionary.category(character);
            if let Some((length, numeric)) = shape_length(tail) {
                let mut previous = text[..start].chars().rev();
                let preceding = previous.next();
                let numeric_char = |character: char| {
                    character.is_ascii_digit()
                        || ('０'..='９').contains(&character)
                        || is_han_number(character)
                };
                let continuation = numeric
                    && preceding.is_some_and(|character| {
                        numeric_char(character)
                            || character.is_ascii_alphabetic()
                            || (matches!(character, '.' | '．' | ',' | ':' | '：')
                                && previous.next().is_some_and(numeric_char))
                    });
                let longest = candidates
                    .iter()
                    .map(|candidate| candidate.end - start)
                    .max()
                    .unwrap_or(0);
                if !continuation
                    && length > longest
                    && (numeric || start + length != group_ends[start])
                {
                    let template = self.dictionary.category(if numeric { '0' } else { 'A' }).0;
                    for id in self.dictionary.unknown.targets(template) {
                        let mut candidate = self.candidate(*id, Kind::Unknown, start + length, 0);
                        if numeric {
                            candidate.cost = candidate
                                .cost
                                .min(1000 - 1000 * tail[..length].chars().count() as i32);
                        }
                        candidates.push(candidate);
                    }
                }
            }
            if !known || category.invoke {
                // A lone hiragana outside IPADIC (e.g. ゃ in なきゃ) must
                // not turn the rest of a clause into a cheap unknown noun.
                // Let the next position compete for known words and endings.
                let length = if matches!(character, 'ぁ'..='ゖ') {
                    character.len_utf8()
                } else {
                    group_ends[start] - start
                };
                for id in self.dictionary.unknown.targets(category_id) {
                    candidates.push(self.candidate(*id, Kind::Unknown, start + length, 0));
                }
            }
            for candidate in &candidates {
                let mut best = i64::MAX;
                let mut previous = 0;
                for predecessor in predecessors(&nodes, ends[start]) {
                    let node = &nodes[predecessor];
                    let cost = node.cost
                        + i64::from(self.dictionary.connection(node.right, candidate.left))
                        + i64::from(candidate.cost);
                    // On ties retain the earliest inserted predecessor.
                    if cost <= best {
                        best = cost;
                        previous = predecessor;
                    }
                }
                let index = nodes.len();
                nodes.push(Node {
                    id: candidate.id,
                    kind: candidate.kind,
                    end: candidate.end,
                    right: candidate.right,
                    cost: best,
                    previous,
                    same_end: ends[candidate.end],
                });
                ends[candidate.end] = index;
            }
        }
        let last = predecessors(&nodes, ends[text.len()]);
        let Some(mut index) = last.min_by_key(|&index| {
            let node = &nodes[index];
            (
                node.cost + i64::from(self.dictionary.connection(node.right, 0)),
                index,
            )
        }) else {
            return Vec::new();
        };
        let mut path = Vec::new();
        while index != 0 {
            path.push(index);
            index = nodes[index].previous;
        }
        path.reverse();
        let mut position = 1;
        path.into_iter()
            .map(|index| {
                let node = &nodes[index];
                let surface = &text[nodes[node.previous].end..node.end];
                let token = self.format(node, surface, position);
                position += surface.chars().count();
                token
            })
            .collect()
    }

    // A katakana stem can also be a noun on its own (e.g. キモ). Only
    // offer the adjective for exact dictionary forms absent from IPADIC.
    fn kana_adjective(
        &self,
        text: &str,
        start: usize,
        stem_end: usize,
        known: &[Candidate],
    ) -> Option<Candidate> {
        let template = self.adjective_template?;
        let rest = text[stem_end..].strip_prefix('い')?;
        let end = text.len() - rest.len();
        // Bound the work per start position, even in a long run of katakana.
        let stem = &text[start..stem_end];
        if !(2..=16).contains(&(stem.len() / 'ア'.len_utf8()))
            || known.iter().any(|candidate| candidate.end == end)
            || self.lemmas.get(&text[start..end])? & suffix::ADJI == 0
            || !stem.chars().all(|c| matches!(c, 'ァ'..='ヶ' | 'ー'))
            || !adjective_continuation(rest)
        {
            return None;
        }
        Some(self.candidate(template, Kind::KanaAdjective, end, 0))
    }

    fn candidate(&self, id: u32, kind: Kind, end: usize, penalty: i32) -> Candidate {
        let entries = if matches!(kind, Kind::Unknown) {
            &self.dictionary.unknown
        } else {
            &self.dictionary.known
        };
        let offset = id as usize;
        Candidate {
            id,
            kind,
            end,
            left: short(&entries.data, offset) as u16,
            right: short(&entries.data, offset + 2) as u16,
            cost: i32::from(short(&entries.data, offset + 4)) + penalty,
        }
    }

    fn format(&self, node: &Node, surface: &str, position: usize) -> Token {
        let unknown = matches!(node.kind, Kind::Unknown);
        let extra = matches!(node.kind, Kind::App | Kind::User);
        let entries = if unknown {
            &self.dictionary.unknown
        } else {
            &self.dictionary.known
        };
        // IPADIC has ten fields. Read them in order without allocating a
        // temporary vector of slices for every token.
        let mut fields = if extra { "" } else { entries.feature(node.id) }.split(',');
        fields.next(); // surface
        let mut field = || fields.next().unwrap_or("*").to_string();
        let pos = if extra { "名詞".into() } else { field() };
        let pos_detail_1 = if extra { "一般".into() } else { field() };
        let pos_detail_2 = field();
        let pos_detail_3 = field();
        let conjugated_type = field();
        let conjugated_form = field();
        let adjective = matches!(node.kind, Kind::KanaAdjective);
        let basic_form = if extra || adjective {
            surface.into()
        } else {
            field()
        };
        let reading = if adjective {
            Some(format!("{}イ", surface.strip_suffix('い').unwrap()))
        } else if matches!(node.kind, Kind::App) {
            Some(self.app_readings[node.id as usize].to_string())
        } else if unknown || extra {
            None
        } else {
            fields.next().map(str::to_string)
        };
        Token {
            word_id: if extra {
                -(node.id as i64) - 1
            } else {
                node.id as i64
            },
            word_type: if unknown || adjective {
                "UNKNOWN"
            } else {
                "KNOWN"
            }
            .into(),
            word_position: position,
            surface_form: surface.into(),
            pos,
            pos_detail_1,
            pos_detail_2,
            pos_detail_3,
            conjugated_type,
            conjugated_form,
            basic_form,
            pronunciation: if unknown || matches!(node.kind, Kind::User) {
                None
            } else if extra || adjective {
                reading.clone()
            } else {
                fields.next().map(str::to_string)
            },
            reading,
            counter_reading: None,
        }
    }

    pub fn tokenize_with_suffixes(&self, text: &str) -> Vec<Token> {
        suffix::join(self.tokenize(text), &self.lemmas, |tail| {
            self.tokenize(tail)
        })
    }
}

// If the next character is hiragana, the い can instead start another
// word (ラグ / いらない). Accept ordinary endings and quote particles,
// but don't cut through an independent verb such as いわない.
fn adjective_continuation(rest: &str) -> bool {
    let run = rest
        .split(|c| !matches!(c, 'ぁ'..='ゖ'))
        .next()
        .unwrap_or("");
    run.is_empty()
        || run
            .chars()
            .all(|c| "ねよなわぞぜさかしとぁあっ".contains(c))
        || [
            "です",
            "だ",
            "じゃ",
            "でしょ",
            "っていう",
            "ってば",
            "ってこと",
            "という",
            "から",
            "こと",
            "かも",
            "けど",
            "けれど",
            "の",
            "ん",
            "まま",
            "とき",
            "ところ",
            "わけ",
            "そう",
            "みたい",
            "くらい",
            "ぐらい",
            "すぎ",
        ]
        .iter()
        .any(|p| run.starts_with(p))
        || matches!(run, "って" | "ってさ" | "ってよ" | "ってね" | "っていった")
}

fn is_kanji(character: char) -> bool {
    matches!(character as u32, 0x3400..=0x4dbf | 0x4e00..=0x9fff | 0x20000..=0x2ffff)
        || character == '々'
}

fn is_han_number(character: char) -> bool {
    "〇零一二三四五六七八九十百千万億兆".contains(character)
}

fn looks_counted(surface: &str) -> bool {
    let rest = surface.trim_start_matches(is_han_number);
    rest.len() != surface.len()
        && (rest.chars().count() <= 1
            || rest.starts_with(|character: char| {
                "人年月日歳才回番階枚個本頭匹羽台冊杯度時分秒割組面点級円銭".contains(character)
            }))
}

fn needs_normalization(character: char) -> bool {
    matches!(character as u32, 0xff01..=0xff5e | 0xff66..=0xff9f)
}

fn shape_length(text: &str) -> Option<(usize, bool)> {
    let first = text.chars().next()?;
    let digit = |character: char| character.is_ascii_digit() || ('０'..='９').contains(&character);
    let latin = |character: char| {
        character.is_ascii_alphabetic()
            || ('Ａ'..='Ｚ').contains(&character)
            || ('ａ'..='ｚ').contains(&character)
    };
    let mut numeric = digit(first) || is_han_number(first);
    if !numeric && !latin(first) && !matches!(first, '#' | '@') {
        return None;
    }
    let mut end = 0;
    let mut count = 0;
    for (offset, character) in text.char_indices().take(256) {
        count += 1;
        let next = text[offset + character.len_utf8()..].chars().next();
        let allowed = if numeric {
            if digit(character) || is_han_number(character) {
                true
            } else if matches!(character, 'D' | 'G' | 'K')
                && text[..offset].chars().all(digit)
                && next.is_none_or(|character| !latin(character) && !digit(character))
            {
                numeric = false;
                true
            } else if matches!(character, '.' | '．' | ':' | '：') {
                next.is_some_and(digit)
            } else if matches!(character, '%' | '％') {
                end = offset + character.len_utf8();
                break;
            } else if character == ',' {
                let mut following = text[offset + 1..].chars();
                following
                    .by_ref()
                    .take(3)
                    .filter(|character| digit(*character))
                    .count()
                    == 3
                    && following.next().is_none_or(|character| !digit(character))
            } else {
                false
            }
        } else {
            latin(character)
                || digit(character)
                || character == '_'
                || (offset == 0
                    && matches!(character, '#' | '@')
                    && next.is_some_and(|character| latin(character) || digit(character)))
                || (offset > 0
                    && matches!(character, '-' | '－' | '\'' | '’' | '.')
                    && next.is_some_and(|character| latin(character) || digit(character)))
        };
        if !allowed {
            break;
        }
        end = offset + character.len_utf8();
    }
    if count >= 256 {
        return None;
    }
    (end > first.len_utf8()).then_some((end, numeric))
}

fn normalized_prefix(text: &str) -> (String, Vec<Option<usize>>) {
    let mut normalized = String::new();
    let mut offsets = vec![Some(0)];
    let mut characters = text.char_indices().peekable();
    for _ in 0..128 {
        let Some((start, character)) = characters.next() else {
            break;
        };
        if !needs_normalization(character) {
            break;
        }
        let mut end = start + character.len_utf8();
        if characters
            .peek()
            .is_some_and(|(_, next)| matches!(*next, '\u{ff9e}' | '\u{ff9f}'))
        {
            let (offset, next) = characters.next().unwrap();
            end = offset + next.len_utf8();
        }
        normalized.extend(text[start..end].nfkc());
        offsets.resize(normalized.len() + 1, None);
        offsets[normalized.len()] = Some(end);
    }
    (normalized, offsets)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn normalization_preserves_original_boundaries() {
        let (text, offsets) = normalized_prefix("ｶﾞｯﾂＰＣ１２です");
        assert_eq!(text, "ガッツPC12");
        assert_eq!(offsets[text.len()], Some("ｶﾞｯﾂＰＣ１２".len()));
        assert_eq!(offsets[1], None);
    }

    #[test]
    fn malformed_dictionary_returns_error() {
        assert!(Tokenizer::load_with(|_| Ok(vec![0; 3])).is_err());
    }

    #[test]
    fn subtitle_shapes_stop_at_script_and_punctuation_boundaries() {
        for (text, expected, numeric) in [
            ("Wi-Fiで", "Wi-Fi", false),
            ("USB-Cを", "USB-C", false),
            ("abc123です", "abc123", false),
            ("3D映画", "3D", false),
            ("#tag。", "#tag", false),
            ("3.5秒", "3.5", true),
            ("20%です", "20%", true),
            ("12:30に", "12:30", true),
            ("1,980円", "1,980", true),
            ("五百円", "五百", true),
        ] {
            assert_eq!(
                shape_length(text),
                Some((expected.len(), numeric)),
                "{text}"
            );
        }
        assert_eq!(shape_length("1,2人"), None);
        assert_eq!(shape_length("2.5kg"), Some((3, true)));
        assert_eq!(shape_length("500ml"), Some((3, true)));
        assert_eq!(shape_length("1万2000円"), Some(("1万2000".len(), true)));
        assert!(looks_counted("一兎"));
        assert!(looks_counted("一番上"));
        assert!(!looks_counted("三角形"));
    }
}
