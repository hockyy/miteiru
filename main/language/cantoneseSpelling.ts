/**
 * Hong Kong types Cantonese with the characters a keyboard offers first: 食左飯 for 食咗飯, 我既 for 我嘅, 唔系 for 唔係,
 * 返黎 for 返嚟. They sound alike and mean something else, so 左 would be explained as "left". `usualCantonese` gives
 * the line in its usual spelling, one character for one, wherever the neighbours leave no doubt.
 */
interface Spelling {
  usual: string;
  /** What has to stand in front or behind, and what must not. Either one is enough, unless `both` asks for the two. */
  before?: RegExp;
  after?: RegExp;
  both?: boolean;
  notBefore?: RegExp;
  notAfter?: RegExp;
}

const end = "(?:$|[\\s\\p{P}～~！？。，])";
const re = (source: string) => new RegExp(source, "u");
const word = "\\p{Script=Han}";
const always = re("");

const person = "(?:我|你|佢|人|大家)(?:哋|地)?";
/** What a body has on the left: 左膝, 左前臂, 左腦. 食左腰果 has no such thing. */
const side = "[大小前後上下]?(?:腿|臂)|腳|眼|耳|膝|膊|肩|胸(?!圍)|腎|腦|肺|心[房室]|臉|額|頰|腮|鼻|腕|踝|掌|拳|髖|乳|腰(?!果)|腹|肘|臀|屁股|睪|卵巢|鎖骨|盆骨|[食中拇]指|無名指|尾指|腳趾";

