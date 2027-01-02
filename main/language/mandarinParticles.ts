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

// 一块地 and 扫地 end in the noun. So does a place in front of 上, 里 or another word of position.
const ground = /^(?:一?[块塊片亩畝]|土地|大片|一大[块塊]|自己|目的|[这這那哪][里裡裏]?|[这這那][片块塊]|[满滿]|遍|[种種]|[扫掃]|拖|洗|擦|[随隨]|原|[当當]|外|田|草|空|[农農]|租|[买買卖賣]|[荒山]|落|倒|[坐趴躺跪蹲][在到]?|在|[从從]|到|把|一|每|各|[两兩几幾])$/u;
const position = /^(?:上|下|里|[裡裏]|面(?![对對临臨])|板|方|道|皮|中|[边邊]|[铁鐵]|底|主|段|[点點]|[区區]|[图圖]|[球瓜毯瓷砖磚暖]|的|[长長]|大|小|很|[太真]|[干乾][净淨])/u;
const site = /^(?:[发發]生|[举舉][办辦行]|出生|居住|工作|所在|目的|原[产產]|生[产產]|出[产產]|[来來]源|集合|聚集|交易|埋葬|降落|[着著][陆陸]|出[发發]|到[达達]|抵[达達]|取景|拍[摄攝]|取件|[发發收][货貨]|[户戶]籍|旅[游遊]|度假|避暑|安置|[注註][册冊]|起[飞飛]|[转轉中][机機转轉]|[驻駐][扎紮]|[实實][习習]|考察|[诞誕]生|[发發]源|比[赛賽]|供[应應]|加工|施工|[栖棲]息|繁殖|越冬)$/u;
// 慢慢, 静悄悄, 高高兴兴, 一步一步, 一遍遍, 三三两两.
const repeated = /^(?:(.)\1|.(.)\2|(.)\3(.)\4|一(.)一\5|一(.)\6|(.)(.)\7\8)$/u;
const sound = /^[唰嗖噌啪轰轟哗嘩咚腾騰呼刷噗咻嗡咣当當咯咔嘭砰扑撲猛忽蓦驀倏霍]$/u;

/**
 * Whether 地 turns the word before it into an adverb (de), as in 淡定地坐下. The word list tags it `uv` when it
 * is fairly sure, and knows the adverbs and adjectives in front of it.
 */
export function adverbialDe(previous: string, part?: string, next?: string, previousPart?: string, before = "") {
  if (!previous || /^[\p{P}\s]/u.test(previous)) return false;
  // 一颗一颗地数, 一把一把地掉. 一把地 alone is land.
  if (/^一(.)一$/u.test(before.slice(-3)) && before.at(-2) === previous || /^一./u.test(previous) && before.endsWith(previous)) return true;
  // 钝钝地痛 and 光溜溜地 can be cut between the two.
  if (previous.length === 1 && before.endsWith(previous) || /(?:性|所能)$/u.test(previous) || previous === "能" && before.endsWith("所")) return true;
  if (ground.test(previous)) return false;
  // 事故发生地, 我的工作地离家很远: where it is done.
  if (site.test(previous) || /^(?:有|是|在|[离離]|不明|附近|位[于於])$/.test(next ?? "") && /^v/.test(previousPart ?? "") && !manner.has(previous)) return false;
  if (manner.has(previous) || part === "uv" && previous.length > 1 || sound.test(previous)) return true;
  if (next === undefined || !next || /^[\p{P}\s]/u.test(next) || position.test(next)) return false;
  // 很快地走, 一颗一颗地数. 好 and 快 alone say less: 好地 is good land.
  if (/^[好快慢早晚久深重轻輕紧緊松鬆高低多少]$/.test(previous) && /(?:很|非常|更|太|最|挺|十分|特[别別]|[那这這][么麼]|越[来來]越|[极極]|相[当當]|比[较較]|不|[尽盡])$/.test(before)) return true;
  return previous.length > 1 && (repeated.test(previous) || /^(?:a|d|z|i|l|v|o)/.test(previousPart ?? ""));
}

