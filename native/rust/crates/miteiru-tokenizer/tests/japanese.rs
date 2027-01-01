use miteiru_tokenizer::japanese::{suffix, DictionaryWord, Tokenizer};
use miteiru_tokenizer::lexicon::{ExtraWord, WordSource};
use std::path::PathBuf;

/// The installed IPADIC, or None where there is no language pack to test with.
fn ipadic() -> Option<Tokenizer> {
    let directory = std::env::var_os("MITEIRU_IPADIC_DIR")
        .map(PathBuf::from)
        .unwrap_or_else(|| {
            PathBuf::from(env!("CARGO_MANIFEST_DIR"))
                .join("../../../../renderer/public/language-assets/japanese/dict")
        });
    if !directory.is_dir() {
        eprintln!(
            "IPADIC integration test needs the Japanese language assets or MITEIRU_IPADIC_DIR"
        );
        return None;
    }
    Some(Tokenizer::from_directory(&directory).unwrap())
}

#[test]
fn a_snapshot_of_ipadic_gives_the_same_tokens() {
    let Some(mut tokenizer) = ipadic() else {
        return;
    };
    tokenizer.set_dictionary_words(
        [
            ("食べる", suffix::V1),
            ("する", suffix::VS),
            ("くれる", suffix::V1),
            ("行く", suffix::V5KS),
            ("すごい", suffix::ADJI),
            ("ラグい", suffix::ADJI),
            ("開けっぱなし", suffix::NOUN | suffix::NA),
        ]
        .map(|(surface, conditions)| DictionaryWord {
            surface: surface.into(),
            reading: String::new(),
            conditions,
            noun: false,
        }),
    );
    let name = format!("miteiru-ipadic-{}.snapshot", std::process::id());
    let path = std::env::temp_dir().join(name);
    tokenizer.write_snapshot(&path).unwrap();
    let read = Tokenizer::read_snapshot(&path).unwrap();
    // SAFETY: nothing writes to the file while it is mapped.
    let mapped = unsafe { Tokenizer::open_snapshot(&path) }.unwrap();
    let lines = include_str!("../../../../../tests/fixtures/japanese-subtitles.txt").lines();
    for line in lines.chain(["窓を開けっぱなしにした", "ﾊﾟｿｺﾝが１万2000円", "𠮟る\0😊", ""])
    {
        for opened in [&mapped, &read] {
            assert_eq!(opened.tokenize(line), tokenizer.tokenize(line));
            assert_eq!(
                opened.tokenize_with_suffixes(line),
                tokenizer.tokenize_with_suffixes(line)
            );
        }
    }
    let words: Vec<_> = mapped
        .tokenize_with_suffixes("窓を開けっぱなしにした")
        .into_iter()
        .map(|token| token.surface_form)
        .collect();
    assert_eq!(words, ["窓", "を", "開けっぱなし", "に", "した"]);
    // The desktop tokenizer takes 23 MB with JMdict's lemmas. The mapped one takes next to nothing.
    assert!(tokenizer.memory_bytes() < 20_000_000);
    assert!(mapped.memory_bytes() < 20_000);
    drop(mapped);
    std::fs::remove_file(&path).unwrap();
}

