/**
 * How a Cantonese character with several readings is said when it stands as a word of its own.
 *
 * Whole words take their reading from the lists (native/rust/crates/miteiru-jyutping), and cantoneseUsage.ts
 * decides where the meaning changes too. What is left are single characters. Many nouns change their tone when
 * they stand alone: 牌 is paai4 in 品牌 and paai2 in 打牌, 袋 doi6 as a verb and doi2 as a bag. A row gives the
 * cases in the order they are tried, then the reading the character has as a plain word.
 *
 * The readings follow the Hong Kong Cantonese Corpus and CantoDict. docs/LANGUAGE_GAPS.md says how rows are
 * found and tested (tests/fixtures/language-gaps).
 */
import {cantoneseReach} from "./cantoneseReach";

type Case = readonly [reading: string, before: RegExp | null, after?: RegExp | null];
interface Row {cases: readonly Case[]; word?: string}

const re = (source: string) => new RegExp(source, "u");
/** The end of a clause, or a particle that closes one. */
const end = "(?:$|[？！。喇啦呀啊吖嘅㗎喎囉啫咋咩嘞吧呢先添])";
const count = "[零一二兩三四五六七八九十廿卅百千萬幾半\\d]";
const person = "(?:[我你佢](?:哋)?|人哋?|大家|自己|邊個|朋友|同事|老細|老婆|老公|阿媽|阿爸)";
/** What 咁 makes more of: 咁大, 咁鍾意, 咁有心. */
const gradable = "(?:鬼(?!祟|佬|妹)|撚|柒|屎(?!忽)|濕|滯|啱(?!先)|上下|多(?!謝|數|啲|得|倫)|少(?!少|啲|爺|女|年)|大(?!家|概|約|部|把|多數|叫|喊|笑|聲)|細(?!佬|路|妹|心啲)|高(?!層|登|鐵)|低(?!層)|長(?!大)|短|遠|近(?!排|年)|快(?!啲|手啲|樂)|慢(?!慢|啲)|耐(?!唔)|久(?!唔)|早(?!啲|餐|晨|上)|晏|夜(?!晚)|遲(?!啲|早)"
  + "|好(?![啦喇呀]|囉|啊|吖|嘞|彩先|似)|衰|差(?!唔|啲|館)|勁|正(?!話|式|常|當|喺)|靚|醜|肥|瘦|重(?!有|係|要|未|新)|輕|厚|薄|深|淺|闊|窄|貴|平(?!時|日|台|均)|抵|難|易|容易|辛苦|攰|忙|得閒|開心|嬲|驚(?!喜)|怕|鍾意|鐘意|想(?!像|話)|愛|憎|緊張|緊要|緊急|鬆|熱|凍|焗|暖|涼|光|暗|黑|甜|鹹|辣|酸|苦|淡|搞笑|得意|可愛|型|蠢|叻|聰明|醒(?!目仔)|傻|笨|懶|勤力|乖|曳|嘈|靜|安靜|逼|擠|危險|安全|複雜|簡單|麻煩(?!你)|方便|奇怪|神奇|犀利|誇張|離譜|恐怖|得人|認真|專業|巴閉|串|寸|惡|善良|老(?!細|闆|師|公|婆|友)|後生|細個|大個|新(?!年|聞)|舊(?!年|陣)|爛|殘|污糟|乾淨|臭|香(?!港)|滑|硬|軟|腍|實(?!際)|齊|準時|密|疏|濃|稠|矮|豪|吸引|悶|無聊|煩|激|倒霉|折墮|慘|可憐|重要|嚴重|流利|順利|突然|低調|高調|忍心|心急|急|化學|受歡迎|出名|特別|普通|成功|浪漫|溫柔|溫馨|感動|失望|後悔|擔心|激動|興奮|尷尬|過份|過分|貪|貪心|小氣|大方|孝順|聽話|八卦|變態|核突|肉酸|肉緊|淒涼|悽慘|刺激|完美|盞鬼|正經|似樣|似|識(?!講|去|得)|大鑊|大件|大陣|大隻|大粒|大份|大把|多人|多嘢|多錢|多次|多日|多年|多個"
  + "|有(?:心|錢|型|趣|用|禮貌|耐性|才華|氣質|意思|品|勇氣|自信|經驗|人情味|誠意|愛心|火|性格|規律|信心|把握|挑戰性|義氣|家教|福|創意|本事|能力|時間|膽|計|緣|空|感覺)|冇(?:用|禮貌|耐性|良心|品|心|義氣|家教|禮|記性|口齒|膽|創意|信心|誠意|本心|人性|心機)|唔(?:開心|好彩|抵|公平|小心|識做|負責任|舒服|自然|耐煩|方便|識趣|合理|夠(?!喇)|講道理|得閒|錯|好意思|順眼|生性|合作|爭氣|鍾意)"
  + "|精明|精彩|認真|努力|細心|貼心|大膽|孤寒|離譜|誇張|嚴重|複雜|簡單(?!嚟講|啲|來說)|成功|激動|興奮|感動|無聊|無奈|尷尬|恐怖|溫柔|勇敢|堅強|脆弱|敏感|優秀|出色|受歡迎|普通(?!話|人)|特別(?!係)|奇怪|完美|浪漫|專業|有效|吸引"
  + "|頻密|頻繁|誠實|老實|低調|高調|高興|傷心|痛苦|幸福|豐富|先進|落後|細緻|貪心|心急|心痛|肉痛|肉緊|論盡|核突|污糟|乾淨|企理|順利|幸運|黑仔)";

