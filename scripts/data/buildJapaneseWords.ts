/**
 * Builds native/rust/crates/miteiru-tokenizer/data/ja-words.bin: words that IPADIC (2007) lacks, such as 令和,
 * 洗濯物, 体幹, 一晩中 and 怖れる. Without them the lattice reads a word in pieces (れい would be りょう in 令 / 和) and the
 * learner gets two lookups instead of one. Beside it goes ja-kanji.txt, readings for the kanji that are a word alone in
 * JMdict (霰, 鉈) and have none in IPADIC.
 *
 *   bun scripts/data/buildJapaneseWords.ts TEXT… [--review OUT] [--counts FILE]
 *
 * --review writes the words with their pieces, the most frequent first. --counts keeps the counts in FILE and reads
 * them from there the next time, which saves most of the time while japaneseWords.txt changes.
 *
 * The words, their readings and parts of speech come from JMdict. Each TEXT is a file of Japanese lines (.gz or plain,
 * the last tab-separated field of a line counts) that says which of its 140,000 missing headwords people use. The
 * shipped table was made with the Japanese side of OpenSubtitles 2018 (https://opus.nlpl.eu/OpenSubtitles) and
 * Tatoeba's sentences (https://tatoeba.org/downloads); only counts are taken from them. japaneseWords.txt holds what
 * was decided by hand.
 *
 * A noun, na-adjective or adverb goes in when
 *   - the texts have it twice outside longer headwords, or JMdict marks it as common, slang or everyday vocabulary;
 *   - its pieces are no phrase: no particle inside (鐘の音), no number with a counter (三人), no title or plural
 *     ending (子供たち). docs/JAPANESE_TOKENIZER.md says how the tokenizer uses them.
 * Verbs and i-adjectives go in only by hand, because their plain forms turn up inside other words (指示す in 指示する).
 * Each brings all the forms that IPADIC has for a verb of its class.
 *
 * A word connects to its neighbours as its outer pieces do and costs MARGIN less than they do together, so it wins
 * where the lattice would have chosen those pieces, whatever stands beside it.
 */
import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";
import {root} from "../eval/engines";
import {spokenSource} from "./spokenSource";

const HAN = /[\p{Script=Han}々〆]/u;
const assets = path.join(root, "renderer/public/language-assets/japanese/dict");
const crate = path.join(root, "native/rust/crates/miteiru-tokenizer/data");
const MARGIN = 1500;
/** A plain noun, whose connection ids tell words.rs whether it has the same IPADIC. */
const NOUN = "猫";

/** A verb or adjective of IPADIC for each class of JMdict, whose forms a new one takes. */
const TEMPLATES: Record<string, string> = {
  v1: "助ける", v5k: "書く", v5g: "泳ぐ", v5s: "話す", v5t: "勝つ", v5n: "死ぬ", v5b: "遊ぶ", v5m: "読む", v5r: "取る", v5u: "買う"
};
const adjectiveTemplate = (word: string) => word.endsWith("しい") ? "美しい" : "高い";

// ---- IPADIC, as far as it takes to cut a word on its own --------------------------------------------------------

/** `pos` is the part of speech with its details, the conjugation class and the form. */
interface Entry {left: number; right: number; cost: number; pos: string; base: string; reading: string}

