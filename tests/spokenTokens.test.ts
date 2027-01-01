import "./helpers/loadSpoken";
import assert from "node:assert/strict";
import {test} from "node:test";
import ja from "../main/dictionary/spoken/ja.json";
import yue from "../main/dictionary/spoken/yue.json";
import zh from "../main/dictionary/spoken/zh.json";
import {joinCantoneseSpoken, joinJapaneseSpoken, joinMandarinSpoken} from "../main/helpers/spokenTokens";
import {formatJyutpingReading, formatPinyinReading} from "../main/handler/pinyinTones";
import {correctChineseBoundaries} from "../main/helpers/chineseBoundaries";
import {changedTones} from "../main/language/mandarinTones";
import {cantoneseUsage, cantoneseVariant, lineUsage} from "../main/language/cantoneseUsage";
import {jyutpingUnits, validJyutpingAlignment} from "../main/language/jyutpingReading";
import {getSubtitleLanguageSupport} from "../renderer/components/Subtitle/subtitleLanguageSupport";

const japanese = (origin: string) => ({origin, pos: "名詞", basicForm: origin, hiragana: "", separation: []});
const cantonese = (origin: string) => ({origin, jyutping: "", separation: []});
const surfaces = (tokens: {origin: string}[]) => tokens.map(t => t.origin);

test("Cantonese game calls keep nearby chess, travel and everyday senses distinct", () => {
  for (const [line, word, hint] of [
    ["一 打 二 嘅 殘局 交畀 佢", "殘局", "clutch round"], ["我 一 打 殘局", "殘局", "clutch round"],
    ["象棋 嘅 殘局", "殘局", "endgame"], ["打 完 ， 我 執 殘局", "殘局", "aftermath"],
    ["返台 探親", "返台", "back to Taiwan"], ["我 睇到 破防", "破防", "hit a nerve"]
  ]) {
    const tokens = line.split(" ").map(cantonese);
    assert.equal(cantoneseVariant(word, cantoneseUsage(tokens, tokens.findIndex(t => t.origin === word)))?.hint, hint, line);
  }
  assert.deepEqual(surfaces(joinCantoneseSpoken(["佢", "返", "台", "呀"].map(cantonese))), ["佢", "返台", "呀"]);
  for (const city of ["台北", "台中", "台南", "台東", "台灣"]) {
    const parts = correctChineseBoundaries([{s: "返"}, {s: "台"}, {s: city[1]}], "yue", new Map());
    assert.deepEqual(surfaces(joinCantoneseSpoken(parts.map(t => cantonese(t.s)))), ["返", city]);
  }
});

test("Cantonese predictions distinguish an opinion on a team from an instruction to look closer", () => {
  const join = (text: string) => surfaces(joinCantoneseSpoken(text.split(" ").map(cantonese)));
  assert.deepEqual(join("你 睇 好 邊個"), ["你", "睇好", "邊個"]);
  assert.deepEqual(join("我 睇 好 呢隊"), ["我", "睇好", "呢隊"]);
  assert.deepEqual(join("睇 好 耐"), ["睇", "好耐"]);
  for (const text of ["你 要 睇 好 啲", "坐低 睇 好 戲", "記得 睇 好 行李", "睇 好 件 行李"]) {
    assert.deepEqual(join(text), text.split(" "));
  }
});

test("Japanese reactions retain the original spelling and respect noun and clause boundaries", () => {
  const join = (line: string) => surfaces(joinJapaneseSpoken(line.split(" ").map(japanese)));
  assert.deepEqual(join("ワン チャン 勝てる"), ["ワンチャン", "勝てる"]);
  assert.deepEqual(join("ワン ちゃん の 耳"), ["ワンちゃん", "の", "耳"]);
  assert.deepEqual(join("配信 ある ある だ ね"), ["配信", "あるある", "だ", "ね"]);
  assert.deepEqual(join("ある ある ！"), ["あるある", "！"]);
  for (const line of ["問題 の ある ある 人", "席 が ある ある 店", "ここ に ある ある ！", "ワン チャンス"]) {
    assert.deepEqual(join(line), line.split(" "));
  }
  const mine = {...japanese("ワン"), userDictionaryId: "dog"};
  assert.equal(joinJapaneseSpoken([mine, japanese("チャン")])[0], mine);
});

test("Japanese degree words use the adjective reading without absorbing verb stems", () => {
  for (const [stem, kana] of [["軽", "かるめ"], ["甘", "あまめ"], ["柔らか", "やわらかめ"], ["遅", "おそめ"]]) {
    const tokens = [japanese(stem), japanese("め"), japanese("の")];
    const result = joinJapaneseSpoken(tokens);
    assert.deepEqual(surfaces(result), [stem + "め", "の"]);
    assert.equal(result[0].hiragana, kana);
    const custom = {...tokens[0], userDictionaryId: "mine"};
    assert.equal(joinJapaneseSpoken([custom, tokens[1]])[0], custom);
  }
  for (const word of ["強め", "弱め", "薄め", "高め", "固め", "速め", "早め"]) {
    const verb = {...japanese(word), pos: "動詞-自立", basicForm: word + "る"};
    for (const after of ["て", "、", "すぎ", "た", "つつ"]) {
      assert.equal(joinJapaneseSpoken([japanese("を"), verb, japanese(after)])[1], verb);
    }
    for (const after of ["に", "の", "じゃない", "かも"]) {
      assert.equal(joinJapaneseSpoken([verb, japanese(after)])[0].basicForm, word);
    }
  }
});

test("elongated reactions share a lesson while the subtitle and custom words stay intact", () => {
  for (const [line, key] of [["つえ え", "つえー"], ["強 ぇ", "つえー"], ["や べ ー", "やべえ"]]) {
    const tokens = line.split(" ").map(japanese);
    const result = joinJapaneseSpoken([...tokens, japanese("な")]);
    assert.deepEqual(surfaces(result), [line.replaceAll(" ", ""), "な"]);
    assert.equal(result[0].basicForm, key);
    assert.equal(result[0].hiragana, key);
    const custom = {...tokens[0], userDictionaryId: "mine"};
    assert.equal(joinJapaneseSpoken([custom, ...tokens.slice(1)])[0], custom);
  }
  const verb = {...japanese("うまっ"), basicForm: "埋まる", pos: "動詞-自立"};
  assert.equal(joinJapaneseSpoken([verb, japanese("てる")])[0], verb);
});

test("Arabic and full-width counts preserve text, read the whole word and link to the kanji note", () => {
  const number = (origin: string) => ({...japanese(origin), pos: "名詞-数", basicForm: "*"});
  for (const [digits, unit, key, kana] of [
    ["1", "つ", "一つ", "ひとつ"], ["２", "つ", "二つ", "ふたつ"], ["9", "つ", "九つ", "ここのつ"],
    ["4", "月", "四月", "しがつ"], ["07", "月", "七月", "しちがつ"], ["９", "月", "九月", "くがつ"],
    ["１０", "月", "十月", "じゅうがつ"], ["11", "月", "十一月", "じゅういちがつ"], ["12", "月", "十二月", "じゅうにがつ"]
  ]) {
    const text = digits + unit;
    for (const sequence of [[number(digits), japanese(unit)], [japanese(text)]]) {
      const result = joinJapaneseSpoken([...sequence, japanese("だけ")]);
      assert.deepEqual(surfaces(result), [text, "だけ"]);
      assert.equal(result[0].basicForm, key);
      assert.equal(result[0].hiragana, kana);
      assert.equal(result[0].separation.map(s => s.main).join(""), text);
      assert.equal(result[0].separation.map(s => s.hiragana).join(""), kana);
      assert.deepEqual(joinJapaneseSpoken(result), result);
    }
  }
  for (const sequence of [
    [number("13"), japanese("月")], [number("10"), japanese("つ")], [number("4"), japanese("月間")],
    [number("3.5"), japanese("月")], [number("0"), japanese("つ")], [number("1"), japanese("つける")],
    [{...number("1"), userDictionaryId: "mine"}, japanese("つ")],
    [number("2"), {...japanese("つ"), userDictionarySource: "manual"}],
    [number("3"), {...japanese("月"), counterReading: {number: "サン", counter: "ガツ", base: "ツキ"}}]
  ]) assert.deepEqual(joinJapaneseSpoken(sequence), sequence);
});

test("tournament counts share readings and lookup keys across numeral spellings without changing the caption", () => {
  for (const [surface, key, reading] of [
    ["ベスト8", "ベスト８", "べすとえいと"], ["ベスト４", "ベスト４", "べすとふぉー"],
    ["ベスト１6", "ベスト１６", "べすとじゅうろく"], ["ベスト1６", "ベスト１６", "べすとじゅうろく"],
    ["８強", "８強", "はちきょう"], ["四強", "４強", "よんきょう"], ["６４強", "64強", "ろくじゅうよんきょう"],
    ["３先", "3先", "さんさき"], ["三タテ", "3タテ", "さんたて"], ["3連勝", "三連勝", "さんれんしょう"],
    ["２本先取", "2本先取", "にほんせんしゅ"], ["三本先取", "3本先取", "さんぼんせんしゅ"],
    ["1回戦", "一回戦", "いっかいせん"], ["２回戦", "二回戦", "にかいせん"],
    ["有機EL", "有機ＥＬ", "ゆうきいーえる"], ["上Ｂ", "上B", "うえびー"], ["Tシャツ", "Ｔシャツ", "てぃーしゃつ"]
  ]) {
    const joined = joinJapaneseSpoken([...Array.from(surface, japanese), japanese("から")]);
    assert.deepEqual(surfaces(joined), [surface, "から"]);
    assert.equal(joined[0].basicForm, key);
    assert.equal(joined[0].hiragana, reading);
    assert.equal(joined[0].separation.map(s => s.main).join(""), surface);
    assert.equal(joined[0].separation.map(s => s.hiragana).join(""), reading);
    assert.deepEqual(joinJapaneseSpoken(joined), joined);
  }
  const round = {...japanese("回戦"), counterReading: {number: "イッ", counter: "カイセン", base: "カイセン"}};
  assert.equal(joinJapaneseSpoken([japanese("1"), round])[0].basicForm, "一回戦");
  assert.equal(joinJapaneseSpoken([japanese("一回戦")])[0].hiragana, "いっかいせん");
  for (const words of [
    [japanese("1"), {...round, userDictionaryId: "mine"}],
    [japanese("ベスト"), {...japanese("8"), userDictionarySource: "manual"}],
    [japanese("３"), japanese("時間"), japanese("強")], [japanese("三先")],
    [japanese("2"), japanese("回"), japanese("戦う")], [japanese("3"), japanese("先発")],
    [japanese("ベスト"), japanese("08")], [japanese("64"), japanese("強い")],
    [japanese("上"), japanese("Ｂ"), japanese("組")], [japanese("空"), japanese("ｎ")]
  ]) assert.deepEqual(joinJapaneseSpoken(words), words);
});

test("tournament nouns and spoken conclusions leave inflections and clause endings intact", () => {
  const join = (text: string) => surfaces(joinJapaneseSpoken(text.split(" ").map(japanese))).join(" ");
  assert.equal(join("読み 合い に 勝った"), "読み合い に 勝った");
  assert.equal(join("作文 を 読み 合い 、 感想 を 書いた"), "作文 を 読み 合い 、 感想 を 書いた");
  assert.equal(join("読み 合い まし た"), "読み 合い まし た");
  assert.equal(join("勝ち 上がり の 条件"), "勝ち上がり の 条件");
  const verb = {...japanese("勝ち上がり"), basicForm: "勝ち上がる", pos: "動詞-自立"};
  assert.equal(joinJapaneseSpoken([verb, japanese("、")])[0], verb);
  assert.equal(join("てこ と は 、 明日"), "てことは 、 明日");
  assert.equal(join("って こと は 、 休み"), "ってことは 、 休み");
  assert.equal(join("行く という こと は ない"), "行く という こと は ない");
  assert.equal(join("行く って こと は ？"), "行く って こと は ？");
});

test("kana radical names join in writing lessons without swallowing a possessive or dialect ending", () => {
  const join = (...words: string[]) => surfaces(joinJapaneseSpoken(words.map(japanese)));
  for (const [a, b] of [["やま", "へん"], ["いと", "へん"], ["め", "へん"], ["たま", "へん"], ["の", "ぶん"], ["ま", "だれ"]]) {
    assert.deepEqual(join("「", a, b, "」"), ["「", a + b, "」"]);
  }
  assert.deepEqual(join("やま", "へん", "の", "漢字"), ["やまへん", "の", "漢字"]);
  assert.deepEqual(join("私", "の", "ぶん", "は"), ["私", "の", "ぶん", "は"]);
  assert.deepEqual(join("雨", "が", "やま", "へん"), ["雨", "が", "やま", "へん"]);
  assert.deepEqual(join("まだ", "れ", "ん", "しゅう"), ["まだ", "れ", "ん", "しゅう"]);
  const custom = {...japanese("へん"), userDictionaryId: "my-entry"};
  assert.equal(joinJapaneseSpoken([japanese("「"), japanese("め"), custom, japanese("」")])[2], custom);
});

test("Japanese chuckles and freshly brewed drinks keep adjacent ordinary words intact", () => {
  const join = (...words: string[]) => surfaces(joinJapaneseSpoken(words.map(japanese)));
  assert.deepEqual(join("え", "へ", "へ", "、"), ["えへへ", "、"]);
  assert.deepEqual(join("「", "へ", "へっ", "」"), ["「", "へへっ", "」"]);
  assert.deepEqual(join("駅", "へ", "へ", "ん", "な"), ["駅", "へ", "へ", "ん", "な"]);
  assert.deepEqual(join("入れ", "たて", "の", "コーヒー"), ["入れたて", "の", "コーヒー"]);
  assert.deepEqual(join("いれた", "て", "の", "お茶"), ["いれたて", "の", "お茶"]);
  assert.deepEqual(join("入れた", "て", "ぶくろ"), ["入れた", "て", "ぶくろ"]);
  assert.deepEqual(join("ムカ", "つく", "なあ"), ["ムカつく", "なあ"]);
});

test("likes are clickable without taking a sentence-final ね from a compliment", () => {
  const join = (...words: string[]) => surfaces(joinJapaneseSpoken(words.map(japanese)));
  assert.deepEqual(join("いい", "ね", "を", "押して"), ["いいね", "を", "押して"]);
  assert.deepEqual(join("天気", "いい", "ね"), ["天気", "いい", "ね"]);
  assert.deepEqual(join("いい", "ね", "、", "それ"), ["いい", "ね", "、", "それ"]);
  assert.deepEqual(join("何", "ていう", "か"), ["何", "ていう", "か"]);
});

test("gaming and social terms keep their own boundary before a verb or a particle", () => {
  const join = (...words: string[]) => surfaces(joinJapaneseSpoken(words.map(japanese)));
  assert.deepEqual(join("ブロ", "解", "されたっぽい"), ["ブロ解", "されたっぽい"]);
  assert.deepEqual(join("クラン", "戦", "は"), ["クラン戦", "は"]);
  assert.deepEqual(join("クラン", "メンバー", "に"), ["クランメンバー", "に"]);
  assert.deepEqual(join("クランベリー", "味"), ["クランベリー", "味"]);
  assert.deepEqual(join("クランク", "を"), ["クランク", "を"]);
});

test("荒らし is a troll in chat and keeps its verb analysis in 畑を荒らし", () => {
  const verb = {...japanese("荒らし"), basicForm: "荒らす", hiragana: "あらし", pos: "動詞-自立"};
  for (const line of [[japanese("畑"), japanese("を"), verb, japanese("、")], [verb, japanese("に"), japanese("来た")]]) {
    assert.deepEqual(joinJapaneseSpoken(line), line);
  }
  assert.equal(joinJapaneseSpoken([verb, japanese("を"), japanese("通報")])[0].basicForm, "荒らし");
});

test("Japanese chat sign-offs respect kana continuations, polite endings and personal entries", () => {
  const join = (...words: string[]) => surfaces(joinJapaneseSpoken(words.map(japanese)));
  assert.deepEqual(join("編集", "お", "つ", "！"), ["編集", "おつ", "！"]);
  assert.deepEqual(join("お", "つ", "きあい"), ["お", "つ", "きあい"]);
  assert.deepEqual(join("お", "つ", "かい"), ["おつかい"]);
  assert.deepEqual(join("おつかれ", "さま", "でした"), ["おつかれさま", "でした"]);
  assert.deepEqual(join("お疲れ様", "でした"), ["お疲れ様", "でした"]);
  assert.deepEqual(join("それ", "な", "！"), ["それな", "！"]);
  assert.deepEqual(join("それ", "な", "ん", "だ"), ["それ", "な", "ん", "だ"]);
  assert.deepEqual(join("それ", "な", "の", "？"), ["それ", "な", "の", "？"]);
  assert.deepEqual(join("寝", "落ち", "した"), ["寝落ち", "した"]);
  assert.deepEqual(join("寝", "落ち", "通話"), ["寝落ち通話"]);
  assert.deepEqual(join("既", "読", "スルー"), ["既読スルー"]);
  assert.deepEqual(join("既", "読", "無視"), ["既読無視"]);
  const personal = {...japanese("寝"), userDictionarySource: "custom"};
  assert.deepEqual(joinJapaneseSpoken([personal, japanese("落ち")]), [personal, japanese("落ち")]);
  const mine = {...japanese("おつ"), userDictionaryId: "personal"};
  assert.deepEqual(joinJapaneseSpoken([mine, japanese("です")]), [mine, japanese("です")]);
});

test("each spoken spelling has a unique key, a usable example, a short hint and a complete reading", () => {
  for (const rows of [ja, yue]) {
    assert.equal(new Set(rows.map(r => r.surface)).size, rows.length);
    for (const row of rows) {
      const {surface, reading, meaning, hint, example} = row;
      assert.ok(surface && surface.trim() === surface && example.includes(surface), surface);
      assert.ok(meaning.trim() && hint.trim() && hint.length <= Math.min(24, 7 * surface.length), surface);
      if (rows === ja) {
        assert.match(reading, /^[ぁ-ゖー]+$/, surface);
        const tokens = joinJapaneseSpoken(Array.from(surface, japanese));
        assert.deepEqual(surfaces(tokens), [surface]);
        assert.equal(tokens[0].hiragana, reading, surface);
      } else {
        assert.match(reading, /^[a-z]+[1-6]( [a-z]+[1-6])*$/, surface);
        assert.ok(validJyutpingAlignment(surface, reading), surface);
        if ("additionalReading" in row && row.additionalReading ||
            "senseKeywords" in row && row.senseKeywords && !("joinWhenSplit" in row && row.joinWhenSplit)) {
          const native = Array.from(surface, cantonese);
          assert.deepEqual(joinCantoneseSpoken(native), native);
          continue;
        }
        if (Array.from(surface).length === 1) continue;
        const tokens = joinCantoneseSpoken(jyutpingUnits(surface).map(cantonese));
        assert.deepEqual(surfaces(tokens), [surface]);
        assert.equal(tokens[0].jyutping, reading, surface);
        assert.equal(tokens[0].separation.map(s => s.main).join(""), surface);
      }
    }
  }
});

const mandarin = (origin: string) => ({origin, separation: Array.from(origin, main => ({main, pinyin: main}))});

test("Hong Kong loans keep one ruby for each Latin run, preserve spelling and leave English clauses alone", () => {
  const support = getSubtitleLanguageSupport("yue");
  for (const type of ["num", "symbol"]) {
    const reading = (s: string) => formatJyutpingReading(s, type);
    const line = joinCantoneseSpoken(["我", "OT", "完", "先", "cap", "圖", "畀", "你"].map(cantonese), type);
    assert.equal(surfaces(line).join(""), "我OT完先cap圖畀你");
    assert.deepEqual(line[1].separation, [{main: "OT", jyutping: [reading("ou1"), reading("ti1")].join(" ")}]);
    assert.deepEqual(line[4].separation, [{main: "cap", jyutping: reading("kep1")}, {main: "圖", jyutping: reading("tou4")}]);
    assert.equal(support.lookup(line[1], line, 1)?.target, "OT");
    const email = joinCantoneseSpoken(["封", "email", "呢"].map(cantonese), type)[1];
    assert.deepEqual(email.separation, [{main: "email", jyutping: [reading("ji1"), reading("meu1")].join(" ")}]);
  }
  for (const text of ["please send this", "please check email", "我 ca p 圖", "我 cap ture", "我 @ mon", "我 Mon day"]) {
    const raw = text.split(" ").map(cantonese);
    assert.deepEqual(joinCantoneseSpoken(raw), raw, text);
  }
  const sentence = ["do", " ", "you", " ", "like", " ", "it"].map(cantonese);
  assert.equal(support.lookup(sentence[4], sentence, 4), null);
  const mine = {...cantonese("cap"), userDictionarySource: "personal", jyutping: "mine"};
  const mixed = [cantonese("我"), mine, cantonese("圖")];
  assert.deepEqual(joinCantoneseSpoken(mixed), mixed);
  assert.ok(!validJyutpingAlignment("cap圖", "kep1"));
  assert.ok(!validJyutpingAlignment("OT", "ou1 ti1 aa1"));
  assert.ok(!validJyutpingAlignment("cap張cap", "kep1 zoeng1 kep1"));
  assert.ok(!validJyutpingAlignment("芒貼", "mon1 tip7"));
});

