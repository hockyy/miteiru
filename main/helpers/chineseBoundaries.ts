import {chineseBoundaries, mandarinPhrases, mandarinSplits, mandarinSpoken} from "../dictionary/studyPacks";
import {separateCantoneseCompound} from "../language/cantoneseUsage";
import {
  alsoForSomeone, countsKinds, cutFood, handVerb, hasMandarinTitle, isMandarinSurname, knifeObject, modalBeforeCome,
  numberedItem, reportsAbsence, smallAmount, startsHelping, waterSuggestion
} from "../language/mandarinUsage";
import {adverbialDe, attireNoun, zheHeadword} from "../language/mandarinParticles";
import type {TaggedChineseWord} from "../../renderer/platform/backend/shims/jieba";

// Only handle complete readings of the clock. A standalone 一点 can
// still mean "a little", and 三点五 can still be a decimal.
const clock = /^(今早|明早|今晚|明晚|昨晚|早|晚)?(零|[一二两兩三四五六七八九]|十[一二三四五六七八九]?|二十[一二三四]?)([点點][钟鐘]?)(半)?$/;

function clockParts(word: string) {
  if (!/[点點]/.test(word) || /^一[点點]$/.test(word)) return;
  const match = clock.exec(word);
  if (!match) return;
  const [, period, hour, unit, half] = match;
  const number = hour.length > 2 ? ["二十", hour[2]] : [hour];
  return [period, ...number, unit, half].filter(Boolean);
}

// Jieba lists many complete quantities (三遍, 第三排, 第三十一章).
// Reuse searchable numerals, including 十一 and 三十. 五行 is the five
// phases and 一行 can mean a delegation. Neither is a plain count here.
const counted = /^(第?)([一二三四五六七八九两兩几幾]|[二三四五六七八九]?十[一二三四五六七八九几幾]?)([遍排层層行楼樓章段页頁册冊届屆篇首名批集趟棵辆輛架瓶套顿頓栋棟幢座项項片格组組道招部笔筆起发發科门門样樣幅朵封碗杯盏盞间間所列扇双雙枚罐盒粒轮輪圈题題节節关關支户戶桌盘盤床])$/;
// 一起 (together), 四起 (spring up everywhere) and 五笔 (the Wubi
// input method) have independent meanings, even next to numbers.
const lexicalCount = /^(?:第?[一二][轮輪]|一[遍排层層行套顿頓片部道起样樣门門]|[两兩几幾][样樣]|五[行笔筆]|三[项項门門]|四起|二道)$/;
function countedParts(word: string) {
  if (word.length < 2 || word.length > 5) return;
  if (/^(?:无数|無數)[次遍个個种種件名颗顆位条條本张張年人场場天回家双雙]$/.test(word)
      && !mandarinSplits.has(word) && !mandarinSpoken.has(word) && !mandarinPhrases.has(word)) {
    return [word.slice(0, 2), word[2]];
  }
  if (/^[一二两兩三四五六七八九十几幾][处處]$/.test(word)
      && !mandarinSplits.has(word) && !mandarinSpoken.has(word) && !mandarinPhrases.has(word)) return Array.from(word);
  // School grades (三年级) count 年级. Game levels (十五级) count
  // 级. Keep lexical grades such as 一级 and 四级 and the name 低年级.
  if (/[级級]$/.test(word) && !mandarinSplits.has(word) && !mandarinSpoken.has(word) && !mandarinPhrases.has(word)) {
    const grade = /^([一二三四五六七八九两兩几幾半]|多少|[二三四五六七八九]?十[一二三四五六七八九]?)(年?[级級])$/.exec(word);
    if (grade && !/^[一二三四][级級]$/.test(word)) {
      const [, n, unit] = grade;
      return n.length === 3 ? [n.slice(0, 2), n[2], unit] : [n, unit];
    }
  }
  // Measure words used for length often arrive attached to a numeral.
  // Split complete quantities only. 千米 itself means kilometer.
  if (word.endsWith("米") && !mandarinSplits.has(word) && !mandarinSpoken.has(word) && !mandarinPhrases.has(word)) {
    const distance = /^([一二三四五六七八九两兩几幾半]|[二三四五六七八九]?十[一二三四五六七八九几幾]?)([千分厘毫微纳納]?米)$/.exec(word);
    if (distance) {
      const [, n, unit] = distance;
      return n.length === 3 ? [n.slice(0, 2), n[2], unit] : [n, unit];
    }
    if (/^[一二三四五六七八九两兩几幾]?百米$/.test(word)) return Array.from(word);
  }
  if (word.length === 3 && /^[二三四五六七八九]十[一二三四五六七八九]$/.test(word)) {
    return [word.slice(0, 2), word[2]];
  }
  const match = counted.exec(word);
  if (!match || lexicalCount.test(word)
      || mandarinSpoken.has(word) || mandarinPhrases.has(word)) return;
  // Keep a pack's grouping (第一 + 项) ahead of the generic ordinal rule.
  if (mandarinSplits.has(word)) return;
  const [, ordinal, number, unit] = match;
  const digits = number.length === 3 ? [number.slice(0, 2), number[2]] : [number];
  return ordinal ? [ordinal, ...digits, unit] : [...digits, unit];
}

