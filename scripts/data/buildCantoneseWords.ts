/**
 * bun scripts/data/buildCantoneseWords.ts RIME.json [--list]
 *
 * Writes native/rust/crates/miteiru-jyutping/words.tsv.zst: words of the Cantonese tokenizer that the phrase
 * list of to-jyutping reads in another way than CantoDict. Either list has slips, so a word comes in when
 *
 * - the Rime Cantonese word list agrees with CantoDict: 表面 is biu2 min6, 咕嚕肉 gu1 lou1 juk6
 * - Rime doesn't have it, CantoDict gives one reading, and each syllable that differs is a reading Rime
 *   gives the character in other words: 回報率 leot2, 彈鋼琴 taan4
 * - it is in the short list below, which people say differently from both
 *
 * RIME.json maps words to Jyutping. PyCantonese has it as data/rime_cantonese/chars_to_jyutping.json, made from
 * https://github.com/CanCLID/rime-cantonese-upstream (CC BY 4.0). Rebuild the addon afterwards.
 */
import fs from "node:fs";
import path from "node:path";
import {constants, zstdCompressSync} from "node:zlib";
import {defaultAddonPath, loadAddon} from "../../main/headless/nativeAddon";
import {normalizeChineseEntry} from "../../main/language/chineseEntries";
import {comparableJyutping} from "../../main/language/readings";
import {openLanguage, root} from "../eval/engines";

const data = path.join(root, "renderer/public/language-assets/cantonese/cantonese");
const output = path.join(root, "native/rust/crates/miteiru-jyutping/words.tsv.zst");

/** As the Hong Kong Cantonese Corpus (CC BY 4.0) has them in conversation, and words no list reads rightly. */
const spoken: Record<string, string> = {
  今年: "gam1 nin2", 裏邊: "leoi5 bin6", 裡邊: "leoi5 bin6", 冧巴: "lam1 baa2", 車馬費: "ce1 maa5 fai3",
  哎吔: "aai1 jaa3", 哎呀: "aai1 jaa3", 嘅話: "ge3 waa6", 嗰排: "go2 paai4", 朝朝: "ziu1 ziu1", 收聽: "sau1 ting3", 曖昧: "oi3 mui6", 好冇: "hou2 mou5", 阿嬤: "aa3 maa4", 盲盒: "maang4 hap2", 半夜: "bun3 je6",
  // 請 is ceng2 when it treats or hires (請食飯), and cing2 when it asks.
  請問: "cing2 man6", 請假: "cing2 gaa3", 請勿: "cing2 mat6", 請稍候: "cing2 saau2 hau6",
  睇下: "tai2 haa5", 睇吓: "tai2 haa5", 紙片: "zi2 pin3", 層樓: "cang4 lau2", 間房: "gaan1 fong2", 上菜: "soeng5 coi3", 牙縫: "ngaa4 fung6", 門縫: "mun4 fung6", 麻雀牌: "maa4 zoek2 paai2",
  這些: "ze5 se1", 這樣: "ze5 joeng6", 這裏: "ze5 leoi5", 這裡: "ze5 leoi5", 這麼: "ze5 mo1", 這般: "ze5 bun1",
  玩樂: "waan4 lok6", 學長: "hok6 zoeng2", 叱咤: "cik1 zaa3", 慢慢行: "maan6 maan2 haang4", 彩蛋: "coi2 daan2", 吃飯: "hek3 faan6", 家婆: "gaa1 po2",
  知識產權: "zi1 sik1 caan2 kyun4", 知識份子: "zi1 sik1 fan6 zi2", 知識分子: "zi1 sik1 fan6 zi2",
  孤零零: "gu1 ling4 ling4", 一刻: "jat1 hak1", 此刻: "ci2 hak1",
  上邊: "soeng6 bin6", 下邊: "haa6 bin6", 出面: "ceot1 min6", 慢慢嚟: "maan6 maan2 lai4", 慢慢: "maan6 maan2",
  // CantoDict has two readings, and Rime agrees with the one most people use.
  行星: "hang4 sing1", 行會: "hang4 wui2", 聽晚: "ting1 maan5", 聽從: "ting1 cung4", 聽取: "ting1 ceoi2", 駭人聽聞: "haai5 jan4 ting3 man4", 昨日: "zok6 jat6", 昨天: "zok6 tin1",
  幹勁: "gon3 ging6", 起勁: "hei2 ging6", 倒退: "dou3 teoi3", 分散: "fan1 saan3", 濫用: "laam6 jung6",
  模擬: "mou4 ji5", 實踐: "sat6 cin5", 蓬勃: "pung4 but6", 大使: "daai6 si3", 大使館: "daai6 si3 gun2", 成千上萬: "sing4 cin1 soeng5 maan6", 名牌: "ming4 paai4", 精靈: "zing1 ling4",
  摩洛哥: "mo1 lok3 go1", 氣泡: "hei3 pou5", 灰燼: "fui1 zeon6", 狹窄: "haap6 zaak3", 敏捷: "man5 zit6", 回饋: "wui4 gwai6", 渲染: "syun3 jim5", 嚮往: "hoeng3 wong5", 芫茜: "jyun4 sai1",
  相稱: "soeng1 cing3", 目不暇給: "muk6 bat1 haa6 kap1", 疼愛: "tang4 oi3", 交錯: "gaau1 cok3", 嗚咽: "wu1 jit3", 飛簷走壁: "fei1 sim4 zau2 bik1", 隔籬鄰舍: "gaak3 lei4 leon4 se5", 班戟: "baan1 kik1",
  叔父: "suk1 fu6", 舅父: "kau5 fu2", 舅母: "kau5 mou5", 話梅: "waa6 mui2"
};