/** The rules for a character, the first that fits. */
const spellings: Record<string, Spelling | Spelling[]> = {
  // 我左膝痛: behind 我 it is the left one.
  左: {usual: "咗", before: re(`${word}$`), notBefore: re("(?:[我你佢哋人]|向|靠|最|偏|極|轉|喺|係|嘅|在|從|由|右|虛|遼|江|證|旁|豎|一|姓|以|之|往|朝|分|好)$"),
    notAfter: re(`^(?:.右|邊|手|右|面|轉|近|翼|派|側|[上下][角方]|膠|鄰|傾|撇|撚|擺|軚|方|岸|宗棠|拉|輪|口|線(?:行車|道)|鍵|半[身球]|[前後](?:方|輪|衛|鋒)|閘|路(?:進攻|傳中)|中場|${side})`)},
  既: {usual: "嘅", before: re(`[${word}A-Za-z0-9]$`), notBefore: re("^$|(?:一|如|無)$"), notAfter: re("^(?:然|定|得|成|往|有|要|可|能|是|又|係|濟|望|遂)")},
  系: [{usual: "喺", before: re("^$|(?:唔|我|你|佢|哋|地|都|就|又|仲|但|人|而家|宜家|今日|聽日|尋日|一直|成日|住)$"),
    after: re("^(?:度|呢度|嗰度|邊度|屋企|香港|公司|學校|街|入面|出面|上面|下面|日本|台灣|大陸|澳門)"), notAfter: re("^(?:香港|日本|台灣|大陸|澳門)人"), both: true}, {usual: "係", before: re(`(?:^|[\\s\\p{P}]|唔|我|你|佢|哋|地|都|就|先|又|仲|但|呢|嗰|啲|度|個|真|即|或|定|應該|可能|其實|人|原來|話|也|亦|明明|淨|如果|若|先至|正正|今日|聽日|而家|宜家|點解|樣|野|嘢|日)$`),
    notBefore: re("(?:中文|英文|一個|呢個|嗰個|邊個|讀|本|同|該|太陽|關|聯|體|派|世|親|直|母|父|嫡|山|水|譜|語|星|科學)$"),
    notAfter: re("^(?:統|列|數|主任|主|別|譜|副|科|所|花|草|友|會|院|內|外|辦|教授|學生|鞋帶|安全帶|緊|住)")}],
  黎: {usual: "嚟", before: re("(?:過|返|番|入|出|落|上|拎|攞|帶|行|起|坐|企|睇|講|用|搵|話|又|唔|未|快啲|快d|先|再|會|想|到|度|我|你|佢|哋|地|人|啲|買|叫|請|俾|畀|比|做|食|走|跑|車|送|寄|一齊|聽日|今日|本|原|近|後|從|未|將|嘢|野|仲|都|就|個)$"),
    after: re("^(?:到|咗|左|緊|過|唔|啦|喇|呀|㗎|架|講|計|睇|食|玩|返|我|呢|香港|嘅|既|先|搵|接|做|俾|畀)"), notBefore: re("(?:巴|姓|群|黔|昌)$"),
    notAfter: re("^(?:明|民|姓|氏|生|小姐|太|先生|智英|姿|巴嫩|耀祥|苗|族|曙|庶|元洪|筍|芷珊|諾懿|彼得)")},
  岩: {usual: "啱", before: always, notBefore: re("(?:石|火|熔|砂|花崗|花|攀|鑽|板|沉積|變質|變|玄武|石灰|礁|巉|懸|獅子|岩洞)$"), notAfter: re("^(?:巉|岩巉|石|漿|洞|層|壁|礦|鹽|巖|手|頁|屑|畫|盤|板|質|鷹|茶|井)")},
  甘: {usual: "咁", after: re("^(?:多|樣|大|耐|好|靚|貴|平|遠|近|快|慢|早|遲|就|都|嘅|既|岩|啱|先|又|點|唔|難|細|高|犀|勁|衰|慘|做|講|你|我|佢|即|所以|其實|都係|鬼|撚|鳩|多數|啲|勤|懶|嘈|靜|凍|熱|攰|重|輕|長|短|肥|瘦|醜|蠢|叻|嬲|開心)"),
    notBefore: re("(?:甜|苦|不|心|餘|同)$"), notAfter: re("^(?:草|蔗|心|願|油|露|筍|菊|甜|苦|味|泉|地|迺迪|比|肅|旨|國亮)")},
  野: {usual: "嘢", before: re("(?:食|飲|做|玩|買|講|有|冇|無|乜|咩|啲|件|樣|搞|執|搬|睇|諗|學|寫|聽|用|賣|拎|攞|帶|整|煮|多|呢|嗰|其他|靚|平|正|新|舊|蠢|衰|勁|傻|爛|貴|抵|d|D|偷|送|俾|畀|收|洗|掟|落|叫|嘅|既)$"),
    notBefore: re("(?:田|曠|荒|山|原|視|分|郊|朝|粗|狂|在|下|越|撒)$"), notAfter: re("^(?:生|外|豬|貓|狗|餐|心|性|蠻|炮|戰|獸|菜|花|草|人|兔|牛|馬|營|鴿|火|史|味|地|孩|狼|鹿|鶴|鬼|莓|田|原|果)")},
  番: {usual: "返", before: re("(?:執|拎|睇|攞|搵|食|買|講|做|用|還|著|着|俾|畀|比|戴|放|收|寫|問|行|跑|走|擺|叫|換|賺|補|改|好|一齊|帶|送|聽日|今日|要|想|唔|先|話|都|會|再)$"),
    after: re("^(?:工|學|屋|去|黎|嚟|到|香港|大陸|上|落|入|出|歸|鄉下|公司|嚟)"), notBefore: re("(?:一|幾|三|兩|輪|更|翻|連|南|生|紅|西|吐|吐魯|白)$"), notAfter: re("^(?:茄|薯|梘|鬼|禺|號|石榴|書|話|邦|外|椒|紅花|瀉葉|王|攤|啲)")},
  比: [{usual: "畀", before: re("^$|(?:我|你|佢|哋|地|唔|唔好|會|要|想|可以|快啲|又|差啲|尋日|今日|啱啱)$"),
    after: re(`^${person}(?:睇|聽|試|玩|知|揀|激|打|鬧|嚇|吓|呃|炒|踢|飛咗|拒絕|發現|捉|搶|偷|咬|撞|拉|罰|罵|逼|氣|個機會|機會|錢|啲|d|D|少少|時間)(?!得|多|少)`), both: true}, {usual: "畀", before: re("(?:話|講|送|借|交|派|寄|睇|攞|拎|帶|留|還|買|賣|傳|遞|分|教|介紹|打電話|要|唔|唔好|記得|快啲|可唔可以|唔該|請|冇|未)$"), after: re("^(?:番|返|心機|面|錢)"),
    notBefore: re("(?:對|相|好|無|反|百分|正|身材|評|類)$"), notAfter: re("^(?:較|賽|數|例|如|分|利|特|堅|喻|拼|對|率|重|武|目|薩|得上|唔上|起|之|想像|以前|之前|我(?:高|大|細|重|叻|勁|早|遲|快|慢|更)|你(?:高|大|細|重|叻|勁|早|遲|快|慢|更)|佢(?:高|大|細|重|叻|勁|早|遲|快|慢|更))|^(?!我|你|佢|人|番|返|面|錢|個|啲|心機|大家|阿)")}],
  哂: {usual: "晒", before: re(`${word}$`), notAfter: re("^(?:納|笑|谷|太陽)")},
  嗮: {usual: "晒", before: always},
  噶: [{usual: "㗎", before: re(`${word}$`), after: re(`^(?:${end}|啦|喇|咋|嘛|囉|喎|呢|咩)`), both: true}, {usual: "嘅", before: re(`${word}$`), after: re(`^${word}`), both: true, notAfter: re("^(?:瑪|爾|舉|當|倫|嗒|廈|隆|布|丹)")}],
  咖: {usual: "㗎", before: re("[係嘅到有唔好重名跡多啱過人嘢識]$"), after: re(`^(?:${end}|嘛|啦|喇|囉)`), both: true, notBefore: re("(?:大|黑|奶|凍|熱|飲)$")},
  嘎: {usual: "㗎", before: re(`${word}$`), after: re(`^(?:${end}|嘛|啦|喇|囉)`), both: true, notBefore: re("嘎$")},
  啵: {usual: "噃", before: re(`${word}$`), after: re(`^${end}`), both: true, notBefore: re("(?:啵|打|一)$")},
  // 佢有架車 counts one. At the end of a clause it is the particle.
  架: {usual: "㗎", both: true, after: re(`^(?:${end}|啦|喇|咋|嘛|囉|喎|呢|咩|嘞|吖|呀|啊)`), notBefore: re("(?:^|吵|打|書|貨|衣|擔|框|骨|高|相|十字|支|綁|劫|招|嗌|拉|開|多|呢|嗰|一|兩|三|四|五|幾|部|第|個|隻|曬|晾|嘅|條|車|黑|上|落|層|腳|三腳|大|構|散|棚|度|鐵|床|屏|畫|頂|托|鷹|燈|掛|吊|眼鏡|鏡)$"), before: re("(?:係|好|靚|食|玩|嚟|黎|去|嘢|野|咗|左|過|到|唔|識|知|貴|平|用|會|得|多|啱|岩|錢|人|我|你|佢|哋|地|樣|咁|嬲|衰|勁|正|悶|易|難|快|慢|遠|近|要|夠|真|鬼|死|差|叻|抵|冇|有)$")},
  訓: {usual: "瞓", before: re("(?:早|晏|未|去|想|要|仲|夜|唔夠|唔|好好|一齊|再|繼續|好|冇得|先|快啲|喺度|度)$"), after: re("^(?:覺|著|着|醒|晏|低|唔|咗|左|緊|到|街|得|多|啦|喇|先|陣|過|晒|飽|喺|埋|前)"),
    notBefore: re("(?:教|培|受|軍|家|特|集|校|古|祖|明|輪)$"), notAfter: re("^(?:練|話|示|導|斥|誡|勉|詁|政|令|讀|育)")},
  恁: {usual: "諗", before: always, notAfter: re("^(?:地|般|麼)")},
  惗: {usual: "諗", before: always},
  痾: {usual: "屙", before: always, notBefore: re("(?:沉|沈|宿|舊)$")},
  吾: {usual: "唔", after: re("^(?:係|系|該|好|知|得|見|同|使|洗|會|可|要|想|識|通|駛|敢|記|夠|多|理|撚|覺|緊要|鍾意|中意|錯|信|駁|開心)"), notBefore: re("(?:支吾|支|伊|執金)$"), notAfter: re("^(?:爾|輩|人|兒|妻|國|友|道)")},
  洗: {usual: "使", before: re("(?:唔|吾|冇得|駛|不)$"), notAfter: re("^(?:碗|衫|手|頭|面|身|澡|腳|車|地|牙|杯|樓|腦|菜|米|乾淨|得甩|甩|咗|完|唔|嘢|野|牌|廁所|錢|黑錢|淨|澡)")},
  翻: {usual: "返", before: re("(?:執|拎|攞|搵|揾|食|買|做|用|還|著|着|俾|畀|戴|放|收|行|跑|走|擺|換|賺|補|改|一齊|帶|送|聽日|今日|要|想|唔|先|都|會|再|又|就|我|你|佢|哋|未|冇|啱啱|幾時|快啲|記|認|醒|靚|靜|暖|借|贏|追)$"),
    after: re("^(?:工(?!具)|學(?!者|生)|屋企|歸|鄉下|黎|嚟|到|去(?!年)|咗|左|落|入|出)"), notBefore: re("(?:推|打|反|掀|揭|顛|撞|踢|吹|鬧|天|地|滾|撥|倒|翻|吵|[兩三幾一]|劈|炒|唱|車|船|碗|杯)$"),
    notAfter: re("^(?:譯|版|新|身|生|滾|倒|查|閱|案|騰|臉|牆|唱|拍|兜|風|蓋|雲|箱|枱|檯|炒|叮|開|側|轉|覆|書|頁|盤|本(?!書|簿)|山|越|江|印|刻|修|建|煲|熱|翻|起|看|睇|貼|攪|弄|找|尋)")},
  地: {usual: "哋", before: re("[我你佢]$"), notAfter: re("^(?:盤|頭|位|方|主|址|牢|鐵|球|下|板|圖|產|區|段|表|心|點|道|獄)")},
  d: {usual: "啲", before: re("(?:呢|嗰|快|慢|早|遲|多|少|大|細|有|好|靚|貴|平|高|低|遠|近|熱|凍|緊|食|買|做|飲|畀|俾|比|睇|講|拎|攞|嘅|既|我|你|佢|哋|地|一|新|舊|長|短|重|輕|小心|開心|呢一|整|嘆|唱|啱|岩|咁|甘|加|落|叫|搵|整|呃)$"), after: re(`^(?:人|嘢|野|錢|衫|書|朋友|${word})`), notBefore: re("[A-Za-z0-9]$"), notAfter: re("^[A-Za-z0-9'’.]")}
};
/** Characters that only are another form of the one the dictionary has: 够鐘, 隻猫, 優惠劵. */
const forms = "够夠 猫貓 猪豬 劵券 内內 増增 黄黃 别別 吿告 敎教 産產 况況 塲場 顔顏 墻牆 凈淨 緖緒 邉邊 逹達 査查 儍傻 寛寬 栢柏 窰窯 鴈雁 葯藥 綉繡 烟煙 歳歲 撦扯 拏拿 删刪 録錄 緑綠 横橫 呑吞 鎻鎖 絶絕 毎每 盗盜 羡羨 戱戲 侄姪 眞真";
const formOf = new Map(forms.split(" ").map((pair) => [pair[0], pair[1]]));
for (const [form, usual] of formOf) spellings[form] = {usual, before: always};
spellings.D = {...spellings.d as Spelling, notBefore: re("[A-Za-z0-9]$|(?:維他命|維生素|大|級|組|座|區|班)$")};

