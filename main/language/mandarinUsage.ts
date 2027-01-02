import {mandarinHints} from "../dictionary/studyPacks";
import {adverbialDe, zheUsage} from "./mandarinParticles";
import {clause, colloquialSense} from "./mandarinColloquial";

type Word = {origin: string; part?: string; pinyin?: string};
// Only split a title from a known surname. Keep 王国 and 家庭医生 intact.
const title = /^(?:老[师師]|先生|女士|教授|[医醫]生|太太|小姐|校[长長]|警官|博士|教[练練])$/;
export const isMandarinSurname = (name: string) => name.length === 1 && mandarinHints.has(name + ":surname");
export const hasMandarinTitle = (name: string, role: string) =>
  title.test(role) && isMandarinSurname(name);
// Use just the familiar forms reviewed in the pack. Keep 小钱, 小马,
// 小林 and similar dictionary words. A little sheet of paper is 一小张纸.
const familiarName = (prefix: string, surname: string, after: string) =>
  /^[小老]$/.test(prefix) && /^[李王张張陈陳刘劉杨楊赵趙周吴吳郑鄭徐宋]$/.test(surname)
  && isMandarinSurname(surname) && !(/^[张張]$/.test(surname) && /^(?:[纸紙票]|照片|桌子|卡片|床|地[图圖])/.test(after));

const teaching = /^(?:[我你他她您咱][们們]?|大家|人|[儿兒]子|女[儿兒]|孩子|小孩|[学學]生|小朋友|得|了|[过過]|教|中[文语語]|[英日法德西俄韩韓汉漢粤粵][文语語]|普通[话話]|[数數][学學]|[历歷]史|物理|化[学學]|[语語]文|[鋼钢]琴|唱歌|跳舞|游泳|[书書])$/;
const starting = /^(?:笑|哭|跳|跑|吵|打|聊|唱|喊|叫|忙|[热熱][闹鬧]|[说說]|[响響]|[动動])$/;
const pronoun = /^(我|你|您|他|她|它|咱|[我你他她它咱][们們]|自己|大家|谁|誰)$/;
/** People and pets one does something for: 给奶奶买票. */
const someone = /^(?:大家|[别別]人|爸爸?|[妈媽]{1,2}|奶奶|[爷爺]{2}|外[婆公]|哥哥|姐姐|弟弟|妹妹|老[公婆]|孩子|[儿兒]子|女[儿兒]|[宝寶]{2}|朋友|同[学學]|老[师師]|[学學]生|客人|同事|老[板闆]|病人|小?[猫貓狗]|[猫貓]咪|狗狗)$/;
const number = /^(?:[这這那本上下几幾]|第?[零〇一二两兩三四五六七八九十百\d]+)$/;
const classifier = /^[首封幅副篇枚罐架栋棟幢趟棵座辆輛顿頓种種段件份扇部支束张張条條页頁位册冊双雙本笔筆列项項群对對只隻块塊道杯碗盏盞瓶门門台臺套款根朵批盒粒颗顆包滴串集遍排层層楼樓章届屆]$/;
const quantity = /^(?:[这這那每某各几幾哪半两兩]|[零〇一二三四五六七八九十百千万萬几幾\d]+)$/;
const routeNumber = /^[几幾一二三四五六七八九十\d０-９]+$/;
export const numberedItem = /^(?:[线線]|[选選]手|球[员員]|[车車]|桌|房|[门門]|出口|入口|窗口|座位|站台|航站[楼樓]|[柜櫃]台|[签籤]|[楼樓]|鞋|球衣|戒指)/;
const countedByBu = /^(?:手[机機]|[电電][影脑腦话話]|影片|小[说說]|[电電][视視][剧劇])$/;
// 嘴上说不来 means someone says they won't come. In 这方言我说不来
// the same syllables form an expression of inability.
export function reportsAbsence(word: string, previous: string, next = "") {
  return /^[说說]不[来來]$/.test(word) &&
    (/^(?:嘴上|明明|昨天|[刚剛](?:[刚剛]|才)?|早就|早[点點]|提前)$/.test(previous)
      || /^(?:[参參]加|赴[约約]|聚[会會]|上班|上[课課]|比[赛賽]|了[吗嗎])/.test(next));
}
// Colloquial 三块五 omits 毛 (3.50 yuan).
const hasChange = (next: string, after: string) =>
  /^[一二两兩三四五六七八九\d]$/.test(next) && (!after || /^[\p{P}\s分钱錢毛了呢吧一]/u.test(after));

// 刀把 dāobà is a handle. In 用刀把苹果切开 the tool ends at 刀
// and 把 bǎ introduces the object. Check this before and after joins.
export const knifeObject = (previous: string, object = "", action = "") =>
  /(?:用|拿|使|[这這那]把)$/.test(previous) &&
  (/^(?:苹果|蘋果|[这這那它]|肉|[面麵]包|水果|蛋糕|西瓜|土豆|洋[葱蔥]|[绳繩]子|[纸紙]|菜|[东東]西|盒子)/.test(object)
    || /^(?:切|[划劃]|割|削|剁|刮)/.test(action));
const business = /^(?:公司|商店|酒店|超市|餐[厅廳]|[饭飯]店|[书書]店|店|小店|[银銀]行|企[业業]|[医醫]院|[电電][竞競])/;

// The same modal can describe a learned skill or a prediction.
const skill = /^(?:游泳|做[饭飯]|[开開][车車]|唱歌|跳舞|滑雪|[画畫][画畫]|[编編]程|下棋|打球|[骑騎][车車]|用|操作|[弹彈]|[英日法德西俄韩韓汉漢粤粵中][文语語]|普通[话話]|[说說讲講读讀写寫](?:[英日法德西俄韩韓汉漢粤粵中][文语語字]|普通[话話]|[广廣][东東][话話])|打(?:[篮籃排网網]球|字)|[骑騎](?:自行[车車]|[马馬]))/;
const prediction = /^(?:[来來](?:吧|了|的|[吗嗎])?|去|下雨|下雪|忘[记記]|忘|[迟遲]到|[发發]生|[变變]|出事|有事|[输輸]|[赢贏]|回[来來]|同意|怪|[介在]意|死|成功|失[败敗]|[离離][开開]|放[弃棄]|[后後]悔|[错錯][过過]|[觉覺]得|以[为為])$/;
export const modalBeforeCome = /^(?:不?[会會能该該想]|可以|可能|能不能|[应應][该該]|要|真的|[还還]|又|再|明天|今晚|今天|明早)$/;

const timeOfDay = /^(?:[今明昨]晚|[今明昨]早|早上|早晨|清晨|上午|中午|下午|傍晚|晚上|夜[里裡裏]|半夜|凌晨|每天|[现現]在|早|晚)$/;
const hour = /^(?:[零一二两兩三四五六七八九十幾几]|十[一二三四五六七八九]|二十|[0-9０-９]{1,2})$/;
const afterHour = /^(?:半|[钟鐘]|一刻|三刻|集合|出[发發]|[准準][时時]|整|起床|上[课課]|上班|[开開]始|[开開][会會]|[开開][场場]|[开開]播)$/;

// The bar in a hotel is 水吧 (shuǐbā). In 喝点水吧, 吧 is a
// sentence-final particle. Apply this check to both native and pack joins.
export function waterSuggestion(previous: string) {
  return /^(?:喝|[点點]|[一加][点點]|杯|口|瓶|壶|壺|碗|倒|[热熱]|[凉涼]|冷|冰|常[温溫]|[温溫]|[开開]|要|加|[买買]|[带帶]|[买買带帶喝拿倒一]?些)$/.test(previous);
}

export const cutFood = /^(?:水果|[肉菜]|蛋糕|西瓜|苹果|蘋果|洋[葱蔥]|土豆|[面麵]包|黄瓜|黃瓜|[柠檸]檬|香[葱蔥]|葱|蔥)/;
export const alsoForSomeone = (person = "", verb = "") =>
  /^(?:[我你他她您][们們]?|大家|朋友|[妈媽]{1,2}|爸爸|孩子)$/.test(person) && /^[买買写寫发發打寄送留做带帶讲講说說点點订訂画畫拍拿唱]/.test(verb);

// 一幫朋友 is a group. 我一幫他… starts a clause with "as soon as I help".
export const startsHelping = (word: string, before: string, person = "", after = "") =>
  /^一[帮幫]$/.test(word) && pronoun.test(before) && pronoun.test(person) && after !== "的";

// 洗手, 失手 and other separable verbs take the experience marker
// inside the word. In 钱从我这儿过手, 过手 itself means "handle".
export const handVerb = /^[洗牵牽握招分动動出失帮幫举舉放松鬆伸拉伤傷擦拍挥揮插练練留收换換]$/;
// 猜错过 (have guessed wrong) uses unstressed guo. 错过的比赛
// (the match someone missed) keeps the lexical reading cuòguò.
export const beforeWrongResult = /^[猜做算看认認弄搞听聽说說写寫讀读买買打选選走叫记記穿拿用填拼点點坐答]$/;

export const smallAmount = /^(?:水|酒|茶|[饭飯]|[钱錢]|[东東]西|[时時][间間]|牛奶|奶|咖啡|果汁|[汤湯]|吃|喝|[礼禮]物|零食|[盐鹽]|糖|油|醋|辣|[酱醬]|葱|蔥|料|胡椒|冰|肉|菜|面粉|麵粉|味道|力[气氣])/;

function clockUse(prev: string, next: string, before: string) {
  if (!hour.test(prev)) return false;
  if (/^(?:加|扣|[减減]|多|少|[赢贏输輸]|[领領]先|落[后後]|得到|得了|拿到|[获獲]得)$/.test(before)) return false;
  if (/^(?:[经經][验驗]|[伤傷]害|[攻防]|生命|[体體]力|技能|[属屬]性|魔法|[积積]分|理由|意[见見]|要求|[问問][题題]|建[议議]|不同|原因|内容|[说說]明)/.test(next)) return false;
  return timeOfDay.test(before) || afterHour.test(next) || !next || /^[几幾]$/.test(prev)
    || /^(?:[\p{P}\s]|[见見]|[开開]|下班|放[学學]|走|到|吃|就|才|睡|前|[后後]|[来來]|了|[吗嗎]|吧|啊|呀|左右)/u.test(next);
}

// A following 花 or 树 can be the item being counted, not the object of
// the verb to plant. Share this cue with segmentation and phrase joins.
export function countsKinds(previous: string) {
  return quantity.test(previous) || /^(?:好[几幾]|[无無][数數]|很多|多少|好些|不少|第[一二三四五六七八九十]+)$/.test(previous);
}

// Some splits (e.g. 首歌) begin at the classifier itself. Use the
// counted noun only for specific pairs, never a distant cue in the line.
// 有只白鸽 counts one without 一. 只羊肉贵 doesn't.
const animal = /^(?:(?:可[爱愛]|受[伤傷]|流浪|[大小白黑灰黄黃红紅花胖瘦老肥死活])的?){0,3}(?:[猫貓狗兔狼]|[鸡雞鸭鴨鹅鵝羊猪豬](?!肉|蛋|腿|翅|排|毛)|[鸟鳥]|老虎|[狮獅]子|熊|猴|[鸽鴿]|蝴蝶|蜜蜂|蚊子|[苍蒼][蝇蠅]|蟑螂|老鼠|[仓倉]鼠|[乌烏][龟龜]|螃蟹|青蛙|狐狸|[蚂螞][蚁蟻]|蜘蛛|海[鸥鷗]|企[鹅鵝]|恐[龙龍]|怪[兽獸]|天[鹅鵝]|松鼠|刺猬|[鹦鸚][鹉鵡]|麻雀|[乌烏][鸦鴉]|喜[鹊鵲]|燕子|[鹰鷹]|[袜襪]子|手套|箱子)/;

/** What a 长 is the head of: 无锡县长, 店长. */
const heads = /(?:[县縣市省区區局处處科校院所站队隊班团團营營连連排军軍师師旅会會行店馆館厂廠船舰艦家村镇鎮乡鄉州厅廳司署部组組室庭社酋总總]|秘[书書])$/;
const clauseBefore = (tokens: readonly Word[], index: number) =>
  tokens.slice(Math.max(0, index - 8), index).map(t => t.origin).join("").split(/[。！？，；!?,;]/).at(-1) ?? "";
const handsOn = /(?:[寄借写寫送发發买買卖賣还還传傳递遞教分倒付赔賠投献獻嫁租捐转轉颁頒赐賜输輸留交带帶拿讲講说說让讓]|介[绍紹]|推[荐薦])了?$/;
const transfer = /^(?:[寄借写寫送发發买買卖賣還还传傳递遞教倒付赔賠献獻租捐做打][了过過]?|[写寫寄]信|打[电電][话話]|[发發](?:短信|消息|信息|[邮郵]件|微信|[红紅]包|[语語]音)|[买買][单單菜花票]|[借还還付寄花捐][钱錢]|送[礼禮花]|[发發]送|[邮郵]寄|提供|[赠贈]送|捐款|做[饭飯菜]|[让讓][座位路]|倒[水茶酒])$/;
/** 借书给我 and 写信给他 have the verb in front. 写完作业给你一本书 is done with it. */
const givesTo = (tokens: readonly Word[], index: number) => {
  for (let at = index - 1; at >= 0 && at >= index - 9 && !/^[\p{P}\s]/u.test(tokens[at].origin); at--) {
    if (/^[把将將]$/.test(tokens[at].origin)) return false;
    if (transfer.test(tokens[at].origin)) return !/^(?:完|好|[开開]|算)$/.test(tokens[at + 1]?.origin ?? "") && !tokens.slice(Math.max(0, at - 5), at).some(({origin}) => /^[把将將]$/.test(origin));
  }
  return false;
};

function isClassifier(word: string, previous: string, next: string) {
  if (!classifier.test(word)) return false;
  if (/^[种種]$/.test(word)) return countsKinds(previous);
  // 這對情侶 is "this couple", but 這對我很好 is "this is good for me".
  if (/^[对對]$/.test(word) && pronoun.test(next)) return false;
  if (word === "只" && /^(?:是|有|能|[会會]|想|要|[说說]|[为為]|[对對]|剩|[属屬]|[让讓]|靠|吃|喝|看|[听聽]|用|[带帶]|[买買]|做|需要|知道|算|[顾顧]|[许許]|代表|差)/.test(next)) return false;
  if (/^[只隻]$/.test(word) && /^(?:[猫貓]|狗|[鸟鳥]|兔|[鸡雞]|手|[脚腳]|鞋|眼睛|耳朵|[动動]物)/.test(next)) return true;
  if (quantity.test(previous) || /^(?:好[几幾]|无数|無數|任一|其[一二三四五六七八九十])$/.test(previous)) return true;
  if (word === "部" && countedByBu.test(next)) return true;
  if (word === "封" && /^(?:.{0,3}信|[邮郵]件|情[书書]|[电電][报報])$/.test(next)) return true;
  if (/^[盏盞]$/.test(word) && /^(?:台|檯|路|油|吊|[电電])?[灯燈]/.test(next)) return true;
  if (/^[张張]$/.test(word) && /^(手[机機]卡|照片|[图圖]片|票|[纸紙]|桌子|[钞鈔]票|卡|本地)$/.test(next)) return true;
  return /^(?:首[歌詩诗曲]|封信|篇文章|[顿頓][饭飯]|道菜|[扇道][门門]|架[飞飛][机機]|[条條][鱼魚]|[张張][票卡]|杯[水茶]|碗[面麵]|朵花|根[線线]|副耳[机機]|套[连連]招)/.test(word + next);
}

// A potential complement puts unstressed de or bu between a verb and
// its result. Keep the list narrow: in 得了奖 and 赢得了比赛, 了 is le.
const abilityVerbs = /^(?:[接退干幹骑騎存借修救换換删刪发發选選传傳搬做走去来來吃喝玩看听聽读讀用睡留帮幫动動赢贏输輸等受跑躲改进進出停开開坐站忘少活死买買卖賣说說办辦写寫放带帶找见見回学學上交收穿省过過装裝赔賠还還忍管]|接受|阻止|[发發][动動]|登[入录錄]|[注註][册冊]|[上下][载載]|上[传傳]|提[交現现]|[复複][制製]|保存|[发發][送布]|打[开開]|安[装裝]|付款|支付|[连連]接|播放|取消|修改|完成|解[决決]|控制|[处處]理|[参參]加)$/;

function potentialResult(verb: string, result: string): boolean {
  switch (result) {
    case "中": return /^[打射投踢砸猜抽選选挑击擊说說看]$/.test(verb);
    case "了": return abilityVerbs.test(verb);
    case "到": return /^[做看听聽买買拿找收借订訂办辦碰抢搶见見遇达達够夠猜赶趕送打学學问問得请請抽抓取约約]$/.test(verb);
    case "住": return /^[忍憋记記撑撐守抓靠拉按拦攔停站顶頂扛留压壓藏捂抱坐挡擋锁鎖]$/.test(verb);
    case "开": case "開": return /^[打拉推解拧擰走分躲离離看放想]$/.test(verb);
    case "起": return /^[买買卖賣用花养養借还還住吃付租看想提玩赔賠输輸惹担擔经經比受]$/.test(verb);
    case "清": case "清楚": return /^[数數看听聽读讀说說分记記弄讲講写寫]$/.test(verb);
    case "及": return /^[赶趕来來]$/.test(verb);
    case "完": return /^[数數做吃喝看听聽写寫讲講读讀说說用花跑学學玩忙卖賣]$/.test(verb);
    case "动": case "動": return /^[带帶拿抬搬走跑看拉打推吃玩学學背]$/.test(verb);
    case "上": case "上来": case "上來": return /^[追赶趕跟帮幫接答说說对對排用穿带帶坐爬]$/.test(verb);
    case "下": case "下来": case "下來": return /^[停看吃喝咽吞坐装裝放活走住记記写寫]$/.test(verb);
    case "过": case "過": return /^[打比说說赢贏跑斗鬥躲骗騙撑撐喘熬]$/.test(verb);
    case "掉": return /^[跑躲逃忘扔去甩洗关關删刪]$/.test(verb);
    case "出": case "出来": case "出來": return /^[看想听聽认認找说說讲講猜读讀写寫拿分发發打买買]$/.test(verb);
    case "着": case "著": return /^[睡找够夠看摸猜]$/.test(verb);
    case "惯": case "慣": return /^[用吃听聽穿看住]$/.test(verb);
    case "腻": case "膩": return /^[听聽看吃喝玩打读讀唱]$/.test(verb);
    case "去": case "来": case "來": return /^[上下出进進回过過]$/.test(verb);
    default: return false;
  }
}

function gainContext(tokens: readonly Word[], index: number) {
  return /^(?:[奖獎]|冠[军軍]|第一|第[一二三四五六七八九十]|高分|[胜勝]利|比[赛賽]|分[数數]|支持|同意|回[报報]|信任)/.test(tokens[index + 2]?.origin ?? "")
    || /^[赢贏获獲取]$/.test(tokens[index - 1]?.origin ?? "");
}

