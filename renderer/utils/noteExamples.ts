import {separateCantoneseCompound, standUpEnding} from "../../main/language/cantoneseUsage";
import type {ConversationToken} from "../components/Meaning/relatedPhrases";
import {highlightGrammarEnding} from "./jpGrammarMatcher";

const separable = new Set((
  "聊天 吃饭 吃飯 睡觉 睡覺 起床 洗澡 见面 見面 结婚 結婚 说话 說話 帮忙 幫忙 唱歌 打球 读书 讀書 上课 上課 下课 下課 " +
  "开会 開會 洗手 跳舞 拍照 排队 排隊 散步 道歉 打架 点头 點頭 搬家 生气 生氣 生病 请假 請假 吵架 " +
  "食飯 食嘢 瞓覺 傾偈 傾計 影相 打機 睇戲 買餸 沖涼 行街 行山 跑步 揸車 飲茶 做嘢 返工 放工 出門 出門口 出门 出街 攞假 請假 放假 " +
  "離婚 离婚 開門 發燒 发烧 搬屋 儲錢 踢波 食晏 發夢 開台 收台 熄台 開咪 熄咪 關咪 閂咪 開聲 熄聲 " +
  "過數 退錢 畀錢 退貨 退票 退钱 退货 退款 轉車 转车 " +
  "上堂 落堂 返學 上網 打格 拍片 考試 溫書 打波 叫車 落單 請人 輸波 落波 開機 留言 睇書 拍拖 出糧 " +
  "叉電 嗌交 講價 教書 出帖 鬧交 入波 過身 換彈 冇彈 彈琴 買嘢 生蟲 畢業 錄音 飲酒 生根 升級 降級 課金 " +
  "買樓 睇樓 供樓 租樓 賣樓 盡力 換衫 洗頭 洗衫 洗碗 洗面 落雨 煮飯 睇波 打工 賺錢 搵錢 返屋企 " +
  "叫外賣 嗌外賣 叫的士 叫嘢食 嗌嘢食 截的士 出問題 做功課 整活 回血 换弹 取号 补款 闻闻 点赞 断网 " +
  "打码 下单 打怪 充电 加油 开枪 写信 撒谎 说谎 看书 下雪 开门 喝酒 回头 讲话 出国 抽烟 戒烟 犯错 " +
  "度假 干活 按铃 弹琴 购物 洗脸 关机 吃药 上班 下班 洗衣服 买东西 坐车 订票 订房 买票 做饭 " +
  "打電話 打电话 接電話 接电话 回電話 回电话 掛電話 挂电话 打广告 爆冷门 记笔记 办手续 " +
  "睇醫生 擤鼻涕 打乞嗤 打乞嚏 打噴嚏 打冷震 打冷顫 打喊露 打喊路 打呵欠 打思噎 打噎 攞飛 迷路 打麻雀 打麻將"
).split(" "));
const resultVerbs = new Set((
  "看见 看見 找到 听到 聽到 拿到 想起 进去 進去 打开 打開 记住 記住 关上 關上 打中 放下 睡着 睡著 " +
  "跟上 看出 说出 說出 停下 放低 拎起 搞掂 整明白 猜出来 躲过去 停下来"
).split(" "));
const insert = /^(?:了|过|過|着|著|完|下|个|個|次|回|场|場|张|張|顿|頓|点|點|会|會|会儿|會兒|久|好久|几|幾|一|两|兩|三|半|咗|緊|吓|住|晒|埋|返|咁耐|啲|陣|阵|阵子|陣子|下子|下儿|首|句|根|封|支|架|球|條|条|好多|几多|幾多|多少|好耐|幾耐|一下|成日|小時|小时|個鐘|年|晚|天|日|成|整整|的|页|頁|十|三十)$/;
const specialGaps = new Map<string, RegExp>([
  ["帮忙", /^(?:了)?(?:我|你|他|她|我们|他们)(?:一?个)?小?$/],
  ["幫手", /^(?:咗)?(?:我|你|佢)(?:哋)?$/],
  ["踢波", /^開$/], ["打波", /^開$/],
  ["走樣", /^(?:晒|哂|咗)$/], ["走雞", /^咗$/], ["撞彩", /^[吓下]$/],
  ["打邊爐", /^(?:完|緊|咗|過)$/], ["贏波", /^(?:咗|過|完)$/],
  ["爆機", /^咗$/], ["打爆機", /^咗$/], ["升呢", /^咗$/], ["換電", /^咗$/],
  ["打喊露", /^咗?個大$/], ["打喊路", /^咗?個大$/], ["打呵欠", /^咗?個大$/],
  ["cap圖", /^(?:咗|低|返|多)?(?:一?張|兩張|幾張)?$/],
  ["開cam", /^(?:咗|返|緊|住|過)$/], ["開live", /^(?:咗|返|緊|住|過)$/],
  ["生气", /^(?:了)?(?:我|你|他|她)的$/],
  ["睡觉", /^了?个好$/], ["做功課", /^足$/],
  ["買樓", /^[得唔]起$/], ["供樓", /^[得唔]起$/], ["租樓", /^[得唔]起$/],
  ["起床", /^[得不]来$/], ["开机", /^不[了成]$/], ["開機", /^唔到$/],
  ["出片", /^唔到$/], ["上網", /^唔到$/], ["截的士", /^到$/], ["翻盤", /^到$/],
  ["整活", /^什么$/], ["道歉", /^什么$/], ["挂号", /^了?(?:眼科|内科|外科|儿科)的$/]
]);