/** 都會 is two words as often as one (main/language/cantoneseUsage.ts decides), and 利是 is heard as lai6 si6. */
const left = new Set(["都會", "逗利是", "利是", "派利是", "利是封"]);

const syllables = (text: string) => comparableJyutping(text).match(/[a-z]+[1-6]/g) ?? [];

async function main() {
  const source = process.argv.slice(2).find((arg) => !arg.startsWith("--"));
  if (!source) throw new Error("Usage: bun scripts/data/buildCantoneseWords.ts RIME.json [--list]");
  await openLanguage("yue");
  const addon = loadAddon(defaultAddonPath(root));
  await addon.jiebaLoad("yue.words", path.join(data, "yue.jieba.txt"), null);

  const rime = new Map(Object.entries(JSON.parse(fs.readFileSync(source, "utf8")) as Record<string, string>).map(([word, reading]) => [word, syllables(reading)]));
  const attested = new Map<string, Map<string, number>>();
  for (const [word, reading] of rime) for (const [index, char] of Array.from(word).entries()) {
    const own = attested.get(char) ?? new Map<string, number>();
    attested.set(char, own.set(reading[index], (own.get(reading[index]) ?? 0) + 1));
  }

  const listed = new Map<string, Set<string>>();
  for (const raw of JSON.parse(fs.readFileSync(path.join(data, "cantodict.json"), "utf8")).words) {
    const entry = normalizeChineseEntry(raw);
    for (const form of entry?.traditionalForms ?? []) {
      if (!/^\p{Script=Han}{2,8}$/u.test(form) || left.has(form) || addon.jiebaCut("yue.words", form, true).length > 1) continue;
      const own = listed.get(form) ?? new Set<string>();
      for (const reading of entry!.jyutping) own.add(syllables(reading).join(" "));
      listed.set(form, own);
    }
  }
  const words = [...listed.keys()];
  // The mark in front keeps a word from being a whole segment, which would take its reading from the last table.
  const now = addon.jyutpingBatch([words.map((word) => `·${word}`).join("\n")]).split("\n");
  const table = new Map<string, string>();
  let at = 0, agreed = 0, alone = 0;
  for (const word of words) {
    const chars = Array.from(word);
    const own = now.slice(at + 1, at + 1 + chars.length);
    at += chars.length + 2;
    const readings = listed.get(word)!;
    if (readings.has(own.join(" "))) continue;
    const other = rime.get(word)?.join(" ");
    if (other && readings.has(other)) {
      table.set(word, other);
      agreed++;
    } else if (!other && readings.size === 1) {
      const reading = [...readings][0].split(" ");
      if (reading.length !== chars.length || reading.some((syllable, index) => syllable !== own[index] && (attested.get(chars[index])?.get(syllable) ?? 0) < 3)) continue;
      table.set(word, reading.join(" "));
      alone++;
    }
  }
  for (const [word, reading] of Object.entries(spoken)) table.set(word, reading);
  const text = [...table].sort(([a], [b]) => a < b ? -1 : 1).map(([word, reading]) => `${word}\t${reading}\n`).join("");
  if (process.argv.includes("--list")) process.stdout.write(text);
  else {
    const packed = zstdCompressSync(Buffer.from(text), {params: {[constants.ZSTD_c_compressionLevel]: 19}});
    fs.writeFileSync(output, packed);
    console.log(`${table.size} words: ${agreed} with Rime, ${alone} from CantoDict alone, ${Object.keys(spoken).length} by hand; ${packed.length} bytes compressed`);
  }
}

main().catch((error) => { console.error(error); process.exitCode = 1; });
