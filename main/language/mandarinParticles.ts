// Narrow cues shared by word boundaries, subtitle glosses and pinyin.
// A part-of-speech tag can be absent after a boundary repair. Jieba often
// labels a standalone Traditional 著 as a noun even after a verb.
const manner = new Set([
  "慢慢", "轻轻", "輕輕", "好好", "偷偷", "悄悄", "默默", "静静", "靜靜", "深深", "狠狠", "紧紧", "緊緊",
  "渐渐", "漸漸", "快乐", "快樂", "开心", "開心", "高兴", "高興", "伤心", "傷心", "生气", "生氣", "认真",
  "認真", "仔细", "仔細", "积极", "積極", "兴奋", "興奮", "着急", "著急", "紧张", "緊張", "激动", "激動",
  "安静", "安靜", "清楚", "清晰", "冷静", "冷靜", "简单", "簡單", "顺利", "順利", "直接", "放心", "小心",
  "用力", "使劲", "使勁", "快速", "迅速", "小声", "小聲", "大声", "大聲", "轻声", "輕聲", "不停", "不断",
  "不斷", "拼命", "礼貌", "禮貌", "坚定", "堅定", "严肃", "嚴肅", "难过", "難過", "自由", "突然", "自然",
  "热情", "熱情", "完整", "正确", "正確", "缓慢", "緩慢"
]);

export function adverbialDe(previous: string, part?: string) {
  if (!previous || /^[\p{P}\s]|^(?:一?[块塊片]|土地|大片|一大[块塊]|自己|目的|[这這那]里|[这這那]片)$/u.test(previous)) return false;
  // A lone 地 in 一块地 or 扫地 often receives the adverbial tag as well.
  return manner.has(previous) || (part === "uv" && previous.length > 1);
}

const ongoingVerb = new Set([
  ..."看盯望瞧守站坐躺蹲跪趴躲靠趁跟沿向朝冲衝拿抓抱捧提拉推牵牽扛背举舉握指挂掛放摆擺戴穿带帶留",
  ..."开開关關亮闪閃跑走跳唱说說讲講问問听聽笑哭喊读讀写寫想等试試用玩吃喝吹忙急闲閒爱愛活醒忍藏",
  ..."画畫踩聊挤擠做排骑騎追练練盼陪端捂压壓数數跨敲接挡擋攒攢咬拍夹夾爬凑湊装裝歪闭閉睁睜眯",
  "微笑", "保持", "抱怨", "想象", "想像", "想念", "期待", "寻找", "尋找", "等待", "看守", "准备", "準備", "扮演"
]);
const reachingVerb = /^[找听聽看抓碰捉摸逮够夠买買抢搶见見点點打吓嚇冻凍烫燙伤傷累撞摔]$/;

export function zheUsage(previous: string, next: string, before: string, part?: string) {
  if (previous === "睡") return next === "呢" || /^[还還]$/.test(before) && next === "的" ? "ongoing" : "asleep";
  if (previous === "得" || previous === "不") {
    if (before === "睡") return "asleep";
    if (reachingVerb.test(before)) return "result";
  }
  if (reachingVerb.test(previous) && (next === "了" || /^[没沒]$/.test(before))) return "result";
  if (part === "uz" || ongoingVerb.has(previous)) return "ongoing";
}

// Keep 手 with the verb in 著手準備, and with the following noun in
// 看著手裡的書. The same distinction matters for 盯著火 and 著火.
export function zheHeadword(previous: string, next: string) {
  if (!/^(?:手|急|火|[凉涼])$/.test(next)) return false;
  if (/^[准準][备備]$/.test(previous)) return true;
  return !ongoingVerb.has(previous);
}

export function attireNoun(previous: string, next: string) {
  return previous === "的" || /^(?:打扮|[风風]格|很|挺|非常|太|十分|整[齐齊]|得[体體]|正式|[讲講]究|要求|[随隨]便)/.test(next);
}