#[test]
fn ipadic_contract_context_unicode_suffixes_and_live_extra_words() {
    let Some(mut tokenizer) = ipadic() else {
        return;
    };
    let tokens = tokenizer.tokenize("寿司を食べられなかった。");
    let eat = tokens
        .iter()
        .find(|token| token.surface_form == "食べ")
        .unwrap();
    assert_eq!(eat.pos, "動詞");
    assert_eq!(eat.pos_detail_1, "自立");
    assert_eq!(eat.basic_form, "食べる");
    assert_eq!(eat.reading.as_deref(), Some("タベ"));
    assert_eq!(eat.pronunciation.as_deref(), Some("タベ"));
    assert_ne!(eat.conjugated_type, "*");
    assert_ne!(eat.conjugated_form, "*");
    for text in [
        "😊😊最高！",
        "👨‍👩‍👧‍👦と旅行",
        "abc123はＯＫ",
        "ｶﾞｯﾂﾎﾟｰｽﾞ",
        "\0星詠み",
        "",
        "お新造固有語様",
    ] {
        let tokens = tokenizer.tokenize(text);
        assert_eq!(
            tokens
                .iter()
                .map(|token| token.surface_form.as_str())
                .collect::<String>(),
            text
        );
        let mut position = 1;
        for token in tokens {
            assert_eq!(token.word_position, position);
            position += token.surface_form.chars().count();
        }
    }
    let halfwidth = tokenizer.tokenize("ﾊﾟｿｺﾝ");
    for (sentence, surface, key, reading) in [
        ("登録者100万人", "100万", "百万", "ヒャクマン"),
        (
            "１万２００１本買った",
            "１万２００１",
            "一万二千一",
            "イチマンニセンイッ",
        ),
        ("賞金2,000万円", "2,000万", "二千万", "ニセンマン"),
    ] {
        let tokens = tokenizer.tokenize_with_suffixes(sentence);
        let t = tokens.iter().find(|t| t.surface_form == surface).unwrap();
        assert_eq!(t.basic_form, key, "{sentence}: {tokens:?}");
        assert_eq!(
            t.reading.as_deref(),
            Some(reading),
            "{sentence}: {tokens:?}"
        );
    }
    assert_eq!(halfwidth[0].surface_form, "ﾊﾟｿｺﾝ");
    assert_eq!(halfwidth[0].reading.as_deref(), Some("パソコン"));
    for (text, expected) in [
        ("Wi-Fiで", vec!["Wi-Fi", "で"]),
        ("USB-Cを", vec!["USB-C", "を"]),
        ("3.5秒", vec!["3.5", "秒"]),
        ("20%です", vec!["20%", "です"]),
        ("12:30に", vec!["12:30", "に"]),
        ("五百円", vec!["五百", "円"]),
        ("二〇二六年", vec!["二〇二六", "年"]),
        ("1万2000円", vec!["1万2000", "円"]),
    ] {
        assert_eq!(
            tokenizer
                .tokenize(text)
                .iter()
                .map(|token| token.surface_form.as_str())
                .collect::<Vec<_>>(),
            expected
        );
    }
    tokenizer.set_dictionary_words([DictionaryWord {
        surface: "新造複合名詞".into(),
        reading: "しんぞうふくごうめいし".into(),
        conditions: suffix::NOUN,
        noun: true,
    }]);
    assert_eq!(tokenizer.app_word_count(), 0);
    assert!(!tokenizer
        .tokenize("新造複合名詞を読む")
        .iter()
        .any(|token| token.surface_form == "新造複合名詞"));
    tokenizer.set_dictionary_words_with_app(
        [
            // IPADIC's adverb is ずらりと.
            DictionaryWord {
                surface: "ずらり".into(),
                reading: "ずらり".into(),
                conditions: 0,
                noun: false,
            },
            DictionaryWord {
                surface: "おかわり".into(),
                reading: "おかわり".into(),
                conditions: suffix::NOUN | suffix::VS,
                noun: true,
            },
            DictionaryWord {
                surface: "かわる".into(),
                reading: "かわる".into(),
                conditions: suffix::V5,
                noun: false,
            },
            DictionaryWord {
                surface: "忘れる".into(),
                reading: "わすれる".into(),
                conditions: suffix::V1,
                noun: false,
            },
            DictionaryWord {
                surface: "食べる".into(),
                reading: "たべる".into(),
                conditions: suffix::V1,
                noun: false,
            },
            DictionaryWord {
                surface: "書く".into(),
                reading: "かく".into(),
                conditions: suffix::V5,
                noun: false,
            },
            DictionaryWord {
                surface: "だろう".into(),
                reading: "だろう".into(),
                conditions: 0,
                noun: false,
            },
            DictionaryWord {
                surface: "バズる".into(),
                reading: "ばずる".into(),
                conditions: suffix::V5,
                noun: false,
            },
            DictionaryWord {
                surface: "子供".into(),
                reading: "こども".into(),
                conditions: suffix::NOUN,
                noun: true,
            },
            DictionaryWord {
                surface: "子供っぽい".into(),
                reading: "こどもっぽい".into(),
                conditions: suffix::ADJI,
                noun: false,
            },
            DictionaryWord {
                surface: "高い".into(),
                reading: "たかい".into(),
                conditions: suffix::ADJI,
                noun: false,
            },
            DictionaryWord {
                surface: "高さ".into(),
                reading: "たかさ".into(),
                conditions: suffix::NOUN,
                noun: true,
            },
            DictionaryWord {
                surface: "飲む".into(),
                reading: "のむ".into(),
                conditions: suffix::V5,
                noun: false,
            },
            DictionaryWord {
                surface: "する".into(),
                reading: "する".into(),
                conditions: suffix::VS,
                noun: false,
            },
            DictionaryWord {
                surface: "答える".into(),
                reading: "こたえる".into(),
                conditions: suffix::V1,
                noun: false,
            },
            DictionaryWord {
                surface: "すむ".into(),
                reading: "すむ".into(),
                conditions: suffix::V5,
                noun: false,
            },
            DictionaryWord {
                surface: "待つ".into(),
                reading: "まつ".into(),
                conditions: suffix::V5,
                noun: false,
            },
            DictionaryWord {
                surface: "入る".into(),
                reading: "はいる".into(),
                conditions: suffix::V5,
                noun: false,
            },
            DictionaryWord {
                surface: "来る".into(),
                reading: "くる".into(),
                conditions: suffix::VK,
                noun: false,
            },
            DictionaryWord {
                surface: "辛い".into(),
                reading: "からい".into(),
                conditions: suffix::ADJI,
                noun: false,
            },
            DictionaryWord {
                surface: "解ける".into(),
                reading: "とける".into(),
                conditions: suffix::V1,
                noun: false,
            },
            DictionaryWord {
                surface: "入れる".into(),
                reading: "いれる".into(),
                conditions: suffix::V1,
                noun: false,
            },
            DictionaryWord {
                surface: "ござる".into(),
                reading: "ござる".into(),
                conditions: 0,
                noun: false,
            },
            DictionaryWord {
                surface: "徹する".into(),
                reading: "てっする".into(),
                conditions: suffix::VS,
                noun: false,
            },
            DictionaryWord {
                surface: "回す".into(),
                reading: "まわす".into(),
                conditions: suffix::V5,
                noun: false,
            },
            DictionaryWord {
                surface: "空く".into(),
                reading: "すく".into(),
                conditions: suffix::V5,
                noun: false,
            },
            DictionaryWord {
                surface: "酔う".into(),
                reading: "よう".into(),
                conditions: suffix::V5,
                noun: false,
            },
            DictionaryWord {
                surface: "座る".into(),
                reading: "すわる".into(),
                conditions: suffix::V5,
                noun: false,
            },
            DictionaryWord {
                surface: "お座り".into(),
                reading: "おすわり".into(),
                conditions: suffix::VS | suffix::NOUN,
                noun: true,
            },
            DictionaryWord {
                surface: "話す".into(),
                reading: "はなす".into(),
                conditions: suffix::V5,
                noun: false,
            },
            DictionaryWord {
                surface: "送る".into(),
                reading: "おくる".into(),
                conditions: suffix::V5,
                noun: false,
            },
            // JMdict's お話し is a plain noun (story), not a suru noun: お話しした is still 話す.
            DictionaryWord {
                surface: "お話し".into(),
                reading: "おはなし".into(),
                conditions: suffix::NOUN,
                noun: true,
            },
            DictionaryWord {
                surface: "待たせる".into(),
                reading: "またせる".into(),
                conditions: suffix::V1,
                noun: false,
            },
            DictionaryWord {
                surface: "なさる".into(),
                reading: "なさる".into(),
                conditions: suffix::V5,
                noun: false,
            },
            DictionaryWord {
                surface: "くださる".into(),
                reading: "くださる".into(),
                conditions: suffix::V5,
                noun: false,
            },
            DictionaryWord {
                surface: "くれる".into(),
                reading: "くれる".into(),
                conditions: suffix::V1,
                noun: false,
            },
            DictionaryWord {
                surface: "ござる".into(),
                reading: "ござる".into(),
                conditions: suffix::V5,
                noun: false,
            },
            DictionaryWord {
                surface: "選ぶ".into(),
                reading: "えらぶ".into(),
                conditions: suffix::V5,
                noun: false,
            },
            DictionaryWord {
                surface: "掛ける".into(),
                reading: "かける".into(),
                conditions: suffix::V1,
                noun: false,
            },
            DictionaryWord {
                surface: "なる".into(),
                reading: "なる".into(),
                conditions: suffix::V5,
                noun: false,
            },
            DictionaryWord {
                surface: "だ".into(),
                reading: "だ".into(),
                conditions: 0,
                noun: false,
            },
            DictionaryWord {
                surface: "です".into(),
                reading: "です".into(),
                conditions: 0,
                noun: false,
            },
            DictionaryWord {
                surface: "ない".into(),
                reading: "ない".into(),
                conditions: suffix::ADJI,
                noun: false,
            },
            DictionaryWord {
                surface: "じゃない".into(),
                reading: "じゃない".into(),
                conditions: 0,
                noun: false,
            },
            DictionaryWord {
                surface: "降る".into(),
                reading: "ふる".into(),
                conditions: suffix::V5,
                noun: false,
            },
            DictionaryWord {
                surface: "降りる".into(),
                reading: "おりる".into(),
                conditions: suffix::V1,
                noun: false,
            },
            DictionaryWord {
                surface: "新造複合名詞".into(),
                reading: "しんぞうふくごうめいし".into(),
                conditions: suffix::NOUN,
                noun: true,
            },
        ],
        true,
    );
    assert!(tokenizer
        .tokenize("新造複合名詞を読む")
        .iter()
        .any(|token| token.surface_form == "新造複合名詞"));
    assert!(tokenizer
        .tokenize_with_suffixes("雨が降るだろう")
        .iter()
        .any(|token| token.surface_form == "だろう"));
    let childish = tokenizer.tokenize_with_suffixes("子供っぽかった");
    assert_eq!(childish.len(), 1);
    assert_eq!(childish[0].basic_form, "子供っぽい");
    assert_eq!(childish[0].pos, "形容詞");
    let height = tokenizer.tokenize_with_suffixes("高さ");
    assert_eq!(height[0].basic_form, "高さ");
    assert_eq!(height[0].pos, "名詞");
    for line in [
        "この話は君にしかしてないよ。",
        "仕事だけしかしてなかった。",
        "たまにしかしてない。",
    ] {
        let tokens = tokenizer.tokenize_with_suffixes(line);
        assert!(
            tokens.windows(2).any(|pair| pair[0].surface_form == "しか"
                && pair[0].pos == "助詞"
                && pair[1].basic_form == "する"
                && pair[1].surface_form.starts_with("してな")
                && pair[1].word_position == pair[0].word_position + 2),
            "{line}: {tokens:?}"
        );
    }
    for (text, expected) in [
        ("もしかしてないの？", "もしかして"),
        ("しかして彼は帰った。", "しかして"),
        ("たまには休んで。", "たまに"),
        ("たまにしか会えない。", "たまに"),
    ] {
        let tokens = tokenizer.tokenize_with_suffixes(text);
        assert_eq!(tokens[0].surface_form, expected, "{text}");
        assert_eq!(tokens[0].pos, "副詞");
    }
    for line in [
        "推し",
        "私の推しはこの子だ。",
        "推しと目が合った。",
        "推しの話で盛り上がった。",
        "推しが尊い。",
    ] {
        let tokens = tokenizer.tokenize_with_suffixes(line);
        let favorite = tokens.iter().find(|t| t.surface_form == "推し").unwrap();
        assert_eq!(favorite.basic_form, "推し", "{line}");
        assert_eq!(favorite.pos, "名詞", "{line}");
        assert_eq!(favorite.reading.as_deref(), Some("オシ"));
    }
    for (line, expected) in [
        ("ずっと推してる。", "推す"),
        ("彼を推し、選挙を戦う。", "推す"),
        ("私も推します。", "推す"),
        ("改革を推し進めた。", "推し進める"),
    ] {
        let tokens = tokenizer.tokenize_with_suffixes(line);
        assert!(
            tokens
                .iter()
                .any(|t| t.basic_form == expected && t.pos == "動詞"),
            "{line}: {tokens:?}"
        );
    }
    for (line, expected) in [
        ("それ、私のかも。", "助詞"),
        ("彼のかもね。", "助詞"),
        ("明日行くかも。", "助詞"),
        ("池のかもが泳いでいる。", "名詞"),
        ("私のかもが逃げた。", "名詞"),
    ] {
        let tokens = tokenizer.tokenize_with_suffixes(line);
        let kamo = tokens.iter().find(|t| t.surface_form == "かも").unwrap();
        assert_eq!(kamo.pos, expected, "{line}");
    }
    for (text, word, base, reading) in [
        ("中に入ろう。", "入ろう", "入る", "ハイロウ"),
        ("何名様ですか？", "名", "名", "メイ"),
        ("お腹が空いたよ。", "空いた", "空く", "スイタ"),
        ("おなか空いてる？", "空いてる", "空く", "スイテル"),
        ("腹が空く。", "空く", "空く", "スク"),
        (
            "電車がだいぶ空いてきた。",
            "空いてきた",
            "空く",
            "スイテキタ",
        ),
        ("道が空いてるね。", "空いてる", "空く", "スイテル"),
        ("席が空いた。", "空いた", "空く", "アイタ"),
        ("冷蔵庫の中が空だよ。", "空", "空", "カラ"),
        ("財布が空になる。", "空", "空", "カラ"),
        ("空の箱だけ残った。", "空", "空", "カラ"),
        ("瓶は空だった。", "空", "空", "カラ"),
        ("空の写真を撮る。", "空", "空", "ソラ"),
        ("空の色が好き。", "空", "空", "ソラ"),
        ("部屋に入れない。", "入れない", "入る", "ハイレナイ"),
        ("先生も来られる。", "来られる", "来る", "コラレル"),
        ("来られますか。", "来られます", "来る", "コラレマス"),
        ("今日は来られない。", "来られない", "来る", "コラレナイ"),
        ("辛いもの食べられる？", "辛い", "辛い", "カライ"),
        ("カレーが辛い。", "辛い", "辛い", "カライ"),
        ("辛い料理が苦手。", "辛い", "辛い", "カライ"),
        ("スープが辛かった。", "辛かった", "辛い", "カラカッタ"),
        ("辛いけどおいしい。", "辛い", "辛い", "カライ"),
        ("このカレー、けっこう辛いね。", "辛い", "辛い", "カライ"),
        (
            "おろしたての大根はちょっと辛いね。",
            "辛い",
            "辛い",
            "カライ",
        ),
        ("辛いのが好きならこれがおすすめ。", "辛い", "辛い", "カライ"),
        (
            "見た目は辛そうだけど全然辛くない。",
            "辛そう",
            "辛い",
            "カラソウ",
        ),
        (
            "見た目は辛そうだけど全然辛くない。",
            "辛くない",
            "辛い",
            "カラクナイ",
        ),
        ("辛さはお好みで調整してください。", "辛さ", "辛い", "カラサ"),
        ("一人で抱え込むのは辛いよ。", "辛い", "辛い", "ツライ"),
        ("辛いのは分かる。", "辛い", "辛い", "ツライ"),
        ("辛さが分かる。", "辛さ", "辛い", "ツラサ"),
        ("今日は辛そうな顔をしてる。", "辛そう", "辛い", "ツラソウ"),
        ("料理を作るのが辛い。", "辛い", "辛い", "ツライ"),
        ("それは辛いものがある。", "辛い", "辛い", "ツライ"),
        ("辛い思いをした。", "辛い", "辛い", "ツライ"),
        ("サーバーに入れない。", "入れない", "入る", "ハイレナイ"),
        ("鯖に入れない。", "入れない", "入る", "ハイレナイ"),
        ("サバに塩を入れた。", "入れた", "入れる", "イレタ"),
        ("ゲームの垢に入れない。", "入れない", "入る", "ハイレナイ"),
        (
            "もう中には入れません。",
            "入れません",
            "入る",
            "ハイレマセン",
        ),
        ("ここから入れる？", "入れる", "入る", "ハイレル"),
        ("初心者でも入れる？", "入れる", "入る", "ハイレル"),
        (
            "ここは子供でも入れますか。",
            "入れます",
            "入る",
            "ハイレマス",
        ),
        ("部屋にはもう入れない。", "入れない", "入る", "ハイレナイ"),
        ("チームに入れそう。", "入れそう", "入る", "ハイレソウ"),
        ("お茶でも入れる？", "入れる", "入れる", "イレル"),
        ("砂糖を誰でも入れる。", "入れる", "入れる", "イレル"),
        ("やっと部屋に入れた。", "入れた", "入る", "ハイレタ"),
        ("人を部屋に入れる。", "入れる", "入れる", "イレル"),
        (
            "部屋に入れてください。",
            "入れてください",
            "入れる",
            "イレテクダサイ",
        ),
        ("パスワードを入れない。", "入れない", "入れる", "イレナイ"),
        ("鞄に入れない。", "入れない", "入れる", "イレナイ"),
        ("口に入れた。", "入れた", "入れる", "イレタ"),
        ("ここに荷物を入れた。", "入れた", "入れる", "イレタ"),
        ("抹茶味のアイス。", "味", "味", "アジ"),
        ("何味が好き？", "味", "味", "アジ"),
        ("レモン味にした。", "味", "味", "アジ"),
        ("一味違う。", "一味", "一味", "ヒトアジ"),
        ("一味を捕まえる。", "一味", "一味", "イチミ"),
        ("甘味が強い。", "甘味", "甘味", "アマミ"),
        ("結果をこの表にまとめました。", "表", "表", "ヒョウ"),
        ("表を作る。", "表", "表", "ヒョウ"),
        ("表に出る。", "表", "表", "オモテ"),
        ("カードを表にして置く。", "表", "表", "オモテ"),
        ("靴ひもが解けてるよ。", "解けてる", "解ける", "ホドケテル"),
        ("やっと誤解が解けた。", "解けた", "解ける", "トケタ"),
        ("この問題、解ける？", "解ける", "解ける", "トケル"),
        ("あの二人の対決は見物だね。", "見物", "見物", "ミモノ"),
        ("これからが見物だ。", "見物", "見物", "ミモノ"),
        ("今日は見物に来ただけです。", "見物", "見物", "ケンブツ"),
        ("一月ぐらいかかった。", "一月", "一月", "ヒトツキ"),
        ("一月に一度。", "一月", "一月", "ヒトツキ"),
        ("一月に1回。", "一月", "一月", "ヒトツキ"),
        ("一月に来てください。", "一月", "一月", "イチガツ"),
        ("来月の一日から働きます。", "一", "一", "ツイ"),
        ("来月の一日から働きます。", "日", "日", "タチ"),
        ("一日だけ休む。", "一", "一", "イチ"),
        ("今月は一日しか休みがない。", "日", "日", "ニチ"),
        ("4月1日に行くよ。", "1", "*", "ツイ"),
        ("11月24日に行くよ。", "24", "*", "ニジュウヨッ"),
        ("服を汚す。", "汚す", "汚す", "ヨゴス"),
        ("白い服を着るとすぐ汚す。", "汚す", "汚す", "ヨゴス"),
        ("チームの名を汚すな。", "汚す", "汚す", "ケガス"),
        ("人気のない道を歩く。", "人気", "人気", "ヒトケ"),
        ("人気のない廊下で待つ。", "人気", "人気", "ヒトケ"),
        ("人気のない店だ。", "人気", "人気", "ニンキ"),
        ("この道は人気がある。", "人気", "人気", "ニンキ"),
        ("人気がない。", "人気", "人気", "ニンキ"),
        ("鹿の角が落ちていた。", "角", "角", "ツノ"),
        ("鬼の角を描いた。", "角", "角", "ツノ"),
        ("角が生えてる。", "角", "角", "ツノ"),
        ("三角形の角を測る。", "角", "角", "カク"),
        ("次の角を左に。", "角", "角", "カド"),
        ("朝の市場で魚を買う。", "市場", "市場", "イチバ"),
        ("市場へ買い物に行く。", "市場", "市場", "イチバ"),
        ("市場で株を買う。", "市場", "市場", "シジョウ"),
        ("守りに徹しよう。", "守り", "守り", "マモリ"),
        ("守りに徹しよう。", "徹しよう", "徹する", "テッシヨウ"),
        ("守りに徹した。", "守り", "守り", "マモリ"),
        ("それ、いつの話？", "いつ", "いつ", "イツ"),
        ("それ、いつの話？", "話", "話", "ハナシ"),
        ("お待ちの方、どうぞ。", "方", "方", "カタ"),
        ("二名様ですね？", "二", "二", "ニ"),
        ("二名様でお願いします。", "名", "名", "メイ"),
        ("二名駅で降りた。", "二名", "二名", "フタナ"),
        ("明日は雨が降ります。", "降ります", "降る", "フリマス"),
        ("今夜は雪が降りそうだね。", "降りそう", "降る", "フリソウ"),
        ("雨降りそう。", "降りそう", "降る", "フリソウ"),
        ("雪がまた降りました。", "降りました", "降る", "フリマシタ"),
        ("雨が降りやすい。", "降り", "降る", "フリ"),
        ("雨の中で降りた。", "降りた", "降りる", "オリタ"),
        ("次の駅で降りそうだ。", "降りそう", "降りる", "オリソウ"),
        ("大雨でもバスを降ります。", "降ります", "降りる", "オリマス"),
        ("二名様でお待ちの方", "方", "方", "カタ"),
        ("二名さんに聞いた。", "二名", "二名", "ニミョウ"),
        ("二名の方、どうぞ。", "方", "方", "カタ"),
        ("二名分です。", "分", "分", "ブン"),
        ("上から二段目", "二", "二", "ニ"),
        ("上から二段目", "段", "段", "ダン"),
        ("一行目から読んで。", "行", "行", "ギョウ"),
        ("何行で書けばいい？", "行", "行", "ギョウ"),
        ("上から二行目", "行", "行", "ギョウ"),
        ("三行でまとめて。", "行", "行", "ギョウ"),
        ("五行目の漢字", "行", "行", "ギョウ"),
        ("３行書いた。", "行", "行", "ギョウ"),
        ("一行で移動した。", "一行", "一行", "イッコウ"),
        ("五行説", "五行", "五行", "ゴギョウ"),
        ("銀行二行が合併した。", "行", "行", "コウ"),
        ("一口飲んだ。", "一", "一", "ヒト"),
        ("棚にずらりと並ぶ。", "ずらりと", "ずらり", "ズラリト"),
        ("二箱ください。", "二", "二", "フタ"),
        ("一切れ食べたい。", "一", "一", "ヒト"),
        ("二袋買ったよ。", "二", "二", "フタ"),
        ("大義名分がある。", "大義名分", "大義名分", "タイギメイブン"),
        ("ミュート忘れで声が入った。", "忘れ", "忘れる", "ワスレ"),
        ("お待ちの方、どうぞ。", "お待ち", "待ち", "オマチ"),
        ("こちらでお待ち願います。", "お待ち", "待ち", "オマチ"),
        ("お答えしかねます。", "お答え", "答え", "オコタエ"),
        ("お答えします。", "お答えします", "答える", "オコタエシマス"),
        ("仕事がすんでから。", "すんで", "すむ", "スンデ"),
        ("空気がすんでて。", "すんでて", "すむ", "スンデテ"),
        ("すんでのところで助かった。", "すんで", "すんで", "スンデ"),
        ("お幸せに！", "お幸せ", "幸せ", "オシアワセ"),
        ("お誘いありがとう。", "お誘い", "誘い", "オサソイ"),
        ("これは何ていうの？", "何", "何", "ナン"),
        ("これは何ていうの？", "ていう", "っていう", "テイウ"),
        (
            "ありがとうございました。",
            "ございました",
            "ござる",
            "ゴザイマシタ",
        ),
        ("おはようございます。", "ございます", "ござる", "ゴザイマス"),
        (
            "申し訳ございませんでした。",
            "ございませんでした",
            "ござる",
            "ゴザイマセンデシタ",
        ),
        ("机の真下にある。", "真下", "真下", "マシタ"),
        ("守りを固める。", "守り", "守り", "マモリ"),
        ("攻めと守り。", "守り", "守り", "マモリ"),
        ("子供の守り。", "守り", "守り", "モリ"),
        ("次はガチャを回そう。", "回そう", "回す", "マワソウ"),
        ("あの方はどなたですか。", "方", "方", "カタ"),
        ("その方に聞いてみます。", "方", "方", "カタ"),
        ("ご希望の方はこちらへ。", "方", "方", "カタ"),
        ("働きたい方はご連絡ください。", "方", "方", "カタ"),
        ("この方が早い。", "方", "方", "ホウ"),
        ("この方がお得です。", "方", "方", "ホウ"),
        ("この方がお医者さんです。", "方", "方", "カタ"),
        ("あの方が私の先生です。", "方", "方", "カタ"),
        ("あの方が今日の先生です。", "方", "方", "カタ"),
        ("この方が今日の予定に合う。", "方", "方", "ホウ"),
        ("南の方に行きます。", "方", "方", "ホウ"),
        ("行き方を教えて。", "方", "方", "カタ"),
        ("酔ってないって言った。", "酔ってない", "酔う", "ヨッテナイ"),
        (
            "お座りください。",
            "お座りください",
            "座る",
            "オスワリクダサイ",
        ),
        ("入ろうとした。", "入ろう", "入る", "ハイロウ"),
        (
            "少々お待ちください。",
            "お待ちください",
            "待つ",
            "オマチクダサイ",
        ),
        ("桜の下で会おう。", "桜", "桜", "サクラ"),
        ("桜の下で会おう。", "下", "下", "シタ"),
        ("桜の木", "木", "木", "キ"),
        ("将棋の駒の動き", "駒", "駒", "コマ"),
        ("山の上のキャンプ場", "山", "山", "ヤマ"),
        ("山の上の景色", "上", "上", "ウエ"),
        ("山の上ホテル", "山の上", "山の上", "ヤマノウエ"),
        ("上の台に届くよ", "台", "台", "ダイ"),
        ("また下に戻る", "下", "下", "シタ"),
        ("また上に戻る", "上", "上", "ウエ"),
        ("上の台駅", "上の台", "上の台", "ウエノダイ"),
        ("入牢する", "入牢", "入牢", "ニュウロウ"),
    ] {
        let tokens = tokenizer.tokenize_with_suffixes(text);
        let match_word = tokens.iter().find(|t| t.surface_form == word);
        assert!(match_word.is_some(), "{text}: {tokens:?}");
        let target = match_word.unwrap();
        if word == "名" {
            assert_eq!(target.pos_detail_2, "助数詞", "{text}");
        }
        assert_eq!(target.basic_form, base, "{text}");
        assert_eq!(target.reading.as_deref(), Some(reading), "{text}");
        assert_eq!(
            target.word_position,
            // 三角形の角 contains 角 inside another token before the standalone noun.
            1 + tokens
                .iter()
                .take_while(|t| t.surface_form != word)
                .map(|t| t.surface_form.chars().count())
                .sum::<usize>(),
            "{text}"
        );
        assert_eq!(
            tokens
                .iter()
                .map(|t| t.surface_form.as_str())
                .collect::<String>(),
            text
        );
    }
    for (surface, expected) in [
        ("飲んじゃおうか", vec!["飲んじゃおう", "か"]),
        ("お選びくださいませ", vec!["お選びくださいませ"]),
        ("お掛けになってください", vec!["お掛けになってください"]),
        ("お待たせして", vec!["お待たせして"]),
        // IPADIC reads お話し and お送り as one noun each; the honorific still takes the verb after.
        ("お話ししたんですね", vec!["お話しした", "ん", "です", "ね"]),
        ("昨日お送りしたもの", vec!["昨日", "お送りした", "もの"]),
        ("お話をした", vec!["お話", "を", "した"]),
        ("ございません", vec!["ございません"]),
        ("じゃなくて", vec!["じゃなくて"]),
        ("子供じゃなかった", vec!["子供", "じゃなかった"]),
        ("おかわりして", vec!["お", "かわり", "して"]),
        ("だったよ", vec!["だった", "よ"]),
        ("なさらないでください", vec!["なさらないでください"]),
        ("待ってくんない", vec!["待ってくんない"]),
    ] {
        let words = tokenizer.tokenize_with_suffixes(surface);
        assert_eq!(
            words
                .iter()
                .map(|word| word.surface_form.as_str())
                .collect::<Vec<_>>(),
            expected,
            "{surface}"
        );
        assert!(words[0].reading.is_some(), "{surface}");
    }
    for (surface, base) in [
        ("忘れちゃわない", "忘れる"),
        ("食べちゃった", "食べる"),
        ("書いとく", "書く"),
        ("食べれる", "食べる"),
        ("バズっちゃった", "バズる"),
        ("食べさせていただきます", "食べる"),
        ("お話しした", "話す"),
        ("お送りします", "送る"),
    ] {
        let tokens = tokenizer.tokenize_with_suffixes(surface);
        assert_eq!(tokens.len(), 1, "{surface}: {tokens:?}");
        assert_eq!(tokens[0].basic_form, base);
        assert!(tokens[0].reading.is_some());
    }
    assert!(!tokenizer
        .tokenize("あの新造固有語を見ている")
        .iter()
        .any(|token| token.surface_form == "新造固有語"));
    tokenizer.set_user_words(&[ExtraWord {
        surface: "新造固有語".into(),
        source: WordSource::UserManual,
    }]);
    let with_word = tokenizer.tokenize("あの新造固有語を見ている");
    assert_eq!(with_word[0].pos, "連体詞");
    assert_eq!(with_word[1].surface_form, "新造固有語");
    assert_eq!(tokenizer.tokenize("お新造固有語様")[0].pos, "接頭詞");
    assert_eq!(tokenizer.tokenize("あの")[0].pos, "フィラー");
    assert_eq!(tokenizer.tokenize("お")[0].pos, "感動詞");
    tokenizer.set_user_words(&[]);
    assert!(!tokenizer
        .tokenize("あの新造固有語を見ている")
        .iter()
        .any(|token| token.surface_form == "新造固有語"));

    let preserved = [
        "もうおつかいは終わった？",
        "すこしずつ",
        "すこやかに育つ",
        "なんですこれ",
        "クランク",
        "クランベリー",
    ]
    .map(|input| (input, tokenizer.tokenize(input)));
    tokenizer.add_spoken_words(vec![
        ("おつ".into(), "おつ".into()),
        ("おつです".into(), "おつです".into()),
        ("すこ".into(), "すこ".into()),
        ("リプ返".into(), "りぷへん".into()),
        ("クラン".into(), "くらん".into()),
        ("つえー".into(), "つえー".into()),
        ("つまんねー".into(), "つまんねー".into()),
        ("許可なく".into(), "きょかなく".into()),
        ("ブロ解".into(), "ぶろかい".into()),
    ]);
    for (input, before) in preserved {
        assert_eq!(tokenizer.tokenize(input), before);
    }
    for line in [
        "こいつつえーな",
        "こいつつよすぎ",
        "こいつつよい",
        "こいつついてくる",
        "こいつつまんねーな",
        "こいつつかえない",
        "こいつつかまえて",
    ] {
        let words = tokenizer.tokenize_with_suffixes(line);
        assert_eq!(words[0].surface_form, "こいつ", "{line}: {words:?}");
        assert_eq!(words[0].reading.as_deref(), Some("コイツ"));
        assert_eq!(words[0].basic_form, "こいつ");
        assert_eq!(words[1].word_position, 4);
        assert!(words[1].surface_form.starts_with('つ'));
    }
    for line in [
        "乞いつつ",
        "恋いつつ",
        "こいつつある",
        "こいつゆ",
        "濃いつゆ",
    ] {
        let words = tokenizer.tokenize(line);
        assert_ne!(words[0].surface_form, "こいつ", "{line}: {words:?}");
    }
    tokenizer.set_user_words(&[ExtraWord {
        surface: "こいつつよい".into(),
        source: WordSource::UserManual,
    }]);
    assert_eq!(
        tokenizer.tokenize("こいつつよい")[0].surface_form,
        "こいつつよい"
    );
    tokenizer.set_user_words(&[]);
    for (input, word) in [
        ("対戦おつ！", "おつ"),
        ("編集おつです！", "おつです"),
        ("そういうとこすこ。", "すこ"),
        ("マジですこ", "すこ"),
        ("リプ返します", "リプ返"),
        ("ブロ解されたっぽい", "ブロ解"),
        ("クランに誘われた", "クラン"),
    ] {
        let tokens = tokenizer.tokenize(input);
        assert!(tokens.iter().any(|t| t.surface_form == word), "{tokens:?}");
    }
    for (input, base, reading) in [
        ("クランにまだ入れない", "入る", "ハイレナイ"),
        ("クランに入れる", "入る", "ハイレル"),
        ("許可なく入れません", "入る", "ハイレマセン"),
        ("薬を許可なく入れない", "入れる", "イレナイ"),
        ("この部屋には許可なく入れません", "入る", "ハイレマセン"),
        ("友達をクランに入れる", "入れる", "イレル"),
        ("クランに入れて", "入れる", "イレテ"),
    ] {
        let tokens = tokenizer.tokenize_with_suffixes(input);
        let verb = tokens.last().unwrap();
        assert_eq!(verb.basic_form, base, "{input}: {tokens:?}");
        assert_eq!(verb.reading.as_deref(), Some(reading), "{input}");
    }
    tokenizer.set_user_words(&[ExtraWord {
        surface: "編集おつ".into(),
        source: WordSource::UserManual,
    }]);
    assert_eq!(
        tokenizer.tokenize("編集おつです！")[0].surface_form,
        "編集おつ"
    );
    tokenizer.set_user_words(&[]);

    // The inflected stem may have an IPADIC lemma that JMdict doesn't list.
    tokenizer.set_dictionary_words(
        [
            ("勝つ", suffix::V5),
            ("言う", suffix::V5),
            ("やる", suffix::V5),
            ("ぶつかる", suffix::V5),
            ("会う", suffix::V5),
            ("読む", suffix::V5),
            ("開く", suffix::V5),
            ("失くす", suffix::V5),
            ("淹れる", suffix::V1),
            ("癒やす", suffix::V5),
            ("癒やし", suffix::NOUN),
            ("巻き戻す", suffix::V5),
            ("聞き直す", suffix::V5),
            ("聞き逃す", suffix::V5),
            ("見間違える", suffix::V1),
            ("戦う", suffix::V5),
            ("勝ち上がる", suffix::V5),
            ("勝ち抜く", suffix::V5),
            ("割る", suffix::V5),
            ("割れる", suffix::V1),
            ("預ける", suffix::V1),
            ("脅かす", suffix::V5),
            ("書く", suffix::V5),
            ("走る", suffix::V5),
            ("行く", suffix::V5KS),
            ("切れる", suffix::V1),
            ("切る", suffix::V5),
            ("食ぶ", suffix::NOUN),
            ("停まる", suffix::V5),
            ("混ぜ合わせる", suffix::V1),
            ("接する", suffix::VS),
            ("買う", suffix::V5),
            ("鳴く", suffix::V5),
            ("ラグい", suffix::ADJI),
            ("キモい", suffix::ADJI),
            ("格好いい", suffix::ADJI),
            ("カッコいい", suffix::ADJI),
            ("かっこ良い", suffix::ADJI),
            ("格好悪い", suffix::ADJI),
            ("気持ち悪い", suffix::ADJI),
            ("キモ", suffix::NOUN),
            ("ギリギリ", suffix::NOUN),
            ("ギリギリセーフ", suffix::NOUN),
            ("セーフ", suffix::NOUN),
            ("バーストライン", suffix::NOUN),
            ("ナイス", suffix::NOUN),
            ("ニュース", suffix::NOUN),
            ("ヤバい", suffix::ADJI),
            ("エモい", suffix::ADJI),
            ("メロい", suffix::NOUN),
        ]
        .into_iter()
        .map(|(surface, conditions)| DictionaryWord {
            surface: surface.into(),
            reading: String::new(),
            conditions,
            noun: false,
        }),
    );
    tokenizer.add_spoken_words(vec![("バーストライン".into(), "ばーすとらいん".into())]);
    for (line, noun) in [
        ("ナイスって何？", "ナイス"),
        ("ニュースって見た？", "ニュース"),
    ] {
        let words = tokenizer.tokenize_with_suffixes(line);
        assert_eq!(words[0].surface_form, noun, "{words:?}");
        assert_eq!(words[1].surface_form, "って");
        assert_eq!(words[1].pos, "助詞");
        assert_eq!(words[1].word_position, noun.chars().count() + 1);
    }
    for (line, surface, base, reading) in [
        (
            "そう言わなきゃいけなかったんだよね？",
            "言わなきゃ",
            "言う",
            "イワナキャ",
        ),
        (
            "やらなきゃいけないってこと？",
            "やらなきゃ",
            "やる",
            "ヤラナキャ",
        ),
        (
            "どれくらいやらなきゃいけないかわからないからね。",
            "やらなきゃ",
            "やる",
            "ヤラナキャ",
        ),
        (
            "横薙ぎでぶつかったせいで",
            "ぶつかった",
            "ぶつかる",
            "ブツカッタ",
        ),
    ] {
        let tokens = tokenizer.tokenize_with_suffixes(line);
        let verb = tokens
            .iter()
            .find(|t| t.surface_form == surface)
            .unwrap_or_else(|| panic!("{line}: {tokens:?}"));
        assert_eq!(verb.basic_form, base);
        assert_eq!(verb.reading.as_deref(), Some(reading));
        let mut offset = 1;
        for token in &tokens {
            assert_eq!(token.word_position, offset);
            offset += token.surface_form.chars().count();
        }
        assert_eq!(
            tokens
                .iter()
                .map(|t| t.surface_form.as_str())
                .collect::<String>(),
            line
        );
    }
    for (text, base, reading) in [
        ("勝ち上がった", "勝ち上がる", "カチアガッタ"),
        ("勝ち上がれた", "勝ち上がる", "カチアガレタ"),
        ("勝ち上がらない", "勝ち上がる", "カチアガラナイ"),
        ("勝ち抜ける", "勝ち抜く", "カチヌケル"),
        ("勝ち抜けたら", "勝ち抜く", "カチヌケタラ"),
    ] {
        let tokens = tokenizer.tokenize_with_suffixes(text);
        assert_eq!(tokens.len(), 1, "{text}: {tokens:?}");
        assert_eq!(tokens[0].reading.as_deref(), Some(reading));
        assert_eq!(tokens[0].basic_form, base);
        assert_eq!(tokens[0].word_position, 1);
    }
    for text in [
        "二回戦う",
        "一回戦うの？",
        "もう1回戦おう",
        "2回戦おうか",
        "何回戦う",
    ] {
        let tokens = tokenizer.tokenize_with_suffixes(text);
        let i = tokens
            .iter()
            .position(|t| t.surface_form == "回")
            .unwrap_or_else(|| panic!("{text}: {tokens:?}"));
        assert_eq!(tokens[i + 1].basic_form, "戦う", "{text}: {tokens:?}");
        assert_eq!(tokens[i + 1].word_position, tokens[i].word_position + 1);
        assert_eq!(
            tokens
                .iter()
                .map(|t| t.surface_form.as_str())
                .collect::<String>(),
            text
        );
    }
    let win = tokenizer.tokenize_with_suffixes("明日勝ち抜ける");
    assert_eq!(win[1].basic_form, "勝ち抜く");
    assert_eq!(win[1].reading.as_deref(), Some("カチヌケル"));
    assert_eq!(win[1].pronunciation.as_deref(), Some("カチヌケル"));
    let suffix = tokenizer.tokenize_with_suffixes("休み勝ち");
    assert_eq!(suffix[1].reading.as_deref(), Some("ガチ"));
    let round = tokenizer.tokenize_with_suffixes("一回戦");
    for (sentence, word, reading) in [
        ("三日間ずっと雨だった", "三", "ミッ"),
        ("二日間で帰った", "日間", "カカン"),
        ("4日間だけ", "4", "ヨッ"),
        ("十四日間休んだ", "十四", "ジュウヨッ"),
        ("二十日間待った", "二十", "ハツ"),
        ("一日間だけ", "日間", "ニチカン"),
        ("夏に一度国に帰ります", "国", "クニ"),
        ("昨日は一日中雨だった", "雨", "アメ"),
        ("うっかり口に出しそうになった", "口", "クチ"),
        ("窓を割ると危ない", "割る", "ワル"),
        ("ガラスが割れた", "割れた", "ワレタ"),
        ("荷物を預けた", "預けた", "アズケタ"),
    ] {
        let tokens = tokenizer.tokenize_with_suffixes(sentence);
        assert!(
            tokens
                .iter()
                .any(|t| t.surface_form == word && t.reading.as_deref() == Some(reading)),
            "{sentence}: {tokens:?}"
        );
    }
    assert_eq!(round[1].surface_form, "回戦");
    assert_eq!(round[1].counter_reading.as_ref().unwrap().number, "イッ");
    for (line, word) in [("勝ち上がった", "勝ち"), ("一回戦う", "回戦")] {
        tokenizer.set_user_words(&[ExtraWord {
            surface: word.into(),
            source: WordSource::UserManual,
        }]);
        assert!(tokenizer
            .tokenize_with_suffixes(line)
            .iter()
            .any(|t| t.word_id < 0 && t.surface_form == word));
    }
    tokenizer.set_user_words(&[]);
    let line = "ギリギリバーストライン";
    let words = tokenizer.tokenize_with_suffixes(line);
    assert_eq!(words.len(), 2, "{words:?}");
    assert_eq!(words[0].surface_form, "ギリギリ");
    assert_eq!(words[1].surface_form, "バーストライン");
    assert_eq!(words[1].word_position, 5);
    assert_eq!(tokenizer.tokenize_with_suffixes("ギリギリセーフ").len(), 1);
    tokenizer.set_user_words(&[ExtraWord {
        surface: line.into(),
        source: WordSource::UserManual,
    }]);
    assert_eq!(tokenizer.tokenize_with_suffixes(line).len(), 1);
    tokenizer.set_user_words(&[]);
    for (surface, base, reading) in [
        ("勝てない", "勝つ", "カテナイ"),
        ("会えた", "会う", "アエタ"),
        ("読めなかった", "読む", "ヨメナカッタ"),
        ("書けます", "書く", "カケマス"),
        ("走れたら", "走る", "ハシレタラ"),
        ("行けない", "行く", "イケナイ"),
        ("切れた", "切れる", "キレタ"),
        ("停まった", "停まる", "トマッタ"),
        ("停まってる", "停まる", "トマッテル"),
        ("停まらない", "停まる", "トマラナイ"),
        ("混ぜ合わせた", "混ぜ合わせる", "マゼアワセタ"),
        ("混ぜ合わせる", "混ぜ合わせる", "マゼアワセル"),
        ("接した", "接する", "セッシタ"),
        ("鳴かせてみる", "鳴く", "ナカセテミル"),
        ("買わされる", "買う", "カワサレル"),
        ("読まされてる", "読む", "ヨマサレテル"),
        ("失くした", "失くす", "ナクシタ"),
        ("失くさないで", "失くす", "ナクサナイデ"),
        ("失くしちゃった", "失くす", "ナクシチャッタ"),
        ("淹れる", "淹れる", "イレル"),
        ("淹れた", "淹れる", "イレタ"),
        ("淹れました", "淹れる", "イレマシタ"),
        ("淹れてくれた", "淹れる", "イレテクレタ"),
        ("淹れよう", "淹れる", "イレヨウ"),
        ("淹れない", "淹れる", "イレナイ"),
        ("癒やす", "癒やす", "イヤス"),
        ("癒やされた", "癒やす", "イヤサレタ"),
        ("癒やされました", "癒やす", "イヤサレマシタ"),
        ("癒やして", "癒やす", "イヤシテ"),
        ("癒やしたい", "癒やす", "イヤシタイ"),
        ("癒やせる", "癒やす", "イヤセル"),
        ("巻き戻して", "巻き戻す", "マキモドシテ"),
        ("巻き戻せる", "巻き戻す", "マキモドセル"),
        ("聞き直そう", "聞き直す", "キキナオソウ"),
        ("聞き逃した", "聞き逃す", "キキノガシタ"),
        ("見間違えた", "見間違える", "ミマチガエタ"),
    ] {
        let tokens = tokenizer.tokenize_with_suffixes(surface);
        assert_eq!(tokens.len(), 1, "{surface}: {tokens:?}");
        assert_eq!(tokens[0].surface_form, surface);
        assert_eq!(tokens[0].basic_form, base, "{surface}");
        assert_eq!(tokens[0].reading.as_deref(), Some(reading));
    }
    assert_eq!(
        tokenizer.tokenize_with_suffixes("食べて")[0].basic_form,
        "食べる"
    );
    let lost = tokenizer.tokenize_with_suffixes("物を失くすから");
    assert_eq!(lost[2].surface_form, "失くす");
    assert_eq!(lost[2].word_position, 3);
    assert_eq!(lost[3].surface_form, "から");
    assert_eq!(lost[3].word_position, 6);
    let healed = tokenizer.tokenize_with_suffixes("猫に癒やされたよ");
    assert_eq!(healed[2].basic_form, "癒やす");
    assert_eq!(healed[2].pronunciation.as_deref(), Some("イヤサレタ"));
    assert_eq!(healed[3].word_position, 8);
    let rest = tokenizer.tokenize_with_suffixes("疲れを癒やそうね");
    assert_eq!(rest[2].surface_form, "癒やそう");
    assert_eq!(rest[3].surface_form, "ね");
    assert_eq!(rest[3].word_position, 8);
    assert_eq!(
        tokenizer.tokenize_with_suffixes("聞き直す")[0].pos_detail_1,
        "自立"
    );
    for text in ["聞き、直す", "巻き戻る", "聞いて逃す"] {
        let words = tokenizer.tokenize_with_suffixes(text);
        assert!(words.len() > 1, "{text}: {words:?}");
    }
    for text in ["癒やし", "癒やし。", "癒やしが欲しい", "癒やし系の声"] {
        let noun = tokenizer.tokenize_with_suffixes(text);
        assert_eq!(noun[0].basic_form, "癒やし", "{text}: {noun:?}");
        assert_eq!(noun[0].pos, "名詞");
        assert_eq!(noun[0].reading.as_deref(), Some("イヤシ"));
    }
    for (surface, text) in [("癒や", "癒やされた"), ("聞き", "聞き逃した")] {
        tokenizer.set_user_words(&[ExtraWord {
            surface: surface.into(),
            source: WordSource::UserManual,
        }]);
        let words = tokenizer.tokenize_with_suffixes(text);
        assert_eq!(words[0].surface_form, surface, "{text}: {words:?}");
        assert!(words[0].word_id < 0);
    }
    tokenizer.set_user_words(&[]);
    assert_eq!(
        tokenizer.tokenize_with_suffixes("失格")[0].surface_form,
        "失格"
    );
    for (line, surface, base, reading) in [
        ("上が開いてるほう？", "開いてる", "開く", "アイテル"),
        ("読んでるほう", "読んでる", "読む", "ヨンデル"),
        ("書いてるほう", "書いてる", "書く", "カイテル"),
    ] {
        let words = tokenizer.tokenize_with_suffixes(line);
        let i = words
            .iter()
            .position(|t| t.surface_form == surface)
            .unwrap_or_else(|| panic!("{line}: {words:?}"));
        assert_eq!(words[i].basic_form, base);
        assert_eq!(words[i].reading.as_deref(), Some(reading));
        assert_eq!(words[i + 1].surface_form, "ほう");
        assert_eq!(words[i + 1].pos, "名詞");
        assert_eq!(
            words[i + 1].word_position,
            words[i].word_position + surface.chars().count()
        );
    }
    for (line, reading) in [
        ("ドアが開く", "アク"),
        ("窓が開いた", "アイタ"),
        ("この店、朝何時に開く", "アク"),
        ("お店は何時から開きます", "アキマス"),
        ("店は会議を開く", "ヒラク"),
        ("地図を開く", "ヒラク"),
        ("花が開く", "ヒラク"),
        ("脅かさないで", "オドカサナイデ"),
        ("冗談で弟を脅かした", "オドカシタ"),
        ("住民の安全を脅かす", "オビヤカス"),
    ] {
        let words = tokenizer.tokenize_with_suffixes(line);
        assert_eq!(
            words.last().unwrap().reading.as_deref(),
            Some(reading),
            "{line}: {words:?}"
        );
    }
    tokenizer.set_user_words(&[ExtraWord {
        surface: "るほう".into(),
        source: WordSource::UserManual,
    }]);
    let custom = tokenizer.tokenize_with_suffixes("読んでるほう");
    assert_eq!(custom.last().unwrap().surface_form, "るほう");
    tokenizer.set_user_words(&[]);
    for (line, surface, base, reading, tail) in [
        ("ラグいね！", "ラグい", "ラグい", "ラグイ", "ね"),
        ("ヤバいよね。", "ヤバい", "ヤバい", "ヤバイ", "よ"),
        ("エモいわ。", "エモい", "エモい", "エモイ", "わ"),
        ("ラグいと思う", "ラグい", "ラグい", "ラグイ", "と"),
        ("ラグいって言った", "ラグい", "ラグい", "ラグイ", "って"),
        ("ヤバいかも", "ヤバい", "ヤバい", "ヤバイ", "かも"),
        ("キモくない", "キモくない", "キモい", "キモクナイ", ""),
        (
            "ラグくなかった",
            "ラグくなかった",
            "ラグい",
            "ラグクナカッタ",
            "",
        ),
        ("ラグすぎる", "ラグすぎる", "ラグい", "ラグスギル", ""),
    ] {
        let tokens = tokenizer.tokenize_with_suffixes(line);
        let word = &tokens[0];
        assert_eq!(word.surface_form, surface, "{line}: {tokens:?}");
        assert_eq!(word.basic_form, base);
        assert_eq!(word.pos, "形容詞");
        assert_eq!(word.pos_detail_1, "自立");
        assert_eq!(word.pos_detail_2, "*");
        assert_eq!(word.reading.as_deref(), Some(reading));
        if !tail.is_empty() {
            assert_eq!(tokens[1].surface_form, tail);
            assert_eq!(tokens[1].word_position, surface.chars().count() + 1);
            assert_eq!(tokens[1].pos, "助詞");
            if tail == "と" {
                assert_eq!(tokens[1].pos_detail_2, "引用");
            }
        }
    }
    let person = tokenizer.tokenize_with_suffixes("ヤバい人");
    for (line, base) in [
        ("格好よかった", "格好いい"),
        ("格好よくない", "格好いい"),
        ("カッコよかった", "カッコいい"),
        ("かっこ良かった", "かっこ良い"),
        ("格好悪い", "格好悪い"),
        ("気持ち悪くない", "気持ち悪い"),
    ] {
        let tokens = tokenizer.tokenize_with_suffixes(line);
        assert_eq!(tokens.len(), 1, "{line}: {tokens:?}");
        assert_eq!(tokens[0].surface_form, line);
        assert_eq!(tokens[0].basic_form, base);
        assert_eq!(tokens[0].pos, "形容詞");
        assert_eq!(tokens[0].word_position, 1);
    }
    tokenizer.set_user_words(&[ExtraWord {
        surface: "カッコ".into(),
        source: WordSource::UserManual,
    }]);
    let custom = tokenizer.tokenize_with_suffixes("カッコよかった");
    assert_eq!(custom[0].surface_form, "カッコ");
    tokenizer.set_user_words(&[]);
    assert_eq!(person[1].reading.as_deref(), Some("ヒト"));
    // The pack's part of speech takes precedence over an app supplement.
    tokenizer.add_missing_lemma("メロい", suffix::ADJI);
    for (line, stem) in [
        ("キモを冷やす", "キモ"),
        ("ラグいわない", "ラグ"),
        ("ラグいいね", "ラグ"),
        ("ラグいらない", "ラグ"),
        ("キモいとこ", "キモ"),
        ("メロいね", "メロ"),
    ] {
        assert_eq!(
            tokenizer.tokenize_with_suffixes(line)[0].surface_form,
            stem,
            "{line}"
        );
    }
    tokenizer.set_user_words(&[ExtraWord {
        surface: "ラグ".into(),
        source: WordSource::UserManual,
    }]);
    let custom = tokenizer.tokenize_with_suffixes("ラグいね");
    assert_eq!(custom[0].surface_form, "ラグ");
    assert!(custom[0].word_id < 0);
    tokenizer.set_user_words(&[]);
    for stem in [
        "沼",
        "事故",
        "芋",
        "バズ",
        "ミス",
        "ググ",
        "ラグ",
        "ディス",
        "パニク",
    ] {
        tokenizer.add_missing_lemma(&format!("{stem}る"), suffix::V5);
        tokenizer.add_missing_lemma(stem, suffix::NOUN);
    }
    tokenizer.add_missing_lemma("キレる", suffix::V1);
    tokenizer.add_missing_lemma("じわる", suffix::V5);
    tokenizer.add_missing_lemma("カクつく", suffix::V5);
    tokenizer.add_missing_lemma("かくつく", suffix::V5);
    for (text, base) in [
        ("つよすぎ", "つよい"),
        ("強すぎ", "強い"),
        ("強すぎた", "強い"),
        ("うますぎ", "うまい"),
    ] {
        tokenizer.add_missing_lemma(base, suffix::ADJI);
        let words = tokenizer.tokenize_with_suffixes(text);
        assert_eq!(words.len(), 1, "{text}: {words:?}");
        assert_eq!(words[0].pos, "形容詞");
        assert_eq!(words[0].basic_form, base);
        assert_eq!(words[0].surface_form, text);
    }
    for (text, base, reading) in [
        ("カクついてる", "カクつく", "カクツイテル"),
        ("カクついた", "カクつく", "カクツイタ"),
        ("かくつかない", "かくつく", "カクツカナイ"),
        ("芋ってる", "芋る", "イモッテル"),
        ("芋った", "芋る", "イモッタ"),
        ("じわった", "じわる", "ジワッタ"),
        ("じわってきた", "じわる", "ジワッテキタ"),
        ("じわってる", "じわる", "ジワッテル"),
        ("じわらない", "じわる", "ジワラナイ"),
        ("じわる", "じわる", "ジワル"),
        ("沼る", "沼る", "ヌマル"),
        ("沼った", "沼る", "ヌマッタ"),
        ("沼ってる", "沼る", "ヌマッテル"),
        ("沼りました", "沼る", "ヌマリマシタ"),
        ("沼りそう", "沼る", "ヌマリソウ"),
        ("事故った", "事故る", "ジコッタ"),
        ("ミスる", "ミスる", "ミスル"),
        ("ミスった", "ミスる", "ミスッタ"),
        ("ミスってる", "ミスる", "ミスッテル"),
        ("ミスらない", "ミスる", "ミスラナイ"),
        ("バズった", "バズる", "バズッタ"),
        ("バズっちゃった", "バズる", "バズッチャッタ"),
        ("バズりたい", "バズる", "バズリタイ"),
        ("ディスってない", "ディスる", "ディスッテナイ"),
        ("ググってみた", "ググる", "ググッテミタ"),
        ("ラグってる", "ラグる", "ラグッテル"),
        ("キレた", "キレる", "キレタ"),
        ("パニクってる", "パニクる", "パニクッテル"),
    ] {
        let tokens = tokenizer.tokenize_with_suffixes(text);
        assert_eq!(tokens.len(), 1, "{text}: {tokens:?}");
        let word = &tokens[0];
        assert_eq!(word.surface_form, text);
        assert_eq!(word.basic_form, base, "{text}");
        assert_eq!(word.reading.as_deref(), Some(reading));
        assert_eq!(word.pos, "動詞");
        assert_eq!(word.pos_detail_1, "自立");
    }
    for (text, first) in [
        ("沼って何", "沼"),
        ("芋っておいしい", "芋"),
        ("芋って言った", "芋"),
        ("今日はついてる", "今日"),
        ("昼すぎ", "昼"),
        ("じわっと汗が出た", "じわっ"),
        ("事故って怖い", "事故"),
        ("バズっていう言葉", "バズ"),
        ("ミスって言うな", "ミス"),
        ("ミスって言った", "ミス"),
        ("ミスって何", "ミス"),
        ("ミスってもいいよ", "ミスって"),
        ("事故って言った", "事故"),
        ("キレイ", "キレイ"),
        ("ミスったね", "ミスった"),
        ("ググって！", "ググって"),
    ] {
        let tokens = tokenizer.tokenize_with_suffixes(text);
        assert_eq!(tokens[0].surface_form, first, "{text}: {tokens:?}");
        if text != first {
            assert_eq!(tokens[1].word_position, 1 + first.chars().count());
        }
    }
    tokenizer.set_user_words(&[ExtraWord {
        surface: "沼".into(),
        source: WordSource::UserManual,
    }]);
    let custom = tokenizer.tokenize_with_suffixes("沼ってる");
    assert!(custom[0].word_id < 0);
    assert_eq!(custom[0].surface_form, "沼");
    tokenizer.set_user_words(&[]);
    for (line, expected) in [
        ("おーいいね", vec!["おー", "いい", "ね"]),
        ("おーいい感じ", vec!["おー", "いい", "感じ"]),
        ("おーいいじゃん", vec!["おー", "いい", "じゃん"]),
        ("おーいいよ", vec!["おー", "いい", "よ"]),
        ("おーいいかも", vec!["おー", "いい", "かも"]),
        ("おーい行くよ", vec!["おーい", "行く", "よ"]),
    ] {
        let words = tokenizer.tokenize_with_suffixes(line);
        assert_eq!(
            words
                .iter()
                .map(|w| w.surface_form.as_str())
                .collect::<Vec<_>>(),
            expected,
            "{line}"
        );
        let mut position = 1;
        for word in words {
            assert_eq!(word.word_position, position);
            position += word.surface_form.chars().count();
        }
    }
}