// Words that take a complement with 得. The word list tags many of them as nouns (气, 画) or leaves them out.
const mannerPredicates = new Set([
  ..."教说說跑做唱走写寫讲講学學吃睡打玩跳看听聽笑飞飛长長忙累急快好冷疼热熱過过住拍摔站读讀花贵貴饿餓困吵聊选選练練刷卖賣穿赢贏输輸变變开開",
  ..."气氣美乐樂吓嚇逗画畫弹彈拉喊叫痛冻凍渴晒曬淋烧燒烤炒煮炸切洗擦装裝考干幹演剪修整弄搞谈談记記忘醒坐躺喝吸咬骂罵夸誇问問答买買赚賺亏虧涨漲跌降升胖瘦高矮老红紅黑白香臭甜酸辣咸鹹苦亮暗脏髒乱亂烦煩慌怕羞帅帥丑醜哭闹鬧活死背抱传傳猜抓按踢扔",
  "高兴", "高興", "配合", "紧张", "緊張", "腰疼", "头疼", "頭疼", "唱歌", "打扮", "收拾", "准备", "準備", "表现", "表現", "发挥", "發揮",
  "恢复", "恢復", "感动", "感動", "激动", "激動", "兴奋", "興奮", "开心", "開心", "难过", "難過", "伤心", "傷心", "生气", "生氣", "无聊", "無聊",
  "害怕", "可爱", "可愛", "漂亮", "尴尬", "尷尬", "安排", "解释", "解釋", "形容", "描述", "设计", "設計", "相处", "相處", "保存", "保养", "保養"
]);
const modalLeads = new Set([
  ..."也都还還就非可真更又这這那咱事总總要", "可能", "恐怕", "明天", "今天", "现在", "現在", "还是", "還是",
  "迟早", "遲早", "早晚", "大家", "这儿", "這兒", "那儿", "那兒", "早就", "事儿", "事兒", "一下", "进去", "進去",
  "看来", "看來", "至少", "起码", "起碼", "以后", "以後", "今晚", "下次", "必须", "必須", "估计", "估計", "反正", "到时", "到時", "到时候", "到時候",
  "最后", "最後", "一会儿", "一會兒", "待会儿", "待會兒", "周末", "週末", "晚上", "早上", "下午", "怎么", "怎麼", "平时", "平時", "出门", "出門", "上班", "吃饭", "吃飯"
]);
const modalActions = new Set("先赶趕去走来來买買卖賣说說看问問听聽找学學想回给給帮幫等做上快早再要吃喝睡离離打拿开開试試向在练練有录錄换換下跟靠由往记記谢謝叫改修歇留花出多把用穿带帶起抓");
// A degree or a result tells of the verb before it: 气得要命, 冷得发抖, 累得不行, 写得有点乱.
const degree = /^(?:要命|要死|不行|不得了|[厉厲]害|慌|半死|[够夠][呛嗆]|[发發]抖|[极極]了|[团團]{2}[转轉]|直|很|太|真|挺|超|[这這那][么麼]|特[别別]|非常|更|最|比[较較]?|越[来來]越|跟|像|好像|如此|相[当當]|有[点點些]|不[错錯太够夠怎]|[满滿]|[连連])/;
const stretch = /^(?:[一二两兩三四五六七八九十几幾半\d]+|好[几幾])$/;

// Jieba tags all three readings as ud in common subtitles. Use the
// neighbouring action or result before falling back to a modal reading.
// A verb with its object can't take the 得 of a result (吃饭吃得快 repeats the verb), so 吃饭得排队 is about having to.
const verbWithObject = /^(?:[吃做煮][饭飯]|[上下加]班|[上下开開][课課]|[上放][学學]|睡[觉覺]|起床|洗[澡手]|刷牙|[开開坐打停骑騎换換转轉上下][车車]|[买買订訂][票]|排[队隊]|看病|打[针針]|吃[药藥]|[请請]假|出差|出[门門]|回[家国國]|搬家|[结結离離]婚|[毕畢][业業]|考[试試]|[开開][会會]|[见見]面|聊天|游泳|跑步|跳舞|唱歌|喝[酒茶水]|[抽吸][烟煙]|[付花存挣掙赚賺借还還交][钱錢]|[买買][单單]|[结結][账賬帳]|理[发髮]|[报報]名|[签簽][名字]|[减減]肥|吵架|打架|道歉|[说說讲講][话話])$/;

const prize = /^(?:第?[一二两兩三四五六七八九十百几幾\d]+)?[个個块塊枚座次份项項]?(?:[金银銀铜銅][牌奖獎]|[奖獎](?:[杯牌金状狀]|$|[，。！？了])|[一二三四五特\d]?等[奖獎]|[冠亚亞季][军軍]|第[一二三四五六七八九十]名)/;

const described = /^(?:[上下]|知道|刻[画畫]|描[写寫绘繪]|打扮|[进進]展|交流|[发發]展|[发發]生|[装裝]修|[设設][计計])$/;
const extent = /^(?:越|更|非常|十分|[极極]其|如此|相[当當]|特[别別]|很|太|挺|最|不|比|[这這那][么麼]|多[么麼]|怎[样樣]|怎[么麼][样樣]?)$/;

function deRole(tokens: readonly Word[], index: number) {
  const prev = tokens[index - 1]?.origin ?? "";
  const next = tokens[index + 1]?.origin ?? "";
  const tag = tokens[index - 1]?.part ?? "";
  if (next === "了" && gainContext(tokens, index)) return "gain";
  // 他得的病 and 他得三块金牌 are about what he got.
  if (!mannerPredicates.has(prev) && (next === "的" || prize.test(tokens.slice(index + 1, index + 6).map(t => t.origin).join("")))) return "gain";
  if (potentialResult(prev, next)) return "complement";
  if (/^(?:要命|要死|不行|不得了|[厉厲]害|慌|半死|[够夠][呛嗆]|[发發]抖|[极極]了)$/.test(next) && !pronoun.test(prev)) return "complement";
  // 工作得多么快, 冷得足以结冰, 婚结得早.
  if (/^(?:多[么麼]|足以)$/.test(next) && !pronoun.test(prev)) return "complement";
  if (/^(?:早|晚|快|慢|好|多|少|[远遠]|近|高|低|深|重|久|[满滿]|[准準]|[错錯]|[惨慘]|[帅帥]|美|[稳穩]|[细細]|大|小|[长長]|短)$/.test(next) && (prev.length === 1 || described.test(prev) || /^v/.test(tag))
      && !modalLeads.has(prev) && !pronoun.test(prev) && /^(?:$|[\p{P}\s了吗嗎呢啊吧])/u.test(tokens[index + 2]?.origin ?? "")) return "complement";
  // 人知道得越少越好, 刻画得非常精细, 雪下得不多: how it is done, or how much.
  const third = tokens[index + 2]?.part ?? "";
  if (described.test(prev) || prev.length > 1 && /^v/.test(tag) && !/^(?:必[须須]|[应應][该該]|可能|可以)$/.test(prev)) {
    if (!/^v/.test(third) && (extent.test(next) || /^a/.test(tokens[index + 1]?.part ?? "")) || /^(?:都|也)$/.test(next) && extent.test(tokens[index + 2]?.origin ?? "")) return "complement";
  }
  // 皆得长者之誉, 因而得名, 得自民间, 得两百分: written Chinese gets something with it.
  if (/^(?:皆|未|倘|亦|而|因而|略|遂|乃|俱|[终終]|不能|未能|始[终終]未)$/.test(prev) || /^(?:自|此|其|名|名列|尊|赦免)$/.test(next)
      || stretch.test(next) && next !== "十" && /^(?:跑?分|票)$/.test(tokens[index + 2]?.origin ?? "")) return "gain";
  // 得不到 and 得了 are about getting something, not about having to.
  if (/^不(?:到|[了着著])$/.test(next) && !mannerPredicates.has(prev)) return "gain";
  // The staffing and shooter senses of 补人 are both actions. In
  // 排班缺人得补人 the subject may be split into several short tokens.
  if (/^[补補]人$/.test(next)) return "must";
  if (/^[来來]$/.test(next)) {
    if (/^(?:应付|應付|[进進]|[过過]|上|下|回|出|忙|合|[谈談]|聊|处|處|做|相处|相處|算|看|[听聽]|吃)$/.test(prev)) return "complement";
    if (/^nr/.test(tag)) return "must";
  }
  if (/^[厉厲]害$/.test(next) && /(?:疼|痛|咳|咳嗽|喘|卡|哭|笑|[闹鬧]|抖|晃|冷|[热熱]|[烧燒])$/.test(prev)) return "complement";
  if (prev === "卡" && /^(不行|很|要命|动不了|動不了)/.test(next)) return "complement";
  if (next === "第" && /^[个個]$/.test(tokens[index + 3]?.origin ?? "")) return "must";
  const lead = pronoun.test(prev) || modalLeads.has(prev) || /^[这這那每]次$/.test(prev) || !prev || /^[\p{P}\s]/u.test(prev);
  // 这得三天 and 得花一百块 say what is needed.
  if (stretch.test(next) && /^(?:[个個]?(?:小[时時]|[钟鐘][头頭]|月|星期|[礼禮]拜)|天|年|分[钟鐘]|[周週]|[块塊]|元|[万萬]|千|百)/.test(tokens[index + 2]?.origin ?? "")
      && !/^[过過]$/.test(prev)) return "must";
  if (/^(?:[奖獎]|分|第[一二三四五六七八九十]+名|第一|第|高分|零分|[胜勝]|[钱錢]|病|感冒|冠军|冠軍|[满滿]分|[好坏壞][处處]|.{0,4}[病癌症炎]|流感|新冠|[意逞]|[利救势勢体體])$/.test(next)
      || next === "了" && (pronoun.test(prev) || !prev)) return "gain";
  if (mannerPredicates.has(prev) || /^(?:[处處]|相[处處])$/.test(prev)) return "complement";
  if (verbWithObject.test(prev) && !degree.test(next)) return "must";
  // One syllable with a verb's or an adjective's tag takes the complement. 吃饭得排队 has the verb with its object.
  if (!lead && (prev.length === 1 && /^[vaz]/.test(tag) && !/^(?:[会會能想敢肯该該需愿願是有在])$/.test(prev)
      || /^(?:a|z|i)/.test(tag) || degree.test(next) && /^(?:v|l|n)/.test(tag) && prev.length > 1 && !/^n/.test(tag))) return "complement";
  // 他得卧床, 所以得好好学习, 你首先得叫个律师: nothing before it could take a result.
  if ((pronoun.test(prev) || /^[dcft]/.test(tag)) && next && !/^(?:[了过過]|出|到|[来來]|以|知|利|[\p{P}\s])/u.test(next) && !degree.test(next)) return "must";
  const subject = lead || /^n/.test(tag);
  // 药得饭后吃: when it has to happen.
  if (subject && /^(?:[饭飯][后後前]|睡前|空腹|按[时時]|[准準][时時]|每天|天天|早晚|明天|今天|今晚|提前|至少|最少|起[码碼])$/.test(next)) return "must";
  // Allow a separated verb or a compound starting with one, e.g. 你得问问,
  // 你得赶紧走. Don't change 得罪, 得意 or any other complete word.
  const action = modalActions.has(next[0]) || /^[vdp]/.test(tokens[index + 1]?.part ?? "")
    || /^(?:[组組][队隊]|[联聯][网網]|[决決]定|当面|當面|反[过過]|相信|[认認][识識]|工作|休息|注意|努力|小心|重[新来來]|好好|累倒|批|趁|自己|一直|一起|[马馬]上|立刻|尽|盡|[亲親]自|被|[让讓]|加|[减減]|[戒睡]|交|付|[还還]|送|[写寫])/.test(next);
  if (action && (subject || /^v/.test(tag) || /^(?:先|[组組][队隊]|有人|有[点點]|早[点點]|[换換]掉|[录錄]下|[联聯][网網])/.test(next))) return "must";
  if (degree.test(next) || /^(?:很好|很快|怎[么麼][样樣])/.test(next)) return "complement";
}

// 一撇一捺 describes handwriting. Keep normal readings of verbs like
// 提 in 一提到他 and counters like 笔 in 一笔钱 outside that context.
function writingSense(tokens: readonly Word[], index: number, previous: string, next: string) {
  const word = tokens[index].origin;
  if (/^[带帶]$/.test(word) && /^(?:.字[旁邊边頭头底框]|[三两兩][点點]水|提手旁|[单双單雙]人旁|[竖豎]心旁|[左右]耳旁)$/.test(next)) {
    return "component";
  }
  if (!/^[笔筆画畫撇捺横橫竖豎提]$/.test(word)) return;
  if (/^[画畫]$/.test(word) && /^[幅张張]$/.test(previous)) return "picture";
  const before = tokens[index - 2]?.origin ?? "";
  if (/^[笔筆画畫]$/.test(word)) {
    if (!quantity.test(previous) || /^(?:[钱錢]|款|[账賬帳]|[费費]|[资資]|[订訂][单單]|生意|交易|收入|[开開]支|支出|[债債]|[奖獎]金)/.test(next)) return;
    if (/[写寫]字|[汉漢]字|[这這哪每个個]字|部首|偏旁|[笔筆][画畫順顺]|[一两兩二三四五六七八九十几幾][画畫].?怎[么麼][写寫]/.test(clause(tokens, index))
      || /^(?:[写寫]|少[写寫]|多[写寫]|漏[写寫])$/.test(before) ||
      next === "是" && /^[撇捺横橫竖豎提点點折]$/.test(tokens[index + 2]?.origin ?? "")) return "stroke";
    return;
  }
  if (previous === "是" && /^[笔筆]$/.test(before)) return "stroke";
  if (/^[撇捺]$/.test(word) && /撇[和跟一、]?捺|一[撇捺]/.test(clause(tokens, index))) return "stroke";
  if (previous === "一" && /^(?:[写寫]|[写寫]了|[画畫]|少|多|少了|多了|加|加上|[这這那])$/.test(before)
      && !/^(?:到|起|就|[请請]|[说說]|醒|下|在)/.test(next)) return "stroke";
}

// Keep 电话 as an independent word, including in separable phrases
// like 接了个电话. A phone number or a bill is a different object.
function phoneCall(tokens: readonly Word[], start: number, end?: number) {
  if (!/^[打接回挂掛讲講]$/.test(tokens[start]?.origin ?? "")) return false;
  for (let i = start + 1; i < tokens.length && i <= start + 6; i++) {
    if (!/^[电電][话話]$/.test(tokens[i].origin)) continue;
    if (end !== undefined && end !== i) return false;
    if (/^(?:[费費]|[号號](?:[码碼])?|[线線]|[机機])$/.test(tokens[i + 1]?.origin ?? "")) return false;
    const middle = tokens.slice(start + 1, i).map(t => t.origin).join("");
    return /^(?:了|[过過]|[着著])?(?:[一两兩几幾]?[个個通]|一|[我你他她您](?:[们們])?的?)?$/.test(middle);
  }
  return false;
}

// A duration followed by 前 means “ago”. An event followed by 前 means “before”.
function relativeTime(tokens: readonly Word[], index: number) {
  const unit = tokens[index - 1]?.origin ?? "";
  if (/^(?:一周|一週|一天|半年|多年|好?[几幾][年天]|半小[时時])$/.test(unit)) return true;
  const before = tokens[index - 2]?.origin ?? "";
  if (unit === "半") return /^(?:年|天|月|小[时時])$/.test(before);
  return /^(?:年|天|月|周|週|星期|小[时時]|[钟鐘][头頭]|分[钟鐘]|秒[钟鐘]?|日)$/.test(unit)
    && /^(?:[零〇一二两兩三四五六七八九十百千万萬几幾半多\d０-９]+|[个個])$/.test(before);
}
const timeEvent = /^(?:[订訂买買购購售开開退投]票|[发發]布|[开開][学學]|[报報]名|[颁頒][奖獎]|[签簽][约約]|登入|登[录錄]|[开開]幕|起[飞飛]|降落|[上下][台臺]|[上下][场場]|[开開][场場]|[开開]播|演出|登[场場]|上[线線]|退[出场場]|出院|入院|[请請]假|出[门門]|回家|起床|睡[觉覺]|下班|上班|[上下][课課]|[毕畢][业業]|吃[饭飯]|[饭飯]|[开開][会會]|[结結]束|[开開]始|到家|出[发發]|完成|回[来來]|[离離][开開]|[结結]婚|[见見]面|吃完|做完|[说說]完|看完|[听聽]完|打完|[学學]完|[比决決][赛賽]|工作|考[试試]|[过過]年|春[节節])$/;

// 背着我上楼 describes carrying someone, while 背着我买票 means
// buying a ticket without their knowledge. Skip only local aspect and
// counter words so a later noun cannot change the reading across clauses.
function backSense(tokens: readonly Word[], index: number) {
  const prev = tokens[index - 1]?.origin ?? "";
  const next = tokens[index + 1]?.origin ?? "";
  const tail = tokens.slice(index + 1, index + 7).map(t => t.origin).join("");
  const object = tail.replace(/^(?:上|[着著]|了|一下)?(?:[这這那]?一?[个個篇首把本张張身]?)?/, "");
  const load = /^(?:.{0,2}[债債]|房[贷貸]|[车車][贷貸]|黑[锅鍋]|包袱|[骂罵]名|[书書]包|背包|包袱|.{0,2}包(?!含|括|容|[围圍])|行李|孩子|小孩|妹妹|弟弟|宝宝|寶寶|[剑劍]|吉他)/;
  const text = /^(?:[单單][词詞]|[课課]文|古?[诗詩]|台[词詞]|[词詞][汇彙]|[词詞]|文章|英文|[书書]|[数數][学學]公式)/;
  if (load.test(object) || load.test(prev) && next === "上") return "carry";
  if (text.test(object) || text.test(prev) && /^下[来來]$/.test(next)) return "memorize";
  if (/^(?:[着著])?[我你他她][们們]?(?:[上下][楼樓山车車去來来]|回家|回[去來来]|走|跑|去[医醫]院)/.test(tail)) return "carry";
  if (/^[着著][我你他她][们們]?(?:[买買]|偷偷|干|幹|搞|做|去|跟|和|[说說]|聊)/.test(tail)) return "secretly";
  if (prev === "的" || prev === "在" || /^(?:上[有还還的背长長]|[疼痛酸]|有[点點][疼痛酸]|好[疼痛酸])/.test(tail)) return "body";
}

// Mainland Mandarin uses jì for fastening something (系鞋带), not for
// academic departments, connections or membership (中文系, 关系).
const fastened = /^(?:安全[带帶]|鞋[带帶]|[领領腰皮][带帶]|[围圍][巾裙]|[绳繩]子?|[纽鈕]扣|扣子)$/;
function fastening(tokens: readonly Word[], index: number) {
  const previous = tokens[index - 1]?.origin ?? "";
  const next = tokens[index + 1]?.origin ?? "";
  return fastened.test(next) || fastened.test(previous)
    || /^(?:着|著|了|好|上|[紧緊]|一下)$/.test(next) && fastened.test(tokens[index + 2]?.origin ?? "");
}