/** IPADIC in kuromoji's layout with the costs of ipadic-costs.tsv, and the cheapest way through a word. */
export const loadIpadic = () => {
  const read = (name: string) => zlib.gunzipSync(fs.readFileSync(path.join(assets, `${name}.dat.gz`)));
  const [tid, features, map, matrix] = ["tid", "tid_pos", "tid_map", "cc"].map(read);
  const words = new Map<string, Entry[]>();
  const seen = new Set<number>();
  for (let key = 0, cursor = 4, count = map.readUInt32LE(0); key < count; key++) {
    const length = map.readUInt32LE(cursor + 4);
    cursor += 8;
    for (let index = 0; index < length; index++, cursor += 4) {
      const id = map.readUInt32LE(cursor);
      if (seen.has(id)) continue;
      seen.add(id);
      const from = tid.readUInt32LE(id + 6);
      const fields = features.toString("utf8", from, features.indexOf(0, from)).split(",");
      const entry = {left: tid.readInt16LE(id), right: tid.readInt16LE(id + 2), cost: tid.readInt16LE(id + 4), pos: fields.slice(1, 7).join(","), base: fields[7], reading: fields[8] ?? ""};
      const entries = words.get(fields[0]);
      if (entries) entries.push(entry);
      else words.set(fields[0], [entry]);
    }
  }
  const classes: string[] = [];
  for (const line of fs.readFileSync(path.join(crate, "ipadic-costs.tsv"), "utf8").split("\n")) {
    if (!line || line.startsWith("#")) continue;
    if (line.startsWith("@")) {
      classes.push(line.slice(1));
      continue;
    }
    const [surface, reading, pos, cost] = line.split("\t");
    for (const entry of words.get(surface) ?? []) if (entry.reading === reading && entry.pos === classes[Number(pos)]) entry.cost = Number(cost);
  }
  const rights = matrix.readInt16LE(0), lefts = matrix.readInt16LE(2);
  const after = (right: number, left: number) => matrix.readInt16LE(4 + (right * lefts + left) * 2);
  if (4 + rights * lefts * 2 !== matrix.length) throw new Error("cc.dat.gz does not hold the matrix its header announces");
  // A character IPADIC lacks is an unknown noun: dear, like those of unk.dat.
  const unknown: Entry = {...words.get(NOUN)![0], cost: 12000, reading: ""};
  return {
    words,
    /** The pieces of a word that stands alone, and what they cost without the sentence's two ends. */
    cut: (word: string) => {
      const ends: Array<Array<{cost: number; entry?: Entry; surface: string; from?: any}>> = Array.from({length: word.length + 1}, () => []);
      ends[0].push({cost: 0, surface: ""});
      for (let start = 0; start < word.length; start++) {
        if (!ends[start].length) continue;
        for (let end = start + 1; end <= word.length; end++) {
          const surface = word.slice(start, end);
          const known = words.get(surface) ?? (end === start + 1 && !words.has(surface) ? [unknown] : []);
          for (const entry of known) {
            let best = ends[start][0], cost = Infinity;
            for (const before of ends[start]) {
              const total = before.cost + after(before.entry?.right ?? 0, entry.left) + entry.cost;
              if (total < cost) [best, cost] = [before, total];
            }
            ends[end].push({cost, entry, surface, from: best});
          }
        }
      }
      let last = ends[word.length][0], cost = Infinity;
      for (const node of ends[word.length]) {
        const total = node.cost + after(node.entry!.right, 0);
        if (total < cost) [last, cost] = [node, total];
      }
      const pieces: Array<Entry & {surface: string}> = [];
      for (let node: typeof last | undefined = last; node?.entry; node = node.from) pieces.unshift({...node.entry, surface: node.surface});
      return {pieces, cost: cost - after(0, pieces[0].left) - after(pieces.at(-1)!.right, 0)};
    }
  };
};

// ---- JMdict -------------------------------------------------------------------------------------------------------

interface Headword {word: string; readings: string[]; pos: Set<string>; common: boolean; everyday: boolean; odd: boolean; seen: number}

const NOMINAL = new Set(["n", "vs", "vt", "vi", "adj-na", "adj-no", "adj-f", "adv", "n-t", "n-adv", "adv-to", "adj-t", "n-pr"]);
const EVERYDAY_FIELDS = new Set(["food", "vidg", "internet", "manga", "film", "tv", "music", "cloth", "sports"]);
const EVERYDAY_USES = new Set(["sl", "net-sl", "col", "joc", "fam", "vulg"]);

const katakana = (kana: string) => kana.replace(/[ぁ-ゖ]/gu, (char) => String.fromCharCode(char.charCodeAt(0) + 0x60));

const KANA = /^[ぁ-ゖァ-ヺー]+$/u;
const KATAKANA = /^[ァ-ヺー]{3,}$/u;