/** Whole words that are often typed with a character of the same sound, and 宜家 for 而家 (after 去 it is the shop). */
const meant: Record<string, string> = Object.fromEntries(("宜家而家 傾計傾偈 有無搞錯有冇搞錯 龍卷風龍捲風 寒喧寒暄 決擇抉擇 服伺服侍 自投落網自投羅網 矇茶茶矇查查 按步就班按部就班 班馬線斑馬線 毛管鬆毛管戙 癡身黐身 痴身黐身 "
  + "監制監製 凶手兇手 希奇稀奇 多余多餘 丑化醜化 半天弔半天吊 發羊弔發羊吊 叉燒飽叉燒包 菠蘿飽菠蘿包 蓮蓉飽蓮蓉包 奶黃飽奶黃包 豬仔飽豬仔包 雞尾飽雞尾包 流沙飽流沙包 小籠飽小籠包").split(" ").map((pair) => [pair.slice(0, pair.length / 2), pair.slice(pair.length / 2)]));
const phrases = new RegExp("(?<!去|喺|係|間|逛|行|到|香港|買|嘅|嗰間)宜家(?!家居|傢俬|傢俱|嘅|買|食|度|啲|d|貨|肉丸|床)|傾計(?!劃|算|數)|" + Object.keys(meant).slice(2).join("|"), "gu");
const other = new RegExp("[" + Object.keys(spellings).join("") + "]|" + Object.keys(meant).join("|"), "u");