test("Cantonese mixed-script captions accept common capitalization without losing spelling or overriding personal tokens", () => {
  for (const [left, right, reading] of [
    ["爆", "Seed", "baau3 sit1"], ["爆", "SEED", "baau3 sit1"], ["CAP", "圖", "kep1 tou4"],
    ["爛", "Gag", "laan6 gek1"], ["ok", "啦", "ou1 kei1 laa1"], ["反", "CUP", "faan2 kap1"]
  ]) {
    const tokens = [cantonese(left), cantonese(right)];
    const [word] = joinCantoneseSpoken(tokens);
    assert.equal(word.origin, left + right);
    assert.equal(word.jyutping, reading);
    assert.deepEqual(word.separation.map(p => p.main), [left, right]);
    const mine = [tokens[0], {...tokens[1], userDictionaryId: "mine"}];
    assert.deepEqual(joinCantoneseSpoken(mine), mine);
  }
  for (const line of ["爆 sEEd", "@ CAP 圖", "爆 SEED 2", "WE CAP IT", "爛 G ag"]) {
    const tokens = line.split(" ").map(cantonese);
    assert.deepEqual(joinCantoneseSpoken(tokens), tokens);
  }
});

test("spoken 爭 distinguishes a shortage, near miss, debt and competition", () => {
  for (const [line, hint] of [
    ["我哋 仲 爭 少少", "short"], ["爭 少少 就 入 喇", "nearly"], ["爭 啲 跌 親", "nearly"],
    ["我 爭 你 十 蚊", "owe"], ["兩 個 人 爭 一 張 飛", "vie for"]
  ]) {
    const tokens = joinCantoneseSpoken(line.split(" ").map(cantonese));
    const index = tokens.findIndex(t => t.origin === "爭");
    assert.equal(tokens[index].jyutping, "zaang1", line);
    assert.equal(cantoneseVariant("爭", cantoneseUsage(tokens, index))?.hint, hint, line);
  }
  for (const line of ["仲 爭 一 分", "連追 三 分"]) {
    const tokens = line.split(" ").map(cantonese);
    assert.equal(cantoneseUsage(tokens, tokens.length - 1), "score");
  }
  const personal = {...cantonese("爭"), userDictionaryId: "mine", jyutping: "zang1"};
  assert.equal(joinCantoneseSpoken([personal, cantonese("少少")])[0].jyutping, "zang1");
});

test("loanwords trigger the surrounding Cantonese grammar and keep other senses available", () => {
  for (const [line, word, hint, reading] of [
    ["我 個 芒 爆 咗", "芒", "screen", "mon1"], ["麥 芒 好 尖", "芒", "awn", "mong4"],
    ["幫 我 mon 住 個 價", "mon", "monitor", "mon1"], ["幫 我 mon 住 個 價", "住", "keep"],
    ["行 到 隻 腳 起泡", "起泡", "blister", "hei2 pok1"], ["張 mon 貼 起泡", "起泡", "form bubbles", "hei2 pou5"],
    ["件 衫 勾 住 咗", "勾", "snag"], ["隻 腳 起咗 個 水泡", "水泡", "blister", "seoi2 pok1"],
    ["攬住 個 水泡 游水", "水泡", "swim ring", "seoi2 pou5"], ["我 今晚 要 OT", "要", "have to"],
    ["你 好 chur", "好", "very"], ["我 check 吓", "吓", "a bit", "haa5"],
    ["幫 我 check 下 個 價", "下", "a bit", "haa5"], ["畀 個 like", "like", "like", "lai1"],
    ["今晚 開 live", "開", "start"], ["今日 唔使 開 cam", "開", "turn on"]
  ]) {
    const tokens = joinCantoneseSpoken(line.split(" ").map(cantonese));
    const index = tokens.findIndex(t => t.origin === word);
    assert.equal(cantoneseVariant(word, cantoneseUsage(tokens, index))?.hint, hint, line);
    if (reading) assert.equal(tokens[index].jyutping, reading, line);
  }
  const fruit = [cantonese("個"), cantonese("芒果")];
  assert.deepEqual(joinCantoneseSpoken(fruit), fruit);
  assert.equal(cantoneseUsage([cantonese("個"), cantonese("芒"), cantonese("果")], 1), undefined);
});

test("bodily expressions allow a measure word, while skin, surface marks and figurative urges stay distinct", () => {
  for (const [line, word, hint, reading] of [
    ["打 咗 個 大 喊 露", "打", "give…"], ["佢 打 緊 思 噎", "思噎", undefined, "si1 ik1"],
    ["打 乞 嗤", "打乞嗤", undefined, "daa2 hat1 ci1"], ["我 打 咗 三 個 乞 嗤", "打", "give…"],
    ["打 咗 個 冷 顫", "冷顫", undefined, "laang5 zin3"], ["尋日 打 咗 場 波", "打", "play"],
    ["畀 蚊 咬 到 隻 手 痕", "痕", "itchy", "han4"], ["一時 手 痕", "手痕", undefined, "sau2 han4"],
    ["張 枱 有 條 痕", "痕", "mark", "han2"], ["皮膚 好 痕", "好", "very"],
    ["隻 腳 痕 到 我 瞓 唔 着", "到", "so…that", "dou3"], ["凍 到 打冷震", "到", "so…that", "dou3"],
    ["頭痛 到 朝早", "到", "until", "dou3"], ["我 口 痕 想 食 嘢", "口痕", "peckish", "hau2 han4"],
    ["我 口 痕 講 多 咗", "口痕", "can't shut up", "hau2 han4"]
  ]) {
    const tokens = joinCantoneseSpoken(line.split(" ").map(cantonese));
    const index = tokens.findIndex(t => t.origin === word);
    assert.ok(index >= 0, line);
    assert.equal(cantoneseVariant(word!, cantoneseUsage(tokens, index))?.hint, hint, line);
    if (reading) assert.equal(tokens[index].jyutping, reading, line);
  }
});

test("a mahjong set, birds, permission and accuracy depend on their surroundings", () => {
  const read = (line: string, target: string) => {
    const tokens = joinCantoneseSpoken(line.split(" ").map(cantonese));
    const index = tokens.findIndex(t => t.origin === target);
    return [cantoneseVariant(target, cantoneseUsage(tokens, index))?.hint, tokens[index].jyutping];
  };
  assert.deepEqual(read("你 打 緊 麻雀 呀", "麻雀"), ["mahjong", "maa4 zoek2"]);
  assert.deepEqual(read("一 副 麻雀", "麻雀"), ["mahjong", "maa4 zoek2"]);
  assert.deepEqual(read("一 隻 麻雀 飛 走", "麻雀"), ["sparrow", "maa4 zoek3"]);
  assert.deepEqual(read("架 車 好 唔 準", "準"), [undefined, ""]);
  assert.deepEqual(read("呢度 唔 準 影相", "準"), ["allow", ""]);
  assert.deepEqual(read("我 迷 咗 路", "迷"), ["lose", ""]);
  assert.equal(read("佢 拍拖 畀 狗仔 影 到", "狗仔")[0], "paparazzi");
  assert.equal(read("佢 拍拖 畀 狗仔 影 到", "畀")[0], "passive");
  assert.deepEqual(read("有 隻 狗仔 影 到 佢", "狗仔"), ["puppy", ""]);
  assert.equal(read("佢 影 到 一 隻 狗仔", "到")[1], "dou2");
});

test("Cantonese writing tools and measurements distinguish strokes, sums, temperatures and places", () => {
  const check = (s: string, i: number, hint: string, tone?: string) => {
    const result = joinCantoneseSpoken(s.split(" ").map(cantonese));
    const match = cantoneseVariant(result[i].origin, cantoneseUsage(result, i));
    assert.equal(match?.hint, hint, s);
    if (tone) assert.equal(result[i].jyutping, tone, s);
  };
  check("支 筆 係 我 嘅", 1, "pen");
  check("呢 筆 錢", 1, "sum");
  check("第 一 筆 係 撇", 2, "stroke");
  check("寫 漏 咗 一 筆", 4, "stroke");
  check("第 一 筆 錢", 2, "sum");
  check("喺 我 度", 2, "place");
  check("我 度 吓 張 枱", 1, "measure", "dok6");
  check("我 度 吓 張 枱", 2, "a bit", "haa5");
  check("試 下 度 一 度", 4, "measure", "dok6");
  check("畀 我 量 吓 血壓", 2, "measure", "loeng4");
  check("個 量 少 咗", 1, "amount", "loeng6");
  check("三十 度", 1, "degrees", "dou6");
  check("一 度 電", 1, "kWh", "dou6");
  check("打開 度 門", 1, "counter", "dou6");
  check("升 咗 一 度", 0, "rise");
  check("升 咗 一 度", 3, "degree", "dou6");
  assert.deepEqual(correctChineseBoundaries([{s: "幾多"}, {s: "磅重"}], "yue", new Map()).map(t => t.s), ["幾多", "磅", "重"]);
  assert.deepEqual(surfaces(joinCantoneseSpoken(["一", "度", "以為"].map(cantonese))), ["一度", "以為"]);
  assert.deepEqual(correctChineseBoundaries([{s: "做運動"}, {s: "員"}], "yue", new Map()).map(t => t.s), ["做", "運動員"]);
  assert.deepEqual(correctChineseBoundaries([{s: "用量"}, {s: "杯"}], "yue", new Map()).map(t => t.s), ["用", "量杯"]);
  assert.equal(cantoneseUsage(["進攻", "型"].map(cantonese), 1), "typeSuffix");
  assert.notEqual(cantoneseUsage(["好", "型"].map(cantonese), 1), "typeSuffix");
});

test("Cantonese distinguishes a turn, trip, job change and flight connection", () => {
  const line = (...words: string[]) => joinCantoneseSpoken(words.map(cantonese));
  const hints = (...words: string[]) => {
    const tokens = line(...words);
    return tokens.map((t, i) => cantoneseVariant(t.origin, cantoneseUsage(tokens, i))?.hint);
  };
  assert.deepEqual(surfaces(line("前面", "轉", "左", "就", "到")), ["前面", "轉左", "就", "到"]);
  assert.deepEqual(hints("轉", "左", "台"), ["switch", "done", "channel"]);
  assert.deepEqual(hints("轉", "左", "個", "台").slice(0, 2), ["switch", "done"]);
  assert.deepEqual(hints("轉", "左", "電話").slice(0, 2), ["switch", "done"]);
  assert.deepEqual(surfaces(line("路口", "轉", "左", "個", "電話亭")), ["路口", "轉左", "個", "電話亭"]);
  assert.deepEqual(hints("轉", "咗", "工"), ["switch", undefined, undefined]);
  assert.equal(line("喺", "香港", "轉機")[2].jyutping, "zyun3 gei1");
  assert.equal(line("件事", "有", "轉機")[2].jyutping, "zyun2 gei1");
  assert.equal(line("行", "多", "一", "轉")[3].jyutping, "zyun3");
  assert.equal(hints("一", "轉頭", "就")[1], "turn head");
  assert.equal(hints("我", "轉頭", "覆", "你")[1], undefined);
  assert.equal(hints("個", "龍門", "撲波")[1], "goalkeeper");
  assert.equal(hints("射", "中", "個", "龍門")[3], undefined);
});

test("Cantonese names, titles and ordinary nouns keep separate hints and tones on the same line", () => {
  const line = (...words: string[]) => words.map(cantonese);
  const tokens = line("區", "小姐", "姓", "區", "，", "曾", "先生", "曾", "喺", "呢", "區", "住", "，",
    "李", "太", "買", "咗", "兩", "粒", "李", "，", "我", "先生", "姓", "李");
  const words = joinCantoneseSpoken(tokens);
  assert.deepEqual(surfaces(words), surfaces(tokens));
  const forms = (i: number) => [cantoneseVariant(words[i].origin, cantoneseUsage(words, i))?.hint, words[i].jyutping];
  assert.deepEqual(forms(0), ["Au", "au1"]);
  assert.deepEqual(forms(3), ["Au", "au1"]);
  assert.deepEqual(forms(5), ["Tsang", "zang1"]);
  assert.deepEqual(forms(7), [undefined, ""]);
  assert.deepEqual(forms(10), [undefined, ""]);
  assert.deepEqual(forms(13), ["Lee", "lei5"]);
  assert.deepEqual(forms(14), ["Mrs.", ""]);
  assert.deepEqual(forms(19), ["plum", "lei2"]);
  assert.deepEqual(forms(22), ["husband", ""]);
  assert.equal(lineUsage(words, "李"), undefined);
  assert.equal(cantoneseVariant("張", cantoneseUsage(line("張", "生"), 0))?.hint, "Cheung");
  assert.equal(cantoneseVariant("生", cantoneseUsage(line("張", "生"), 1))?.hint, "Mr.");
  for (const seq of [line("一", "張", "飛"), line("兩", "張", "先生", "嘅", "相"),
    line("呢", "張", "太", "細"), line("呢", "區", "太", "靜"), line("匹", "馬", "太", "瘦")]) {
    assert.notEqual(cantoneseUsage(seq, 1), "surname");
    assert.notEqual(cantoneseUsage(seq, 2), "title");
  }
  const named = {...cantonese("曾"), jyutping: "my reading", userDictionaryId: "mine"};
  assert.equal(joinCantoneseSpoken([named, cantonese("先生")])[0], named);
});

test("Chinese surname, shift and floor boundaries preserve personal entries and contextual readings", () => {
  for (const [lang, original, expected] of [
    ["zh", ["我", "姓张"], ["我", "姓", "张"]],
    ["zh", ["你", "姓林"], ["你", "姓", "林"]],
    ["zh", ["姓氏", "姓名"], ["姓氏", "姓名"]],
    ["yue", ["返夜", "班"], ["返", "夜班"]],
    ["yue", ["跌", "落地", "下"], ["跌", "落", "地下"]],
    ["yue", ["網", "名叫"], ["網名", "叫"]]
  ] as const) {
    const input = original.map(s => ({s}));
    assert.deepEqual(correctChineseBoundaries(input, lang, new Map()).map(t => t.s), expected);
    for (const last of [original[1], expected[expected.length - 1]]) {
      assert.deepEqual(correctChineseBoundaries(input, lang, new Map([[last, true]])), input);
    }
  }
  const read = (...s: string[]) => joinCantoneseSpoken(s.map(cantonese)).map(t => t.jyutping);
  assert.deepEqual(read("返", "早", "更"), ["faan1", "zou2 gaang1"]);
  assert.equal(read("地下", "停車場")[0], "dei6 haa6");
  assert.equal(read("撳", "地下")[1], "dei6 haa2");
  assert.equal(read("登入", "唔", "到")[2], "dou2");
});

test("whole Jieba spans restore esports and spoken boundaries before reading, keeping personal words and unaffected tags", () => {
  const tokens = (parts: string[]) => parts.map(s => ({s, tag: "n"}));
  const split = (lang: "zh" | "yue", ...parts: string[]) =>
    correctChineseBoundaries(tokens(parts), lang, new Map()).map(t => t.s);
  assert.deepEqual(split("yue", "電", "競選", "手"), ["電競", "選手"]);
  assert.deepEqual(split("zh", "電", "競選", "手"), ["電競", "選手"]);
  assert.deepEqual(split("zh", "电", "竞选", "手"), ["电竞", "选手"]);
  assert.deepEqual(split("zh", "一", "家電", "競", "俱樂部"), ["一", "家", "電競", "俱樂部"]);
  assert.deepEqual(split("zh", "家电", "竞争", "激烈"), ["家电", "竞争", "激烈"]);
  assert.deepEqual(split("zh", "对", "面团", "灭", "了"), ["对面", "团灭", "了"]);
  assert.deepEqual(split("zh", "揉", "面团"), ["揉", "面团"]);
  assert.deepEqual(split("zh", "課", "文選", "自"), ["課文", "選自"]);
  assert.deepEqual(split("zh", "有无", "糖", "的"), ["有", "无糖", "的"]);
  assert.deepEqual(split("zh", "有无", "糖尿病"), ["有无", "糖尿病"]);
  assert.deepEqual(split("zh", "有无", "糖果"), ["有无", "糖果"]);
  assert.deepEqual(split("zh", "这", "下", "路", "断了"), ["这下", "路", "断了"]);
  assert.deepEqual(split("zh", "就算", "了结"), ["就算", "了结"]);
  assert.deepEqual(split("zh", "參加", "競選"), ["參加", "競選"]);
  assert.deepEqual(split("zh", "别碰"), ["别", "碰"]);
  assert.deepEqual(split("zh", "没收", "到"), ["没", "收到"]);
  assert.deepEqual(split("zh", "沒收", "招"), ["沒", "收招"]);
  assert.deepEqual(split("zh", "没收", "了", "手机"), ["没收", "了", "手机"]);
  assert.deepEqual(split("zh", "卡", "池里"), ["卡池", "里"]);
  assert.deepEqual(split("zh", "选自", "提纲"), ["选自", "提纲"]);
  const personal = tokens(["电", "竞选", "手"]);
  assert.deepEqual(correctChineseBoundaries(personal, "zh", new Map([["竞选", true]])), personal);
  assert.deepEqual(split("yue", "參加", "競選"), ["參加", "競選"]);
  assert.deepEqual(split("yue", "唔", "使用", "咁", "大力"), ["唔", "使", "用", "咁", "大力"]);
  assert.deepEqual(split("yue", "嚟自", "取"), ["嚟", "自取"]);
  assert.deepEqual(split("yue", "嚟自", "香港"), ["嚟自", "香港"]);
  assert.deepEqual(split("zh", "普", "攻打", "得"), ["普攻", "打", "得"]);
  assert.deepEqual(split("zh", "進", "攻打", "得"), ["進", "攻打", "得"]);
  assert.deepEqual(split("zh", "想", "好吃", "什麼"), ["想", "好", "吃", "什麼"]);
  assert.deepEqual(split("zh", "好吃", "的"), ["好吃", "的"]);
  assert.deepEqual(split("zh", "连", "不", "上网"), ["连不上", "网"]);
  assert.deepEqual(split("zh", "連", "不", "上網"), ["連不上", "網"]);
  assert.deepEqual(split("zh", "连", "不", "上网课"), ["连", "不", "上网课"]);
  assert.deepEqual(split("zh", "防空", "武器"), ["防空", "武器"]);
  const initial = tokens(["你", "再試", "下", "啦"]);
  const adjusted = correctChineseBoundaries(initial, "yue", new Map());
  assert.deepEqual(adjusted, [initial[0], {s: "再"}, {s: "試"}, initial[2], initial[3]]);
  assert.equal(adjusted.map(t => t.s).join(""), initial.map(t => t.s).join(""));
  for (const term of ["再試", "試", "下"]) {
    assert.deepEqual(correctChineseBoundaries(initial, "yue", new Map([[term, true]])), initial);
  }
});

