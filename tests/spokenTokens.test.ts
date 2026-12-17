import assert from "node:assert/strict";
import {test} from "node:test";
import ja from "../main/dictionary/spoken/ja.json";
import yue from "../main/dictionary/spoken/yue.json";
import {joinCantoneseSpoken, joinJapaneseSpoken} from "../main/helpers/spokenTokens";
import {formatJyutpingReading} from "../main/handler/pinyinTones";

const japanese = (origin: string) => ({origin, pos: "名詞", basicForm: origin, hiragana: "", separation: []});
const cantonese = (origin: string) => ({origin, jyutping: "", separation: []});
const surfaces = (tokens: {origin: string}[]) => tokens.map(t => t.origin);

test("each spoken spelling has a unique key, a usable example, a short hint and a complete reading", () => {
  for (const rows of [ja, yue]) {
    assert.equal(new Set(rows.map(r => r.surface)).size, rows.length);
    for (const {surface, reading, meaning, hint, example} of rows) {
      assert.ok(surface && surface.trim() === surface && example.includes(surface), surface);
      assert.ok(meaning.trim() && hint.trim() && hint.length <= Math.min(24, 7 * surface.length), surface);
      if (rows === ja) {
        assert.match(reading, /^[ぁ-ゖー]+$/, surface);
        const tokens = joinJapaneseSpoken(Array.from(surface, japanese));
        assert.deepEqual(surfaces(tokens), [surface]);
        assert.equal(tokens[0].hiragana, reading, surface);
      } else {
        assert.match(reading, /^[a-z]+[1-6]( [a-z]+[1-6])*$/, surface);
        assert.equal(reading.split(" ").length, Array.from(surface).length, surface);
        if (Array.from(surface).length === 1) continue;
        const tokens = joinCantoneseSpoken(Array.from(surface, cantonese));
        assert.deepEqual(surfaces(tokens), [surface]);
        assert.equal(tokens[0].jyutping, reading, surface);
        assert.equal(tokens[0].separation.map(s => s.main).join(""), surface);
      }
    }
  }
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
  for (const surface of ["空N", "横B", "FF外"]) {
    const [token] = joinJapaneseSpoken(Array.from(surface, japanese));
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
