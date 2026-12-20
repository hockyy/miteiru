const digits = "〇一二三四五六七八九";
const monthReadings = ["", "いち", "に", "さん", "し", "ご", "ろく", "しち", "はち", "く", "じゅう", "じゅういち", "じゅうに"];
const nativeReadings = ["", "ひと", "ふた", "みっ", "よっ", "いつ", "むっ", "なな", "やっ", "ここの"];
const dateNumbers = Array.from({length: 31}, (_, i) => {
  const n = i + 1;
  return ["", "十", "二十", "三十"][Math.floor(n / 10)] + (n % 10 ? digits[n % 10] : "");
});

// Alternate spellings for *indexed* tournament words only. Do not normalize
// the entire subtitle: that would also change katakana, names and punctuation.
export function japaneseTournamentSpellings(term: string): string[] {
  const match = /^(?:(ベスト)([0-9０-９]{1,2})|([0-9０-９]{1,2}|[一二三四五六七八九十])(先|強|タテ|回戦|本先取|連勝|連敗))$/.exec(term);
  if (!match) return [];
  const [, before = "", rank, count, unit = ""] = match;
  const raw = rank || count;
  const kanji = dateNumbers.indexOf(raw);
  const number = kanji >= 0 ? String(kanji + 1) : raw.normalize("NFKC");
  if (number.startsWith("0")) return [];
  let forms = [before];
  for (const digit of number) {
    const wide = String.fromCharCode(digit.charCodeAt(0) + 0xfee0);
    forms = forms.flatMap(prefix => [prefix + digit, prefix + wide]);
  }
  // 三先 is also a place name (みさき). Keep it out of automatic joins.
  if (unit && unit !== "先" && Number(number) <= 10) forms.push(dateNumbers[Number(number) - 1]);
  return forms.map(form => form + unit).filter(form => form !== term);
}

export function japaneseDayKey(surface: string) {
  if (!surface.endsWith("日")) return;
  const raw = surface.slice(0, -1);
  if (dateNumbers.includes(raw)) return surface;
  if (!/^[0-9０-９]{1,2}$/.test(raw)) return;
  const numeral = dateNumbers[Number(raw.normalize("NFKC")) - 1];
  if (numeral) return numeral + "日";
}

export function japaneseDayOrdinal(target: string) {
  if (target === "何日") return "what day?";
  const n = dateNumbers.indexOf(target.slice(0, -1)) + 1;
  if (!n || !target.endsWith("日")) return;
  const suffix = n >= 11 && n <= 13 ? "th" : ["th", "st", "nd", "rd"][n % 10] ?? "th";
  return n + suffix;
}

export function afterMonth(words: readonly {origin: string}[], index: number) {
  const offset = words[index - 1]?.origin === "の" ? 2 : 1;
  return /^(?:今|来|先|再来|毎|翌|先々|何|[一二三四五六七八九]|十[一二]?|(?:[0０]?[1-9１-９]|[1１][0-2０-２]))月$/.test(words[index - offset]?.origin ?? "");
}

// IPADIC recognizes ４月 as April but often reads 4 / 月 as "4 / moon".
// Normalize only these two closed series of whole dictionary words. Leave
// general counters and their separately analyzed pronunciations intact.
export function japaneseCount(surface: string) {
  if (surface === "何月") return {basicForm: "何月", hiragana: "なんがつ", pos: "名詞-副詞可能"};
  const match = /^([0-9０-９]{1,2})(月|つ)$/.exec(surface);
  if (!match) return;
  const [, raw, unit] = match;
  const value = Number(raw.normalize("NFKC"));
  const month = unit === "月";
  if (!value || !month && raw.length !== 1) return;
  const stem = (month ? monthReadings : nativeReadings)[value];
  if (!stem) return;
  const basicForm = dateNumbers[value - 1] + unit;
  const hiragana = stem + (month ? "がつ" : "つ");
  return {basicForm, hiragana, pos: month ? "名詞-副詞可能" : "名詞-一般"};
}

// The native analyzer merges written numerals into one token. A composed
// number such as 千二百 has a reading but need not have a JMdict entry.
// Parse groups in decreasing order, rejecting lists like 一二 and compounds
// like 万一. Use a decimal string for 兆 values beyond JS integer precision.
export function kanjiNumeralHint(term: string) {
  if (term.length < 2 || term.length > 32 || !/^[〇一二三四五六七八九十百千万億兆]+$/.test(term)) return;
  if (term.includes("〇") && !/[十百千万億兆]/.test(term)) {
    return Array.from(term, digit => digits.indexOf(digit)).join("");
  }
  if (!/[十百千万億兆]/.test(term)) return;
  const groups = [0, 0, 0, 0];
  let lastGroup = groups.length, lastUnit = 10000, value = 0, pending = 0;
  for (const char of term) {
    const digit = digits.indexOf(char);
    if (digit !== -1) {
      if (pending || !digit) return;
      pending = digit;
      continue;
    }
    const unit = "十百千".indexOf(char);
    if (unit !== -1) {
      const place = 10 ** (unit + 1);
      if (place >= lastUnit) return;
      value += (pending || 1) * place;
      lastUnit = place;
    } else {
      const group = "万億兆".indexOf(char) + 1;
      if (!group || group >= lastGroup || !value && !pending) return;
      groups[group] = value + pending;
      lastGroup = group;
      value = 0;
      lastUnit = 10000;
    }
    pending = 0;
  }
  groups[0] = value + pending;
  return groups.reverse().map(group => String(group).padStart(4, "0")).join("").replace(/^0+/, "")
    .replace(/\B(?=(\d{3})+(?!\d))/g, ",");
}
