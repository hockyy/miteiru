use super::{deinflect, Token, ADJI, NOUN, V1, V5, VS};
use std::collections::HashMap;

// IPADIC often analyses new verbs as a noun and a particle (沼 / って / る).
// Only accept a complete inflection of an attested verb with the right class.
// In particular, 事故って怖い and バズって言った contain the particle って.
pub(super) fn colloquial_verb(
    tokens: &[Token],
    lemmas: &HashMap<Box<str>, u16>,
) -> Option<(Token, usize)> {
    let [first, next, ..] = tokens else {
        return None;
    };
    // じわった and じわってきた start with the adverb じわっ, but
    // じわる and じわらない split into じ / わる. Leave じわっと alone.
    let jiwa = (first.surface_form == "じわっ" && next.surface_form.starts_with(['た', 'て']))
        || (first.surface_form == "じ" && next.basic_form == "わる");
    if (first.pos != "名詞" && !jiwa) || first.word_id < 0 || next.word_id < 0 {
        return None;
    }
    // ミ / スった is the note ミ followed by "pickpocketed" in IPADIC.
    let split_miss = first.surface_form == "ミ" && next.basic_form == "スる";
    let stem = if jiwa {
        "じわ"
    } else if split_miss {
        "ミス"
    } else {
        &first.surface_form
    };
    let tail = if split_miss {
        next.surface_form.strip_prefix('ス')?
    } else {
        next.surface_form.as_str()
    };
    if !jiwa
        && (!tail.starts_with(['っ', 'ら', 'り', 'る', 'れ', 'ろ', 'て', 'た', 'な', 'ま'])
            || !(matches!(stem, "沼" | "事故" | "芋")
                || (2..=16).contains(&(stem.len() / 'ア'.len_utf8()))
                    && stem.chars().all(|c| matches!(c, 'ァ'..='ヶ' | 'ー'))))
    {
        return None;
    }
    let base = format!("{stem}る");
    let class = lemmas.get(base.as_str())? & (V1 | V5);
    if class == 0 {
        return None;
    }
    let mut surface = if jiwa {
        first.surface_form.clone()
    } else {
        stem.to_owned()
    };
    let mut best = None;
    for (end, part) in tokens.iter().enumerate().skip(1).take(12) {
        let piece = if end == 1 { tail } else { &part.surface_form };
        if part.word_id < 0
            || !piece.chars().all(|c| ('ぁ'..='ゖ').contains(&c))
            || matches!(
                piece,
                "の" | "ね" | "よ" | "じゃん" | "っす" | "っけ" | "らしい" | "みたい" | "んだ"
            )
            || (part.pos == "助詞"
                && !matches!(
                    piece,
                    "って" | "て" | "で" | "ちゃ" | "ば" | "たり" | "たら"
                ))
        {
            break;
        }
        surface.push_str(piece);
        if surface == base && end == 1 {
            best = Some((end, surface.len()));
            break;
        }
        // A bare って is ambiguous. Require an auxiliary or a continuation
        // like ミスっても, except in a request to search, as in ググって！.
        if &surface[stem.len()..] == "って"
            && !(stem == "ググ" && tokens.get(end + 1).is_none_or(|t| t.pos == "記号"))
            && !tokens
                .get(end + 1)
                .is_some_and(|t| matches!(t.surface_form.as_str(), "も" | "しまっ" | "ごめん"))
        {
            continue;
        }
        if deinflect(&surface)
            .iter()
            .any(|(form, bits)| form == &base && bits & class != 0)
        {
            best = Some((end, surface.len()));
        }
    }
    let (end, len) = best?;
    surface.truncate(len);
    let mut word = first.clone();
    word.reading = Some(match stem {
        "沼" => format!("ヌマ{}", katakana(&surface[stem.len()..])),
        "事故" => format!("ジコ{}", katakana(&surface[stem.len()..])),
        "芋" => format!("イモ{}", katakana(&surface[stem.len()..])),
        _ => katakana(&surface),
    });
    word.pronunciation = word.reading.clone();
    word.surface_form = surface;
    word.basic_form = base;
    word.pos = "動詞".into();
    word.pos_detail_1 = "自立".into();
    word.pos_detail_2 = "*".into();
    word.pos_detail_3 = "*".into();
    word.conjugated_type = if class == V1 {
        "一段"
    } else {
        "五段・ラ行"
    }
    .into();
    word.conjugated_form = tokens[end].conjugated_form.clone();
    Some((word, end))
}