/** Headwords with a kanji in them, the words people write in kana, and the reading of each kanji that is a word alone. */
const headwords = () => {
  const dictionary = JSON.parse(fs.readFileSync(path.join(assets, "jmdict.json"), "utf8"));
  const found = new Map<string, Headword>(), kana = new Map<string, Headword>(), single = new Map<string, {reading: string; common: boolean}>();
  for (const entry of dictionary.words) {
    const of = (field: string): string[] => entry.sense.flatMap((sense: any) => sense[field] ?? []);
    const pos = of("partOfSpeech");
    const everyday = of("misc").some((use) => EVERYDAY_USES.has(use)) || of("field").some((field) => EVERYDAY_FIELDS.has(field));
    const old = of("misc").length > 0 && entry.sense.every((sense: any) => sense.misc.some((use: string) => /^(arch|obs|hist|rare|dated)$/.test(use)));
    for (const form of !old && (!entry.kanji.length || of("misc").includes("uk")) ? entry.kana : []) {
      const word: string = form.text;
      if (!KANA.test(word) || word.length > 14 || form.tags.some((tag: string) => /^[sior]k$/.test(tag))) continue;
      const known = kana.get(word);
      if (!known) kana.set(word, {word, readings: [katakana(word)], pos: new Set(pos), common: form.common, everyday, odd: false, seen: 0});
      else if (form.common && !known.common) Object.assign(known, {pos: new Set(pos), common: true, everyday: known.everyday || everyday});
    }
    for (const form of entry.kanji) {
      const word: string = form.text;
      if (!HAN.test(word) || word.length > 12) continue;
      const readings = entry.kana.filter((kana: any) => !kana.tags.some((tag: string) => /^[sior]k$/.test(tag)) &&
        kana.appliesToKanji.some((kanji: string) => kanji === "*" || kanji === word)).map((kana: any) => katakana(kana.text));
      if (!readings.length || !readings.every((reading: string) => /^[ァ-ヶー]+$/.test(reading))) continue;
      const odd = old || form.tags.some((tag: string) => /^[sior]K$/.test(tag));
      if (Array.from(word).length === 1) {
        const common = form.common && !odd;
        if (!single.has(word) || common && !single.get(word)!.common) single.set(word, {reading: readings[0], common});
        continue;
      }
      const known = found.get(word);
      if (!known) found.set(word, {word, readings, pos: new Set(pos), common: form.common, everyday: everyday && !odd, odd, seen: 0});
      else {
        // The commoner entry's reading comes first.
        known.readings = [...new Set(form.common && !known.common || known.odd && !odd ? [...readings, ...known.readings] : [...known.readings, ...readings])];
        pos.forEach((tag) => known.pos.add(tag));
        known.common ||= form.common;
        known.everyday ||= everyday && !odd;
        known.odd &&= odd;
      }
    }
  }
  return {found, kana, single};
};

/** Counts each headword where no longer headword covers it: 生日 inside 誕生日 is no use of 生日. */
const count = (found: Map<string, Headword>, kana: Map<string, Headword>, adjectives: Map<string, number>, files: string[]) => {
  const starts = new Map<string, number>();
  for (const word of found.keys()) starts.set(word.slice(0, 2), Math.max(starts.get(word.slice(0, 2)) ?? 0, word.length));
  for (const file of files) {
    const bytes = fs.readFileSync(file);
    for (const row of (file.endsWith(".gz") ? zlib.gunzipSync(bytes) : bytes).toString("utf8").split("\n")) {
      const line = row.slice(row.lastIndexOf("\t") + 1).replaceAll(" ", "");
      for (let end = line.indexOf("い", 1); end > 0; end = line.indexOf("い", end + 1)) {
        for (let length = 2; length <= 7 && length <= end + 1; length++) {
          const plain = line.slice(end + 1 - length, end + 1), seen = adjectives.get(plain);
          if (seen !== undefined) adjectives.set(plain, seen + 1);
        }
      }
      // A katakana word counts where it stands alone: レンジャー, and not the コンビニ of コンビニエンス.
      for (const [run] of line.matchAll(/[ァ-ヺー]{3,}/gu)) {
        const word = kana.get(run);
        if (word) word.seen++;
      }
      for (let at = 0, covered = 0; at < line.length - 1; at++) {
        for (let length = Math.min(starts.get(line.slice(at, at + 2)) ?? 0, line.length - at); length >= 2; length--) {
          const word = found.get(line.slice(at, at + length));
          if (!word) continue;
          if (at + length > covered) word.seen++;
          covered = Math.max(covered, at + length);
          break;
        }
      }
    }
  }
};

// ---- Which words go in --------------------------------------------------------------------------------------------