// In 过过生日 the first 过 is the verb, the second marks experience.
// Require an object of the verb so we don't misread 过 / 过几天.
function guoObject(object: string, next: string) {
  if (/^(?:生日|春[节節]|中秋[节節]?|[圣聖][诞誕][节節]?|情人[节節]|[节節]日?)$/.test(object)) return "celebrate";
  if (/^(?:日子|冬|夏|冬天|夏天|夜|周末|週末|假期|暑假|寒假|生活)$/.test(object)
      || /^(?:[这這那][样樣]|[这這那][种種])的?(?:日子|生活)/.test(object + next)) return "spend";
  if (/^(?:[马馬]路|街|[桥橋]|[河江]|路口|隧道|斑[马馬][线線])/.test(object)) return "cross";
}

// Keep each contextual gloss and its pronunciation together.
function homograph(tokens: readonly Word[], index: number) {
  const word = tokens[index]?.origin;
  const previous = tokens[index - 1]?.origin ?? "";
  const next = tokens[index + 1]?.origin ?? "";
  switch (word) {
    case "为": case "為": {
      // 為你加油 uses wèi. The result of a selection (選為隊長)
      // and the role in 以你為榜樣 use wéi.
      if (/^[选選改视視定列称稱成認认]$/.test(previous) || /^(?:榜[样樣]|[荣榮]|主|例|中心|[标標][准準])$/.test(next)) {
        return {usage: "as", reading: "wei2"};
      }
      const action = tokens[index + 2]?.origin ?? "";
      if ((pronoun.test(next) || /^(?:比[赛賽]|[队隊]友|[学學]生|家人|孩子|朋友|[这這那]件事)$/.test(next))
          && /^(?:担心|擔心|高[兴興]|加油|打[气氣]|鼓掌|喝彩|[开開]心|做|感到|[买買]|準備|准备|[写寫]|[说說]|投票|唱|[骄驕]傲|付[钱錢]|[点點][赞讚])/.test(action)) {
        return {usage: "for", reading: "wei4"};
      }
      break;
    }
    case "中": {
      // 打不中 and 射得中 have a result complement. 比賽中 describes
      // an ongoing event, and 中路 and 中間 have their own readings.
      const verb = /^[得不没沒]$/.test(previous) ? tokens[index - 2]?.origin ?? "" : previous;
      if (potentialResult(verb, word) && !/^[國国路文间間学學部東东]/.test(next)) {
        if (/^[猜说說]$/.test(verb)) return {usage: "right", reading: "zhong4"};
        if (/^[选選挑看]$/.test(verb)) return {usage: "pick", reading: "zhong4"};
        if (verb === "抽") return {usage: "win", reading: "zhong4"};
        return {usage: "hit", reading: "zhong4"};
      }
      const right = tokens.slice(index + 1, index + 5).map(t => t.origin).join("");
      if (/^[没沒]$/.test(previous) && /^(?:$|[。？！!?,，、啊呀呢吧哎哦])/u.test(right)) {
        // A nearby guess or draw can carry across a comma in a short reply.
        const left = tokens.slice(Math.max(0, index - 12), index).map(t => t.origin).join("").split(/[。？！!?]/).pop() ?? "";
        if (/(?:抽[奖獎]|彩票|[奖獎]品|[奖獎]池)/.test(left)) return {usage: "win", reading: "zhong4"};
        if (/猜/.test(left)) return {usage: "right", reading: "zhong4"};
        return {usage: "hit", reading: "zhong4"};
      }
      if (/^(?:了|[过過])?(?:什[么麼]|[几幾一二三][等次]?|大|[个個])?(?:彩票|[奖獎])/.test(right)) {
        return {usage: "win", reading: "zhong4"};
      }
      if (/^(?:了|[过過])?(?:[几幾一二两兩三四五六七八九十\d]+)?(?:[枪槍箭刀]|子[弹彈]|[弹彈])/.test(right)) {
        return {usage: "struck", reading: "zhong4"};
      }
      if (/^(?:了|[过過])(?:招|[计計]|圈套|毒)/.test(right)) return {usage: "caught", reading: "zhong4"};
      if (/^(?:直播|[会會][议議]|加[载載]|下[载載]|上[传傳]|安装|安裝|更新|施工|[录錄]制|通[话話])$/.test(previous)
          && (!next || /^[。！？!?,，、…]/.test(next))) return {usage: "ongoing", reading: "zhong1"};
      break;
    }
    case "中招":
      if (/(?:考[试試]|招生|志[愿願]|[录錄]取|[学學]校|分[数數][线線])/.test(clause(tokens, index))) {
        return {usage: "school", reading: "zhong1 zhao1"};
      }
      return {usage: "caught", reading: "zhong4 zhao1"};
    case "差": {
      if (previous === "之" || /^(?:[温溫]|[时時]|[误誤]|分|偏|价|價|[顺順]|逆)$/.test(previous)) {
        return {usage: "gap", reading: "cha1"};
      }
      const tail = tokens.slice(index + 1, index + 5).map(t => t.origin).join("");
      if (/^(?:了|着|著)?(?:多少|[一两兩二三四五六七八九十半几幾百千\d]+(?:[个個人分秒天歲岁年步票名场場局题題块塊元米点點级級倍]|[公英]里|小[时時]))/.test(tail)) {
        return {usage: "short", reading: "cha4"};
      }
      break;
    }
    case "分子":
      if (/^(?:水|[氢氫氧氮碳]|[气氣][体體])$/.test(previous)
          || /^(?:[结結][构構]|模型|式|量)/.test(next)) return {usage: "science", reading: "fen1 zi3"};
      if (/(?:分母|分[数數]|[约約]分|[几幾]分之|通分)/.test(clause(tokens, index))) return {usage: "math", reading: "fen1 zi3"};
      break;
    case "下场": case "下場":
      if (/^(?:比[赛賽]|什[么麼]|[几幾][点點]|[谁誰]|[我你他她]|[开開]始|[对對]手|[还還]|再|是[决決][赛賽])/.test(next + (tokens[index + 2]?.origin ?? ""))) {
        return {usage: "next", reading: "xia4 chang3"};
      }
      if (/^(?:好|[这這][种種]|[这這那][样樣]的?|他的|你的|的|悲[惨慘]|凄[惨慘]|落得|什[么麼]|[没沒]有?)$/.test(previous)
          && !/^(?:比[赛賽]|[时時]|表演|[动動]手|示[范範])/.test(next)) return {usage: "end", reading: "xia4 chang5"};
      if (/^(?:[亲親]自|本人|直接)$/.test(previous) || /^(?:示[范範]|[参參][与與]|[帮幫]忙|指[导導])/.test(next)) {
        return {usage: "join", reading: "xia4 chang3"};
      }
      if (/(?:受[伤傷]|球[员員]|[换換]人|教[练練]|[罚罰]|犯[规規]|[离離][开開]球[场場])/.test(clause(tokens, index))) {
        return {usage: "leave", reading: "xia4 chang3"};
      }
      break;
    case "出圈":
      // A livestock pen is juàn. Reaching beyond a social circle uses quān.
      if (/(?:牲畜|[猪豬羊牛][舍棚圈]|[粪糞]肥|[清掏][粪糞]|[猪豬牛羊][粪糞])/.test(clause(tokens, index))) {
        return {usage: "shed", reading: "chu1 juan4"};
      }
      return {usage: "popular", reading: "chu1 quan1"};
    case "量": {
      const following = tokens.slice(index + 1, index + 5).map(t => t.origin).join("");
      if (previous === "量" || previous === "一" && tokens[index - 2]?.origin === "量") {
        return {usage: "measure", reading: "liang5"};
      }
      if (/^(?:一?量|一下|[过過]了?(?:[吗嗎]|$))/.test(following)
          || /^(?:[过過了完好])?(?:一?[个個]|[一两兩几幾三四五六七八九十\d]?次)?(?:[体體][温溫]|身高|血[压壓]|[温溫]度|[长長宽寬高厚深]度|尺寸|腰[围圍]|胸[围圍]|[体體]重|距[离離]|多[长長宽寬高])/.test(following)
          || /^(?:再|先|重新|[测測]|[帮幫]我)$/.test(previous) && (!next || /^[，。！？了吧]/.test(next))) {
        return {usage: "measure", reading: "liang2"};
      }
      if (/^(?:很|太|挺|[变變]|有[点點]|比[较較]|有多|[还還]|不|[够夠])?(?:大|小|少|多|足|[够夠])/.test(following)
          || /^(?:的|[个個]|[这這那][个個]|按|控制|增加|[减減]少)$/.test(previous)) {
        return {usage: "amount", reading: "liang4"};
      }
      break;
    }
    case "嗨": {
      if (/^(?:太|很|真|挺|超|好|[玩得]|特[别別])$/.test(previous) || /^[起翻]/.test(next)) {
        return {usage: "hyped", reading: "hai1"};
      }
      // A hello may be separated from its addressee by a comma.
      // Leave a sigh (嗨，别提了) to the original reading.
      const greeting = tokens.slice(index + 1, index + 5).map(t => t.origin).join("").replace(/^[，,！!\s]+/, "");
      if (!greeting || /^(?:你|您|大家|各位|朋友|同[学學]|[观觀][众眾]|好久不[见見]|又[见見]面|我[是叫]|早[上安]|晚上好)/.test(greeting)) {
        return {usage: "greet", reading: "hai1"};
      }
      break;
    }
    case "挨": case "捱": {
      const following = tokens.slice(index + 1, index + 5).map(t => t.origin).join("");
      if (/^(?:了|[过過])?一?[顿頓次通]?(?:打|[骂罵]|[饿餓]|[冻凍]|[揍批罚罰拳]|耳光|巴掌|冷眼)/.test(following)) {
        return {usage: "suffer", reading: "ai2"};
      }
      if (word === "挨" && /^[着著近]/.test(next)) return {usage: "near", reading: "ai1"};
      break;
    }
    case "搧":
      if (/^[风風扇]/.test(next)) return {usage: "fan", reading: "shan1"};
      break;
    case "卷": case "捲":
      if (/^(?:太|[别別]|想|[继繼][续續]|都|一起)$/.test(previous) && /^(?:了|不[动動]|下去|[吗嗎]|吧|$)/.test(next)) {
        return {usage: "compete", reading: "juan3"};
      }
      break;
    case "干饭": case "幹飯": case "乾飯":
      if (word === "乾飯" || word === "干饭" && /(?:粥|稀[饭飯]|煮|米[饭飯]|白[饭飯]|焖|燜)/.test(clause(tokens, index))) {
        return {usage: "rice", reading: "gan1 fan4"};
      }
      return {usage: "eat", reading: "gan4 fan4"};
    case "上头": case "上頭": case "下头": case "下頭":
      if (/^(?:在|往|[从從]|到|[楼樓]|桌子?|椅子|床|沙[发發]|[柜櫃]子|[树樹]|[门門]|[墙牆]|[箱盒]子|架子|[桥橋]|山|[书書]架)$/.test(previous)
          || /^(?:有|放[着著]|[贴貼][着著]|[写寫][着著]|[挂掛][着著])/.test(next + (tokens[index + 2]?.origin ?? ""))) {
        return word[0] === "上" ? {usage: "above", reading: "shang4 tou5"} : {usage: "below", reading: "xia4 tou5"};
      }
      break;
    case "看好": {
      const left = tokens.slice(Math.max(0, index - 5), index).map(t => t.origin).join("");
      const right = tokens.slice(index + 1, index + 6).map(t => t.origin).join("");
      // 看好孩子 uses kān (watch over). With a team or an outlook,
      // 看好 is kàn (rate their chances). Don't infer a person from 了 alone.
      if (/的(?:前景|未[来來]|[发發]展|[实實]力|表[现現])/.test(right)) return {usage: "favor", reading: "kan4 hao3"};
      const belongings = /^(?:了|一下)?(?:你[们們]?的|自己的|[这這那]些)?(?:小?孩子|小孩|小朋友|弟弟|妹妹|宝宝|寶寶|[财財]物|[贵貴]重物品|[东東]西|包|背包|皮包|手[机機]|[钱錢]包|行李|箱子|[随隨]身|[门門]|小狗)/;
      const objectFirst = /(?:孩子|小孩|小朋友|妹妹|弟弟|[东東]西|行李|[钱錢]包|背包|[财財]物|[门門])(?:你|[记記]得|得|要|一定要|可得|得要){0,3}$/.test(left);
      if (belongings.test(right) || objectFirst && /^(?:[了啊哦呀噢，。！]|$)/.test(right)) {
        return {usage: "guard", reading: "kan1 hao3"};
      }
      if (/^(?:[时時][间間]|日期|路[线線]|位置|了[没沒])/.test(right)) return {usage: "check", reading: "kan4 hao3"};
      if (/^(?:[谁誰]|哪|[这這那]|他|她|我|你|本[队隊]|[选選]手|[项項]目|[发發]展|前景|[后後]市|未[来來]|行[业業]|市[场場])/.test(right)
          || /(?:被|更|最|都|非常|很|相[当當]|不|一直|普遍|一致)$/.test(left)) {
        return {usage: "favor", reading: "kan4 hao3"};
      }
      break;
    }
    case "白干": case "白乾": {
      // In Simplified, both the liquor and working in vain are 白干.
      // Captions can also mechanically convert the verb to 乾 instead of 幹.
      const left = tokens.slice(Math.max(0, index - 6), index).map(t => t.origin).join("");
      if (/(?:[杯瓶壺壶碗盅]|[一幾几兩两]口|喝[了過过點点些]?|釀|酿|老|酒(?:算)?是)$/.test(left)) {
        return {usage: "spirit", reading: "bai2 gan1"};
      }
      if (word === "白乾" && (/(?:算是|(?:天|小時|年|活兒?|工作|上班)(?:都|可不能|總算沒)?|(?:錢|工資)[我你他們]*可?不)$/.test(left)
          || /^了?(?:一整?天|半天|幾個小時|一下午)/.test(tokens.slice(index + 1, index + 6).map(t => t.origin).join("")))) {
        return {usage: "wasted", reading: "bai2 gan4"};
      }
      break;
    }
    case "人家":
      if (/^(?:[户戶]|[几幾]家|[贫貧]苦|有[钱錢]|普通|大[户戶])$/.test(previous)) return {usage: "household", reading: "ren2 jia1"};
      break;
    case "运气": case "運氣":
      if (/(?:[练練]功|丹田|[气氣]功|[内內]功|[调調]息)/.test(clause(tokens, index))) return {usage: "breath", reading: "yun4 qi4"};
      break;
    case "地方":
      if (/^(?:政府|特色|方言|[戏戲]|口音|文化|[财財]政|自治|政策|[议議][会會]|[选選][举舉])/.test(next)) return {usage: "local", reading: "di4 fang1"};
      break;
    case "教会": case "教會": {
      const tail = tokens.slice(index + 1, index + 4).map(t => t.origin).join("");
      if (/^了?(?:[我你他她咱][们們]?|[儿兒]子|孩子|大家|弟弟|妹妹|学生|學生|徒弟|人[们們]?|小朋友|自己)/.test(tail)
          || /^(?:[没沒][有]?|能|想|要|[难難]以|先|[学學]不会)$/.test(previous) && (!next || /^(?:了|[吗嗎]|[？?。])/.test(next))) return {usage: "teach", reading: "jiao1 hui4"};
      return {usage: "church", reading: "jiao4 hui4"};
    }
    case "待": {
      // 待在家 and 待了三天 describe staying, unlike 等待 or 待人.
      const tail = tokens.slice(index + 1, index + 7).map(t => t.origin).join("");
      if (/^(?:在|[着著]|下去|不住|得住|[这這那][里裡裏边邊]|到[几幾零一二三四五六七八九十明晚])/.test(next)
          || /^(?:了|[过過]|上|[个個])?(?:(?:好[几幾]|[零一二两兩三四五六七八九十百半几幾\d]+)[个個]?(?:[时時]辰|小[时時]|[分秒年天月周晚]|星期|[礼禮]拜|晚上)|多久|多[长長]|一[会會]|一[阵陣]|好久|一整天)/.test(tail)) {
        return {usage: "stay", reading: "dai1"};
      }
      break;
    }
    case "精神":
      if (/^(?:[压壓]力|健康|科|病|世界|[状狀][态態]|[领領]袖|面貌|上|方面|文明|生活|[损損]失)/.test(next)) break;
      if (/^(?:很|真|更|[没沒]|[没沒]有|有|挺|特[别別]|[长長]|打起|提起)$/.test(previous)
          || /^(?:好|足|多了|好多了|不[错錯]|[差点點]|十足)/.test(next)
          || /^[没沒]$/.test(tokens[index - 2]?.origin ?? "") && /^什[么麼]$/.test(previous)) {
        return {usage: "energy", reading: "jing1 shen5"};
      }
      break;
    case "本事":
      if (/(?:[诗詩]|小[说說]|[戏戲][剧劇]|[剧劇]本)的?本事/.test(clause(tokens, index))) return {usage: "source", reading: "ben3 shi4"};
      break;
    case "琢磨":
      if (/(?:玉石|美玉|[块塊]玉|雕刻|工匠|[宝寶]石|[钻鑽]石)/.test(clause(tokens, index))) return {usage: "polish", reading: "zhuo2 mo2"};
      break;
    case "拜拜":
      if (/(?:[庙廟]|佛堂|神明|[烧燒]香|祖先|[进進]香|祭拜)/.test(clause(tokens, index))) return {usage: "worship", reading: "bai4 bai5"};
      break;
    case "老子":
      if (/(?:老子的?(?:思想|[学學][说說]|哲[学學]|主[张張]|名言|著作|道德[经經])|道家|《老子》|孔子|[庄莊]子|道德[经經])/.test(clause(tokens, index))) return {usage: "philosopher", reading: "lao3 zi3"};
      if (/^(?:我|他|你|她|[咱俺]|自己|的)$/.test(previous)) return {usage: "father", reading: "lao3 zi5"};
      if (/^(?:不|才|要|就|今天|再|可|[没沒]|是|受|跟|真|[来來])/.test(next)
          || /^[给給]$/.test(previous)) return {usage: "boast", reading: "lao3 zi5"};
      break;
    case "干":
      if (/^(?:衣服|[头頭][发髮]|毛巾|鞋|[泪淚]|口|嘴|擦|晾|吹|烘|晒|曬|很|太)$/.test(previous)
          || /^[净淨]/.test(next) || /[没沒不]$/.test(previous) && /(?:衣服|[头頭][发髮]|毛巾|鞋子?)(?:[还還]|一直|都)?[没沒不]干/.test(clause(tokens, index))) return {usage: "dry", reading: "gan1"};
      if (/^(?:[干幹]|自己|[这這那][么麼]|[想能要在正敢]|不|老子|一起|白|去|[谁誰]|[我你他她][们們]?)$/.test(previous)
          || /^(?:什[么麼]|活|得|[这這那]事|完了|下去|一[场場])/.test(next)) return {usage: "do", reading: "gan4"};
      break;
  }
}