/** Where a line has words of the learner's own, which stay as they are. */
const ownCharacters = (line: string, kept: Iterable<string>): Set<number> => {
  const found = new Set<number>();
  for (const own of kept) for (let at = own ? line.indexOf(own) : -1; at >= 0; at = line.indexOf(own, at + 1)) for (let i = 0; i < own.length; i++) found.add(at + i);
  return found;
};

/** `converted` is `line` in Traditional characters, one for one. The learner's own words get back the characters they were entered with. */
export const keepOwnWords = (converted: string, line: string, kept: Iterable<string>): string => {
  const own = ownCharacters(line, kept);
  return own.size ? Array.from({length: line.length}, (_, at) => (own.has(at) ? line : converted)[at]).join("") : converted;
};

/** The line with the usual characters, as long as the line itself. `kept` are words of the learner's own. */
export const usualCantonese = (line: string, kept: Iterable<string> = []): string => {
  if (!other.test(line)) return line;
  const locked = ownCharacters(line, kept);
  let usual = line;
  const put = (at: number, text: string) => {
    for (let i = 0; i < text.length; i++) if (locked.has(at + i)) return;
    usual = usual.slice(0, at) + text + usual.slice(at + text.length);
  };
  for (const {0: typed, index} of line.matchAll(phrases)) put(index, meant[typed]);
  for (let at = 0; at < line.length; at++) {
    if (!Object.hasOwn(spellings, line[at])) continue;
    const rules = spellings[line[at]];
    // What stands in front may have been spelled in the same way: 我地既野 is 我哋嘅嘢.
    const [left, right] = [usual.slice(0, at), line.slice(at + 1)];
    const clause = left.split(/[，。！？,!?\s]/u).at(-1)!;
    const fitting = (Array.isArray(rules) ? rules : [rules]).find(({before, after, notBefore, notAfter, both}) => {
      if (notBefore?.test(clause) || notAfter?.test(right)) return false;
      const fits = [before?.test(clause) ?? false, after?.test(right) ?? false];
      return both ? fits[0] && fits[1] : fits[0] || fits[1];
    });
    if (fitting) put(at, fitting.usual);
  }
  return usual;
};