// Jieba also indexes full prices, percentages and years. Keep dictionary
// units such as 二十, 百万 and 美元 clickable. Restrict this to complete
// numeric tokens so a name, idiom or product with a number stays intact.
const amount = /^(百分之)?([零〇一二两兩三四五六七八九十百千万萬亿億几幾多]+)([块塊][钱錢]?|[美日欧歐澳港加]?元|[美港]金|[岁歲][时時]?|分[钟鐘]|[名人支下桶本件张張位种種次个個秒岁歲时時号號分页頁年斤])?$/;
const fixedAmount = /^(?:一五一十|千千[万萬]{2}|三七二十一|[万萬][一万萬千]|[亿億][万萬]|[千百十][万萬]|[千十万萬][亿億]|[几幾]千|百十|二十多|十多[亿億]|十分|百[分年]|千年|[万萬][分人年岁歲])$/;
function mandarinAmount(word: string, next: string) {
  if (word.length < 2 || word.length > 24 || !/^[数數零〇一二两兩三四五六七八九十百千万萬亿億几幾]/.test(word)
      || mandarinSplits.has(word) || mandarinSpoken.has(word) || mandarinPhrases.has(word)
      || fixedAmount.test(word)) return;
  const estimate = /^([数數])([十百千万萬亿億])([万萬]?)([个個名位人家种種米年下次天张張件元套辆輛台臺页頁]?)$/.exec(word);
  if (estimate) {
    const [, count, magnitude, tenThousand, unit] = estimate;
    // 数百, 数万 and 数百万 already have their own dictionary entries.
    if (/^[百万萬]$/.test(magnitude)) return unit ? [count + magnitude + tenThousand, unit] : undefined;
    return [count, magnitude, tenThousand, unit].filter(Boolean);
  }
  if (/^(?:四五|五六|六七|七八|八九)$/.test(word)
      && /^(?:[个個件名位人家种種米年月张張次秒天岁歲本条條百千万萬元块塊]|小[时時]|分[钟鐘])/.test(next)) return Array.from(word);
  const match = amount.exec(word);
  if (!match) return;
  const [, percent, value, unit = ""] = match;
  // 一块 is already a dictionary word (and can mean "together").
  // Separate other single-digit quantities so context can resolve the
  // difference between 切成三块 and 花了三块钱.
  if (!percent && /^[二两兩三四五六七八九几幾]$/.test(value) && /^[块塊][钱錢]?$/.test(unit)) return Array.from(word);
  // 二百五 is also an insult. Keep the lexical reading without a unit.
  if (word === "二百五" && !/^(?:[块塊元斤米岁歲]|美元|[个個]人)/.test(next)) return;
  if (!percent && !/[十百千万萬亿億]/.test(value)) {
    // Split a digit-by-digit year (二〇二六), but keep 三七, 五一 etc.
    if (!/^[一二][〇零一二三四五六七八九]{3}$/.test(value) || unit !== "年" && (unit || next !== "年")) return;
  }
  if (value.includes("多") && !/^[^多]*[十百千万萬亿億]多[万萬亿億]?$/.test(value)) return;
  // In 一百一十一, 一十 is the tens place, not part of 十一.
  const parts = value.match(/[二三四五六七八九]十|[百十][万萬]|(?<!一)十[一二三四五六七八九几幾]|[几幾]千|./g)!;
  if (percent) parts.unshift(percent);
  if (unit) {
    if (/^[块塊岁歲]/.test(unit)) parts.push(...unit);
    else parts.push(unit);
  }
  if (parts.length > 1) return parts;
}