// Keep the cache key bounded. A subtitle's words stay local and are never part of a pack request.
export function mandarinUsage(tokens: readonly Word[], index: number) {
  const word = tokens[index]?.origin;
  const previous = tokens[index - 1]?.origin ?? "";
  const next = tokens[index + 1]?.origin ?? "";
  const after = tokens[index + 2]?.origin ?? "";
  const writing = writingSense(tokens, index, previous, next);
  if (writing) return writing;
  if (/^起[来來]$/.test(word) && (previous === "一" && /^(?:就|便|才|立刻|[马馬]上)$/.test(next)
      || /^(?:快|起床|早上|早晨|清晨|一早|明早|今早|睡醒)$/.test(previous))) return "rise";
  if (word === "部" && /^(?:新|[旧舊]|二手)$/.test(next) && countedByBu.test(after)) return "count";
  if (/^[块塊]$/.test(word) && quantity.test(previous) &&
      /^(?:[切分掰砍撕剪剁摔碎]?成|[切掰砍撕剪剁分])$/.test(tokens[index - 2]?.origin ?? "")) return "count";
  if ((word === "块" || word === "塊") && (/^[零〇一二两兩三四五六七八九十百千万萬亿億几幾\d]+$/.test(previous)
        || previous === "多" && /[十百千万萬亿億]$/.test(tokens[index - 2]?.origin ?? "")) &&
      (!next || /^[\p{P}\s]|^(?:[钱錢]|就|一斤|一份|多|[买買]|[吗嗎吧呀啊了呢])/u.test(next)
        || hasChange(next, after))) return "price";
  if (word === "位" && quantity.test(previous) && /^(?:[数數]|密[码碼]|[验驗][证證][码碼])/.test(next)) return "digit";
  if (word === "把" && /^(?:[这這那]|上|下|每|第?[一二三四五六七八九十几幾两兩])$/.test(previous)
      && /^(?:能|[会會]|又|要|[还還]能|快|[终終][于於]|[应應][该該]|我[们們]?|你[们們]?)?(?:[赢贏输輸]|吃[鸡雞]|[凉涼]了|翻[盘盤]|打完|打得|[稳穩]了|[悬懸]了|[开開]局|有[戏戲]|[没沒][戏戲])/.test(next + after)) return "game";
  if (word === "份") {
    const noun = next + after;
    if (/^(?:合同|文件|材料|[报報](?:告|[纸紙])|[证證]明|[简簡][历歷]|申[请請]|[协協][议議]|菜[单單]|表格|[复複]印件|[资資]料|副本|[试試]卷)/.test(noun)) return "copy";
    if (/^(?:[饭飯]|菜|粥|[汤湯]|[面麵](?![试試])|套餐|[早午晚快西中]餐|[鸡雞]翅|炒|[薯粉][条條]|沙拉|[饺餃]子|蛋糕|甜[点點]|牛肉|炸[鸡雞]|外[卖賣]|小吃|[寿壽]司|蒜蓉|意[面麵]|[汉漢]堡|披[萨薩])/.test(noun)) return "portion";
  }
  if (/^可[乐樂]$/.test(word) && (/^(?:真|怪|挺|太|[这這][么麼]|很|多|[满滿])$/.test(previous)
      || /^(?:極|极|死|得很)/.test(next + after))) return "amusing";
  // 名列第一位 is a place. 第一位老师 is a person.
  if (word === "位" && tokens[index - 2]?.origin === "第" && (!next || /^(?:[\p{P}\s]|[的是了])/u.test(next))) return "place";
  if (isClassifier(word, previous, next)) return "count";
  if (hasMandarinTitle(word, next) || previous === "姓" && isMandarinSurname(word)
      || familiarName(previous, word, next)) return "surname";
  if (familiarName(word, next, after)) return "familiar";
  if (hasMandarinTitle(previous, word)) return "title";
  // 正下着雨, 下大雪.
  if (word === "下" && /^(?:[着著了起过過]|[大小暴阵陣]?[雨雪])$/.test(next) && /^[着著了起过過]?.{0,3}(?:[大小暴阵陣]?[雨雪]|冰雹)/u.test(next + after)) return "fall";
  switch (word) {
    case "本":
      if (/^(?:[周週][一二三四五六日天末]?|星期[一二三四五六日天]?|月|次|[场場]|期|季|店|校|站|年度|[赛賽]季|[轮輪]|[节節]目|[频頻]道)$/.test(next)) return "this";
      break;
    case "加油":
      if (/^(?:[车車]|汽[车車]|[开開][车車]|摩托[车車]?|油箱|去|需要)$/.test(previous)
          || /(?:汽油|油[价價]|油箱|[没沒]油|[车車]子|加油站)/.test(clause(tokens, index))) return "fuel";
      if (!next || /^[!！啊呀哦吧。~～，,]/.test(next) || /(?:[为為给給]|一起|[队隊]友|比[赛賽]|全[场場]|粉[丝絲]|[喊叫])/u.test(clause(tokens, index))) return "cheer";
      break;
    case "打气": case "打氣":
      if (/(?:[轮輪]胎|[车車]胎|[气氣]球|打[气氣]筒|自行[车車]|[篮籃]球)/.test(clause(tokens, index))) return "inflate";
      if (/(?:[为為给給]|互相|比[赛賽]|鼓[励勵]|[队隊]友)/.test(clause(tokens, index))) return "cheer";
      break;
    case "度":
      if (/^(?:多少|[几幾两兩零〇一二三四五六七八九十百\d０-９]+)$/.test(previous)) {
        if (/^[电電]/.test(next)) return "power";
        if (/^[一二两兩三四五几幾]$/.test(previous) && /^(?:[获獲][奖獎]|入[选選]|[当當][选選]|[夺奪]冠|登[顶頂]|[发發][烧燒]|[访訪][问問]|[举舉][办辦])/.test(next)) return "times";
        return "degrees";
      }
      break;
    case "给": case "給":
      // Handing something over: 给我一杯水, 给了他三本书, 把书给我. Otherwise it is "for" or "to" somebody.
      // 借书给我 and 介绍给他 say whom the verb before is for. 把杯子给我 hands it over.
      if (handsOn.test(previous) || givesTo(tokens, index)) break;
      if (/^[了过過]$/.test(next)) return "give";
      if (pronoun.test(next) && (/^(?:[一二两兩三四五六七八九十几幾半多]|[这這那][个個些本张張]?|[点點些]|[个個])/u.test(after) || !after || /^[\p{P}了吧啊呀嘛]/u.test(after))) return "give";
      // 给你做饭 is for you. 给你看 and 给你打电话 reach you.
      if ((pronoun.test(next) || someone.test(next)) && /^v/.test(tokens[index + 2]?.part ?? "") && !/^(?:[看说說讲講打发發写寫寄送回留递遞介道转轉传傳]|电话|電話)/.test(after)) return "benefit";
      break;
    case "电": case "電":
      if (previous === "度" || /^(?:用|省|[耗充停断斷来來]|[没沒]有?|有)$/.test(previous)) return "power";
      break;
    case "成":
      if (/^[一二两兩三四五六七八九十半几幾1-9１-９]$/.test(previous)) return "tenth";
      break;
    case "八成":
      if (/^(?:是|有|要|又|得|[还還]|能|[会會]|[应應][该該]|[没沒]|不|[去来來]不了|[忘搞弄]|[输贏赢輸]|[对對]了|[错錯]了)/.test(next)) return "likely";
      break;
    case "把握":
      if (/^(?:[没沒有]|很有|多[少大]|大|十足|[几幾一二两兩三四五六七八九十]?成)$/.test(previous)) return "confidence";
      break;
    case "还是": case "還是": {
      // Choice questions contrast two options. A question particle
      // like 吗 usually asks if something *still* holds (还是原来的吗).
      const left = tokens.slice(Math.max(0, index - 9), index).map(t => t.origin).join("").split(/[。！？!?；;\n]/u).at(-1) ?? "";
      const right = tokens.slice(index + 1, index + 11).map(t => t.origin).join("").split(/[，。！,；;!\n]/u)[0];
      const subject = !left || /^[我你他她咱您][们們]?$|^大家$/.test(left);
      if (/^(?:算了|算啦)/.test(right) || /(?:吧|比[较較]好)[?？]?$/.test(right)) return "better";
      if (/[吗嗎][?？]?$/.test(right) || /^(?:[没沒]|太|挺|很|得|有[点點]|更|第[一1]次|[头頭]一回|最喜[欢歡]|那[么麼]|不[会會]|不太)/.test(right)
          || /(?:[会會]不[会會]|是不是|[为為]什[么麼]|怎[么麼]|最[后後]|最[终終]|[结結]果|居然|比分|[状狀][态態])$/.test(left)
          || /(?:[虽雖]然|[尽儘]管|[无無][论論]如何)/.test(left)) return "still";
      const parallel = /^(?:[吃喝坐开開买買选選怕扫掃]|打包|星期|[外内內]用)/.test(next) && left.includes(next);
      // Parallel options can survive loss of punctuation in speech recognition.
      const repeats = /^(?:[我你他她][们們]?)?(.{2,5})[?？]?$/.exec(right);
      if (repeats && left.endsWith(repeats[1]) && !subject) return "choice";
      if (!subject && (/[?？]/.test(right) || parallel || /(?:[选選]|是|想[吃喝要]|喜[欢歡]|要|偏[爱愛])[^，,]+[，,]?$/.test(left)
          || /^(?:茶|粥|酒|水|咖啡|[饮飲]料|[牛羊]奶|果汁|[鸡雞]肉|打包|[扫掃][码碼]|外[带帶]|[热熱冰红紅蓝藍]的|[左前上下后後右][边邊]|[明今昨]天|[单單雙双][败敗])/.test(right))) return "choice";
      if (subject && right || /^(?:[个個]|想|要|[决決]定|比[较較]|跟|和|[觉覺]得)/.test(right)) return "still";
      break;
    }
    case "放水": {
      const context = clause(tokens, index);
      if (/(?:水池|池子|水槽|水箱|浴缸|洗澡|泡澡|水[龙龍][头頭]|水[库庫]|[开開][闸閘]|[鱼魚]缸)/.test(context)) return "water";
      if (/(?:打|[赢贏输輸]|比[赛賽]|[对對]手|[这這那][把局]|[选選]手|决[赛賽]|決賽|故意|明[显顯]|特意|[别別]再?|不[许許]|偷偷)/.test(context)) return "easy";
      break;
    }
    case "靠":
      if (/^(?:[着著])?(?:[墙牆]|椅背|椅子|沙[发發]|[门門]|肩膀|[栏欄]杆|床[头頭])/.test(next + after)) return "lean";
      break;
    case "漂亮": case "轻松": case "輕鬆": {
      const lead = tokens.slice(Math.max(0, index - 5), index).map(t => t.origin).join("");
      if (/(?:[赢贏]|打|做|配合|踢|跳|跑|唱|投|[干幹])得(?:很|非常|太|挺|真|特[别別])?$/.test(lead)) {
        return word === "漂亮" ? "good" : "easily";
      }
      break;
    }
    case "悬": case "懸": {
      const lead = tokens.slice(Math.max(0, index - 5), index).map(t => t.origin).join("");
      if (/^(?:[着著在于於]|空中|半空|上面|起[来來])/.test(next)) return "hang";
      if (/(?:[赢贏]|[输輸]|躲|[过過])得(?:很|真|太|好|挺|有[点點]|特[别別])?$/.test(lead)
          || /(?:好|真)$/.test(lead) && /^(?:啊|呀|哪|呐|吶|[，。！？!?])/.test(next)) return "close";
      if (/(?:挺|[够夠]|有[点點]|很|太|真|好|[还還]是|看[来來]?|看着|感[觉覺]|估[计計]|[这這那](?:事[儿兒]?|局|把|一局|[场場]))$/.test(lead)
          || /^(?:了|不[悬懸]|得很)/.test(next)) return "doubtful";
      break;
    }
    case "凉": case "涼": {
      const lead = tokens.slice(Math.max(0, index - 5), index).map(t => t.origin).join("");
      if (/^(?:了|透|[啊呀吧])/.test(next) &&
          /(?:咱[俩倆]|咱[们們]|我[们們]?|他[们們]?|她[们們]?|[这這那](?:局|把|一局|[场場]|次|下|事[儿兒]?)|[项項]目|[计計][划劃]|比[赛賽]|面[试試])(?:全|都|也|又|快|就|要|快要|[彻徹]底|估[计計]|怕是){0,3}$/.test(lead)) return "doomed";
      break;
    }
    case "连": case "連":
      if (/^[^，。？！,.!?]{0,10}[也都]/.test(tokens.slice(index + 1, index + 6).map(t => t.origin).join(""))) return "even";
      break;
    case "比": {
      // 三比二 is a score or ratio. In 三比二大 the numbers are
      // themselves being compared, just as in 你比我高.
      const numeric = /^[零〇一二两兩三四五六七八九十百千万萬\d０-９]+$/;
      if (numeric.test(previous) && numeric.test(next) &&
          !/^(?:[还還更要略稍]|大|小|高|低|多|少|快|慢|好|差|[强強]|[贵貴]|便宜|[长長]|短|早|晚|[难難]|容易|[远遠]|近|重|[轻輕])/.test(after)) return "scoreRatio";
      break;
    }
    case "命数": case "命數":
      if (/(?:[双雙]方|[两兩][边邊]|[对對]手|玩家|[游遊][戏戲]|[这這]局|[还還]剩|剩下|追平|[领領]先|落[后後]|扣掉|[额額]外|[复復]活|[归歸]零)/.test(clause(tokens, index))) return "lives";
      break;
    case "定":
      if (/^(?:[胜勝][负負]|[输輸][赢贏]|[结結]局|生死|成[败敗])/.test(next)) return "decide";
      break;
    case "背": return backSense(tokens, index);
    case "装": case "裝": {
      if (/^[得不]$/.test(next) && after === "下" || next === "下") return "fit";
      if (/^(?:睡|懂|傻|死|[糊胡]涂|糊塗|可[怜憐]|无辜|無辜|病|什[么麼])/.test(next)
          || /^[别別]$/.test(previous) && (!next || /^[了啦吧？！。]/.test(next))) return "pretend";
      const tail = tokens.slice(index + 1, index + 7).map(t => t.origin).join("");
      if (/^(?:了|好|的(?:是)?|上)?(?:[一这這那]?[个個款套])?新?(?:[软軟][件體]|[游遊][戏戲]|程序|[应應]用|插件|系[统統]|[驱驅][动動]|版本|更新|[词詞]典|APP)/i.test(tail)) return "install";
      if (/^(?:[进進]|到|在|[书書]包|袋|箱|瓶|盒)/.test(next)) return "pack";
      break;
    }
    case "早晚":
      if (/^(?:得|要|[会會]|有一天)/.test(next) || next === "都" && /^[得要会會]/.test(after)) return "eventually";
      break;
    case "浪":
      if (/^(?:[别別]|不要)$/.test(previous)) return "reckless";
      if (/^(?:出去|出[门門]|哪[儿兒]|去)$/.test(previous)) return "fun";
      break;
    case "奶": {
      // A request in game chat can put the teammate before or after 奶.
      const tail = tokens.slice(index + 1, index + 5).map(t => t.origin).join("");
      if (/^(?:[我你他她]|[队隊]友)?(?:一口|一下)/.test(tail)
          && !/^(?:喝|喝了|牛|豆|酸|羊|加|瓶|杯|[这這那]杯)$/.test(previous)) return "heal";
      if (/^(?:喝|加|倒|瓶|杯|盒|[点點]|冰箱|里的|的|牛|羊|酸|[纯純])$/.test(previous)
          || /^(?:[过過]期|泡|粉|茶|油|味)/.test(next)) return "milk";
      break;
    }
    case "血":
      if (/(?:快[没沒]|[没沒]多少|[还還]?剩(?:多少|[一二两兩三四五六七八九十百\d]+[点點滴]?)?|[扣掉回加]了?[几幾一二三四五六七八九十百\d]*[点點]?)血/.test(clause(tokens, index))) return "hp";
      break;
    case "冲": case "沖":
      if (previous === "水" && /^(?:用|拿)$/.test(tokens[index - 2]?.origin ?? "")) return "rinse";
      break;
    case "口舌":
      if (/[费費]$/.test(previous)) return "talk";
      break;
    case "圈":
      if (previous === "了" && tokens[index - 2]?.origin === "出") return "circle";
      if (quantity.test(previous) || /^(?:跑|[转轉]|[绕繞]|半|一大|一小)$/.test(previous)) return "lap";
      break;
    case "转": case "轉":
      if (next === "圈" || quantity.test(next) && after === "圈") return "spin";
      break;
    case "说不来": case "說不來":
      if (/(?:跟|和|[与與])[我你他她][们們]?(?:一直|根本|有[点點]|就是|真的|[实實]在)?[说說]不[来來]/.test(clause(tokens, index))) return "incompatible";
      break;
    case "人头": case "人頭":
      if (previous === "按" || /^(?:[费費]|税|稅|[费費]用)$/.test(next)) return "headCount";
      if (/^(?:[抢搶]|拿|送|追|收|[让讓]|[补補]|[捡撿]|[这這]波)$/.test(previous)
          || /^(?:算|[给給]|[归歸])/.test(next) && !/按人[头頭]/.test(clause(tokens, index))
          || /(?:[这這那]局|[战戰][绩績]|[队隊]友|[击擊][杀殺]|助攻|[抢搶]|[对對]面)/.test(clause(tokens, index))) return "kill";
      break;
    case "跟":
      if (/^[得不]$/.test(next) && /^上/.test(after)) return "keepUp";
      break;
    case "赶": case "趕":
      if (/^[得不]$/.test(next) && /^(?:及|上)$/.test(after)) return "makeIt";
      if (/^(?:[飞飛][机機]|[车車]|末班|火[车車]|高[铁鐵]|[动動][车車]|[地港][铁鐵]|航班|公[车車]|公交|巴士|船)/.test(next)) return "catch";
      if (/^(?:作[业業]|[进進]度|稿|[报報]告|工期|任[务務]|[时時][间間])/.test(next)) return "rush";
      if (/^(?:走|出|跑|下|羊|牛)/.test(next) || pronoun.test(next) && /^[走出下]/.test(after)) return "chase";
      if (/^(?:很|太|挺|有[点點]|[时時][间間])$/.test(previous)) return "rushed";
      break;
    case "腻": case "膩":
      if (previous === "不" && potentialResult(tokens[index - 2]?.origin ?? "", word)) return "tired";
      break;
    case "种草": case "種草": {
      const lead = tokens.slice(Math.max(0, index - 4), index).map(t => t.origin).join("");
      if (/(?:院子|地[里裏裡]|草坪|草地|田[里裏裡]|花[园園]|[阳陽]台|山坡)(?:上|[里裡裏])?$/.test(lead)
          || /^(?:坪|籽|养羊|養羊)/.test(next)) return "grass";
      // 给我种草了 is a recommendation made to me. 我被种草了
      // puts the person who now wants the item in subject position.
      if (/[给給](?:[我你他她咱它][们們]?|大家|朋友|同事|粉[丝絲])$/.test(lead)) break;
      if (previous === "被" || /^(?:了|的|清[单單])/.test(next)) return "want";
      break;
    }
    case "种": case "種": {
      // Two kinds of trees (两种树) reach isClassifier above. A crop
      // after the verb, possibly with 了, is being planted instead.
      const following = tokens.slice(index + 1, index + 7).map(t => t.origin).join("");
      const crop = following.replace(/^(?:的(?:是)?|[下上过過着著]?了?)(?:很多|不少|好些|[点點些]|[一二几幾两兩三四五六七八九十0-9０-９]+[棵盆株亩畝朵点點些种種]?)?/, "");
      if (/^(?:小[麦麥]|玉米|水稻|稻子|[树樹]|花|菜|草|蔬菜|水果|西瓜|西[红紅]柿|番茄|土豆|[马馬][铃鈴]薯|[苹蘋]果|葡萄|地|[黄黃]瓜|什[么麼]|[种種]子)/.test(crop)
          || /^[下上](?:了|去|的|[来來]|$)/.test(following)
          || next === "在" && /^(?:[树樹]|花|菜|[种種]子|稻子|草莓)$/.test(previous)
          || (pronoun.test(previous) || /^(?:爸爸?|[妈媽]{1,2}|[爷爺]{1,2}|奶奶|外婆|外公)$/.test(previous)) && /^[了的过過]$/.test(next)
          || /^(?:[难難]|好|能|可以|想|[会會]|自己)$/.test(previous) && (!next || /^[\p{P}了的呢吗嗎吧啊]/u.test(next))) return "plant";
      break;
    }
    case "打光": {
      // 光 is a result in 子弹打光了, but a noun on a film set.
      const context = clause(tokens, index);
      if (/(?:子[弹彈]|[弹彈][药藥]|[枪槍]里|[枪槍]裡|[弹彈]匣)(?:全都?|都|也|快|要|被|我|已[经經]){0,3}打光/.test(context)) return "exhaust";
      if (/(?:[摄攝]影|拍|[视視][频頻]|[镜鏡][头頭]|[灯燈]|演[员員]|[补補]光|直播|好看)/.test(context)) return "lighting";
      break;
    }
    case "系": case "繫":
      if (fastening(tokens, index)) return "tie";
      if (word === "系" && /^(?:中文|英文|[英德法日][语語]|[数數][学學]|物理|化[学學]|[历歷]史|法律)$/.test(previous)) return "dept";
      break;
    case "嘘": case "噓":
      if (/^(?:被|[观觀][众眾]|球迷)$/.test(previous)) return "boo";
      break;
    case "带上": case "帶上":
      if (/^[门門]$/.test(previous) && tokens[index - 2]?.origin === "把") return "close";
      break;
    case "当": case "當":
      // 把他当朋友 / 拿它当礼物 use dàng. 他当老师 uses dāng.
      if (/^(?:把|拿)$/.test(tokens[index - 2]?.origin ?? "") && previous && !/[\p{P}\s]/u.test(previous)
          && next && !/[\p{P}\s]/u.test(next)) return "treat";
      // 当我没说 and 我当他是朋友 take somebody for something.
      if (pronoun.test(next) && /^(?:[没沒](?!有)|不?是|傻|死|空[气氣]|透明)/.test(after) || /(?:[把拿]|[將将](?![来來要会會])).{1,10}$/.test(clauseBefore(tokens, index))) return "as";
      // 当我们到家时 says when. 我当班长的时候 is about being one.
      if ((!previous || /^(?:每|正|而|但|但是|可是|所以|因[为為]|就|[\p{P}\s]+)$/u.test(previous))
          && /(?:[时時]|[时時]候|之[后後]|[后後])(?:$|[我你您他她它就都才]|大家|[会會])/.test(tokens.slice(index + 1, index + 16).map(t => t.origin).join("").split(/[，。！？,!?]/)[0])) return "when";
      break;
    case "处": case "處":
      if (quantity.test(previous)) return "place";
      if (/^(?:得|了|久|[过過]|[对對]象|不)$/.test(next)) return "relate";
      break;
    case "好处": case "好處":
      if (/^(?:很|挺|不好|真|[这這那][么麼]|比[较較]|太|不太)$/.test(previous)
          && (!next || /^(?:的|[吗嗎吧啊呢]|[？?。！!])/.test(next))) return "easy";
      break;
    case "老":
      // A repeated action (老按錯鍵) or a complaint (別老跟我吵).
      // Match complete verbs so nouns such as 玩家 and 觀眾 stay literal.
      if (/^(?:[按看提罵骂推打換换擋挡叫躺碰發发被]|[按打看寫写記记聽听][错錯]|忘[記记]|打[斷断]|[说說][话話])$/.test(next) ||
          /^(?:[别別]|不要|怎[么麼])$/.test(previous) && /^(?:跟|把|讓|让|拿|往|對|对|給|给|不|要|空[挥揮]|[掉断斷][连連])$/.test(next)) return "always";
      if (/^(?:[迟遲]到|[盯催忘改跑丢丟问問说說想爱愛是]|[觉覺]得|[记記]不住|找不到|犯[错錯]|[掉断斷][线線]|[闪閃]退|卡[顿頓])/.test(next)) return "always";
      break;
    case "朝":
      if (pronoun.test(next) || /^(?:天|前|[东東西南北左右]|那[边邊]|[这這][边邊]|[门門]口|外|[里裡裏])$/.test(next)) return "toward";
      break;
    case "一":
      if (startsHelping(word + next, previous, after, tokens[index + 3]?.origin)
          && /^[，,]?(?:[我你他她][们們]?)?就/.test(tokens.slice(index + 3, index + 6).map(t => t.origin).join(""))) return "asSoon";
      if (next && !quantity.test(next) && !classifier.test(next) &&
          (tokens[index + 1]?.part === "v" || /^(?:上[台臺场場]|[来來]|到|出[门門]|[看听聽见見]|回家|起床|[开開]票)$/.test(next)) &&
          /^(?:就|[马馬]上|立刻)$/.test(pronoun.test(after) ? tokens[index + 3]?.origin ?? "" : after)) return "asSoon";
      break;
    case "全场": case "全場":
      if (/^(?:打?[一二三四五六七八九\d]{1,2}折|打折|半[价價]|[优優]惠)/.test(tokens.slice(index + 1, index + 5).map(t => t.origin).join(""))) return "storewide";
      break;
    case "地": if (adverbialDe(previous, tokens[index]?.part, next, tokens[index - 1]?.part, tokens.slice(Math.max(0, index - 5), index - 1).map(t => t.origin).join(""))) return "manner"; break;
    case "站":
      if (quantity.test(previous) || /^(?:上|下|哪|本站|每|到|本|下一|上一)$/.test(previous)) return "stop";
      if (pronoun.test(previous) || /^(?:[别別]|先|都|一直|正|[还還]|只能|[请請])$/.test(previous)
          || /^(?:[着著]|起[来來]|在|好|到|得|稳|穩|了|[过過]|直|一下|住|上)$/.test(next)) return "stand";
      break;
    case "一边": case "一邊":
      if (!/^(?:另|另外|[这這那哪每]|各)$/.test(previous)
          && /一[边邊](?!是|有|靠|放).+一[边邊](?!是|有|靠|放)/.test(clause(tokens, index))) return "while";
      break;
    case "下去":
      if (/^(?:[说說讲講聊做活唱等写寫读讀撑撐]|[继繼][续續]|[坚堅]持)$/.test(previous)
          || previous === "拖" && /(?:再|[这這那][么麼]|不能|一直)拖下去/.test(clause(tokens, index))) return "continue";
      break;
    case "制服": if (/^(?:穿|[着著]|件|套|身|[换換]上|校|[学學]生)$/.test(previous)) return "clothes"; break;
    case "间": case "間":
      if (quantity.test(previous) && /^(?:空房|房|酒店|旅|店|教室|[办辦]公室|餐[厅廳]|屋|宿舍|公寓)/.test(next)) return "room";
      break;
    case "空": {
      if (/^(?:出|出[来來])$/.test(next)) return "clear";
      if (/^(?:座|桌|房|杯|瓶|箱|盒|碗|包|[盘盤]|[袋篮籃])/.test(next)) return "empty";
      if (/^(?:有[没沒]有|[没沒]有|抽出|[腾騰]出|[挤擠]出|得)$/.test(previous)) return "freeTime";
      const lead = previous === "不" && tokens[index - 2]?.origin === "空" ? tokens[index - 3]?.origin ?? "" : previous;
      if ((pronoun.test(lead) || timeOfDay.test(lead) || /^(?:今天|明天|周末|週末|星期[一二三四五六天日]|最近|[这這][会會][儿兒]?)$/.test(lead))
          && (!next || /^(?:不|[吗嗎啊呀]|[么麼]|了|的[时時]候|[?？])/.test(next))) return "freeTime";
      if (next === "的" || previous === "是" || /^(?:箱子|瓶子|盒子|杯子|碗|袋子|背包|房[间間]|屋子|冰箱|屋[里裡])$/.test(lead)) return "empty";
      break;
    }
    case "空地":
      if (!/^(?:[导導][弹彈]|[联聯]合|[协協]同|一[体體]|[两兩]用|[战戰]|通信)/.test(next)) return "lot";
      break;
    case "前": case "后": case "後":
      if (relativeTime(tokens, index)) return word === "前" ? "ago" : "later";
      if (word === "前" && /^[几幾]$/.test(next) && /^(?:天|年|周|週|星期|[个個]月)$/.test(tokens[index + 2]?.origin ?? "")
          && previous !== "的") return "recent";
      if (timeEvent.test(previous) || /^(?:完|[月年][初底末]|[上中下]旬)$/.test(previous)) return word === "前" ? "before" : "after";
      break;
    case "千万": case "千萬":
      if (/^(?:不要|不[能可要]|[别別]|[记記]得|要|小心|[记記]住|注意|莫|不可|[别別]忘)/.test(next) && !quantity.test(previous)) return "insist";
      break;
    case "数": case "數": {
      if (next === "代入") return "figure";
      if (previous === "位" && quantity.test(tokens[index - 2]?.origin ?? "")) return "figure";
      const following = tokens[index + 2]?.origin ?? "";
      if (/^[十百千万萬亿億]$/.test(next)) {
        if (following === "下" || /^[个個]$/.test(following) && tokens[index + 3]?.origin === word) return "counting";
        return "several";
      }
      if (/^(?:到|了|一下|一下子|[过過]|[着著]|一|得|不|[清完遍]|一遍|清楚|有|有多少)$/.test(next)
          || previous === "一" && tokens[index - 2]?.origin === word
          || /^(?:再|一起|慢慢|[来來]|仔[细細])$/.test(previous)) return "counting";
      if (/^(?:[个個]|[这這][个個]|正|[负負]|偶|奇|小|整|[总總]|单|雙|双)$/.test(previous)) return "figure";
      break;
    }
    case "不":
      if (previous !== "不" && ((previous.length === 1 && /^\p{Script=Han}$/u.test(previous)
          && (previous === next || previous === "在" && next === "在家" || previous === "值" && next === "值得"
            || previous === "可" && next === "可以" || /^[愿願]$/.test(previous) && next === previous + "意"
            || /^[应應]$/.test(previous) && /^[应應][该該]$/.test(next)
            || previous === "好" && /^好[吃看用听聽玩]$/.test(next))) || previous === "可以" && next === previous)) return "choice";
      if (potentialResult(previous, next)) return "potential";
      break;
    case "应": case "應":
      if (next === "不" && /^[应應][该該]$/.test(tokens[index + 2]?.origin ?? "")) return "should";
      if (/^[vdp]/.test(tokens[index + 1]?.part ?? "") && !/^(?:了|[声聲]|[试試]|征|徵|[战戰]|聘)/.test(next)
          || /^(?:立[刻即]|[马馬]上|按|以|由|[为為]|有|是|在|取|做|[尽儘盡]|注意|及[时時]|避免|考[虑慮])/.test(next)) return "should";
      break;
    case "愿": case "願":
      if (next === "不" && /^[愿願]意$/.test(tokens[index + 2]?.origin ?? "")) return "willing";
      break;
    case "不想":
      if (pronoun.test(previous) || /^(?:也|都|真|并|並|根本|再|很|更|就|才|一点也|一點也)$/.test(previous)) return "unwilling";
      break;
    case "不会": case "不會":
    case "会": case "會": {
      const negative = word.startsWith("不");
      const after = next === "不" && tokens[index + 2]?.origin === word ? index + 3 : index + 1;
      const verb = tokens[after]?.origin ?? "";
      if (prediction.test(verb) || /^(?:明天|明早|后天|後天|下次|下周|明年|今晚|一[会會][儿兒]?|一定)$/u.test(previous)) return negative ? "willNot" : "will";
      if (skill.test(verb + (tokens[after + 1]?.origin ?? "")) ||
          (negative && (pronoun.test(previous) || /^(?:可|[还還]|真|也|都)$/.test(previous)) &&
            (!next || /^[\p{P}\s啊呀呢啦]/u.test(next)))) return negative ? "cannot" : "can";
      break;
    }
    case "东西": case "東西":
      if (/^(?:方向|走向|[两兩][边邊侧側端岸地]|文化|南北|向|[长長宽寬]|[对對]岸|[横橫][贯貫])/.test(next)
          || /^(?:南北|分不清|[东東]南西北|[贯貫]穿|[横橫][贯貫])$/.test(previous)) return "compass";
      return "thing";
    case "怪":
      if (pronoun.test(next) || /^(?:自己|人家|人|[别別]人)$/.test(next)) return "blame";
      break;
    case "想":
      if (next === "家" || next === "不" && tokens[index + 2]?.origin === "想" && tokens[index + 3]?.origin === "家") return "miss";
      break;
    case "米":
      if (/^(?:[零〇一二两兩三四五六七八九十百千半几幾\d]+|多少|[一两兩三四五六七八九十]百多)$/.test(previous)) return "length";
      break;
    case "节": case "節":
      if (quantity.test(previous) && /^(?:[课課]|[车車]厢|[车車]廂|[电電]池|[数數][学學]|英[语語]|体育|體育)/.test(next)) return "count";
      break;
    case "所":
      if (quantity.test(previous) && /^(?:[学學]校|大学|大學|小[学學]|中[学學]|[医醫]院|[学學]院|高中|幼[儿兒][园園])/.test(next)) return "count";
      break;
    case "及":
      if (/^[得不]$/.test(previous) && /^[来來赶趕]$/.test(tokens[index - 2]?.origin ?? "")) return "time";
      break;
    case "上台": case "上臺":
      if (previous === "一" && /^(?:就|便)$/.test(next)) return "stage";
      if (/^(?:[领領][奖獎]|表演|演[讲講]|唱歌|[说說]|[讲講]|跳舞|[发發]言)/.test(next)
          || /^(?:[个個]|[请請]|[轮輪]到|[选選]手|同[学學]|[来來][宾賓])$/.test(previous)) return "stage";
      break;
    case "快":
      if (/^(?:要|到|完|下雨|[开開]始|[结結]束|睡[着著]|[迟遲]到|[撑撐]|[饿餓气氣笑累]死|[没沒]|[过過]期|[满滿]|[赢贏]|[输輸]|黑|亮|空|破|[关關][门門])/.test(next)
          && /了/.test(tokens.slice(index + 1, index + 7).map(t => t.origin).join(""))) return "almost";
      break;
    case "住":
      if (potentialResult(/^[得不]$/.test(previous) ? tokens[index - 2]?.origin ?? "" : previous, word)) return "hold";
      break;
    case "起":
      if (quantity.test(previous) && /^(?:事故|案件|案子|[车車][祸禍]|火[灾災])$/.test(next)) return "count";
      if (/^[得不]$/.test(previous) && /^[买買付用养養花赔賠租]$/.test(tokens[index - 2]?.origin ?? "")) return "afford";
      break;
    case "特别": case "特別":
      if (/^a/.test(tokens[index + 1]?.part ?? "") || /^(?:好|香|大|小|快|慢|多|少|喜欢|喜歡|想|怕|难|難|累|忙|漂亮|[开開]心|有意思)/.test(next)) return "very";
      break;
    case "消息":
      if (/^(?:回|[发發]|收到|收|看|看[见見]|[条條]|微信|私信|撤回|[读讀]|[删刪]除|未[读讀])$/.test(previous)) return "message";
      if (/^(?:回|[发發]|收|[删刪]|看|[读讀])(?:[完了过過]|一?[个個]|[我你他她]的?)$/.test((tokens[index - 2]?.origin ?? "") + previous)) return "message";
      break;
    case "一直":
      if (/^(?:往|向|朝|直走|走|[开開]到|[开開]下去)/.test(next)) return "straight";
      break;
    case "配置":
      if (/^(?:吃|[电電][脑腦]|最低|推荐|推薦|硬件|硬體|[这這]套|机器|機器)$/.test(previous)
          || /^(?:不[够夠]|要求|太低|太高|[够夠]用|很高|很低)/.test(next)) return "specs";
      break;
    // 睡觉 can split around a classifier, an adjective or a duration.
    // Keep 觉得 and 觉察 on the "feel/notice" reading, even after 没睡.
    case "觉": case "覺": {
      if (/^(?:得|察|悟)/.test(next)) break;
      const left = tokens.slice(Math.max(0, index - 8), index).map(t => t.origin).join("");
      const right = tokens.slice(index + 1, index + 5).map(t => t.origin).join("");
      const duration = /[一两兩三四五六七八九十半\d]+[个個]?(?:小[时時]|[钟鐘][头頭])的?$/;
      const afterSleep = /[睡补補](?:了|[过過]|[得不][着著]|不成|不[够夠])?(?:一?[个個]|一)?(?:好|午|[懒懶]|安[稳穩])?$/;
      if (afterSleep.test(left.replace(duration, "")) || previous === "一" && /^醒/.test(next)
          || /^(?:都|也)?(?:[没沒]有?|不|还没|還沒)?睡/.test(right)) return "sleep";
      break;
    }
    case "睡着": case "睡著":
      if (next === "呢" || /^睡[着著]$/.test(previous) || /^睡[着著]$/.test(next)) return "ongoing";
      break;
    case "困": case "睏":
      if (/^(?:很|好|太|有[点點]|真|特别|特別|犯|又|不|更|挺|都)$/.test(previous)
          || /^(?:了|死|得|成|到)$/.test(next) && !/^(?:被|围|圍|受)$/.test(previous)) return "sleepy";
      break;
    case "根本":
      if (/^(?:就|不|没|沒|没有|沒有|无|無)/.test(next)) return "emphatic";
      break;
    case "干嘛": case "幹嘛": case "干吗": case "幹嗎":
      if (previous === "在" || previous === "正在") return "doing";
      break;
    case "楼": case "樓":
      if (/^(?:[栋棟]|幢|座|一[栋棟幢座])$/.test(previous)) return "building";
      break;
    case "单": case "單":
      // 快递单 is a slip of paper, and 单种 a single kind.
      if (/(?:款|快[递遞]|[账賬菜名订訂清传傳保罚罰提货貨运運报報]|申[请請]|[价價]目|成[绩績]|[购購]物|外[卖賣]|化[验驗]|[检檢][验驗]|[体體][检檢])$/.test(previous)
          && !/^(?:[独獨]|[纯純]|身|人|[个個])/.test(next)) return "form";
      break;
    case "起来": case "起來":
      if (starting.test(previous === "了" ? tokens[index - 2]?.origin ?? "" : previous)) return "start";
      // 好起来 begins to be so, and 挂起来 is up. Somebody gets up by himself.
      if (/^a/.test(tokens[index - (previous === "了" ? 2 : 1)]?.part ?? "")) return "start";
      if (/^v/.test(tokens[index - 1]?.part ?? "") && !/^(?:[想要能会會]|可以|必[须須]|[应應][该該])$/.test(previous)
          || /^[挂掛包摺折写寫记記学學抬撿捡收藏关關锁鎖绑綁捆连連加合拼堆叠疊卷捲抱举舉穿戴存养養做说說看听聽吃用]$/.test(previous)
          || /^[得不]$/.test(previous) && /^(?:v|$)/.test(tokens[index - 2]?.part ?? "")) return "up";
      break;
    case "教":
      if (/^(?:什[么麼]|哪[个個]|信)$/.test(previous) && !teaching.test(next)) return "faith";
      break;
    case "弹": case "彈":
      if (/^(?:[钢鋼]琴|琴|吉他|结他|[乐樂]器|琵琶|古筝|古箏|曲子)$/.test(next)) return "play";
      if (/^(?:回[来來去]?|起[来來]?|[开開])$/.test(next)) return "bounce";
      break;
    case "炸":
      if (/^(?:[鸡雞][翅腿排]?|[鱼魚]|虾|蝦|[猪豬]排|排骨|丸子|薯[条條片]|豆腐|油[条條]|[茄饺餃]子|花生米?)$/.test(next)
          || /^(?:油|油锅|油鍋)$/.test(previous)) return "fry";
      break;
    case "请": case "請": {
      const tail = tokens.slice(index + 1, index + 7).map(t => t.origin).join("");
      if (/^(?:了|[过過]|到)?(?:[个個]|[一两兩几幾三四五六七八九十半\d]+[个個]?(?:天|周|週|月|星期))?[病事年婚产產]?假/.test(tail)) return "leave";
      break;
    }
    case "假":
      if (previous === "到" && /^[请請休]$/.test(tokens[index - 2]?.origin ?? "")) return "leave";
      if (/^[个個]$/.test(previous) && /[请請休放](?:了|[过過])?一?$/.test(tokens.slice(Math.max(0, index - 4), index - 1).map(t => t.origin).join(""))) return "leave";
      if (/^(?:天|半天|周|週|星期|个月|個月|[请請]|休|放|准|批|[寒暑年病事婚产產])$/.test(previous)
          || previous === "月" && /^[个個]$/.test(tokens[index - 2]?.origin ?? "")) return "leave";
      break;
    case "片": case "格": case "组": case "組": case "样": case "樣": case "科":
      if (quantity.test(previous)) return "count";
      break;
    case "发": case "發":
      if (quantity.test(previous) && /^(?:子[弹彈]|炮[弹彈]|[导導][弹彈]|[弹彈][药藥])$/.test(next)) return "round";
      break;
    case "行":
      if (/^[零一二三四五六七八九十两兩几幾\d]+$/.test(previous) && !/^[吗嗎吧啊呀了不]$/.test(next)) return "line";
      break;
    case "名":
      if (quantity.test(previous)) {
        const before = tokens[index - 2]?.origin ?? "";
        if (before === "第" || /^[二三四五六七八九]十$/.test(before) && tokens[index - 3]?.origin === "第") return "rank";
        return "count";
      }
      break;
    case "花": {
      if (next === "得" && /^(?:值|好|[划劃]算|多|少|快|慢)/.test(tokens[index + 2]?.origin ?? "")) return "spend";
      const tail = tokens.slice(index + 1, index + 6).map(t => t.origin).join("");
      if (/^(?:了|[过過]|掉|[费費])?(?:多久|多少|多[长長][时時][间間]|[时時][间間]|[钱錢]|心思|功夫|力[气氣]|工夫|(?:[好大]?几|幾|[一二两兩三四五六七八九十百千万萬半\d]+)(?:[个個]?(?:小[时時]|月)|分[钟鐘]|[块塊]|天|年|[美日]?元|[万萬]|[秒刀]))/.test(tail)) return "spend";
      break;
    }
    case "才能":
      if (/^(?:时候|時候|[天年]|[小分][时時钟鐘]|怎[么麼]|怎[样樣]|[这這那][样樣]|做|[点點]|[时時]|[后後]|[几幾][点點])$/.test(previous)
          || /^(?:[来來]|去|走|[买買]|[开開]|[见見]|[赢贏]|[让讓]|做到|知道|明白|看|玩|吃|睡|拿|等|到|[还還]|[换換]|打|用|完成)/.test(next)) return "can";
      break;
    case "才":
      if (/^[这這那]$/.test(previous) && /^(?:是|[对對])$/.test(next)) return "really";
      if (quantity.test(next) || /^(?:[一两兩几幾]|[这這那][么麼][点點]|[刚剛])/.test(next)) return "only";
      if (/^(?:遍|次|[年天]|[小分][时時钟鐘]|半天|好久|很久)$/.test(previous)) return "finally";
      if (next && (/^v/.test(tokens[index + 1]?.part ?? "") || /^(?:能|[会會]|[来來]|到|知道|明白|懂|走|是|[对對]|[刚剛]|[发發][现現]|[够夠]|好|行|有|真|最)/.test(next)
          || /^[adz]/.test(tokens[index + 1]?.part ?? "") || /^[\p{Script=Han}]/u.test(next) && !/^(?:有|[无無]|[没沒]有?|[怜憐惜爱愛奇英文口多的]|的|[华華]|[气氣])$/.test(previous) && !/^(?:的|[气氣]|[华華]|子|女)$/.test(next))) return "then";
      break;
    case "班":
      if (/^(?:高[一二三]|初[一二三]|[一二三四五六七八九十]年[级級]?|年[级級]|年)$/.test(tokens[index - 2]?.origin ?? "") && number.test(previous)
          || pronoun.test(previous) && /^(?:同[学學]|[导導][师師]|老[师師]|[学學]生|[级級]|班[长長]|有)/.test(next)) return "class";
      if (number.test(previous) && /^(?:[飞飛][机機]|航班|[车車]|火[车車]|公交|巴士|地[铁鐵])/.test(next)) return "count";
      break;
    case "很少":
      if (!next || /^[\p{P}\s]|^(?:[了的]|人|[车車]|[时時][间間]|[东東]西|机会|機會)/u.test(next)) return "few";
      break;
    case "戏":
    case "戲":
      if (previous === "出") return "play";
      break;
    case "刚":
    case "剛":
      if (/^(?:才|好|到|[来來]|走|回|[刚剛]|[听聽]|[说說]|看|吃|上|下|[买買]|[开開]|[结結]束|醒|[进進]|起|想|[发發]|[学學]|[离離][开開]|[认認][识識])/.test(next) || /^v/.test(tokens[index + 1]?.part ?? "")) return "recent";
      break;
    case "出":
      if (/^(?:整|一|[这這那]|每|看|[演唱])$/.test(previous) && /^[戏戲]$/.test(next)) return "count";
      break;
    case "早点":
    case "早點":
      if (/^(?:来|來|去|回|走|到|[说說]|睡|起|出[发發]|下班|上班|[动動]身|吃|休息|睡[觉覺])/.test(next)
          && !/^(?:吃|做|[买買]|有|[卖賣])$/.test(previous)) return "earlier";
      break;
    case "一刻":
      if (/^[点點]$/.test(previous) || /^一[点點]$/.test(previous)) return "quarter";
      break;
    case "一通":
      if (/^(?:[电電][话話]|[来來][电電]|[语語]音|通[话話])/.test(next)) return "call";
      break;
    case "多":
      if (/[十百千万萬亿億]$/.test(previous)) return "over";
      if (/^[大远遠深重高宽寬快慢晚贵貴早厚长長冷热熱]$/.test(next)
          && !/^(?:很|太|好|真|更|这|那|[这這那][么麼]|[零一二两兩三四五六七八九十百千万萬\d]+)$/.test(previous)) return "degree";
      break;
    case "多少":
      if (/^(?:有[点點]|有些|[会會]|也|能|[总總]|[还還]是)$/.test(next)) return "somewhat";
      if (!/^(?:的|[没沒]|不|[无無][论論])$/.test(previous) &&
          (/^[?？]/.test(next) || classifier.test(next) || /^(?:年|月|天|[岁歲级級]|人|水|米|斤|公斤|公里|[时時][间間]|次|票|[钱錢]|[个個]|分|[点點]|秒|抽|字|遍)$/.test(next)
            || /^(?:有|是|剩|剩下|[还還]有|要|花|[买買卖賣]|[给給]|[赚賺]|[带帶]|[付收]|用|[问問])$/.test(previous))) return "amount";
      break;
    case "离": case "離":
      if (/[离離].{1,8}(?:[远遠近]|公里|[千百]米|分[钟鐘])/.test(clause(tokens, index))) return "distance";
      break;
    case "开": case "開":
      if (/^(?:空[调調]|[灯燈]|[电電][视視脑腦]|音[响響]|[麦麥]|[风風]扇)/.test(next)) return "on";
      if (/^直播/.test(next)) return "start";
      if (/^(?:一?[个個])?玩笑/.test(next + after)) return "joke";
      if (next === "得" && /^(?:多|很|太|真|有[点點])?[快慢]/.test((tokens[index + 2]?.origin ?? "") + (tokens[index + 3]?.origin ?? ""))) return "drive";
      break;
    case "几号": case "幾號":
      if (/^(?:穿|戴)$/.test(previous) || /^(?:鞋|衣服|戒指|手套|尺[码碼])/.test(next)) return "size";
      if (numberedItem.test(next)
          || /^(?:坐|搭|排到|叫到|抽到|住在?|分到)$/.test(previous)) return "number";
      break;
    case "周": case "週":
      if (quantity.test(previous) || /^(?:[几幾]|[一二三四五六日天]|末)$/.test(next)) return "week";
      break;
    case "线": case "線":
      if (/[号號]$/.test(previous) || /^地[铁鐵]$/.test(previous)) return "route";
      break;
    case "路":
      if (routeNumber.test(previous) && /^[车車]/.test(next)) return "route";
      break;
    case "车": case "車":
      if (previous === "路" && routeNumber.test(tokens[index - 2]?.origin ?? "")) return "bus";
      break;
    case "号": case "號":
      if (routeNumber.test(previous) && !numberedItem.test(next) &&
          (/(?:月|今天|明天|昨天|生日)(?:[一二三四五六七八九十\d０-９]+)?[号號]/.test(clause(tokens, index))
           || /^(?:[见見]|[开開]始|放假|[结結]束|截止|出[发發]|回[来來]|[开開][学學])/.test(next))) return "date";
      break;
    case "几":
    case "幾":
      if (next === "度" && !/^(?:好|降[低了]?|升[高了]?|高|低|差|再|上升|下降|[这這那])$/.test(previous)
          && !/^(?:[获獲][奖獎]|[发發][烧燒]|入[选選])/.test(after)) return "howMany";
      if (/^[点點]/.test(next)) return "whatTime";
      if (/(?:周|週|星期|[礼禮]拜)$/.test(previous)) return "weekday";
      if (/^(?:月份?|日)$/.test(next) && !/^(?:前|好|近|最近|[过過]|[这這那]|[还還]有|有|再)$/.test(previous)) return "which";
      if (next === "路" && /^[车車]/.test(after)) return "which";
      if (/^[岁歲]$/.test(next) && (/^[?？]/.test(tokens[index + 2]?.origin ?? "")
          || !/^(?:才|[这這那]|十|大|小|好|前|[过過])$/.test(previous)
            && !(pronoun.test(previous) && /^[大小]$/.test(tokens[index - 2]?.origin ?? "")))) return "howMany";
      if (classifier.test(next) || /^(?:[个個人天米次本年]|公里|公斤|小[时時]|分[钟鐘])$/.test(next)) {
        // A question in the next clause does not make 几 in 买了几本书 a question.
        const tail = tokens.slice(index + 1, index + 7).map(t => t.origin).join("");
        if (!/^(?:前|好|十|[这這那]|[过過]|再)$/.test(previous)
            && (/^[^，。！、；,.!;?？]*[?？]/.test(tail) || /^(?:[几幾]?位|[个個]?人)(?:啊|呢|呀)?$/.test(tail)
              && (/^(?:[你您咱][们們]?|一共|总共|總共|[请請][问問])$/.test(previous) || !previous))) return "howMany";
      }
      break;
    case "长":
    case "長":
      if (next === "多" && /^[高大]$/.test(tokens[index + 2]?.origin ?? "")) return "grow";
      if (next === "得" && /^(?:很|挺|好|真|太|特[别別]|有[点點])?(?:[帅帥]|漂亮|好看|像|一[样樣]|可[爱愛]|丑|醜|[难難]看|好像|相似)/.test((tokens[index + 2]?.origin ?? "") + (tokens[index + 3]?.origin ?? ""))) return "look";
      // The reading has settled it: cháng is long, and zhǎng grows, looks like something or heads a place.
      if (/^ch/.test(tokens[index].pinyin ?? "")) return "long";
      if (/^(?:[什甚][么麼]|[什甚][么麼][样樣]|啥|啥[样樣]|[像相]|[这這那][样樣])$/.test(next) && !/^(?:很|太|有[点點]|更|好|多|挺|最|超|比[较較])$/.test(previous)) return "look";
      if (/^zh/.test(tokens[index].pinyin ?? "") && !heads.test(previous)) return "grow";
      if (/^(得|高|大|胖|出来|出來|着|著)$/.test(next)) return "grow";
      // 不长刺 and 好长胡子 are about growing.
      if (/^(很|太|有点|有點|更|好|多|挺|这么|這麼|那麼|那么|不|最|超|比较|比較)$/.test(previous)
          && !/^(?:刺|胡子|[鬍胡][须鬚]|毛|草|痘|角|牙|[叶葉]|翅膀|尾巴|[虫蟲]|霉|肉|在|[什甚][么麼])/.test(next)) return "long";
      if (/^(?:名字|[头頭][发髮]|裙子|[裤褲]子|袖子|路|[队隊]伍|[时時][间間])$/.test(previous) && /^(?:[吗嗎]|不|了|[点點]|一些)$/.test(next)) return "long";
      break;
    case "信":
      if (/^(?:什[么麼]|哪[个個])$/.test(next) && tokens[index + 2]?.origin === "教") return "faith";
      if (pronoun.test(next) || /^(?:不|别|別|真|敢|[没沒]|[还還]|都|肯定|[会會])$/.test(previous)
          || next === "不" && tokens[index + 2]?.origin === "信") return "believe";
      break;
    case "对":
    case "對":
      if (pronoun.test(next) && /^(?:[说說讲講喊笑点點挥揮动動做发發眨]|[很真太]?(?:好|[坏壞]|凶|大方|温柔|溫柔|冷淡|友善))/.test(after)) return "toward";
      if (pronoun.test(next)) return "for";
      if (next && !/[\p{P}\s]/u.test(next) && /^[来來][说說]$/.test(tokens[index + 2]?.origin ?? "")) return "for";
      break;
    case "一点":
    case "一點":
      // 早一点起床 is a bit earlier.
      if (!/^[早晚快慢多少]$/.test(previous) && (timeOfDay.test(previous) || afterHour.test(next))) return "clock";
      break;
    case "分":
      if (number.test(previous) && (/[点點]$|^差$/.test(tokens[index - 2]?.origin ?? "")
          || /^[二三四五]十$/.test(tokens[index - 2]?.origin ?? "") && /[点點]$/.test(tokens[index - 3]?.origin ?? ""))) return "minute";
      break;
    case "月":
      if (number.test(previous) || /^(?:哪|每|上|下|[几幾这這那])?[个個]$/.test(previous)) return "month";
      break;
    case "底": case "初":
      if (/^(?:[上下这這哪][个個]月|本月|今年|去年|明年)$/.test(previous)) return "calendar";
      break;
    case "生":
      if (next === "的" && (previous === "天" && tokens[index - 2]?.origin === "哪" ||
          previous === "年" && /^(?:哪|[几幾]{2}|[零〇一二三四五六七八九\d０-９]+)$/.test(tokens[index - 2]?.origin ?? ""))) return "born";
      break;
    case "原来": case "原來":
      // 原来的样子 is the original look, and 原来是你 finding out.
      if (next === "的") return "original";
      break;
    case "拍": {
      if (/^[了一]?拍?(?:一下|[我你他她它]?的?(?:肩|背|头|頭|桌|手(?!机|機)|脸|臉|腿|屁股|胸))/.test(tokens.slice(index + 1, index + 5).map(token => token.origin).join(""))) return "pat";
      const tail = tokens.slice(index + 1, index + 6).map(token => token.origin).join("");
      if (/^(?:了|[过過]|完|好|一下)?(?:[一两兩几幾三四五六七八九十\d]*[个個部张張段条條])?(?:照[片相]|合影|相片|[视視][频頻]|影片|[电電]影|短片|[电電][视視][剧劇]|[纪紀][录錄]片|[广廣]告|片子)/.test(tail)
          || /^(?:的|完|好|[过過]的)/.test(tail) && /(?:照片|相片|影片|电影|電影|[视視][频頻]|[镜鏡][头頭])/.test(clause(tokens, index))) return "shoot";
      break;
    }
    case "家":
      if (quantity.test(previous) && business.test(next)) return "count";
      break;
    case "一家":
      if (business.test(next)) return "count";
      break;
    case "对面":
    case "對面":
      if (/(?:[团團][灭滅战戰]|推塔|打野|[这這那]局|[对對][线線]|[击擊][杀殺]|[抢搶][龙龍]|[队隊]友|法[师師]|射手|[连連]招|[开開]大招)/.test(clause(tokens, index))) return "enemy";
      break;
    case "上路":
      if (/(?:中路|下路|[这這那]局|打野|[对對][线線]|推塔|兵[线線]|[对對]面上路)/.test(clause(tokens, index))) return "lane";
      break;
    case "中路":
      if (/(?:上路|下路|[这這那]局|打野|[对對][线線]|推塔|兵[线線]|[对對]面中路)/.test(clause(tokens, index))) return "lane";
      break;
    case "一块":
    case "一塊":
      if (/^[钱錢]/.test(next) || hasChange(next, after)) return "price";
      if (/^(?:去|[来來]|走|玩|吃|喝|回|看|坐|聊|住|做|[学學]|工作|出[发發])/.test(next)) return "together";
      break;
    case "一块儿":
    case "一塊兒":
      if (/^(?:蛋糕|巧克力|肉|[饼餅][干乾]|肥皂|[东東]西|[面麵]包|[石木][头頭]|糖|布|[牛羊]肉|豆腐|西瓜)/.test(next)) return "piece";
      break;
    case "来":
    case "來":
      if (/^(?:一|再|多)?[碗杯瓶份壶壺盘盤罐]$/.test(next)
          || next === "一" && /^[碗杯瓶份壶壺盘盤罐]$/.test(tokens[index + 2]?.origin ?? "")) return "order";
      break;
    case "刀":
      // Streamers quote amounts in dollars. Preserve the weapon in 砍了两刀.
      if (quantity.test(previous) && /(?:打[赏賞]|捐|刷|[赞贊]助|小[费費]|[赏賞]金|[礼禮]物|美元|[美加]刀|[这這]笔|付款)/.test(clause(tokens, index))) return "dollar";
      break;
    case "上": case "下": {
      if (/^(?:[周週][一二三四五六日天末]|星期[一二三四五六日天])$/.test(next)) return "order";
      if (word === "上" && /^(?:[墙牆牀床手脸臉山车車树樹桌门門纸紙路地]|桌子|[书書][架桌]|草地|窗[台臺])$/.test(previous)) return "on";
      const unit = next === "一" ? after : next.startsWith("一") ? next.slice(1) : "";
      if (/^(?:集|季|期|局|把|[轮輪]|[场場]|站|位|[页頁]|章|回|次|[关關]|[节節]|部|句|步|首|[条條])$/.test(unit)
          && !/^(?:[写寫]|留|放|拿|穿|戴|加|[带帶]|[记記]|[画畫]|吃|摘|装|裝|[砍脱脫取贴貼]|[说說]|[签簽]|[关關])$/.test(previous)) return "order";
      break;
    }
    case "坐":
      if (/^(?:地[铁鐵]|[飞飛][机機]|火[车車]|公[车車]|公交|[车車]|船|巴士|高[铁鐵])/.test(next)) return "ride";
      if (routeNumber.test(next) && /^(?:[号號][线線]|路[车車])/.test(after + (tokens[index + 3]?.origin ?? "")) ||
          /^[几幾][号號]$/.test(next) && /^[线線]$/.test(after)) return "ride";
      break;
    case "倒":
      if (/^(?:杯|水|茶|酒|牛奶|一杯)/.test(next)
          || /^(?:[点點]|一|[两兩])$/.test(next) && /^(水|茶|酒|牛奶|咖啡|果汁|杯|瓶)$/.test(tokens[index + 2]?.origin ?? "")) return "pour";
      break;
    case "关":
    case "關":
      if (/^(?:[灯燈]|窗|[门門]|[电電][脑腦]|[电電][视視]|空[调調])/.test(next)) return "close";
      if (number.test(previous) && !/^(?:[联聯]|[系係]|注)/.test(next)) return "stage";
      break;
    case "准":
    case "準":
      if (/^(?:不|没|沒|[谁誰])$/.test(previous) && /^(?:[动動]|去|[说說]|走|碰|看|拿|玩|抽|[进進]|出|吃|喝|[开開])/.test(next)) return "permit";
      break;
    case "交":
      if (/[交缴繳][钱錢费費]|(?:房租|押金|[费費]|[罚罰]款).{0,6}交|交.{0,6}(?:房租|押金|[费費]|[罚罰]款)/.test(clause(tokens, index))) return "pay";
      break;
    case "调":
    case "調":
      if (/^(?:[职職]|走|[动動]|[来來]|去|任)/.test(next)) return "move";
      break;
    case "半天":
      if (/^(?:等|[说說]|想|[讲講]|看|[读讀]|找|弄|搞|忙|聊|了)$/.test(previous)) return "long";
      break;
    case "面":
      if (/^(?:碗|吃|煮|[汤湯]|炒)$/.test(previous)) return "noodles";
      break;
    case "重":
      if (/^(?:太|很|挺|好|有[点點]|真|真是|不|超|多)$/.test(previous)) return "heavy";
      break;
    case "棒":
      if (/^(?:太|很|挺|好|真|真是|超|最)$/.test(previous)) return "great";
      break;
    case "点":
    case "點":
      if (previous === "切" && cutFood.test(next)) return "some";
      if (hour.test(previous) && /^[一三]$/.test(next) && tokens[index + 2]?.origin === "刻") return "clock";
      if (clockUse(previous, next, tokens[index - 2]?.origin ?? "")
          || (hour.test(previous) && number.test(next) && (tokens[index + 2]?.origin === "分"
            || /^[二三四五]十$/.test(next) && number.test(tokens[index + 2]?.origin ?? "") && tokens[index + 3]?.origin === "分"))) return "clock";
      if (/^(?:倒|喝|吃|想|加|拿|留|找|[买買]|放|[来來]|[带帶]|[给給])$/.test(previous)
          && smallAmount.test(next)) return "some";
      if (/^(?:大|小|高|低|[轻輕]|重|早|晚|慢|近|[远遠]|少|省|便宜|快|多|好|[开開]心|多吃|少吃|吃|喝|[买買]|休息)$/.test(previous)
          && (!next || /^[\p{P}\s]|^(?:[儿兒]|吧|[吗嗎]|啊|呀|才|就|再|好|行|可以)/u.test(next))) return "some";
      if (/^(?:出|做出|整出|搞出|拿出)$/.test(previous) && /^(?:成[绩績]|[动動][静靜]|事|力|[钱錢]|[问問][题題]|意外|[东東]西)/.test(next)) return "some";
      if (/^[占佔]$/.test(previous) && /^(?:空[间間]|[时時][间間]|地方|[位座]置|便宜)/.test(next)) return "some";
      break;
    case "招":
      if (number.test(previous) || /^(?:出|[绝絕]|一套)$/.test(previous)) return "move";
      break;
    case "拿下": {
      const text = clause(tokens, index);
      if (/拿下[來来去]|拿下了?(?:帽子|眼[镜鏡]|耳[机機]|海[报報])/.test(text)) break;
      if (/[比联聯决決大热熱预預][赛賽]|[胜勝]利|冠[军軍]|[赛賽][点點]|首[杀殺]|[赢贏]|[这這那一两兩三四五六七八九十]局|[满滿]三命/.test(text)
          || /[零一二三四五六七八九0-9]比[零一二三四五六七八九0-9]/.test(text)) return "win";
      break;
    }
    case "出货":
    case "出貨":
    case "保底":
      if (/抽卡|卡池|[单單]抽|[十百][连連]|[几幾少零一二三四五六七八九十百0-9]抽|SSR|稀有角色/i.test(clause(tokens, index))) {
        return word === "保底" ? "pity" : "pull";
      }
      break;
    case "联动":
    case "聯動":
      if (/直播|主播|[游遊][戏戲]|手[游遊]|[动動]漫|角色|皮[肤膚]|[开開]播|限定|卡池|[联聯][动動](?:款|企[划劃])/.test(clause(tokens, index))) return "collab";
      break;
    case "传送":
    case "傳送":
      if (/[游遊][戏戲]|回城|地[图圖]|[传傳]送[门門阵陣点點]|重生[点點]|下界|主城/.test(clause(tokens, index))) return "teleport";
      break;
    case "拉人":
      if (/倒地|[击擊]倒|倒了|[队隊]友倒|掩[护護]|封[烟煙]|[复復]活/.test(clause(tokens, index))) return "revive";
      break;
    case "拆包":
      if (/爆破|下包|包[点點]|[残殘]局|掩[护護]|封[烟煙]|架[枪槍]|防守方/.test(clause(tokens, index))) return "defuse";
      break;
    case "角色":
      if (/扮演|[担擔]任|[充担擔][当當]|家庭|[团團][队隊]中|重要的?角色/.test(clause(tokens, index))) return "role";
      break;
    case "法师":
    case "法師":
      if (/[游遊][戏戲]|中路|[这這那]局|[玩选選]法[师師]|[伤傷]害|技能|大招|[装裝][备備]|英雄|魔法/.test(clause(tokens, index))) return "mage";
      break;
    case "空前":
      if (/^(?:空[上下后後N]|接|[发發]|[个個]|出|用)$/.test(previous)
          || /^(?:第[一二三]段|接|打中|落地|打空)/.test(tokens.slice(index + 1, index + 4).map(t => t.origin).join(""))) return "forwardAir";
      break;
    case "后摇":
    case "後搖":
      if (/(?:[这這]招|招式|技能|攻[击擊]|打空|前[摇搖]|[后後][摇搖](?:太|很|好|真)?[长長短]|取消[后後][摇搖])/.test(clause(tokens, index))) return "recovery";
      break;
    case "通关":
    case "通關": {
      const text = clause(tokens, index);
      if (/(海[关關]|口岸|[边邊]境|旅客|出境|入境|[护護]照|机[场場]|機場|[货貨]物|申[报報]|[报報][关關])/.test(text)) return "customs";
      if (/([游遊][戏戲]|[关關]卡|打[赢贏]|[难難]度|全[关關]|速通|打了|[玩打].*通[关關]|[这這][关關]|存[档檔]|[单單]人)/.test(text)) return "game";
      break;
    }
    case "开播":
    case "開播": {
      const text = clause(tokens, index);
      if (/(播[种種]|[农農]田|小[麦麥]|[种種]子|玉米|水稻|春耕|作物)/.test(text)) return "sow";
      if (/(新[剧劇]|[电電][视視][剧劇]|[节節]目|[动動]漫|新番|[连連][续續][剧劇]|首集)/.test(text)) return "air";
      break;
    }
    case "人机":
    case "人機":
      if (/^(交互|介面|界面|工程|互[动動]|[协協]作)/.test(next)) return "interface";
      break;
    case "粉丝":
    case "粉絲": {
      const before = (tokens[index - 2]?.origin ?? "") + previous;
      if (/(?:蒜蓉|[煮炒蒸拌烫燙吃]|火[锅鍋]|[汤湯]|[绿綠]豆|扇[贝貝]|[鸭鴨]血|[碗盘盤碟])$/.test(before)
          || /^(?:[汤湯煲]|蒸扇[贝貝])/.test(next)) return "food";
      break;
    }
    case "上头":
    case "上頭":
      if (/^(太|好|有点|有點|特别|特別|真|很|越[来來]越|容易)$/.test(previous)
          && /([游遊][戏戲]|[剧劇]|[听聽]|[这這]歌|[这這]首|[这這]局|玩|追|刷)/.test(clause(tokens, index))) return "hooked";
      if (/^(?:[别別]|打|一|容易)$/.test(previous) && /^(?:了|就|啊|[，。！？,.!?]|$)/.test(next)) return "carriedAway";
      break;
    case "萌":
      if (/^(?:很|超|特[别別]|太|真|好|挺|更|最|有[点點]|可[爱愛]|反差|[卖賣])$/.test(previous)
          || /^(?:[这這那][么麼]|辣[么麼])$/.test(previous)) return "cute";
      break;
    case "切片": {
      const context = clause(tokens, index);
      if (/(?:土豆|[马馬][铃鈴]薯|[黄黃]瓜|水果|肉|姜|薑|[面麵]包|洋[葱蔥]|[萝蘿][卜蔔])/.test(context)) break;
      if (/(?:直播|主播|[视視][频頻]|影片|[这這]段|回放|剪[辑輯]|播客|[频頻]道|[发發]布)/.test(context)) return "clip";
      break;
    }
    case "厉害": case "厲害":
      if (/^(?:得|疼|雨|病|痛|咳|喘|[闹鬧])$/.test(previous)) return "intense";
      break;
    case "弹幕":
    case "彈幕": {
      if (/[躲避][开開]?$/.test(previous) || /^[游遊][戏戲]/.test(next)) return "barrage";
      if (/^(?:看|[发發]|刷|[读讀]|念)$/.test(previous) || /^(?:[里裡裏区區]|[说說]|[问問])/.test(next)) return "comments";
      const nearby = clause(tokens, index);
      if (/(炮火|火力|子[弹彈]|[枪槍]林|[射扫掃][击擊]|[导導][弹彈]|[躲避][开開]?[弹彈]幕|[弹彈]幕[游遊][戏戲])/.test(nearby)) return "barrage";
      if (/(直播|主播|[观觀][众眾]|粉[丝絲]|[视視][频頻]|留言|刷|[发發]|评论|評論|聊天|[开開][关關]|屏幕|[弹彈]幕[里裡裏区區上都在说說问問友打]|[看读讀念条條][弹彈]幕)/.test(nearby)) return "comments";
      break;
    }
    case "卡":
      if (/^手[机機]$/.test(previous) && /^(了|住|死|得|[顿頓]|不)/.test(next)) return "lag";
      if (previous === "不" && tokens[index - 2]?.origin === "卡") return "lag";
      if (/[张張]$/.test(previous) || /^(刷|信用|[银銀]行|[办辦])$/.test(previous)) return "card";
      if (/^(太|好|真|有点|有點|特别|特別|很|贼|賊|巨|一直)$/.test(previous) &&
          (!next || /^[\p{P}\s]|^(了|啊|呀|得|死|顿|頓|爆)/u.test(next))) return "lag";
      break;
    case "前台":
    case "前臺":
      if (/酒店|[宾賓饭飯]店|[宾賓][馆館]|公司|入住|[办辦]理|[问問]|[领領]取|取件|接待|[退訂订]房|登[记記]|房卡/.test(clause(tokens, index))) return "reception";
      break;
    case "扣":
      if (/扣[零一二两兩三四五六七八九十百千万萬\d]*[钱錢分款费費元块塊]/.test(clause(tokens, index))) return "deduct";
      break;
    case "麦":
    case "麥":
      if (/^(开|開|关|關|闭|閉|静音|靜音|连|連|试|試|抢|搶)$/.test(previous)) return "mic";
      break;
    case "局":
      if (number.test(previous)) return "round";
      break;
    case "轮": case "輪":
      if ((number.test(previous) || /^(?:好[几幾]|每|整|上|下|首|前|[这這那])$/.test(previous)) && !/^[车車胎]/.test(next)) return "round";
      break;
    case "战": case "戰":
      if (number.test(previous) && /^(?:全[胜勝败敗]|[一二三四五六七八九十两兩\d]+[胜勝败敗])/.test(next + after)) return "match";
      break;
    case "场":
    case "場":
      if (number.test(previous) && /^(?:演出|[戏戲]|暴雪|雨|雪|[电電]影|[会會][议議]|[灾災][难難])/.test(next)) return "count";
      if (number.test(previous) && /([比决決预預][赛賽]|[赛賽]事|[对對][战戰]|[赛賽][点點]|球[赛賽]|打|[赢贏输輸]|[队隊]伍|失利|[胜勝]利)/.test(clause(tokens, index))) return "match";
      break;
    case "的":
      if (pronoun.test(previous)) return "possess";
      break;
    case "了":
      if (/^[得不]$/.test(previous) && abilityVerbs.test(tokens[index - 2]?.origin ?? "")
          && !(previous === "得" && gainContext(tokens, index - 1))) return "ability";
      if (previous === "了" && /^[得不]$/.test(tokens[index - 2]?.origin ?? "")
          && abilityVerbs.test(tokens[index - 3]?.origin ?? "")) return "change";
      if ((!next || /^[。！？，、!?,吧呢啊呀嘛哦]/.test(next))
          && /^(?:快|要|下雨|[变變]|[够夠]|冷|[热熱]|[晚迟遲]|大|多|少|好|知道|明白|可以|有|没有|沒有|不用|不去|不想)$/.test(previous)) return "change";
      break;
    case "个":
    case "個":
      if (previous === "了" && /^(?:打|吃|[买買]|拿|[问問]|找|[发發]|加|[换換]|做)$/.test(tokens[index - 2]?.origin ?? "")) return "count";
      if (tokens[index]?.part === "q" || number.test(previous) || /^(每|各|另|半|某|整|上|下|第.|[问問]|送|找|叫|想|看|有|[来來]|[给給]|[买買]|拿|吃|打|做|弄|加|留|[发發])$/.test(previous)) return "count";
      break;
    case "把":
      if (/^(?:拿|拿了|借|买|買|递|遞|换|換|找|带|帶|撑|撐|有|了|着|著)$/.test(previous) &&
          /^(?:[伞傘刀枪槍椅]|椅子|[钥鑰]匙|吉他|勺子|剪刀|刷子|扇子|梳子)$/.test(next)) return "count";
      if (number.test(previous) && /^(?:打|玩|[赢贏输輸])$/.test(tokens[index - 2]?.origin ?? "")) return "round";
      if (number.test(previous) && /^(?:再?[来來])$/.test(tokens[index - 2]?.origin ?? "")
          && (!next || /^[\p{P}\s吧吗嗎就再]/u.test(next))) return "round";
      if (tokens[index]?.part === "m" || tokens[index]?.part === "q" || number.test(previous)) return "count";
      break;
    case "被":
      if (/[棉床毛凉涼薄厚]/.test(previous) && !pronoun.test(next)) return "quilt";
      break;
    case "没":
    case "沒":
      if (!next || /^[\p{P}\s]/u.test(next) || /^(?:人|[钱錢]|事|空|[时時][间間]|[办辦]法|[关關][系係]|意思|用|有|[机機][会會]|本事|血|[电電]|力[气氣])$/.test(next)) return "none";
      break;
    case "时": case "時":
      if (/^[零〇一二两兩三四五六七八九十\d０-９]+$/.test(previous)) return "hour";
      if (previous && !/^[\p{P}\s]/u.test(previous)) return "when";
      break;
    case "报": case "報":
      if (/^(?:了|名)?(?:[几幾一两兩三四五六七八九十]*[项項个個])?(?:比[赛賽]|[项項]目|活[动動]|[课課]|班)/.test(tokens.slice(index + 1, index + 7).map(t => t.origin).join(""))) return "enrol";
      break;
    case "呢":
      if (/^[干幹](?:[嘛吗嗎]|什[么麼])$/.test(previous) && /^(?:在|正在)$/.test(tokens[index - 2]?.origin ?? "")) return "question";
      if (/^(?:在|正在)$/.test(tokens[index - 2]?.origin ?? "")
          && /^(?:吃[饭飯]|打球|[开開][会會]|睡[觉覺]|上[课課]|上班|[学學][习習]|忙|工作|[练練]球|[点點]餐|聊天|直播|摸[鱼魚])$/.test(previous)) return "ongoing";
      if (pronoun.test(previous) || number.test(previous)) return "whatAbout";
      break;
    case "吧":
      if (/^[来來]$/.test(previous) && modalBeforeCome.test(tokens[index - 2]?.origin ?? "")) return "check";
      if (previous === "排" && /坐第?[一二三四五六七八九十]+排吧/.test(clause(tokens, index))) return "suggest";
      if (previous === "水" && /(?:喝|加|[买買]|[来來]|倒|拿|[给給]).*水吧/.test(clause(tokens, index))) return "suggest";
      if (/^(等一下|等一等|等[会會][儿兒]?|收[钱錢]|打[电電][话話]|上[车車]|休息|坐下|先走|喝水|回家|吃[饭飯]|取件|取餐|取[货貨]|取[钱錢]|十[连連]抽|下[单單]|打包|排[队隊])$/.test(previous)) return "suggest";
      if (/^[电電][话話]$/.test(previous) && /打.{0,3}[电電][话話]吧/.test(clause(tokens, index))) return "suggest";
      if (/^[？?]/.test(next) || /^(是|行|好|可以|[对對]|[会會])$/.test(previous)) return "check";
      if (/^(走|[来來]|去|吃|睡|算了|[试試][试試]|[开開]始|出[发發])$/.test(previous)) return "suggest";
      break;
    case "在":
      if (/^[干幹](?:[嘛吗嗎]|什[么麼])$/.test(next)) return "ongoing";
      if (/^(?:[摆擺][烂爛]|[摸抓][鱼魚]|[卖賣]萌|蹭[热熱]度|控[评評]|[扫掃][码碼]|[点點]餐|[闪閃]退|[练練]球)$/.test(next)) return "ongoing";
      if ((/^v/.test(tokens[index + 1]?.part ?? "") || /^[说說讲講看听聽做吃喝玩写寫读讀学學想等找睡哭笑忙唱跳跑买買修洗煮画畫]$/.test(next)) && (pronoun.test(previous) || /^(正|[还還]|一直|正在|也|都)$/.test(previous))) return "ongoing";
      break;
    case "得": return deRole(tokens, index);
    case "借钱": case "借錢":
      if (/^[给給]$/.test(next)) return "lend";
      if (/^(?:跟|向|找)$/.test(tokens[index - 2]?.origin ?? "")) return "borrow";
      break;
    case "还":
    case "還":
      // 你还回来吗 asks if someone is still coming back. In 把钥匙还回来
      // the object is being returned.
      if (/^回[来來去]$/.test(next) && pronoun.test(previous)
          && !/(?:把|[钱錢]|[书書]|[钥鑰]匙|借)/.test(clause(tokens, index))) return "still";
      if (pronoun.test(next) && (/^(?:[钱錢书書]|[钥鑰]匙)$/.test(after) ||
          /^[一二两兩三四五六七八九十百千万萬\d]+[块塊元]$/.test(after + (tokens[index + 3]?.origin ?? "")))) return "return";
      if (/^(?:[还還]?[没沒]有?|要|得|先|再|就|[该該])$/.test(previous) &&
          (!next || /^[呢吧了啊。，！？、,.!?]/.test(next)) && /[钱錢书書债債]|[钥鑰]匙|借/.test(clause(tokens, index))) return "return";
      if (/^([钱錢债債书書款貸贷]|回去|回[来來])$/.test(next)
          || /^[给給]$/.test(next) && /把.*[还還][给給]/.test(clause(tokens, index))) return "return";
      if (/^[给給]$/.test(next) && alsoForSomeone(after, tokens[index + 3]?.origin)) return "also";
      break;
    case "过":
    case "過": {
      if (/^[错錯]$/.test(previous) && beforeWrongResult.test(tokens[index - 2]?.origin ?? "")) return "experience";
      const object = guoObject(next, after + (tokens[index + 3]?.origin ?? ""));
      if (object) return /^[过過]$/.test(previous) ? "experience" : object;
      if (/^[过過]$/.test(next)) return guoObject(after, (tokens[index + 3]?.origin ?? "") + (tokens[index + 4]?.origin ?? ""));
      if ((/^(?:[几幾两兩一三四五六七八九十半])$/.test(next) && /^(?:天|年|[个個]?月|星期|周|週|分[钟鐘]|小[时時])/.test(tokens[index + 2]?.origin ?? "")
          || /^(?:不久|一[阵陣]|一[会會][儿兒]?|[几幾]天|[几幾]年)$/.test(next))
          && (!previous || /^[\p{P}\s]/u.test(previous) || /^(?:再|等|大概|估[计計]|可能|要不)$/.test(previous) || pronoun.test(previous))) return "after";
      if (/^[得着著]$/.test(next)) return "spend";
      if (previous === "坐" && next === "站") return "past";
      if (/^[得不]$/.test(previous) && /^(?:打|比|[说說]|跑|[斗鬥])$/.test(tokens[index - 2]?.origin ?? "")) return "beat";
      if (previous === "打" && phoneCall(tokens, index - 1)) return "experience";
      if (previous === "量" && homograph(tokens, index - 1)?.usage === "measure") return "experience";
      if (next === "手" && handVerb.test(previous)) return "experience";
      if (previous && /^(?:[吃喝試试看聽听說说講讲做見见来來去玩住問问用輸输贏赢骑騎提遇查讀读學学買买坐當当聊数數]|[迟遲]到|答[应應]|回答|[认認][识識]|[没沒]用)$/.test(previous)
          && !/^(?:[万萬亿億]|去|[来來]|[头頭]|[关關]|一半|[几幾]分[钟鐘]|[几幾]秒)/.test(next)) return "experience";
      // 联系过了, 没想过会赢. But 躲过一劫 and 穿过马路 get past something.
      if (previous === "回" && /^(?:[头頭神身味]|[来來])/.test(next)) break;
      if (/^v/.test(tokens[index - 1]?.part ?? "") && !/^(?:[躲穿跑走飞飛跳越渡驶駛逃掠绕繞闪閃挺熬撑撐混瞒瞞骗騙胜勝超错錯路经經翻跨爬度滑划闯闖流透难難想要会會能可吹飘飄递遞推端挤擠瞥扫掃擦拂淌漂驰馳冲衝踏踩迈邁攀滚滾溜横橫涉兜拐接抓抢搶夺奪扭背挨避游]|煎熬|可以|必[须須])$/.test(previous)
          || /^(?:想|住|上|下|演|唱|拍|画|畫|[养養]|教|修|打[开開])$/.test(previous) && !/^(?:[头頭]|去|[来來]|了[头頭])/.test(next)
          // 回过国 has been there. 回过头 turns round.
          // 爬过长城 and 游过泳 are done once. 爬过围墙 gets over it.
          || /^[爬游]$/.test(previous) && (!next || /^(?:[\p{P}\s]|[了的吗嗎吧啊呢]|泳|山|.{1,2}山|[长長]城|[楼樓]梯|[几幾一两兩三]次)/u.test(next))) return "experience";
      break;
    }
    case "着": case "著": {
      const use = zheUsage(previous, next, tokens[index - 2]?.origin ?? "", tokens[index].part);
      // Simplified 着 already defaults to the aspect particle in the pack.
      return word === "着" && use === "ongoing" ? undefined : use;
    }
    case "亲":
    case "親":
    case "亲亲":
    case "親親":
      if (pronoun.test(next) || /^(?:了|一下|一口|一[亲親]|[过過])$/.test(next)) return "kiss";
      if (/^(?:哥哥|姐姐|妹妹|弟弟|姐妹|姊妹|兄妹|兄弟|爹|[妈媽]|爸爸|女[儿兒]|[儿兒]子|[孙孫]子)$/.test(next)) return "kin";
      if (/^(?:更|最|很|真|[还還]|[这這那][么麼]|特别|特別|比[较較])$/.test(previous)) return "close";
      break;
    case "明":
      if (/^算[账賬帳]$/.test(next) && /^[亲親]兄弟$/.test(/^[，,]$/.test(previous) ? tokens[index - 2]?.origin ?? "" : previous)) return "clear";
      break;
    case "电话": case "電話":
      for (let i = index - 1; i >= 0 && index - i <= 6; i--) {
        if (phoneCall(tokens, i, index)) return "call";
      }
      break;
    case "挂": case "掛": case "接": case "回": case "讲": case "講":
      if (phoneCall(tokens, index)) return "call";
      if (word === "回" && /^(?:[了完过過]|[我你他她]的?)?(?:一?[个個条條封])?(?:消息|信息|短信|微信|[邮郵]件|信|私信|[评評][论論])/.test(tokens.slice(index + 1, index + 6).map(t => t.origin).join(""))) return "reply";
      if (/^[挂掛]$/.test(word) && /^[电電][话話]$/.test(previous) && tokens[index - 2]?.origin === "把") return "call";
      break;
    case "打":
      if (/^(?:[一二三四五六七八九几幾\d]{1,2}|[个個])折/.test(tokens.slice(index + 1, index + 4).map(t => t.origin).join(""))) return "discount";
      if (/^[来來]$/.test(next) && (/^(?:[时時]|的[时時]候|[电電][话話])/.test(tokens[index + 2]?.origin ?? "") || /^[电電][话話]$/.test(previous))) return "call";
      if (phoneCall(tokens, index)) return "call";
      if (pronoun.test(previous) && /[游遊][戏戲](?:我|你|他|她)[们們]?打了?[几幾一二两兩三四五六七八九十]+(?:天|遍|次|局|[个個]小[时時])/.test(clause(tokens, index))) return "play";
      if (/^(?:中路|上路|下路)$/.test(next) && /(?:[这這那]局|打野|[对對][线線]|推塔|兵[线線])/.test(clause(tokens, index))) return "play";
      if (/^(法[环環]|[游遊][戏戲]|[电電][竞競]|[篮籃排]球|球|[网網]球|牌|麻[将將]|排位|比[赛賽]|一[局把])/.test(next)
          || next === "一" && tokens[index + 2]?.origin === "局") return "play";
      break;
  }
  return homograph(tokens, index)?.usage ?? colloquialSense(tokens, index);
}