interface Written {
  origin: string;
  basicForm?: string;
  separation?: Array<{main: string}>;
}

/** The tokens of a line in its usual spelling, with the characters that were typed. The usual form stays as `basicForm`. */
export const asTyped = <T extends Written>(tokens: T[], line: string): T[] => {
  let at = 0;
  return tokens.map((token) => {
    const typed = line.slice(at, at += token.origin.length);
    if (typed === token.origin) return token;
    let from = 0;
    return {...token, origin: typed, basicForm: token.origin,
      ...(token.separation ? {separation: token.separation.map((part) => ({...part, main: typed.slice(from, from += part.main.length)}))} : {})};
  });
};

/**
 * Whether two spellings are the same word in another script or form: 边度 and 邊度, 够 and 夠. 左 typed for 咗 is a word of
 * its own.
 */
export const sameWord = (typed: string, usual: string): boolean => typed.length === usual.length
  && Array.from(typed, (char, at) => char === usual[at] || !Object.hasOwn(spellings, char) || formOf.get(char) === usual[at]
    // 关系 and 联系 are 關係 and 聯繫. 系 alone is typed for its sound.
    || char === "系" && typed.length > 1 && /[係繫]/.test(usual[at])).every(Boolean);

/** What the rules for use look at: every token as it is usually written. */
export const asUsual = <T extends Written>(tokens: readonly T[]): readonly T[] =>
  tokens.some((token) => token.basicForm) ? tokens.map((token) => token.basicForm ? {...token, origin: token.basicForm} : token) : tokens;

/** The commonest characters that only Simplified Chinese writes. A line of any length has one. */
const SIMPLIFIED = new RegExp(`[${"国这为个会们来时对发说学与过现开经还动吗业进机当关实长样间区电从问种员点将产无场应题资计给让两该东数认结总务话统战设军见变报爱论组权选议运车记决联视处门导传术强号图规亚领际单头尔达队历书马党带"
  + "办觉义级师专类约团参调请乐许确气难证称语线条则济价标举争续备观华质钱费转较众风创织却亲识离欢护连节获项张构声农边医写赛装谁杀击职属试须态县纪复戏显维责买环极协断验终远够独习营岁评随错继预闻妈兰"
  + "热艺严仅录势满优兴绝负谢简欧画帮积虽读伤频监飞尽刚讲苏谈诉剧湾编双围愿红轻压状险适担层卫财园络奖阳执测审铁换银养岛择紧韩汉亿检馆销购坚讨镇药陆纳宝脑乡坏细拥卖载钟临释货龙恶败奥弹减输码访筑训胜"
  + "疗异阶劳厂词额楼补杂练妇届课乱软圣误梦顾页遗礼签枪础毕币讯稳宁辑块灵怀伦扩脸鲜贵摄库鱼轮顿旧寻综顺庆丽竞虑违挥归骗诺献针饭惊谓敌渐损弃阅绍厅诗笔萨汇贝译启树赢贸泽宪毁顶丝静赶闭纸荣桥订陈灭绿宫"
  + "盖谋盘贴赞绩乌键鸡狱励链纽夺灾废烟辆莱驻麦残触隐册坛宾迹阴纷恋纯镜罚阵暂伟径抢档贫惯仪蓝烧奋疯缩矿袭彻宽虚询辖潜叶烦墙刘贷忆诚倾赚爷览灯锁拟舰邮摆钢胁侧扬贡缘净圆缓详迁齐扰绪赏债娱诸孙涨饮荐趋"}]`);

/** Whether a line is typed in Simplified Chinese, as in Guangzhou: 你去边度. CantoDict and its words are in Traditional. */
export const isSimplified = (line: string): boolean => SIMPLIFIED.test(line);