function mandarinParts(tokens: TaggedChineseWord[], i: number) {
  const word = tokens[i].s;
  const prev = tokens[i - 1]?.s ?? "";
  if (startsHelping(word, prev, tokens[i + 1]?.s, tokens[i + 2]?.s)) return Array.from(word);
  // 想开了 means coming to terms with something. With an object
  // like an account or a shop, 想 is a separate modal ("want to").
  if (/^想[开開]$/.test(word) && /^(?:一?[个個家局场場台扇瓶罐间間]|[两兩几幾][个個家]|店|直播|空[调調]|音[响響]|[灯燈]|[门門]|窗|[电電][视視脑腦]|[麦麥]|[账帳賬帐][户戶号號]|房[间間]|[玩说說]笑)/.test(tokens[i + 1]?.s ?? "")) {
    return Array.from(word);
  }
  // 吃干饭的 can be an insult. A choice between rice and congee is literal.
  if (/^吃[干乾][饭飯]$/.test(word)) {
    const before = tokens.slice(Math.max(0, i - 4), i).map(t => t.s).join("");
    const after = tokens.slice(i + 1, i + 5).map(t => t.s).join("");
    if (/粥(?:[还還]是|或是|或者)$/.test(before) || /^(?:[还還]是|或是|或者)[吃喝]?粥/.test(after)) return ["吃", word.slice(1)];
  }
  if (/^[种種][菜花田草树樹]$/.test(word) && countsKinds(prev)) return Array.from(word);
  if (/^[二三四五六七八九十两兩几幾][种種]$/.test(word)) return Array.from(word);
  // 孩子正长牙: cutting teeth, and no tusk.
  if (/^[长長]牙$/.test(word) && /^(?:正|正在|在|[还還]|[没沒]|又|[会會]|要|快|[刚剛]|[刚剛]{2}|[开開]始|已[经經]|孩子|小孩|[宝寶]{2}|娃|娃娃|大|都)$/.test(prev)) return Array.from(word);
  // 钥匙卡在锁里: the key is stuck, and isn't a key card.
  if (/^(?:[钥鑰]匙|[电電]梯|拉[链鏈]|[车車]|手|[头頭]|[脚腳]|[鱼魚]刺|[门門])卡$/.test(word) && /^(?:在|住|了|[进進])/.test(tokens[i + 1]?.s ?? "")) return [word.slice(0, -1), word.slice(-1)];
  // 排了两行人: pedestrians would be counted with 个.
  if (word === "行人" && /^[二三四五六七八九十两兩几幾]$/.test(prev)) return Array.from(word);
  // 赢得比赛 (yíngdé, win a match) and 赢得很轻松 (yíng de,
  // win easily) have different readings and different lookup targets.
  if (/^[赢贏]得$/.test(word)) {
    const tail = tokens.slice(i + 1, i + 6).map(t => t.s).join("");
    if (/^(?:太|很|相[当當]|特[别別]|真|挺|不|[这這那][么麼]|有[点點]|非常|格外|比[较較])?(?:漂亮|[轻輕][松鬆]|[艰艱][难難]|痛快|利落|[惊驚][险險]|[险險]|[悬懸]|干[净淨]|乾淨|辛苦|[顺順]利|精彩|[彻徹]底|[侥僥][幸倖]|不容易|快|慢)(?!的|感|速|手|者)/.test(tail)) {
      return Array.from(word);
    }
  }
  const month = /^([一二三四五六七八九]|十[一二]?)(月[初底])$/.exec(word);
  if (month) return [month[1], month[2]];
  if (/^[过過]手$/.test(word) && handVerb.test(prev)) return Array.from(word);
  // 一号, 二号 and 五号 have standalone dictionary entries. In 一号线
  // or 一号选手 the number labels a route or entrant, not a calendar day.
  const label = /^([一二三四五六七八九]|[二三四五六七八九]?十[一二三四五六七八九]?)([号號])([线線]?)$/.exec(word);
  if (label && (label[3] || !/^[一二五][号號]$/.test(word) || numberedItem.test(tokens[i + 1]?.s ?? ""))) {
    const n = label[1];
    return [...(n.length === 3 ? [n.slice(0, 2), n[2]] : [n]), label[2], label[3]].filter(Boolean);
  }
  // 下B is a move in a fighting game, and 按下按钮 presses a button.
  if (word === "按下" && /^[A-Z]$/.test(tokens[i + 1]?.s ?? "")) return Array.from(word);
  if (word === "天生" && prev === "哪" && tokens[i + 1]?.s === "的") return ["天", "生"];
  if (word === "花都" && (/^[连連]$/.test(prev) || /^(?:[养養]|[开開]|[谢謝]|枯|[凋萎])/.test(tokens[i + 1]?.s ?? ""))) return ["花", "都"];
  // 不仅给我衣服，还给我食物 adds something. Nothing is given back.
  if (/^[还還][给給]$/.test(word) && /^[，,、]$/.test(prev) && /不[仅僅但光][是]?|除了|甚至/.test(tokens.slice(0, i).map(t => t.s).join(""))) return Array.from(word);
  // 还给我 means "give it back to me". In 他还给我买了书 the verb
  // comes after the recipient and 还 means "also".
  if (/^[还還][给給]$/.test(word) && alsoForSomeone(tokens[i + 1]?.s, tokens[i + 2]?.s)) return Array.from(word);
  if (/^切[点點]$/.test(word) && cutFood.test(tokens[i + 1]?.s ?? "")) return Array.from(word);
  if (reportsAbsence(word, prev, tokens[i + 1]?.s)) return Array.from(word);
  // 加点 can mean working overtime, but 加点糖 adds a little sugar.
  if (/^加[点點]$/.test(word) && smallAmount.test(tokens[i + 1]?.s ?? "")) return Array.from(word);
  if (word === "刀把" && knifeObject(prev, tokens[i + 1]?.s, tokens[i + 2]?.s)) return ["刀", "把"];
  // 把门 can mean standing guard. In 把门关上 it is 把 + the object 门.
  // Likewise, 把门锁好 uses 锁 as a verb, while 把门锁换了 replaces a lock.
  if (/^把[门門]$/.test(word)
      && /^(?:[开開关關锁鎖推拉撞踢砸敲堵拆修换換搬闩閂]|打[开開破]|反[锁鎖]|[带帶]上|卡住|[给給]$)/.test(tokens[i + 1]?.s ?? "")) {
    return Array.from(word);
  }
  if (prev === "把" && /^[门門][锁鎖]$/.test(word)
      && /^(?:好|住|了|死|起[来來])/.test(tokens[i + 1]?.s ?? "")) return Array.from(word);
  // 一天一天地老了: the doubled day keeps its 地.
  if (word === "天地" && prev === "一" && /^一?天$/.test(tokens[i - 2]?.s ?? "")) return Array.from(word);
  if (word === "地学" || word === "地學") {
    if (adverbialDe(prev)) return Array.from(word);
  }
  if (/^穿[着著]$/.test(word) && !attireNoun(prev, tokens[i + 1]?.s ?? "")) return Array.from(word);
  // 牵着手 and 睁着眼 hold the particle. 着手 and 着眼 are verbs of their own elsewhere.
  if (/^[着著][手眼火地]$/.test(word) && prev !== "想" && !zheHeadword(prev, "手")) return Array.from(word);
  if (word === "半年前") return ["半", "年", "前"];
  if (word === "年前" && /^[零〇一二两兩三四五六七八九十百千万萬几幾半多\d０-９]+$/.test(prev)) return ["年", "前"];
  if (/^前[来來]$/.test(word) && /^(?:年|天|周|月|小[时時]|分[钟鐘])$/.test(prev)
      && /^[零〇一二两兩三四五六七八九十百千几幾半多个個\d０-９]+$/.test(tokens[i - 2]?.s ?? "")
      && /^[过過]$/.test(tokens[i + 1]?.s ?? "")) return Array.from(word);
  if (/^多少[岁歲]$/.test(word)) return ["多少", word[2]];
  if (/^[来來]吧$/.test(word) && modalBeforeCome.test(prev)) return Array.from(word);
  if (/^很久[没沒]$/.test(word) || /^有多[深高大远遠快慢宽寬]$/.test(word)) return Array.from(word);
  // 多重身份 has a single prefix (duōchóng). A weight question
  // ends with the adjective 重 (zhòng), sometimes followed by a particle.
  if (word === "多重" || word === "有多重") {
    const next = tokens[i + 1]?.s ?? "";
    if (/^[？?啊呀呢嘛]/.test(next) || (prev || word === "有多重") &&
        (!next || /^[\p{P}\s]/u.test(next))) return Array.from(word);
  }
  // In 一米八五 the last two digits are spoken separately (1.85 m).
  if (/^[零一二三四五六七八九]{2}$/.test(word) &&
      (/^[一二两兩]米$/.test(prev) || prev === "米" && /^[一二两兩]$/.test(tokens[i - 2]?.s ?? ""))) return Array.from(word);
  if (word.length === 3 && hasMandarinTitle(word[0], word.slice(1))) return [word[0], word.slice(1)];
  if (word[0] === "姓" && isMandarinSurname(word.slice(1))) return ["姓", word[1]];
  // 十分 is an intensifier in 十分满意. After a clock hour it counts
  // minutes, and after an explicit scoring verb it counts points.
  const minutes = word.endsWith("分") && /^([一二三四五六七八九]|[二三四五]?十[一二三四五六七八九]?)分$/.exec(word);
  if (minutes && (/[点點]$/.test(prev) || /^(?:得|扣|加|减|減|拿|考|多|少|差|[赢贏输輸]|[领領]先|落[后後])了?$/.test(prev)
      || prev === "了" && /^(?:得|扣|加|减|減|拿|考|[赢贏输輸])$/.test(tokens[i - 2]?.s ?? ""))) {
    const value = minutes[1];
    return value.length === 3 ? [value.slice(0, 2), value[2], "分"] : [value, "分"];
  }
  if (word === "水吧" && waterSuggestion(prev)) return ["水", "吧"];
  // 他用手机 is "he uses a phone". In 另有他用 or 留作他用,
  // the dictionary headword really does mean "some other purpose".
  if (word === "他用" && !/^(?:有|另有|作|留作|做|挪作|改作|供|派上|作[为為])$/.test(prev)
      && tokens[i + 1] && !/^[\p{P}\s]/u.test(tokens[i + 1].s)) return ["他", "用"];
  // 他杀 is a noun in 判定为他杀. An aspect marker followed by
  // a direct object makes 他 the subject in 他杀了两个人.
  if (/^他[杀殺]$/.test(word) && /^(?:了|[过過])/.test(tokens[i + 1]?.s ?? "")) {
    const tail = tokens.slice(i + 1, i + 6).map(t => t.s).join("");
    if (/^[了过過](?:[我你他她它谁誰]|人|[对對]手|[队隊]友|[一两兩二三四五六七八九十几幾\d]+[名个個只隻条條人])/.test(tail)) return Array.from(word);
  }
  // 三天才回来 is a duration followed by "only then", unlike 三个天才.
  if (word === "天才" && tokens[i + 1] && !/^[\p{P}\s]/u.test(tokens[i + 1].s)
      && (/^[几幾一二两兩三四五六七八九十百半\d]+$/.test(prev)
          || /^[那这這哪]$/.test(prev) && /^(?:[来來]|回|[见見]|[说說]|[发發][现現]|[开開]|[结結]束|到|知道|明白|[听聽][说說])/.test(tokens[i + 1].s))) {
    return ["天", "才"];
  }
  if (/^路上[车車]$/.test(word)) {
    const next = tokens[i + 1]?.s ?? "";
    return /^(?:很|太|特别|特別|真|这么|這麼|那么|那麼|一点|一點|有|不|[很太]?[多少])/.test(next)
      ? ["路上", word[2]] : ["路", word.slice(1)];
  }
  // 对我来说 "for me" vs. 我来说两句 "let me say a few words".
  if (/^[来來][说說]$/.test(word) && /^(?:[我你他她咱][们們]?|您|大家|自己|谁|誰)$/.test(prev)
      && !/^(?:[对對]|[对對][于於])$/.test(tokens[i - 2]?.s ?? "")) return Array.from(word);
  if (/^的[话話]$/.test(word) && /^(?:[说說讲講写寫]|[说說讲講写寫][过過]|真心|好[听聽]|难听|難聽|安慰|鼓[励勵])$/.test(prev)) {
    // 他说的话 (what he said) vs. 要是他这么说的话 (if he says so).
    const lead = tokens.slice(Math.max(0, i - 6), i - 1).map(t => t.s).join("").split(/[。！？，!?,]/).at(-1);
    if (!/(?:如果|要是|假如|假[设設]|[这這那][么麼]|[这這那][样樣]|要|想|敢|再|不|直接|非得|硬要)/.test(lead ?? "")) {
      return ["的", word[1]];
    }
  }
  return clockParts(word) ?? countedParts(word) ?? mandarinAmount(word, tokens[i + 1]?.s ?? "");
}

