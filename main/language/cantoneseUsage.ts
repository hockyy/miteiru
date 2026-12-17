// Some short words change sense or tone with a neighbour. Keep the words
// separately selectable, and send only a bounded sense key to the gloss cache.
const variants = {
  this:      {word: "呢", hint: "this", reading: "nei1"},
  topic:     {word: "呢", hint: "as for…"},
  praise:    {word: "正", hint: "awesome", reading: "zeng3"},
  ongoing:   {word: "正", hint: "now"},
  very:      {word: "好", hint: "very"},
  should:    {word: "要", hint: "should"},
  objection: {word: "喎", hint: "though"},
  let:       {word: "等", hint: "let"},
  allow:     {word: "畀", hint: "let"},
  allowAlt:  {word: "俾", hint: "let"},
  passive:   {word: "畀", hint: "passive"},
  passiveAlt:{word: "俾", hint: "passive"},
  video:     {word: "片", hint: "video", reading: "pin2"},
  segment:   {word: "段", hint: "counter"},
  need:      {word: "使", hint: "need", reading: "sai2"},
  briefly:   {word: "下", hint: "a bit", reading: "haa5"},
  brieflyHa: {word: "吓", hint: "a bit", reading: "haa5"},
  next:      {word: "下", hint: "next", reading: "haa6"},
  result:    {word: "到", hint: "manage", reading: "dou2"},
  hold:      {word: "住", hint: "keep"},
  yet:       {word: "住", hint: "yet"},
  object:    {word: "將", hint: "object"},
  mic:       {word: "咪", hint: "mic", reading: "mai1"},
  forbid:    {word: "咪", hint: "don't", reading: "mai5"},
  doneYet:   {word: "未", hint: "yet?"},
  more:      {word: "啲", hint: "more"},
  some:      {word: "有啲", hint: "some"},
  really:    {word: "咩", hint: "really?"},
  possess:   {word: "嘅", hint: "’s"},
  relative:  {word: "嘅", hint: "that"},
  modifier:  {word: "嘅", hint: "links"},
  assert:    {word: "嘅", hint: "indeed"},
  money:     {word: "蚊", hint: "dollar"},
  insect:    {word: "蚊", hint: "insect"},
  before:    {word: "過", hint: "before"},
  again:     {word: "過", hint: "again"},
  than:      {word: "過", hint: "than"},
  cross:     {word: "過", hint: "cross"},
  hey:       {word: "喂", hint: "hey!", reading: "wai3"},
  agree:     {word: "好", hint: "okay"},
  thanks:    {word: "晒", hint: "a lot"},
  letGo:     {word: "算", hint: "let go"},
  then:      {word: "啦", hint: "then"},
  notice:    {word: "喎", hint: "oh!", reading: "wo3"},
  exclaim:   {word: "啊", hint: "ah!", reading: "aa1"},
  puzzled:   {word: "啊", hint: "huh?", reading: "aa2"},
  surprise:  {word: "啊", hint: "ah"},
  emphasis:  {word: "啊", hint: "stress"},
  suggest:   {word: "啦", hint: "let’s"},
  urge:      {word: "啦", hint: "urging"},
  change:    {word: "啦", hint: "now"},
  question:  {word: "呢", hint: "and…?"},
  wonder:    {word: "呢", hint: "wonder"},
  armour:    {word: "甲", hint: "armour"},
  break:     {word: "爆", hint: "break"},
  ten:       {word: "拾", hint: "ten"},
  time:      {word: "點", hint: "o’clock"},
  place:     {word: "度", hint: "place"},
  ask:       {word: "唔該", hint: "please"}
};

