use super::lemmas::Lemmas;
use super::Token;
use std::collections::{HashMap, HashSet, VecDeque};
use std::sync::OnceLock;
mod honorific;
mod repair;

pub const V1: u16 = 1;
pub const V5: u16 = 2;
pub const V5KS: u16 = 4;
pub const VS: u16 = 8;
pub const VK: u16 = 16;
pub const ADJI: u16 = 32;
pub const NA: u16 = 64;
pub const NOUN: u16 = 128;
const MASU: u16 = 256;
const TE: u16 = 512;
const NAI: u16 = 1024;
const ANY: u16 = u16::MAX;

pub fn pos_bits(tags: impl IntoIterator<Item = impl AsRef<str>>) -> u16 {
    tags.into_iter().fold(0, |bits, tag| {
        bits | match tag.as_ref() {
            "v1" | "v1-s" => V1,
            "v5k-s" => V5KS,
            "vs" | "vs-i" | "vs-s" | "vs-c" => VS,
            "vk" => VK,
            "adj-i" | "adj-ix" => ADJI,
            "adj-na" => NA,
            value if value.starts_with("v5") => V5,
            value if value == "n" || value.starts_with("n-") => NOUN,
            _ => 0,
        }
    })
}

struct Rule {
    from: String,
    to: String,
    input: u16,
    output: u16,
}

const GODAN: [(&str, &str, &str, &str, &str, &str, &str); 9] = [
    ("う", "い", "わ", "え", "お", "って", "った"),
    ("く", "き", "か", "け", "こ", "いて", "いた"),
    ("ぐ", "ぎ", "が", "げ", "ご", "いで", "いだ"),
    ("す", "し", "さ", "せ", "そ", "して", "した"),
    ("つ", "ち", "た", "て", "と", "って", "った"),
    ("ぬ", "に", "な", "ね", "の", "んで", "んだ"),
    ("ぶ", "び", "ば", "べ", "ぼ", "んで", "んだ"),
    ("む", "み", "ま", "め", "も", "んで", "んだ"),
    ("る", "り", "ら", "れ", "ろ", "って", "った"),
];

