//! Readings in context, after the lattice: numbers and counters, and the few words whose reading the
//! next or previous word decides. The lattice picks each word from its own cost and its neighbours'
//! parts of speech, which cannot say that 一本 is いっぽん, that 二人 is ふたり, or that 行った after an
//! object with を is おこなった. Word boundaries stay as the lattice made them (Miteiru's learner units
//! keep numerals and counters apart: 三 / 人), except for numbers written in several kanji (二十,
//! 三百) and a few dictionary homographs with a different analysis in running text.

use super::{CounterReading, Kind, Node, Token, Tokenizer};

/// Kanji that write numbers.
const KANJI_DIGITS: &str = "〇一二三四五六七八九十百千万億兆";

pub(super) fn refine(tokenizer: &Tokenizer, tokens: Vec<Token>) -> Vec<Token> {
    let mut tokens = merge_numbers(split_homographs(tokenizer, tokens));
    for token in tokens.iter_mut().filter(|t| is_number(t) && t.word_id >= 0) {
        if let Some((key, value)) = mixed_numeral(&token.surface_form) {
            token.basic_form = key;
            let reading = written_reading(&token.surface_form, value);
            token.pronunciation = Some(reading.clone());
            token.reading = Some(reading);
        }
    }
    good_or_said(&mut tokens);
    good_in_kansai(tokenizer, &mut tokens);
    enough(tokenizer, &mut tokens);
    too_much(tokenizer, &mut tokens);
    context(tokenizer, &mut tokens);
    counters(&mut tokens);
    lone_kanji(&mut tokens);
    tokens
}

/// Kanji that are a word alone, each with its reading (scripts/data/buildJapaneseWords.ts).
static LONE_KANJI: &str = include_str!("../../data/ja-kanji.txt");

/// 霰 and 鉈, which IPADIC lacks. Beside another kanji one is part of a word nobody listed, and stays unread.
fn lone_kanji(tokens: &mut [Token]) {
    let kanji = |token: Option<&Token>| {
        token.is_some_and(|t| t.surface_form.chars().any(crate::chinese::is_han))
    };
    for index in 0..tokens.len() {
        let token = &tokens[index];
        if token.reading.is_some()
            || token.surface_form.chars().count() != 1
            || !kanji(Some(token))
            || kanji(index.checked_sub(1).and_then(|before| tokens.get(before)))
            || kanji(tokens.get(index + 1))
        {
            continue;
        }
        let reading = LONE_KANJI
            .split_ascii_whitespace()
            .find_map(|row| row.strip_prefix(token.surface_form.as_str()));
        if let Some(reading) = reading {
            tokens[index].reading = Some(reading.into());
            tokens[index].pronunciation = Some(reading.into());
        }
    }
}

/// 話長すぎ: a long talk, and not the 長 of 社長.
fn too_much(tokenizer: &Tokenizer, tokens: &mut [Token]) {
    for index in 1..tokens.len().saturating_sub(1) {
        let token = &tokens[index];
        if token.pos != "名詞"
            || token.surface_form.chars().count() != 1
            || !tokens[index + 1].surface_form.starts_with("すぎ")
        {
            continue;
        }
        let adjective = tokenizer.known_token(&token.surface_form, token.word_position, |fields| {
            fields[1] == "形容詞" && fields[6] == "ガル接続"
        });
        if let Some(adjective) = adjective {
            tokens[index] = adjective;
        }
    }
}

/// めっちゃいい is good. The いい of 言い needs an ending behind it: いいます, いいたい, いいながら.
fn good_or_said(tokens: &mut [Token]) {
    for index in 0..tokens.len() {
        if tokens[index].surface_form != "いい" || tokens[index].pos != "動詞" {
            continue;
        }
        let ends = tokens
            .get(index + 1)
            .is_none_or(|next| match next.pos.as_str() {
                "記号" | "名詞" | "感動詞" | "接続詞" => {
                    !matches!(next.surface_form.as_str(), "方" | "かた" | "そう")
                }
                "助詞" => !matches!(next.surface_form.as_str(), "て" | "ながら" | "つつ" | "に"),
                "助動詞" => matches!(next.basic_form.as_str(), "です" | "だ"),
                _ => false,
            });
        if ends {
            let token = &mut tokens[index];
            token.pos = "形容詞".into();
            token.conjugated_type = "形容詞・イイ".into();
            token.conjugated_form = "基本形".into();
            token.basic_form = "いい".into();
            token.reading = Some("イイ".into());
            token.pronunciation = Some("イイ".into());
        }
    }
}

/// 食後十分に休む is a good rest. 8時十分に出る and 十分に一回 are about the clock.
fn enough(tokenizer: &Tokenizer, tokens: &mut Vec<Token>) {
    for index in (1..tokens.len().saturating_sub(1)).rev() {
        let clock = || {
            index >= 2
                && (is_number(&tokens[index - 2])
                    || matches!(
                        tokens[index - 2].surface_form.as_str(),
                        "時" | "あと"
                            | "約"
                            | "たった"
                            | "ほんの"
                            | "わずか"
                            | "僅か"
                            | "徒歩"
                            | "残り"
                    ))
                || tokens.get(index + 2).is_some_and(is_number)
        };
        if tokens[index - 1].surface_form != "十"
            || tokens[index].surface_form != "分"
            || !matches!(tokens[index + 1].surface_form.as_str(), "な" | "に")
            || clock()
        {
            continue;
        }
        let word = tokenizer.known_token("十分", tokens[index - 1].word_position, |fields| {
            fields[1] == "名詞" && fields[8] == "ジュウブン"
        });
        if let Some(word) = word {
            tokens.splice(index - 1..=index, [word]);
        }
    }
}

/// ええ店 is a good shop, and no え said twice.
fn good_in_kansai(tokenizer: &Tokenizer, tokens: &mut Vec<Token>) {
    for index in (2..tokens.len()).rev() {
        let noun = &tokens[index];
        if noun.pos != "名詞"
            || !noun.surface_form.chars().all(|c| c.is_alphanumeric())
            || tokens[index - 2..index].iter().any(|t| t.surface_form != "え")
        {
            continue;
        }
        let good = tokenizer.known_token("ええ", tokens[index - 2].word_position, |fields| {
            fields[1] == "形容詞" && fields[6] == "基本形"
        });
        if let Some(good) = good {
            tokens.splice(index - 2..index, [good]);
        }
    }
}

// A written line (ぎょう) has to compete with the group noun 一行, the
// place name 三行, the five elements 五行 and the bank counter こう.
// Look for an ordinal, a text operation or a local cue about a document.
fn lines_of_text(before: &[Token], after: &[Token]) -> bool {
    let prev = before.last().map_or("", |t| t.surface_form.as_str());
    let next = after.first().map_or("", |t| t.surface_form.as_str());
    if matches!(prev, "ご" | "御" | "銀行" | "地銀" | "都市銀行" | "陰陽")
        || matches!(next, "様" | "駅" | "説" | "思想" | "さん" | "銀行")
    {
        return false;
    }
    let action = if matches!(next, "に" | "で" | "を" | "も" | "ずつ" | "だけ" | "分") {
        after.get(1)
    } else {
        after.first()
    };
    matches!(next, "目" | "ずつ")
        || (prev.is_empty() && matches!(next, "ある" | "あり"))
        || action.is_some_and(|t| {
            matches!(
                t.basic_form.as_str(),
                "読む"
                    | "書く"
                    | "書ける"
                    | "空ける"
                    | "あける"
                    | "開ける"
                    | "まとめる"
                    | "要約"
                    | "消す"
                    | "分ける"
                    | "移す"
                    | "入力"
                    | "追加"
                    | "削除"
                    | "飛ばす"
                    | "改行"
                    | "表示"
                    | "コピペ"
            )
        })
        || (prev == "の"
            && before.len() > 1
            && matches!(
                before[before.len() - 2].surface_form.as_str(),
                "手紙" | "詩" | "文" | "文章" | "字幕" | "歌詞" | "表" | "コード" | "教科書"
            ))
}

/// Recover ordinary words when IPADIC picks a homograph or its boundaries.
/// Require a complete alternative in IPADIC, including readings and grammatical roles.
/// Extra words have negative IDs and always retain their original boundaries.
fn ten_minutes(before: &[Token], after: &[Token]) -> bool {
    let surface = |token: Option<&Token>| token.map_or("", |t| t.surface_form.as_str()).to_string();
    let (previous, next) = (surface(before.last()), surface(after.first()));
    // 毎日十分な睡眠 and その後十分に休む say enough. 8時十分に is a time, and あと十分に迫る how long.
    if next == "な"
        || next == "に"
            && !matches!(
                previous.as_str(),
                "時" | "あと"
                    | "約"
                    | "たった"
                    | "ほんの"
                    | "わずか"
                    | "僅か"
                    | "徒歩"
                    | "残り"
            )
    {
        return false;
    }
    matches!(
        previous.as_str(),
        "時" | "あと"
            | "後"
            | "約"
            | "たった"
            | "ほんの"
            | "わずか"
            | "僅か"
            | "徒歩"
            | "残り"
            | "毎日"
            | "一日"
            | "各"
    ) || matches!(
        next.as_str(),
        "前" | "後"
            | "間"
            | "おき"
            | "ごと"
            | "ぐらい"
            | "くらい"
            | "ほど"
            | "以内"
            | "過ぎ"
            | "休憩"
            | "経っ"
            | "たっ"
            | "待っ"
            | "待つ"
            | "待て"
            | "遅れ"
            | "遅れる"
            | "早く"
            | "弱"
            | "強"
            | "かかる"
            | "かかっ"
            | "かかり"
    )
}