type Variant = keyof typeof variants;
const final = (next: string) => !next || /^[\p{P}\s]/u.test(next);
const pronouns = new Set(["我", "我哋", "你", "你哋", "佢", "佢哋", "大家"]);
const numeral = /^[零〇一二兩三四五六七八九十廿卅百千萬億壹貳參肆伍陸柒捌玖佰仟\d０-９]+$/;
const gradable = new Set([
  "正", "正呀", "勁", "叻", "靚", "開心", "攰", "鍾意", "想", "快", "慢", "大", "細", "難", "易",
  "好笑", "好玩", "好睇", "好聽", "好食", "緊張", "得意", "搞笑", "犀利", "驚", "嬲", "貴", "平", "遠",
  "近", "唔開心", "特別", "有趣", "明顯", "重要", "簡單", "容易", "慘", "癲", "嘈", "忙", "辛苦"
]);
const tentative = new Set([
  "睇", "試", "聽", "諗", "講", "傾", "問", "幫", "望", "查", "搵", "睇睇", "玩", "食", "飲", "休息",
  "唞", "笑", "練", "數", "解釋", "示範", "介紹", "展示", "做", "按", "等", "諗諗", "檢查", "分享",
  "估", "試試", "感受", "開", "留意", "撳", "討論", "研究", "比較", "考慮", "想像"
]);
const resultVerbs = new Set(["攞", "搵", "聽", "睇", "諗", "估", "贏", "做", "入", "見", "講", "買", "拎", "記", "追", "接", "學", "識", "抽", "玩", "過"]);

export const modifiesThing = (previous: string, part?: string) =>
  pronouns.has(previous) || part === "v" || part === "n" || part === "a" || gradable.has(previous)
  || /^(咗|緊|過|要|知|講|做|買|想|睇到|聽到|搵到|好|真|新|自己|噉|咁|其他|所有|一樣|同樣)$/.test(previous);

const experience = new Set(["睇", "聽", "講", "見", "試", "做", "玩", "諗", "食", "飲", "去", "用", "買", "試玩", "學", "讀", "問", "睇到"]);
const compare = new Set(["快", "慢", "大", "細", "靚", "高", "矮", "長", "短", "強", "勁", "貴", "平", "重", "輕", "多", "少", "好", "差"]);