fn rules() -> &'static [Rule] {
    static RULES: OnceLock<Vec<Rule>> = OnceLock::new();
    RULES.get_or_init(|| {
        let mut rules = Vec::new();
        let mut add = |from: &str, to: &str, input, output| {
            rules.push(Rule {
                from: from.into(),
                to: to.into(),
                input,
                output,
            })
        };
        for (from, to) in [
            ("ません", "ます"),
            ("ました", "ます"),
            ("ませんでした", "ます"),
            ("ましょう", "ます"),
            ("まして", "ます"),
        ] {
            add(from, to, ANY, MASU);
        }
        for (from, to, input, output) in [
            ("かった", "い", ANY, ADJI | NAI),
            ("かったら", "い", ANY, ADJI | NAI),
            ("くない", "い", ADJI | NAI, ADJI),
            ("くて", "い", ANY, ADJI | NAI),
            ("ければ", "い", ANY, ADJI | NAI),
            ("さ", "い", ANY, ADJI),
            ("そう", "い", ANY, ADJI),
            ("ます", "る", MASU, V1),
            ("ない", "る", NAI, V1),
            ("た", "る", ANY, V1),
            ("たら", "る", ANY, V1),
            ("たり", "る", ANY, V1),
            ("て", "る", TE, V1),
            ("れば", "る", ANY, V1 | V5),
            ("られる", "る", V1, V1 | V5),
            ("れる", "る", V1, V1 | V5),
            ("させる", "る", V1, V1),
            ("たい", "る", ADJI, V1),
            ("そう", "る", ANY, V1),
            ("すぎる", "る", V1, V1),
            ("すぎる", "い", V1, ADJI),
            ("ちゃう", "てしまう", V5, TE),
            ("じゃう", "でしまう", V5, TE),
            ("とく", "ておく", V5, TE),
            ("どく", "でおく", V5, TE),
            ("なきゃ", "ない", ANY, NAI),
            ("なくちゃ", "ない", ANY, NAI),
            ("んだ", "", ANY, ANY),
            ("んです", "", ANY, ANY),
            ("んだった", "", ANY, ANY),
            ("っす", "", ANY, ANY),
            ("じゃん", "", ANY, ANY),
            ("っけ", "", ANY, ANY),
            ("らしい", "", ADJI, ANY),
            ("っぽい", "", ADJI, NOUN | NA),
            ("っぽい", "る", ADJI, V1),
            ("んじゃない", "", NAI | ADJI, ANY),
            ("たがる", "たい", V5, ADJI),
            ("がる", "い", V5, ADJI),
            ("んない", "らない", NAI, NAI),
            // 知らねえ, 行きてー, 信じらんない and 待ってろ.
            ("ねえ", "ない", ANY, NAI | ADJI),
            ("ねぇ", "ない", ANY, NAI | ADJI),
            ("ねー", "ない", ANY, NAI | ADJI),
            ("てえ", "たい", ANY, ADJI),
            ("てぇ", "たい", ANY, ADJI),
            ("てー", "たい", ANY, ADJI),
            ("らんない", "られない", NAI, NAI),
            ("てろ", "て", ANY, TE),
            ("でろ", "で", ANY, TE),
            ("さそう", "い", ANY, ADJI | NAI),
            ("すぎる", "", V1, NA),
            ("よう", "る", ANY, V1),
            ("います", "る", MASU, V5),
            // The request form of くださる ends in い, not the regular godan え.
            // Keep this specific so stems like 使い are not imperatives.
            ("ください", "くださる", ANY, V5),
            ("下さい", "下さる", ANY, V5),
            ("ませ", "ます", ANY, MASU),
            ("ないで", "ない", TE, NAI),
            ("くんない", "くれない", NAI, NAI),
            ("ちゃ", "て", TE, TE),
            ("じゃ", "で", TE, TE),
        ] {
            add(from, to, input, output);
        }
        for (ending, stem, negative, potential, volitional, te, past) in GODAN {
            let conditions = V5 | if ending == "く" { V5KS } else { 0 };
            add(&format!("{stem}ます"), ending, MASU, conditions);
            add(&format!("{negative}ない"), ending, NAI, conditions);
            add(&format!("{negative}れる"), ending, V1, conditions);
            add(&format!("{negative}せる"), ending, V1, conditions);
            // Short causative-passive, e.g. 買わされる. サ行 takes させられる.
            if ending != "す" {
                add(&format!("{negative}される"), ending, V1, conditions);
            }
            add(&format!("{potential}る"), ending, V1, conditions);
            add(&format!("{potential}ば"), ending, ANY, conditions);
            add(&format!("{volitional}う"), ending, ANY, conditions);
            add(&format!("{stem}たい"), ending, ADJI, conditions);
            add(&format!("{stem}そう"), ending, ANY, conditions);
            add(&format!("{stem}すぎる"), ending, V1, conditions);
            add(&format!("{stem}っぽい"), ending, ADJI, conditions);
            let classes = V5;
            add(te, ending, TE, classes);
            add(past, ending, ANY, classes);
            add(&format!("{past}ら"), ending, ANY, classes);
            add(&format!("{past}り"), ending, ANY, classes);
        }
        add("って", "く", TE, V5KS);
        add("った", "く", ANY, V5KS);
        add("ったら", "く", ANY, V5KS);
        add("ったり", "く", ANY, V5KS);
        // JMdict files 格好よかった and カッコよくない under いい.
        // A global よい → いい rule would also affect unrelated words.
        add("格好よい", "格好いい", ADJI, ADJI);
        add("カッコよい", "カッコいい", ADJI, ADJI);
        for ending in ["て", "で"] {
            for (auxiliary, input) in [
                ("いる", V1),
                ("る", V1),
                ("おく", V5),
                ("みる", V1),
                ("ある", V5),
                ("しまう", V5),
                ("いく", V5),
                ("くる", VK),
                ("いただく", V5),
                ("くださる", V5),
                ("ください", ANY),
                ("ほしい", ADJI),
                ("あげる", V1),
                ("もらう", V5),
                ("くれる", V1),
            ] {
                add(&format!("{ending}{auxiliary}"), ending, input | TE, TE);
            }
        }
        for (from, input) in [
            ("しない", NAI),
            ("します", MASU),
            ("した", ANY),
            ("したら", ANY),
            ("して", TE),
            ("される", V1),
            ("させる", V1),
            ("しよう", ANY),
            ("すれば", ANY),
        ] {
            add(from, "する", input, VS);
        }
        for (from, input) in [
            ("来ます", MASU),
            ("来た", ANY),
            ("来て", TE),
            ("来ない", NAI),
            ("来られる", V1),
            ("来れる", V1),
            ("きます", MASU),
            ("きた", ANY),
            ("きて", TE),
            ("こない", NAI),
        ] {
            add(
                from,
                if from.starts_with('来') {
                    "来る"
                } else {
                    "くる"
                },
                input,
                VK,
            );
        }
        rules
    })
}