test("Cantonese separates ordinary uses of specialized words without touching personal terms or names", () => {
  const cut = (words: string[], personal = "") => correctChineseBoundaries(
    words.map(s => ({s})), "yue", new Map([[personal, true]])
  ).map(t => t.s);
  const cases: [string[], string[]][] = [
    [["我", "都會", "去"], ["我", "都", "會", "去"]],
    [["畀人", "哋", "啲", "時間"], ["畀", "人哋", "啲", "時間"]],
    [["俾人", "哋", "攞走"], ["俾", "人哋", "攞走"]],
    [["好", "唔好", "睇"], ["好", "唔", "好睇"]],
    [["好", "唔好食"], ["好", "唔", "好食"]],
    [["好唔好玩"], ["好", "唔", "好玩"]],
    [["好", "唔好"], ["好", "唔", "好"]],
    [["你", "今年", "幾大"], ["你", "今年", "幾", "大"]],
    [["廿萬", "蚊"], ["廿", "萬", "蚊"]],
    [["三萬", "蚊"], ["三", "萬", "蚊"]],
    [["一萬五"], ["一", "萬", "五"]],
    [["三千五"], ["三", "千", "五"]],
    [["兩萬幾"], ["兩", "萬幾"]],
    [["三萬五千"], ["三", "萬", "五千"]],
    [["三十幾萬"], ["三十", "幾", "萬"]],
    [["我", "會同", "佢", "講"], ["我", "會", "同", "佢", "講"]],
    [["你", "會", "唔", "會同", "我", "打機"], ["你", "會", "唔", "會", "同", "我", "打機"]],
    [["啲人", "都會", "同", "佢", "講"], ["啲人", "都", "會", "同", "佢", "講"]],
    [["唔同", "你", "玩"], ["唔", "同", "你", "玩"]],
    [["每", "日", "都會", "行"], ["每", "日", "都", "會", "行"]],
    [["留", "個位", "畀", "我"], ["留", "個", "位", "畀", "我"]],
    [["我", "間房", "有", "幾大", "？"], ["我", "間", "房", "有", "幾", "大", "？"]],
    [["朝早", "飲咖啡"], ["朝早", "飲", "咖啡"]],
    [["飲杯", "茶"], ["飲", "杯", "茶"]],
    [["食", "嗰啲嘢"], ["食", "嗰啲", "嘢"]],
    [["好", "多", "人話"], ["好", "多", "人", "話"]],
    [["叫人", "幫手"], ["叫", "人", "幫手"]],
    [["叫人", "食", "飯"], ["叫", "人", "食", "飯"]],
    [["搭幾", "點", "機"], ["搭", "幾", "點", "機"]],
    [["兩", "父子", "好似", "樣"], ["兩", "父子", "好", "似樣"]],
    [["三", "月", "八號"], ["三", "月", "八", "號"]],
    [["十", "一號"], ["十一", "號"]],
    [["十", "一點", "半"], ["十一", "點", "半"]],
    [["一點", "搭", "三"], ["一", "點", "搭", "三"]],
  ];
  for (const [input, expected] of cases) {
    assert.deepEqual(cut(input), expected, input.join(""));
    assert.equal(input.join(""), expected.join(""));
  }
  for (const parts of [["一點", "水"], ["香港", "都會", "大學"], ["大", "都會"], ["個位", "數字"], ["唔好", "間房"],
    ["一萬"], ["十萬"], ["百萬"], ["三萬"], ["一千零一"], ["幾萬"], ["唔好", "睇"], ["唔好", "食"],
    ["部門", "會同", "警方", "調查"], ["好", "唔同", "喎"], ["完全", "唔同"], ["快啲", "叫人", "啦"],
    ["廉署", "請", "佢", "飲咖啡"], ["飲杯", "！"], ["幾大", "都"], ["見到", "嗰啲嘢"]]) {
    assert.deepEqual(cut(parts), parts);
  }
  for (const term of ["會同", "會", "同"]) assert.deepEqual(cut(["我", "會同", "佢"], term), ["我", "會同", "佢"]);
  for (const term of ["叫人", "叫", "人"]) assert.deepEqual(cut(["叫人", "幫手"], term), ["叫人", "幫手"]);
  for (const term of ["飲咖啡", "飲", "咖啡"]) assert.deepEqual(cut(["飲咖啡"], term), ["飲咖啡"]);
  for (const term of ["兩萬幾", "兩", "萬幾"]) assert.deepEqual(cut(["兩萬幾"], term), ["兩萬幾"]);
  assert.deepEqual(cut(["好", "唔好", "睇"], "唔好"), ["好", "唔好", "睇"]);
  assert.deepEqual(cut(["廉署", "話", "。", "飲咖啡"]), ["廉署", "話", "。", "飲", "咖啡"]);
});

test("Cantonese time, results, clothing, sleeping and fire preserve tone display and selectable parts", () => {
  const cases: [string[], string, string][] = [
    [["八", "點", "搭", "三"], "搭", "daap6"],
    [["八", "點", "搭", "三", "號", "巴士"], "搭", "daap3"],
    [["搭幾", "點", "機"], "搭", "daap3"],
    [["我", "個", "女", "讀", "小學"], "女", "neoi2"],
    [["一", "仔", "一", "女"], "女", "neoi2"],
    [["我", "個", "女", "同學"], "女", "neoi5"],
    [["兩", "個", "女", "醫生"], "女", "neoi5"],
    [["你", "笑", "咩", "唧", "？"], "唧", "zek1"],
    [["唧", "牙膏"], "唧", "zit1"], [["咪", "唧", "我"], "唧", "zit1"],
    [["畀人", "呃", "咗"], "呃", "ngaak1"],
    [["請", "兩", "日", "假"], "假", "gaa3"], [["攞", "假"], "假", "gaa3"],
    [["氹", "返", "佢"], "氹", "tam3"], [["個", "氹"], "氹", "tam5"],
    [["有", "假", "放"], "假", "gaa3"], [["假", "嘅"], "假", "gaa2"],
    [["一定", "做到"], "做到", "zou6 dou2"], [["做到", "好", "攰"], "做到", "zou6 dou3"],
    [["做到", "幾", "點"], "做到", "zou6 dou3"], [["做到", "六", "點"], "做到", "zou6 dou3"],
    [["等", "到", "夜晚"], "到", "dou3"], [["買", "到", "三", "張", "飛"], "到", "dou2"],
    [["打", "到", "天光"], "到", "dou3"], [["打", "唔", "到"], "到", "dou2"],
    [["帶", "唔", "到"], "到", "dou2"], [["開", "唔", "到", "門"], "到", "dou2"],
    [["我", "會話", "畀", "你", "聽"], "話", "waa6"],
    [["兩樣", "嘢", "完全", "唔", "同"], "唔同", "m4 tung4"],
    [["佢", "會話", "你", "知"], "話", "waa6"],
    [["你", "會", "唔", "會話", "佢"], "話", "waa6"],
    [["做", "得到"], "到", "dou2"], [["買", "得", "到"], "到", "dou2"],
    [["得", "唔", "到", "答案"], "到", "dou2"], [["射", "唔", "到"], "到", "dou2"],
    [["食", "唔", "到"], "到", "dou2"], [["食", "到", "六", "點"], "到", "dou3"],
    [["聽到", "天光"], "到", "dou3"], [["聽", "到", "幾", "點"], "到", "dou3"],
    [["聽", "唔", "聽", "到", "我"], "聽到", "teng1 dou2"],
    [["聽", "唔", "聽到", "六", "點"], "到", "dou3"],
    [["睇", "唔", "睇", "到", "你"], "睇到", "tai2 dou2"],
    [["搵", "唔", "搵", "到", "三", "個"], "搵到", "wan2 dou2"],
    [["睇到", "三", "點先", "走"], "到", "dou3"], [["睇", "到", "個", "畫面"], "睇到", "tai2 dou2"],
    [["聽", "到", "聽日", "會", "落雨"], "聽到", "teng1 dou2"], [["搵", "到", "三", "樣"], "搵到", "wan2 dou2"],
    [["著", "緊", "衫"], "著", "zoek3"], [["着", "褸"], "着", "zoek3"],
    [["瞓", "唔", "著"], "著", "zoek6"], [["瞓", "着"], "着", "zoek6"],
    [["瞓", "緊", "覺"], "覺", "gaau3"], [["瞓", "咗", "個", "好", "覺"], "覺", "gaau3"],
    [["冇", "覺", "好瞓"], "覺", "gaau3"], [["瞓", "唔", "到", "覺"], "到", "dou2"],
    [["火", "已經", "着", "咗"], "着", "zoek6"], [["盞燈", "著"], "著", "zoek6"],
    [["大", "都會"], "都會", "dou1 wui6"], [["間", "房"], "房", "fong2"],
    [["個", "位"], "位", "wai2"], [["影", "張", "相"], "相", "soeng2"]
  ];
  for (const tone of ["num", "symbol"]) {
    for (const [input, word, reading] of cases) {
      const cut = correctChineseBoundaries(input.map(s => ({s})), "yue", new Map());
      const result = joinCantoneseSpoken(cut.map(({s}) => cantonese(s)), tone);
      assert.equal(surfaces(result).join(""), input.join(""));
      const actual = result.find(t => t.origin === word);
      const expected = reading.split(" ").map(s => formatJyutpingReading(s, tone));
      assert.equal(actual?.jyutping, expected.join(" "), input.join(""));
      assert.deepEqual(actual?.separation.map(part => part.jyutping), expected);
    }
  }
  const heard = {...cantonese("聽到"), jyutping: "teng1 dou2"};
  const amount = correctChineseBoundaries([{s: "三十幾萬"}], "yue", new Map());
  assert.deepEqual(surfaces(joinCantoneseSpoken(amount.map(({s}) => cantonese(s)))), ["三十", "幾", "萬"]);
  for (const input of [["要", "得到", "同意"], ["得", "唔", "得到", "獎"], ["佢", "得到", "支持"],
    ["英文", "會話", "班"], ["日常", "會話"], ["我", "學", "會話"]]) {
    assert.deepEqual(correctChineseBoundaries(input.map(s => ({s})), "yue", new Map()).map(t => t.s), input);
  }
  assert.equal(joinCantoneseSpoken([heard, cantonese("聽日"), cantonese("會"), cantonese("落雨")])[0], heard);
  const mine = {...cantonese("聽到"), userDictionaryId: "personal", jyutping: "teng1 dou2"};
  assert.equal(joinCantoneseSpoken([mine, cantonese("天光")])[0], mine);
  assert.deepEqual(surfaces(joinCantoneseSpoken(["三", "點", "先", "走"].map(cantonese))), ["三", "點", "先", "走"]);
});

test("Mandarin clock times and reported words preserve the original sentence in both scripts", () => {
  const cases = [
    ["今 晚八点", "今晚 八 点"], ["明 晚八點", "明晚 八 點"],
    ["十 一点 半", "十一 点 半"], ["十一點半", "十一 點 半"],
    ["六点钟", "六 点钟"], ["九點鐘", "九 點鐘"],
    ["桌上 那 杯", "桌 上 那 杯"], ["十分 钟", "十 分钟"], ["十分 滿意", "十分 滿意"],
    ["三 点 十分", "三 点 十 分"], ["七 點 三十五分", "七 點 三十 五 分"],
    ["得 了 三分", "得 了 三 分"], ["有 三分 道理", "有 三分 道理"],
    ["要 不要 冰块", "要 不 要 冰块"], ["該 不該 去", "該 不 該 去"],
    ["不要 冰块", "不要 冰块"], ["想 不想 去", "想 不 想 去"],
    ["會 不會 來", "會 不 會 來"], ["好 不好", "好 不 好"], ["好 不好玩", "好 不 好玩"],
    ["敢 不敢 说", "敢 不 敢 说"], ["会 来吧", "会 来 吧"], ["来吧", "来吧"],
    ["做 得到", "做 得 到"], ["得到 许可", "得到 许可"],
    ["赢得 比赛", "赢得 比赛"], ["贏得 了 支持", "贏得 了 支持"],
    ["我 一 度 以為", "我 一度 以為"], ["一 度 电", "一 度 电"],
    ["降 了 一 度", "降 了 一 度"], ["四成 的 人", "四 成 的 人"],
    ["八成 是 他", "八成 是 他"], ["一成不变", "一成不变"],
    ["猜 错 过 两 次", "猜 错 过 两 次"], ["別 錯 過 直播", "別 錯過 直播"],
    ["看 错 过 的 比赛", "看 错过 的 比赛"],
    ["一个角 球", "一 个 角球"], ["一個頭 球", "一 個 頭球"], ["一个点 球", "一 个 点球"],
    ["三枚 银牌", "三 枚 银牌"], ["兩枚 獎牌", "兩 枚 獎牌"],
    ["一罐 可乐", "一 罐 可乐"], ["兩罐 牛奶", "兩 罐 牛奶"],
    ["量量 血壓", "量 量 血壓"],
    ["想开 个 新 账户", "想 开 个 新 账户"], ["想開 空調", "想 開 空調"],
    ["想開 了 就 好", "想開 了 就 好"], ["想开 一点", "想开 一点"],
    ["请登入", "请 登入"], ["請登入", "請 登入"],
    ["想 開點", "想開 點"], ["没 过 过冬", "没 过 过 冬"], ["沒 過 過冬", "沒 過 過 冬"],
    ["跟 我 一 起来", "跟 我 一起 来"], ["咱們 一 起來 看看", "咱們 一起 來 看看"],
    ["我 一 起来 就 跑步", "我 一 起来 就 跑步"], ["早上 一 起來", "早上 一 起來"],
    ["下场比赛", "下场 比赛"], ["他 想 上場比賽", "他 想 上場 比賽"],
    ["第一轮", "第一轮"], ["第二輪", "第二輪"], ["第三轮", "第 三 轮"],
    ["三輪車", "三輪車"], ["兩圈", "兩 圈"], ["第十二圈", "第 十二 圈"],
    ["他 三 战全胜", "他 三 战 全胜"],
    ["三分 之 差", "三 分 之 差"], ["三分之二", "三 分之 二"],
    ["四 分 之三", "四 分之 三"], ["八分 之一", "八分之一"],
    ["三分之一", "三分之一"], ["兩 分 之後", "兩 分 之後"],
    ["你 说 中 了", "你 说中 了"], ["他 說 中 文", "他 說 中 文"],
    ["把头 低下", "把 头 低下"], ["低下頭來", "低下 頭 來"],
    ["热 评 比 视频 还好 笑", "热评 比 视频 还 好笑"],
    ["我省 流", "我 省流"], ["省 流量", "省 流量"],
    ["快 进 十 秒", "快进 十 秒"], ["快 进 房间", "快 进 房间"],
    ["快 進 來", "快 進 來"], ["快 进来", "快 进来"],
    ["别 放下 集 预告", "别 放 下集 预告"], ["放下 手机", "放下 手机"],
    ["你 不 用来 接 我", "你 不用 来 接 我"], ["明天 不 用來 了", "明天 不用 來 了"],
    ["这 把 刀 不 用来 切 菜", "这 把 刀 不 用来 切 菜"],
    ["喝 粥 還是 吃乾飯", "喝 粥 還是 吃 乾飯"], ["吃干饭 的", "吃干饭 的"],
    ["這 個位 置", "這 個 位置"], ["一 個位 子", "一 個 位子"],
    ["很多 种树", "很多 种 树"], ["他 在 种树", "他 在 种树"],
    ["四種 花", "四 種 花"], ["兩 種菜", "兩 種 菜"], ["好幾 種草", "好幾 種 草"],
    ["妈妈 喜欢 种 菜", "妈妈 喜欢 种菜"], ["两 种 菜", "两 种 菜"],
    ["赢得 漂亮 的 奖杯", "赢得 漂亮 的 奖杯"], ["赢得 更多", "赢得 更多"],
    ["赢得 很 轻松", "赢 得 很 轻松"], ["贏得 太 懸 了", "贏 得 太 懸 了"],
    ["赢得 漂亮", "赢 得 漂亮"], ["贏得 真 乾淨", "贏 得 真 乾淨"],
    ["買 不到", "買 不 到"], ["不到 一 年", "不到 一 年"],
    ["快撑 不住", "快 撑 不 住"], ["你 跑 那么 快干 嘛", "你 跑 那么 快 干嘛"],
    ["吃过饭", "吃 过 饭"], ["還 來得 及", "還 來 得 及"],
    ["一点 也 不 累", "一点 也 不 累"], ["三点五", "三点五"],
    ["说 的话 我 记得", "说 的 话 我 记得"], ["他 寫 的話", "他 寫 的 話"],
    ["要是 他 說 的話", "要是 他 說 的話"], ["你 这么 说 的话", "你 这么 说 的话"],
    ["我 来说 两 句", "我 来 说 两 句"], ["對 我 來說", "對 我 來說"],
    ["这 条 路上车 很少", "这 条 路上 车 很少"], ["在 这 条 路上车", "在 这 条 路 上车"],
    ["喝 点 水吧", "喝 点 水 吧"], ["去 水吧", "去 水吧"], ["来 杯 咖啡吧", "来 杯 咖啡 吧"],
    ["拧 门 把", "拧 门把"], ["這 個 門 把 鬆 了", "這 個 門把 鬆 了"],
    ["加点 水吧", "加 点 水 吧"], ["加點 奶", "加 點 奶"], ["加班 加点", "加班加点"],
    ["他 还给 我 买 了 礼物", "他 还 给 我 买 了 礼物"], ["他 還給 我 打 電話", "他 還 給 我 打 電話"],
    ["记得 还给 我", "记得 还给 我"], ["連 花都 養 不 好", "連 花 都 養 不 好"],
    ["去 花都", "去 花都"], ["切点 水果", "切 点 水果"], ["圆 的 切点", "圆 的 切点"],
    ["买些 水吧", "买 些 水 吧"], ["三月初", "三 月初"], ["十月底", "十 月底"],
    ["推开 门 把 包 拿 进来", "推开 门 把 包 拿 进来"], ["门 把 手 松 了", "门把手 松 了"],
    ["我 可没收 钱", "我 可 没 收钱"], ["警察 没收 了", "警察 没收 了"]
  ];
  for (const [input, expected] of cases) {
    const raw = input.split(" ").map(s => ({s}));
    const cut = correctChineseBoundaries(raw, "zh", new Map());
    const words = joinMandarinSpoken(cut.map(t => mandarin(t.s)));
    assert.deepEqual(surfaces(words), expected.split(" "), input);
    assert.equal(surfaces(words).join(""), input.replaceAll(" ", ""));
  }
  for (const word of ["赢得", "贏得"]) {
    const personal = [{s: word}, {s: "很"}, {s: "漂亮"}];
    assert.deepEqual(correctChineseBoundaries(personal, "zh", new Map([[word, true]])), personal);
  }
  const clock = [{s: "今"}, {s: "晚八点"}];
  // A protected first token (or a protected potential join) still allows
  // the next, independent token to be read as a time.
  for (const word of ["今", "今晚"]) {
    const kept = correctChineseBoundaries(clock, "zh", new Map([[word, true]]));
    assert.equal(kept[0], clock[0]);
    assert.deepEqual(kept.map(t => t.s), ["今", "晚", "八", "点"]);
  }
  for (const word of ["晚八点", "八", "点"]) {
    assert.deepEqual(correctChineseBoundaries(clock, "zh", new Map([[word, true]])), clock);
  }
  assert.deepEqual(surfaces(joinMandarinSpoken(["身高", "高", "三", "厘米"].map(mandarin))), ["身高", "高", "三", "厘米"]);
  assert.deepEqual(surfaces(joinMandarinSpoken(["他", "上", "高", "三"].map(mandarin))), ["他", "上", "高三"]);
});

test("他杀 stays a homicide unless the following words identify a verb and its object", () => {
  const cut = (line: string, personal = "") => correctChineseBoundaries(
    line.split(" ").map(s => ({s})), "zh", new Map([[personal, true]])
  ).map(t => t.s).join(" ");
  assert.equal(cut("他杀 了 两个 人"), "他 杀 了 两 个 人");
  assert.equal(cut("他殺 過 人"), "他 殺 過 人");
  assert.equal(cut("他杀 了 两个 人", "他杀"), "他杀 了 两 个 人");
  for (const line of ["他杀 的 可能性", "他殺 案件", "這 算 他殺 了", "他杀 了 吗"]) assert.equal(cut(line), line);
});

test("过手 can follow money, but the 过 in 洗过手 belongs to the verb", () => {
  const cut = (line: string, personal = "") => correctChineseBoundaries(
    line.split(" ").map(s => ({s})), "zh", new Map([[personal, true]])
  ).map(t => t.s).join(" ");
  assert.equal(cut("你 洗 过手 吗"), "你 洗 过 手 吗");
  assert.equal(cut("從沒 失 過手"), "從沒 失 過 手");
  assert.equal(cut("你 洗 过手 吗", "过手"), "你 洗 过手 吗");
  assert.equal(cut("錢 從 我 這裡 過手"), "錢 從 我 這裡 過手");
  assert.equal(cut("做 过 手术"), "做 过 手术");
});

test("Mandarin dates, birthdays and subway lines preserve independent words and custom entries", () => {
  const cut = (line: string, personal = "") => correctChineseBoundaries(
    line.split(" ").map(s => ({s})), "zh", new Map([[personal, true]])
  ).map(t => t.s).join(" ");
  for (const [line, expected] of [
    ["五月 九号", "五月 九 号"], ["坐 一號線", "坐 一 號 線"], ["二号 选手", "二 号 选手"],
    ["坐 二十一号线", "坐 二十 一 号 线"], ["三号 線", "三 号 線"], ["你 哪 天生 日", "你 哪 天 生日"],
    ["哪 天生 的", "哪 天 生 的"]
  ]) assert.equal(cut(line), expected);
  for (const line of ["他 天生 就 會", "一号 放假", "生日", "你 几号 到", "號召 大家"]) assert.equal(cut(line), line);
  assert.equal(cut("一号线", "一号线"), "一号线");
});