// Cantonese subtitles routinely omit the trailing unit (一萬五 for
// fifteen thousand). Keep established number words and expose the
// remaining place values instead of leaving an unsearchable number run.
function cantoneseAmount(word: string, previous: string, next: string) {
  if (word.length < 2 || word.length > 7) return;
  // 廿八 "twenty-eight" and 五十幾 "fifty-something" reuse known
  // number words, with the final digit or approximation separately readable.
  if (/^廿[一二三四五六七八九]$/.test(word)) return Array.from(word);
  if (/^[二三四五六七八九]十幾$/.test(word)) return [word.slice(0, 2), "幾"];
  if (!/[百千萬]/.test(word)) return;
  // In 兩百零蚊 the final 零 is approximate (leng4). Before another
  // numeral as in 一百零五 it holds the empty tens place (ling4).
  // Leave a number on its own (e.g. a title or an ID) intact.
  if (word.includes("零") && /^(?:蚊|人|元|個|頁|張|件|日|字|磅|公里|米|呎|歲|次|本|位|萬)/.test(next)) {
    if (/^[一二兩三四五六七八九幾][百千]零$/.test(word)) return [word[0], word.slice(1)];
    if (/^[一二兩三四五六七八九][百千萬]零[一二三四五六七八九](?:十[一二三四五六七八九]?|百)?$/.test(word)) return Array.from(word);
  }
  const odd = /^([一二兩三四五六七八九十廿]|[二三四五六七八九]十)([百千萬]幾)$/.exec(word);
  if (odd) return [odd[1], odd[2]];
  const tenThousands = /^([一二兩三四五六七八九十廿]|[二三四五六七八九]十)(幾?)萬([一二兩三四五六七八九]千?)?$/.exec(word);
  if (tenThousands) {
    const [, count, extra, rest] = tenThousands;
    if (!rest && !extra) {
      if (count === "一" || count === "十") return;
      // 三萬 is also a headword for a summons. Only split for a quantity.
      if (count === "三" && !/^(?:蚊|人|元|個|幾|點|張|次|日圓|美金)/.test(next)
          && !/^(?:要|搵|使|值|賺|有|兩|成|超過|過|大約|最少|差唔多)$/.test(previous)) return;
    }
    return [count, extra, "萬", rest].filter(Boolean);
  }
  if (/^[一二兩三四五六七八九][百千][一二三四五六七八九]$/.test(word)) return Array.from(word);
}