fn split_homographs(tokenizer: &Tokenizer, tokens: Vec<Token>) -> Vec<Token> {
    let candidate = |t: &Token| {
        t.word_id >= 0
            && match t.pos.as_str() {
                "名詞" => matches!(
                    t.surface_form.as_str(),
                    "入ろう"
                        | "回そう"
                        | "桜の"
                        | "駒の"
                        | "山の上"
                        | "いつの"
                        | "すんで"
                        | "二名"
                        | "一行"
                        | "三行"
                        | "五行"
                        | "二段"
                        | "名分"
                        | "上の台"
                        | "また下"
                        | "また上"
                        | "たま"
                        | "分の"
                        | "二分"
                        | "十分"
                        | "外出"
                        | "万人"
                ),
                "副詞" => matches!(t.surface_form.as_str(), "しかして" | "実は"),
                "接続詞" => t.surface_form == "実は",
                _ => false,
            }
    };
    if !tokens.iter().any(candidate) {
        return tokens;
    }
    let mut result = Vec::with_capacity(tokens.len());
    let mut iter = tokens.into_iter();
    while let Some(first) = iter.next() {
        if !candidate(&first) {
            result.push(first);
            continue;
        }
        let following = iter.as_slice();
        let next = following.first().map_or("", |t| t.surface_form.as_str());
        let after = following.get(1).map_or("", |t| t.basic_form.as_str());
        let parts: &[(&str, &str, &str)] = match first.surface_form.as_str() {
            // A party of two, rather than the surname picked before 様.
            // Keep 二名さん and 二名駅 intact. A numeric prefix before 名分
            // describes portions for a number of people, not 名分 "just cause".
            "二名" if next == "様" => &[("二", "名詞", "ニ"), ("名", "名詞", "メイ")],
            word @ ("一行" | "三行" | "五行") if lines_of_text(&result, following) => {
                match word {
                    "一行" => &[("一", "名詞", "イチ"), ("行", "名詞", "ギョウ")],
                    "三行" => &[("三", "名詞", "サン"), ("行", "名詞", "ギョウ")],
                    _ => &[("五", "名詞", "ゴ"), ("行", "名詞", "ギョウ")],
                }
            }
            // IPADIC joins 二段 even in 二段目. Keep the same count and
            // counter boundaries learners get for 三段目.
            "二段"
                if first.reading.as_deref() == Some("ニダン") && first.pos_detail_1 == "一般" =>
            {
                &[("二", "名詞", "ニ"), ("段", "名詞", "ダン")]
            }
            // 寒くて外出たくない: to go outside. An outing would be 外出したくない.
            "外出"
                if matches!(
                    next,
                    "た" | "たい"
                        | "たく"
                        | "て"
                        | "たら"
                        | "ない"
                        | "なく"
                        | "なかっ"
                        | "ら"
                        | "られ"
                        | "れ"
                        | "よう"
                ) =>
            {
                &[("外", "名詞", "ソト"), ("出", "動詞", "デ")]
            }
            // 数万人 and 何万人 are counted. 万人に好かれる is everybody.
            "万人"
                if result.last().is_some_and(|t| {
                    is_number(t) || matches!(t.surface_form.as_str(), "数" | "何" | "幾")
                }) =>
            {
                &[("万", "名詞", "マン"), ("人", "名詞", "ニン")]
            }
            // 20分の電車, but 3分の1 stays a fraction.
            "分の" if !following.first().is_some_and(is_number) => {
                &[("分", "名詞", "フン"), ("の", "助詞", "ノ")]
            }
            "二分"
                if !following
                    .first()
                    .is_some_and(|t| matches!(t.basic_form.as_str(), "する" | "れる" | "法")) =>
            {
                &[("二", "名詞", "ニ"), ("分", "名詞", "フン")]
            }
            // この実は食べられる: a fruit.
            "実は"
                if result.last().is_some_and(|t| {
                    matches!(t.surface_form.as_str(), "この" | "その" | "あの")
                }) =>
            {
                &[("実", "名詞", "ミ"), ("は", "助詞", "ハ")]
            }
            // Ten minutes, and otherwise enough.
            "十分" if ten_minutes(&result, following) => {
                &[("十", "名詞", "ジュウ"), ("分", "名詞", "フン")]
            }
            "名分" if result.last().is_some_and(is_number) => {
                &[("名", "名詞", "メイ"), ("分", "名詞", "ブン")]
            }
            // Keep the noun in すんでのところで. Before から, reduced
            // いて and similar continuations we need the te form of すむ.
            "すんで" if matches!(next, "から" | "て" | "いる" | "い" | "ます" | "た" | "る") => {
                &[("すん", "動詞", "スン"), ("で", "助詞", "デ")]
            }
            // Before は or しか the adverb たまに ("occasionally") can lose
            // to the noun たま ("ball") followed by the case particle に.
            "たま"
                if next == "に"
                    && following[0].word_id >= 0
                    && following[0].pos == "助詞"
                    && matches!(after, "は" | "しか" | "しかして")
                    && !result
                        .last()
                        .is_some_and(|t: &Token| t.surface_form == "の") =>
            {
                if let Some(word) = tokenizer.known_token("たまに", first.word_position, |f| {
                    f[1] == "副詞" && f[8] == "タマニ"
                }) {
                    iter.next();
                    result.push(word);
                    continue;
                }
                &[]
            }
            // 君にしかしてない is しか + してない. Keep the literary
            // connective しかして at clause boundaries and もしかして intact.
            "しかして"
                if result.last().is_some_and(|t| t.pos != "記号")
                    && following
                        .first()
                        .is_some_and(|t| t.word_id >= 0 && t.basic_form == "ない") =>
            {
                &[
                    ("しか", "助詞", "シカ"),
                    ("し", "動詞", "シ"),
                    ("て", "助詞", "テ"),
                ]
            }
            // The noun にゅうろう (入牢) can take する. In 中に入ろう the verb and
            // volitional auxiliary need to reach the ordinary suffix matcher.
            "入ろう"
                if first.reading.as_deref() == Some("ニュウロウ")
                    && !following.first().is_some_and(|t| t.basic_form == "する") =>
            {
                &[("入ろ", "動詞", "ハイロ"), ("う", "助動詞", "ウ")]
            }
            "回そう"
                if first.reading.as_deref() == Some("カイソウ")
                    && !following.first().is_some_and(|t| t.basic_form == "する")
                    && (matches!(next, "" | "と" | "よ" | "か" | "ぜ" | "ね" | "って")
                        || following.first().is_some_and(|t| t.pos == "記号")) =>
            {
                &[("回そ", "動詞", "マワソ"), ("う", "助動詞", "ウ")]
            }
            // IPADIC has いつの as a given name. Preserve names before
            // honorifics, but recover いつ / の in questions about time.
            "いつの"
                if matches!(
                    next,
                    "話" | "こと"
                        | "事"
                        | "写真"
                        | "試合"
                        | "時代"
                        | "分"
                        | "予定"
                        | "動画"
                        | "放送"
                        | "配信"
                        | "？"
                        | "?"
                ) =>
            {
                &[("いつ", "名詞", "イツ"), ("の", "助詞", "ノ")]
            }
            "駒の" if matches!(next, "動き" | "位置" | "数" | "種類" | "配置" | "交換") => {
                &[("駒", "名詞", "コマ"), ("の", "助詞", "ノ")]
            }
            // Keep the proper name in 山の上ホテル. A following の and
            // a landscape feature usually describe a place on a mountain.
            "山の上"
                if next == "の"
                    && following.get(1).is_some_and(|t| {
                        matches!(
                            t.surface_form.as_str(),
                            "景色"
                                | "空気"
                                | "天気"
                                | "気温"
                                | "雪"
                                | "雲"
                                | "風"
                                | "キャンプ"
                                | "キャンプ場"
                        )
                    }) =>
            {
                &[
                    ("山", "名詞", "ヤマ"),
                    ("の", "助詞", "ノ"),
                    ("上", "名詞", "ウエ"),
                ]
            }
            "桜の"
                if matches!(
                    next,
                    "下" | "花"
                        | "木"
                        | "枝"
                        | "葉"
                        | "季節"
                        | "写真"
                        | "名所"
                        | "開花"
                        | "香り"
                        | "色"
                        | "時期"
                ) =>
            {
                &[("桜", "名詞", "サクラ"), ("の", "助詞", "ノ")]
            }
            "上の台"
                if matches!(next, "に" | "へ" | "から" | "まで" | "を")
                    && matches!(
                        after,
                        "乗る"
                            | "載る"
                            | "上る"
                            | "登る"
                            | "届く"
                            | "降りる"
                            | "下りる"
                            | "跳ぶ"
                            | "飛ぶ"
                            | "ジャンプ"
                            | "置く"
                            | "落ちる"
                            | "移る"
                    ) =>
            {
                &[
                    ("上", "名詞", "ウエ"),
                    ("の", "助詞", "ノ"),
                    ("台", "名詞", "ダイ"),
                ]
            }
            "また下" | "また上"
                if matches!(next, "に" | "へ" | "から" | "まで")
                    && matches!(
                        after,
                        "戻る"
                            | "来る"
                            | "行く"
                            | "上がる"
                            | "下がる"
                            | "降りる"
                            | "下りる"
                            | "落ちる"
                            | "移る"
                            | "登る"
                    ) =>
            {
                if first.surface_form == "また下" {
                    &[("また", "副詞", "マタ"), ("下", "名詞", "シタ")]
                } else {
                    &[("また", "副詞", "マタ"), ("上", "名詞", "ウエ")]
                }
            }
            _ => &[],
        };
        let start = result.len();
        let mut position = first.word_position;
        for &(word, pos, reading) in parts {
            let Some(part) = tokenizer.known_token(word, position, |fields| {
                fields[1] == pos
                    && fields[8] == reading
                    && (word != "の" || fields[2] == "連体化")
                    && (word != "しか" || fields[2] == "係助詞")
                    && (word != "し" || (fields[6] == "連用形" && fields[7] == "する"))
                    && (word != "すん" || fields[7] == "すむ")
                    && (!matches!(word, "て" | "で") || fields[2] == "接続助詞")
                    && (pos != "名詞"
                        || match word {
                            "いつ" => fields[2] == "代名詞",
                            "一" | "二" | "三" | "五" | "十" | "万" => fields[2] == "数",
                            "名" | "段" | "行" | "人" => {
                                fields[2] == "接尾" && fields[3] == "助数詞"
                            }
                            "分" if reading == "フン" => fields[3] == "助数詞",
                            "分" => fields[2] == "接尾" && fields[3] == "一般",
                            _ => fields[2] == "一般",
                        })
            }) else {
                result.truncate(start);
                break;
            };
            result.push(part);
            position += word.chars().count();
        }
        if result.len() == start {
            result.push(first);
        } else if matches!(
            (first.surface_form.as_str(), next),
            ("桜の", "下") | ("いつの", "話")
        ) {
            // The name interpretation also made 下 or 話 a suffix.
            let (word, reading) = if next == "下" {
                ("下", "シタ")
            } else {
                ("話", "ハナシ")
            };
            let t = &mut iter.as_mut_slice()[0];
            if t.word_id >= 0 && t.pos_detail_1 == "接尾" {
                if let Some(noun) = tokenizer.known_token(word, t.word_position, |f| {
                    f[1] == "名詞" && matches!(f[2], "一般" | "サ変接続") && f[8] == reading
                }) {
                    *t = noun;
                }
            }
        }
    }
    result
}

// ---- numbers ---------------------------------------------------------------------------------------

fn is_number(token: &Token) -> bool {
    token.pos == "名詞" && token.pos_detail_1 == "数"
}

fn kanji_digit(character: char) -> Option<u64> {
    "〇一二三四五六七八九"
        .chars()
        .position(|digit| digit == character)
        .map(|value| value as u64)
}

/// The value of a number written in kanji: 二十 (20), 三百五 (305), 二千二十六 (2026), or digit by
/// digit with 〇 (二〇二六). Lists of digits (一二, 五六) are not numbers.
pub fn kanji_number(text: &str) -> Option<u64> {
    if text.is_empty()
        || !text
            .chars()
            .all(|character| KANJI_DIGITS.contains(character))
    {
        return None;
    }
    if text.contains('〇') {
        return text.chars().try_fold(0u64, |value, character| {
            value.checked_mul(10)?.checked_add(kanji_digit(character)?)
        });
    }
    let mut total = 0u64;
    let mut group = 0u64;
    let mut digit: Option<u64> = None;
    let mut small = u64::MAX;
    let mut big = u64::MAX;
    for character in text.chars() {
        match character {
            '十' | '百' | '千' => {
                let unit = match character {
                    '十' => 10,
                    '百' => 100,
                    _ => 1000,
                };
                if unit >= small {
                    return None;
                }
                group += digit.take().unwrap_or(1) * unit;
                small = unit;
            }
            '万' | '億' | '兆' => {
                let unit = match character {
                    '万' => 10_000,
                    '億' => 100_000_000,
                    _ => 1_000_000_000_000,
                };
                group += digit.take().unwrap_or(0);
                // A number does not start with 万 alone (万一 is まんいち, "in case").
                if unit >= big || group == 0 {
                    return None;
                }
                total = total.checked_add(group.checked_mul(unit)?)?;
                group = 0;
                small = u64::MAX;
                big = unit;
            }
            _ => {
                if digit.is_some() {
                    return None;
                }
                digit = Some(kanji_digit(character)?);
            }
        }
    }
    let single = text.chars().count() == 1;
    let structured = text
        .chars()
        .any(|character| "十百千万億兆".contains(character));
    (single || structured).then(|| total + group + digit.unwrap_or(0))
}

// Use the same dictionary key and counter rules for 1万2000 and 一万二千.
// Expand only unambiguous groups of up to four digits. Leave plain digits,
// decimals, scores, and dates to their existing readers.
fn mixed_numeral(text: &str) -> Option<(String, u64)> {
    if text.len() > 96
        || !text.starts_with(|c: char| c.is_ascii_digit() || ('０'..='９').contains(&c))
        || !text.contains(['十', '百', '千', '万', '億', '兆'])
    {
        return None;
    }
    let mut key = String::new();
    let mut digits = Vec::with_capacity(4);
    let mut comma = false;
    for c in text.chars().chain(std::iter::once('\0')) {
        match c {
            '0'..='9' => digits.push(c as u32 - '0' as u32),
            '０'..='９' => digits.push(c as u32 - '０' as u32),
            ',' | '，' if !comma && digits.len() == 1 => comma = true,
            '十' | '百' | '千' | '万' | '億' | '兆' | '\0' => {
                if digits.first() == Some(&0)
                    || (comma && digits.len() != 4)
                    || (matches!(c, '十' | '百' | '千') && digits.len() != 1)
                {
                    return None;
                }
                for (i, &digit) in digits.iter().enumerate() {
                    if digit == 0 {
                        continue;
                    }
                    let place = digits.len() - i - 1;
                    if digit != 1 || place == 0 {
                        key.push("〇一二三四五六七八九".chars().nth(digit as usize)?);
                    }
                    if place > 0 {
                        key.push(['十', '百', '千'][place - 1]);
                    }
                }
                digits.clear();
                comma = false;
                if c != '\0' {
                    key.push(c);
                }
            }
            _ => return None,
        }
        if digits.len() > 4 {
            return None;
        }
    }
    let value = kanji_number(&key)?;
    Some((key, value))
}

/// The value of a number in Arabic digits (ASCII or full width, thousands commas allowed), or None
/// with the last digit when it has a decimal part (3.5).
fn arabic_number(text: &str) -> Option<(Option<u64>, u64)> {
    let digits: String = text
        .chars()
        .filter(|character| !matches!(character, ',' | '，'))
        .map(|character| match character {
            '０'..='９' => {
                char::from_u32(character as u32 - '０' as u32 + '0' as u32).unwrap_or(character)
            }
            '．' => '.',
            other => other,
        })
        .collect();
    if digits.is_empty()
        || !digits
            .chars()
            .all(|character| character.is_ascii_digit() || character == '.')
    {
        return None;
    }
    match digits.split_once('.') {
        Some((_, fraction)) => Some((None, u64::from(fraction.chars().last()?.to_digit(10)?))),
        None => Some((Some(digits.parse().ok()?), 0)),
    }
}

/// How a number ends when read aloud: a counter after it sounds different after いち, ろく, はち,
/// じゅう, ひゃく (いっぽん) and after a final ん (さんぼん, せんぼん, まんぼん, なんぼん).
#[derive(Clone, Copy, PartialEq, Eq, Debug)]
enum Ending {
    Digit(u64),
    Ten,
    Hundred,
    Thousand,
    /// 万.
    Man,
    /// 億, 兆.
    Large,
    Zero,
    /// 何 (なん).
    Question,
}

fn ending_of(value: u64) -> Ending {
    if value == 0 {
        Ending::Zero
    } else if value % 10 != 0 {
        Ending::Digit(value % 10)
    } else if value % 100 != 0 {
        Ending::Ten
    } else if value % 1000 != 0 {
        Ending::Hundred
    } else if value % 10_000 != 0 {
        Ending::Thousand
    } else if value % 100_000_000 != 0 {
        Ending::Man
    } else {
        Ending::Large
    }
}

const DIGIT_READINGS: [&str; 10] = [
    "ゼロ",
    "イチ",
    "ニ",
    "サン",
    "ヨン",
    "ゴ",
    "ロク",
    "ナナ",
    "ハチ",
    "キュウ",
];

/// 1 to 9999, as it is read before 万, 億 or 兆 or at the end of a number.
fn group_reading(value: u64) -> String {
    let (thousands, hundreds, tens, ones) =
        (value / 1000, value / 100 % 10, value / 10 % 10, value % 10);
    let mut reading = String::new();
    match thousands {
        0 => {}
        1 => reading.push_str("セン"),
        3 => reading.push_str("サンゼン"),
        8 => reading.push_str("ハッセン"),
        digit => reading.push_str(&format!("{}セン", DIGIT_READINGS[digit as usize])),
    }
    match hundreds {
        0 => {}
        1 => reading.push_str("ヒャク"),
        3 => reading.push_str("サンビャク"),
        6 => reading.push_str("ロッピャク"),
        8 => reading.push_str("ハッピャク"),
        digit => reading.push_str(&format!("{}ヒャク", DIGIT_READINGS[digit as usize])),
    }
    if tens > 1 {
        reading.push_str(DIGIT_READINGS[tens as usize]);
    }
    if tens > 0 {
        reading.push_str("ジュウ");
    }
    if ones > 0 {
        reading.push_str(DIGIT_READINGS[ones as usize]);
    }
    reading
}