const NUMBER = /^(第|数|何|幾)?[0-9０-９〇一二三四五六七八九十百千万億兆]+|^(数|何|幾)/u;
const COUNTERS = new Set(("人 日 本 杯 階 歳 才 円 個 回 枚 匹 年 月 時 分 秒 度 番 台 冊 着 足 軒 件 通 点 頭 羽 名 倍 割 号 代 泊 週 晩 缶 箱 曲 局 歩 発 敗 勝 戦 位 " +
  "席 社 校 機 隻 粒 袋 束 間 色 種 品 票 店 つ 時間 日間 年間 週間 分間 秒間 か月 ヶ月 カ月 ケ月 箇月 ヵ月 箇所 か所 ヶ所 カ所 つ目 人目 日目 年目 回目 番目 個目 度目 人分 日分 年生 世紀 年代 次元 等 条 章 節 行 話 巻 両 膳 切れ 口 皿 丁目 文字 桁 組 班 級 段 列 周 坪 畳 棟 門 問 幕 期 課 期生 " +
  "駅 部屋 瓶 株 房 玉 回り 回戦 パック セット").split(" "));
const ENDING = /(たち|(?<!友)達|さん|ちゃん|くん|君|様|さま|殿|氏|ら|等|ども|共)$/u;

/** The verbs that a word could be the stem of: 座り of 座る, 届け of 届ける. */
const verbs = (stem: string) => {
  const last = "いきぎしちにびみり".indexOf(stem.at(-1)!);
  return [`${stem}る`, ...last < 0 ? [] : [stem.slice(0, -1) + "うくぐすつぬぶむる"[last]]];
};

interface Listed {word: string; reading: string; kind: string; left: number; right: number; cost: number; seen: number; pieces: string}

/** The え段 and い段 of a slurred ending: あい and おい become ええ (痛え, すげえ), うい becomes いい (さみい). */
const SLURRED = new Map([..."アカガサザタダナハバパマヤラワオコゴソゾトドノホボポモヨロヲ"].map((kana, index) => [kana, "エケゲセゼテデネヘベペメエレエエケゲセゼテデネヘベペメエレエ"[index]] as const)
  .concat([..."ウクグスズツヅヌフブプムユル"].map((kana, index) => [kana, "イキギシジチヂニヒビピミイリ"[index]] as const)));
/** Adjectives in kana that people slur. かれー, やしい and おめえ would be other words. */
const SLURRED_KANA = new Set(("いたい こわい うまい すごい すっごい ひどい でかい でっかい うるさい くさい ねむい ねむたい さむい あつい わるい つよい よわい はやい おそい たかい ながい やばい まずい おもしろい あぶない " +
  "きたない ありえない すくない ありがたい めんどくさい しょうもない しょうがない しかたない もったいない とんでもない くだらない つまらない たまらない みっともない おっかない えらい つらい だるい かたい にがい くすぐったい " +
  "しゃあない しゃーない かゆい きつい うざい ださい きもい ちっこい ちいさい すっぱい なさけない せこい ごつい えぐい しぶい").split(" "));
const hiragana = (kana: string) => kana.replace(/[ァ-ヶ]/gu, (char) => String.fromCharCode(char.charCodeAt(0) - 0x60));