// Some Cantonese dictionary headwords have a specialized sense that
// disappears when the surrounding words call for two distinct meanings.
function cantoneseParts(tokens: TaggedChineseWord[], i: number) {
  const prev = tokens[i - 1]?.s ?? "";
  const next = tokens[i + 1]?.s ?? "";
  const word = tokens[i].s;
  if (separateCantoneseCompound(word, prev, next, tokens[i + 2]?.s)) {
    if (word === "家長會") return ["家長", "會"];
    if (word === "係咪先") return ["係咪", "先"];
    return word === "食花生" ? ["食", "花生"] : Array.from(word);
  }
  // 張梳化坐落好舒服 sits down. 坐落喺 is "located in".
  if (word === "坐落" && !/^(?:喺|在|於|響)/.test(next)) return ["坐", "落"];
  // 條隊長到出街 is a long queue, and 鼻哥會長㗎 says it will grow.
  if (word === "隊長" && prev === "條") return ["隊", "長"];
  if (word === "會長" && !/(?:個|位|學生|商|公|協|嘅|做|副|前|任)$/.test(prev) && /^(?:㗎|得|出|大|高|啲|過|唔|返|晒|滿)/.test(next)) return ["會", "長"];
  if (word === "小樽" && /^(?:一|兩|三|四|五|幾|半|呢|嗰)$/.test(prev)) return ["小", "樽"];
  // At a clock time or in a score, 十分 means ten minutes or ten
  // marks. Keep the intensifier in e.g. 我覺得十分重要.
  if (word === "十分") {
    const left = tokens.slice(Math.max(0, i - 4), i).map(t => t.s).join("");
    if (/[一二兩三四五六七八九十廿幾\d]點$/.test(left)
        || /(?:攞|拎|扣|加|畀|俾|差|贏|輸|值|滿分|總分|考|題|得分)(?:咗|返)?(?:我|你|佢|有|係)?$/.test(left)
          && (!next || /^(?:[\p{P}\s]|咋|啫|喇|呀|嘅|咁|啦|喎|合格|先|就|都|畀|俾|先至|入面|滿分|咁多|咁少|嘅話)/u.test(next))) return ["十", "分"];
  }
  if (word === "一點" && (next === "十分" || /^[二三四五]$/.test(next) && tokens[i + 2]?.s === "十分")) return ["一", "點"];
  if (word === "加一" && next === "分") return ["加", "一"];
  // 買得起樓 is 買 + 得 + 起 + 樓. 起樓 on its own means
  // constructing a building, as it does in 呢度唔起樓.
  if (word === "起樓" && /^(?:得|唔)$/.test(prev)
      && /^(?:買|租|供)$/.test(tokens[i - 2]?.s ?? "")) return ["起", "樓"];
  // A classifier can be embedded in 個人 "personal". Leave 個人影相
  // alone: 一個人影相 is someone taking photos alone.
  if (word === "個人" && next === "影" && /^(?:見到|睇到|一|半|嗰|連|見唔到|有)$/.test(prev)
      && !/^(?:相|低|到|咗|緊|過|住|片|畀|我|你|佢)/.test(tokens[i + 2]?.s ?? "")) return ["個", "人"];
  // The full dictionary headwords here have very specific meanings.
  // Keep them for a digit, a room partition and an ICAC interview.
  if (word === "個位" && !/^(數|數字|十位|百位|千位)/.test(next)
      && (/^(呢|嗰|邊|依|每|幾|同一|留|搵|佔|借|揀|有|冇|要|畀|坐|唔夠)$/.test(prev)
        || /^[一二兩三四五六七八九十百千萬廿卅\d]+$/.test(prev) || /^(坐|坐低|畀|俾|留)/.test(next)
        || /^(?:仲係|仲|係|有冇|有|冇)?(?:吉|人坐|人㗎|空住)/.test(next + (tokens[i + 2]?.s ?? "")))) {
    return ["個", "位"];
  }
  if (word === "間房" && (/^(呢|嗰|邊|每|幾|我|你|佢|我哋|你哋|佢哋|訂|租|搵|入|出|揀|一|兩|三|四|五|六|七|八|九|十)$/.test(prev)
      || /^(好|咁|太|細|大|有|冇|入面|裏面|裡面|裏邊|個|嘅)/.test(next))) {
    return ["間", "房"];
  }
  if (word === "飲咖啡") {
    const before = tokens.slice(Math.max(0, i - 7), i).map(t => t.s).join("").split(/[，。？！!?,]/).at(-1) ?? "";
    if (!/(?:警察|警署|警局|廉政公署|廉署|ICAC)/i.test(before)) return ["飲", "咖啡"];
  }
  // A toast on its own, but a verb and classifier before a drink.
  if (word === "飲杯" && /^(咖啡|奶茶|檸茶|涼茶|茶|水|凍|熱|啤酒|酒|牛奶|果汁|可樂)/.test(next)) return ["飲", "杯"];
  if (word === "幾大" && (prev === "有" || /^(呀|啊|㗎|呢|[?？])/.test(next)
      || /^(?:今年|你|佢|細路|小朋友|阿仔|阿女)$/.test(prev) && (!next || /^(?:喇|啦|個|歲)$/.test(next)))) return ["幾", "大"];
  // The noun 都會 means a metropolis. In 我都會去 the adverb and
  // modal have their own meanings, and 會 has a different tone.
  if (word === "都會" && !/^(大|國際|現代|繁華|繁忙|一個|個|小|新|在|喺)$/.test(prev)
      && !/^(區|大學|生活|中心|廣場|公園|票|人|圈|化)/.test(next)
      && (/^(我|你|佢|我哋|你哋|佢哋|大家|每次|每日|成日|通常|一定|點|點樣|仲|可能|人哋|邊個|次次|逢親|嘅話)$/.test(prev)
        || /^(同|去|嚟|返|食|試|玩|做|幫|帶|記得|識|講|有|冇|見|問|話|聽|覺得|買|睇|打|想|用|喺|係|贏|輸|好|畀|陪|搵|發生|變|再|繼續|行|坐|揸|搭|開|瞓|飲|出|過|落)/.test(next))) {
    return ["都", "會"];
  }
  // 嗰啲嘢 is also a euphemism for ghosts. Ordinary demonstratives
  // after a verb should let the reader look up 嗰啲 and 嘢 separately.
  if (word === "嗰啲嘢" && /^(做|買|賣|拎|聽|搵|攞|講|話|食|飲|要|寫|用|整|學|教|攞走|執|買咗|咗|嘅)$/.test(prev)) {
    return ["嗰啲", "嘢"];
  }
  if (word === "人嚟" || word === "就好" || word === "打得" || word === "打埋"
      || word === "並冇" || word === "又再") return Array.from(word);
  if (word === "一點" && (/^(?:半|搭|搭正|見|開會|開工|出發|開場|放工|返工|左右|之前|之後|先|返到|食飯|出門口|收工|開始|瞓覺|集合|起身|開波|上堂|打機)$/.test(next)
      || /^(?:而家|朝早|下晝|晏晝|下午|凌晨|今晚|琴晚|聽朝|夜晚)$/.test(prev)
      || /^[零一二兩三四五六七八九十廿卅\d]+$/.test(next) && tokens[i + 2]?.s === "分")) return ["一", "點"];
  if (word === "一點" && /^(?:返|到|行|搭|去|過嚟|起|開|入)$/.test(next)
      && /^(?:到|嚟|去|屋企|公司|學校|門口|床|車|會|機)$/.test(tokens[i + 2]?.s ?? "")) return ["一", "點"];
  if (word === "搭幾" && (prev === "點" || /^(?:點|號|架|班|多號)/.test(next))) return ["搭", "幾"];
  if (/^[三八九十]號$/.test(word)) return Array.from(word);
  if (word === "可以話") return ["可以", "話"];
  if (word === "冇朋友") return ["冇", "朋友"];
  return cantoneseAmount(word, prev, next);
}