// The boundaries below are token boundaries. An exact list of expressions
// permits a short intervening aspect marker or measure, but never an arbitrary
// stretch of text. Both parts remain separate dictionary targets.
function markSplit(term: string, tokens: readonly ConversationToken[], i: number, focus: Set<number>) {
  const head = term === "cap圖" ? "cap" : term === "打爆機" ? "打爆" : term[0];
  if (tokens[i].origin !== head) return;
  const activity = separable.has(term);
  const result = resultVerbs.has(term);
  const extra = specialGaps.get(term);
  if (!activity && !result && !extra) return;
  const tail = term.slice(head.length);
  const leave = /^[请請攞放]假$/.test(term);
  let gap = "";
  let ordinary = activity;
  for (let j = i + 1; j < tokens.length && j <= i + 6; j++) {
    const word = tokens[j].origin;
    if (!word || /[\p{P}\s]/u.test(word) || gap.length > 9) return;
    if (gap && (ordinary || result && /^(?:不|得|唔|了)$/.test(gap) || extra?.test(gap))) {
      let right = "";
      for (let k = j; k < tokens.length && k < j + tail.length; k++) {
        right += tokens[k].origin;
        if (!tail.startsWith(right)) break;
        if (right === tail) {
          if (term === "升呢" && separateCantoneseCompound(term, "", tokens[k + 1]?.origin)) return;
          focus.add(i);
          for (let n = j; n <= k; n++) focus.add(n);
          return;
        }
      }
    }
    gap += word;
    ordinary &&= insert.test(word) || leave && /^(?:半日|半天|星期|[四五六七八九])$/.test(word);
    if (!ordinary && !extra && (!result || gap.length > 1)) return;
  }
}

/** Index the actual word, its inflections and contiguous whole-word phrases.
 * 食べた can demonstrate 食べる and 有 / 冇 can demonstrate 有冇.
 * A substring of a larger token such as 門 in 澳門 is insufficient. */
export function noteExampleFocus(term: string | undefined, tokens: readonly ConversationToken[], relatedTerms?: readonly string[]) {
  const focus = new Set<number>();
  if (!term) return focus;
  const numeral = /^[一二三四五六七八九十百千万萬亿億]$/.test(term);
  for (let i = 0; i < tokens.length; i++) {
    // Keep a complete number clickable while marking its place value, e.g.
    // 億 in 一億円. Exclude lexical compounds such as 万年筆 and 十分.
    if (numeral && tokens[i].origin.includes(term) && /^[〇零一二三四五六七八九十百千万萬亿億兆两兩]+$/.test(tokens[i].origin)) {
      focus.add(i);
    }
    // The Japanese counter is usually bundled with the number. Restrict
    // it to the counting series so verbs such as 持つ don't qualify.
    const counted = /^([一二三四五六七八九幾])つ$/.exec(tokens[i].origin);
    if (counted && (term === "つ" || term === counted[1])) focus.add(i);
    if (term === "放飛機") {
      const end = standUpEnding(tokens, i);
      if (end !== undefined) {
        focus.add(i);
        focus.add(end);
      }
    }
    markSplit(term, tokens, i, focus);
    let prefix = "";
    for (let j = i; j < tokens.length; j++) {
      const {origin, basicForm, pos} = tokens[j];
      if (!origin) break;
      // A request can end in a single combined token, as in 気 / に /
      // しないでください. Preserve that token's normal dictionary action.
      const request = j > i && pos?.startsWith("動詞") && /[てで]$/.test(term) &&
        (prefix + origin === term + "ください" || prefix + origin === term + "て");
      if (request || prefix + origin === term || (basicForm && basicForm !== "*" && prefix + basicForm === term)) {
        for (let n = i; n <= j; n++) focus.add(n);
        break;
      }
      prefix += origin;
      if (!term.startsWith(prefix)) break;
    }
  }
  highlightGrammarEnding(term, tokens, focus);
  // Bound forms can appear in a longer dictionary word (然 in 當然,
  // 関して in に関して, 屋企 in 返屋企). Mark the whole, explicitly
  // linked word only when there's no direct match in the sentence.
  const character = /^\p{Script=Han}$/u.test(term);
  if (!focus.size && relatedTerms?.length && (character || /^[\p{Script=Han}ぁ-ゖァ-ヶー]{2,}$/u.test(term))) {
    tokens.forEach(({origin}, index) => {
      if (relatedTerms.includes(origin) && (character ? origin.includes(term)
          : origin.startsWith(term) || origin.endsWith(term))) focus.add(index);
    });
  }
  // 具体 in 具体的, お in お水 and 原 in 原價: the tokenizers keep these whole, and the example shows the part. 澳門 is
  // the name of a place, and no example of 門.
  if (!focus.size && /\p{Script=Han}|^[おご]$|^[ァ-ヺー]{2,}$/u.test(term)) {
    tokens.forEach(({origin, pos = "", part = ""}, index) => {
      if ((/^(?:名詞(?!-固有)|動詞)/.test(pos) || /^(?!n[rstz])./.test(part)) && (origin.startsWith(term) || origin.endsWith(term))) focus.add(index);
    });
  }
  return focus;
}