/// A number as it is read: 二十 ニジュウ, 三百 サンビャク, 二〇二六 ニセンニジュウロク, 一兆 イッチョウ.
pub fn number_reading(value: u64) -> String {
    if value == 0 {
        return "ゼロ".into();
    }
    let mut reading = String::new();
    for (unit, name) in [
        (1_000_000_000_000u64, "チョウ"),
        (100_000_000, "オク"),
        (10_000, "マン"),
        (1, ""),
    ] {
        let group = value / unit % 10_000;
        if group == 0 {
            continue;
        }
        // 1000 is せん, and 1000万 いっせんまん.
        let part = if group == 1000 && !name.is_empty() {
            "イッセン".into()
        } else {
            group_reading(group)
        };
        reading.push_str(&if name == "チョウ" {
            geminate(&part)
        } else {
            part
        });
        reading.push_str(name);
    }
    reading
}

/// `number_reading` of a number as it is written: 千五百 is せんごひゃく, and 一千五百 いっせんごひゃく.
fn written_reading(surface: &str, value: u64) -> String {
    let reading = number_reading(value);
    if !["一千", "1千", "１千"]
        .iter()
        .any(|one| surface.contains(one))
    {
        return reading;
    }
    match reading.strip_prefix("セン") {
        Some(rest) => format!("イッセン{rest}"),
        None => reading.replace("マンセン", "マンイッセン"),
    }
}

/// The final mora of a number made っ before a counter: イチ → イッ, ロク → ロッ, ハチ → ハッ,
/// ジュウ → ジュッ, ヒャク (ビャク, ピャク) → ヒャッ.
fn geminate(reading: &str) -> String {
    for (from, to) in [
        ("イチ", "イッ"),
        ("ハチ", "ハッ"),
        ("ロク", "ロッ"),
        ("ジュウ", "ジュッ"),
        ("ジュー", "ジュッ"),
        ("ヒャク", "ヒャッ"),
        ("ビャク", "ビャッ"),
        ("ピャク", "ピャッ"),
    ] {
        if let Some(stem) = reading.strip_suffix(from) {
            return format!("{stem}{to}");
        }
    }
    reading.to_string()
}

/// Several numeral tokens that write one number (二 / 十 → 二十, 三 / 百 → 三百, 何 / 百 → 何百) become
/// one token read as a whole; a number the lattice left unread (二十三, 二〇二六) gets its reading.
fn merge_numbers(tokens: Vec<Token>) -> Vec<Token> {
    let numeral = |token: &Token| {
        is_number(token)
            && token
                .surface_form
                .chars()
                .all(|character| KANJI_DIGITS.contains(character))
    };
    // Most lines have no number in kanji: they pass through untouched.
    if !tokens.iter().any(numeral) {
        return tokens;
    }
    let mut result: Vec<Token> = Vec::with_capacity(tokens.len());
    let mut remaining = tokens.into_iter();
    while let Some(first) = remaining.as_slice().first() {
        let question = first.surface_form == "何" && is_number(first);
        if !numeral(first) && !question {
            result.push(remaining.next().unwrap());
            continue;
        }
        let tokens = remaining.as_slice();
        let mut end = 1;
        while end < tokens.len() && numeral(&tokens[end]) {
            end += 1;
        }
        // The longest run from here that writes one number.
        let mut taken = None;
        for last in (1..=end).rev() {
            let surface: String = tokens[..last]
                .iter()
                .map(|token| token.surface_form.as_str())
                .collect();
            let reading = if question {
                match surface.as_str() {
                    "何百" => Some("ナンビャク".to_string()),
                    "何千" => Some("ナンゼン".to_string()),
                    "何万" => Some("ナンマン".to_string()),
                    _ => None,
                }
            } else {
                kanji_number(&surface).map(|value| written_reading(&surface, value))
            };
            if let Some(reading) = reading {
                taken = Some((last, surface, reading));
                break;
            }
        }
        match taken {
            Some((last, surface, reading)) if last > 1 || first.reading.is_none() => {
                let known = tokens[..last]
                    .iter()
                    .all(|token| token.word_type == "KNOWN");
                result.push(Token {
                    word_id: first.word_id,
                    word_type: if known { "KNOWN" } else { "UNKNOWN" }.into(),
                    word_position: first.word_position,
                    surface_form: surface.clone(),
                    pos: "名詞".into(),
                    pos_detail_1: "数".into(),
                    pos_detail_2: "*".into(),
                    pos_detail_3: "*".into(),
                    conjugated_type: "*".into(),
                    conjugated_form: "*".into(),
                    basic_form: surface,
                    pronunciation: Some(reading.clone()),
                    reading: Some(reading),
                    counter_reading: None,
                });
                remaining.nth(last - 1);
            }
            _ => {
                result.push(remaining.next().unwrap());
            }
        }
    }
    result
}

// ---- counters ----------------------------------------------------------------------------------------

/// Counters of Japanese origin, which take ひと and ふた for one and two.
const NATIVE: &[(&str, &str)] = &[
    ("口", "クチ"),
    ("皿", "サラ"),
    ("箱", "ハコ"),
    ("袋", "フクロ"),
    ("切れ", "キレ"),
    ("束", "タバ"),
    ("粒", "ツブ"),
    ("晩", "バン"),
    ("駅", "エキ"),
    ("部屋", "ヘヤ"),
    ("組", "クミ"),
    ("株", "カブ"),
    ("房", "フサ"),
    ("玉", "タマ"),
    ("桁", "ケタ"),
    ("回り", "マワリ"),
    ("瓶", "ビン"),
    ("パック", "パック"),
    ("コマ", "コマ"),
];

/// How a counter's first sound changes after a number.
#[derive(Clone, Copy)]
enum Sound {
    /// は-row: ぽん after a number made っ (いっ, ろっ, はっ, じゅっ, ひゃっ); after a final ん (三, 何,
    /// 千, 万) ぼん (本, 杯, 匹) or ぷん (分, 泊, 発); after よん ぷん for some (よんぷん), not others
    /// (よんほん).
    H { after_n: char, after_four: bool },
    /// か-row: the number before it becomes っ after 1, 6, 8, 10, 100; 階 and 軒 voice after 三 and 何
    /// (さんがい, なんげん).
    K { voiced_after_n: bool },
    /// さ-row: っ after 1, 8, 10; 足 voices after 三, 何 and 千 (さんぞく).
    S { voiced_after_n: bool },
    /// た-row: っ after 1, 8, 10.
    T,
    /// ぱ-row loanwords (ページ): っ after 1, 6, 8, 10, 100.
    P,
}

/// Counters by surface, with their plain reading (katakana, as IPADIC writes readings).
const COUNTERS: &[(&str, &str, Sound)] = &[
    (
        "本",
        "ホン",
        Sound::H {
            after_n: 'b',
            after_four: false,
        },
    ),
    (
        "杯",
        "ハイ",
        Sound::H {
            after_n: 'b',
            after_four: false,
        },
    ),
    (
        "匹",
        "ヒキ",
        Sound::H {
            after_n: 'b',
            after_four: false,
        },
    ),
    (
        "遍",
        "ヘン",
        Sound::H {
            after_n: 'b',
            after_four: false,
        },
    ),
    (
        "分",
        "フン",
        Sound::H {
            after_n: 'p',
            after_four: true,
        },
    ),
    (
        "泊",
        "ハク",
        Sound::H {
            after_n: 'p',
            after_four: true,
        },
    ),
    (
        "発",
        "ハツ",
        Sound::H {
            after_n: 'p',
            after_four: true,
        },
    ),
    (
        "歩",
        "ホ",
        Sound::H {
            after_n: 'p',
            after_four: false,
        },
    ),
    (
        "編",
        "ヘン",
        Sound::H {
            after_n: 'p',
            after_four: false,
        },
    ),
    (
        "篇",
        "ヘン",
        Sound::H {
            after_n: 'p',
            after_four: false,
        },
    ),
    (
        "品",
        "ヒン",
        Sound::H {
            after_n: 'p',
            after_four: false,
        },
    ),
    (
        "票",
        "ヒョウ",
        Sound::H {
            after_n: 'p',
            after_four: false,
        },
    ),
    (
        "敗",
        "ハイ",
        Sound::H {
            after_n: 'p',
            after_four: false,
        },
    ),
    (
        "版",
        "ハン",
        Sound::H {
            after_n: 'p',
            after_four: false,
        },
    ),
    (
        "片",
        "ヘン",
        Sound::H {
            after_n: 'p',
            after_four: false,
        },
    ),
    (
        "服",
        "フク",
        Sound::H {
            after_n: 'p',
            after_four: false,
        },
    ),
    (
        "拍",
        "ハク",
        Sound::H {
            after_n: 'p',
            after_four: false,
        },
    ),
    (
        "個",
        "コ",
        Sound::K {
            voiced_after_n: false,
        },
    ),
    (
        "箇",
        "コ",
        Sound::K {
            voiced_after_n: false,
        },
    ),
    (
        "回",
        "カイ",
        Sound::K {
            voiced_after_n: false,
        },
    ),
    (
        "回戦",
        "カイセン",
        Sound::K {
            voiced_after_n: false,
        },
    ),
    (
        "階",
        "カイ",
        Sound::K {
            voiced_after_n: true,
        },
    ),
    (
        "軒",
        "ケン",
        Sound::K {
            voiced_after_n: true,
        },
    ),
    (
        "件",
        "ケン",
        Sound::K {
            voiced_after_n: false,
        },
    ),
    (
        "曲",
        "キョク",
        Sound::K {
            voiced_after_n: false,
        },
    ),
    (
        "局",
        "キョク",
        Sound::K {
            voiced_after_n: false,
        },
    ),
    (
        "缶",
        "カン",
        Sound::K {
            voiced_after_n: false,
        },
    ),
    (
        "巻",
        "カン",
        Sound::K {
            voiced_after_n: false,
        },
    ),
    (
        "課",
        "カ",
        Sound::K {
            voiced_after_n: false,
        },
    ),
    (
        "科",
        "カ",
        Sound::K {
            voiced_after_n: false,
        },
    ),
    (
        "画",
        "カク",
        Sound::K {
            voiced_after_n: false,
        },
    ),
    (
        "客",
        "キャク",
        Sound::K {
            voiced_after_n: false,
        },
    ),
    (
        "脚",
        "キャク",
        Sound::K {
            voiced_after_n: false,
        },
    ),
    (
        "球",
        "キュウ",
        Sound::K {
            voiced_after_n: false,
        },
    ),
    (
        "級",
        "キュウ",
        Sound::K {
            voiced_after_n: false,
        },
    ),
    (
        "機",
        "キ",
        Sound::K {
            voiced_after_n: false,
        },
    ),
    (
        "基",
        "キ",
        Sound::K {
            voiced_after_n: false,
        },
    ),
    (
        "期",
        "キ",
        Sound::K {
            voiced_after_n: false,
        },
    ),
    (
        "句",
        "ク",
        Sound::K {
            voiced_after_n: false,
        },
    ),
    (
        "区",
        "ク",
        Sound::K {
            voiced_after_n: false,
        },
    ),
    (
        "校",
        "コウ",
        Sound::K {
            voiced_after_n: false,
        },
    ),
    (
        "項",
        "コウ",
        Sound::K {
            voiced_after_n: false,
        },
    ),
    (
        "戸",
        "コ",
        Sound::K {
            voiced_after_n: false,
        },
    ),
    (
        "か月",
        "カゲツ",
        Sound::K {
            voiced_after_n: false,
        },
    ),
    (
        "ヶ月",
        "カゲツ",
        Sound::K {
            voiced_after_n: false,
        },
    ),
    (
        "ヵ月",
        "カゲツ",
        Sound::K {
            voiced_after_n: false,
        },
    ),
    (
        "カ月",
        "カゲツ",
        Sound::K {
            voiced_after_n: false,
        },
    ),
    (
        "ケ月",
        "カゲツ",
        Sound::K {
            voiced_after_n: false,
        },
    ),
    (
        "箇月",
        "カゲツ",
        Sound::K {
            voiced_after_n: false,
        },
    ),
    (
        "か所",
        "カショ",
        Sound::K {
            voiced_after_n: false,
        },
    ),
    (
        "ヶ所",
        "カショ",
        Sound::K {
            voiced_after_n: false,
        },
    ),
    (
        "カ所",
        "カショ",
        Sound::K {
            voiced_after_n: false,
        },
    ),
    (
        "箇所",
        "カショ",
        Sound::K {
            voiced_after_n: false,
        },
    ),
    (
        "か国",
        "カコク",
        Sound::K {
            voiced_after_n: false,
        },
    ),
    (
        "ヶ国",
        "カコク",
        Sound::K {
            voiced_after_n: false,
        },
    ),
    (
        "カ国",
        "カコク",
        Sound::K {
            voiced_after_n: false,
        },
    ),
    (
        "冊",
        "サツ",
        Sound::S {
            voiced_after_n: false,
        },
    ),
    (
        "歳",
        "サイ",
        Sound::S {
            voiced_after_n: false,
        },
    ),
    (
        "才",
        "サイ",
        Sound::S {
            voiced_after_n: false,
        },
    ),
    (
        "足",
        "ソク",
        Sound::S {
            voiced_after_n: true,
        },
    ),
    (
        "隻",
        "セキ",
        Sound::S {
            voiced_after_n: false,
        },
    ),
    (
        "席",
        "セキ",
        Sound::S {
            voiced_after_n: false,
        },
    ),
    (
        "種",
        "シュ",
        Sound::S {
            voiced_after_n: false,
        },
    ),
    (
        "首",
        "シュ",
        Sound::S {
            voiced_after_n: false,
        },
    ),
    (
        "周",
        "シュウ",
        Sound::S {
            voiced_after_n: false,
        },
    ),
    (
        "週",
        "シュウ",
        Sound::S {
            voiced_after_n: false,
        },
    ),
    (
        "週間",
        "シュウカン",
        Sound::S {
            voiced_after_n: false,
        },
    ),
    (
        "章",
        "ショウ",
        Sound::S {
            voiced_after_n: false,
        },
    ),
    (
        "勝",
        "ショウ",
        Sound::S {
            voiced_after_n: false,
        },
    ),
    (
        "社",
        "シャ",
        Sound::S {
            voiced_after_n: false,
        },
    ),
    (
        "種類",
        "シュルイ",
        Sound::S {
            voiced_after_n: false,
        },
    ),
    ("店舗", "テンポ", Sound::T),
    (
        "波",
        "ハ",
        Sound::H {
            after_n: 'p',
            after_four: false,
        },
    ),
    (
        "食",
        "ショク",
        Sound::S {
            voiced_after_n: false,
        },
    ),
    (
        "食分",
        "ショクブン",
        Sound::S {
            voiced_after_n: false,
        },
    ),
    (
        "世紀",
        "セイキ",
        Sound::S {
            voiced_after_n: false,
        },
    ),
    (
        "戦",
        "セン",
        Sound::S {
            voiced_after_n: false,
        },
    ),
    (
        "色",
        "ショク",
        Sound::S {
            voiced_after_n: false,
        },
    ),
    (
        "室",
        "シツ",
        Sound::S {
            voiced_after_n: false,
        },
    ),
    (
        "セット",
        "セット",
        Sound::S {
            voiced_after_n: false,
        },
    ),
    (
        "センチ",
        "センチ",
        Sound::S {
            voiced_after_n: false,
        },
    ),
    ("頭", "トウ", Sound::T),
    ("通", "ツウ", Sound::T),
    ("着", "チャク", Sound::T),
    ("丁", "チョウ", Sound::T),
    ("点", "テン", Sound::T),
    ("滴", "テキ", Sound::T),
    ("等", "トウ", Sound::T),
    ("対", "ツイ", Sound::T),
    ("棟", "トウ", Sound::T),
    ("艇", "テイ", Sound::T),
    ("店", "テン", Sound::T),
    ("トン", "トン", Sound::T),
    ("ページ", "ページ", Sound::P),
    ("パーセント", "パーセント", Sound::P),
    ("ポイント", "ポイント", Sound::P),
    ("パック", "パック", Sound::P),
    ("ピース", "ピース", Sound::P),
    ("ペア", "ペア", Sound::P),
    ("ポンド", "ポンド", Sound::P),
];