export function cantoneseUsage(tokens: readonly {origin: string; part?: string}[], index: number): Variant | undefined {
  const word = tokens[index]?.origin;
  const previous = tokens[index - 1]?.origin ?? "";
  const next = tokens[index + 1]?.origin ?? "";
  const beforePrevious = tokens[index - 2]?.origin ?? "";
  switch (word) {
    case "要": if (next === "點" || next === "點樣") return "should"; break;
    case "喎":
      if (previous === "係" && beforePrevious === "唔") return "objection";
      if (final(next) && (gradable.has(previous) || previous === "幾好")) return "notice";
      break;
    case "喂":
      if (final(previous) && /^[！!]/.test(next)) return "hey";
      break;
    case "蚊":
      if (numeral.test(previous) || /^(幾多|幾|半)$/.test(previous)
          || (/^[ \t\u3000]+$/.test(previous) && numeral.test(beforePrevious))
          || (previous.endsWith("幾") && numeral.test(previous.slice(0, -1)))) return "money";
      if (/^(隻|啲|打|捉|驅)$/.test(previous) || next === "咬") return "insect";
      break;
    case "片":
      if (/^(條|段|拍|剪|出|放|睇|上載|上傳)$/.test(previous)) return "video";
      break;
    case "段":
      if (/^(片|影片|短片|時間|路|錄音|對話|文字)$/.test(next)) return "segment";
      break;
    case "畀":
    case "俾": {
      // 畀我啲時間 "give me time", 畀我試 "let me try", 畀佢呃咗 "was tricked by them".
      const action = tokens[index + 2]?.origin ?? "";
      const after = tokens[index + 3]?.origin ?? "";
      const animal = /^(蚊|狗|貓|蛇|蟲)$/.test(next) && action === "咬"
        || (next === "隻" && /^(蚊|狗|貓|蟲)$/.test(action) && after === "咬");
      if (animal || (pronouns.has(next) && /^(打|呃|鬧|踢|捉|搶|殺|撞|咬)$/.test(action) && after === "咗")) {
        return word === "畀" ? "passive" : "passiveAlt";
      }
      if (pronouns.has(next) && (final(previous) || pronouns.has(previous) || /^(可唔可以|可以|想|不如|唔好)$/.test(previous))
          && /^(試|睇|聽|講|諗|玩|問|揀)(下|吓)?$/.test(action)) return word === "畀" ? "allow" : "allowAlt";
      break;
    }
    case "過":
      if (previous === "再試" || (beforePrevious === "再" && experience.has(previous))) return "again";
      if (experience.has(previous)) return "before";
      if (compare.has(previous) && (pronouns.has(next) || /^(呢|嗰|以前|上次|之前)/.test(next))) return "than";
      if (/^(馬路|橋|海|河|關)$/.test(next)) return "cross";
      break;
    case "甲": if (/^(爆|裝|盔|護|穿)$/.test(previous)) return "armour"; break;
    case "爆": if (next === "甲") return "break"; break;
    case "拾": if (numeral.test(previous) || numeral.test(next)) return "ten"; break;
    case "啊":
      if (!previous || /^[。！？!?]$/.test(previous)) {
        if (/^[?？]/.test(next)) return "puzzled";
        if (/^[!！]/.test(next)) return "exclaim";
        if (/^[，,]/.test(next)) return "surprise";
      }
      if (/^[!！]/.test(next)) return "emphasis";
      break;
    case "啦":
      if (previous === "好" && final(beforePrevious) && final(next)) return "then";
      if (beforePrevious === "一齊" || (beforePrevious === "我哋" && previous === "走")) return "suggest";
      if ((beforePrevious === "快" && previous === "啲") || previous === "快啲") return "urge";
      if (previous === "咗") return "change";
      break;
    case "呢":
      if (/^[個度邊啲樣件隻張位本種間部場次幾日排一兩三班條粒首套段架步支對]/.test(next)) return "this";
      if (previous && final(next)) {
        if (pronouns.has(previous) && (!next || /^[?？]/.test(next))) return "question";
        return /^[?？]/.test(next) ? "wonder" : "topic";
      }
      break;
    case "正":
      if (/^(好|咁|幾|超|勁|最|真係|非常|好鬼)$/.test(previous)) return "praise";
      if (/^(喺|準備|努力|做|講|睇|打|等|進行)/.test(next)) return "ongoing";
      break;
    case "好":
      if (final(previous) && next === "啦" && final(tokens[index + 2]?.origin ?? "")) return "agree";
      if (gradable.has(next) || tokens[index + 1]?.part === "a") return "very";
      break;
    case "晒": if (previous === "唔該" || previous === "多謝") return "thanks"; break;
    case "算": if (next === "啦") return "letGo"; break;
    case "等": if (pronouns.has(next) && (!previous || /^[\p{P}]$/u.test(previous))) return "let"; break;
    case "使": if (previous === "唔" || previous === "冇" || next === "唔") return "need"; break;
    case "下":
    case "吓":
      if (word === "下" && /^(一|星期|禮拜|次|個月|場|個星期|年|輪|局)/.test(next)) return "next";
      if (word === "下" && next === "個" && (previous === "等" ||
          /^(星期|禮拜|月|年度|季度)$/.test(tokens[index + 2]?.origin ?? ""))) return "next";
      if (tentative.has(previous)) return word === "下" ? "briefly" : "brieflyHa";
      break;
    case "到":
      if (resultVerbs.has(previous) || ((previous === "唔" || previous === "得") && resultVerbs.has(beforePrevious))) return "result";
      break;
    case "住":
      if (beforePrevious === "唔好" || beforePrevious === "咪") return "yet";
      if (/^(攞|聽|睇|望|對|帶|等|拎|跟|揸|記|捉|按|撳|擋|阻|睇實)$/.test(previous)) return "hold";
      break;
    case "咪":
      if (/^(開|閂|熄|插|拔|換)$/.test(beforePrevious) && previous === "咗") return "mic";
      if (/^(個|支|枝)$/.test(beforePrevious) && /^(新|舊|無線|有線)$/.test(previous)) return "mic";
      if (/^(個|支|枝|開|閂|熄|試|插|拔|換|用)$/.test(previous)) return "mic";
      if ((!previous || pronouns.has(previous) || final(previous)) && /^(再|玩|講|咁|嘈|搞|走|郁|理)/.test(next)) return "forbid";
      break;
    case "未": if (final(next) || /^(呀|啊|呢|啫)$/.test(next)) return "doneYet"; break;
    case "將": if (pronouns.has(next) || /^[呢嗰啲個件隻部條]/.test(next)) return "object"; break;
    case "啲": if (/^(快|慢|早|遲|多|少|大|細|近|遠|平|好|靚|清楚)$/.test(previous)) return "more"; break;
    case "有啲": if (/^(人|嘢|朋友|同學|觀眾|問題|時間|錢|地方|事)$/.test(next)) return "some"; break;
    case "咩": if (final(next) && /^(係|唔係|得|咗|㗎|嘅|真係|會|好|可以)$/.test(previous)) return "really"; break;
    case "嘅":
      if (pronouns.has(previous) || previous === "自己") return "possess";
      if (final(next) && /^(真|冇事|得|可以|一定)$/.test(previous) && !/^[？?]/.test(next)) return "assert";
      if (tokens[index + 1]?.part === "n" || /^(嘢|人|事|時候|地方|朋友|問題|機會|時間)$/.test(next)) {
        if (tokens[index - 1]?.part === "a" || gradable.has(previous) || /^(好|新|咁|噉|一樣|同樣)$/.test(previous)) return "modifier";
        if (tokens[index - 1]?.part === "n" && !/^(咁|噉)$/.test(previous)) return "possess";
        if (tokens[index - 1]?.part === "v" || /^(咗|緊|過|做|講|睇到|搵到|聽到)$/.test(previous)) return "relative";
      }
      if (next === "嘢" && previous) return "relative";
      break;
    case "點": if (/^([一二兩三四五六七八九十]+|\d+|幾)$/.test(previous)) return "time"; break;
    case "度":
      if (/^(呢|嗰|邊|我|你|佢)$/.test(previous)
          || (/^(喺|去|返|嚟|向)$/.test(beforePrevious) && tokens[index - 1]?.part === "n")) return "place";
      break;
    case "唔該": if (/^(你|幫|借|畀|俾|等|讓|開|唔好)/.test(next)) return "ask"; break;
  }
}