test("Mandarin quantities keep whole dictionary senses and searchable number groups", () => {
  for (const [input, expected] of [
    ["第三项", "第 三 项"], ["幾棟", "幾 棟"], ["两幢", "两 幢"], ["十几项", "十几 项"],
    ["一座", "一 座"], ["铁人三项", "铁人三项"], ["三項", "三項"], ["三项", "三项"],
    ["一米 八五", "一 米 八 五"], ["一 米 六五", "一 米 六 五"], ["八五 折", "八五 折"],
    ["多少岁", "多少 岁"], ["他 多少歲 了", "他 多少 歲 了"], ["有多深", "有 多 深"],
    ["这 袋 米 多重", "这 袋 米 多 重"], ["有多重 ？", "有 多 重 ？"],
    ["多重", "多重"], ["有 多重 身份", "有 多重 身份"], ["多重 保护", "多重 保护"],
    ["很久沒 見", "很 久 沒 見"], ["很多 少年", "很多 少年"],
    ["两千米", "两 千米"], ["兩百米", "兩 百 米"], ["五十米", "五十 米"], ["半米", "半 米"],
    ["三厘米", "三 厘米"], ["十五毫米", "十五 毫米"], ["幾微米", "幾 微米"], ["納米", "納米"],
    ["无数次", "无数 次"], ["無數顆", "無數 顆"], ["无数", "无数"], ["無數據", "無數據"],
    ["几户 人家", "几 户 人家"], ["兩戶", "兩 戶"], ["戶口", "戶口"],
    ["一盘 饺子", "一 盘 饺子"], ["兩床 被子", "兩 床 被子"], ["五桌", "五 桌"],
    ["这个 包装 得 下 吗", "这个 包 装 得 下 吗"], ["包裝 不下", "包 裝 不 下"],
    ["包装 得 很 好", "包装 得 很 好"], ["这个 包装 好看", "这个 包装 好看"],
    ["二十一米", "二十 一 米"], ["千米", "千米"], ["百米赛跑", "百米赛跑"], ["大米", "大米"],
    ["第三排", "第 三 排"], ["第二層", "第 二 層"], ["第三十一章", "第 三十 一 章"],
    ["第一关", "第 一 关"], ["第二關", "第 二 關"], ["第十二關", "第 十二 關"],
    ["两支 队伍", "两 支 队伍"], ["四支 鉛筆", "四 支 鉛筆"], ["支援", "支援"],
    ["十二楼", "十二 楼"], ["九十九", "九十 九"], ["三遍", "三 遍"], ["一遍", "一遍"],
    ["第一名", "第一名"], ["第二名", "第二名"], ["第三名", "第三名"],
    ["五行", "五行"], ["一行 人", "一行 人"], ["第十一行", "第 十一 行"],
    ["两片 面包", "两 片 面包"], ["三組 數據", "三 組 數據"], ["幾部 電影", "幾 部 電影"],
    ["两起 事故", "两 起 事故"], ["十道 题", "十 道 题"], ["一笔 钱", "一 笔 钱"],
    ["三样 东西", "三 样 东西"], ["五門 課", "五 門 課"], ["一样", "一样"], ["幾科", "幾 科"],
    ["三年级", "三 年级"], ["十二年級", "十二 年級"], ["低年级", "低年级"],
    ["二十五級", "二十 五 級"], ["多少级", "多少 级"], ["四级", "四级"], ["两级", "两 级"],
    ["每 天一 次", "每天 一次"], ["在 黑 暗中摸索", "在 黑暗 中 摸索"],
    ["一起 回家", "一起 回家"], ["谣言 四起", "谣言 四起"], ["五筆", "五筆"],
    ["他 把 我 当家人", "他 把 我 当 家人"], ["店 的 當家人", "店 的 當家人"],
    ["清 空搜索", "清空 搜索"], ["烤雞 翅", "烤 雞翅"],
    ["五百", "五 百"], ["一百一十一", "一 百 一 十 一"], ["三千五", "三 千 五"],
    ["三块", "三 块"], ["四塊錢", "四 塊 錢"], ["一块", "一块"],
    ["用 刀把 苹果", "用 刀 把 苹果"], ["刀把", "刀把"], ["六位数 字", "六 位 数字"],
    ["用 刀把 敲", "用 刀把 敲"], ["用 刀把 蛋糕 切成 四塊", "用 刀 把 蛋糕 切成 四 塊"],
    ["两百块", "两 百 块"], ["兩百多塊錢", "兩 百 多 塊 錢"], ["两千多万", "两 千 多 万"],
    ["十万美元", "十万 美元"], ["三億四千萬", "三 億 四 千 萬"], ["两亿零五百万", "两 亿 零 五 百万"],
    ["二〇二六 年", "二 〇 二 六 年"], ["二零一九年", "二 零 一 九 年"],
    ["百分之五十一", "百分之 五十 一"], ["百分之三", "百分之 三"], ["一百分", "一 百 分"],
    ["两 年前", "两 年 前"], ["年前 回家", "年前 回家"], ["半年前", "半 年 前"],
    ["我 後 年 回家", "我 後年 回家"], ["后 年 再见", "后年 再见"], ["下班 后 年薪", "下班 后 年薪"],
    ["跨 年", "跨年"], ["今年 年 中", "今年 年中"], ["今年年底", "今年 年底"], ["一 年 中", "一 年 中"],
    ["兩 年 前來 過", "兩 年 前 來 過"], ["歡迎 前來", "歡迎 前來"],
    ["出 门前", "出门 前"], ["出門 前", "出門 前"], ["站 在 门前", "站 在 门前"],
    ["有空 桌子", "有 空 桌子"], ["有 空座位", "有 空 座位"], ["有 空调", "有 空调"],
    ["空 着手", "空着手"], ["着手 处理", "着手 处理"], ["抽空來", "抽空 來"],
    ["看 著 手 裡", "看 著 手裡"], ["看 著 手 指", "看 著 手 指"], ["著 手 準備", "著手 準備"], ["著 作", "著 作"],
    ["我 剛 才 在 這 裡", "我 剛才 在 這裡"], ["觀 眾 吃 麵 包", "觀眾 吃 麵包"],
    ["我 一帮 他", "我 一 帮 他"], ["他 一幫 我", "他 一 幫 我"], ["跟 一帮 朋友", "跟 一帮 朋友"],
    ["成 為 了 醫生", "成為 了 醫生"], ["為 了 你", "為了 你"], ["可以 為 你", "可以 為 你"],
    ["我 以 為 他 睡 著 了", "我 以為 他 睡著 了"], ["選手 裡", "選手 裡"],
    ["她 穿著 外套", "她 穿 著 外套"], ["她 的 穿 着 很 正式", "她 的 穿着 很 正式"],
    ["你 的 穿著", "你 的 穿著"], ["穿著 打扮", "穿著 打扮"], ["小心 著 涼", "小心 著涼"],
    ["认真 地学 中文", "认真 地 学 中文"], ["地学", "地学"], ["著名", "著名"],
    ["明 天空 不 空", "明天 空 不 空"], ["今 天空 嗎", "今天 空 嗎"], ["天空 很 蓝", "天空 很 蓝"],
    ["二百五 块", "二 百 五 块"], ["你 这个 二百五", "你 这个 二百五"],
    ["一五一十", "一五一十"], ["三七二十一", "三七二十一"], ["九一八", "九一八"],
    ["千千萬萬", "千千萬萬"], ["萬一", "萬一"], ["千万 不要", "千万 不要"],
    ["百年", "百年"], ["万岁", "万岁"], ["三七", "三七"], ["万分", "万分"],
    ["数十名", "数 十 名"], ["數千人", "數 千 人"], ["数百人", "数百 人"], ["数百", "数百"],
    ["数百万", "数百万"], ["数百万次", "数百万 次"], ["四五 个", "四 五 个"], ["八九 年", "八 九 年"],
    ["数 一数", "数 一 数"], ["數數看", "數數 看"], ["数一遍", "数 一遍"],
    ["张老师 教 我", "张 老师 教 我"], ["陳醫生", "陳 醫生"], ["王先生", "王 先生"],
    ["家庭医生", "家庭医生"], ["王国", "王国"], ["小学老师", "小学老师"],
    ["三 天才 回來", "三 天 才 回來"], ["三 个 天才", "三 个 天才"], ["一个天 才", "一 个 天才"],
    ["他用 手机", "他 用 手机"], ["另 有 他用", "另 有 他用"], ["留 作 他用", "留 作 他用"],
    ["把门 关上", "把 门 关上"], ["把門 打開", "把 門 打開"], ["把門 帶上", "把 門 帶上"],
    ["谁 来 把门", "谁 来 把门"], ["把門 的 人", "把門 的 人"], ["把 门票 给 我", "把 门票 给 我"],
    ["把 门锁 好", "把 门 锁 好"], ["把 門鎖 起來", "把 門 鎖 起來"], ["把 門鎖 換 了", "把 門鎖 換 了"],
    ["把 门锁 上", "把 门 锁上"], ["把門 卡 給 我", "把 門卡 給 我"], ["把门 卡住", "把 门 卡住"],
  ]) {
    const words = correctChineseBoundaries(input.split(" ").map(s => ({s})), "zh", new Map());
    assert.deepEqual(words.map(w => w.s), expected.split(" "), input);
    assert.equal(words.map(w => w.s).join(""), input.replaceAll(" ", ""));
  }
  for (const custom of ["张老师", "张", "老师"]) {
    const raw = [{s: "张老师", tag: "nr"}];
    assert.deepEqual(correctChineseBoundaries(raw, "zh", new Map([[custom, true]])), raw);
  }
  for (const custom of ["把門", "把", "門"]) {
    const raw = [{s: "把門", tag: "n"}, {s: "關上", tag: "v"}];
    assert.deepEqual(correctChineseBoundaries(raw, "zh", new Map([[custom, true]])), raw);
  }
  for (const custom of ["兩百多塊", "兩", "百", "多", "塊"]) {
    const raw = [{s: "兩百多塊", tag: "m"}];
    assert.deepEqual(correctChineseBoundaries(raw, "zh", new Map([[custom, true]])), raw);
  }
  for (const custom of ["多重", "多", "重"]) {
    const raw = [{s: "包"}, {s: "多重", tag: "m"}];
    assert.deepEqual(correctChineseBoundaries(raw, "zh", new Map([[custom, true]])), raw);
  }
  for (const custom of ["第三排", "三", "排"]) {
    const raw = [{s: "第三排", tag: "m"}];
    assert.deepEqual(correctChineseBoundaries(raw, "zh", new Map([[custom, true]])), raw);
  }
  for (const custom of ["一", "起來", "一起", "來"]) {
    const raw = [{s: "大家"}, {s: "一", tag: "m"}, {s: "起來", tag: "v"}];
    assert.deepEqual(correctChineseBoundaries(raw, "zh", new Map([[custom, true]])), raw);
  }
});

test("Mandarin potential complements, neutral syllables and context-sensitive tones keep ruby aligned", () => {
  const cases = [
    ["他 教 我", "教", "jiao1"], ["她 教 數學", "教", "jiao1"], ["曾 老师", "曾", "zeng1"],
    ["他 姓 曾", "曾", "zeng1"],
    ["转 一 圈", "转", "zhuan4"], ["轉 兩 圈", "圈", "quan1"],
    ["用 刀 把 苹果 切成 三 块", "把", "ba3"], ["切成 三 塊", "切成", "qie1 cheng2"], ["切 菜", "切", "qie1"],
    ["切 点 水果", "切", "qie1"], ["切点", "切点", "qie1 dian3"], ["我 还 回来", "还", "hai2"],
    ["記得 還 回來", "還", "huan2"], ["还给 我", "还给", "huan2 gei3"],
    ["他 挨打 了", "挨打", "ai2 da3"],
    ["重置 時間", "重置", "chong2 zhi4"], ["去 理髮", "理髮", "li3 fa4"],
    ["笑 了 起来", "起来", "qi3 lai5"], ["弹 钢琴", "弹", "tan2"], ["彈 吉他", "彈", "tan2"],
    ["炸 鸡翅", "炸", "zha2"], ["炸 薯條", "炸", "zha2"], ["放 两 天 假", "假", "jia4"],
    ["球 彈 回來", "彈", "tan2"], ["兩 發 子彈", "發", "fa1"],
    ["靠 运气", "运气", "yun4 qi5"], ["運氣 不錯", "運氣", "yun4 qi5"],
    ["背 书包", "背", "bei1"], ["背 著 一 把 劍", "背", "bei1"], ["背 你 上楼", "背", "bei1"],
    ["背 课文", "背", "bei4"], ["我 的 背 好 痛", "背", "bei4"], ["背 著 我 買 票", "背", "bei4"],
    ["背 着 我 回家", "背", "bei1"], ["背 了 一 首 詩", "背", "bei4"],
    ["把 我 当 家人", "当", "dang4"], ["拿 他 當 朋友", "當", "dang4"],
    ["两 种 树", "种", "zhong3"], ["哪 種 水果", "種", "zhong3"],
    ["我 种 了 小麦", "种", "zhong4"], ["在 地 裡 種 菜", "種菜", "zhong4 cai4"],
    ["在 地 裡 種 了 菜", "種", "zhong4"],
    ["去年 种 下 的 种子", "种", "zhong4"], ["我 在 家 種 了 很多 花", "種", "zhong4"],
    ["幾 棵 樹 都 很 難 種", "種", "zhong4"], ["我家 种 了 两 棵 树", "种", "zhong4"],
    ["我 在 阳台 种花", "种花", "zhong4 hua1"], ["這種 花", "這種", "zhe4 zhong3"],
    ["请 看好 自己 的 行李", "看好", "kan1 hao3"], ["看好 孩子", "看好", "kan1 hao3"],
    ["你 看好 哪 一 隊", "看好", "kan4 hao3"], ["看好 時間", "看好", "kan4 hao3"],
    ["他 猜 错 过 两 次", "过", "guo5"],
    ["这 棵 树 是 你 种 的 吗", "种", "zhong4"], ["他 種 的 花", "種", "zhong4"],
    ["這 兩 種 的 味道", "種", "zhong3"],
    ["去 干饭 了", "干饭", "gan4 fan4"], ["粥 还是 干饭", "干饭", "gan1 fan4"],
    ["乾飯", "乾飯", "gan1 fan4"], ["一起 幹飯", "幹飯", "gan4 fan4"],
    ["桌子 下头", "下头", "xia4 tou5"], ["上頭 有 燈", "上頭", "shang4 tou5"],
    ["嗨 ， 你好", "嗨", "hai1"], ["玩 得 很 嗨", "嗨", "hai1"],
    ["挨 着 我", "挨", "ai1"], ["捱 了 一 頓 罵", "捱", "ai2"],
    ["不 想 捲 了", "捲", "juan3"], ["搧 風", "搧", "shan1"],
    ["我 剛 投中 一 球", "投中", "tou2 zhong4"],
    ["他 射中 了", "射中", "she4 zhong4"], ["打 中間", "中間", "zhong1 jian1"],
    ["我 打 不 中", "不", "bu5"], ["我 打 不 中", "中", "zhong4"],
    ["猜 得 中 嗎", "得", "de5"], ["投 得 中", "中", "zhong4"],
    ["他 中 了 彩票", "中", "zhong4"], ["你 中 了 一 槍", "中", "zhong4"],
    ["又 中招 了", "中招", "zhong4 zhao1"], ["中招 考试", "中招", "zhong1 zhao1"],
    ["我 可以 為 你 做 點 什麼", "為", "wei4"], ["他 被 選 為 隊長", "為", "wei2"],
    ["钱 我 还没 还", "还", "huan2"], ["我 還 你 十 塊", "還", "huan2"], ["我 還 你 錢", "還", "huan2"],
    ["你 种 了 什么", "种", "zhong4"], ["他 種 什麼", "種", "zhong4"],
    ["量 过 体温", "量", "liang2"], ["量 過 體溫", "過", "guo5"],
    ["量 一下 身高", "量", "liang2"], ["量 很 大", "量", "liang4"],
    ["藥 的 量 不 夠", "量", "liang4"],
    ["这 首 歌 听 不 腻", "不", "bu5"], ["玩 不 膩", "不", "bu5"],
    ["扮演 着 重要 角色", "着", "zhe5"], ["扮演 著 角色", "著", "zhe5"],
    ["你 的 名字 长 吗", "长", "chang2"], ["字 長 得 很 相似", "長", "zhang3"],
    ["系 鞋带", "系", "ji4"], ["繫 好 安全帶", "繫", "ji4"], ["把 圍巾 繫 上", "繫", "ji4"],
    ["系 一下 鞋带", "系", "ji4"], ["繫上 安全帶", "繫上", "ji4 shang4"],
    ["跟 她 处 得 挺好", "处", "chu3"], ["處 得 不好", "得", "de5"], ["兩 處 問題", "處", "chu4"],
    ["他 這 人 挺 好處 的", "好處", "hao3 chu3"],
    ["在 幹嘛", "幹嘛", "gan4 ma2"], ["干嘛 呢", "干嘛", "gan4 ma2"],
    ["住 了 多少 年", "多少", "duo1 shao5"], ["多少 有點 累", "多少", "duo1 shao3"],
    ["你 開 得 多 快", "得", "de5"], ["他 长 多 高 了", "长", "zhang3"], ["包 多 重", "重", "zhong4"],
    ["我 打 个 电话", "个", "ge5"], ["你 接 了 個 電話", "個", "ge5"],
    ["睡 了 个 好 觉", "觉", "jiao4"], ["睡 個 好 覺", "個", "ge5"],
    ["睡 了 八 個 小時 的 覺", "覺", "jiao4"], ["睡 不 着 觉", "不", "bu5"],
    ["睡 不 著 覺", "著", "zhao2"], ["睡 得 着", "着", "zhao2"],
    ["一 觉 醒来", "觉", "jiao4"], ["睡着 睡着 就 笑 了", "睡着", "shui4 zhe5"],
    ["我 用 不 惯", "不", "bu5"], ["他 倒 点 水", "倒", "dao4"], ["她 長 得 高", "長", "zhang3"],
    ["买 东西", "东西", "dong1 xi5"], ["東西 兩邊", "東西", "dong1 xi1"],
    ["敢 不 敢", "不", "bu5"], ["好 不 好玩", "不", "bu5"], ["可 不 可以", "不", "bu5"],
    ["应 不 应该", "应", "ying1"], ["應 不 應該", "不", "bu5"], ["不 应该", "不", "bu4"],
    ["我 得 向 你 学习", "得", "dei3"], ["還是 得 先 買 票", "得", "dei3"],
    ["贏 得 很 輕鬆", "得", "de5"], ["赢 得 漂亮", "得", "de5"],
    ["我 得 第 一 个 上台", "得", "dei3"], ["我 得 第 一 名", "得", "de2"],
    ["我 数 到 三", "数", "shu3"], ["有 數 十 人", "數", "shu4"], ["数 一 数", "一", "yi5"],
    ["你 有空 吗", "有空", "you3 kong4"], ["記得 抽空 去", "抽空", "chou1 kong4"],
    ["留空", "留空", "liu2 kong4"], ["你 有沒有 空", "空", "kong4"],
    ["你 明天 空 不 空", "空", "kong4"], ["这 瓶子 空 不 空", "空", "kong1"],
    ["空着手 去", "空着手", "kong1 zhe5 shou3"], ["空著手", "空著手", "kong1 zhe5 shou3"],
    ["空地導彈", "空地導彈", "kong1 di4 dao3 dan4"], ["一 块 空地", "空地", "kong4 di4"],
    ["告訴 我", "告訴", "gao4 su5"], ["讲 故事", "故事", "gu4 shi5"], ["去 京都", "京都", "jing1 du1"],
    ["地方 政府", "地方", "di4 fang1"], ["好 地方", "地方", "di4 fang5"],
    ["幾 戶 人家", "人家", "ren2 jia1"], ["別人 的 東西 還給 人家", "人家", "ren2 jia5"],
    ["我 琢磨 一下", "琢磨", "zuo2 mo5"], ["琢磨 玉石", "琢磨", "zhuo2 mo2"],
    ["教會 了 我", "教會", "jiao1 hui4"], ["教会 办 的 学校", "教会", "jiao4 hui4"],
    ["我 待 了 三 个 晚上", "待", "dai1"], ["待 在 家", "待", "dai1"],
    ["待 了 好几年", "待", "dai1"],
    ["没 精神", "精神", "jing1 shen5"], ["老子 的 思想", "老子", "lao3 zi3"],
    ["老子 不 干 了", "老子", "lao3 zi5"], ["老子 不 干 了", "干", "gan4"],
    ["毛巾 还 没 干", "干", "gan1"], ["去 廟 裡 拜拜", "拜拜", "bai4 bai5"],
    ["明天见 ， 拜拜", "拜拜", "bai2 bai2"],
    ["喝 了 两 杯 白干", "白干", "bai2 gan1"], ["白干 了 一 天", "白干", "bai2 gan4"],
    ["這 幾 個 小時 總算 沒 白乾", "白乾", "bai2 gan4"], ["半 天 都 白乾 了", "白乾", "bai2 gan4"],
    ["洗 过 手", "过", "guo5"], ["沒 失 過 手", "過", "guo5"], ["我 没 过 手", "过手", "guo4 shou3"],
    ["不 喝 白乾 了", "白乾", "bai2 gan1"], ["這 酒 是 白乾", "白乾", "bai2 gan1"],
    ["慢慢 地 走", "地", "de5"], ["高興 地 笑", "地", "de5"], ["閒 著", "著", "zhe5"],
    ["看 著 我", "著", "zhe5"], ["看 着 手里 的 书", "着", "zhe5"], ["站 著", "著", "zhe5"],
    ["他 還 睡 著 呢", "著", "zhe5"], ["她 還 睡着 呢", "睡着", "shui4 zhe5"],
    ["他 還 睡著 呢", "睡著", "shui4 zhe5"], ["孩子 睡著 了", "睡著", "shui4 zhao2"],
    ["沿著 這條 路", "沿著", "yan2 zhe5"], ["列為 重點", "列為", "lie4 wei2"],
    ["他 找 不 着", "着", "zhao2"], ["著火", "著火", "zhao2 huo3"], ["著手", "著手", "zhuo2 shou3"],
    ["穿著 打扮", "穿著", "chuan1 zhuo2"], ["穿 著 外套", "著", "zhe5"], ["著名", "著名", "zhu4 ming2"],
    ["数数 看", "数数", "shu3 shu5"], ["會 數數", "數數", "shu3 shu4"], ["你 数 十 下", "数", "shu3"],
    ["我 打 过 他 电话", "过", "guo5"], ["数 不 完", "不", "bu5"],
    ["吃 过 饭", "过", "guo5"], ["去 過 日本", "過", "guo5"],
    ["我 过 得 挺 好", "得", "de5"], ["花 得 值", "得", "de5"], ["他 拍 得 好", "得", "de5"],
    ["你 要 不 要", "不", "bu5"], ["該 不 該", "不", "bu5"], ["我 买 不 到", "不", "bu5"],
    ["帶 不 動", "不", "bu5"], ["跑 不 掉", "不", "bu5"], ["去 不 了", "了", "liao3"],
    ["複製 不 了", "不", "bu5"], ["登录 不 了", "了", "liao3"],
    ["他 的 下场", "下场", "xia4 chang5"], ["球員 受傷 下場", "下場", "xia4 chang3"],
    ["一 分 之 差", "差", "cha1"], ["还 差 两 分", "差", "cha4"],
    ["水 分子 的 模型", "分子", "fen1 zi3"], ["分母 和 分子", "分子", "fen1 zi3"],
    ["这 谁 顶 得 住", "谁", "shei2"], ["這 是 誰 的", "誰", "shei2"],
    ["可不 嘛", "可不", "ke3 bu5"],
    ["这 首 歌 出圈 了", "出圈", "chu1 quan1"], ["猪舍 出圈", "出圈", "chu1 juan4"],
    ["做 得 到", "得", "de5"], ["买 得 到", "得", "de5"], ["你 走 得 了", "了", "liao3"],
    ["我 停 不 下來", "下來", "xia4 lai5"], ["答 不 上来", "上来", "shang4 lai5"],
    ["这 条 路 很 长", "长", "chang2"], ["说 起来", "起来", "qi3 lai5"], ["猜 出來", "出來", "chu1 lai5"],
    ["應付 得 來", "應付", "ying4 fu5"], ["什么 意思", "意思", "yi4 si5"],
    ["掉 下來", "下來", "xia4 lai5"], ["算 进去", "进去", "jin4 qu5"], ["一通 電話", "一通", "yi4 tong1"],
    ["我 只 想", "只", "zhi3"], ["那 只 猫", "只", "zhi1"], ["他 長 得 帥", "長", "zhang3"],
    ["在 路 上车", "上车", "shang4 che1"], ["他 上車", "上車", "shang4 che1"], ["第 三 行 字", "行", "hang2"]
  ];
  for (const [input, term, expected] of cases) {
    for (const mode of ["num", "symbol"]) {
      const parts = input.split(" ").map(mandarin);
      const partsBefore = structuredClone(parts);
      const t = joinMandarinSpoken(parts, mode).find(word => word.origin === term);
      const syllables = expected.split(" ").map(s => formatPinyinReading(s, mode));
      assert.equal(t?.pinyin, syllables.join(" "), input);
      assert.deepEqual(t?.separation.map(s => s.pinyin), syllables);
      assert.deepEqual(parts, partsBefore);
    }
  }
  const custom = {...mandarin("起来"), userDictionarySource: "manual", pinyin: "custom"};
  const modal = joinMandarinSpoken(["玩", "不", "了", "了"].map(mandarin));
  assert.deepEqual(modal.slice(1).map(t => t.pinyin), ["bu5", "liao3", "le5"]);
  for (const text of ["我 得 了 奖", "他 赢得 了 比赛", "他 赢 得 了 冠军", "他 不 去 了", "他 走 了"]) {
    const parts = text.split(" ").map(s => s === "了" ? {...mandarin(s), pinyin: "le5"} : mandarin(s));
    assert.equal(joinMandarinSpoken(parts).find(t => t.origin === "了")?.pinyin, "le5", text);
  }
  assert.equal(joinMandarinSpoken([mandarin("说"), custom])[1], custom);
  assert.deepEqual(joinMandarinSpoken([mandarin("你"), mandarin("进去")]), [mandarin("你"), mandarin("进去")]);
});