/// The first kana of `kana` moved from one row to another (ホン → ボン).
fn shift(kana: &str, from: &str, to: &str) -> String {
    let mut characters = kana.chars();
    let Some(first) = characters.next() else {
        return String::new();
    };
    match from.chars().position(|character| character == first) {
        Some(index) => to.chars().nth(index).map_or_else(
            || kana.to_string(),
            |shifted| format!("{shifted}{}", characters.as_str()),
        ),
        None => kana.to_string(),
    }
}

const H_ROW: &str = "ハヒフヘホ";
const B_ROW: &str = "バビブベボ";
const P_ROW: &str = "パピプペポ";
const K_ROW: &str = "カキクケコ";
const G_ROW: &str = "ガギグゲゴ";
const S_ROW: &str = "サシスセソ";
const Z_ROW: &str = "ザジズゼゾ";

/// A number before a counter: its value when known, how it ends, and whether it is written in kanji
/// (a kanji number's own reading changes too: いっ, はっ, よ; Arabic digits have no reading).
struct Number {
    value: Option<u64>,
    ending: Ending,
    kanji: bool,
}

fn number(token: &Token) -> Option<Number> {
    if !is_number(token) {
        return None;
    }
    if token.surface_form == "何" {
        return Some(Number {
            value: None,
            ending: Ending::Question,
            kanji: true,
        });
    }
    if let Some(value) = kanji_number(&token.surface_form).or_else(|| {
        (token.basic_form != token.surface_form && token.word_id >= 0)
            .then(|| kanji_number(&token.basic_form))
            .flatten()
    }) {
        return Some(Number {
            value: Some(value),
            ending: ending_of(value),
            kanji: true,
        });
    }
    let (value, last) = arabic_number(&token.surface_form)?;
    let ending = value.map_or(
        if last == 0 {
            Ending::Zero
        } else {
            Ending::Digit(last)
        },
        ending_of,
    );
    Some(Number {
        value,
        ending,
        kanji: false,
    })
}