export function mandarinReading(tokens: readonly Word[], index: number) {
  const word = tokens[index].origin;
  if (word.length > 2) {
    if (/^空[着著]手$/.test(word)) return "kong1 zhe5 shou3";
    if (/^空地[导導][弹彈]$/.test(word)) return "kong1 di4 dao3 dan4";
    if (/^看[着著][办辦]$/.test(word)) return "kan4 zhe5 ban4";
    return;
  }
  const previous = tokens[index - 1]?.origin ?? "";
  const next = tokens[index + 1]?.origin ?? "";
  // Both shuí and shéi are standard. Prefer conversational shéi for
  // direct questions and reactions, keeping the original literary reading.
  if (/^[谁誰]$/.test(word) && (/^(?:[这這]|是|跟|和|[给給]|[问問]|[让讓]|找|[对對]|[请請]|[听聽]|[选選])$/.test(previous)
      || /^(?:的|在|呀|啊|呢|[来來]|能|[会會]|[顶頂]|知道|[说說]|[赢贏]|[输輸]|[让讓]|[还還])/.test(next)
      || /^[？?]/.test(next))) return "shei2";
  if (word === "可不" && colloquialSense(tokens, index) === "agree") return "ke3 bu5";
  if (word === "把" && (next && /^(?:刀|剪刀)$/.test(previous) || mandarinUsage(tokens, index) === "count")) return "ba3";
  if (word === "切成") return "qie1 cheng2";
  if (/^[系繫]上?$/.test(word) && fastening(tokens, index)) return word.length === 1 ? "ji4" : "ji4 shang4";
  if (/^好[处處]$/.test(word) && mandarinUsage(tokens, index) === "easy") return "hao3 chu3";
  if (word === "切" && (/^(?:[菜水果肉葱蔥瓜片丝絲块塊碎开開成]|蛋糕|西瓜|苹果|蘋果|洋葱|洋蔥|土豆|面包|麵包|一半|一下|换|換)/.test(next)
      || /^[点點]$/.test(next) && cutFood.test(tokens[index + 2]?.origin ?? ""))) return "qie1";
  if (word === "地" && adverbialDe(previous, tokens[index].part, next, tokens[index - 1]?.part, tokens.slice(Math.max(0, index - 5), index - 1).map(t => t.origin).join(""))) return "de5";
  if (/^穿[着著]$/.test(word)) return "chuan1 zhuo2";
  if (/^[着著]手$/.test(word)) return "zhuo2 shou3";
  if (/^[着著]急$/.test(word)) return "zhao2 ji2";
  if (/^[着著]火$/.test(word)) return "zhao2 huo3";
  if (/^[着著][凉涼]$/.test(word)) return "zhao2 liang2";
  if (word === "接著") return "jie1 zhe5";
  if (word === "著名") return "zhu4 ming2";
  // Neutral-tone complements keep their own click targets. A standalone
  // direction, e.g. 你进去吧, keeps the complete sentence's native reading.
  if (/^[干幹]嘛$/.test(word)) return "gan4 ma2";
  if (word === "有空") return "you3 kong4";
  if (word === "抽空") return "chou1 kong4";
  if (word === "留空") return "liu2 kong4";
  if (word === "空地") return mandarinUsage(tokens, index) === "lot" ? "kong4 di4" : "kong1 di4";
  if (word === "空") {
    const usage = mandarinUsage(tokens, index);
    if (usage === "empty") return "kong1";
    if (usage === "freeTime" || usage === "clear") return "kong4";
  }
  if (/^数数$|^數數$/.test(word)) return /^(?:看|有|[还還]|一共|剩|多少|[几幾])/.test(next) ? "shu3 shu5" : "shu3 shu4";
  if (/^[数數]$/.test(word)) {
    const usage = mandarinUsage(tokens, index);
    if (usage === "counting") return "shu3";
    if (usage === "figure" || usage === "several") return "shu4";
  }
  if (word === "一" && /^[数數]$/.test(previous) && previous === next) return "yi5";
  if (/^[东東]西$/.test(word)) return mandarinUsage(tokens, index) === "compass" ? "dong1 xi1" : "dong1 xi5";
  // 年 belongs to the duration in 多少 / 年, never to 少年 (shàonián).
  if (word === "多少") {
    const usage = mandarinUsage(tokens, index);
    if (usage === "amount") return "duo1 shao5";
    if (usage === "somewhat" || next === "年") return "duo1 shao3";
  }
  if (word === "重" && mandarinUsage(tokens, index) === "heavy") return "zhong4";
  if (/^睡[着著]$/.test(word) && mandarinUsage(tokens, index) === "ongoing") return "shui4 zhe5";
  if (/^[觉覺]$/.test(word) && mandarinUsage(tokens, index) === "sleep") return "jiao4";
  if (/^[着著]$/.test(word)) {
    const use = zheUsage(previous, next, tokens[index - 2]?.origin ?? "", tokens[index].part);
    if (use === "asleep" || use === "result") return "zhao2";
    if (use === "ongoing") return "zhe5";
  }
  if (/^[应應]$/.test(word) && mandarinUsage(tokens, index) === "should") return "ying1";
  if (word === "不") {
    if (mandarinUsage(tokens, index)) return "bu5";
    // 应 alone often gets yìng. In 不应该 it's yīng, so 不 keeps tone four.
    if (/^[应應][该該]$/.test(next)) return "bu4";
  }
  if (word === "了") {
    const usage = mandarinUsage(tokens, index);
    if (usage === "ability") return "liao3";
    if (usage === "change") return "le5";
    // After a corrected boundary, 上 / 了 / 解说席 can still carry
    // the first syllable of 了解 from the original segmentation.
    if (previous === "上" && /^解[说說]席$/.test(next)) return "le5";
  }
  if (previous === "不" && potentialResult(tokens[index - 2]?.origin ?? "", word)) {
    if (/^下[来來]$/.test(word)) return "xia4 lai5";
    if (/^上[来來]$/.test(word)) return "shang4 lai5";
    if (/^出[来來]$/.test(word)) return "chu1 lai5";
  }
  if (/^[个個]$/.test(word) && /^[电電][话話]$/.test(next) &&
      (phoneCall(tokens, index - 1) || phoneCall(tokens, index - 2))) return "ge5";
  if (/^[个個]$/.test(word) && previous === "睡" && next === "好" && /^[觉覺]$/.test(tokens[index + 2]?.origin ?? "")) return "ge5";
  if (/^起[来來]$/.test(word) && previous === "了" && starting.test(tokens[index - 2]?.origin ?? "")) return "qi3 lai5";
  if (/^上[车車]$/.test(word)) return "shang4 che1";
  if (/^[过過]$/.test(word) && mandarinUsage(tokens, index) === "experience") return "guo5";
  if (word === "一通" && mandarinUsage(tokens, index) === "call") return "yi4 tong1";
  if (/^起[来來]$/.test(word) && /^([说說]|刷|躲|藏|收|笑|看|[听聽]|[闻聞]|摸|聊|想|站|坐|跳|跑|哭|拿|唱)$/.test(previous)) return "qi3 lai5";
  if (/^下[来來]$/.test(word) && /^(掉|摘|落|停|坐|走|跳|跑|拿|[写寫]|[记記]|留)$/.test(previous)) return "xia4 lai5";
  if (/^[进進]去$/.test(word) && /^(算|加|写|寫|放|塞|装|裝|扔)$/.test(previous)) return "jin4 qu5";
  if (/^出[来來]$/.test(word) && /^(猜|看|[听聽]|[说說]|想|分|找|[导導]|[认認]|拿|[写寫])$/.test(previous)) return "chu1 lai5";
  if (/^[过過]去$/.test(word) && /^(躲|扔|[飞飛]|[转轉]|走|跑|跳|拿|[递遞])$/.test(previous)) return "guo4 qu5";
  // In 碰碰运气 the repeated verb and the second syllable of
  // 'luck' are light. Leave the qì of breathing exercises alone.
  if (word === "碰" && previous === "碰" && /^[运運][气氣]$/.test(next)) return "peng5";
  if (/^[运運][气氣]$/.test(word) && (/^(碰|靠|走|[试試]|好|坏|壞)$/.test(previous)
      || /^(好|差|坏|壞|不[错錯]|真好|真差|太差|太好)$/.test(next))) return "yun4 qi5";
  if (word.length !== 1) return homograph(tokens, index)?.reading;
  // Sentence pinyin can mistake 没 / 收到 for 没收 / 到. Only after
  // segmentation confirms a separate negative can we read 没 as méi.
  if (/^[没沒]$/.test(word) && tokens[index + 1]?.origin.startsWith("收")) return "mei2";
  if (word === "曾" && (previous === "姓" || hasMandarinTitle(word, next))) return "zeng1";
  if (word === "教" && teaching.test(next) && !/^(?:宗|佛|基督|天主|伊斯[兰蘭])$/.test(previous)) return "jiao1";
  if (/^[弹彈]$/.test(word) && mandarinUsage(tokens, index)) return "tan2";
  if (word === "炸" && mandarinUsage(tokens, index) === "fry") return "zha2";
  if (word === "假" && mandarinUsage(tokens, index) === "leave") return "jia4";
  if (word === "圈" && mandarinUsage(tokens, index)) return "quan1";
  if (/^[转轉]$/.test(word) && mandarinUsage(tokens, index) === "spin") return "zhuan4";
  if (/^[种種]$/.test(word)) {
    const usage = mandarinUsage(tokens, index);
    if (usage === "count") return "zhong3";
    if (usage === "plant") return "zhong4";
  }
  if (/^[当當]$/.test(word) && mandarinUsage(tokens, index) === "treat") return "dang4";
  if (/^[处處]$/.test(word)) {
    const sense = mandarinUsage(tokens, index);
    if (sense === "relate") return "chu3";
    if (sense === "place") return "chu4";
  }
  if (word === "背") {
    const sense = backSense(tokens, index);
    if (sense) return sense === "carry" ? "bei1" : "bei4";
  }
  if (/^[发發]$/.test(word) && mandarinUsage(tokens, index) === "round") return "fa1";
  if (word === "行" && mandarinUsage(tokens, index) === "line") return "hang2";
  if (word === "只") return mandarinUsage(tokens, index) === "count" || animal.test(tokens.slice(index + 1, index + 5).map(t => t.origin).join("")) ? "zhi1" : "zhi3";
  if (word === "倒" && mandarinUsage(tokens, index) === "pour") return "dao4";
  if (word === "长" || word === "長") {
    // The words beside it decide. The reading it has so far is a guess.
    const usage = mandarinUsage(tokens.map((token, at) => at === index ? {origin: token.origin, part: token.part} : token), index);
    if (usage === "grow" || usage === "look") return "zhang3";
    if (usage === "long") return "chang2";
  }
  if (word === "得") {
    const usage = mandarinUsage(tokens, index);
    if (usage === "must") return "dei3";
    if (usage === "complement") return "de5";
    if (usage === "gain") return "de2";
  }
  if (word === "还" || word === "還") {
    const role = mandarinUsage(tokens, index);
    if (role === "return") return "huan2";
    if (role === "still") return "hai2";
  }
  return homograph(tokens, index)?.reading;
}