test("Mandarin chat phrases have to fit the current clause, in both scripts", () => {
  const join = (line: string) => surfaces(joinMandarinSpoken(line.split(" ").map(mandarin)));
  for (const [input, expected] of [
    ["这 局 终于 吃 鸡 了", "这 局 终于 吃鸡 了"],
    ["晚上 上線 一起 吃 雞 嗎", "晚上 上線 一起 吃雞 嗎"],
    ["真 牛 逼 ！", "真 牛逼 ！"], ["太 牛 掰 了", "太 牛掰 了"],
    ["我 服 了 ！", "我 服了 ！"], ["輸 了 我 認 了", "輸 了 我 認了"],
    ["閉 著 眼", "閉 著 眼"]
  ]) assert.deepEqual(join(input), expected.split(" "), input);
  for (const input of [
    "昨晚 吃 鸡 ， 今晚 吃 鱼", "打完 游戏 ， 去 吃 鸡", "想 玩 吃 雞 蛋", "玩 累 了 吃 鸡 肉",
    "我 服 了 两 片 药", "你 說 服 了 我", "他 承 認 了", "你 不 配 合", "我 認 了 三 個 字"
  ]) assert.deepEqual(join(input), input.split(" "), input);
  const custom = {...mandarin("鸡"), userDictionaryId: "custom"};
  const tokens = [mandarin("这局"), mandarin("吃"), custom];
  assert.deepEqual(joinMandarinSpoken(tokens), tokens);
});

test("Mandarin spoken entries preserve the original script, tone format, protected words and quantity boundaries", () => {
  for (const row of zh) {
    for (const form of [row.surface, row.traditional].filter(Boolean) as string[]) {
      assert.ok(row.hint.length <= Math.min(form.length * 7, 24));
      if ("senseKeywords" in row && row.senseKeywords && !("joinWhenSplit" in row && row.joinWhenSplit)) {
        const native = {...mandarin(form), pinyin: "native"};
        assert.equal(joinMandarinSpoken([native])[0], native);
        continue;
      }
      for (const tone of ["symbol", "num"]) {
        const joined = joinMandarinSpoken(Array.from(form, mandarin), tone);
        assert.deepEqual(surfaces(joined), [form]);
        const expected = changedTones(form, row.reading.split(" ")).map(value => formatPinyinReading(value, tone));
        assert.equal(joined[0].pinyin, expected.join(" "));
        assert.deepEqual(joined[0].separation.map(part => part.pinyin), expected);
        assert.equal(joined[0].separation.map(part => part.main).join(""), form);
      }
    }
  }
  assert.deepEqual(surfaces(joinMandarinSpoken(["两倍", "速"].map(mandarin))), ["两", "倍速"]);
  assert.deepEqual(surfaces(joinMandarinSpoken(["走", "下", "路"].map(mandarin))), ["走", "下路"]);
  assert.deepEqual(surfaces(joinMandarinSpoken(["看", "下", "路"].map(mandarin))), ["看", "下", "路"]);
  assert.deepEqual(surfaces(joinMandarinSpoken(["位置", "前", "投", "能", "擊殺"].map(mandarin))),
    ["位置", "前投", "能", "擊殺"]);
  assert.deepEqual(surfaces(joinMandarinSpoken(["一个打", "包", "盒"].map(mandarin))), ["一个", "打包盒"]);
  for (const words of [
    ["两倍", "的", "钱"].map(mandarin), ["一半", "糖"].map(mandarin), ["取件码头"].map(mandarin),
    [{...mandarin("取件"), userDictionaryId: "123"}, mandarin("码")],
    [mandarin("两倍"), {...mandarin("速"), userDictionarySource: "manual"}],
    [{...mandarin("两倍"), userDictionaryId: "123"}, mandarin("速")],
  ]) assert.deepEqual(joinMandarinSpoken(words), words);
});

test("productive grammar remains selectable when an exact phrase definition exists", () => {
  const verbs = ["食べている", "て", "いる", "洗って", "から", "ちょっと", "待って"].map(japanese);
  assert.deepEqual(joinJapaneseSpoken(verbs), verbs);
  const choices = ["會", "唔", "會", "落雨"].map(cantonese);
  assert.deepEqual(joinCantoneseSpoken(choices), choices);
});

test("Mandarin distinguishes phone lag, cards, shipping, chat prompts and pickup from literal alternatives", () => {
  const forms = (...parts: string[]) => surfaces(joinMandarinSpoken(parts.map(mandarin)));
  assert.deepEqual(forms("手机卡", "了"), ["手机", "卡", "了"]);
  assert.deepEqual(forms("手機卡", "頓"), ["手機", "卡頓"]);
  assert.deepEqual(forms("手机", "卡", "不", "卡"), ["手机", "卡", "不", "卡"]);
  assert.deepEqual(forms("这", "张", "手机", "卡", "不好用"), ["这", "张", "手机卡", "不好用"]);
  assert.deepEqual(forms("張", "卡", "包", "郵"), ["張", "卡", "包郵"]);
  assert.deepEqual(forms("抽", "卡包"), ["抽", "卡包"]);
  assert.deepEqual(forms("弹幕", "扣", "一", "！"), ["弹幕", "扣一", "！"]);
  assert.deepEqual(forms("扣", "一", "百", "分"), ["扣", "一", "百", "分"]);
  assert.deepEqual(forms("去取", "餐", "口"), ["去", "取餐口"]);
  assert.deepEqual(forms("去取", "件", "碼"), ["去", "取件碼"]);
  assert.deepEqual(forms("自行", "去取"), ["自行", "去取"]);
  for (const words of [
    [{...mandarin("手机卡"), userDictionaryId: "mine"}, mandarin("了")],
    [mandarin("手機卡"), {...mandarin("頓"), userDictionarySource: "custom"}],
    [mandarin("去取"), {...mandarin("件"), userDictionaryId: "other"}]
  ]) assert.deepEqual(joinMandarinSpoken(words), words);
});

test("Mandarin reactions respect clause boundaries, negation and literal verbs", () => {
  const forms = (...parts: string[]) => surfaces(joinMandarinSpoken(parts.map(mandarin)));
  assert.deepEqual(forms("我", "去", "！", "我", "靠", "，"), ["我去", "！", "我靠", "，"]);
  assert.deepEqual(forms("嘴上", "说", "不", "来"), ["嘴上", "说", "不", "来"]);
  assert.deepEqual(forms("方言", "我", "說", "不", "來"), ["方言", "我", "說不來"]);
  assert.deepEqual(forms("我", "看", "不", "清楚"), ["我", "看", "不", "清楚"]);
  assert.deepEqual(forms("我", "不", "清楚"), ["我", "不清楚"]);
  assert.deepEqual(forms("完", "了", "，", "走", "起", "！"), ["完了", "，", "走起", "！"]);
  assert.deepEqual(forms("去", "占", "点", "吧"), ["去", "占点", "吧"]);
  assert.deepEqual(forms("佔", "點", "模式"), ["佔點", "模式"]);
  assert.deepEqual(forms("不", "太", "好", "了"), ["不太好", "了"]);
  assert.deepEqual(forms("太", "好", "了"), ["太好了"]);
  assert.deepEqual(forms("好", "的", "，", "是", "吧", "？"), ["好的", "，", "是吧", "？"]);
  assert.deepEqual(forms("好", "的", "办法"), ["好", "的", "办法"]);
  assert.deepEqual(forms("是", "吧", "台"), ["是", "吧", "台"]);
  assert.deepEqual(forms("这", "玩意", "儿"), ["这玩意儿"]);
  assert.deepEqual(forms("說", "真", "的"), ["說真的"]);
  assert.deepEqual(forms("这", "新人", "有点", "东西", "啊"), ["这", "新人", "有点东西", "啊"]);
  assert.deepEqual(forms("空", "N", "接", "空", "上"), ["空N", "接", "空上"]);
  assert.deepEqual(forms("用", "上", "B", "回", "场"), ["用", "上B", "回场"]);
  assert.deepEqual(forms("看", "得", "懂吗"), ["看得懂", "吗"]);
  assert.deepEqual(forms("聽", "不", "懂嗎"), ["聽不懂", "嗎"]);
  assert.deepEqual(forms("我", "靠", "在", "墙上"), ["我", "靠", "在", "墙", "上"]);
  assert.deepEqual(forms("插", "上网", "线"), ["插", "上", "网线"]);
  assert.deepEqual(forms("接", "上網", "線"), ["接", "上", "網線"]);
  assert.deepEqual(forms("给我发", "消息"), ["给", "我", "发消息"]);
  assert.deepEqual(forms("我", "打", "一把"), ["我", "打", "一", "把"]);
  assert.deepEqual(forms("一把", "刀"), ["一", "把", "刀"]);
  assert.deepEqual(forms("我", "算", "了", "两遍"), ["我", "算", "了", "两", "遍"]);
  assert.deepEqual(forms("这", "是", "啥", "东西"), ["这", "是", "啥东西"]);
  // The full phrase is now searchable. 上强 alone names a game move.
  assert.deepEqual(forms("上", "强", "度"), ["上强度"]);
  assert.deepEqual(forms("開始", "上", "強度"), ["開始", "上強度"]);
  for (const parts of [
    ["我", "去", "北京"], ["我", "去", "。"], ["你", "讓", "我", "去", "！"],
    ["他", "妈", "的", "车"], ["我", "吃", "完", "了"], ["我", "算", "了", "两", "遍"], ["不", "对", "吧"],
    ["不", "行", "吧"], ["別", "來", "吧"], ["走", "起", "來"], ["这", "波", "浪"], ["這", "回", "事"],
    ["这", "回", "合"], ["我", "有点", "东西", "要", "拿"], ["開", "大", "會"], ["占", "点", "便宜"],
    ["占", "点", "空间"], ["佔", "點", "時間"], ["拆", "包", "装"], ["拆", "包裹"], ["加", "群主"],
    ["音量", "开", "大", "点"], ["把", "風扇", "開", "大"], ["再", "来", "一", "把", "刀"],
    ["你", "上", "B", "站"], ["上", "B", "班"], ["加", "上", "强", "度"], ["上", "强", "制"], ["空", "下", "半", "天"],
    ["快", "退", "出"], ["快", "退", "货"], ["收", "手", "机"], ["收", "手", "续费"],
    ["我", "还", "可以", "去"], ["我", "天", "天"], ["给我发", "件人"], ["我", "上网", "查"], ["接", "上網", "線路"]
  ]) assert.deepEqual(forms(...parts), parts);
  for (const words of [
    [{...mandarin("給我發"), userDictionarySource: "mine"}, mandarin("消息")],
    [mandarin("给我发"), {...mandarin("消息"), userDictionaryId: "mine"}],
    [mandarin("看"), mandarin("得"), {...mandarin("懂吗"), userDictionaryId: "mine"}],
    [{...mandarin("看"), userDictionarySource: "mine"}, mandarin("得"), mandarin("懂吗")]
  ]) assert.deepEqual(surfaces(joinMandarinSpoken(words)), surfaces(words));
});

test("Mandarin fighting game moves leave unrelated sports, time and location words intact", () => {
  const forms = (...parts: string[]) => surfaces(joinMandarinSpoken(parts.map(mandarin)));
  assert.deepEqual(forms("明天", "见", "！"), ["明天见", "！"]);
  assert.deepEqual(forms("他", "用", "前", "投"), ["他", "用", "前投"]);
  assert.deepEqual(forms("接", "了", "個", "後", "投"), ["接", "了", "個", "後投"]);
  assert.deepEqual(forms("一", "拳击", "飞"), ["一", "拳", "击飞"]);
  assert.deepEqual(forms("一", "拳擊", "飛"), ["一", "拳", "擊飛"]);
  assert.deepEqual(forms("我", "玩法", "师"), ["我", "玩", "法师"]);
  assert.deepEqual(forms("我", "玩", "法", "師"), ["我", "玩", "法師"]);
  assert.deepEqual(forms("对阵", "表出来", "了"), ["对阵表", "出来", "了"]);
  assert.deepEqual(forms("對陣", "表出來", "了"), ["對陣表", "出來", "了"]);
  for (const words of [
    [mandarin("玩法"), {...mandarin("师"), userDictionarySource: "custom"}],
    [{...mandarin("玩法"), userDictionaryId: "x"}, mandarin("師")],
    [mandarin("对阵"), {...mandarin("表出来"), userDictionaryId: "y"}]
  ]) assert.deepEqual(joinMandarinSpoken(words), words);
  for (const words of [
    ["手機", "上", "投", "了", "票"], ["下车", "后", "投", "了", "几球"], ["我", "看", "拳击", "比赛"],
    ["拿", "出", "盾", "牌"], ["放", "下", "包"], ["明天", "见", "他"], ["明天", "見", "面"],
    ["受", "身体", "影响"], ["他", "受", "身高", "限制"], ["朝", "上", "投"], ["我", "喜歡", "拳擊"],
    ["新的", "玩法"], ["玩法", "师傅", "教", "的"]
  ]) assert.deepEqual(forms(...words), words);
  for (const i of [0, 1, 2]) {
    const words = ["一", "拳击", "飞"].map((part, n) => n === i ? {...mandarin(part), userDictionaryId: "x"} : mandarin(part));
    assert.deepEqual(joinMandarinSpoken(words), words);
  }
});

test("Mandarin 得, 还 and 没 keep their context-sensitive tones in the word and ruby", () => {
  for (const mode of ["num", "symbol"]) {
    for (const [parts, index, expected] of [
      [["你", "得", "走"], 1, "dei3"], [["他", "跑", "得", "快"], 2, "de5"], [["我", "得", "了", "奖"], 1, "de2"],
      [["我", "得来", "杯", "咖啡"], 1, "dei3"], [["我", "應付", "得來"], 2, "de5"],
      [["能", "进", "得来", "吗"], 2, "de5"],
      [["我", "还", "钱"], 1, "huan2"], [["把", "筆", "還", "給", "我"], 2, "huan2"],
      [["我", "没", "收到"], 1, "mei2"], [["他", "沒", "收招"], 1, "mei2"]
    ] as const) {
      const original = parts.map(mandarin);
      const token = joinMandarinSpoken(original, mode)[index];
      const pinyin = formatPinyinReading(expected, mode);
      assert.equal(token.pinyin, pinyin);
      assert.deepEqual(token.separation, [{main: parts[index][0], pinyin}]);
      assert.deepEqual(original, parts.map(mandarin));
    }
    for (const words of [
      [mandarin("我"), {...mandarin("得"), userDictionaryId: "x"}, mandarin("走")],
      [{...mandarin("没"), userDictionaryId: "mine"}, mandarin("收到")],
      ["他", "还", "给", "我", "买", "了", "票"].map(mandarin),
      ["我", "還", "想", "去"].map(mandarin)
    ]) assert.deepEqual(joinMandarinSpoken(words, mode), words);
  }
});

test("reviewed Mandarin fusions open as independent lookups without changing tones or personal words", () => {
  for (const [word, reading, expected] of [
    ["我会", "wo3 hui4", ["我", "会"]], ["這場", "zhè chǎng", ["這", "場"]],
    ["第一局", "di4 yi1 ju2", ["第一", "局"]], ["幾局", "jǐ jú", ["幾", "局"]],
    ["第五局", "di4 wu3 ju2", ["第五", "局"]], ["第六場", "dì liù chǎng", ["第", "六", "場"]],
    ["今天天气", "jin1 tian1 tian1 qi4", ["今天", "天气"]], ["玩遊戲", "wán yóu xì", ["玩", "遊戲"]],
    ["别跟我", "bie2 gen1 wo3", ["别", "跟", "我"]], ["跑得快", "pao3 de5 kuai4", ["跑", "得", "快"]]
  ] as const) {
    const token = {origin: word, pinyin: reading, part: "m",
      separation: Array.from(word, (main, i) => ({main, pinyin: reading.split(" ")[i]}))};
    const result = joinMandarinSpoken([token]);
    assert.deepEqual(surfaces(result), expected);
    assert.deepEqual(result.flatMap(t => t.separation), token.separation);
    assert.equal(result.map(t => t.pinyin).join(" "), reading);
    const keep = [{...token, userDictionaryId: "x"}, {...token, userDictionarySource: "manual"},
      {...token, counterReading: "x"}, {...token, separation: []}, {...token, separation: token.separation.slice().reverse()}];
    assert.deepEqual(joinMandarinSpoken(keep), keep);
  }
  const unrelated = ["一半", "一场", "局面", "全场", "两点", "半场"].map(mandarin);
  assert.deepEqual(joinMandarinSpoken(unrelated), unrelated);
});