export function cantoneseVariant(word: string, usage?: string): {hint: string; reading?: string} | undefined {
  if (!usage || !Object.hasOwn(variants, usage)) return;
  const variant = variants[usage as Variant];
  return variant.word === word ? variant : undefined;
}

// Lookups by spelling have no cursor position. If two occurrences need
// different senses, retain the pack order and let the user choose.
export function lineUsage(tokens: readonly {origin: string; part?: string; userDictionaryId?: string; userDictionarySource?: string}[] | undefined, word: string) {
  if (!tokens || word.length !== 1) return;
  let found: Variant | undefined;
  for (const [i, token] of tokens.entries()) {
    if (token.origin !== word) continue;
    if (token.userDictionaryId || token.userDictionarySource) return;
    const usage = cantoneseUsage(tokens, i);
    if (!usage || (found && found !== usage)) return;
    found = usage;
  }
  return found;
}

// Identify the relevant CantoDict entry by its sense rather than an ID
// which may change when the learner installs a newer language pack.
const usageSenses: Partial<Record<Variant, RegExp>> = {
  money: /^dollar\b/i, insect: /^mosquito\b/i, before: /past experience/i, again: /over again/i,
  than: /^than\b/i, cross: /^to cross\b/i, very: /adjective marker/i, agree: /^sure\b/i,
  possess: /possession/i, relative: /modifying clause/i, modifier: /modifying clause/i, assert: /express confidence/i,
  mic: /^mic\b/i, forbid: /^don't\b/i, result: /after verbs as complements/i,
  praise: /^good\b/i, really: /yes-no questions/i, briefly: /tentatively/i,
  this: /^this\b/i, hey: /^hey\b/i, notice: /realization/i
};

export function matchesCantoneseUsage(word: string, usage: string | undefined, senses: string[]) {
  if (!cantoneseVariant(word, usage)) return false;
  const pattern = usageSenses[usage as Variant];
  return !!pattern && senses.some(sense => pattern.test(sense));
}
