use super::{deinflect, Token, ADJI, V1, V5};
use std::collections::HashMap;

// Some IPADIC analyses end the stem one kana too early. Supply a candidate
// for the normal suffix matcher; it still has to verify the whole chain.
pub(super) fn continued_verb(
    first: &Token,
    next: &Token,
    lemmas: &HashMap<Box<str>, u16>,
) -> Option<String> {
    if first.word_id < 0 || next.word_id < 0 || first.pos != "動詞" {
        return None;
    }
    let surface = &first.surface_form;
    let (candidate, class) = match first.conjugated_form.as_str() {
        // 混ぜ合わ|せた can be mistaken for the causative of a missing 混ぜ合う.
        "未然形" if surface.ends_with('わ') && next.basic_form == "せる" => {
            (format!("{surface}せる"), V1)
        }
        // The contracted spelling 停る already assigns トマ to 停. In 停まる
        // the first following kana must duplicate the end of that reading.
        "体言接続特殊２"
            if first.conjugated_type == "五段・ラ行"
                && first.basic_form.strip_suffix('る') == Some(surface.as_str()) =>
        {
            let kana = next
                .surface_form
                .chars()
                .next()
                .filter(|c| ('ぁ'..='ゖ').contains(c))?;
            let sound = katakana(&kana.to_string());
            let prefix = first.reading.as_deref()?.strip_suffix(&sound)?;
            if prefix.is_empty()
                || first
                    .pronunciation
                    .as_ref()
                    .is_some_and(|s| !s.ends_with(&sound))
            {
                return None;
            }
            (format!("{surface}{kana}る"), V5)
        }
        _ => return None,
    };
    lemmas
        .get(candidate.as_str())
        .is_some_and(|bits| bits & class != 0)
        .then_some(candidate)
}

// IPADIC may see a noun even when the complete adjective is in the dictionary.
// Require the exact mixed-script spelling and adjective class, since キモ
// is also a noun in its own right. A user token never participates.
pub(super) fn katakana_adjective(
    tokens: &[Token],
    lemmas: &HashMap<Box<str>, u16>,
) -> Option<String> {
    let [first, next, ..] = tokens else {
        return None;
    };
    let stem = &first.surface_form;
    if first.pos != "名詞"
        || matches!(first.pos_detail_1.as_str(), "非自立" | "接尾" | "数")
        || first.word_id < 0
        || next.word_id < 0
        || !next
            .surface_form
            .starts_with(['く', 'か', 'け', 'す', 'そ'])
        || !stem.chars().all(|c| matches!(c, 'ァ'..='ヶ' | 'ー'))
        || stem.chars().count() < 2
    {
        return None;
    }
    let base = format!("{stem}い");
    lemmas
        .get(base.as_str())
        .is_some_and(|bits| bits & ADJI != 0)
        .then_some(base)
}

pub(super) fn boundaries(
    mut tokens: Vec<Token>,
    lemmas: &HashMap<Box<str>, u16>,
    tokenize: &mut impl FnMut(&str) -> Vec<Token>,
) -> Vec<Token> {
    let mut start = 0;
    while start < tokens.len() {
        let first = &tokens[start];
        let Some(bits) = lemmas
            .get(first.basic_form.as_str())
            .copied()
            .filter(|_| first.word_id >= 0 && matches!(first.pos.as_str(), "動詞" | "形容詞"))
        else {
            start += 1;
            continue;
        };
        let base = first.basic_form.clone();
        let mut surface = first.surface_form.clone();
        for end in start + 1..tokens.len().min(start + 12) {
            let token = &tokens[end];
            if token.word_id < 0
                || !token
                    .surface_form
                    .chars()
                    .all(|character| ('ぁ'..='ゖ').contains(&character))
            {
                break;
            }
            if token.pos == "助詞"
                && !matches!(
                    token.surface_form.as_str(),
                    "て" | "で" | "ちゃ" | "じゃ" | "たら" | "だら" | "たり" | "だり" | "ば"
                )
            {
                break;
            }
            let mut replacement = None;
            for (offset, _) in token.surface_form.char_indices().skip(1) {
                // A real inflected auxiliary (e.g. ちゃわ + ない) is not a noun
                // that accidentally swallowed a final particle.
                if token.conjugated_type != "*" {
                    break;
                }
                let tail = &token.surface_form[offset..];
                if tail.chars().count() > 3
                    || !tail
                        .chars()
                        .all(|character| "かよねぞぜなのさわ".contains(character))
                {
                    continue;
                }
                let prefix = &token.surface_form[..offset];
                let candidate = format!("{surface}{prefix}");
                if candidate != base
                    && !deinflect(&candidate)
                        .iter()
                        .any(|(form, conditions)| form == &base && conditions & bits != 0)
                {
                    continue;
                }
                let mut head = token.clone();
                head.surface_form = prefix.into();
                head.word_type = "UNKNOWN".into();
                head.basic_form = "*".into();
                head.reading = Some(katakana(prefix));
                head.pronunciation = head.reading.clone();
                let mut pieces = vec![head];
                let mut position = token.word_position + prefix.chars().count();
                for character in tail.chars() {
                    let text = character.to_string();
                    for mut particle in tokenize(&text) {
                        particle.word_position = position;
                        position += particle.surface_form.chars().count();
                        pieces.push(particle);
                    }
                }
                replacement = Some(pieces);
                break;
            }
            if let Some(pieces) = replacement {
                tokens.splice(end..=end, pieces);
                break;
            }
            surface.push_str(&token.surface_form);
            if surface.chars().count() > 48 {
                break;
            }
        }
        start += 1;
    }
    tokens
}

fn katakana(text: &str) -> String {
    text.chars()
        .map(|character| {
            if ('ぁ'..='ゖ').contains(&character) {
                char::from_u32(character as u32 + 0x60).unwrap()
            } else {
                character
            }
        })
        .collect()
}