test("Japanese questions and clipped reactions repair whole token boundaries without splitting longer words", () => {
  const forms = (...words: string[]) => surfaces(joinJapaneseSpoken(words.map(japanese)));
  assert.deepEqual(forms("次", "は", "い", "つ", "です", "か"), ["次", "は", "いつ", "です", "か"]);
  assert.deepEqual(forms("まじ", "っす", "か", "？"), ["まじっすか", "？"]);
  assert.deepEqual(forms("いっつも", "通り"), ["いっつも通り"]);
  const longer = ["あいつ", "ついつい", "いつも", "い", "つつ", "音", "つき"];
  assert.deepEqual(forms(...longer), longer);
  const mine = [japanese("い"), {...japanese("つ"), userDictionaryId: "mine"}];
  assert.deepEqual(joinJapaneseSpoken(mine), mine);
});

test("pack compounds are one click while productive grammar and larger tokens survive", () => {
  const words = ["コメント", "欄", "の", "配信", "者", "と", "一緒", "に", "行く", "かも", "しれない"];
  const joined = joinJapaneseSpoken(words.map(japanese));
  assert.deepEqual(surfaces(joined), ["コメント欄", "の", "配信者", "と", "一緒", "に", "行く", "かもしれない"]);
  assert.equal(joined[0].hiragana, "こめんとらん");
  assert.equal(joined[0].separation.map(s => s.main).join(""), "コメント欄");
  assert.equal(joined[2].pos, "名詞-一般");
  const native = ["今日", "は", "三", "人", "で", "えっ", "と", "言った", "配信者", "配信", "者数"].map(japanese);
  assert.deepEqual(joinJapaneseSpoken(native), native);
  assert.deepEqual(surfaces(joinCantoneseSpoken(
    ["唔", "好意思", "，", "睇", "吓", "我", "搵", "到", "咗", "未"].map(cantonese))),
    ["唔好意思", "，", "睇", "吓", "我", "搵到", "咗", "未"]);
  assert.deepEqual(surfaces(joinCantoneseSpoken(["等", "下", "個", "星期"].map(cantonese))), ["等", "下", "個", "星期"]);
  assert.deepEqual(surfaces(joinCantoneseSpoken(["等", "下", "，", "等", "一下"].map(cantonese))), ["等下", "，", "等一下"]);
});

test("Cantonese painting, talking to someone and fan works keep distinct boundaries", () => {
  const cut = (words: string[], personal = "") => correctChineseBoundaries(
    words.map(s => ({s})), "yue", new Map([[personal, true]])).map(t => t.s);
  assert.deepEqual(cut(["唔好", "同人", "講"]), ["唔好", "同", "人", "講"]);
  assert.deepEqual(cut(["同人", "打機"]), ["同", "人", "打機"]);
  assert.deepEqual(cut(["同人", "打機"], "同人"), ["同人", "打機"]);
  assert.deepEqual(cut(["畫", "同人", "圖"]), ["畫", "同人", "圖"]);
  assert.deepEqual(cut(["同人", "小說"]), ["同人", "小說"]);
  assert.deepEqual(cut(["學", "畫畫"]), ["學", "畫畫"]);
  const line = cut(["呢", "幅", "畫畫", "得", "好", "靚"]);
  assert.deepEqual(line, ["呢", "幅", "畫", "畫", "得", "好", "靚"]);
  for (const tone of ["num", "symbol"]) {
    const tokens = joinCantoneseSpoken(line.map(cantonese), tone);
    assert.equal(lineUsage(tokens, "畫"), undefined);
    for (const [i, sound] of [[0, "nei1"], [2, "waa2"], [3, "waak6"]] as const) {
      assert.equal(tokens[i].jyutping, formatJyutpingReading(sound, tone));
      assert.equal(tokens[i].separation[0].jyutping, tokens[i].jyutping);
    }
  }
});

test("Cantonese weekdays stay distinct from times, quantities and ongoing actions", () => {
  const cut = (line: string, personal = "") => joinCantoneseSpoken(
    correctChineseBoundaries(line.split(" ").map(s => ({s})), "yue", new Map([[personal, true]]))
      .map(({s}) => cantonese(s)));
  for (const day of "一二三四五六日") {
    const words = cut("今個星期 " + day + " 見");
    assert.deepEqual(surfaces(words), ["今", "個", "星期" + day, "見"]);
    assert.equal(lineUsage(words, "今"), "current");
    assert.equal(lineUsage(cut("上 個 星期" + day), "上"), "previous");
    assert.equal(lineUsage(cut("下 個 禮拜" + day), "下"), "next");
  }
  for (const line of ["今個星期 三 個 人", "今個星期 三 點鐘", "今個星期 一 共有", "今個星期 三 次"]) {
    assert.deepEqual(surfaces(cut(line)), line.split(" "));
  }
  assert.deepEqual(surfaces(cut("今個星期 二", "星期二")), ["今個星期", "二"]);
  assert.equal(lineUsage(cut("上 一 層 樓"), "上"), "goUp");
  assert.equal(lineUsage(cut("上 一 場 比賽"), "上"), "previous");
  assert.equal(lineUsage(cut("一 梳 蕉"), "梳"), "bunch");
  assert.equal(lineUsage(cut("呢 把 梳"), "梳"), undefined);
  assert.equal(cut("佢 匿 咗 入 房")[1].jyutping, "nei1");
  assert.equal(lineUsage(cut("匿 名"), "匿"), undefined);
  assert.equal(lineUsage(cut("唔好 寸 人"), "寸"), "taunt");
  assert.equal(lineUsage(cut("你 把口 咁 寸"), "寸"), "snarky");
  assert.equal(lineUsage(cut("幾 寸 長"), "寸"), undefined);
});

test("Cantonese writing terms stay distinct from clock times, courses and actions", () => {
  const cut = (line: string) => joinCantoneseSpoken(
    correctChineseBoundaries(line.split(" ").map(s => ({s})), "yue", new Map()).map(({s}) => cantonese(s)));
  for (const term of ["四點底", "豎心旁", "人字旁", "言字旁"]) {
    assert.deepEqual(surfaces(cut("係 " + Array.from(term).join(" "))), ["係", term]);
  }
  assert.deepEqual(surfaces(cut("有 個人 字 旁")), ["有", "個", "人字旁"]);
  assert.deepEqual(surfaces(cut("個人 資料")), ["個人", "資料"]);
  assert.deepEqual(surfaces(cut("冇計 錯")), ["冇", "計", "錯"]);
  assert.deepEqual(surfaces(cut("冇計 啦")), ["冇計", "啦"]);
  assert.deepEqual(surfaces(cut("去飲 水")), ["去", "飲", "水"]);
  assert.deepEqual(surfaces(cut("去 飲杯 嘢")), ["去", "飲", "杯", "嘢"]);
  assert.deepEqual(surfaces(cut("去飲 凍 咖啡")), ["去", "飲", "凍", "咖啡"]);
  assert.deepEqual(surfaces(cut("星期日 去飲")), ["星期日", "去飲"]);
  assert.deepEqual(surfaces(cut("你 話 係咪 先 ？")), ["你", "話", "係咪先", "？"]);
  assert.deepEqual(surfaces(cut("係咪先 去 食飯")), ["係咪", "先", "去", "食飯"]);
  const personal = [{s: "個人"}, {s: "字"}, {s: "旁"}];
  assert.deepEqual(correctChineseBoundaries(personal, "yue", new Map([["個人", true]])), personal);
  assert.equal(lineUsage(cut("我 四 點 到"), "點"), "time");
  assert.equal(lineUsage(cut("我 用 速成 打 呢 個 字"), "打"), "typeText");
  assert.equal(lineUsage(cut("倉頡 同 速成"), "倉頡"), "cangjieInput");
  assert.equal(lineUsage(cut("倉頡 造 字"), "倉頡"), undefined);
  assert.equal(lineUsage(cut("裝 咗 速成"), "速成"), "quickInput");
  assert.equal(lineUsage(cut("日文 速成 班"), "速成"), "accelerated");
  assert.equal(lineUsage(cut("用 速成 ， 報 速成 班"), "速成"), undefined);
  for (const [term, line, correct] of [
    ["白讀", "白讀 咗 咁 多 年 書", "白 讀 咗 咁 多 年 書"],
    ["笑點", "亂咁 笑點 得", "亂咁 笑 點 得"],
    ["出戲", "呢 出戲 好 好睇", "呢 出 戲 好 好睇"]
  ]) {
    assert.deepEqual(surfaces(cut(line)), correct.split(" "));
    assert.deepEqual(surfaces(cut(correct)), correct.split(" "));
    assert.deepEqual(surfaces(cut(Array.from(term).join(" "))), [term]);
  }
  assert.equal(lineUsage(cut("嗰 出戲"), "出"), "filmCounter");
  assert.equal(lineUsage(cut("白 讀 咗 咁 多 年 書"), "白"), "inVain");
});

test("Cantonese teasing, pressure and slang depend on their neighbours", () => {
  const usage = (line: string, word: string) => lineUsage(line.split(" ").map(cantonese), word);
  assert.equal(usage("你 仲 嚟 抽水", "抽水"), "takeDig");
  assert.equal(usage("間 公司 抽水 賣 廣告", "抽水"), "cashIn");
  assert.equal(usage("地庫 水浸 又 嚟 抽水", "抽水"), "pumpWater");
  assert.equal(usage("開 抽水 泵", "泵"), "waterPump");
  assert.equal(usage("抽水 泵 ， 網民 趁機 抽水", "抽水"), undefined);
  assert.equal(usage("佢 屈 我 出貓", "屈"), "frame");
  assert.equal(usage("屈 我 請食飯", "屈"), "pressure");
  assert.equal(usage("屈 佢 隻 手指", "屈"), undefined);
  assert.equal(usage("呢 款 手機", "款"), "model");
  assert.equal(usage("我 哋 好 夾", "夾"), "matched");
  assert.equal(usage("畀 門 夾 親", "夾"), "pinched");
  assert.equal(usage("食 咩 自己 夾", "夾"), "pickFood");
  assert.equal(usage("點 都 諗 唔 通", "通"), "figureOut");
  assert.equal(usage("我 打 咗 幾 次 都 唔 通", "打"), "phoneCall");
  assert.equal(usage("我 打 咗 幾 次 都 唔 通", "通"), "getThrough");
  assert.equal(usage("條 路 終於 通 返", "通"), "getThrough");
  assert.equal(usage("一 碗 火腿 通", "通"), undefined);
  assert.deepEqual(surfaces(joinCantoneseSpoken(["隻", "手", "指", "痛"].map(cantonese))), ["隻", "手指", "痛"]);
  assert.deepEqual(surfaces(joinCantoneseSpoken(["用", "手", "指", "住"].map(cantonese))), ["用", "手", "指", "住"]);
});

test("negative Cantonese expressions keep question and result boundaries", () => {
  const cut = (line: string) => surfaces(joinCantoneseSpoken(line.split(" ").map(cantonese)));
  for (const [line, result] of [
    ["唔 通 我 記 錯", "唔通 我 記 錯"],
    ["諗 唔 通 點解", "諗唔通 點解"],
    ["打 唔 通 呀", "打唔通 呀"],
    ["唔 怪之得 你", "唔怪之得 你"],
    ["我 唔 多 鍾意", "我 唔多 鍾意"],
    ["好 唔 抵 呀", "好 唔抵 呀"],
    ["佢 唔 抵得 我", "佢 唔抵得 我"],
    ["冇 得 退", "冇得 退"],
    ["今 場 冇 得 分", "今 場 冇 得分"]
  ]) assert.deepEqual(cut(line), result.split(" "));
  for (const line of ["仲 唔 通", "言語 唔 通", "條 路 唔 通", "多 唔 多 人", "唔 多 啲", "抵 唔 抵",
    "唔 抵 得 住", "冇 得 揀", "有冇 得 試"]) assert.deepEqual(cut(line), line.split(" "));
});

test("Cantonese gaming uses the borrowed pronunciation of 呢 without swallowing a demonstrative", () => {
  const cut = (line: string) => joinCantoneseSpoken(line.split(" ").map(cantonese));
  assert.equal(cut("就 升 呢 喇")[1].jyutping, "sing1 le1");
  assert.equal(cut("升 咗 呢 喎")[2].jyutping, "le1");
  assert.deepEqual(surfaces(cut("升 呢 個 人")), ["升", "呢", "個", "人"]);
  assert.equal(cut("升 咗 呢 個 人")[2].jyutping, "nei1");
  assert.equal(lineUsage(cut("爆 咗 機"), "機"), "videoGame");
  assert.equal(lineUsage(cut("打爆 咗 機"), "打爆"), "beatGame");
  assert.equal(lineUsage(cut("打爆 咗 部 機"), "打爆"), undefined);
  const fix = (line: string) => correctChineseBoundaries(line.split(" ").map(s => ({s})), "yue", new Map()).map(t => t.s);
  assert.deepEqual(fix("成 班機 迷 入嚟"), ["成", "班", "機迷", "入嚟"]);
  assert.deepEqual(fix("今日 班機 迷路"), ["今日", "班機", "迷路"]);
  assert.equal(lineUsage(cut("隻 手 掣 駁 唔 到"), "手掣"), "gamepad");
  assert.equal(lineUsage(cut("拉 手掣"), "手掣"), "handbrake");
  assert.equal(lineUsage(cut("泊 好 車"), "泊"), "park");
  assert.equal(lineUsage(cut("條 片 回帶 到 呢度"), "回帶"), "reviewClip");
  assert.equal(lineUsage(cut("幫 架車 打氣"), "打氣"), "inflate");
  assert.equal(lineUsage(cut("去 睇波 打氣"), "打氣"), undefined);
  assert.deepEqual(surfaces(cut("今次 食 白果 喇")), ["今次", "食白果", "喇"]);
  assert.deepEqual(surfaces(cut("食 白果 腐竹 糖水")), ["食", "白果", "腐竹", "糖水"]);
});

test("a failed exam and an order of rice noodles give 炒粉 different meanings", () => {
  const usage = (line: string, focus: string) => lineUsage(line.split(" ").map(cantonese), focus);
  assert.equal(usage("今次 實 炒粉 喇", "實"), "forSure");
  assert.equal(usage("份 卷 好 難 實 炒粉", "炒粉"), "failed");
  assert.equal(usage("早餐 要 碟 炒粉", "炒粉"), "friedNoodles");
  assert.equal(usage("食 牛河 定 炒粉", "炒粉"), "friedNoodles");
  assert.equal(usage("我 買 咗 份 炒粉", "份"), "portion");
  assert.equal(usage("隻 手 捉 實 佢", "實"), undefined);
  assert.equal(usage("睇 咗 生肉 先", "生肉"), "rawVideo");
  assert.equal(usage("切 生肉", "生肉"), undefined);
  assert.equal(usage("等 熟肉", "熟肉"), "subbedVideo");
  assert.equal(usage("切 熟肉", "熟肉"), undefined);
  assert.equal(usage("一 底 雞蛋仔", "底"), "batch");
  assert.equal(usage("兩 粒 魚蛋", "粒"), "roundItem");
  assert.equal(usage("扭 開 個 蓋", "蓋"), "lid");
  assert.equal(usage("蓋 上", "蓋"), "cover");
  const phrase = (line: string) => surfaces(joinCantoneseSpoken(
    correctChineseBoundaries(line.split(" ").map(s => ({s})), "yue", new Map()).map(({s}) => cantonese(s))));
  assert.deepEqual(phrase("手 打魚蛋"), ["手打", "魚蛋"]);
  assert.deepEqual(phrase("我 𠵱 家先 得閒"), ["我", "𠵱家", "先", "得閒"]);
  assert.deepEqual(phrase("手 打 牛 丸"), ["手打", "牛丸"]);
  assert.deepEqual(phrase("用 手 打 佢"), ["用", "手", "打", "佢"]);
  assert.deepEqual(phrase("用 手 打字"), ["用", "手", "打字"]);
  assert.equal(usage("純 手打", "手打"), "typedManually");
});

test("directions, trade, food and speaking use the same Cantonese words for entrances and exits", () => {
  const use = (s: string) => {
    const words = s.split(" ").map(cantonese);
    return cantoneseUsage(words, words.findIndex(t => t.origin === "出口" || t.origin === "入口"));
  };
  for (const line of ["由 正門 入口 嚟", "二 號 出口", "停車場 入口", "由 呢 個 出口 過嚟"]) {
    assert.equal(use(line), undefined, line);
  }
  assert.equal(use("由 日本 入口 㗎"), "importGoods");
  assert.equal(use("啲 貨 主要 出口 去 歐洲"), "exportGoods");
  assert.equal(use("嚿 肉 一 入口 就 溶"), "tasteFood");
  assert.equal(use("講 唔 出口"), "speakOut");
});

test("Cantonese prices and complaints preserve comparisons and physical objects", () => {
  const cut = (line: string, personal = "") => joinCantoneseSpoken(
    correctChineseBoundaries(line.split(" ").map(s => ({s})), "yue", new Map([[personal, true]]))
      .map(({s}) => cantonese(s)));
  for (const line of ["太過 分 喇", "好過 分 喎", "好 過 分 。"]) {
    const parts = cut(line);
    assert.equal(parts[1].origin, "過分");
    assert.equal(parts[1].jyutping, "gwo3 fan6");
  }
  for (const line of ["好過 分手", "好過 分 開", "透過 分析", "兩 嚿 水晶"]) {
    assert.deepEqual(surfaces(cut(line)), line.split(" "));
  }
  assert.deepEqual(surfaces(cut("兩 嚿 水")), ["兩", "嚿水"]);
  assert.deepEqual(surfaces(cut("一 嚿 水 豆腐")), ["一", "嚿", "水豆腐"]);
  assert.deepEqual(surfaces(cut("好過 分 喎", "好過")), ["好過", "分", "喎"]);
  assert.deepEqual(surfaces(cut("見到 真人 先知")), ["見到", "真人", "先", "知"]);
  assert.deepEqual(surfaces(cut("見到 真 人 先知")), ["見到", "真人", "先", "知"]);
  assert.deepEqual(surfaces(cut("講真 話 㗎")), ["講", "真話", "㗎"]);
  assert.deepEqual(surfaces(cut("講真 ，")), ["講真", "，"]);
  const empty = cut("個位 仲係 吉 嘅");
  assert.deepEqual(surfaces(empty), ["個", "位", "仲係", "吉", "嘅"]);
  assert.equal(lineUsage(empty, "吉"), "vacant");
  assert.equal(lineUsage(cut("有冇 吉 位"), "位"), "seat");
  assert.equal(lineUsage(cut("吉 星"), "吉"), undefined);
  assert.deepEqual(surfaces(cut("個位 數")), ["個位", "數"]);
  assert.equal(lineUsage(cut("部 洗 碗 機"), "部"), "device");
  assert.equal(lineUsage(cut("我 唔 撈 喇"), "撈"), "earnLiving");
  assert.deepEqual(surfaces(cut("撈 勻 先 食")), ["撈勻", "先", "食"]);
  assert.equal(lineUsage(cut("撈 埋 啲 汁"), "撈"), "mixing");
  assert.equal(cut("喺 水 度 撈 返")[3].jyutping, "laau4");
});