pub fn deinflect(surface: &str) -> Vec<(String, u16)> {
    if surface.chars().count() > 64 {
        return Vec::new();
    }
    let mut queue = VecDeque::from([(surface.to_string(), ANY, 0)]);
    let mut seen = HashSet::from([(surface.to_string(), ANY)]);
    let mut candidates = Vec::new();
    while let Some((form, conditions, steps)) = queue.pop_front() {
        if steps >= 8 || seen.len() >= 256 {
            continue;
        }
        for rule in rules_for(&form) {
            if rule.input & conditions == 0 {
                continue;
            }
            let Some(prefix) = form.strip_suffix(&rule.from) else {
                continue;
            };
            if prefix.is_empty() && rule.from.chars().count() < 2 {
                continue;
            }
            let next = format!("{prefix}{}", rule.to);
            if next.is_empty() || !seen.insert((next.clone(), rule.output)) {
                continue;
            }
            candidates.push((next.clone(), rule.output));
            queue.push_back((next, rule.output, steps + 1));
        }
    }
    candidates
}

fn rules_for(form: &str) -> impl Iterator<Item = &'static Rule> {
    static ENDINGS: OnceLock<HashMap<char, Vec<usize>>> = OnceLock::new();
    let endings = ENDINGS.get_or_init(|| {
        let mut endings = HashMap::<char, Vec<usize>>::new();
        for (index, rule) in rules().iter().enumerate() {
            endings
                .entry(rule.from.chars().next_back().unwrap())
                .or_default()
                .push(index);
        }
        endings
    });
    form.chars()
        .next_back()
        .and_then(|last| endings.get(&last))
        .into_iter()
        .flatten()
        .map(|index| &rules()[*index])
}

// IPADIC sometimes lists a derived verb that JMdict doesn't have. A stem
// such as 勝て|ない lacks the final る, so work from the IPADIC lemma.
fn derived_verb_base(token: &Token, next: Option<&Token>, lemmas: &Lemmas) -> Option<String> {
    if token.pos != "動詞" {
        return None;
    }
    let valid = |base: String, allowed| {
        lemmas
            .get(base.as_str())
            .is_some_and(|bits| bits & allowed != 0)
            .then_some(base)
    };
    let godan = |stem: &str, potential: bool| {
        GODAN.iter().find_map(|(ending, _, a, e, ..)| {
            let root = stem.strip_suffix(if potential { *e } else { *a })?;
            if root.is_empty() {
                return None;
            }
            valid(
                format!("{root}{ending}"),
                if *ending == "く" { V5 | V5KS } else { V5 },
            )
        })
    };
    if token.conjugated_type == "一段" {
        let stem = token.basic_form.strip_suffix('る')?;
        return godan(stem, true).or_else(|| godan(stem.strip_suffix('せ')?, false));
    }
    if token.conjugated_type == "五段・サ行" {
        // 接す and 接する share 接し. Only use the long form for a suru verb.
        if token.surface_form.ends_with('し') {
            return valid(format!("{}る", token.basic_form), VS);
        }
        // 買わさ|れる: don't strip す from an unrelated standalone verb.
        if token.surface_form.ends_with('さ')
            && next.is_some_and(|t| t.word_id >= 0 && t.basic_form == "れる")
        {
            return godan(token.basic_form.strip_suffix('す')?, false);
        }
    }
    None
}