// ナイスって and ニュースって can end up with スった "pickpocketed"
// as the verb. Recover a complete attested katakana noun and the quotation
// particle before testing verb endings (including the genuine ミスってる).
fn katakana_su_quote(
    tokens: &[Token],
    lemmas: &HashMap<Box<str>, u16>,
    tokenize: &mut impl FnMut(&str) -> Vec<Token>,
) -> Option<Vec<Token>> {
    let [stem, su, te, ..] = tokens else {
        return None;
    };
    if su.surface_form != "スっ"
        || te.surface_form != "て"
        || tokens[..3].iter().any(|t| t.word_id < 0)
        || stem.surface_form.len() > 32 * 'ア'.len_utf8()
        || !stem
            .surface_form
            .chars()
            .all(|c| matches!(c, 'ァ'..='ヶ' | 'ー'))
    {
        return None;
    }
    let noun = format!("{}ス", stem.surface_form);
    if noun != "ミス" && !lemmas.contains_key(noun.as_str()) {
        return None;
    }
    let mut parts = tokenize(&noun);
    parts.extend(tokenize("って"));
    if parts.len() != 2
        || parts[0].pos != "名詞"
        || parts[1].pos != "助詞"
        || parts.iter().any(|t| t.word_id < 0)
    {
        return None;
    }
    parts[0].word_position = stem.word_position;
    parts[1].word_position = stem.word_position + noun.chars().count();
    Some(parts)
}

// In transcripts without commas, おーいいね can become おーい + いね
// ("hey" + "rice plant"). Keep the call おーい in おーい、待って.
fn reaction(
    tokens: &[Token],
    tokenize: &mut impl FnMut(&str) -> Vec<Token>,
) -> Option<(usize, Vec<Token>)> {
    let [call, next, ..] = tokens else {
        return None;
    };
    if call.surface_form != "おーい" || call.pos != "感動詞" {
        return None;
    }
    let third = tokens.get(2).map(|t| t.surface_form.as_str());
    let count = match next.surface_form.as_str() {
        "いね" | "いよ" | "いな" => 2,
        "いか" if third == Some("も") => 3,
        "い" if matches!(
            third,
            Some("感じ" | "じゃん" | "ね" | "よ" | "な" | "なあ" | "かも" | "アイデア" | "音")
        ) =>
        {
            3
        }
        _ => return None,
    };
    if tokens[..count].iter().any(|t| t.word_id < 0) {
        return None;
    }
    let mut rest = String::from("い");
    for t in &tokens[1..count] {
        rest.push_str(&t.surface_form);
    }
    let mut parts = tokenize(&rest);
    if parts.first()?.surface_form != "いい"
        || parts[0].pos != "形容詞"
        || parts.iter().any(|t| t.word_id < 0)
    {
        return None;
    }
    for part in &mut parts {
        part.word_position += call.word_position + 1;
    }
    let mut oh = call.clone();
    oh.surface_form = "おー".into();
    oh.basic_form = oh.surface_form.clone();
    oh.reading = Some("オー".into());
    oh.pronunciation = oh.reading.clone();
    parts.insert(0, oh);
    Some((count, parts))
}