const choose = (ipadic: ReturnType<typeof loadIpadic>, found: Map<string, Headword>, kana: Map<string, Headword>, said: ReadonlyMap<string, number>) => {
  const hand = fs.readFileSync(path.join(__dirname, "japaneseWords.txt"), "utf8").split(/\r?\n/).filter((line) => !line.startsWith("#")).flatMap((line) => line.split(/\s+/).filter(Boolean));
  const unwanted = new Set(hand.filter((word) => word.startsWith("-")).map((word) => word.slice(1)));
  const wanted = new Map(hand.filter((word) => !word.startsWith("-") && !word.includes("<")).map((word) => [word.split("=")[0], word.split("=")[1] && katakana(word.split("=")[1].split("/")[0])] as const));
  // JMdict files しょうがない under its kanji, so its class is written behind the reading.
  // 悪りい=わりい<悪い is another way to say a word that has its own row.
  const spoken = hand.filter((word) => word.includes("<")).map((word) => word.split(/[=<]/));
  const classes = new Map(hand.filter((word) => word.includes("/")).map((word) => [word.split("=")[0], word.split("/")[1]] as const));
  const listed: Listed[] = [];
  const shown = (pieces: Array<Entry & {surface: string}>) => pieces.map(({surface, reading}) => `${surface}:${reading}`).join("|");
  const add = (word: string, reading: string, tags: Set<string>, seen: number) => {
    const {pieces, cost} = ipadic.cut(word);
    const last = pieces.at(-1)!;
    const has = (tag: string) => tags.has(tag);
    const is = (pos: string) => last.pos.startsWith(pos);
    const kind = has("vs") || is("名詞,サ変接続") ? "名詞,サ変接続" : has("adj-na") || is("名詞,接尾,形容動詞語幹") ? "名詞,形容動詞語幹"
      : has("n-t") || has("n-adv") || has("n") && has("adv") ? "名詞,副詞可能" : has("adv") && !has("n") ? "副詞,助詞類接続" : "名詞,一般";
    // A rare word gives way more easily to two common ones that meet: 話本 to 話 / 本気.
    const rare = seen >= 20 || wanted.has(word) ? 0 : seen >= 5 ? 700 : 1500;
    // A katakana word only has to beat its own pieces. Cheaper, ファニー would pull ステファニー apart.
    const own = Math.round(KATAKANA.test(word) ? Math.min(20000, cost - MARGIN) : Math.min(6000 - 300 * Math.min(word.length, 8) + rare, cost - MARGIN));
    listed.push({word, reading, kind, left: pieces[0].left, right: last.right, cost: Math.max(-20000, own), seen, pieces: shown(pieces)});
  };
  /** Each form of a verb or adjective: those of its template, with its own stem. */
  const inflect = (word: string, reading: string, template: string, seen: number) => {
    const stem = template.slice(0, -1);
    const {reading: whole} = ipadic.words.get(template)!.find((entry) => entry.base === template && /^(動詞|形容詞),自立/.test(entry.pos))!;
    for (const [form, entries] of ipadic.words) {
      if (!form.startsWith(stem)) continue;
      for (const entry of entries) {
        if (entry.base !== template || !/^(動詞|形容詞),自立/.test(entry.pos) || !entry.reading.startsWith(whole.slice(0, -1))) continue;
        // 意地悪し is 意地悪 and する.
        if (entry.pos.endsWith("文語基本形")) continue;
        const [end, base] = [form.slice(stem.length), template.slice(stem.length)];
        const surface = word.slice(0, -1) + end;
        // 面倒 is めんどう and not the stem of 面倒い.
        if (!end && ipadic.words.has(surface)) continue;
        const spoken = reading.slice(0, -1) + entry.reading.slice(whole.length - 1);
        // IPADIC has 授ける too, as サヅケル.
        if (surface.length < 2 || ipadic.words.get(surface)?.some((known) => known.base === word && known.reading === spoken)) continue;
        const {pieces, cost} = ipadic.cut(surface);
        // ださい is also in ください, and きも, a bare stem, in 好きも.
        const own = Math.round(Math.min(entry.cost, cost - MARGIN)) + (KANA.test(surface) && surface.length < 4 ? 2500 : 0);
        listed.push({word: surface, reading: spoken, kind: `${entry.pos}|${end}|${base}`, left: entry.left, right: entry.right,
          cost: Math.max(-20000, own), seen, pieces: shown(pieces)});
      }
    }
  };
  // レンジャー was レン / ジャー, and オレンジジュース two words. A name that is also a rare noun is on the hand list.
  for (const {word, readings, pos, common, everyday, seen} of kana.values()) {
    if (!KATAKANA.test(word) || wanted.has(word) || unwanted.has(word) || seen < 2 && !common && !(everyday && seen)) continue;
    if (![...pos].every((tag) => NOMINAL.has(tag)) || ipadic.words.has(word) || ipadic.cut(word).pieces.length < 2) continue;
    add(word, readings[0], pos, seen);
  }
  for (const headword of found.values()) {
    const {word, readings, pos, common, everyday, odd, seen} = headword;
    if (wanted.has(word) || unwanted.has(word)) continue;
    const tags = [...pos];
    if (!tags.every((tag) => NOMINAL.has(tag)) || !tags.some((tag) => /^(n|adj-na|adv|vs|n-t)$/.test(tag))) continue;
    if (seen < (odd ? 4 : 2) && !common && !everyday) continue;
    const {pieces} = ipadic.cut(word);
    const wrong = !readings.includes(pieces.map((piece) => piece.reading).join(""));
    const rest = word.replace(NUMBER, "");
    if (rest !== word && (rest.length < 2 || rest[0] === "円" || COUNTERS.has(rest)) && !(wrong && word[0] === "数") || ENDING.test(word)) continue;
    // 説明し and 外出し are a noun and する far more often than the rare nouns JMdict has.
    if (word.endsWith("し") && found.get(word.slice(0, -1))?.pos.has("vs")) continue;
    // IPADIC has 大怪我, and still prefers 大 / 怪我.
    if (pieces.length < 2 && ipadic.words.has(word)) continue;
    if (pieces.some((piece) => /^(助詞|助動詞|連体詞|接続詞|記号)/.test(piece.pos))) continue;
    // やり過ぎ and お座り are also forms of a verb (やり過ぎた, お座りください), which the rules for endings join.
    const stem = word.replace(/^[おご]/u, "");
    if (!wrong && (pieces.at(-1)!.pos.startsWith("動詞") || stem !== word && verbs(stem).some((verb) => found.has(verb)))) continue;
    // 辛さ and 死にそう belong to 辛い (からさ or つらさ) and 死ぬ, 休みなく is two words, and 泥だらけ shows a pattern.
    if (/^(さ|そう|すぎ|過ぎ|げ|なく|無く|よく|良く|だらけ|まみれ|がち|気味|ずつ|きり|次第|向け|向き)$/.test(pieces.at(-1)!.surface)) continue;
    // 知り合 is a short way to write 知り合い.
    if (["い", "り", "き", "し", "え", "け", "み"].some((kana) => found.get(word + kana)?.readings[0] === readings[0])) continue;
    add(word, readings[0], pos, seen);
  }
  const strange = [...wanted].filter(([word, reading]) => !reading && !found.has(word) && !kana.has(word)).map(([word]) => word);
  if (strange.length) throw new Error(`japaneseWords.txt: no headwords, so they need a reading (word=reading): ${strange.join(" ")}`);
  for (const [word, reading] of wanted) {
    const headword = found.get(word) ?? kana.get(word);
    const pos = classes.has(word) ? new Set([classes.get(word)!]) : headword?.pos;
    const tag = [...pos ?? []].find((one) => one in TEMPLATES);
    if (tag || pos?.has("adj-i") && word.endsWith("い")) inflect(word, reading ?? headword!.readings[0], tag ? TEMPLATES[tag] : adjectiveTemplate(word), headword?.seen ?? 0);
    else add(word, reading ?? headword!.readings[0], pos ?? new Set(["n"]), headword?.seen ?? 0);
  }

  /** 痛え, 怖ぇ and うるせー for 痛い, 怖い and うるさい. `tail` is how much of the spelling changes. */
  // すげえ and つえー have an entry of their own in the spoken pack, which brings them along.
  const own = new Set([...spokenSource.ja!.entries, ...spokenSource.ja!.phrases ?? []].flatMap(({surface, spellings = []}: {surface: string; spellings?: string[]}) => [surface, ...spellings]));
  const slur = (word: string, reading: string, entry: Entry, tail: string, ending: string, spoken: string) => {
    const surface = word.slice(0, -tail.length) + ending;
    if (surface.length < 2 || own.has(surface) || own.has(surface + "え") || unwanted.has(surface) || ipadic.words.has(surface) || found.has(surface) || kana.get(surface)?.common) return;
    const {pieces, cost} = ipadic.cut(surface);
    listed.push({word: surface, reading: reading.slice(0, -2) + spoken, kind: `${entry.pos}|${ending}|${tail}`, left: entry.left, right: entry.right,
      // とんでもねえ has to beat とんでも and the ねえ below.
      cost: Math.round(Math.min(entry.cost + 300, cost - MARGIN) - (tail === "ない" ? 2500 : 0)), seen: 0, pieces: shown(pieces)});
  };
  const plain = (word: string, reading: string, entry: Entry) => {
    const vowel = SLURRED.get(reading.at(-2)!);
    if (!vowel || reading.at(-1) !== "イ" || reading.length < 3) return;
    const long = "イキギシジチヂニヒビピミイリ".includes(vowel) ? "イィー" : "エェー";
    for (const last of long) {
      const ending = last === "ー" ? last : hiragana(last);
      if (KATAKANA.test(word.at(-2)!.repeat(3))) slur(word, reading, entry, word.slice(-2), vowel + last, vowel + last);
      // 危ない has the kana that changes. 痛い keeps only the え, and nobody writes 痛ー or 寒い with one.
      if (KANA.test(word) && !KATAKANA.test(word.at(-2)!.repeat(3)) && !SLURRED_KANA.has(word)) return;
      if (KANA.test(word.at(-2)!)) slur(word, reading, entry, word.slice(-2), (KATAKANA.test(word.at(-2)!.repeat(3)) ? vowel : hiragana(vowel)) + ending, vowel + last);
      else if (last !== "ー" && long[0] === "エ") slur(word, reading, entry, "い", ending, vowel + last);
    }
  };
  const adjectives = new Map<string, [string, Entry]>();
  for (const [surface, entries] of ipadic.words) for (const entry of entries) {
    if (entry.base === surface && /^形容詞,自立,.*,基本形$/.test(entry.pos) && ((said.get(surface) ?? 0) >= 20 || SLURRED_KANA.has(surface))) adjectives.set(surface, [entry.reading, entry]);
  }
  for (const {word, reading, kind} of [...listed]) {
    if (/^形容詞,自立,.*,基本形\|い\|い$/.test(kind)) adjectives.set(word, [reading, {...ipadic.words.get("高い")!.find(({pos}) => pos.startsWith("形容詞"))!, cost: 7000}]);
  }
  for (const [word, [reading, entry]] of adjectives) plain(word, reading, entry);
  // ヤベー, スゲェ and ウルセー are shouted in katakana.
  for (const word of ["やばい", "すごい", "うざい", "ださい", "きもい", "でかい", "うるさい", "うまい", "こわい", "いたい", "くさい"]) {
    const [reading, entry] = adjectives.get(word) ?? [];
    if (reading) for (const last of "エェー") slur(word, reading, entry!, word, reading.slice(0, -2) + SLURRED.get(reading.at(-2)!) + last, SLURRED.get(reading.at(-2)!) + last);
  }

  for (const [surface, reading, base] of spoken) {
    const [, entry] = adjectives.get(base) ?? [];
    if (!entry) throw new Error(`japaneseWords.txt: ${surface} names no adjective of the texts: ${base}`);
    const {pieces, cost} = ipadic.cut(surface);
    listed.push({word: surface, reading: katakana(reading), kind: `${entry.pos}|${surface}|${base}`, left: entry.left, right: entry.right, cost: Math.round(Math.min(entry.cost + 300, cost - MARGIN)), seen: 0, pieces: shown(pieces)});
  }

  // 知らねーよ, わかんねえ, 行きてー and 金がねえ: IPADIC has ねえ and てえ behind fewer words, without ー, and not as ない itself.
  const like = (surface: string, base: string, form: string, more: number) => {
    const entry = ipadic.words.get(base)!.find(({pos}) => pos.startsWith(form))!;
    listed.push({word: surface, reading: katakana(surface), kind: `${entry.pos}|${surface}|${base}`, left: entry.left, right: entry.right, cost: entry.cost + more, seen: 0, pieces: ""});
  };
  for (const surface of ["ねえ", "ねぇ", "ねー"]) {
    like(surface, "ない", "助動詞", -1500);
    like(surface, "ない", "形容詞,自立", 2900);
  }
  like("てえ", "たい", "助動詞", -1000);
  like("てぇ", "たい", "助動詞", -1000);
  // 待ってー is a request.
  like("てー", "たい", "助動詞", 5000);
  return listed;
};