pub(super) fn join(
    tokens: Vec<Token>,
    lemmas: &Lemmas,
    mut tokenize: impl FnMut(&str) -> Vec<Token>,
) -> Vec<Token> {
    if lemmas.is_empty() {
        return tokens;
    }
    let tokens = repair::boundaries(tokens, lemmas, &mut tokenize);
    let tokens = honorific::compose(tokens, lemmas, &mut tokenize);
    let mut result = Vec::with_capacity(tokens.len());
    let mut remaining = tokens.into_iter();
    while let Some((original, tail)) = remaining.as_mut_slice().split_first_mut() {
        if original.word_id >= 0
            && !lemmas.contains_key(original.basic_form.as_str())
            && matches!(original.pos.as_str(), "動詞" | "形容詞")
        {
            let allowed = if original.pos == "形容詞" {
                ADJI
            } else {
                V1 | V5 | V5KS | VS | VK
            };
            if original.pos == "形容詞"
                && original.basic_form == "格好よい"
                && lemmas.get("格好いい").is_some_and(|b| b & ADJI != 0)
            {
                original.basic_form = "格好いい".into();
            } else if let Some(base) = derived_verb_base(original, tail.first(), lemmas) {
                original.basic_form = base;
            } else if let Some((base, _)) =
                deinflect(&original.surface_form)
                    .into_iter()
                    .find(|(form, conditions)| {
                        lemmas
                            .get(form.as_str())
                            .is_some_and(|bits| bits & conditions & allowed != 0)
                    })
            {
                original.basic_form = base;
            }
        }
        let tokens = remaining.as_slice();
        let first = &tokens[0];
        if let Some((verb, end)) = repair::colloquial_verb(tokens, lemmas) {
            result.push(verb);
            remaining.nth(end);
            continue;
        }
        if let Some(next) = tokens.get(1).filter(|next| next.surface_form == "う") {
            let surface = format!("{}{}", first.surface_form, next.surface_form);
            if matches!(surface.as_str(), "だろう" | "でしょう")
                && lemmas.contains_key(surface.as_str())
            {
                let mut modal = first.clone();
                modal.surface_form = surface.clone();
                modal.basic_form = surface;
                modal.reading = first
                    .reading
                    .as_ref()
                    .zip(next.reading.as_ref())
                    .map(|(first, next)| format!("{first}{next}"));
                modal.pronunciation = first
                    .pronunciation
                    .as_ref()
                    .zip(next.pronunciation.as_ref())
                    .map(|(first, next)| format!("{first}{next}"));
                result.push(modal);
                remaining.nth(1);
                continue;
            }
        }
        let mut lookup_base = std::borrow::Cow::Borrowed(first.basic_form.as_str());
        let mut lemma = lemmas.get(first.basic_form.as_str());
        let adjective = repair::adjective_from_noun(tokens, lemmas);
        let noun_stem = adjective.is_some();
        if let Some(base) = adjective {
            lookup_base = std::borrow::Cow::Owned(base);
            lemma = Some(ADJI);
        }
        let mut continued = false;
        if lemma.is_none() {
            if let Some(base) = tokens
                .get(1)
                .and_then(|next| repair::continued_verb(first, next, lemmas))
            {
                lemma = lemmas.get(base.as_str());
                lookup_base = std::borrow::Cow::Owned(base);
                continued = true;
            }
        }
        let uncertain = first.pos == "助動詞" && first.conjugated_form == "体言接続";
        let recover = uncertain
            || noun_stem
            || (lemma.is_none()
                && first.word_type == "UNKNOWN"
                && first.surface_form.chars().count() >= 2
                && first.surface_form.chars().all(is_kana));
        if uncertain {
            lemma = None;
        }
        let mut best = 0;
        let content =
            first.pos != "名詞" || !matches!(first.pos_detail_1.as_str(), "非自立" | "接尾" | "数");
        let verbal_auxiliary = first.pos == "助動詞"
            && lemma.is_some_and(|bits| bits & (V1 | V5 | V5KS | VS | VK) != 0);
        if first.word_id >= 0
            && content
            && (recover
                || verbal_auxiliary
                || matches!(first.pos.as_str(), "動詞" | "形容詞" | "名詞"))
        {
            if lemma.is_some() || recover {
                let mut surface = first.surface_form.clone();
                for (end, token) in tokens.iter().enumerate().skip(1).take(15) {
                    if matches!(
                        token.basic_form.as_str(),
                        "らしい" | "じゃん" | "っす" | "っけ" | "よう" | "みたい"
                    ) || matches!(
                        token.surface_form.as_str(),
                        "の" | "だろ" | "だろう" | "でしょ" | "でしょう"
                    ) || (token.surface_form == "ん" && token.pos == "名詞")
                        || (token.surface_form == "じゃ"
                            && (first.pos != "動詞" || tokens[end - 1].conjugated_form == "基本形"))
                    {
                        break;
                    }
                    if token.pos == "助詞"
                        && !matches!(
                            token.surface_form.as_str(),
                            "て" | "で"
                                | "ちゃ"
                                | "じゃ"
                                | "ば"
                                | "たら"
                                | "だら"
                                | "たり"
                                | "だり"
                                | "ながら"
                        )
                    {
                        break;
                    }
                    if token.surface_form == "そう"
                        && ((!noun_stem && first.surface_form == first.basic_form)
                            || tokens[end - 1].conjugated_type == "特殊・タ")
                    {
                        break;
                    }
                    if token.word_id < 0
                        || !token.surface_form.chars().all(|character| {
                            ('ぁ'..='ゖ').contains(&character) || character == 'ー'
                        })
                    {
                        break;
                    }
                    surface.push_str(&token.surface_form);
                    if surface.chars().count() > 48 {
                        break;
                    }
                    // A clipped すぎ can end a reaction (強すぎ！). Keep
                    // scanning in case the speaker continues with すぎた.
                    if end == 1
                        && (noun_stem && token.surface_form == "く"
                            || token.surface_form == "すぎ"
                                && (noun_stem
                                    || first.pos == "形容詞"
                                        && first.basic_form.strip_suffix('い')
                                            == Some(first.surface_form.as_str())
                                        && lemma.is_some_and(|bits| bits & ADJI != 0)))
                    {
                        best = end;
                        continue;
                    }
                    if continued
                        && (surface == lookup_base
                            || (token.conjugated_form == "連用形"
                                && lookup_base.strip_suffix('る') == Some(surface.as_str())))
                    {
                        best = end;
                        continue;
                    }
                    let candidates = deinflect(&surface);
                    if let Some(bits) = lemma {
                        if candidates.iter().any(|(form, conditions)| {
                            form == lookup_base.as_ref() && conditions & bits != 0
                        }) {
                            best = end;
                        }
                    } else if let Some((base, _)) =
                        candidates.into_iter().find(|(form, conditions)| {
                            form.starts_with(&first.surface_form)
                                && form.chars().take(2).eq(surface.chars().take(2))
                                && lemmas.get(form.as_str()).is_some_and(|bits| {
                                    bits & conditions & (V1 | V5 | V5KS | VS | VK | ADJI) != 0
                                })
                        })
                    {
                        lemma = lemmas.get(base.as_str());
                        lookup_base = std::borrow::Cow::Owned(base);
                        best = end;
                    }
                }
            }
        }
        if best == 0 {
            result.push(remaining.next().unwrap());
        } else {
            let mut joined = first.clone();
            let chain = &tokens[..=best];
            joined.surface_form = chain
                .iter()
                .map(|token| token.surface_form.as_str())
                .collect();
            if let std::borrow::Cow::Owned(base) = lookup_base {
                joined.basic_form = base;
            }
            if recover || (continued && first.pos == "名詞") {
                joined.pos = if lemma.unwrap_or(0) & ADJI != 0 {
                    "形容詞"
                } else {
                    "動詞"
                }
                .into();
                joined.pos_detail_1 = "自立".into();
            }
            if first.pos != "動詞" {
                let lexical = lemmas
                    .get(joined.surface_form.as_str())
                    .filter(|bits| bits & (ADJI | NOUN | NA) != 0)
                    .map(|bits| (joined.surface_form.clone(), bits))
                    .or_else(|| {
                        deinflect(&joined.surface_form).into_iter().find_map(
                            |(form, conditions)| {
                                lemmas
                                    .get(form.as_str())
                                    .filter(|bits| bits & conditions & (ADJI | NOUN | NA) != 0)
                                    .map(|bits| (form, bits))
                            },
                        )
                    });
                if let Some((base, bits)) = lexical {
                    joined.basic_form = base;
                    if bits & ADJI != 0 {
                        joined.pos = "形容詞".into();
                        joined.pos_detail_1 = "自立".into();
                        if let Some(adjective) =
                            chain.iter().rev().find(|token| token.pos == "形容詞")
                        {
                            joined.conjugated_type = adjective.conjugated_type.clone();
                        }
                    } else if bits & NOUN != 0 {
                        joined.pos = "名詞".into();
                        joined.pos_detail_1 = "一般".into();
                        joined.conjugated_type = "*".into();
                        joined.conjugated_form = "*".into();
                    }
                }
            }
            joined.reading = chain_reading(chain, false);
            joined.pronunciation = chain_reading(chain, true);
            if continued && first.conjugated_form == "体言接続特殊２" {
                // Both first readings already contain the repeated kana.
                for (text, prefix) in [
                    (&mut joined.reading, &first.reading),
                    (&mut joined.pronunciation, &first.pronunciation),
                ] {
                    if let (Some(text), Some((index, _))) = (
                        text,
                        prefix.as_ref().and_then(|s| s.char_indices().next_back()),
                    ) {
                        text.remove(index);
                    }
                }
            }
            joined.conjugated_form = tokens[best].conjugated_form.clone();
            if noun_stem && joined.pos == "形容詞" {
                // Discard details from the original noun (e.g. 固有名詞-一般).
                joined.pos_detail_2 = "*".into();
                joined.pos_detail_3 = "*".into();
            }
            result.push(joined);
            remaining.nth(best);
        }
    }
    result
}