/** What 好 makes an adjective of: 好食 tasty, 好睇 worth seeing. */
const pleasant = /^(?:食|飲|睇|聽|玩|笑|用|瞓|行|傾|味|受|客)$/;
const closing = /^(?:嘅|㗎|𠸏|吓|囖|囉|喎|呀|啊|咩|吖|添|啦|喇)?$/u;
const thing = /(?:[個隻條件本部套齣出場首間碟杯幅張啲份款種樽碗包盒把][^，。！？]{0,4}|度|嘢|戲|歌|餸|飯|湯|麵|粥|衫|書|片|劇|波|笑話|遊戲|茶|酒|餅|糖|肉|菜|魚|果)$/u;
const people = /(?:你|我|佢|哋|大家|人|仔|女|哥|佬|友|學生|老師|阿\p{Script=Han})$/u;
/** 唔好食 says "not tasty" of a dish and "don't eat it" to a person. 最好食 is the tastiest, and advice before an object. */
function tasteful(tokens: TaggedChineseWord[], i: number) {
  const word = tokens[i].s, after = tokens[i + 2]?.s ?? "";
  if (word === "幾好" || word === "好好") return true;
  const ends = closing.test(after) || /^[\p{P}\s]/u.test(after);
  if (word === "最好") return ends || /^(?:係|就係|又|都)$/.test(after);
  if (!ends) return false;
  if (word === "都好") return true;
  const left = (tokens.slice(Math.max(0, i - 6), i).map(({s}) => s).join("").split(/[\p{P}\s]/u).at(-1) ?? "").replace(/都$/u, "");
  if (people.test(left) || /(?:千祈|記住|記得|請|快啲|不如|就|叫|勸|再)$/u.test(left)) return false;
  return /^(?:嘅|㗎|𠸏)$/u.test(after) || /(?:得|覺得|真係|其實|一啲|完全|好似|又|仲)$/u.test(left) || thing.test(left);
}