/**
 * ja-words.bin, little-endian (native/rust/crates/miteiru-tokenizer/src/japanese/words.rs reads it): the numbers of
 * first characters, of words, of pairs of connection ids and of bytes of class text, and the pair of a plain noun; each
 * first character with the number of its first word; the pairs; twelve bytes per word (where its text starts, its pair,
 * its cost, its class in two bytes, the bytes of its spelling, the kana of its reading); the classes, a line for each,
 * padded with line ends to four bytes; the texts, a spelling in UTF-8 and then a byte per katakana. A class is a part
 * of speech, and for an inflected form also the ending it has and the one of the dictionary form, after bars.
 */
const table = (listed: Listed[], noun: Entry) => {
  const words = listed.map((word) => ({...word, key: Buffer.from(word.word)})).sort((a, b) => Buffer.compare(a.key, b.key) || a.cost - b.cost);
  const firsts: number[] = [], pairs = new Map<number, number>(), classes = new Map<string, number>();
  const rows = Buffer.alloc(words.length * 12), texts: Buffer[] = [];
  const number = <T>(known: Map<T, number>, value: T) => known.get(value) ?? known.set(value, known.size).get(value)!;
  let at = 0, last = -1;
  words.forEach(({word, key, reading, kind, left, right, cost}, index) => {
    const first = word.codePointAt(0)!;
    if (first !== last) firsts.push(first, index);
    last = first;
    const kana = Buffer.from(Array.from(reading, (char) => char.charCodeAt(0) - 0x30a0));
    rows.writeUInt32LE(at, index * 12);
    rows.writeUInt16LE(number(pairs, (left | right << 16) >>> 0), index * 12 + 4);
    rows.writeInt16LE(cost, index * 12 + 6);
    rows.writeUInt16LE(number(classes, kind), index * 12 + 8);
    rows.set([key.length, kana.length], index * 12 + 10);
    texts.push(key, kana);
    at += key.length + kana.length;
  });
  let text = [...classes.keys()].join("\n");
  while (Buffer.byteLength(text) % 4) text += "\n";
  const numbers = [firsts.length / 2, words.length, pairs.size, Buffer.byteLength(text), (noun.left | noun.right << 16) >>> 0, ...firsts, ...pairs.keys()];
  const head = Buffer.alloc(numbers.length * 4);
  numbers.forEach((value, index) => head.writeUInt32LE(value, index * 4));
  return Buffer.concat([head, rows, Buffer.from(text), ...texts]);
};