fn chain_reading(chain: &[Token], spoken: bool) -> Option<String> {
    chain
        .iter()
        .map(|part| {
            let known = if spoken {
                &part.pronunciation
            } else {
                &part.reading
            };
            known.as_deref().or_else(|| {
                part.surface_form
                    .chars()
                    .all(is_kana)
                    .then_some(part.surface_form.as_str())
            })
        })
        .collect()
}

fn is_kana(character: char) -> bool {
    matches!(character, 'ぁ'..='ゖ' | 'ァ'..='ヺ' | 'ー')
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn typed_suffix_rewrites_reach_dictionary_forms() {
        for (surface, base, condition) in [
            ("食べてる", "食べる", V1),
            ("食べちゃった", "食べる", V1),
            ("飲んじゃう", "飲む", V5),
            ("書いとく", "書く", V5),
            ("食べなきゃ", "食べる", V1),
            ("食べなくちゃ", "食べる", V1),
            ("食べたかった", "食べる", V1),
            ("食べそう", "食べる", V1),
            ("子供っぽい", "子供", NOUN),
            ("学生らしい", "学生", NOUN),
            ("高さ", "高い", ADJI),
            ("高すぎる", "高い", ADJI),
            ("学生っす", "学生", NOUN),
            ("食べたんだ", "食べる", V1),
            ("食べさせていただきます", "食べる", V1),
            ("知らねえ", "知る", V5),
            ("食べたくねー", "食べる", V1),
            ("わかんねぇ", "わかる", V5),
            ("行きてー", "行く", V5KS),
            ("信じらんない", "信じる", V1),
            ("やってらんねえ", "やる", V5),
            ("待ってろ", "待つ", V5),
        ] {
            assert!(
                deinflect(surface)
                    .iter()
                    .any(|(form, bits)| form == base && bits & condition != 0),
                "{surface} -> {base}"
            );
        }
    }

    #[test]
    fn rejects_godan_classes_that_do_not_match() {
        assert!(!deinflect("書いた")
            .iter()
            .any(|(form, bits)| form == "書く" && bits & V5KS != 0));
        assert!(deinflect(&"食".repeat(65)).is_empty());
    }
}