const rows: Record<string, Row> = {
  // ---- Words of every sentence ----
  咁: {cases: [
    ["gam2", null, re("^(?:樣|解(?!釋)|嘅話|囉|喎|啫|咩|講|做|先|就|都(?!得)|又|咪|唔好|唔使|即係|其實|所以|但|如果|你|我|佢|大家|點|邊|幾時|嗰|呢|而家|跟住|之後)")],
    ["gam3", null, re("^" + gradable)],
    ["gam3", re("(?:冇|唔係|唔好|唔使|使乜|做乜|做咩|點解|點會|邊有|邊度有|未)$"), re("^(?!$|[？！。，喇啦…]|嘅|樣|㗎|多先|講|做)")],
    ["gam3", null, re("^(?:濟|交關|耐以來|多年來)")]
  ], word: "gam2"},
  // What 到 means behind a verb is decided in cantoneseReach.ts. What is left arrives: 去到, 車到喇.
  到: {cases: [], word: "dou3"},
  行: {cases: [
    ["hong4", re("(?:第" + count + "+|[呢嗰每]|(?<![一左右呢嗰上下前後入出])邊|打|排成|" + count + ")$"), re("^(?!先|去|轉|得|到|咗|緊|過|街|山|路|開|埋|入|出|返|落|上|快|慢|完|唔|經|人)")],
    ["hong4", null, re("^(?:距|數|列|頭|業|家|情|規)")], ["hang4", re("餞$")]
  ], word: "haang4"},
  // 呢餐 points at something. 我呢, … pauses.
  呢: {cases: [
    ["ne1", re(".$"), re("^" + end)],
    ["ne1", re(".$"), re("^(?:我|你|佢|就|都|亦|又|係|唔|冇|有|會|可以|因為|所以|但|如果|跟住|而家|其實|即係|嗰|咁|先|仲|梗係|通常|本身|應該|可能)")]
  ], word: "nei1"},
  中: {cases: [
    ["zung3", null, re("^(?:咗|過(?!後)|病毒|毒|獎|伏|招|彈|槍|箭|暑|風(?!格|險|景)|計(?!劃)|圈套|六合彩|馬|齊|晒|正|頭獎|意)")],
    ["zung3", re("(?:未|實|抽|射|打|估|撞|炒|曬|冇|唔|都|有得)$"), re("^(?:$|都|喇|啊|呀|晒|齊|咗|過|" + end + ")")]
  ], word: "zung1"},
  呀: {cases: [
    // A question without a question word is checked back: 你返工呀？ With one it stays open: 做咩呀？
    ["aa4", re("^(?!.*(?:咩|乜|邊|點|幾(?!乎)|誰|為何|唔.{0,2}$|未$|有冇|係咪|定係|定|好唔|得唔|(.)唔\\1|得未)).+$"), re("^[？?]")]
  ], word: "aa3"},
  㗎: {cases: [["gaa4", re("^(?!.*(?:咩|乜|邊|點|幾(?!乎)|誰|為何|有冇|係咪|定)).+$"), re("^[？?]")]], word: "gaa3"},
  邊: {cases: [["bin6", re("[上下嗰呢哩出入裏裡外左右前後兩旁隔]$")]], word: "bin1"},
  嘅: {cases: [["ge2", re("(?:點解|為乜|做咩|咁|冇|唔|聲|先).{0,12}$"), re("^[？?]")]], word: "ge3"},
  話: {cases: [["waa2", re("(?:廣東|英|中|日本|韓國|客家|上海|潮州|福州|圍頭|鄉下|國|普通|外國|本地|鬼|土|古|閩南|笑|俗)$")], ["waa2", re(".$"), re("^[？?]")]], word: "waa6"},
  喂: {cases: [["wai2", /^$/, re("^[？?]")]], word: "wai3"},
  咪: {cases: [
    ["mai1", re("(?:支|領口|收|開|閂|閂埋|個|無線|嘜|隻|麥克)$"), re("^(?!" + person + "|係|就|好|得)")],
    ["mai6", null, re("^(?:係|就|好(?!似)|得|要|有|會|可以|即|算|成|又|唔|話|仲|重|全部|日日|成日|都|搞|食|返|走|" + person + "|最|等|多|應該|變|當)")],
    ["mai6", re("(?:咁|所以|嗰陣|時候|次|" + person + "|嗰度|呢個|嗰啲|之後|結果|跟住)$"), re("^(?!郁|嘈|行|走|諗|講|問|理|掂|掹|亂)")]
  ], word: "mai5"},
  // ---- Verbs ----
  下: {cases: [
    // 創下紀錄 and 打下基礎 are written Chinese. 睇下 and 打下機 are a bit of something.
    ["haa6", re("(?:創|收|生|拿|許|簽|流|墮|埋|種|吞|嚥|拋|丟|撇|脫|卸|摘|躺|跪|倒|灌|時|容|落|奪|攻|接|不)$")],
    ["haa6", re("打$"), re("^(?:基礎|江山|根基|伏筆|良好|穩固|天下)")],
    ["haa6", re("記$"), re("^(?:電話|號碼|名|重點|每|這|所有|一切|地址)")],
    ["haa5", re("(?:睇|試|問|講|諗|等|聽|玩|傾|考慮|搵|揾|查|介紹|食|飲|坐|行|參考|研究|學|幫|叫|轉|換|望|摸|打|休息|商量|解釋|分析|檢查|練|唱|跳|寫|畫|計|睇睇|摷|執|抹|洗|掃|掂|影|拍|改|整|呢|嗰|一|兩|幾)$"), re("^(?!冊|階|集|場|一(?!下)|次|回|期|季|部|星期|禮拜|個星期|個禮拜|個月)")],
    ["haa6", null, re("^(?:個|次|冊|階|半|屆|季|集|期|晝|學期|單|一(?:個|次|步|站|集|代|場|輪))")],
    ["haa6", /^$/, re("^(?:" + count + "|次|個|星期|禮拜|晝|集|季|世|場|站|層|輪|回|樓|屆|期|半|部|面|低|單|棋|令|場)")],
    ["haa6", re("(?:樓|地|屬|手|月|之|以|底|況|腳|天|鄉|目|門|名|左|右|由|皮|胯|筆|意|陛|殿|閣|膝|轄|橋|樹|燈|如雨)$"), re("^(?!先|啦|喇)")],
    ["haa5", re(".$")]
  ], word: "haa6"},
  吓: {cases: [["haa2", /^$/, re("^(?:$|[？！，。…吓])")], ["haa2", re("吓$"), re("^(?:$|[？！，。])")], ["haa5", re(".$")]], word: "haa2"},
  成: {cases: [
    ["sing4", re("(?:變|整|搞|做|砌|寫|切|打|練|改|分|化|形|組|結|造|拍|譯|畫|剪|唔|完|養|合|構|熔|當|視|扮|裝|搓|燒|煲|炒|煮|食|睇|聽|講|唱)$"), re("^(?!咁|點)")],
    ["seng4", null, re("^(?:個(?!人生)|日|晚|朝|夜|年|條|間|班|架|場|身|隻|套|本|張|塊|堆|隊|程|單|幅|首|世|家|村|街|車|枱|檯|床|地|頭|面|手|口|肚|樽|碗|碟|杯|盒|袋|包|支|抽|箱|棟|座|層|版|排|行|粒|份|部|段|壇|咁|點|拃|疊|舊|嚿|鑊|煲|組|宗|枝|廠|廳|戶|陣|期|餐|疋|" + count + ")")]
  ], word: "sing4"},
  上: {cases: [
    ["soeng5", re("(?:衝|行|爬|升|跳|踏|飛|跑|走|掛|推|貼|放|搬|抬|登)$"), re("^(?!個|次|星期|禮拜|集|面|邊|下)")],
    ["soeng6", null, re("^(?:個|次|面|邊|半|下(?!車)|層(?!樓)|級|集|一(?!架|部)|星期|禮拜|季|世|場(?!打)|屆|期|手|述|司|衣|海|帝|古)")],
    ["soeng5", null, re("^(?:咗|到|斜|飛機|機|車|堂|網|樓|山|台|臺|去|嚟|來|岸|位|床|牀|廁所|大學|中學|小學|班|唔|得|住|返|返去|親|完|緊|過|埋|高速|菜|貨|鏈|膊|船|巴士|的士|地鐵|港鐵|火車|電梯|" + count + "+樓|頭|電|色|妝|癮|癮|腦|身(?!上)|課|學|庭|訴|報|榜|線|架|番|架車|咗架|晒|過|鋪|菜)")],
    ["soeng5", re("(?:衝|行|爬|升|跳|踏|搭|放|貼|掛|飛|跑|走|推|擺|唔|着|著|戴|送|遞|加|鎖|閂|追|交|奉|配|蓋|鋪|登|踩|抱|撲|撳|帶|拎|攞|搬|抬|扶|揼|掟|丟|印|寫|畫|裝|簽|換|拍馬都拍唔|愛|睇|考|跟|撞|爬唔|趕)$")]
  ], word: "soeng6"},
  着: {cases: [
    ["zoek6", re("(?:瞓|訓|點|燒|開|睡|熄|撻|搵|揾|嘥|估|猜|打)(?:唔|得)?$")],
    ["zoek6", null, re("^(?:火|燈|晒燈|涼|急|數|呢|陸|緊(?:去|要|張|你|我|佢|自己|人|嘅人|對方|身邊|屋企|家人|仔女)|重|眼)")],
    // 好着緊 is to care, and 着緊衫 to be getting dressed.
    ["zoek6", re("(?:好|幾|最|咁|唔|太|更|勁|超|非常|十分|比較)$"), re("^緊")],
    ["zoek6", re("(?:揀|俾|畀|用唔|用得|唔|殺|執|撞|遇|輪)$")],
    ["zoek6", re("(?:看|望|跟|隨|沿|抱|拿|坐|站|向|對|靠|帶|笑|活|等|聽|說|含|藉|憑|朝|趁)$")]
  ], word: "zoek3"},
  返: {cases: [], word: "faan1"},
  爭: {cases: [], word: "zaang1"},
  使: {cases: [], word: "sai2"},
  儲: {cases: [["cyu5", null, re("^(?:存|備|藏|君|值)")]], word: "cou5"},
  抹: {cases: [["mut3", re("一$"), re("^(?!枱|檯|地|窗|乾|下|吓)")], ["mut3", null, re("^(?:黑|煞|殺)")], ["mut3", re("塗$")]], word: "maat3"},
  嘟: {cases: [["du1", re("嘟$")], ["du1", null, re("^嘟(?!卡)")]], word: "dut1"},
  跣: {cases: [], word: "sin3"},
  蝕: {cases: [["sik6", re("(?:日|月|腐|侵|剝)$")]], word: "sit6"},
  拗: {cases: [["aau2", null, re("^(?:斷|腰|彎|柴)")]], word: "aau3"},
  眯: {cases: [], word: "mei1"},
  嗆: {cases: [], word: "coeng3"},
  撐: {cases: [], word: "caang3"},
  吼: {cases: [["hau1", null, re("^(?:住|實|正|啱|中)")], ["hau1", re("(?:冇人|有人|冇乜人|好多人|[我你佢])$")]], word: "haau1"},
  轉: {cases: [["zyun2", null, re("^(?:背|投|告|達|載|述|讓|化|瞬|戰|交|帖|發|播|介|為)")]], word: "zyun3"},
  當: {cases: [
    ["dong1", re("(?:正|每)$")],
    ["dong1", null, re("^.{0,14}(?:嗰陣|時候|嘅時|之際|一刻)")],
    ["dong1", null, re("^(?:兵|老師|醫生|警察|差(?!唔)|班|年|時|日|晚|天|中|場|眾|然|局|地|代|初|街|紅|值|選|家|務|更|主角|律師|隊長|醫護)")],
    ["dong1", re("相$")]
  ], word: "dong3"},
  請: {cases: [
    // 請坐 asks politely. 請食飯 treats somebody, and 請人 hires.
    ["cing2", null, re("^(?:問|假|病假|勿|坐|等|留意|按|各位|注意|教|願|辭|安|帖|求|示|柬|將|唔好|先(?!食)|小心|喺|用|全)")],
    ["ceng2", null, re("^(?:咗|緊|多|埋|返)?(?:" + person + "|晒|晒" + person + ")?(?:食(?!用)|飲|客|睇戲|唱K)")],
    ["ceng2", null, re("^(?:咗|緊|多|埋|翻|返)?(?:個|幾個|多)?(?:人(?!客)|工人|員工|菲傭|印傭|傭人|槍)")],
    ["ceng2", re(person + "$"), re("^" + end)],
    ["ceng2", re(".$"), re("^.{1,4}(?:去(?!世)|食|飲|睇)")],
    ["ceng2", re(".$"), re("^(?:咗|過|唔請|" + person + "(?:$|去)|一個|幾個)")]
  ], word: "cing2"},
  近: {cases: [
    ["kan5", re("(?:好|最|太|咁|幾|夠|唔|住得|鬼|更|企|埋|行|坐|隔離咁)$")],
    ["kan5", null, re("^(?:啲|過|住|到|" + end + ")")]
  ], word: "gan6"},
  醒: {cases: [["sing2", re("(?:好|最|咁|幾|夠|真係|鬼|太|先|都)$"), re("^(?!咗|返|未|晒)")], ["sing2", null, re("^(?:目|水|定|獅|" + person + ")")]], word: "seng2"},
  數: {cases: [
    ["sou2", null, re("^(?:下|吓|埋|到|錢|數|完|清楚|過|唔|得|返|漏|手指|綿羊|羊|" + count + "聲|住)")],
    ["sou2", re("(?:唔好|照|慢慢|重新|再|幫我|開始|一齊|識)$")]
  ], word: "sou3"},
  聽: {cases: [["ting3", null, re("^(?:從|候|眾|證)")]], word: "teng1"},
  醫: {cases: [], word: "ji1"},
  為: {cases: [
    ["wai4", re("(?:化.|以.{1,8}|稱|成|變|改|作|視|譽|淪|命名|轉|分|名|認|列|定|設|升|封|選|評|譯|取名|總|合|主要|最|極|頗|更|尤|較|何|因|實)$"), re("^(?!咗)")],
    ["wai4", null, re("^(?:意|主|止|首|例|準|人師表|難|生|期|數|伍|零|空)")]
  ], word: "wai6"},
  重: {cases: [
    // 重 stands for 仲 in older spelling.
    ["zung6", null, re("^(?:有|係|要|未|喺|冇|想|唔|可以|會|識|衰|慘|勁|犀利|敢|諗|以為|話|去|爭|好(?!多|唔|重))")],
    ["cung4", null, re("^(?:新|覆|複|疊|建|組|播|溫|逢|做|返|考|讀|啟|開|發(?!展)|寫|拍|整|裝|申|演|遇|陽|估|抄|查|定|置|修|印|刊|編|算|審|構|現|返|聚|述|奏|歸|獲|拾)")],
    ["cung4", re("(?:多|雙|" + count + ")$"), re("^(?!" + end + "|[斤磅公噸])")]
  ], word: "cung5"},
  淋: {cases: [["nam4", re("(?:好|有啲|幾|太|咁|叮到|焗到|煮到|變|炆到|煲到|燉到|蒸到|夠|唔夠)$")], ["nam4", null, re("^(?:晒|咗|啲)")]], word: "lam4"},
  生: {cases: [["sang1", re("(?:先|學|醫|人|衛|畢|女|男|新|考|師|書|花|一|眾|民|厭|求|維|謀|今|平|終|半)$")]], word: "saang1"},
  驚: {cases: [["ging1", re("(?:虛|震|受|吃|大吃一)$")], ["ging1", null, re("^(?:喜|嘆|訝|險|慌|動|奇|人(?!地|哋))")]], word: "geng1"},
  // ---- Nouns that change their tone when they stand alone ----
  鋪: {cases: [
    ["pou1", re("(?:" + count + "|[呢嗰每]|打|輸|贏|玩|搏|賭|上|下)$"), re("^(?!頭|位|面|租)")],
    ["pou1", null, re("^(?:床|牀|平|滿|埋|設|張|枱布|地氈|磚|瀝青|天蓋|排|上|落|咗|好)")]
  ], word: "pou3"},
  樓: {cases: [["lau4", null, re("^(?:梯|價|市|宇|盤|面|層|齡|宅|房|主|花|頂|底|台|臺|距)")]], word: "lau2"},
  種: {cases: [["zung2", re("(?:" + count + "|[呢嗰哩邊各每同某品另有多])$")], ["zung2", null, re("^(?:類|族|子|姓|種)")]], word: "zung3"},
  仗: {cases: [["zoeng6", null, re("^(?:勢|義|住|賴)")]], word: "zoeng3"},
  樣: {cases: [["joeng6", re("(?:" + count + "|[嗰呢各每邊另]|同|第" + count + ")$")]], word: "joeng2"},
  袋: {cases: [["doi6", null, re("^(?:咗|落|住|起(?!身)|低|緊|埋|錢)")], ["doi6", re(count + "$")]], word: "doi2"},
  牌: {cases: [["paai4", re("(?:乜嘢|咩|邊隻|品|名|車|招|門|金|銀|銅|獎|奬|大|雜|老|冒|路|指示|廣告|燈|告示|神主|王|無)$")], ["paai4", null, re("^(?:子|照|坊|匾|費)")]], word: "paai2"},
  隊: {cases: [["deoi2", re("條$")], ["deoi6", re("(?:[嗰呢邊每各我你佢哋]|" + count + ")$")], ["deoi6", null, re("^(?:友|員|長|波|伍|制|形|冧)")]], word: "deoi2"},
  女: {cases: [["neoi5", null, re("^(?:同事|歌手|主角|學生|星|友|朋友|老師|醫生|警|士|裝|廁|神|王|工|僕|兵|性|方|團|人|仔|演員|主持|司機|客|乘客|聲|主播|皇|巫)")], ["neoi5", re("(?:男|婦|少|美|處|妓|修|歌|舞|侍|猛)$")]], word: "neoi2"},
  會: {cases: [
    ["wui2", re("(?:歡送|送別|告別|慶功|分享|簡介|座談|研討|諮詢|發[佈布]|交流|展覽|見面|握手|簽名|迎新|聯歡|同樂|茶話|頒獎|追悼|答謝|首映|試食|品酒|聽證|生日)$"), re("^(?!令|使|俾|畀|唔|幫|變|覺得|想)")],
    // 業主會 is an association, and what the owners will do.
    ["wui2", re("(?:學生|同學|業主|家長|校友|宿生|股東|粉絲|歌迷|影迷|居民|記者)$"), re("^(?:$|[嘅喺，]|主席|會長|主辦|舉辦|搞|開|成員|活動|選舉|代表|幾時)")],
    ["wui2", re("(?:散|開)(?:完|緊|咗)$")],
    ["wui2", re("開(?:咗|緊|完|過|返)?(?:" + count + "|個|鐘頭?|日|次|晚|朝|場|好多|長|早)*$"), re("^(?:$|先|喇|就|都|呀|嘅)")],
    ["wui2", re("(?:(?<!下)個|開|散|散完|散緊|大|工|教|年|晚|場|開緊|開咗|開完|聚|呢個|嗰個|例|週|周|早|夕|宴|協|商|公|立法|區議|委員|音樂|演唱|運動|後援|歌友)$"), re("^(?!唔會|員|議|場|考|計|見|面|客|所|話|去|做|有|俾|畀|係|令|變|喺|自動|更|唔|再|一定|慢慢)")],
    ["wui2", re("(?:班|球|花|入|拍賣|讀書|祈禱|互助|街坊|福利|慈善|同鄉|宗親|追思|選舉|總商|體育)$"), re("^(?!唔|去|做|有|入|出|飛|彈|落|轉|跌|中|向|開|謝|凋|枯|贏|輸|嚟|返|到|食|講|玩|打|考|得|自動|更|再|一定|慢慢|俾|畀|係|令|變|喺)")],
    ["wui6", re("(?:意|相|幽)$"), re("^(?:$|[於喺嘅之。，！？])")],
    ["wui6", null, re("^(?:員|議|場|所|計|考|合|面|館|徽|籍|費|章|客(?!氣|串))")]
  ], word: "wui5"},
  相: {cases: [["soeng1", null, re("^(?:信|識|處(?!理)|愛|遇|比|隔|反|關|同|似|當|差|對|近|傳|約|依|逢|親|認|會|應|連|互|拗|熟)")], ["soeng3", re("(?:睇|真|丞|首|宰|亮|長|面|手|破|變)$")]], word: "soeng2"},
  位: {cases: [["wai6", re("(?:地|學|本|部|方|單|爵|名|諸|在|退|即|篡|上|數|順|職|定|穴|體)$")]], word: "wai2"},
  房: {cases: [["fong4", null, re("^(?:間|屋|地產|東|租|貸|價|客|車|號|署)")]], word: "fong2"},
  碟: {cases: [["dip6", re("(?:" + count + "|成|多|食|叫|嗌|要|整|買|嚟)(?:咗)?$"), re("^(?!" + end + "|返|仔|片)")], ["dip6", null, re("^(?:飯|炒|叉燒|燒|牛河|意粉|菜|腸粉|餸|麵|生菜|沙律|蛋)")]], word: "dip2"},
  盒: {cases: [["hap6", re("(?:" + count + "|成)$")], ["hap6", re("[呢嗰]$"), re("^(?!" + end + "|係|好|唔|有|喺|上|入)")], ["hap6", re("(?:買|食|要|攞|開|送|嗌|整|帶|拎)(?:咗)?$"), re("^(?!" + end + "|返|去|嚟|埋|落|上)")]], word: "hap2"},
  魚: {cases: [["jyu4", re("(?:金|三文|吞拿|鯊|石斑|鱷|章|墨|甲|美人|炒魷)$")], ["jyu4", null, re("^(?:蛋|翅|生|塘|缸|柳|露|肉|市|骨|網|類|雷|尾|腩|片|湯|旦|滑)")]], word: "jyu2"},
  // A card, and to be stuck: 張卡, 部機卡紙.
  卡: {cases: [["kaa1", re("(?<![張塊])$"), re("^(?:紙|住|喺|死|咗(?!數)|喉|軌)")], ["kaa1", null, re("^(?:車|拉|位|式|通|士|路里|關)")], ["kaa1", re("(?:第" + count + "|" + count + ")$"), re("^(?:車|貨櫃|$)")]], word: "kaat1"},
  帶: {cases: [["daai2", re("(?:隻|盒|餅|條|錄音|錄影|安全|皮|膠|腰|鞋|絲|卡式|圍裙|呢餅|攝錄)$"), re("^(?!咗|埋|住|" + person + ")")]], word: "daai3"},
  架: {cases: [["gaa2", re("(?:層|貨|書|衫|麵包|花|鞋|十字|擔|酒|碗|曬衫|三腳|腳|支|鐵|木|眼鏡|報紙|雜誌)$")], ["gaa2", re("[呢嗰個]$"), re("^(?:上|度|最|入面|好|倒|冧|空)")]], word: "gaa3"},
  聲: {cases: [["sing1", re("(?:名|風|相|心|呼)$")]], word: "seng1"},
  零: {cases: [["leng4", re("(?:個|" + count + "|點|月|蚊|日|人|歲)$"), re("^(?:蚊|鐘|人|月|度|歲|頁|" + count + "|年|日|$|[，。])")]], word: "ling4"},
  度: {cases: [
    ["dok6", null, re("^(?:身|高|闊|長|下|吓|一度|橋|尺寸|好|過先|住|[來嚟]度去)")], ["dok6", re("度[來嚟]$")],
    ["dou2", re(count + "(?:張|杯|個|本|件|次|隻|份|盒|包|碗|樽|條|部|間|架|題|頁|磅|粒)$"), re("^" + end)],
    ["dou2", re("(?:蚊|歲|點|鐘|字|分|年|月|號|成|人|磅|斤|公斤|呎|米|日|晚|百|千|萬|個鐘|星期|禮拜)$"), re("^" + end)]
  ], word: "dou6"},
  間: {cases: [["gaan3", re("(?:中|期|時|離|反|區)$")]], word: "gaan1"},
  太: {cases: [["taai2", re("[陳李黃張何林吳劉鄭梁蔡謝周葉郭曾馮鄧許朱胡羅潘徐余麥鍾方蘇呂王袁馬簡程湯譚關唐江盧顏戴董莊施彭溫邱闞阿師奶太]$"), re("^(?!多|大|細|耐|貴|好(?:$|喇|啦|囉|嘞)|早|遲|快|少|高|遠|近|過|鬼)")]], word: "taai3"},
  姐: {cases: [], word: "ze1"},
  妹: {cases: [["mui6", re("(?:兄|表|堂|姊)$")]], word: "mui2"},
  尾: {cases: [["mei1", re("(?:最|呢次最|手|臨|後|榜|執|包)$")]], word: "mei5"},
  處: {cases: [["cyu5", null, re("^(?:理|分|罰|決|死|置|方|境|女|於|世)")]], word: "cyu3"},
  縫: {cases: [["fung6", re("(?:牙|門|窗|石|罅|地磚|裂|隙|無|指|沙發)$")]], word: "fung4"},
  朝: {cases: [["ziu1", re("(?:朝|每|今|聽|琴|尋|第二|第日|呢|嗰|日日|一|成|早|後)$")], ["ziu1", null, re("^(?:早|頭早|行|九|晚|朝)")]], word: "ciu4"},
  精: {cases: [["zeng1", re("(?:好|幾|咁|最|越|太|鬼|夠|勁|真係|嚟越|唔夠)$")]], word: "zing1"},
  正: {cases: [["zeng3", re("(?:停|對|放|企|擺|坐|校|較)$")], ["zing3", re("點$")], ["zing3", null, re("^(?:一(?!啲)|當|喺|在|是|要|想|被|值|式|常|確|門|宗|面|義|版|經|路|三角|方形|步走|史|楷|負|數|品|副|能量|規|反|統|比例|電|職|房|[四五六多]邊)")]], word: "zeng3"},
  青: {cases: [["cing1", null, re("^(?:年|少|春|衣|蛙|銅|山|森|島|藏|海)")]], word: "ceng1"},
  軚: {cases: [], word: "taai5"},
  胡: {cases: [["wu2", re("(?:截|食|自摸|雞)$"), re("^(?:$|咗|得|截|" + end + ")")]], word: "wu4"},
  片: {cases: [["pin3", re(count + "$")], ["pin3", re("[嗰呢]$"), re("^(?!" + end + "|係|好|都|喺|真)")], ["pin3", null, re("^(?:面|刻|段)")]], word: "pin2"},
  咇: {cases: [], word: "bit1"},
  率: {cases: [["seot1", null, re("^(?:領|先|隊|眾|軍|同)")]], word: "leot2"},
  橋: {cases: [["kiu4", re("(?:大|天|鐵|木|石|過|鵲|青馬|立交|行車|行人|斷|吊)$")]], word: "kiu2"},
  哋: {cases: [["dei2", re("(.)\\1$")]], word: "dei6"},
  淡: {cases: [["daam6", null, re("^(?:定|水|季|江|薄|忘|化|出|雅|淡)")]], word: "taam5"},
  假: {cases: [["gaa3", re("(?:攞|有|冇|拎|請|放|日|年|啲|長|大|完|得|多|病|事|婚|產|年|補|寒|暑|例|勞工|銀行|幾日|個|風)$"), re("^(?!嘅|人|嘢|髮|期貨|貨)")], ["gaa3", null, re("^(?:期|日|條)")]], word: "gaa2"},
  雀: {cases: [["zoek3", re("(?:孔|朱|喜)$")]], word: "zoek2"},
  錫: {cases: [["sek6", null, re("^(?:紙|罐|礦)")], ["sek6", re("(?:無|焊)$")]], word: "sek3"},
  柒: {cases: [], word: "cat6"},
  偈: {cases: [], word: "gai2"},
  // ---- Characters with two meanings ----
  好: {cases: [["hou3", null, re("^(?:賭|色|學(?!生|校|識)|客(?!氣|人|戶)|奇(?!怪|妙|特)|勝|戰|逸惡|大喜功|管閒事)")]], word: "hou2"},
  將: {cases: [["zoeng3", re("(?:名|大|武|猛|戰|老|幹|小)$"), re("^" + end)]], word: "zoeng1"},
  長: {cases: [["zoeng2", re("(?:署|股|營|族|鄉|司|園|館|秘書)$")], ["zoeng2", null, re("^(?:得(?!滯)|大|出|鬚|毛|牙|角|草|翼|肉|暗瘡|滿|高)")]], word: "coeng4"},
  難: {cases: [["naan6", re("(?:災|空|受|遇|逃|落|苦|海|蒙|患|大)$"), re("^(?!過|受|搞|度)")]], word: "naan4"},
  計: {cases: [["gai2", re("(?:條|諗|度|有|冇|出|用|絕|乜|咩)$"), re("^(?!算|劃|數|埋|錯|較|到|下|吓|過|住)")]], word: "gai3"},
  面: {cases: [["min2", re("(?:俾|畀|有|冇|丟|攞|爭|留|賣|講)(?:晒|咗)?$"), re("^(?!部|對|試|積|前|上|積)")]], word: "min6"},
  河: {cases: [["ho2", re("(?:炒|湯|牛|腩|丸|片|蛋)$")]], word: "ho4"},
  頂: {cases: [["deng2", re("(?:山|樓|屋|頭|塔|車|壁|峰)$")]], word: "ding2"},
  // To measure, and an amount: 量度, 肺活量.
  量: {cases: [["loeng4", null, re("^(?:度|下|吓|血壓|體溫|體重|身|尺|高度|闊度|長度|腰|重量|一量|咗|緊|完|返|過|得|唔|埋)")],
    ["loeng4", re("(?:^|我|你|佢|哋|去|要|想|幫|先|再|快啲|未|冇|醫生|護士|師傅|自己|大家)$")]], word: "loeng6"},
  畫: {cases: [["waa2", re("(?:幅|張|啲|油|名|字|漫|睇|呢|嗰|古|國|掛|賣|買|副)$")]], word: "waak6"},
  平: {cases: [["ping4", re("(?:扳|打|拉|和|水|公|太|持|撫|填|鋪)$")], ["ping4", null, re("^(?:放|坦|衡|均|分|安|手|局|穩|行|地|台|日|時|常)")]], word: "peng4"},
  嗎: {cases: [], word: "maa3"},
  嘩: {cases: [["waa1", re("(?:喧|嘩)$")], ["waa1", null, re("^(?:嘩|眾|然)")]], word: "waa3"},
  犯: {cases: [["faan2", re("(?:逃|囚|疑|戰|主|重|死|強姦|殺人|通緝|個|名|啲)$"), re("^(?!咗|罪|法|規|錯|過|眾)")]], word: "faan6"},
  倒: {cases: [["dou3", null, re("^(?:轉|置|後|車|數|流|退|掛|影|吊|立|模|序|敍|刺|返|插|樹)")]], word: "dou2"},
  傳: {cases: [["zyun6", re("(?:自|列|外|前|正|水滸|英雄|白蛇|小)$"), re("^(?:$|[》嘅])")]], word: "cyun4"},
  糖: {cases: [["tong4", re("(?:落|加|少|走|多|無|冇|黑|白|紅|冰|黃|砂|全|半|糖|血)$")], ["tong4", null, re("^(?:水|分|尿|漿|醋|霜)")]], word: "tong2"},
  呃: {cases: [["ak1", /^$/, re("^(?:$|[…？！呃])")]], word: "ngaak1"},
  覺: {cases: [["gaau3", re("(?:瞓|訓|陣|好|一|晏|午|場|大|飽|餐|早|安樂)(?:咗)?$"), re("^(?!得|察|悟)")]], word: "gok3"},
  局: {cases: [["guk2", re("(?:警|郵政|教育|衛生|發展|服務|管理|保安|安全|勞工|稅務|公安|情報|調查|旅遊|貿發|醫管|機管|房屋|運輸|市政)$")]], word: "guk6"},
  應: {cases: [["jing3", re("(?:回|反|答|報|響|適|對|供|效|感|相|呼|照)$")], ["jing3", null, re("^(?:酬|付|聲|承|徵|邀|驗|用|變|戰|召)")]], word: "jing1"},
  樂: {cases: [["ngok6", re("(?:音|器|配|奏|弦|管|流行|古典|搖滾|敲擊|國|民)$")], ["ngok6", null, re("^(?:器|隊|壇|手|章|譜|團|迷|曲|理|評|句|韻)")]], word: "lok6"},
  調: {cases: [["tiu4", null, re("^(?:味|教|低|高|大|細|較|校|節|整|配|解|和|停|情|皮|戲|侃|理|養|色|勻|控|適|慢|快|暗|光|到(?:最|靜音|震動)|好|啱|準|返(?:好|啱|慢|快|低|高|細|大|暗|光)|個?(?:鬧鐘|鐘|時間|冷氣|音量|溫度|時差))")],
    ["tiu4", re("(?:時差|音量|溫度|水溫|鬧鐘|時間|個鐘|心態|冷氣|焦距|角度|顏色)[^，]{0,3}$"), re("^(?!頭|轉|返轉|位|包|換)")]], word: "diu6"},
  掃: {cases: [["sou2", re("(?:把|枝|支|毛|油漆|鞋)$")]], word: "sou3"},
  冧: {cases: [["lam3", null, re("^(?:咗|晒|落|檔|莊|樓|埋)")], ["lam3", re("(?:樓|牆|吹|撞|推|整|拆|炸|打|會)$")]], word: "lam1"},
  額: {cases: [["ngaak2", re("(?:金|餘|限|稅|預付|名|差|生意|銷售|定|配|信用|面|總)$")]], word: "ngaak6"},
  友: {cases: [["jau2", re("(?:條|班|啲|老|車|船|粉|毒|賭|波|釣魚|麻雀|股|癮)$")]], word: "jau5"},
  揼: {cases: [["dam1", null, re("^(?:時間|波鐘|長)")], ["dap6", null, re("^(?:骨|心|檯|枱|門|爛)")]], word: "dam2"},
  刷: {cases: [["caat2", re("(?:把|牙|鞋|毛|枝|支)$")]], word: "caat3"},
  渣: {cases: [["zaa2", re("(?:好|咁|最|太|鬼|幾|真係|勁)$")], ["zaa2", null, re("^(?:斗|過)")]], word: "zaa1"},
  籌: {cases: [["cau2", re("(?:攞|派|排|藍|紅|個|張|條|幾|" + count + ")$"), re("^(?!備|款|錢|辦|組|集|到)")]], word: "cau4"},
  揈: {cases: [], word: "fing6"},
  吧: {cases: [["baa1", re("(?:酒|網|貼|水|迷你|自助|個|間)$")]], word: "baa6"},
  舔: {cases: [], word: "lem2"},
  錘: {cases: [["ceoi2", re("(?:個|鐵|電|把)$")]], word: "ceoi4"},
  扒: {cases: [["paa2", re("(?:牛|豬|雞|羊|件|塊|魚|鋸|食)$")]], word: "paa4"},
  更: {cases: [["gaang1", re("(?:返|落|轉|呢|嗰|三|五|打)$"), re("^(?!加|大|多|好)")]], word: "gang3"},
  和: {cases: [["wu2", re("(?:食|自摸)$"), re("^" + end)]], word: "wo4"},
  嬸: {cases: [], word: "sam2"},
  姨: {cases: [], word: "ji1"},
  // To pay a deposit: 落定. Elsewhere it is ding6.
  定: {cases: [["deng6", re("(?:落|俾|畀|交|收|付|退)(?:咗|緊|埋)?$"), re("^(?:$|[喇啦呀未？]|先(?!生)|金)")]], word: "ding6"},
  分: {cases: [["fan6", re("[二三四五六七八九十百千萬幾]$"), re("^(?:之)?[一二三四五六七八九十百千萬幾](?!到|個|點)")], ["fan6", re("(?:身|部|成|水|本|過|充|緣|情|輩|職|安|養|名|非|福)$")]]},
  被: {cases: [["pei5", re("(?:張|蓋|冚|冷氣|棉|羽絨|床|毛|揭|摺|攞|凍都唔攞)$"), re("^(?!" + person + "|人)")]], word: "bei6"},
  試: {cases: [["si5", re("(?:個|好多|完|啲|場|次)$"), re("^(?:$|都|喇|好|呢|先|嘅|[？！。，])")]], word: "si3"},
  名: {cases: [["ming4", re("(?:" + count + "|第" + count + "|其|之|不|此|聞|無|莫|匿|具)$")], ["ming4", null, re("^(?:列|垂|揚|落孫山|正言順|存|利|副其實|單|人|牌|字|義|貴|次|額|校|師|著|聲)")]], word: "meng2"},
  剩: {cases: [], word: "zing6"},
  橙: {cases: [], word: "caang2"},
  梨: {cases: [], word: "lei2"},
  // 攰攰地 is how 攰攰哋 is often typed. 慢慢地 is written Chinese.
  地: {cases: [["dei2", re("([^慢漸深輕緊默悄常久牢狠遠早好])\\1$")]], word: "dei6"},
  鴨: {cases: [["aap3", null, re("^(?:脷|肉|腿|血|腎|蛋|苗|脾|翼|胸|掌|舌|嘴|膶)")]], word: "aap2"},
  豆: {cases: [["dau6", null, re("^(?:皮|粉|漿|腐|豉|沙|芽|花|類|奶|莢)")]], word: "dau2"},
  吃: {cases: [], word: "hek3"},
  竇: {cases: [], word: "dau3"},
  // 一磅 is a pound, and 個磅 the scales.
  磅: {cases: [["bong6", re(count + "$")], ["bong2", re("(?:個|部|電子|上|落|踩|體重|廁所)$")]], word: "bong6"},
  腍: {cases: [], word: "nam4"},
  芡: {cases: [], word: "hin3"},
  嚫: {cases: [], word: "can1"},
  醃: {cases: [], word: "jip3"},
  跨: {cases: [], word: "kwaa1"},
  膜: {cases: [], word: "mok2"},
  簾: {cases: [], word: "lim2"},
  痘: {cases: [], word: "dau2"},
  轎: {cases: [], word: "kiu2"},
  笛: {cases: [], word: "dek2"},
  筒: {cases: [], word: "tung2"},
  茜: {cases: [], word: "sai1"},
  墊: {cases: [["zin2", re("(?:個|張|塊|呢|嗰|隻|坐|軟|咕|椅|床|滑鼠|瑜伽)$")]], word: "zin3"},
  賊: {cases: [["caak6", re("(?:反|漢|國)$")]], word: "caak2"},
  攣: {cases: [["lyun4", re("痙$")]], word: "lyun1"},
  褪: {cases: [], word: "tan3"},
  鈪: {cases: [], word: "aak2"},
  媾: {cases: [], word: "kau1"},
  摷: {cases: [], word: "caau3"},
  瞇: {cases: [], word: "mei1"}
};