test("finding out, repeated actions and habitual play keep the right Cantonese boundaries", () => {
  const cut = (line: string, personal = "", tone = "num") => {
    const words = correctChineseBoundaries(line.split(" ").map(s => ({s})), "yue", new Map([[personal, true]]));
    return joinCantoneseSpoken(words.map(({s}) => cantonese(s)), tone);
  };
  for (const word of ["而家", "幾時", "分鐘", "咗", "後尾", "嗰陣", "我"]) {
    const found = cut(word + " 先知");
    assert.deepEqual(surfaces(found), [word, "先", "知"]);
    assert.equal(lineUsage(found, "先"), "onlyThen");
  }
  for (const line of ["嗰 位 先知 講", "一 個 先知", "佢 嘅 先知"]) {
    assert.deepEqual(surfaces(cut(line)), line.split(" "));
  }
  assert.deepEqual(surfaces(cut("先知 先 覺")), ["先知先覺"]);
  assert.equal(lineUsage(cut("同一 座 樓"), "座"), "largeStructures");
  assert.equal(lineUsage(cut("請 入 座"), "座"), undefined);
  assert.equal(lineUsage(cut("得 你 先知"), "先"), "onlyWho");
  assert.deepEqual(surfaces(cut("我 而家 先知", "先知")), ["我", "而家", "先知"]);
  assert.deepEqual(surfaces(cut("行行 出 狀元")), ["行行", "出", "狀元"]);
  for (const tone of ["num", "symbol"]) {
    for (const ha of ["下", "吓"]) {
      const line = cut("行行 " + ha, "", tone);
      assert.deepEqual(surfaces(line), ["行", "行", ha]);
      assert.equal(line[2].jyutping, formatJyutpingReading("haa5", tone));
      assert.equal(cantoneseVariant(ha, lineUsage(line, ha))?.hint, "while");
    }
  }
  assert.equal(lineUsage(cut("吓 ？"), "吓"), undefined);
  assert.equal(lineUsage(cut("坐 吓 先"), "吓"), "brieflyHa");
  assert.equal(lineUsage(cut("行 下 個 站"), "下"), "next");
  assert.equal(lineUsage(cut("散 吓 步"), "散"), "stroll");
  assert.equal(lineUsage(cut("離 咗 婚"), "離"), "divorce");
  assert.equal(lineUsage(cut("踢 開波 㗎"), "開"), "habitual");
  assert.equal(lineUsage(cut("打開 波 㗎"), "打"), "sport");
  assert.equal(lineUsage(cut("食 開 嗰 間"), "開"), "habitual");
  assert.equal(lineUsage(cut("你 著 開 咩 碼"), "著"), "wearAlt");
  assert.deepEqual(surfaces(cut("幾點 開波")), ["幾點", "開波"]);
  assert.deepEqual(surfaces(cut("打開 波鞋 盒")), ["打開", "波鞋", "盒"]);
  assert.deepEqual(surfaces(cut("笑 得分 外 燦爛")), ["笑", "得", "分外", "燦爛"]);
  assert.deepEqual(surfaces(cut("除咗 得分 外")), ["除咗", "得分", "外"]);
  assert.deepEqual(surfaces(cut("笑 得分 外", "得分")), ["笑", "得分", "外"]);
  assert.deepEqual(surfaces(cut("面紅 卜卜")), ["面", "紅卜卜"]);
  assert.deepEqual(surfaces(cut("穩 定落嚟")), ["穩定", "落嚟"]);
});

test("Cantonese dates can straddle statements and meetings without disturbing either noun", () => {
  const cut = (line: string, personal = "") => correctChineseBoundaries(
    line.split(" ").map(s => ({s})), "yue", new Map([[personal, true]])).map(t => t.s).join(" ");
  assert.equal(cut("通知 話明 早 八 點 停水"), "通知 話 明早 八 點 停水");
  assert.equal(cut("佢 話明 早會 返嚟"), "佢 話 明早 會 返嚟");
  assert.equal(cut("佢 話明 晚會 去"), "佢 話 明晚 會 去");
  assert.equal(cut("我 明 早會 通知 你"), "我 明早 會 通知 你");
  assert.equal(cut("佢 話明 年 先 退休"), "佢 話 明年 先 退休");
  assert.equal(cut("我 唔 明 早會 有 咩 用"), "我 唔 明 早會 有 咩 用");
  assert.equal(cut("佢 話明 早 啲 嚟"), "佢 話明 早 啲 嚟");
  assert.equal(cut("佢 話明 早 一 個鐘 到"), "佢 話明 早 一 個鐘 到");
  assert.equal(cut("明 早會 落雨", "早會"), "明 早會 落雨");
  assert.equal(cut("明 早會 落雨", "明早"), "明 早會 落雨");
});

test("Cantonese competition cues preserve everyday senses and the two tones of 到", () => {
  const usage = (s: string, word: string) => lineUsage(s.split(" ").map(cantonese), word);
  assert.equal(usage("落場 一齊 玩", "落場"), "takePart");
  assert.equal(usage("餐廳 下晝 落場 休息", "落場"), undefined);
  assert.equal(usage("你 咪 屈人 呀", "咪"), "forbid");
  assert.equal(usage("你 咪 屈人 呀", "屈人"), "accuseUnfairly");
  assert.equal(usage("佢 又 屈人 畀 錢", "屈人"), "extort");
  assert.equal(usage("呢 場 你 殺到 幾多 個", "場"), "fixture");
  assert.equal(usage("條 毛巾 有味 喎", "有味"), "smells");
  assert.equal(usage("加 少少 鹽 就 有味", "有味"), "hasFlavour");
  const reading = (s: string) => joinCantoneseSpoken(s.split(" ").map(cantonese)).find(t => t.origin === "殺到")?.jyutping;
  assert.equal(reading("對面 殺到 嚟 喇"), "saat3 dou3");
  assert.equal(reading("呢 場 你 殺到 幾多 個"), "saat3 dou2");
});

test("Cantonese stream controls and highlights leave everyday readings intact", () => {
  const usage = (s: string, word: string) => lineUsage(s.split(" ").map(cantonese), word);
  assert.equal(usage("喺 邊個 平台 開 直播", "平台"), "serviceSite");
  assert.equal(usage("單位 連埋 個 細 平台", "平台"), "terrace");
  assert.equal(usage("單位 連埋 個 細 平台", "單位"), "housing");
  assert.equal(usage("長度 嘅 單位", "單位"), undefined);
  assert.equal(usage("睇 返 場 波 嘅 精華", "精華"), "highlights");
  assert.equal(usage("精華 片", "片"), "video");
  assert.equal(usage("茶葉 嘅 精華", "精華"), undefined);
  assert.equal(usage("追 開 邊個 台", "追"), "follow");
  assert.equal(usage("追 開 邊個 台", "台"), "channel");
  assert.equal(usage("舞 台", "台"), undefined);
  assert.equal(usage("開聲 睇片", "開聲"), "unmute");
  assert.equal(usage("我 唔敢 開聲", "開聲"), undefined);
  assert.equal(usage("直播 中", "中"), "active");
  assert.equal(usage("直播 中 國 隊", "中"), undefined);
  assert.equal(usage("收到 銀行 通知", "收到"), "receive");
  assert.equal(usage("好彩 你 提 我", "提"), "remind");
  assert.equal(usage("絆 親", "親"), "injury");
  assert.equal(usage("埋 單 ， 好 呀 ！", "好"), "agree");
  const cut = (input: string[]) => correctChineseBoundaries(input.map(s => ({s})), "yue", new Map()).map(t => t.s);
  assert.deepEqual(cut(["一", "小樽", "水"]), ["一", "小", "樽", "水"]);
  assert.deepEqual(cut(["去", "小樽"]), ["去", "小樽"]);
});

test("Cantonese game stats distinguish HP, time, rates and gear from everyday uses", () => {
  const cut = (line: string) => {
    const words = correctChineseBoundaries(line.split(" ").map(s => ({s})), "yue", new Map());
    return joinCantoneseSpoken(words.map(({s}) => cantonese(s)));
  };
  const hp = cut("我 嘅 生命 值得 返 一點");
  assert.deepEqual(surfaces(hp), ["我", "嘅", "生命", "值", "得返", "一點"]);
  assert.equal(lineUsage(hp, "一點"), "onePoint");
  assert.deepEqual(surfaces(cut("生命 值得 珍惜")), ["生命", "值得", "珍惜"]);
  assert.equal(lineUsage(cut("佢 一點 返 到"), "點"), "time");
  assert.equal(lineUsage(cut("十 點 血"), "點"), "statPoint");
  assert.equal(lineUsage(cut("件 裝 加 攻速"), "裝"), "gear");
  assert.equal(lineUsage(cut("得返 一 格 血"), "格"), "barUnit");
  assert.equal(lineUsage(cut("命中率 有 九成"), "九成"), "ninety");
  assert.equal(lineUsage(cut("九成 係 佢"), "九成"), undefined);
  assert.equal(cut("暴擊 率")[1].jyutping, "leot2");
  assert.equal(lineUsage(cut("傾 吓 偈"), "偈"), "chat");
  assert.equal(lineUsage(cut("副 偈 有 怪 聲"), "偈"), "motor");
});

test("the first syllable of a Cantonese question follows the full word in the current pack", () => {
  for (const tone of ["num", "symbol"]) {
    const words = ["重", "唔", "重要"].map(cantonese);
    words[0].jyutping = formatJyutpingReading("cung5", tone);
    const joined = joinCantoneseSpoken(words, tone);
    assert.deepEqual(surfaces(joined), ["重", "唔", "重要"]);
    assert.equal(joined[0].jyutping, formatJyutpingReading("zung6", tone));
    assert.equal(joined[0].separation[0].jyutping, joined[0].jyutping);
    assert.equal(lineUsage(joined, "唔"), "either");
    assert.equal(cantoneseVariant("重", lineUsage(joined, "重"))?.hint, "matter?");
    const mine = {...words[0], userDictionaryId: "mine"};
    assert.equal(joinCantoneseSpoken([mine, ...words.slice(1)], tone)[0], mine);
    assert.equal(joinCantoneseSpoken([...words.slice(0, 2), words[0]], tone)[0].jyutping, words[0].jyutping);
  }
  assert.equal(lineUsage(["我", "唔", "我哋"].map(cantonese), "唔"), undefined);
  assert.equal(lineUsage(["方", "唔", "方便"].map(cantonese), "唔"), "either");
  assert.equal(lineUsage(["鍾", "，", "唔", "鍾意"].map(cantonese), "鍾"), undefined);
  assert.equal(cantoneseVariant("重", "echo:開唔開心"), undefined);
  assert.equal(cantoneseVariant("重", "echo:重唔重"), undefined);
  assert.equal(cantoneseVariant("鍾", "echo:鍾唔鍾意")?.hint, "like?");
});

test("Cantonese 咪 distinguishes a warning, an obvious result and a microphone in the same line", () => {
  const words = (line: string) => correctChineseBoundaries(line.split(" ").map(s => ({s})), "yue", new Map())
    .map(({s}) => cantonese(s));
  for (const tone of ["num", "symbol"]) {
    const row = joinCantoneseSpoken(words("我 咪話 咗 你 聽 囉 ， 咪 講 啦 ， 個 咪 開 咗 囉"), tone);
    assert.deepEqual(row.filter(t => t.origin === "咪").map(t => t.jyutping),
      ["mai6", "mai5", "mai1"].map(s => formatJyutpingReading(s, tone)));
    assert.equal(lineUsage(row, "咪"), undefined);
  }
  assert.equal(lineUsage(words("你 咪話 畀 佢 知"), "咪"), "forbid");
  assert.equal(lineUsage(words("冇 位 咪 企 住 先 咯"), "咪"), "obvious");
  assert.equal(lineUsage(words("你 咪 扮 瞓 啦"), "咪"), "forbid");
  assert.equal(lineUsage(words("咁 咪 蝦 人"), "咪"), "obvious");
});

test("Cantonese colloquialisms keep their full sense when an extra syllable changes the meaning", () => {
  const words = (line: string) => line.split(" ").map(cantonese);
  assert.deepEqual(surfaces(joinCantoneseSpoken(words("講假 話 呃 人"))), ["講假話", "呃人"]);
  assert.deepEqual(surfaces(joinCantoneseSpoken(words("講真 定 講假"))), ["講真", "定", "講假"]);
  assert.deepEqual(surfaces(joinCantoneseSpoken(words("邊個 話晒 事"))), ["邊個", "話晒事"]);
  assert.deepEqual(surfaces(joinCantoneseSpoken(words("話晒 都係"))), ["話晒", "都係"]);
});

test("Cantonese match commentary distinguishes the bracket, score and taking the field", () => {
  const cut = (line: string, personal = "") => {
    const raw = correctChineseBoundaries(line.split(" ").map(s => ({s})), "yue", new Map([[personal, true]]));
    return joinCantoneseSpoken(raw.map(({s}) => s === personal ? {...cantonese(s), userDictionaryId: "local"} : cantonese(s)));
  };
  assert.deepEqual(surfaces(cut("跌 咗 落敗 者 組")), ["跌", "咗", "落", "敗者組"]);
  assert.deepEqual(surfaces(cut("今 場 落敗")), ["今", "場", "落敗"]);
  assert.deepEqual(surfaces(cut("跌 落敗 者 組", "落敗")), ["跌", "落敗", "者", "組"]);
  assert.deepEqual(surfaces(cut("下場 對 邊個")), ["下", "場", "對", "邊個"]);
  assert.deepEqual(surfaces(cut("冇 好 下場")), ["冇", "好", "下場"]);
  assert.equal(cut("準備 上 場")[1].jyutping, "soeng5 coeng4");
  assert.equal(cut("上場 贏咗 三 比 二")[0].jyutping, "soeng6");
  assert.equal(cut("上 場 比賽")[0].jyutping, "soeng6");
  assert.deepEqual(surfaces(cut("上場 比賽", "上場")), ["上場", "比賽"]);
  assert.equal(lineUsage(cut("呢 場 邊個 對 邊個"), "對"), "versus");
  assert.equal(lineUsage(cut("呢 場 比賽 對 我 好 重要"), "對"), "toward");
  assert.equal(lineUsage(cut("上場 贏 咗 三 比 二"), "比"), "scoreRatio");
  assert.equal(lineUsage(cut("而家 幾 比 幾"), "比"), "scoreRatio");
  assert.equal(lineUsage(cut("三 比 二 大"), "比"), undefined);
  assert.equal(lineUsage(cut("我 比 佢 高"), "比"), undefined);
  assert.equal(lineUsage(cut("一 局 定 勝負"), "定"), "decide");
  assert.equal(lineUsage(cut("你 打 三 局 兩 勝 定 五 局 三 勝"), "打"), "sport");
  assert.equal(cut("打 成 平手")[1].jyutping, "sing4");
  assert.equal(cut("成 場 都 贏 緊")[0].jyutping, "seng4");
  assert.equal(lineUsage(cut("連贏 三 鋪 喇"), "鋪"), "game");
  assert.equal(lineUsage(cut("連輸 咗 四 舖"), "舖"), "gameAlt");
  assert.equal(lineUsage(cut("鋪 好 張 床"), "鋪"), "spread");
  assert.equal(lineUsage(cut("租 間 鋪"), "鋪"), "storefront");
  assert.equal(lineUsage(cut("抽 大 獎"), "大獎"), "prize");
  assert.equal(lineUsage(cut("直 落 三 局"), "直落"), "straight");
  assert.equal(cut("入 頭 三 名")[3].jyutping, "ming4");
  assert.equal(lineUsage(cut("第 二 名"), "名"), "ranking");
  assert.equal(lineUsage(cut("三 名 學生"), "名"), "people");
  assert.equal(lineUsage(cut("你 個 名"), "名"), undefined);
  assert.equal(lineUsage(cut("抽 大獎"), "抽"), "drawLots");
  assert.equal(lineUsage(cut("一 抽 提子"), "抽"), "cluster");
  assert.deepEqual(surfaces(cut("開張 對賽表")), ["開", "張", "對賽表"]);
  assert.deepEqual(surfaces(cut("間 新鋪 開張")), ["間", "新鋪", "開張"]);
  assert.equal(cut("十零 歲")[0].jyutping, "sap6 leng1");
  assert.equal(cut("十零 分鐘")[0].jyutping, "sap6 leng4");
  assert.equal(cut("兩百零 蚊")[1].jyutping, "baak3 leng4");
  assert.deepEqual(surfaces(cut("一百零五 個")), ["一", "百", "零", "五", "個"]);
  assert.deepEqual(surfaces(cut("兩百零 蚊", "兩百零")), ["兩百零", "蚊"]);
  assert.deepEqual(surfaces(cut("一 百 零 五")), ["一", "百", "零", "五"]);
  assert.deepEqual(surfaces(cut("抽 大 獎", "獎")), ["抽", "大", "獎"]);
  assert.deepEqual(surfaces(cut("煮 熟 肉")), ["煮", "熟", "肉"]);
  assert.deepEqual(surfaces(cut("一 直 落 雨")), ["一", "直", "落", "雨"]);
  const intact = {...cantonese("大獎"), jyutping: "custom"};
  assert.equal(joinCantoneseSpoken([intact])[0], intact);
});

test("Cantonese school and clock expressions keep marks, minutes and intensifiers distinct", () => {
  const cut = (line: string, personal = "") => {
    const raw = correctChineseBoundaries(line.split(" ").map(s => ({s})), "yue", new Map([[personal, true]]));
    return joinCantoneseSpoken(raw.map(({s}) => s === personal ? {...cantonese(s), userDictionaryId: "local"} : cantonese(s)));
  };
  assert.deepEqual(surfaces(cut("我 得 八 十分")), ["我", "得", "八十", "分"]);
  assert.equal(lineUsage(cut("我 得 八 十分"), "分"), "score");
  assert.equal(lineUsage(cut("我 得 八 十分"), "得"), "onlyHave");
  assert.equal(lineUsage(cut("我 得 幾多 分"), "得"), "gotPoints");
  assert.equal(lineUsage(cut("我 扣 咗 十分"), "扣"), "deduct");
  assert.equal(lineUsage(cut("佢 輸 咗 一 分"), "分"), "score");
  assert.equal(lineUsage(cut("我 有 幾 分 把握"), "分"), "degree");
  assert.equal(lineUsage(cut("三 分 之 二"), "分"), "fraction");
  assert.equal(lineUsage(cut("先 分 一半"), "分"), "divide");
  assert.equal(lineUsage(cut("我 分 唔 到"), "分"), "tellApart");
  assert.deepEqual(surfaces(cut("我 覺得 十分 重要")), ["我", "覺得", "十分", "重要"]);
  assert.deepEqual(surfaces(cut("一點 十分")), ["一", "點", "十", "分"]);
  assert.deepEqual(surfaces(cut("八 點 三 十分")), ["八", "點", "三十", "分"]);
  assert.equal(lineUsage(cut("我 考 到 八 點 三 十分"), "分"), "minute");
  assert.equal(lineUsage(cut("架 車 七 點 十分 開"), "分"), "minute");
  assert.equal(lineUsage(cut("一點 十分"), "分"), "minute");
  assert.deepEqual(surfaces(cut("七 十分", "十分")), ["七", "十分"]);
  assert.deepEqual(surfaces(cut("呢度 收 加一")), ["呢度", "收", "加一"]);
  assert.deepEqual(surfaces(cut("加一 分")), ["加", "一", "分"]);
  assert.deepEqual(surfaces(cut("你好 高 分")), ["你", "好", "高分"]);
  assert.deepEqual(surfaces(cut("你好 返 啲 未")), ["你", "好", "返", "啲", "未"]);
  assert.deepEqual(surfaces(cut("你好 ， 早晨")), ["你好", "，", "早晨"]);
  assert.deepEqual(surfaces(cut("家長會 嚟 接 我")), ["家長", "會", "嚟", "接", "我"]);
  assert.deepEqual(surfaces(cut("家長 會 唔 會 同意")), ["家長", "會", "唔", "會", "同意"]);
  assert.deepEqual(surfaces(cut("開 家長 會")), ["開", "家長會"]);
  assert.equal(cut("學校 運動會")[1].jyutping, "wan6 dung6 wui2");
});

test("Cantonese examples keep noun lookups distinct from a following verb", () => {
  const cut = (line: string, protectedTerm = "") => {
    const words = correctChineseBoundaries(line.split(" ").map(s => ({s})), "yue", new Map([[protectedTerm, true]]));
    return surfaces(joinCantoneseSpoken(words.map(({s}) => ({...cantonese(s), ...(s === protectedTerm ? {userDictionaryId: "my"} : {})}))));
  };
  assert.deepEqual(cut("道 門鎖 咗"), ["道", "門", "鎖", "咗"]);
  assert.deepEqual(cut("識認 路"), ["識", "認路"]);
  assert.deepEqual(cut("識認 路", "識認"), ["識認", "路"]);
  assert.deepEqual(cut("嗌救命"), ["嗌", "救命"]);
  assert.deepEqual(cut("幾百萬 蚊"), ["幾", "百萬", "蚊"]);
  assert.deepEqual(cut("初 一十五 都 食齋"), ["初一", "十五", "都", "食齋"]);
  assert.deepEqual(cut("初 一十五", "一十五"), ["初", "一十五"]);
  assert.deepEqual(cut("仲 差人"), ["仲", "差", "人"]);
  assert.deepEqual(cut("佢 係 差人"), ["佢", "係", "差人"]);
  assert.deepEqual(cut("架 熱 水 爐 壞 咗"), ["架", "熱水爐", "壞", "咗"]);
  assert.deepEqual(cut("個 水 煲 好 大"), ["個", "水煲", "好", "大"]);
  assert.deepEqual(cut("啲 水 煲 滾 未"), ["啲", "水", "煲", "滾", "未"]);
  assert.deepEqual(cut("整 熱 水 餃"), ["整", "熱", "水", "餃"]);
  assert.deepEqual(cut("我 咪話 咗 囉", "咪話"), ["我", "咪話", "咗", "囉"]);
  assert.deepEqual(cut("食花生 會 敏感"), ["食", "花生", "會", "敏感"]);
  assert.deepEqual(cut("我 一 食花生 就 會 過敏"), ["我", "一", "食", "花生", "就", "會", "過敏"]);
  assert.deepEqual(cut("食 花生 糖"), ["食", "花生糖"]);
  assert.deepEqual(cut("食花生 醬"), ["食", "花生醬"]);
  assert.deepEqual(cut("食花生 醬", "食花生"), ["食花生", "醬"]);
  assert.deepEqual(cut("留名 食 花生"), ["留名", "食花生"]);
  assert.equal(lineUsage(cut("我 對 花生 敏感").map(cantonese), "對"), "allergyTo");
  assert.equal(lineUsage(cut("食 住 花生 等 睇戲").map(cantonese), "花生"), "drama");
  assert.equal(lineUsage(cut("食花生 等 睇戲").map(cantonese), "睇戲"), "spectate");
  assert.deepEqual(cut("個 門 鎖 壞 咗"), ["個", "門鎖", "壞", "咗"]);
  assert.deepEqual(cut("道 門鎖 咗", "門鎖"), ["道", "門鎖", "咗"]);
  assert.deepEqual(cut("有冇 人影 低"), ["有冇", "人", "影低"]);
  assert.deepEqual(cut("見到 個人 影"), ["見到", "個", "人影"]);
  assert.deepEqual(cut("個 袋裝 得落"), ["個", "袋", "裝", "得落"]);
  assert.deepEqual(cut("袋裝 麵"), ["袋裝", "麵"]);
  assert.deepEqual(cut("廿八 蚊"), ["廿", "八", "蚊"]);
  assert.deepEqual(cut("五十幾 人"), ["五十", "幾", "人"]);
  assert.deepEqual(cut("五十幾 人", "五十幾"), ["五十幾", "人"]);
  assert.equal(lineUsage(["個", "袋", "裝", "得落"].map(cantonese), "裝"), "contain");
  assert.equal(lineUsage(["唔使", "裝", "唔", "知"].map(cantonese), "裝"), "feign");
});