/// What happens to a kanji number's own reading before a counter.
#[derive(Debug, PartialEq, Eq)]
enum NumberChange {
    /// A reading of its own: 一人 ヒト・リ, 三日 ミッ・カ, 二十歳 ハタ・チ.
    Whole(&'static str),
    /// Its last digit read another way: 四人 よ, 四月 し, 九時 く, 七時 しち.
    LastDigit(&'static str),
    /// Its last mora made っ: いっ, ろっ, はっ, じゅっ, ひゃっ.
    Geminate,
}

struct Counted {
    number: Option<NumberChange>,
    counter: String,
}

/// The readings of a number and the counter after it, when the pair reads other than its parts.
/// `date`: the counter follows a month (四月一日). `fraction`: の and a number follow (三分の一).
fn counted(number: &Number, counter: &str, date: bool, fraction: bool) -> Option<Counted> {
    let digit = |wanted: u64| number.ending == Ending::Digit(wanted);
    let exact = |wanted: u64| number.value == Some(wanted);
    let pair = |change: Option<NumberChange>, counter: &str| {
        Some(Counted {
            number: change,
            counter: counter.to_string(),
        })
    };
    match counter {
        // Native stems apply inside sentences too. Keep larger numbers
        // regular (十一箱 is じゅういちはこ, never じゅうひとはこ).
        _ if NATIVE.iter().any(|(unit, _)| *unit == counter) && (exact(1) || exact(2)) => {
            let unit = NATIVE
                .iter()
                .find(|(unit, _)| *unit == counter)
                .map_or("", |(_, reading)| reading);
            return pair(
                Some(NumberChange::Whole(if exact(1) {
                    "ヒト"
                } else {
                    "フタ"
                })),
                unit,
            );
        }
        "人" => {
            return if exact(1) {
                pair(Some(NumberChange::Whole("ヒト")), "リ")
            } else if exact(2) {
                pair(Some(NumberChange::Whole("フタ")), "リ")
            } else if digit(4) {
                pair(Some(NumberChange::LastDigit("ヨ")), "ニン")
            } else {
                None
            };
        }
        "日間" => {
            // A duration keeps the day counter's sound changes (三日間
            // みっかかん), but never the first-of-the-month reading.
            let mut days = counted(number, "日", false, false)?;
            days.counter.push_str("カン");
            return Some(days);
        }
        "日" => {
            const DAYS: &[(u64, &str)] = &[
                (2, "フツ"),
                (3, "ミッ"),
                (4, "ヨッ"),
                (5, "イツ"),
                (6, "ムイ"),
                (7, "ナノ"),
                (8, "ヨウ"),
                (9, "ココノ"),
                (10, "トオ"),
                (14, "ジュウヨッ"),
                (20, "ハツ"),
                (24, "ニジュウヨッ"),
            ];
            if exact(1) && date {
                return pair(Some(NumberChange::Whole("ツイ")), "タチ");
            }
            if let Some((_, prefix)) = DAYS.iter().find(|(value, _)| exact(*value)) {
                return pair(Some(NumberChange::Whole(prefix)), "カ");
            }
            let change = if digit(7) {
                Some(NumberChange::LastDigit("シチ"))
            } else if digit(9) {
                Some(NumberChange::LastDigit("ク"))
            } else {
                None
            };
            return pair(change, "ニチ");
        }
        "月" => {
            if number.ending != Ending::Question
                && !number.value.is_some_and(|value| (1..=12).contains(&value))
            {
                return None;
            }
            let change = match number.value {
                Some(4) => Some(NumberChange::LastDigit("シ")),
                Some(7) => Some(NumberChange::LastDigit("シチ")),
                Some(9) => Some(NumberChange::LastDigit("ク")),
                _ => None,
            };
            return pair(change, "ガツ");
        }
        "時" | "時間" => {
            let change = if digit(4) {
                NumberChange::LastDigit("ヨ")
            } else if digit(7) {
                NumberChange::LastDigit("シチ")
            } else if digit(9) {
                NumberChange::LastDigit("ク")
            } else {
                return None;
            };
            return pair(Some(change), if counter == "時" { "ジ" } else { "ジカン" });
        }
        "分間" => {
            let mut minutes = counted(number, "分", false, false)?;
            minutes.counter.push_str("カン");
            return Some(minutes);
        }
        "時半" => {
            let mut hour = counted(number, "時", false, false)?;
            hour.counter.push_str("ハン");
            return Some(hour);
        }
        "年" | "円" => {
            return digit(4).then(|| Counted {
                number: Some(NumberChange::LastDigit("ヨ")),
                counter: if counter == "年" { "ネン" } else { "エン" }.to_string(),
            });
        }
        "歳" | "才" if exact(20) && number.kanji => {
            return pair(Some(NumberChange::Whole("ハタ")), "チ")
        }
        "分" if fraction => return pair(None, "ブン"),
        _ => {}
    }
    let (_, plain, sound) = COUNTERS
        .iter()
        .find(|(surface, _, _)| *surface == counter)?;
    let after_n = matches!(
        number.ending,
        Ending::Digit(3) | Ending::Question | Ending::Thousand | Ending::Man
    );
    let wide = matches!(sound, Sound::H { .. } | Sound::K { .. } | Sound::P);
    let geminates = match number.ending {
        Ending::Digit(1) | Ending::Digit(8) | Ending::Ten => true,
        Ending::Digit(6) | Ending::Hundred => wide,
        _ => false,
    };
    let reading = match sound {
        Sound::H {
            after_n: voiced,
            after_four,
        } => {
            if geminates || (digit(4) && *after_four) {
                shift(plain, H_ROW, P_ROW)
            } else if after_n {
                shift(plain, H_ROW, if *voiced == 'b' { B_ROW } else { P_ROW })
            } else {
                plain.to_string()
            }
        }
        Sound::K {
            voiced_after_n: true,
        } if matches!(number.ending, Ending::Digit(3) | Ending::Question) => {
            shift(plain, K_ROW, G_ROW)
        }
        Sound::S {
            voiced_after_n: true,
        } if matches!(
            number.ending,
            Ending::Digit(3) | Ending::Question | Ending::Thousand
        ) =>
        {
            shift(plain, S_ROW, Z_ROW)
        }
        _ => plain.to_string(),
    };
    Some(Counted {
        number: geminates.then_some(NumberChange::Geminate),
        counter: reading,
    })
}

/// A kanji number's reading after `change`.
fn renumber(reading: &str, change: &NumberChange, ending: Ending) -> String {
    match change {
        NumberChange::Whole(whole) => (*whole).to_string(),
        NumberChange::Geminate => geminate(reading),
        NumberChange::LastDigit(to) => {
            let forms: &[&str] = match ending {
                Ending::Digit(4) => &["ヨン", "シ", "ヨ"],
                Ending::Digit(7) => &["ナナ", "シチ"],
                Ending::Digit(9) => &["キュウ", "ク"],
                _ => &[],
            };
            forms
                .iter()
                .find_map(|from| reading.strip_suffix(from).map(|stem| format!("{stem}{to}")))
                .unwrap_or_else(|| reading.to_string())
        }
    }
}

/// Whether the token at `index` names a month: 四月, 十二月 or 何月 as one word, or 4 / 月.
fn month(tokens: &[Token], index: usize) -> bool {
    let token = &tokens[index];
    match token.surface_form.strip_suffix('月') {
        Some("今" | "来" | "先" | "再来" | "毎" | "翌" | "先々") => true,
        Some("") => index > 0 && number(&tokens[index - 1]).is_some(),
        Some(head) => head == "何" || kanji_number(head).is_some() || arabic_number(head).is_some(),
        None => false,
    }
}

/// An isolated count also has a pronunciation as a whole. Digits have a spoken value even when
/// their token has no furigana, and native counters have bound forms (一皿 ひとさら, 二箱 ふたはこ).
fn counter_reading(
    amount: &Number,
    counter: &Token,
    counted: Option<&Counted>,
) -> Option<CounterReading> {
    let unit = counter.surface_form.as_str();
    let plain = counter.reading.as_deref()?;
    let number = match amount.ending {
        Ending::Question => "ナン".to_string(),
        _ => number_reading(amount.value?),
    };
    let (number, reading) = match unit {
        "つ" => {
            let stems = [
                "ヒト",
                "フタ",
                "ミッ",
                "ヨッ",
                "イツ",
                "ムッ",
                "ナナ",
                "ヤッ",
                "ココノ",
            ];
            let index = usize::try_from(amount.value?.checked_sub(1)?).ok()?;
            (stems.get(index)?.to_string(), "ツ")
        }
        "羽" => match amount.ending {
            Ending::Digit(3) | Ending::Question | Ending::Thousand | Ending::Man => (number, "バ"),
            Ending::Digit(6 | 8) | Ending::Ten | Ending::Hundred => (geminate(&number), "パ"),
            _ => (number, "ワ"),
        },
        "月" if counted.is_none() => return None,
        _ => match counted {
            Some(pair) => {
                let number = pair.number.as_ref().map_or(number.clone(), |change| {
                    renumber(&number, change, amount.ending)
                });
                (number, pair.counter.as_str())
            }
            None => (number, plain),
        },
    };
    Some(CounterReading {
        number,
        counter: reading.into(),
        base: plain.into(),
    })
}

/// Gives Arabic numerals without a counter their own reading.
fn read_digits(tokens: &mut [Token], index: usize) {
    let Some(Number {
        value: Some(value),
        kanji: false,
        ..
    }) = tokens.get(index).and_then(number)
    else {
        return;
    };
    let reading = number_reading(value);
    tokens[index].pronunciation = Some(reading.clone());
    tokens[index].reading = Some(reading);
}

/// Whether the number at `index` is one more than another right before it: 二三, 2、3, 5〜6.
fn one_more(tokens: &[Token], index: usize) -> bool {
    let value = |index: usize| {
        tokens
            .get(index)
            .and_then(number)
            .and_then(|number| number.value)
    };
    let between = index.checked_sub(1).map(|index| &tokens[index]);
    let first = match between.map(|t| t.surface_form.as_str()) {
        Some("、" | "," | "，" | "・" | "〜" | "～" | "-" | "ー") => index.checked_sub(2),
        _ => index.checked_sub(1),
    };
    first
        .and_then(value)
        .zip(value(index))
        .is_some_and(|(first, second)| first + 1 == second && second < 10)
}

fn counters(tokens: &mut [Token]) {
    for index in 1..tokens.len() {
        if tokens[index - 1].surface_form == "分の" {
            read_digits(tokens, index);
        }
        let counter = &tokens[index];
        let classifier = counter.pos == "名詞"
            && counter.pos_detail_1 == "接尾"
            && counter.pos_detail_2 == "助数詞";
        // IPADIC also splits 2つ and 4月, tagging the unit as an auxiliary or ordinary noun.
        let isolated = tokens.len() == 2;
        let surface = counter.surface_form.as_str();
        let native = NATIVE.iter().any(|(unit, _)| *unit == surface);
        let noun = matches!(
            surface,
            "店舗"
                | "食"
                | "食分"
                | "世紀"
                | "波"
                | "世帯"
                | "世代"
                | "種類"
                | "試合"
                | "箇所"
                | "か所"
        );
        if !classifier
            && !native
            && !noun
            && surface != "時半"
            && !(isolated && matches!(surface, "つ" | "月"))
        {
            continue;
        }
        let previous = &tokens[index - 1];
        let amount =
            if isolated && previous.surface_form == "何" && previous.pos_detail_1 == "代名詞" {
                Some(Number {
                    value: None,
                    ending: Ending::Question,
                    kanji: true,
                })
            } else {
                number(previous)
            };
        let Some(amount) = amount else {
            continue;
        };
        let date = counter.surface_form == "日"
            && index >= 2
            && (month(tokens, index - 2)
                || (index >= 3
                    && tokens[index - 2].surface_form == "の"
                    && month(tokens, index - 3)));
        // ２、３日 and 二三日: a few days, にさんにち. Three or four are さんよっか.
        let few = counter.surface_form == "日"
            && !date
            && amount.value.is_some_and(|value| value != 4)
            && one_more(tokens, index - 1);
        let fraction = tokens
            .get(index + 1)
            .is_some_and(|token| token.surface_form == "の")
            && tokens
                .get(index + 2)
                .is_some_and(|token| number(token).is_some());
        let pair = if few {
            Some(Counted {
                number: None,
                counter: "ニチ".into(),
            })
        } else {
            counted(&amount, &counter.surface_form, date, fraction)
        };
        if few {
            // The 2 in 2、3日 has no counter of its own.
            read_digits(tokens, index - 2);
            read_digits(tokens, index.saturating_sub(3));
        }
        let counter = &tokens[index];
        let whole = counter_reading(&amount, counter, pair.as_ref());
        if let Some(whole) = whole.as_ref().filter(|_| !amount.kanji) {
            // The renderer keeps Arabic numerals intact. Give them their part of the whole reading, so
            // the 1 in 4月1日 is つい, the 2 in 2人 is ふた and the 10 in 10分 is じゅっ.
            tokens[index - 1].pronunciation = Some(whole.number.clone());
            tokens[index - 1].reading = Some(whole.number.clone());
        }
        if isolated {
            tokens[index].counter_reading = whole;
        }
        if !is_number(&tokens[index - 1]) {
            continue;
        }
        let Some(Counted {
            number: change,
            counter: reading,
        }) = pair
        else {
            continue;
        };
        if let Some(change) = change.filter(|_| amount.kanji) {
            let previous = &mut tokens[index - 1];
            if let Some(current) = previous.reading.as_deref() {
                let updated = renumber(current, &change, amount.ending);
                previous.pronunciation = Some(updated.clone());
                previous.reading = Some(updated);
            }
        }
        let counter = &mut tokens[index];
        counter.pronunciation = Some(reading.clone());
        counter.reading = Some(reading);
    }
}

// ---- words the context decides ---------------------------------------------------------------------

/// Nouns that count like counters after 何 (何文字 なんもじ, 何種類 なんしゅるい).
const COUNTING_NOUNS: &[&str] = &[
    "文字", "種類", "時間", "週間", "日間", "年間", "年生", "番目", "曜日", "回目", "人目", "日目",
    "年目", "倍", "割", "歳", "才", "名", "秒", "円", "度", "点", "番", "位", "台", "冊", "枚",
    "個", "本", "杯", "階", "件", "回", "人", "日", "年", "月", "時", "分",
];

// 方 can politely refer to a person. Require a demonstrative or an
// invitation aimed at people, and keep directions and comparisons as ほう.
fn person_reference(tokens: &[Token], index: usize) -> bool {
    let Some(previous) = tokens[..index].last() else {
        return false;
    };
    let next = tokens
        .get(index + 1)
        .map_or("", |t| t.surface_form.as_str());
    let after = tokens.get(index + 2).map_or("", |t| t.basic_form.as_str());
    let before = tokens[..index]
        .iter()
        .rev()
        .nth(1)
        .map_or("", |t| t.surface_form.as_str());
    match previous.surface_form.as_str() {
        "どの" if matches!(next, "です" | "でしょ" | "だ") => true,
        "の" if before == "名" && index >= 3 && is_number(&tokens[index - 3]) => true,
        "の" if matches!(before, "お待ち" | "お持ち" | "お急ぎ") => true,
        "この" | "その" | "あの" | "どの" => match next {
            "は" | "も" | "と" | "を" => true,
            "に" => matches!(
                after,
                "聞く" | "会う" | "頼む" | "渡す" | "尋ねる" | "話す" | "伝える"
            ),
            "が" => {
                matches!(
                    after,
                    "どなた" | "誰" | "先生" | "担当" | "社長" | "いらっしゃる"
                ) || (matches!(after, "今日" | "本日" | "明日" | "今回" | "今度")
                    && tokens
                        .get(index + 3)
                        .is_some_and(|t| t.surface_form == "の")
                    && tokens.get(index + 4).is_some_and(|t| {
                        matches!(
                            t.surface_form.as_str(),
                            "先生" | "講師" | "担当" | "司会" | "ゲスト"
                        )
                    }))
                    || (matches!(after, "私" | "お")
                        && tokens.get(index + 3).is_some_and(|t| {
                            matches!(
                                t.surface_form.as_str(),
                                "の" | "医者" | "客様" | "客" | "父" | "母"
                            )
                        }))
            }
            "の" => matches!(after, "お" | "名前" | "話" | "声" | "家" | "こと"),
            _ => false,
        },
        "の" if matches!(
            before,
            "希望" | "予約" | "急ぎ" | "利用" | "参加" | "持ち" | "初めて"
        ) =>
        {
            matches!(next, "は" | "を" | "に" | "も" | "へ" | "、")
        }
        "たい" if previous.pos == "助動詞" => matches!(next, "は" | "へ" | "も" | "、"),
        _ => false,
    }
}

// A bottle can be empty (から), a seat available (あく), a train
// uncrowded (すく). The surrounding particles are often identical.
fn empty_reading(tokenizer: &Tokenizer, tokens: &[Token], index: usize) -> Option<Token> {
    let token = &tokens[index];
    let subject = tokens[..index]
        .iter()
        .rev()
        .take(4)
        .find(|t| {
            ![
                "は",
                "が",
                "も",
                "を",
                "もう",
                "まだ",
                "かなり",
                "だいぶ",
                "すっかり",
                "すごく",
                "ちょっと",
                "少し",
            ]
            .contains(&t.surface_form.as_str())
        })?
        .surface_form
        .as_str();
    let onset = match subject {
        "腹" | "お腹" | "おなか" | "はら" | "小腹" | "電車" | "車内" | "バス" | "車道" | "道路"
        | "道" | "通り" | "店内" | "店" | "レジ" | "会場" | "映画館" | "新幹線" => {
            'ス'
        }
        "席" | "部屋" | "時間" | "予定" | "手" | "枠" | "座席" | "教室" | "場所" | "会議室"
        | "テーブル" | "今" | "今日" | "明日" | "明後日" | "今夜" | "来週" | "今週" | "日曜日"
        | "土曜日" | "週末" | "駐車場" | "トイレ" | "個室" | "ベッド" | "スペース" | "日程"
        | "スケジュール" | "予約" | "土日" | "平日" | "午前" | "午後" | "隣" | "穴" | "窓" => {
            'ア'
        }
        _ => return None,
    };
    if token.reading.as_ref()?.starts_with(onset) {
        return None;
    }
    tokenizer.known_token(&token.surface_form, token.word_position, |fields| {
        fields[1] == "動詞"
            && fields[7] == "空く"
            && fields[6] == token.conjugated_form
            && fields[8].starts_with(onset)
    })
}

fn empty_container(tokens: &[Token], index: usize) -> bool {
    let container = |s: &str| {
        [
            "箱",
            "瓶",
            "びん",
            "ビン",
            "缶",
            "袋",
            "財布",
            "冷蔵庫",
            "コップ",
            "グラス",
            "カップ",
            "ボトル",
            "ペットボトル",
            "皿",
            "お皿",
            "容器",
            "バケツ",
            "水筒",
            "タンク",
            "バッグ",
            "かばん",
            "鞄",
            "ポケット",
            "スーツケース",
            "フォルダ",
            "ファイル",
            "リスト",
            "配列",
            "文字列",
            "集合",
        ]
        .contains(&s)
    };
    let next = tokens
        .get(index + 1)
        .map_or("", |t| t.surface_form.as_str());
    if next == "の"
        && tokens
            .get(index + 2)
            .is_some_and(|t| container(&t.surface_form))
    {
        return true;
    }
    if !matches!(
        next,
        "" | "に" | "だ" | "です" | "で" | "だっ" | "じゃ" | "。" | "！" | "？" | "、"
    ) {
        return false;
    }
    let mut prev = tokens[..index].iter().rev().take(5).skip_while(|t| {
        matches!(
            t.surface_form.as_str(),
            "が" | "は" | "も" | "を" | "もう" | "まだ" | "すっかり"
        )
    });
    match prev.next().map(|t| t.surface_form.as_str()) {
        Some("中") => {
            prev.next().is_some_and(|t| t.surface_form == "の")
                && prev.next().is_some_and(|t| container(&t.surface_form))
        }
        Some(word) => container(word) || matches!(word, "中身" | "中味"),
        None => false,
    }
}

// 人気のない店 can mean an unpopular shop. Restrict ひとけ to
// places where the phrase normally describes an absence of people.
fn deserted_place(after: &[Token]) -> bool {
    let [particle, negative, place, ..] = after else {
        return false;
    };
    matches!(particle.surface_form.as_str(), "の" | "が")
        && matches!(negative.surface_form.as_str(), "ない" | "無い")
        && matches!(
            place.surface_form.as_str(),
            "道" | "路地"
                | "裏道"
                | "街角"
                | "通り"
                | "場所"
                | "ところ"
                | "廊下"
                | "階段"
                | "校舎"
                | "校庭"
                | "境内"
                | "夜道"
                | "山道"
                | "空き地"
                | "広場"
                | "浜辺"
                | "河原"
                | "森"
        )
}

// Use immediate collocations only. Keep the lattice choice in ambiguous
// contexts such as 角が立つ, 子供の守り and 市場で株を買う.
fn noun_reading(tokens: &[Token], index: usize) -> Option<&'static str> {
    let before = &tokens[..index];
    let after = &tokens[index + 1..];
    let prev = before.last().map_or("", |t| t.surface_form.as_str());
    let owner = if prev == "の" && index >= 2 {
        before[index - 2].surface_form.as_str()
    } else {
        ""
    };
    let next = after.first().map_or("", |t| t.surface_form.as_str());
    let second = after.get(1).map_or("", |t| t.basic_form.as_str());
    match tokens[index].surface_form.as_str() {
        "一月"
            if matches!(
                after.first().map(|t| t.basic_form.as_str()),
                Some("かかる" | "掛かる" | "経つ" | "たつ" | "過ぎる")
            ) || matches!(next, "ほど" | "以上" | "未満" | "足らず" | "ぶり")
                || (matches!(next, "ぐらい" | "くらい")
                    && matches!(second, "かかる" | "経つ" | "たつ" | "待つ"))
                || (next == "に"
                    && after.get(1).is_some_and(is_number)
                    && after
                        .get(2)
                        .is_some_and(|t| matches!(t.surface_form.as_str(), "回" | "度"))) =>
        {
            Some("ヒトツキ")
        }
        // 対決は見物だ (a spectacle) vs 試合を見物する (go to watch).
        "見物"
            if matches!(prev, "は" | "が" | "も")
                && matches!(next, "だ" | "です" | "だっ" | "でし" | "だろ") =>
        {
            Some("ミモノ")
        }
        "一味"
            if after
                .first()
                .is_some_and(|t| matches!(t.basic_form.as_str(), "違う" | "ちがう")) =>
        {
            Some("ヒトアジ")
        }
        // Product flavors use あじ even when the lattice prefers the
        // counter/suffix み. Keep compounds such as 甘味 and 一味 intact.
        "味" if matches!(
            prev,
            "何" | "なに"
                | "抹茶"
                | "紅茶"
                | "コーヒー"
                | "いちご"
                | "イチゴ"
                | "苺"
                | "ぶどう"
                | "ブドウ"
                | "メロン"
                | "りんご"
                | "リンゴ"
                | "レモン"
                | "ハニーレモン"
                | "みかん"
                | "オレンジ"
                | "もも"
                | "バナナ"
                | "マンゴー"
                | "チョコ"
                | "チョコレート"
                | "バニラ"
                | "ミルク"
                | "ミント"
                | "ヨーグルト"
                | "コーラ"
                | "ソーダ"
                | "カレー"
                | "チーズ"
                | "コンソメ"
                | "わさび"
                | "ワサビ"
                | "しょうゆ"
                | "醤油"
                | "みそ"
                | "味噌"
                | "バター"
        ) =>
        {
            Some("アジ")
        }
        "表" if (next == "に" && matches!(second, "まとめる" | "纏める" | "記載" | "入力"))
            || (next == "を" && matches!(second, "作る" | "作成" | "挿入" | "参照"))
            || (next == "の" && matches!(second, "行" | "列" | "数値" | "セル"))
            || matches!(
                owner,
                "下" | "上" | "次" | "左" | "右" | "成績" | "結果" | "集計"
            ) =>
        {
            Some("ヒョウ")
        }
        "角" if matches!(
            owner,
            "鹿" | "シカ"
                | "牛"
                | "ウシ"
                | "山羊"
                | "ヤギ"
                | "鬼"
                | "オニ"
                | "サイ"
                | "カブトムシ"
                | "トナカイ"
                | "ユニコーン"
        ) || (next == "が" && second == "生える")
            || (next == "を" && second == "生やす") =>
        {
            Some("ツノ")
        }
        "角" if matches!(owner, "三角形" | "四角形" | "多角形" | "正方形" | "長方形")
            || (next == "を" && second == "測る")
            || (next == "の" && matches!(second, "和" | "二等分線")) =>
        {
            Some("カク")
        }
        "市場"
            if matches!(next, "に" | "へ" | "で")
                && (matches!(second, "買い物" | "買物" | "仕入れる" | "仕入れ")
                    || next == "で"
                        && matches!(
                            second,
                            "魚" | "野菜"
                                | "果物"
                                | "肉"
                                | "刺身"
                                | "海鮮"
                                | "お土産"
                                | "鮮魚"
                                | "朝食"
                                | "朝ご飯"
                                | "買う"
                                | "食べる"
                        )
                    || matches!(owner, "魚" | "野菜" | "港" | "朝")
                        && matches!(second, "行く" | "寄る")) =>
        {
            Some("イチバ")
        }
        "守り"
            if prev == "と" && index >= 2 && before[index - 2].surface_form == "攻め"
                || next == "と" && after.get(1).is_some_and(|t| t.surface_form == "攻め")
                || next == "に" && matches!(second, "徹する" | "徹す" | "徹" | "入る" | "回る")
                || next == "を"
                    && matches!(second, "固める" | "崩す" | "破る" | "強化" | "強める")
                || next == "が" && matches!(second, "堅い" | "固い" | "強い" | "弱い" | "甘い") =>
        {
            Some("マモリ")
        }
        _ => None,
    }
}

// IPADIC writes both the potential of 入る and transitive 入れる with
// the same lemma. Prefer はいれる at a recognizable entrance, but keep
// いれる with an object (人を部屋に入れる) or a request to be let in.
fn can_enter(tokens: &[Token], index: usize) -> bool {
    if tokens[index].surface_form == "入れ"
        && !tokens.get(index + 1).is_some_and(|t| {
            matches!(
                t.basic_form.as_str(),
                "ない" | "ます" | "た" | "ぬ" | "そう"
            )
        })
    {
        return false;
    }
    // A short sign often omits the place. Restrict this inference to
    // sentence-initial 許可なく, preserving e.g. 薬を許可なく入れない.
    if tokens[..index]
        .last()
        .is_some_and(|t| t.surface_form == "許可なく")
        && (index == 1 || tokens[index - 2].pos == "記号")
    {
        return true;
    }
    let mut before = tokens[..index].iter().rev().skip_while(|t| {
        matches!(
            t.surface_form.as_str(),
            "まだ" | "もう" | "なかなか" | "やっと" | "許可なく"
        )
    });
    let mut particle = before.next().map(|t| t.surface_form.as_str());
    if matches!(particle, Some("は" | "も")) {
        let also = particle == Some("も");
        particle = before.next().map(|t| t.surface_form.as_str());
        if also && particle == Some("で") {
            particle = Some("でも");
        }
    }
    let place = before.next().map(|t| t.surface_form.as_str());
    let entrance = match particle {
        Some("に" | "へ") => matches!(
            place,
            Some(
                "部屋"
                    | "店"
                    | "会場"
                    | "教室"
                    | "建物"
                    | "校内"
                    | "館内"
                    | "場内"
                    | "家"
                    | "中"
                    | "温泉"
                    | "サーバー"
                    | "サーバ"
                    | "鯖"
                    | "サバ"
                    | "ロビー"
                    | "アカウント"
                    | "垢"
                    | "ルーム"
                    | "チャンネル"
                    | "グループ"
                    | "ギルド"
                    | "クラン"
                    | "チーム"
            )
        ),
        // 初心者でも入れる？ may use one or two particle tokens.
        Some("でも") => matches!(
            place,
            Some("初心者" | "誰" | "だれ" | "子供" | "子ども" | "こども" | "未成年" | "一人")
        ),
        Some("から") => matches!(
            place,
            Some("ここ" | "そこ" | "どこ" | "入口" | "入り口" | "裏口" | "正面")
        ),
        _ => false,
    };
    entrance
        && !before
            .take_while(|t| {
                !matches!(t.pos.as_str(), "記号" | "動詞" | "助動詞")
                    && t.pos_detail_1 != "接続助詞"
            })
            .any(|t| t.surface_form == "を")
}

// 辛い is normally つらい (painful). Food and flavor cues can select
// からい (spicy). A complaint such as 料理を作るのが辛い remains つらい.
fn spicy(tokens: &[Token], index: usize) -> bool {
    let food = |s: &str| {
        matches!(
            s,
            "料理"
                | "もの"
                | "物"
                | "食べ物"
                | "味"
                | "味付け"
                | "ラーメン"
                | "カレー"
                | "ソース"
                | "スープ"
                | "大根"
                | "だいこん"
                | "ダイコン"
                | "大根おろし"
                | "からし"
                | "マスタード"
                | "生姜"
                | "しょうが"
                | "ショウガ"
                | "唐がらし"
                | "担々麺"
                | "麻婆豆腐"
                | "唐辛子"
                | "キムチ"
                | "豆腐"
                | "チリ"
                | "鍋"
                | "うどん"
                | "麺"
                | "カレーライス"
                | "わさび"
                | "ワサビ"
                | "お菓子"
                | "スパイス"
        )
    };
    let taste = |s: &str| {
        matches!(
            s,
            "美味しい" | "おいしい" | "甘い" | "しょっぱい" | "酸っぱい"
        )
    };
    let tail = &tokens[index + 1..];
    if let Some(next) = tail.first() {
        // 辛いのが好き and 辛さはお好みで concern taste. Keep 辛いのは
        // 分かる and 辛さが分かる on the default reading.
        if next.surface_form == "の"
            && (tail
                .get(1)
                .is_some_and(|t| matches!(t.surface_form.as_str(), "好き" | "苦手"))
                || (tail
                    .get(1)
                    .is_some_and(|t| matches!(t.surface_form.as_str(), "が" | "は" | "も"))
                    && tail.get(2).is_some_and(|t| {
                        matches!(t.surface_form.as_str(), "好き" | "苦手" | "平気" | "得意")
                    })))
        {
            return true;
        }
        if next.surface_form == "さ" {
            let qualifier = tail[1..]
                .iter()
                .take(5)
                .map(|t| t.surface_form.as_str())
                .collect::<String>();
            let qualifier = qualifier.trim_start_matches(['が', 'は', 'を', 'も']);
            if [
                "お好み",
                "調整",
                "調節",
                "控えめ",
                "選べ",
                "選ん",
                "マイルド",
                "増し",
            ]
            .iter()
            .any(|cue| qualifier.starts_with(cue))
            {
                return true;
            }
        }
        if next.surface_form == "そう"
            && tokens[..index]
                .iter()
                .rev()
                .take(2)
                .any(|w| w.surface_form == "見た目")
        {
            return true;
        }
        if food(&next.surface_form) {
            if !matches!(next.surface_form.as_str(), "もの" | "物") {
                return true;
            }
            // 辛いものがある can describe a painful situation.
            let after = tokens.get(index + 2).map(|t| t.surface_form.as_str());
            let verb = tokens.get(index + 3).map(|t| t.basic_form.as_str());
            return matches!(after, Some("食べ" | "好き" | "苦手"))
                || matches!(
                    verb,
                    Some("食べる" | "好き" | "苦手" | "得意" | "平気" | "頼む")
                );
        }
        if matches!(
            next.surface_form.as_str(),
            "けど" | "けれど" | "けれども" | "て"
        ) && tokens.get(index + 2).is_some_and(|w| taste(&w.basic_form))
        {
            return true;
        }
    }
    let previous = tokens[..index].iter().rev().take(7).find(|w| {
        !matches!(
            w.surface_form.as_str(),
            "が" | "は"
                | "も"
                | "、"
                | "けど"
                | "とても"
                | "すごく"
                | "結構"
                | "けっこう"
                | "全然"
                | "ぜんぜん"
                | "あまり"
                | "あんまり"
                | "そんなに"
                | "意外と"
                | "かなり"
                | "めっちゃ"
                | "ちょっと"
                | "少し"
        )
    });
    // Repeated taste judgement, e.g. 辛そうだけど全然辛くない.
    if previous.is_some_and(|w| w.basic_form == "だ") {
        let mut before = tokens[..index]
            .iter()
            .rev()
            .take(7)
            .skip_while(|w| w.basic_form != "だ")
            .skip(1);
        if before.next().is_some_and(|w| w.surface_form == "そう")
            && before
                .next()
                .is_some_and(|w| w.basic_form == "辛い" && w.reading.as_deref() == Some("カラ"))
        {
            return true;
        }
    }
    previous.is_some_and(|w| {
        (food(&w.surface_form) && !matches!(w.surface_form.as_str(), "もの" | "物"))
            || taste(&w.basic_form)
    })
}

// この店、朝何時に開く？ and 窓がもう開いてる use あく. Only look through
// short time expressions and adverbs. Stop at any other object or predicate.
fn opens_by_itself(tokens: &[Token], index: usize) -> bool {
    for i in (index.saturating_sub(9)..index).rev() {
        let t = &tokens[i];
        if t.word_id < 0 {
            return false;
        }
        match t.surface_form.as_str() {
            "が" | "は" | "も" | "、" if i > 0 => {
                return matches!(
                    tokens[i - 1].surface_form.as_str(),
                    "ドア"
                        | "扉"
                        | "窓"
                        | "蓋"
                        | "ふた"
                        | "フタ"
                        | "戸"
                        | "箱"
                        | "穴"
                        | "上"
                        | "下"
                        | "店"
                        | "お店"
                        | "鍵"
                        | "チャック"
                        | "ファスナー"
                        | "改札"
                        | "門"
                );
            }
            "もう" | "まだ" | "すぐ" | "やっと" | "いつ" | "何時" | "何" | "時" | "分" | "半"
            | "朝" | "昼" | "夜" | "午前" | "午後" | "から" | "に" | "ごろ" | "頃" => {
                ()
            }
            _ if is_number(t) => (),
            _ => return false,
        }
    }
    false
}

// The continuative stem 降り can be ふり (rain falling) or おり
// (getting off). Only replace it before a shared ending. In particular,
// 降りて and 降りた cannot come from 降る, even on a rainy day.
fn falling_weather(tokens: &[Token], index: usize) -> bool {
    if !tokens.get(index + 1).is_some_and(|next| {
        next.word_id >= 0
            && matches!(
                next.basic_form.as_str(),
                "ます"
                    | "そう"
                    | "やすい"
                    | "にくい"
                    | "すぎる"
                    | "始める"
                    | "出す"
                    | "だす"
                    | "続ける"
                    | "止む"
                    | "やむ"
            )
    }) {
        return false;
    }
    for word in tokens[..index].iter().rev().take(6) {
        if word.word_id < 0 {
            return false;
        }
        match word.surface_form.as_str() {
            "雨" | "雪" | "大雨" | "大雪" | "小雨" | "みぞれ" | "雹" | "ひょう" | "あられ" => {
                return true
            }
            "が" | "は" | "も" | "まだ" | "もう" | "また" | "かなり" | "たくさん" | "少し"
            | "そろそろ" | "すぐ" | "今にも" | "強く" | "激しく" => (),
            _ => return false,
        }
    }
    false
}

// The lattice sometimes treats a noun following a time expression or
// adverb as a suffix. Preserve genuine compounds such as 大雨 and 出入口.
fn independent_noun(tokens: &[Token], index: usize) -> bool {
    // Nothing to be a suffix of: 車から降りろ, 「外に出せ」.
    let Some(previous) = index
        .checked_sub(1)
        .map(|before| &tokens[before])
        .filter(|before| before.surface_form.chars().any(char::is_alphanumeric))
    else {
        let word = tokens[index].surface_form.as_str();
        return word.chars().count() == 1
            && !word.is_ascii()
            && !matches!(word, "ヶ" | "つ" | "目");
    };
    let next = tokens.get(index + 1).map(|t| t.surface_form.as_str());
    match tokens[index].surface_form.as_str() {
        "雨" => {
            matches!(
                previous.surface_form.as_str(),
                "今日"
                    | "明日"
                    | "昨日"
                    | "今朝"
                    | "今夜"
                    | "一日中"
                    | "じゅう"
                    | "ずっと"
                    | "時々"
            ) && !matches!(next, Some("量" | "水"))
        }
        "国" => {
            previous.pos_detail_2 == "助数詞"
                && matches!(previous.surface_form.as_str(), "回" | "度" | "年")
                && matches!(next, Some("に" | "へ" | "から" | "を" | "で"))
        }
        "口" => {
            matches!(
                previous.surface_form.as_str(),
                "うっかり" | "つい" | "思わず" | "すぐ" | "偶然" | "あまり"
            ) && matches!(next, Some("に" | "を" | "が" | "も"))
        }
        // 今日海に行く, 毎日声を出す, ガタガタ音がする: a time or a manner, and then a noun of its own.
        "車" | "海" | "山" | "川" | "店" | "犬" | "花" | "水" | "声" | "話" | "服" | "歌"
        | "音" | "鏡" | "湯" | "船" | "城" | "心" | "薬" | "星" | "手" | "足" | "目" | "本"
        | "絵" | "字" | "肉" | "魚" | "茶" | "酒" | "米" | "家" | "外" | "罪" | "波" => {
            // 2回目 and 何日目 count. その日目が覚めた has an eye.
            let counted = index >= 2
                && (tokens[index - 2].pos_detail_1 == "数"
                    || matches!(tokens[index - 2].surface_form.as_str(), "何" | "数"));
            (matches!(previous.pos_detail_1.as_str(), "副詞可能" | "代名詞")
                || previous.pos == "副詞"
                || !(counted && tokens[index].surface_form == "目") && matches!(
                    previous.surface_form.as_str(),
                    "回" | "日" | "時" | "分" | "度" | "時間" | "日間" | "週間"
                ))
                && matches!(
                    next,
                    Some("が" | "に" | "を" | "は" | "も" | "で" | "の" | "へ")
                )
        }
        _ => false,
    }
}

/// ねえお願い calls someone. ねえよ and its like say that there is none.
fn calls_out(tokens: &[Token], index: usize) -> bool {
    let word = |token: &Token| token.surface_form.chars().any(char::is_alphanumeric);
    !index
        .checked_sub(1)
        .is_some_and(|before| word(&tokens[before]))
        && !tokens.get(index + 1).is_some_and(|next| {
            matches!(next.pos.as_str(), "助詞" | "助動詞")
                || matches!(next.surface_form.as_str(), "ん" | "の" | "わけ" | "はず")
        })
}

fn context(tokenizer: &Tokenizer, tokens: &mut [Token]) {
    let settled = tokenizer.settle_homographs(tokens);
    for index in 0..tokens.len() {
        let token = &tokens[index];
        if token.word_id < 0 || settled[index] {
            continue;
        }
        let replacement = if token.surface_form == "行っ"
            && token.pos == "動詞"
            && matches!(token.basic_form.as_str(), "行う" | "行く")
        {
            // 行った: おこなった after an object with を in the same clause, いった otherwise.
            let wanted = if has_object(tokens, index) && !along_a_way(tokens, index) {
                "行う"
            } else {
                "行く"
            };
            let form = token.conjugated_form.as_str();
            (token.basic_form != wanted)
                .then(|| {
                    tokenizer.known_token(&token.surface_form, token.word_position, |fields| {
                        fields[1] == "動詞" && fields[7] == wanted && fields[6] == form
                    })
                })
                .flatten()
        } else if token.surface_form == "割る"
            && token.pos == "動詞"
            && token.reading.as_deref() == Some("ワレル")
        {
            // In 割ると… IPADIC can select a ワレル entry even though
            // the potential or intransitive spelling would include れ.
            tokenizer.known_token("割る", token.word_position, |f| {
                f[1] == "動詞" && f[7] == "割る" && f[8] == "ワル"
            })
        } else if token.basic_form == "預ける"
            && token.pos == "動詞"
            && token
                .reading
                .as_deref()
                .is_some_and(|r| r.starts_with("アヅケ"))
        {
            // Modern spelling of あずける. Keep the ending and the
            // pronunciation IPADIC already supplies.
            let mut deposit = token.clone();
            if let Some(reading) = deposit.reading.as_mut() {
                reading.replace_range("ア".len().."アヅ".len(), "ズ");
            }
            Some(deposit)
        } else if matches!(token.surface_form.as_str(), "ねえ" | "ねぇ" | "ねー")
            && token.pos == "形容詞"
            && calls_out(tokens, index)
        {
            tokenizer.known_token(&token.surface_form, token.word_position, |fields| {
                fields[1] == "感動詞"
            })
        } else if token.pos_detail_1 == "接尾" && independent_noun(tokens, index) {
            tokenizer.known_token(&token.surface_form, token.word_position, |fields| {
                fields[1] == "名詞" && fields[2] == "一般"
            })
        } else if let Some(headword) = token.surface_form.strip_suffix('と').filter(|headword| {
            token.pos == "副詞" && tokenizer.is_headword_without(&token.surface_form, headword)
        }) {
            // IPADIC writes the optional と into adverbs (延々と, ずらりと) whose headword in the
            // dictionary has none. Keep the kana on screen.
            let mut adverb = token.clone();
            adverb.basic_form = headword.into();
            Some(adverb)
        } else if token.basic_form == "汚す" && token.pos == "動詞" {
            // Physical dirt (よごす) vs a damaged reputation (けがす).
            let object = tokens[..index].iter().rev().take(5).find(|t| {
                !matches!(
                    t.surface_form.as_str(),
                    "を" | "は" | "も" | "また" | "すぐ" | "ちょっと"
                )
            });
            let stem = if object.is_some_and(|t| {
                matches!(
                    t.surface_form.as_str(),
                    "名" | "名誉"
                        | "名声"
                        | "誇り"
                        | "尊厳"
                        | "歴史"
                        | "伝統"
                        | "神聖"
                        | "聖地"
                        | "墓"
                )
            }) {
                "ケガ"
            } else {
                "ヨゴ"
            };
            tokenizer.known_token(&token.surface_form, token.word_position, |fields| {
                fields[7] == "汚す"
                    && fields[6] == token.conjugated_form
                    && fields[8].starts_with(stem)
            })
        } else if token.basic_form == "脅かす" && token.pos == "動詞" {
            // Everyday surprise / scare vs. a threat to safety or livelihood.
            let previous = index
                .checked_sub(1)
                .map(|i| tokens[i].surface_form.as_str());
            let scare = previous == Some("を")
                && index >= 2
                && matches!(
                    tokens[index - 2].surface_form.as_str(),
                    "弟" | "妹"
                        | "友達"
                        | "友だち"
                        | "子供"
                        | "子ども"
                        | "私"
                        | "僕"
                        | "俺"
                        | "犬"
                        | "猫"
                )
                || matches!(previous, Some("急に" | "いきなり" | "びっくり"))
                || token.surface_form == "脅かさ"
                    && tokens
                        .get(index + 1)
                        .is_some_and(|t| t.basic_form == "ない")
                    && tokens
                        .get(index + 2)
                        .is_some_and(|t| t.surface_form == "で");
            tokenizer.known_token(&token.surface_form, token.word_position, |fields| {
                fields[7] == "脅かす"
                    && fields[6] == token.conjugated_form
                    && fields[8].starts_with(if scare { "オド" } else { "オビヤ" })
            })
        } else if token.surface_form == "降り"
            && token.basic_form == "降りる"
            && falling_weather(tokens, index)
        {
            tokenizer.known_token("降り", token.word_position, |fields| {
                fields[7] == "降る" && fields[6] == "連用形" && fields[8] == "フリ"
            })
        } else if token.basic_form == "開く"
            && token.pos == "動詞"
            && opens_by_itself(tokens, index)
        {
            // A door or lid being open normally takes あく. Leave transitive
            // 地図を開く, 口を開く and unfolding flowers with their own analysis.
            tokenizer.known_token(&token.surface_form, token.word_position, |fields| {
                fields[7] == "開く"
                    && fields[6] == token.conjugated_form
                    && fields[8].starts_with('ア')
            })
        } else if token.basic_form == "入れる" && token.pos == "動詞" && can_enter(tokens, index)
        {
            tokenizer
                .known_token(&token.surface_form, token.word_position, |fields| {
                    fields[7] == "入れる"
                        && fields[6] == token.conjugated_form
                        && fields[8].starts_with("ハイレ")
                })
                .map(|mut potential| {
                    potential.basic_form = "入る".into();
                    potential
                })
        } else if token.pos_detail_2 == "人名"
            && token.pos_detail_3 == "名"
            && token.surface_form.chars().count() == 1
            && !index
                .checked_sub(1)
                .is_some_and(|before| tokens[before].pos_detail_1 == "固有名詞")
            && tokens.get(index + 1).is_none_or(|next| {
                matches!(
                    next.pos.as_str(),
                    "助詞" | "助動詞" | "記号" | "動詞" | "形容詞" | "副詞"
                )
            })
        {
            // 本の章, 空遠く幸住む: a word of its own, not the name Akira or Miyuki.
            tokenizer.known_token(&token.surface_form, token.word_position, |fields| {
                fields[1] == "名詞"
                    && matches!(fields[2], "一般" | "サ変接続" | "形容動詞語幹" | "副詞可能")
            })
        } else if token.surface_form == "来る"
            && token.pos == "連体詞"
            && !tokens.get(index + 1).is_some_and(is_number)
        {
            // 来る10日 is きたる, and 来るタイミング is くる.
            tokenizer.known_token("来る", token.word_position, |fields| {
                fields[1] == "動詞" && fields[8] == "クル"
            })
        } else if token.surface_form == "来ら"
            && token.basic_form == "来る"
            && tokens
                .get(index + 1)
                .is_some_and(|w| w.word_id >= 0 && w.basic_form == "れる")
        {
            // The literary きたる often wins the lattice for 来ら / れる.
            // Use the modern こられる while retaining the surface boundary.
            let mut modern = token.clone();
            modern.reading = Some("コラ".into());
            modern.pronunciation = modern.reading.clone();
            modern.conjugated_type = "カ変・来ル".into();
            Some(modern)
        } else if token.basic_form == "辛い" && token.pos == "形容詞" && spicy(tokens, index) {
            tokenizer.known_token(&token.surface_form, token.word_position, |fields| {
                fields[7] == "辛い"
                    && fields[6] == token.conjugated_form
                    && fields[8].starts_with("カラ")
            })
        } else if token.surface_form == "ていう" && token.pos == "助詞" {
            // The reduced quotative as in 何ていう is filed under っていう.
            let mut reduced = token.clone();
            reduced.basic_form = "っていう".into();
            Some(reduced)
        } else if token.pos == "名詞"
            && matches!(
                token.surface_form.as_str(),
                "お幸せ" | "お誘い" | "お待ち" | "お答え"
            )
            && tokens.get(index + 1).is_none_or(|t| {
                matches!(t.pos.as_str(), "助詞" | "記号" | "感動詞" | "助動詞")
                    || t.basic_form == "願う"
                    || (t.surface_form == "し"
                        && tokens
                            .get(index + 2)
                            .is_some_and(|t| t.basic_form == "かねる"))
            })
        {
            // Keep the spoken お and point to the unprefixed nominal
            // entry. Requests such as お待ちください still compose below.
            let mut plain = token.clone();
            plain.basic_form = token.surface_form.trim_start_matches('お').into();
            Some(plain)
        } else if token.surface_form == "人気"
            && token.pos == "名詞"
            && deserted_place(&tokens[index + 1..])
        {
            tokenizer.known_token("人気", token.word_position, |fields| {
                fields[1] == "名詞" && fields[8] == "ヒトケ"
            })
        } else if (token.pos == "名詞"
            && matches!(
                token.surface_form.as_str(),
                "角" | "市場" | "表" | "味" | "一味" | "見物" | "一月"
            ))
            || token.surface_form == "守り"
        {
            noun_reading(tokens, index).and_then(|reading| {
                if matches!(token.surface_form.as_str(), "見物" | "一月") {
                    // Use the ordinary noun for みもの and ひとつき.
                    let mut noun = token.clone();
                    noun.pos_detail_1 = "一般".into();
                    noun.reading = Some(reading.into());
                    noun.pronunciation = noun.reading.clone();
                    return Some(noun);
                }
                // IPADIC lacks these general-noun readings. JMdict also has
                // まもり (defense) and ひとあじ (a distinctive quality).
                let supply_reading = matches!(token.surface_form.as_str(), "守り" | "一味");
                let mut noun =
                    tokenizer.known_token(&token.surface_form, token.word_position, |fields| {
                        fields[1] == "名詞"
                            && fields[2] == "一般"
                            && (supply_reading || fields[8] == reading)
                    })?;
                if supply_reading {
                    noun.reading = Some(reading.into());
                    noun.pronunciation = noun.reading.clone();
                }
                Some(noun)
            })
        } else if token.basic_form == "解ける"
            && token.pos == "動詞"
            && tokens[..index]
                .iter()
                .rev()
                .find(|t| {
                    !matches!(
                        t.surface_form.as_str(),
                        "が" | "は" | "も" | "すぐ" | "また"
                    )
                })
                .is_some_and(|t| {
                    matches!(
                        t.surface_form.as_str(),
                        "紐" | "ひも"
                            | "ヒモ"
                            | "靴紐"
                            | "靴ひも"
                            | "結び目"
                            | "リボン"
                            | "帯"
                            | "縄"
                    )
                })
        {
            tokenizer.known_token(&token.surface_form, token.word_position, |fields| {
                fields[7] == "解ける"
                    && fields[6] == token.conjugated_form
                    && fields[8].starts_with("ホドケ")
            })
        } else if token.basic_form == "空く" && token.pos == "動詞" {
            empty_reading(tokenizer, tokens, index)
        } else if token.surface_form == "空"
            && token.pos == "名詞"
            && empty_container(tokens, index)
        {
            tokenizer.known_token("空", token.word_position, |fields| {
                fields[1] == "名詞" && fields[8] == "カラ"
            })
        } else if token.surface_form == "推し"
            && token.basic_form == "推す"
            && !(index > 0 && tokens[index - 1].surface_form == "を")
            && tokens.get(index + 1).is_none_or(|next| {
                next.pos == "記号"
                    || matches!(
                        next.surface_form.as_str(),
                        "の" | "は"
                            | "が"
                            | "と"
                            | "も"
                            | "に"
                            | "を"
                            | "で"
                            | "へ"
                            | "だ"
                            | "です"
                            | "って"
                            | "から"
                            | "まで"
                            | "じゃ"
                            | "なら"
                            | "活"
                            | "ポイント"
                            | "カラー"
                            | "二"
                            | "一"
                    )
            })
        {
            // IPADIC predates the fandom noun 推し. Preserve the verb in
            // 推してる, 推します and in clauses such as 彼を推し、….
            let mut noun = token.clone();
            noun.pos = "名詞".into();
            noun.pos_detail_1 = "一般".into();
            noun.conjugated_type = "*".into();
            noun.conjugated_form = "*".into();
            noun.basic_form = noun.surface_form.clone();
            Some(noun)
        } else if token.surface_form == "かも"
            && token.pos == "名詞"
            && index >= 2
            && tokens[index - 1].surface_form == "の"
            && matches!(
                tokens[index - 2].surface_form.as_str(),
                "私" | "わたし" | "僕" | "ぼく" | "俺" | "おれ" | "君" | "あなた" | "彼" | "彼女"
            )
            && tokens.get(index + 1).is_none_or(|next| {
                next.pos == "記号" || matches!(next.surface_form.as_str(), "ね" | "よ" | "な")
            })
        {
            // それ、私のかも。expresses uncertainty. A noun in 池のかも
            // (the ducks on the pond) or 私のかもが… keeps its own entry.
            tokenizer.known_token("かも", token.word_position, |fields| {
                fields[1] == "助詞" && fields[2] == "副助詞"
            })
        } else if token.surface_form == "二名"
            && token.pos_detail_1 == "固有名詞"
            && tokens
                .get(index + 1)
                .is_some_and(|t| t.surface_form == "駅")
        {
            // JR Shikoku's 二名駅 (G43, Futana) has its own reading.
            tokenizer.known_token("二名", token.word_position, |f| {
                f[1] == "名詞" && f[2] == "固有名詞" && f[8] == "フタナ"
            })
        } else if token.surface_form == "行"
            && token.pos_detail_2 == "助数詞"
            && index > 0
            && (tokens.len() == 2 || lines_of_text(&tokens[..index - 1], &tokens[index + 1..]))
        {
            tokenizer.known_token("行", token.word_position, |f| {
                f[1] == "名詞" && f[2] == "接尾" && f[3] == "助数詞" && f[8] == "ギョウ"
            })
        } else if token.surface_form == "名"
            && token.pos == "名詞"
            && index > 0
            && tokens[index - 1].surface_form == "何"
            && tokens
                .get(index + 1)
                .is_some_and(|t| t.surface_form == "様")
        {
            tokenizer.known_token("名", token.word_position, |f| {
                f[1] == "名詞" && f[2] == "接尾" && f[3] == "助数詞" && f[8] == "メイ"
            })
        } else if token.surface_form == "忘れ"
            && token.pos == "名詞"
            && index > 0
            && matches!(
                tokens[index - 1].surface_form.as_str(),
                "ミュート" | "予約" | "録画" | "充電" | "保存" | "入力"
            )
        {
            let mut omission = token.clone();
            omission.basic_form = "忘れる".into();
            Some(omission)
        } else if token.surface_form == "方"
            && token.pos == "名詞"
            && person_reference(tokens, index)
        {
            tokenizer.known_token("方", token.word_position, |fields| {
                fields[1] == "名詞" && fields[2] != "接尾" && fields[8] == "カタ"
            })
        } else if token.surface_form == "何"
            && token.pos == "名詞"
            && token.pos_detail_1 == "代名詞"
            && token.reading.as_deref() == Some("ナニ")
        {
            // 何の, 何と, 何だ, 何です, 何て, and 何 before a counting noun read なん.
            let nan = tokens.get(index + 1).is_some_and(|next| {
                (matches!(next.pos.as_str(), "助詞" | "助動詞")
                    && matches!(
                        next.surface_form.as_str(),
                        "の" | "と" | "だ" | "です" | "て" | "ていう" | "でしょ" | "だろ"
                    ))
                    || (next.pos == "名詞"
                        && (next.pos_detail_2 == "助数詞"
                            || COUNTING_NOUNS.contains(&next.surface_form.as_str())))
            });
            nan.then(|| {
                tokenizer.known_token("何", token.word_position, |fields| {
                    fields[1] == "名詞" && fields[2] == "代名詞" && fields[8] == "ナン"
                })
            })
            .flatten()
        } else if token.pos == "名詞"
            && token.pos_detail_1 == "固有名詞"
            && token.pos_detail_2 == "地域"
            && token.pos_detail_3 == "国"
            && token.surface_form.chars().count() == 1
        {
            // 米から: a one-kanji country abbreviation standing alone is the plain noun (こめ); in 日米
            // or 米大統領 it stays the country.
            let alone_before =
                index == 0 || !matches!(tokens[index - 1].pos.as_str(), "名詞" | "接頭詞");
            let alone_after = tokens
                .get(index + 1)
                .is_none_or(|next| matches!(next.pos.as_str(), "助詞" | "助動詞" | "記号"));
            (alone_before && alone_after)
                .then(|| {
                    tokenizer.known_token(&token.surface_form, token.word_position, |fields| {
                        fields[1] == "名詞" && fields[2] == "一般"
                    })
                })
                .flatten()
        } else {
            None
        };
        if let Some(replacement) = replacement {
            tokens[index] = replacement;
        }
    }
}

/// 歩道を行ったり来たり, 左の道を行って: to go along something, which also takes を.
fn along_a_way(tokens: &[Token], index: usize) -> bool {
    let surface = |index: usize| tokens.get(index).map_or("", |t| t.surface_form.as_str());
    (surface(index + 1) == "たり" && surface(index + 2).starts_with('来'))
        || (index >= 2
            && surface(index - 1) == "を"
            && matches!(
                surface(index - 2),
                "道" | "歩道"
                    | "通り"
                    | "坂"
                    | "山道"
                    | "夜道"
                    | "橋"
                    | "線路"
                    | "海"
                    | "空"
                    | "先"
                    | "前"
                    | "上"
                    | "下"
                    | "左"
                    | "右"
                    | "真ん中"
                    | "端"
                    | "中"
                    | "街"
                    | "町"
            ))
}

/// Whether the clause before `index` has an object marked with を (no verb, adjective, auxiliary,
/// conjunctive particle or punctuation in between) and no destination に or へ right before the verb.
fn has_object(tokens: &[Token], index: usize) -> bool {
    if index > 0
        && tokens[index - 1].pos == "助詞"
        && matches!(tokens[index - 1].surface_form.as_str(), "に" | "へ")
    {
        return false;
    }
    for token in tokens[..index].iter().rev() {
        if token.pos == "助詞" && token.surface_form == "を" {
            return true;
        }
        if matches!(token.pos.as_str(), "動詞" | "形容詞" | "助動詞" | "記号")
            || token.pos_detail_1 == "接続助詞"
        {
            return false;
        }
    }
    false
}

impl Tokenizer {
    /// Whether the dictionary lists `short` and not `long`.
    fn is_headword_without(&self, long: &str, short: &str) -> bool {
        self.lemmas.get(long).is_none() && self.lemmas.get(short).is_some()
    }