const ongoingVerb = new Set([
  ..."看盯望瞧守站坐躺蹲跪趴躲靠趁跟沿向朝冲衝拿抓抱捧提拉推牵牽扛背举舉握指挂掛放摆擺戴穿带帶留",
  ..."开開关關亮闪閃跑走跳唱说說讲講问問听聽笑哭喊读讀写寫想等试試用玩吃喝吹忙急闲閒爱愛活醒忍藏",
  ..."画畫踩聊挤擠做排骑騎追練练盼陪端捂压壓数數跨敲接挡擋攒攢咬拍夹夾爬凑湊装裝歪闭閉睁睜眯含对對围圍",
  ..."挥揮摇搖搓搭挽伸晃甩揉叉遮托捏贴貼勾绑綁叼吊扶护護",
  "微笑", "保持", "抱怨", "想象", "想像", "想念", "期待", "寻找", "尋找", "等待", "看守", "准备", "準備", "扮演"
]);
const reachingVerb = /^[找听聽看抓碰捉摸逮够夠买買抢搶见見点點打吓嚇冻凍烫燙伤傷累撞摔烧燒猜遇接捞撈]$/;
// Hurt by it: 吓着了, 别累着, 小心烫着.
const harm = /^[吓嚇累饿餓冻凍摔烫燙呛嗆噎气氣伤傷碰磕撑撐急热熱凉涼渴绊絆砸撞晒曬闪閃淋憋扎夹夾]$/;
const closes = /^(?:$|[\p{P}\s]|[了啊呀吧哦啦喽哈]|[自]?己|人|孩子)/u;

/**
 * What 着 does behind a verb: `asleep` and `result` are zháo, `ongoing` is the light zhe. Traditional 著 is
 * the same mark there, whatever the word list says of it. Without a word in front nothing is decided.
 */
export function zheUsage(previous: string, next: string, before: string, part?: string) {
  // 你着什么急 takes 着急 apart.
  if (/^(?:什[么麼]|[个個]|哪[门門]子)$/.test(next) && /^(?:[我你您他她][们們]?|[别別]|又|在|瞎|乾|干)$/.test(previous)) return "result";
  // 他所著的书: he wrote it.
  if (/^(?:所|合|[编編]|[专專]|原|名|巨|拙|[遗遺]|[译譯])$/.test(previous)) return;
  if (previous === "睡") return next === "呢" || /^[还還]$/.test(before) && next === "的" ? "ongoing" : "asleep";
  // 用不着, 犯得着, 找不着: what comes before 得 or 不 is the verb.
  if (/^[得不]$/.test(previous) && /\p{Script=Han}$/u.test(before) && !/^[的了是就也都]$/.test(before)) return before === "睡" ? "asleep" : "result";
  if (reachingVerb.test(previous) && (next === "了" || /^[没沒]$/.test(before))) return "result";
  if (harm.test(previous) && closes.test(next) && (next === "了" || /^(?:[没沒别別怕]|小心|[没沒]有|不要|可[别別]|[当當]心|[别別]再|容易|[给給][你我他她])$/.test(before))) return "result";
  if (/^(?:火|[灯燈]|柴|[炉爐]子|[烟煙])$/.test(previous)) return "result";
  if (part === "uz" || ongoingVerb.has(previous) || /\p{Script=Han}$/u.test(previous)) return "ongoing";
}

// Keep 手 with the verb in 著手準備, and with the following noun in
// 看著手裡的書. The same distinction matters for 盯著火 and 著火.
export function zheHeadword(previous: string, next: string) {
  if (!/^(?:手|急|火|[凉涼])$/.test(next)) return false;
  if (/^[准準][备備]$/.test(previous)) return true;
  return !ongoingVerb.has(previous);
}

export function attireNoun(previous: string, next: string) {
  return /^(?:的|以|[从從]|靠|[凭憑]|[对對]|由)$/.test(previous) || /^(?:打扮|[风風]格|很|挺|非常|太|十分|整[齐齊]|得[体體]|正式|[讲講]究|要求|[随隨]便)/.test(next);
}