test("Cantonese distinguishes buying a flat from building one, and setting a clock from changing schools", () => {
  const cut = (line: string, personal = "") => correctChineseBoundaries(
    line.split(" ").map(s => ({s})), "yue", new Map([[personal, true]])).map(t => t.s);
  assert.deepEqual(cut("買 得 起樓"), ["買", "得", "起", "樓"]);
  assert.deepEqual(cut("供 唔 起樓"), ["供", "唔", "起", "樓"]);
  assert.deepEqual(cut("呢度 唔 起樓"), ["呢度", "唔", "起樓"]);
  assert.deepEqual(cut("租 唔 起樓", "起樓"), ["租", "唔", "起樓"]);
  for (const tone of ["num", "symbol"]) {
    for (const [line, term, sound, usage] of [
      ["住 喺 五 樓", "樓", "lau2", "storey"], ["三 層 樓", "樓", "lau2", "storey"],
      ["嗰 棟 樓", "樓", "lau2", "block"], ["買 得 起樓", "樓", "lau2", "dwelling"],
      ["租 唔 起樓", "起", "hei2", "afford"], ["我 轉 咗 校", "校", "haau6", "school"],
      ["校 緊 鬧鐘", "校", "gaau3", "adjust"], ["較 細聲 啲", "較", "gaau3", "adjustAlt"],
      ["間 鋪", "鋪", "pou3", "storefront"], ["鋪 地氈", "鋪", "pou1", "spread"]
    ]) {
      const words = joinCantoneseSpoken(cut(line).map(cantonese), tone);
      assert.equal(lineUsage(words, term), usage, line);
      assert.equal(words.find(t => t.origin === term)?.jyutping, formatJyutpingReading(sound, tone), line);
    }
  }
  const mine = {...cantonese("校"), userDictionaryId: "personal", jyutping: "haau6"};
  assert.equal(joinCantoneseSpoken([mine, cantonese("鬧鐘")])[0], mine);
  assert.equal(lineUsage(["較", "高", "一級"].map(cantonese), "較"), undefined);
  assert.equal(lineUsage(["樓", "上"].map(cantonese), "樓"), undefined);
  assert.deepEqual(cut("我 上緊 堂"), ["我", "上", "緊", "堂"]);
  assert.deepEqual(cut("我 上緊 堂", "上緊"), ["我", "上緊", "堂"]);
  for (const [word, sense] of [["堂", "attend"], ["車", "board"], ["網", "online"], ["樓", "goUp"]]) {
    const tokens = joinCantoneseSpoken(cut("上緊 " + word).map(cantonese));
    assert.equal(tokens[0].jyutping, "soeng5");
    assert.equal(lineUsage(tokens, "上"), sense);
  }
});

test("Cantonese keeps a whiff distinct from soaking, and flavours from smells and courses", () => {
  const line = (s: string) => joinCantoneseSpoken(s.split(" ").map(cantonese));
  const scent = line("有 浸 燶 味");
  assert.equal(scent[1].jyutping, "zam6");
  assert.equal(lineUsage(scent, "味"), "scent");
  assert.equal(line("浸 冬菇")[0].jyutping, "zam3");
  assert.equal(lineUsage(line("有 浸 過 水"), "浸"), "soak");
  assert.equal(lineUsage(line("有 朕 怪 味"), "朕"), "whiff");
  assert.equal(lineUsage(line("朕 今日"), "朕"), undefined);
  assert.equal(lineUsage(line("一陣 食 咩 味"), "味"), "taste");
  assert.equal(lineUsage(line("三 味 餸"), "味"), "dishes");
  assert.equal(lineUsage(line("隻 怪"), "怪"), "monster");
  assert.equal(lineUsage(line("好 怪"), "怪"), "oddity");
  assert.equal(lineUsage(line("唔好 怪 我"), "怪"), "blame");
  assert.equal(lineUsage(line("唔好 怪 我 ， 呢度 好 怪"), "怪"), undefined);
});

test("Cantonese adjective reduplication changes tone without cutting 地圖 or personal terms", () => {
  for (const tone of ["num", "symbol"]) {
    for (const [word, expected] of [["怪怪哋", "gwaai3 gwaai2 dei2"], ["甜甜地", "tim4 tim2 dei2"],
      ["酸酸哋", "syun1 syun1 dei2"], ["悶悶地", "mun6 mun2 dei2"]]) {
      const phrase = joinCantoneseSpoken(Array.from(word, cantonese), tone);
      assert.deepEqual(surfaces(phrase), [word]);
      assert.deepEqual(phrase[0].separation.map(s => s.jyutping), expected.split(" ").map(s => formatJyutpingReading(s, tone)));
    }
  }
  const map = ["怪", "怪", "地圖"];
  assert.deepEqual(surfaces(joinCantoneseSpoken(map.map(cantonese))), map);
  const myWord = {...cantonese("甜甜"), userDictionaryId: "my", jyutping: "tim4 tim4"};
  assert.equal(joinCantoneseSpoken([myWord, cantonese("地")])[0], myWord);
});

test("Cantonese growing two kinds of vegetables has different readings of 種", () => {
  const words = joinCantoneseSpoken(["我", "種", "咗", "兩", "種", "菜"].map(cantonese));
  assert.equal(words[1].jyutping, "zung3");
  assert.equal(words[4].jyutping, "zung2");
  assert.equal(lineUsage(words, "種"), undefined);
  assert.equal(lineUsage(words, "菜"), "greens");
  assert.equal(lineUsage(["我", "鍾意", "食", "泰國", "菜"].map(cantonese), "菜"), "cuisine");
  assert.equal(lineUsage(["嗰", "道", "菜"].map(cantonese), "菜"), "course");
  assert.equal(lineUsage(["架車", "好", "迫"].map(cantonese), "迫"), "crowded");
  assert.equal(lineUsage(["唔好", "逼", "我"].map(cantonese), "逼"), "forceAlt");
  const readings = joinCantoneseSpoken(["坐", "訂", "掉"].map(cantonese));
  assert.deepEqual(readings.map(t => t.jyutping), ["co5", "deng6", "deu6"]);
});

test("Cantonese 彈 distinguishes a ball, a musical instrument and ammo", () => {
  for (const tone of ["num", "symbol"]) {
    const checks = [
      [["個", "波", "撞牆", "彈", "返嚟"], "daan6", "bounce"],
      [["彈", "緊", "結他"], "taan4", "play"],
      [["換", "咗", "彈", "先"], "daan2", "ammo"],
      [["一", "入", "隻", "game", "就", "彈", "返", "出去"], "daan6", "ejected"]
    ] as const;
    for (const [words, sound, hint] of checks) {
      const tokens = joinCantoneseSpoken(words.map(cantonese), tone);
      assert.equal(tokens.find(t => t.origin === "彈")?.jyutping, formatJyutpingReading(sound, tone));
      assert.equal(cantoneseVariant("彈", lineUsage(tokens, "彈"))?.hint, hint);
    }
  }
});

test("Cantonese fans, food and seeds retain their own readings in the same line", () => {
  const input = ["同", "粉絲", "食飯", "，", "我", "叫", "咗", "碗", "粉絲", "，", "粒", "核"];
  for (const tone of ["num", "symbol"]) {
    const tokens = joinCantoneseSpoken(input.map(cantonese), tone);
    assert.equal(lineUsage(tokens, "粉絲"), undefined);
    for (const [i, sound] of [[1, "fen1 si2"], [8, "fan2 si1"], [11, "wat6"]] as const) {
      const expected = sound.split(" ").map(s => formatJyutpingReading(s, tone));
      assert.equal(tokens[i].jyutping, expected.join(" "));
      assert.deepEqual(tokens[i].separation.map(s => s.jyutping), expected);
    }
  }
  const join = (...words: string[]) => surfaces(joinCantoneseSpoken(words.map(cantonese)));
  assert.deepEqual(join("舉", "個", "例", "子"), ["舉", "個", "例子"]);
  assert.deepEqual(join("舉", "個", "例"), ["舉個例"]);
  assert.deepEqual(join("撳", "讚", "好", "啦"), ["撳", "讚好", "啦"]);
  assert.deepEqual(join("退", "訂", "金"), ["退", "訂金"]);
  assert.deepEqual(join("退", "訂"), ["退訂"]);
  const deposit = correctChineseBoundaries(["退", "唔", "退訂", "金"].map(s => ({s})), "yue", new Map());
  const question = joinCantoneseSpoken(deposit.map(({s}) => cantonese(s)));
  assert.deepEqual(surfaces(question), ["退", "唔", "退", "訂金"]);
  assert.equal(lineUsage(question, "退"), "refund");
});

test("Cantonese durations keep 秒 separate from a following action", () => {
  const parts = (...words: string[]) => surfaces(joinCantoneseSpoken(correctChineseBoundaries(
    words.map(s => ({s})), "yue", new Map()).map(({s}) => cantonese(s))));
  assert.deepEqual(parts("三", "秒退", "咗", "出嚟"), ["三", "秒", "退", "咗", "出嚟"]);
  assert.deepEqual(parts("幾", "秒", "退", "返", "出去"), ["幾", "秒", "退", "返", "出去"]);
  assert.deepEqual(parts("一", "秒殺", "咗"), ["一", "秒", "殺", "咗"]);
  assert.deepEqual(parts("就", "秒", "退"), ["就", "秒退"]);
  assert.deepEqual(parts("佢", "秒", "殺", "咗", "我"), ["佢", "秒殺", "咗", "我"]);
});

test("Cantonese game, relationship, charging and shopping senses use their immediate contexts", () => {
  const hint = (term: string, ...parts: string[]) => {
    const tokens = parts.map(cantonese);
    return cantoneseVariant(term, cantoneseUsage(tokens, parts.indexOf(term)))?.hint;
  };
  assert.equal(hint("秒", "我", "畀人", "秒", "咗"), "fast KO");
  assert.equal(hint("秒", "一", "槍", "秒"), "fast KO");
  assert.equal(hint("秒", "兩", "秒", "佢", "就", "到"), undefined);
  assert.equal(hint("槍", "中", "咗", "一", "槍"), "shot");
  assert.equal(hint("槍", "支", "槍"), "gun");
  assert.equal(hint("槍", "長", "槍"), undefined);
  assert.equal(hint("叉", "部", "電話", "叉", "緊", "電"), "charge");
  assert.equal(hint("叉", "叉", "飽", "電"), "charge");
  assert.equal(hint("到", "叉", "唔", "到", "電"), "manage");
  assert.equal(hint("尿袋", "借", "個", "尿袋"), "power bank");
  assert.equal(hint("尿袋", "護士", "幫", "病人", "換", "尿袋"), "drainage bag");
  assert.equal(hint("尿袋", "醫院", "借", "個", "尿袋", "叉電"), "power bank");
  assert.equal(hint("幾", "畀", "多", "幾", "秒"), "several");
  assert.equal(hint("退", "退", "返", "出去"), "back up");
  assert.equal(hint("咪", "咪", "一", "入嚟", "就", "秒退", "啦"), "don't");
  assert.equal(hint("叉", "畀", "支", "叉", "我"), "fork");
  assert.equal(hint("親", "好", "親"), "close");
  assert.equal(hint("親", "去", "親", "都"), "each");
  assert.equal(hint("親", "撞", "親", "隻", "腳"), "hurt");
  assert.equal(hint("抵", "好", "抵"), "bargain");
  assert.equal(hint("抵", "抵", "畀人", "鬧"), "deserve");
  assert.equal(hint("抵", "抵", "唔", "住"), "resist");
  assert.equal(lineUsage(["抵", "唔", "抵"].map(cantonese), "抵"), "bargain");
  for (const custom of [{userDictionaryMeaning: ""}, {aiRetokenized: true}, {contextMeaning: "family"}]) {
    assert.equal(lineUsage([{origin: "好"}, {origin: "親", ...custom}], "親"), undefined);
  }
});

test("Cantonese contextual readings stay in sync with ruby and never change personal words", () => {
  const words = ["呢", "個", "好", "正", "，", "唔", "使", "睇", "下", "，", "聽", "到"];
  for (const tone of ["num", "symbol"]) {
    const tokens = joinCantoneseSpoken(words.map(cantonese), tone);
    for (const [index, reading] of [[0, "nei1"], [3, "zeng3"], [6, "sai2"], [8, "haa5"], [10, "teng1 dou2"]] as const) {
      const syllables = reading.split(" ").map(s => formatJyutpingReading(s, tone));
      assert.equal(tokens[index].jyutping, syllables.join(" "));
      assert.deepEqual(tokens[index].separation.map(t => t.jyutping), syllables);
    }
  }
  const protectedWords = [cantonese("好"), {...cantonese("正"), userDictionaryId: "yue:正", jyutping: "zing3"},
    cantonese("聽"), {...cantonese("到"), userDictionarySource: "manual"}];
  assert.deepEqual(joinCantoneseSpoken(protectedWords), protectedWords);
  const context = ["攞", "唔", "到", "，", "去", "到", "個", "咪", "，", "咪", "講"].map(
    s => ({...cantonese(s), jyutping: s === "到" ? "dou3" : ""}));
  const result = joinCantoneseSpoken(context);
  assert.deepEqual([2, 5, 7, 9].map(i => result[i].jyutping), ["dou2", "dou3", "mai1", "mai5"]);
  assert.equal(context[2].jyutping, "dou3");
  const clips = ["段", "片", "條", "片", "一", "片"].map(s => ({...cantonese(s), jyutping: s === "片" ? "pin3" : ""}));
  assert.deepEqual(joinCantoneseSpoken(clips).filter(t => t.origin === "片").map(t => t.jyutping), ["pin2", "pin2", "pin3"]);
  const personal = [japanese("配信"), {...japanese("者"), userDictionaryId: "ja:者"}];
  assert.deepEqual(joinJapaneseSpoken(personal), personal);
});

test("longest whole-token span wins without consuming separators, larger words or custom entries", () => {
  const parts = ["風呂", "キャン", "セル", "界隈", "。", "風呂", "キャン"];
  assert.deepEqual(surfaces(joinJapaneseSpoken(parts.map(japanese))), ["風呂キャンセル界隈", "。", "風呂キャン"]);
  const plain = ["風呂", " ", "キャン", "空", "n", "同", "接続", "リプ", "返す"].map(japanese);
  assert.deepEqual(joinJapaneseSpoken(plain), plain);
  const personal = [japanese("空"), {...japanese("リプ"), userDictionaryId: "ja:リプ"}];
  assert.deepEqual(joinJapaneseSpoken(personal), personal);
  const spoken = joinJapaneseSpoken([japanese("空リプ")])[0];
  assert.equal(spoken.hiragana, "からりぷ");
  assert.equal(spoken.basicForm, "空リプ");
  assert.ok(!("userDictionaryId" in spoken));
  const className = ["上", "B", "組"].map(japanese);
  assert.deepEqual(joinJapaneseSpoken(className), className);
  for (const surface of ["空N", "横B", "上B", "下B", "通常B", "FF外"]) {
    const [token] = joinJapaneseSpoken(Array.from(surface, japanese));
    assert.equal(token.origin, surface);
    assert.equal(token.separation.length, 1);
    assert.equal(token.separation[0].hiragana, token.hiragana);
  }
});

test("嘅嘢 separates after a possessor or verb only with the structural reading", () => {
  for (const tone of ["num", "symbol"]) {
    const separation = ["ge3", "je5"].map((s, i) => ({main: i ? "嘢" : "嘅", jyutping: formatJyutpingReading(s, tone)}));
    const joined = {origin: "嘅嘢", jyutping: separation.map(s => s.jyutping).join(" "), separation};
    for (const previous of [cantonese("我"), {...cantonese("送"), part: "v"}, {...cantonese("屋企人"), part: "n"},
      {...cantonese("好食"), part: "a"}, cantonese("噉")]) {
      const tokens = joinCantoneseSpoken([previous, joined], tone);
      assert.deepEqual(surfaces(tokens), [previous.origin, "嘅", "嘢"]);
      assert.deepEqual(tokens.slice(1).flatMap(t => t.separation), separation);
      assert.equal(tokens.slice(1).map(t => t.jyutping).join(" "), joined.jyutping);
    }
    const keep = [joined, cantonese("買"), {...joined, userDictionarySource: "manual"},
      cantonese("講"), {...joined, jyutping: formatJyutpingReading("ge2", tone) + " " + separation[1].jyutping}];
    assert.deepEqual(joinCantoneseSpoken(keep, tone), keep);
  }
});

test("negation blocks agreement reactions and 下 distinguishes a look from next week", () => {
  const words = ["係", "喎", "！", "唔", "係", "喎", "。", "唔", "係", "嘞", "。"].map(cantonese);
  assert.deepEqual(surfaces(joinCantoneseSpoken(words)), ["係喎", "！", "唔", "係", "喎", "。", "唔", "係", "嘞", "。"]);
  const look = (noun: string) => joinCantoneseSpoken(["睇", "下", "個", noun].map(cantonese))[1].jyutping;
  assert.equal(look("星期"), "haa6");
  assert.equal(look("價錢"), "haa5");
  assert.equal(joinCantoneseSpoken(["試", "下", "個", "新", "咪"].map(cantonese))[4].jyutping, "mai1");
});

test("a Japanese concession, topic change and negative clause keep their distinct readings", () => {
  const form = (...tail: string[]) => surfaces(joinJapaneseSpoken(["それ", "は", "そう", ...tail].map(japanese)));
  assert.deepEqual(form("。"), ["それはそう", "。"]);
  assert.deepEqual(form("と", "、"), ["それはそうと", "、"]);
  assert.deepEqual(form("と", "は", "限らない"), ["それ", "は", "そう", "と", "は", "限らない"]);
  assert.deepEqual(form("で", "は", "ない"), ["それ", "は", "そう", "で", "は", "ない"]);
});

test("a verb retains its category and a personal entry keeps its reading", () => {
  const token = japanese("呼び続ける");
  assert.equal(joinJapaneseSpoken([token])[0].pos, "動詞-自立");
  const custom = {...token, userDictionaryId: "ja:呼び続ける", hiragana: "custom"};
  assert.deepEqual(joinJapaneseSpoken([custom]), [custom]);
});

test("Cantonese ruby respects the tone setting, personal entries and single-character readings", () => {
  const input = ["世", "一", "！"].map(cantonese);
  const [word, tail] = joinCantoneseSpoken(input, "symbol");
  assert.equal(tail, input[2]);
  assert.equal(word.origin, "世一");
  const symbols = ["sai3", "jat1"].map(s => formatJyutpingReading(s, "symbol"));
  assert.equal(word.jyutping, symbols.join(" "));
  assert.deepEqual(word.separation.map(s => s.jyutping), symbols);
  const protectedTokens = [{...cantonese("世"), userDictionarySource: "manual"}, cantonese("一"),
    cantonese("高"), cantonese("質素"), {...cantonese("著"), jyutping: "zoek6"}];
  assert.deepEqual(joinCantoneseSpoken(protectedTokens), protectedTokens);
  const [greeting] = joinCantoneseSpoken([{origin: "嗨", jyutping: "hoi1", separation: [], part: "l"}]);
  assert.equal(greeting.jyutping, "haai1");
  assert.equal(greeting.part, "l");
});