const main = () => {
  const args = process.argv.slice(2);
  const option = (name: string) => args.includes(name) ? args.splice(args.indexOf(name), 2)[1] : undefined;
  const [review, counts] = [option("--review"), option("--counts")];
  if (!args.length) throw new Error("usage: bun scripts/data/buildJapaneseWords.ts TEXT… [--review OUT] [--counts FILE]");
  const ipadic = loadIpadic();
  const {found, kana, single} = headwords();
  const adjectives = new Map([...ipadic.words].filter(([surface, entries]) => entries.some(({pos, base}) => base === surface && /^形容詞,自立,.*,基本形$/.test(pos))).map(([surface]) => [surface, 0]));
  if (counts && fs.existsSync(counts)) {
    const kept = JSON.parse(fs.readFileSync(counts, "utf8"));
    for (const [words, from] of [[found, kept.words], [kana, kept.kana]] as const) for (const [word, seen] of from) words.get(word)!.seen = seen;
    for (const [word, seen] of kept.adjectives) adjectives.set(word, seen);
  } else count(found, kana, adjectives, args);
  if (counts) {
    const seen = (words: Map<string, Headword>) => [...words.values()].filter((word) => word.seen).map((word) => [word.word, word.seen]);
    fs.writeFileSync(counts, JSON.stringify({words: seen(found), kana: seen(kana), adjectives: [...adjectives]}));
  }
  const listed = choose(ipadic, found, kana, adjectives);
  const bytes = table(listed, ipadic.words.get(NOUN)![0]);
  fs.writeFileSync(path.join(crate, "ja-words.bin"), bytes);
  const unread = [...single].filter(([kanji]) => !ipadic.words.has(kanji)).map(([kanji, {reading}]) => kanji + reading).sort();
  fs.writeFileSync(path.join(crate, "ja-kanji.txt"), `${unread.join(" ")}\n`);
  if (review) fs.writeFileSync(review, [...listed].sort((a, b) => b.seen - a.seen).map(({word, reading, kind, cost, seen, pieces}) => [word, reading, kind, cost, seen, pieces].join("\t")).join("\n"));
  console.log(`${listed.length} words, ${bytes.length} bytes, ${unread.length} kanji`);
};

if (import.meta.main) main();