// Some IPADIC analyses end the stem one kana too early. Supply a candidate
// for the normal suffix matcher; it still has to verify the whole chain.
pub(super) fn continued_verb(
    first: &Token,
    next: &Token,
    lemmas: &HashMap<Box<str>, u16>,
) -> Option<String> {
    if first.word_id < 0 || next.word_id < 0 {
        return None;
    }
    let surface = &first.surface_form;
    // Some short suru verbs split before an auxiliary, e.g. 徹 / し / よう.
    // This path only runs if the bare noun has no dictionary lemma.
    if first.pos == "名詞"
        && first.pos_detail_1 == "サ変接続"
        && next.pos == "動詞"
        && next.basic_form == "する"
    {
        let base = format!("{surface}する");
        return lemmas
            .get(base.as_str())
            .is_some_and(|bits| bits & VS != 0)
            .then_some(base);
    }
    if first.pos != "動詞" {
        return None;
    }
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
// Require an attested adjective. Only extend this to hiragana for clipped
// ～すぎ, where IPADIC can label つよ as a person's name. A user token
// never participates.
pub(super) fn adjective_from_noun(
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
        || !(stem.chars().all(|c| matches!(c, 'ァ'..='ヶ' | 'ー'))
            || next.surface_form == "すぎ" && stem.chars().all(|c| matches!(c, 'ぁ'..='ゖ')))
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

// Before a reporting verb an ordinary negative + quotation can be analysed as
// 酔 / ってな / いっ / て / 言った. Only restore the boundary when both halves
// have independent, dictionary-backed analyses. Keep the reporting verb intact.
fn quoted_negative(
    tokens: &[Token],
    lemmas: &HashMap<Box<str>, u16>,
    tokenize: &mut impl FnMut(&str) -> Vec<Token>,
) -> Option<Vec<Token>> {
    let [stem, bridge, end, te, ..] = tokens else {
        return None;
    };
    if bridge.surface_form != "ってな"
        || end.surface_form != "いっ"
        || te.surface_form != "て"
        || tokens[..4].iter().any(|t| t.word_id < 0)
    {
        return None;
    }
    let mut words = tokenize(&format!("{}ってない", stem.surface_form));
    let verb = words.first()?;
    if verb.pos != "動詞" || !lemmas.contains_key(verb.basic_form.as_str()) {
        return None;
    }
    let mut quote = tokenize("って");
    if quote.len() != 1 || quote[0].pos != "助詞" {
        return None;
    }
    words.append(&mut quote);
    let mut position = stem.word_position;
    for part in &mut words {
        if part.word_id < 0 {
            return None;
        }
        part.word_position = position;
        position += part.surface_form.chars().count();
    }
    Some(words)
}

// Caption text often runs an emphatic word into a katakana noun. Only
// split an unknown run when both sides have entries and the complete
// spelling doesn't (e.g. keep ギリギリセーフ intact).
fn katakana_modifier(
    token: &Token,
    lemmas: &HashMap<Box<str>, u16>,
    tokenize: &mut impl FnMut(&str) -> Vec<Token>,
) -> Option<[Token; 2]> {
    let text = &token.surface_form;
    if token.word_id < 0
        || token.word_type != "UNKNOWN"
        || token.pos != "名詞"
        || text.len() > 32 * 'ア'.len_utf8()
    {
        return None;
    }
    let prefix = ["ギリギリ", "ガチ", "ナイス", "マジ"]
        .into_iter()
        .find(|p| text.starts_with(p))?;
    let rest = &text[prefix.len()..];
    if rest.len() < 2 * 'ア'.len_utf8()
        || !rest.chars().all(|c| matches!(c, 'ァ'..='ヶ' | 'ー'))
        || !lemmas.contains_key(prefix)
        || !lemmas.contains_key(rest)
        || lemmas.contains_key(text.as_str())
    {
        return None;
    }
    let [mut left]: [Token; 1] = tokenize(prefix).try_into().ok()?;
    let [mut right]: [Token; 1] = tokenize(rest).try_into().ok()?;
    left.word_position = token.word_position;
    right.word_position = token.word_position + prefix.chars().count();
    Some([left, right])
}

// IPADIC reads 失くす as 失 + くす and 淹れる as 淹 + the auxiliary
// れる. Recover the inflection from an attested alternate spelling, keeping
// the actual caption as written. All replacements have a one-kanji prefix.
fn alternate_verb(
    tokens: &[Token],
    lemmas: &HashMap<Box<str>, u16>,
    tokenize: &mut impl FnMut(&str) -> Vec<Token>,
) -> Option<(usize, Vec<Token>)> {
    let [stem, ending, ..] = tokens else {
        return None;
    };
    if stem.word_id < 0 || ending.word_id < 0 {
        return None;
    }
    // In 癒やされる, IPADIC can read や as a particle and される as
    // the passive of する. The shorter spelling 癒された has the same
    // pronunciation. Restore the written や without adding a second ヤ.
    if stem.surface_form == "癒"
        && ending.surface_form.starts_with('や')
        && lemmas.get("癒やす").is_some_and(|b| b & V5 != 0)
    {
        let (count, tail) = if ending.surface_form == "や" {
            let t = tokens.get(2).filter(|t| t.word_id >= 0)?;
            (3, t.surface_form.as_str())
        } else {
            (2, ending.surface_form.strip_prefix('や')?)
        };
        if !matches!(
            tail,
            "す" | "し" | "さ" | "せ" | "せる" | "そ" | "そう" | "そうね"
        ) {
            return None;
        }
        let mut parts = tokenize(&format!("癒{tail}"));
        let verb = parts.first_mut()?;
        if verb.pos != "動詞"
            || !matches!(verb.basic_form.as_str(), "癒す" | "癒せる")
            || !verb.surface_form.starts_with('癒')
        {
            return None;
        }
        verb.surface_form.insert('癒'.len_utf8(), 'や');
        verb.basic_form = "癒やす".into();
        // The noun in 癒やしの時間 has its own entry. Leave the verb stem
        // available for inflection in 癒やしたい and 癒やしてくれる.
        if tail == "し"
            && lemmas.get("癒やし").is_some_and(|b| b & NOUN != 0)
            && tokens.get(count).is_none_or(|t| {
                matches!(
                    t.surface_form.as_str(),
                    "の" | "が"
                        | "は"
                        | "も"
                        | "を"
                        | "系"
                        | "だ"
                        | "です"
                        | "に"
                        | "。"
                        | "！"
                        | "？"
                        | "!"
                        | "?"
                        | "」"
                )
            })
        {
            verb.basic_form = "癒やし".into();
            verb.pos = "名詞".into();
            verb.pos_detail_1 = "一般".into();
            verb.conjugated_type = "*".into();
            verb.conjugated_form = "*".into();
        }
        let mut position = stem.word_position;
        for part in &mut parts {
            if part.word_id < 0 {
                return None;
            }
            part.word_position = position;
            position += part.surface_form.chars().count();
        }
        return Some((count, parts));
    }
    let (headword, alternate, class) =
        match (stem.surface_form.as_str(), ending.surface_form.as_str()) {
            ("失", "くさ" | "くし" | "くす" | "くせ" | "くそ" | "くすから") => {
                ("失くす", "無くす", V5)
            }
            ("淹", "れ" | "れる" | "れれ" | "れよ" | "れろ") => ("淹れる", "入れる", V1),
            _ => return None,
        };
    if !lemmas.get(headword).is_some_and(|bits| bits & class != 0) {
        return None;
    }
    let prefix = alternate.chars().next()?;
    // In れよ + う the final う is needed to disambiguate the
    // volitional from the sentence-final particle よ.
    let volitional = ending.surface_form == "れよ"
        && tokens
            .get(2)
            .is_some_and(|t| t.word_id >= 0 && t.surface_form == "う");
    let mut spelling = format!("{prefix}{}", ending.surface_form);
    if volitional {
        spelling.push('う');
    }
    let mut parts = tokenize(&spelling);
    let verb = parts.first_mut()?;
    if verb.pos != "動詞" || verb.basic_form != alternate || !verb.surface_form.starts_with(prefix)
    {
        return None;
    }
    verb.surface_form
        .replace_range(..prefix.len_utf8(), &stem.surface_form);
    verb.basic_form = headword.into();
    for part in &mut parts {
        if part.word_id < 0 {
            return None;
        }
        part.word_position += stem.word_position - 1;
    }
    Some((if volitional { 3 } else { 2 }, parts))
}

// In もう一回戦おう the counter ends at 回. IPADIC sometimes takes
// 回戦 (round of a tournament), leaving う, おう or even the name うの.
fn fight_count(
    tokens: &[Token],
    lemmas: &HashMap<Box<str>, u16>,
    tokenize: &mut impl FnMut(&str) -> Vec<Token>,
) -> Option<Vec<Token>> {
    let [count, round, ending, ..] = tokens else {
        return None;
    };
    if round.surface_form != "回戦"
        || count.pos_detail_1 != "数"
        || tokens[..3].iter().any(|t| t.word_id < 0)
        || !matches!(
            ending.surface_form.as_str(),
            "う" | "うの" | "うんだ" | "おう" | "おうか"
        )
        || !lemmas.get("戦う").is_some_and(|bits| bits & V5 != 0)
    {
        return None;
    }
    let mut unit = round.clone();
    unit.surface_form = "回".into();
    unit.basic_form = "回".into();
    unit.reading = Some("カイ".into());
    unit.pronunciation = unit.reading.clone();
    let mut parts = tokenize(&format!("戦{}", ending.surface_form));
    if parts.first()?.basic_form != "戦う" {
        return None;
    }
    let mut position = unit.word_position + 1;
    for part in &mut parts {
        if part.word_id < 0 {
            return None;
        }
        part.word_position = position;
        position += part.surface_form.chars().count();
    }
    parts.insert(0, unit);
    Some(parts)
}

// IPADIC can separate 勝ち / 上がっ / た or かっこ / 良かっ / た.
// Require a listed compound with the expected inflection class.
fn compound_predicate(tokens: &[Token], lemmas: &HashMap<Box<str>, u16>) -> Option<Token> {
    let [prefix, tail, ..] = tokens else {
        return None;
    };
    if prefix.word_id < 0 || tail.word_id < 0 {
        return None;
    }
    let stem = prefix.surface_form.as_str();
    let (class, dictionary_tail) = match (stem, tail.basic_form.as_str()) {
        ("勝ち", "上がる" | "上がれる") if tail.pos == "動詞" => (V5, "上がる"),
        ("勝ち", "抜く" | "抜ける") if tail.pos == "動詞" => (V5, "抜く"),
        // カク / ついてる ("lucky") is one inflected verb in a choppy
        // video report. Only join if this spelling is in the active pack.
        ("カク" | "かく", "つく" | "ついてる") if tail.pos == "動詞" => (V5, "つく"),
        // Preserve a complete, attested action when a caption splits it
        // into two verbs. A pause or a user-defined word stops the match.
        ("巻き" | "聞き" | "読み" | "見" | "書き", tail_base)
            if prefix.pos == "動詞" && prefix.conjugated_form == "連用形" && tail.pos == "動詞" =>
        {
            match (stem, tail_base) {
                ("巻き", "戻す" | "戻せる") => (V5, "戻す"),
                ("聞き" | "読み" | "書き", "直す" | "直せる") => (V5, "直す"),
                ("聞き" | "見", "逃す" | "逃せる") => (V5, "逃す"),
                ("聞き" | "読み" | "見" | "書き", "間違える") => (V1, "間違える"),
                _ => return None,
            }
        }
        ("格好" | "かっこ" | "カッコ" | "気持ち", "良い" | "よい" | "いい" | "悪い")
            if prefix.pos == "名詞" && tail.pos == "形容詞" =>
        {
            (ADJI, tail.basic_form.as_str())
        }
        _ => return None,
    };
    let mut base = format!("{stem}{dictionary_tail}");
    if !lemmas.get(base.as_str()).is_some_and(|b| b & class != 0) {
        if tail.basic_form != "よい" {
            return None;
        }
        base = format!("{stem}いい");
        if !lemmas.get(base.as_str()).is_some_and(|b| b & ADJI != 0) {
            return None;
        }
    }
    let mut part = tail.clone();
    if part.pos == "動詞" {
        // 直す may be non-independent on its own in this analysis,
        // but 聞き直す is the complete lexical verb.
        part.pos_detail_1 = "自立".into();
    }
    part.basic_form = base;
    part.surface_form.insert_str(0, stem);
    part.word_position = prefix.word_position;
    // After a time noun (明日勝ち抜ける) IPADIC can mistake the stem
    // 勝ち for the tendency suffix がち. Only the verified verb uses かち.
    let sound = if stem == "勝ち" {
        ("カチ", "カチ")
    } else {
        (prefix.reading.as_deref()?, prefix.pronunciation.as_deref()?)
    };
    part.reading = Some(format!("{}{}", sound.0, tail.reading.as_ref()?));
    part.pronunciation = Some(format!("{}{}", sound.1, tail.pronunciation.as_ref()?));
    Some(part)
}

pub(super) fn boundaries(
    mut tokens: Vec<Token>,
    lemmas: &HashMap<Box<str>, u16>,
    tokenize: &mut impl FnMut(&str) -> Vec<Token>,
) -> Vec<Token> {
    let mut start = 0;
    while start < tokens.len() {
        if let Some(words) = katakana_su_quote(&tokens[start..], lemmas, tokenize) {
            tokens.splice(start..start + 3, words);
        } else if let Some((count, parts)) = alternate_verb(&tokens[start..], lemmas, tokenize) {
            tokens.splice(start..start + count, parts);
        } else if let Some(parts) = fight_count(&tokens[start..], lemmas, tokenize) {
            tokens.splice(start + 1..start + 3, parts);
        } else if let Some(word) = compound_predicate(&tokens[start..], lemmas) {
            tokens.splice(start..start + 2, [word]);
        } else if let Some((count, words)) = reaction(&tokens[start..], tokenize) {
            tokens.splice(start..start + count, words);
        } else if let Some(words) = quoted_negative(&tokens[start..], lemmas, tokenize) {
            tokens.splice(start..start + 4, words);
        } else if let Some(words) = katakana_modifier(&tokens[start], lemmas, tokenize) {
            tokens.splice(start..=start, words);
        }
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
                // IPADIC can take るほう as a single noun after て or で.
                // Require the contracted verb to deinflect to this same lemma.
                let comparison = token.surface_form == "るほう"
                    && tail == "ほう"
                    && surface.ends_with(['て', 'で']);
                if !comparison
                    && (tail.chars().count() > 3
                        || !tail
                            .chars()
                            .all(|character| "かよねぞぜなのさわ".contains(character)))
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
                if comparison {
                    // Tokenizing ほう alone would produce the interjection "oh".
                    let Some(mut noun) = tokenize("いるほう")
                        .pop()
                        .filter(|t| t.word_id >= 0 && t.surface_form == tail && t.pos == "名詞")
                    else {
                        continue;
                    };
                    noun.word_position = position;
                    pieces.push(noun);
                    replacement = Some(pieces);
                    break;
                }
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