    /// The dictionary's cheapest entry for `surface` that `accept` takes (its features split on
    /// commas: surface, part of speech, three details, conjugation type and form, base, reading,
    /// pronunciation), as a token at `position`.
    pub(super) fn known_token(
        &self,
        surface: &str,
        position: usize,
        accept: impl Fn(&[&str]) -> bool,
    ) -> Option<Token> {
        let mut best: Option<(i16, u32)> = None;
        for entry in self.dictionary.word(surface) {
            let details = self.dictionary.details(entry.index);
            let Some(reading) = &details.reading else {
                continue;
            };
            let mut fields = vec![surface];
            fields.extend(details.context.split(','));
            fields.extend([details.base.as_deref().unwrap_or(surface), reading]);
            fields.extend(details.pronunciation.as_deref());
            if fields.len() > 8
                && accept(&fields)
                && best.is_none_or(|(lowest, _)| entry.cost < lowest)
            {
                best = Some((entry.cost, entry.index));
            }
        }
        best.map(|(_, id)| {
            let node = Node {
                id,
                kind: Kind::Known,
                same_end: super::NO_NODE,
                end: 0,
                right: 0,
                cost: 0,
                previous: 0,
            };
            self.format(&node, surface, position)
        })
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn mixed_digit_groups_use_the_same_keys_as_kanji_numbers() {
        for (text, key, value) in [
            ("１００万", "百万", 1_000_000),
            ("3億5000万", "三億五千万", 350_000_000),
            ("2,000万", "二千万", 20_000_000),
            ("1万2001", "一万二千一", 12_001),
            ("2万3千", "二万三千", 23_000),
        ] {
            assert_eq!(
                mixed_numeral(text),
                Some((key.to_string(), value)),
                "{text}"
            );
        }
        for text in [
            "2026",
            "万一",
            "1.5万",
            "1,00万",
            "2万3億",
            "1万万",
            "010万",
            "1万20000",
            "3:50",
            "10百",
        ] {
            assert_eq!(mixed_numeral(text), None, "{text}");
        }
    }

    #[test]
    fn good_and_say_are_told_apart_by_what_follows() {
        let said = |next: Option<(&str, &str, &str)>| {
            let token = |surface: &str, pos: &str, base: &str| Token {
                word_id: 1,
                word_type: "KNOWN".into(),
                word_position: 1,
                surface_form: surface.into(),
                pos: pos.into(),
                pos_detail_1: "*".into(),
                pos_detail_2: "*".into(),
                pos_detail_3: "*".into(),
                conjugated_type: "*".into(),
                conjugated_form: "*".into(),
                basic_form: base.into(),
                reading: None,
                pronunciation: None,
                counter_reading: None,
            };
            let mut tokens = vec![token("いい", "動詞", "いう")];
            tokens.extend(next.map(|(surface, pos, base)| token(surface, pos, base)));
            good_or_said(&mut tokens);
            tokens[0].basic_form.clone()
        };
        assert_eq!(said(None), "いい");
        assert_eq!(said(Some(("ね", "助詞", "ね"))), "いい");
        assert_eq!(said(Some(("です", "助動詞", "です"))), "いい");
        assert_eq!(said(Some(("ます", "助動詞", "ます"))), "いう");
        assert_eq!(said(Some(("ながら", "助詞", "ながら"))), "いう");
        assert_eq!(said(Some(("たい", "助動詞", "たい"))), "いう");
    }

    #[test]
    fn numbers_in_kanji_have_values_and_readings() {
        for (text, value, reading) in [
            ("二十", 20, "ニジュウ"),
            ("三百", 300, "サンビャク"),
            ("六百", 600, "ロッピャク"),
            ("八千", 8000, "ハッセン"),
            ("三千五百", 3500, "サンゼンゴヒャク"),
            ("二千二十六", 2026, "ニセンニジュウロク"),
            ("二〇二六", 2026, "ニセンニジュウロク"),
            ("十六", 16, "ジュウロク"),
            ("一万", 10_000, "イチマン"),
            ("十万", 100_000, "ジュウマン"),
            ("一兆", 1_000_000_000_000, "イッチョウ"),
        ] {
            assert_eq!(kanji_number(text), Some(value), "{text}");
            assert_eq!(number_reading(value), reading, "{text}");
        }
        for list in ["一二", "五六", "十十", "百十百", "万一", "億"] {
            assert_eq!(kanji_number(list), None, "{list}");
        }
    }

    fn read(number: &str, counter: &str, date: bool) -> String {
        let (parsed, reading) = match kanji_number(number) {
            Some(value) => (
                Number {
                    value: Some(value),
                    ending: ending_of(value),
                    kanji: true,
                },
                number_reading(value),
            ),
            None => (
                Number {
                    value: None,
                    ending: Ending::Question,
                    kanji: true,
                },
                "ナン".to_string(),
            ),
        };
        match counted(&parsed, counter, date, false) {
            Some(Counted {
                number: change,
                counter,
            }) => {
                let numeral = change.map_or_else(
                    || reading.clone(),
                    |change| renumber(&reading, &change, parsed.ending),
                );
                format!("{numeral}{counter}")
            }
            None => format!("{reading}={counter}"),
        }
    }

    #[test]
    fn counters_change_by_how_the_number_ends() {
        for (number, counter, expected) in [
            ("一", "本", "イッポン"),
            ("二", "本", "ニホン"),
            ("三", "本", "サンボン"),
            ("四", "本", "ヨンホン"),
            ("六", "本", "ロッポン"),
            ("八", "本", "ハッポン"),
            ("十", "本", "ジュッポン"),
            ("百", "本", "ヒャッポン"),
            ("三百", "本", "サンビャッポン"),
            ("千", "本", "センボン"),
            ("一万", "本", "イチマンボン"),
            ("何", "本", "ナンボン"),
            ("三", "分", "サンプン"),
            ("四", "分", "ヨンプン"),
            ("五", "分", "ゴフン"),
            ("一", "個", "イッコ"),
            ("六", "個", "ロッコ"),
            ("十", "個", "ジュッコ"),
            ("三", "階", "サンガイ"),
            ("何", "階", "ナンガイ"),
            ("三", "回", "サンカイ"),
            ("一", "回戦", "イッカイセン"),
            ("一", "か月", "イッカゲツ"),
            ("一", "冊", "イッサツ"),
            ("六", "冊", "ロクサツ"),
            ("三", "足", "サンゾク"),
            ("一", "点", "イッテン"),
            ("十", "ページ", "ジュッページ"),
            ("一", "人", "ヒトリ"),
            ("二", "人", "フタリ"),
            ("一", "口", "ヒトクチ"),
            ("二", "口", "フタクチ"),
            ("一", "皿", "ヒトサラ"),
            ("二", "箱", "フタハコ"),
            ("一", "袋", "ヒトフクロ"),
            ("二", "切れ", "フタキレ"),
            ("一", "束", "ヒトタバ"),
            ("一", "粒", "ヒトツブ"),
            ("十一", "箱", "ジュウイチ=箱"),
            ("四", "人", "ヨニン"),
            ("十一", "人", "ジュウイチ=人"),
            ("三", "日", "ミッカ"),
            ("十", "日", "トオカ"),
            ("二十", "日", "ハツカ"),
            ("十七", "日", "ジュウシチニチ"),
            ("一", "日", "イチニチ"),
            ("四", "月", "シガツ"),
            ("九", "時", "クジ"),
            ("四", "年", "ヨネン"),
            ("二十", "歳", "ハタチ"),
            ("一", "歳", "イッサイ"),
            ("八", "歳", "ハッサイ"),
        ] {
            assert_eq!(read(number, counter, false), expected, "{number}{counter}");
        }
        assert_eq!(read("一", "日", true), "ツイタチ");
    }

    #[test]
    fn counters_after_digits_change_only_the_counter() {
        let number = number(&Token {
            word_id: -1,
            word_type: "UNKNOWN".into(),
            word_position: 1,
            surface_form: "３".into(),
            pos: "名詞".into(),
            pos_detail_1: "数".into(),
            pos_detail_2: "*".into(),
            pos_detail_3: "*".into(),
            conjugated_type: "*".into(),
            conjugated_form: "*".into(),
            basic_form: "*".into(),
            reading: None,
            pronunciation: None,
            counter_reading: None,
        })
        .unwrap();
        assert!(!number.kanji);
        assert_eq!(
            counted(&number, "本", false, false).unwrap().counter,
            "ボン"
        );
        assert_eq!(counted(&number, "分", false, true).unwrap().counter, "ブン");
    }
}