/** Two words that share their characters with a commoner pair: 個人/數 is 個/人數, 手/機會 is 手機/會. */
function cantonesePair(tokens: TaggedChineseWord[], i: number): string[] | undefined {
  const word = tokens[i].s, next = tokens[i + 1].s, after = tokens[i + 2]?.s ?? "";
  const last = word[word.length - 1];
  if (last === "人" && next.length === 1 && /^(?:個|啲|冇|有|一個|呢個|嗰個|每個|同|好多)人$/.test(word) && /^[數手性情氣格心體口才物權民士員質命流類材群渣頭]$/.test(next)) return [word.slice(0, -1), "人" + next];
  if (next === "機會" && /^[手相飛]$/.test(word)) return [word + "機", "會"];
  if (last === "好" && next.length === 1 && /^(?:唔好|最好|幾好|好好|都好)$/.test(word) && pleasant.test(next) && tasteful(tokens, i)) return [word[0], "好" + next];
  // 唔同人 are different people. 唔同人講 keeps it from people.
  if (word === "唔" && next === "同人") return /^(?:講|傾|玩|爭|分|比|打|夾|合|拍拖|行|食|去|住|計較|嘈|嗌|爭執)/.test(after) ? ["唔", "同", "人"] : ["唔同", "人"];
  // 學生會唔會 asks whether the students will.
  if (last === "會" && next === "唔" && after === "會" && /^(?:學生|家長|同學|校友|員工)會$/.test(word)) return [word.slice(0, -1), "會", "唔"];
  if (word === "有" && next === "事先" && /^(?:走|返|去|離開|失陪|收線|唔)/.test(after)) return ["有事", "先"];
  if (word === "好聽" && next === "話" && !/^(?:講|啲|句|幾句|嘅)$/.test(tokens[i - 1]?.s ?? "")) return ["好", "聽話"];
}

function cantoneseDate(tokens: TaggedChineseWord[], i: number) {
  const word = tokens[i].s;
  const next = tokens[i + 1].s;
  const after = tokens[i + 2]?.s ?? "";
  // 今個星期 / 二 is normally this Tuesday. A following unit
  // can instead belong to a count (今個星期三個人) or a time.
  if (word === "今個星期" && /^[一二三四五六日]$/.test(next)) {
    if (next === "日" || !/^(?:個|點|十|百|千|萬|次|日|場|間|單|位|條|張|部|名|蚊|件|份|共)/.test(after)) {
      return ["今", "個", "星期" + next];
    }
    return;
  }
  // 話明早會落雨 can arrive as 話明 / 早會. Here 明早 is a date,
  // while 話明早啲嚟 really does mean "made it clear to come earlier".
  if (word !== "明" && word !== "話明") return;
  if (next === "早會" || next === "晚會") {
    if (word === "明" && /^(?:唔|唔係好|明|講|寫|聽|說|聲|解|睇|搞)$/.test(tokens[i - 1]?.s ?? "")) return;
    if (!/^(?:有|落|去|到|返|嚟|見|出|係|唔|再|開|停|收|畀|同|派|送|轉|做|發|講|通知|打|覆|開始|公布|公佈|宣布)/.test(after)) return;
    return word === "明" ? ["明" + next[0], "會"] : ["話", "明" + next[0], "會"];
  }
  if (word === "明") return;
  if (next === "日" || next === "年") return ["話", "明" + next];
  if ((next === "早" || next === "晚") && !/^(?:啲|少少|咗|過|啫)/.test(after)
      && !/^(?:一|兩|幾|半)(?:個鐘|粒鐘|分鐘|日|星期|個月|年)/.test(after + (tokens[i + 3]?.s ?? ""))) {
    return ["話", "明" + next];
  }
}