/** The same for whole words: 正當我想走 and 正當理由. */
const words: Record<string, Row> = {
  // 唔係咁鍾意 isn't that fond. 係咁喊 (on and on) and 係咁先 keep gam2.
  係咁: {cases: [["hai6 gam3", re("唔$"), re("^(?!$|先|[？！。，喇啦呀啊吖嘅㗎喎囉啫咋咩嘞吧呢樣]|話|講|做)")]], word: "hai6 gam2"},
  成年: {cases: [["seng4 nin4", re("(?:咗|過|足|差唔多|用|等|隔|近)$")], ["seng4 nin4", null, re("^(?:都|冇|咁|有多|喇|先)")]], word: "sing4 nin4"},
  正當: {cases: [["zing3 dong1", null, re("^(?:" + person + "|[阿小老]|.{1,14}(?:嗰陣|時候|之際|突然|忽然|就))")]], word: "zing3 dong3"}
};

const stops = new Set("。！？!?，,；;：:、 \u3000\t\n…~～“”\"「」『』（）()《》");

/** The clause around the characters start…finish of a line, with the mark that closes it. */
const clauseAround = (line: readonly string[], start: number, finish: number) => {
  let from = start;
  while (from > 0 && start - from < 14 && !stops.has(line[from - 1])) from--;
  let to = finish;
  while (to < line.length && to - finish < 16 && !stops.has(line[to])) to++;
  return {before: line.slice(from, start).join(""), after: line.slice(finish, to).join("") + (/[？?！!]/u.test(line[to] ?? "") ? line[to] : "")};
};

