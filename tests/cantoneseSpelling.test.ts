import assert from "node:assert/strict";
import {test} from "node:test";
import {asTyped, asUsual, isSimplified, keepOwnWords, sameWord, usualCantonese} from "../main/language/cantoneseSpelling";
import {cantoneseUsage, lineUsage} from "../main/language/cantoneseUsage";
import {otherForms} from "../main/language/cantoneseVariants";

test("characters typed for their sound are read as the usual ones", () => {
  for (const [typed, usual] of [
    ["我食左飯", "我食咗飯"], ["呢個係我既", "呢個係我嘅"], ["唔系咁", "唔係咁"], ["系度等你", "喺度等你"], ["佢系香港人", "佢係香港人"],
    ["你黎唔黎", "你嚟唔嚟"], ["岩岩食完", "啱啱食完"], ["甘樣唔得", "咁樣唔得"], ["冇野做", "冇嘢做"], ["番工好攰", "返工好攰"], ["執番好佢", "執返好佢"],
    ["我宜家好忙", "我而家好忙"], ["送比你", "送畀你"], ["我比佢激死", "我畀佢激死"], ["笑哂", "笑晒"], ["好靚噶", "好靚㗎"], ["幾多錢架", "幾多錢㗎"],
    ["訓唔著", "瞓唔著"], ["吾該", "唔該"], ["唔洗驚", "唔使驚"], ["呢d野", "呢啲嘢"], ["D人好煩", "啲人好煩"],
    ["够鐘翻工", "夠鐘返工"], ["搵翻部電話", "搵返部電話"], ["傾計傾到好夜", "傾偈傾到好夜"], ["買優惠劵", "買優惠券"], ["食叉燒飽", "食叉燒包"],
    ["我噶書", "我嘅書"], ["好食嘎", "好食㗎"], ["真係咖", "真係㗎"], ["記得帶遮啵", "記得帶遮噃"], ["食左腰果", "食咗腰果"],
    ["買左道具", "買咗道具"], ["去左路環", "去咗路環"]
  ]) assert.equal(usualCantonese(typed), usual);
});

test("the same characters in their own words stay", () => {
  for (const line of [
    "喺左邊", "轉左先", "左手", "左派", "我左諗右諗", "既然係咁", "中文系", "系統壞咗", "黎明", "巴黎好靚", "岩石", "石岩", "甘心", "野生動物", "在野黨", "番茄炒蛋",
    "一番話", "比賽開始", "佢比我高", "佢比我食得多", "比你好", "去宜家買嘢", "呢架車", "打架", "唔洗碗", "訓練好辛苦", "維他命D", "3D電影", "iPad好用", "我食咗飯",
    "學翻譯", "推翻", "打翻杯水", "翻炒", "翻開本書", "傾計劃", "食到好飽",
    "我左膝痛", "佢左前臂斷咗", "我左腦", "左下角", "巉岩", "飲杯咖啡", "佢有架車", "我架車壞咗", "買咗架新車", "噶瑪蘭"
  ]) assert.equal(usualCantonese(line), line);
  // A word of the learner's own keeps its spelling.
  assert.equal(usualCantonese("食左飯", ["左飯"]), "食左飯");
});

test("tokens show what was typed, and keep the usual spelling for lookups", () => {
  const tokens = [{origin: "食", separation: [{main: "食", jyutping: "sik6"}]}, {origin: "咗嘢", separation: [{main: "咗", jyutping: "zo2"}, {main: "嘢", jyutping: "je5"}]}];
  const typed = asTyped(tokens, "食左野");
  assert.equal(typed[0], tokens[0]);
  assert.deepEqual(typed[1], {origin: "左野", basicForm: "咗嘢", separation: [{main: "左", jyutping: "zo2"}, {main: "野", jyutping: "je5"}]});
  assert.deepEqual(asUsual(typed).map(({origin}) => origin), ["食", "咗嘢"]);
  assert.equal(asUsual(tokens), tokens);
});

test("the learner's own words keep the characters they were entered with", () => {
  assert.equal(keepOwnWords("邊度有頭髮賣", "边度有头发卖", ["头发"]), "邊度有头发賣");
  assert.equal(keepOwnWords("邊度", "边度", []), "邊度");
  assert.equal(keepOwnWords("邊度", "边度", [""]), "邊度");
});

test("another script or form is the same word, and a character typed for its sound isn't", () => {
  for (const [typed, usual] of [["边度", "邊度"], ["够", "夠"], ["説", "說"], ["关系", "關係"], ["没关系", "沒關係"], ["联系", "聯繫"]]) assert.ok(sameWord(typed, usual), typed);
  for (const [typed, usual] of [["左", "咗"], ["系", "係"], ["架", "㗎"], ["食左", "食咗"], ["翻工", "返工"], ["食", "食嘢"]]) assert.ok(!sameWord(typed, usual), typed);
});

test("what a word does in its line goes by the usual spelling", () => {
  const typed = [{origin: "我"}, {origin: "食"}, {origin: "左", basicForm: "咗"}, {origin: "飯"}];
  const usual = [{origin: "我"}, {origin: "食"}, {origin: "咗"}, {origin: "飯"}];
  assert.equal(cantoneseUsage(typed, 2), cantoneseUsage(usual, 2));
  const mine = [{origin: "佢"}, {origin: "有"}, {origin: "架"}, {origin: "車"}];
  assert.equal(cantoneseUsage(mine, 2), "vehicle");
  assert.equal(lineUsage(mine, "架"), "vehicle");
  assert.equal(cantoneseUsage([{origin: "個"}, {origin: "架"}, {origin: "好"}, {origin: "重"}], 1), undefined);
  // 噃 typed as 啵 is asked for under 噃.
  const reminder = [{origin: "記得"}, {origin: "啵", basicForm: "噃"}];
  assert.equal(lineUsage(reminder, "噃"), cantoneseUsage([{origin: "記得"}, {origin: "噃"}], 1));
  assert.equal(lineUsage(reminder, "啵"), undefined);
});

test("the reading tells a meeting from what will be", () => {
  const line = (jyutping: string) => [{origin: "個"}, {origin: "會", jyutping}, {origin: "幾時"}, {origin: "開"}];
  assert.equal(cantoneseUsage(line("wui2"), 1), "meeting");
  assert.notEqual(cantoneseUsage(line("wui5"), 1), "meeting");
  assert.equal(cantoneseUsage([{origin: "業主"}, {origin: "會", jyutping: "wui2"}], 1), "club");
});

test("a word in the other spelling of Hong Kong is the same word", () => {
  assert.deepEqual(otherForms("說"), ["説"]);
  assert.deepEqual(otherForms("户口"), ["戶口"]);
  assert.deepEqual(otherForms("溫習"), ["温習"]);
  // One character at a time, and then all of them.
  assert.deepEqual(otherForms("說衞"), ["説衞", "說衛", "説衛"]);
  assert.deepEqual(otherForms("返工"), []);
});

test("a line in simplified characters is told apart", () => {
  for (const line of ["你去边度", "点解唔话我知", "听日开会"]) assert.ok(isSimplified(line), line);
  for (const line of ["你去邊度", "點解唔話我知", "皇后大道東", "只係想講", "系度等你", "乾淨", "食左飯"]) assert.ok(!isSimplified(line), line);
});