// Only called when both source tokens are outside the personal dictionary.
// The caller also checks the resulting words before shifting a boundary.
function mandarinPair(tokens: TaggedChineseWord[], i: number) {
  const first = tokens[i].s;
  const second = tokens[i + 1].s;
  // 优雅地面对 holds the adverb's 地 and 面对.
  if (first === "地面" && /^[对對]$/.test(second)) return adverbialDe(tokens[i - 1]?.s ?? "", undefined, second, tokens[i - 1]?.tag ?? "") ? ["地", "面" + second] : undefined;
  // 好学也好动: fond of it, not the 也好 of 去也好，不去也好.
  if (first === "也好" && /^[动動学學奇客强強胜勝斗鬥色战戰赌賭]$/.test(second)) return ["也", "好" + second];
  if (!/^[一不今明昨十穿著着]$/.test(first)) return;
  const after = tokens[i + 2]?.s ?? "";
  if (first === "一" && /^起[来來]$/.test(second)) {
    // 跟我一起 / 来 (join me) vs 一 / 起来 / 就… (as soon as I get up).
    if (/^(?:就|便|才|[马馬]上|立刻|[我你他她][们們]?就)/.test(after)
        || /^(?:早上|早晨|早|一早|每天|清晨|明早|今早)$/.test(tokens[i - 1]?.s ?? "")) return;
    if (!after || /^[，。！？、…,.!?吧啊呀吗嗎了的]/.test(after)
        || /^(?:看|听|聽|唱|玩|做|吃|喝|[学學]|[试試]|打|[说說]|聊|[参參]加|[练練]|[帮幫]|找|[读讀]|[选選]|猜|[过過]|[讨討][论論])/.test(after)
        || /^(?:大家|一起|[我你他她咱][们們]|[两兩几幾]人|人|朋友|同[学學])$/.test(tokens[i - 1]?.s ?? "")
        || /^[跟和与與叫邀]$/.test(tokens[i - 2]?.s ?? "")) return ["一起", second[1]];
    return;
  }
  // 不用来接我 (no need to come) vs 这不是用来切菜的 (used for).
  if (first === "不" && /^用[来來]$/.test(second)
      && /^(?:了|[吗嗎]|吧|[啊呀啦]|[找接]|[学學]校|[医醫]院|公司|上班|[，。！？,.!?]|$)/.test(after)) {
    return ["不用", second[1]];
  }
  // 今 / 晚八点 and 十 / 一点 straddle two native tokens.
  if (first === "一" || first === "不") return;
  const pair = first + second;
  const prev = tokens[i - 1]?.s ?? "";
  if (/^穿[着著]$/.test(pair) && attireNoun(prev, after)
      || /^[着著]$/.test(first) && zheHeadword(prev, second)) return [pair];
  return clockParts(pair);
}

/** Move a boundary only inside a reviewed, exact span of whole tokens.
 * 電 / 競選 / 手 becomes 電競 / 選手 before Jyutping is assigned. A standalone
 * 競選 keeps its electoral sense. Never cut into an adjacent word or user term. */
export function correctChineseBoundaries(
  tokens: TaggedChineseWord[], lang: "zh" | "yue", personal: ReadonlyMap<string, unknown>
): TaggedChineseWord[] {
  const {words, prefixes} = chineseBoundaries[lang];
  if (!words.size && lang !== "yue") return tokens;
  const result: TaggedChineseWord[] = [];
  for (let i = 0; i < tokens.length; i++) {
    let text = "";
    let best: readonly string[] | undefined;
    let end = i;
    for (let j = i; j < tokens.length; j++) {
      const {s} = tokens[j];
      if (!s || personal.has(s)) break;
      text += s;
      const parts = words.get(text);
      if (parts && !parts.some(part => personal.has(part))) {
        best = parts;
        end = j;
      }
      if (!prefixes.has(text)) break;
    }
    if (!best && lang === "yue" && tokens[i + 1] && !personal.has(tokens[i].s) && !personal.has(tokens[i + 1].s)) {
      const parts = cantoneseDate(tokens, i) ?? cantonesePair(tokens, i);
      if (parts && !parts.some(part => personal.has(part))) {
        best = parts;
        end = i + 1;
      }
    }
    if (!best && lang === "zh" && tokens[i + 1] && !personal.has(tokens[i].s) && !personal.has(tokens[i + 1].s)) {
      const parts = mandarinPair(tokens, i);
      if (parts && !parts.some(part => personal.has(part))) {
        best = parts;
        end = i + 1;
      }
    }
    if (!best && !personal.has(tokens[i].s)) {
      const parts = lang === "yue" ? cantoneseParts(tokens, i) : mandarinParts(tokens, i);
      if (parts && !parts.some(part => personal.has(part))) best = parts;
    }
    if (!best) {
      result.push(tokens[i]);
      continue;
    }
    // A tag belongs to its original word, not a fragment that changed meaning.
    let source = i, start = 0, position = 0;
    for (const s of best) {
      while (source < end && start + tokens[source].s.length <= position) {
        start += tokens[source++].s.length;
      }
      result.push(start === position && tokens[source].s === s ? tokens[source] : {s});
      position += s.length;
    }
    i = end;
  }
  return result;
}