const choose = (row: Row, line: readonly string[], at: number, length: number) => {
  if (row.cases.length) {
    const {before, after} = clauseAround(line, at, at + length);
    for (const [reading, left, right] of row.cases) {
      // What stands behind is anchored and fails fastest.
      if ((!right || right.test(after)) && (!left || left.test(before))) return reading;
    }
  }
  return row.word;
};

/**
 * The reading of a word of a line, by where it starts. Single characters are looked up in the table. The 到 that
 * ends 睇到 or 做到 follows its use (cantoneseReach.ts), which the word lists can't tell. `listed` is the reading
 * the word lists give and `next` the word behind. Undefined when there is nothing to change.
 */
export const cantonesePolyphone = (word: string, line: readonly string[], at: number, listed: () => string, next?: {origin: string; part?: string}): string | undefined => {
  const char = word === "著" ? "着" : word === "舖" ? "鋪" : word === "爲" ? "為" : word;
  if (Object.hasOwn(rows, char)) return choose(rows[char], line, at, 1);
  if (Object.hasOwn(words, word)) return choose(words[word], line, at, Array.from(word).length);
  if (!/^\p{Script=Han}到$/u.test(word)) return;
  const reading = listed();
  if (!/ dou[23]$/.test(reading)) return;
  const {before, after} = clauseAround(line, at + 1, at + 2);
  const use = cantoneseReach(before, after, next);
  const tone = use === "result" ? "dou2" : "dou3";
  return !use || reading.endsWith(tone) ? undefined : reading.slice(0, -4) + tone;
};
