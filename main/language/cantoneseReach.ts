/**
 * What 到 says behind a verb, for its reading and for the small hint above it:
 *
 *   result  搵到, 食到嘢      it works out          dou2
 *   until   做到三點          up to then            dou3
 *   extent  做到嘔, 凍到震    so much that          dou3
 *   not     冇買到, 有冇睇到  didn't get round to   dou3
 *   (none)  去到, 送到醫院    it gets there         dou3
 *
 * The verb alone doesn't tell: 食到嘢 is a result and 食到厭 an extent. So the verbs are sorted by what 到
 * usually says behind them, and the words behind 到 show when it says something else. The lists come from
 * reading the 到 of 12,000 public sentences (docs/LANGUAGE_GAPS.md).
 */
export type Reach = "result" | "until" | "extent" | "not";

const re = (source: string) => new RegExp(source, "u");
const count = "[零一二兩三四五六七八九十廿卅百千萬幾半\\d]";

/** It works out, whatever follows: 見到佢喊, 收到信, 掌握到. */
const surely = re("(?<!絕|希|失|渴|盼)(?:見|遇|收|捉|識|認|揾|搵|買|得|聞|嗅|留意|意識|感受|感覺|感知|感應|體會|體驗|想像|發現|發覺|察覺|領悟|領略|明白|理解|諒解|了解|瞭解|掌握|[搜收]集|搜尋|尋找|偵測|探測|檢測|預測|預計|預料|估計|猜|估|影響|傷害|騷擾|打擾|得罪|冒犯|破壞|阻止|阻礙|幫|幫助|答|回答|答覆|覆|回覆|建立|創造|製造|產生|生產|提供|描述|反映|呈現|展現|顯示|改變|滿足|符合|配合|照顧|保護|保障|保留|保存|保證|確保|維護|動搖|代替|取代|推動|鼓勵|觸動|打動|觸及|接觸|參與|爭取|解決|完成|處理|應付|控制|避免|防止|預防|適應|接受|接納|承受|忍受|抵受|抵抗|負擔|支撐|彌補|吸引|吸收|引誘|招募|聘請|領取|提取|獲取|攞取|下載|上載|登記|申請|報名|量度|計算|診斷|分析|分辨|識別|辨認|記載|證明|證實|確認|追蹤|馴服|容納|突破|達成|實現|落實|發明|發掘|分享|搭|截|訂|約|租|借|換|偷|釣|捕|殺|救|醫|儲|贏|呃|氹|抽|領|撳|畀|俾|交|拎|需要|擁有|通過|改造|養活|監察|駕馭|播放|毒害|震撼|關照|出席|恢復|意會|感悟|照亮|預言|索償|封存|精通|傳達)$");
/** Usually it works out. It can go on for so long or so far that something else happens: 睇到喊, 考到三點. */
const attain = re("(?<!絕|希|失|渴|盼)(?:睇|聽|諗|望|瞄|學|考|影|追|查|撞|碰|賺|攞|請|掂|摸|觸|踩|拍|錄|計|接|搶|搞掂|賭|輸|修|修理|拆|擋|攔|阻|停|守|忍|撐|頂|捱|記|逗|引|選|揀|找|尋|試|種|發揮|刺激|夾|配|泊|鎖|趁|開始|訓練|安排)$");
/** The verb can also go on and on: 做到功課 but 做到嘔, 整到個蛋糕 but 整到一身都係. */
const act = re("(?<!應|工|動)(?:做|食|飲|打|玩|整|用|讀|寫|唱|執|畫|煮|煲|炒|焗|蒸|炸|切|剪|洗|抹|掃|練|彈|踢|射|拉|咬|吞|吸|開|閂|印|砌|斬|掘|挖|填|傾|教|養|生|包|扮|化|釘|駁|充|叉|裝|演|表達|表現|賣|改|分|起)$");
/** 到 is where it ends up. Behind 先, 可以 or 終於 it is a result: 等咗好耐先上到. */
const able = "(?:可以|能夠|可唔可以|(?<!頭)先|先至|終於|好彩|一定|實|容易|難|點|點樣|幾時|冇得|順利|成功|冇可能|有冇可能|夠)(?:再|一齊|自己|快啲|即刻)?";
const moves = re(able + "(?:上|入|出|落|過|走|行|爬|跳|瞓|升|轉|登入|連|坐|企|搬|寄|送|帶|傳|飛|跑)$");
const goal = re("^(?:車|堂|網|床|牀|位|岸|榜|大學|中學|名校|決賽|圍|閘|場|波|唱片|歌|書|碟|貨|糧|聲|關|骨|檢|電|單|訂|覺|路|味|街|嘢|出口|樓(?!下|上)|機(?!場)|船|$|(?:[喇啦呀啊吖嘅㗎喎囉嘞嚹啫咋咩吧呢添先未]|未呀)+(?:$|[？?！!]))");
/** 過到關 and 上到網 need no such word. Nobody goes to a 骨 or a 網. */
const passes = /(?:過\n(?:[呢嗰]個?)?(?:關|骨|檢)|上\n(?:網|線|位|堂|榜)|入\n(?:大學|決賽|波)|出\n(?:唱片|聲|糧)|行\n(?:街|路)|瞓\n(?:覺|教)|講\n出口)/u;
/** 緊張到, 擔心到: what one feels always goes so far that … */
const feels = re("(?:絕望|失望|渴望|感激|羨慕|妒忌|後悔|辛苦|疲倦|痕|痛|暈|餓|瞓|熱|攰|癐|冷|凍|驚|咳|辣|臭|焗|嘈|忙|嬲|笑|喊|嚇|激|氣|悶|煩|窮|醉|傻|癲|靚|開心|擔心|緊張|激動|興奮|感動|高興|傷心|難過|尷尬|無聊|搞|攪|弄|令|逼|迫|谷|滴|流|嘔|病|恨|愛|掛住|鍾意|憎|哭)$");

const time = re("^(?:而家|依家|家下|今(?:日|晚|朝|年|時)(?!係)|聽(?:日|晚|朝|晨)|[尋琴](?:日|晚)|第二(?:日|朝|晚)|[下上]個?(?:月|年|星期|禮拜)|天(?:光|黑|亮)|半夜|夜(?:晚|深)|深夜|凌晨|晚(?:上|頭)|黃昏|傍晚|中午|[上下]晝|晏晝|朝(?!廷|代|聖)|收(?:工|檔|市|舖|鋪)|放(?:工|學)|[落下返開]班|[返開]工|散場|[完開]場|畢業|退休|最(?:後|尾)|尾|後尾|底|大?結局|完(?!美|成|全|整)|一半|一?半路|中途|幾(?:點|時|多點|耐|歲)|自然醒|第" + count + "+(?:章|集|頁|課|季|回)"
  + "|(?:\\d+|十?幾|" + count + "{1,4}) ?(?:點(?!鐘頭)|號|月(?!餅)|年(?!級|嘅)|歲|更|分鐘|個鐘)|小數(?:點)?後)");
/** 食到第二碗, 做到三日: the time and the amount only tell behind a verb that goes on. */
const far = re("^(?:第" + count + "+(?:日|晚|年|次|朝|碗|杯|集|頁|章)|成?(?:\\d+|" + count + "{1,4}) ?(?:日|晚|倍|層)|大(?=$|個|嘅|[，、])|有?" + count + "+成|百分之|成?[\\d.,]+ ?[%％]|\\d+ ?度)");
/** 賣到成千蚊, 炒到三萬蚊. But 執到一蚊 finds it. */
const price = re("(?:賣|起|炒|加|減|開|叫|升)\\n成?(?:\\d+|" + count + "{1,4}) ?(?:百|千)?(?:蚊|元|萬|億)");
/** From one end to the other: 由朝做到晚, 由細玩到大. */
const fromStart = /(?:由|從)[\p{Script=Han}\d]{1,5}$/u;
const otherEnd = /^(?:大|晚|夜|黑|尾|落|底|而家|頭|腳|老|死|依家|今|第|最|結束|完|\d)/u;

/** How it looks or sounds: 舐舐脷, 卜卜聲, 牙斬斬, 口爽爽, 甩皮甩骨, 口腫面腫, 一仆一碌. Not 爸爸 or 各式各樣. */
const pictured = re("^(?!.?(?:爸爸|媽媽|哥哥|姐姐|妹妹|弟弟|公公|婆婆|爺爺|嫲嫲|伯伯|叔叔|姨姨|太太|寶寶|豬豬|狗狗|貓貓|星星|波波|仔仔|囡囡|好好|多多|少少|大大|細細|樣樣|人人)|[嘅個啲呢嗰各]|一[個封件張條隻隊啲])(?:(\\p{Script=Han})\\1|\\p{Script=Han}(\\p{Script=Han})\\2|(\\p{Script=Han})\\p{Script=Han}\\3\\p{Script=Han}|\\p{Script=Han}(\\p{Script=Han})\\p{Script=Han}\\4)");
const pair = re("^\\p{Script=Han}{2}(\\p{Script=Han})\\1");
const done = re("^(?![我你佢]|多|大)\\p{Script=Han}{1,2}[晒曬嗮哂](?!衫|嘢|太陽)");
const body = "(?:[成對雙隻全周渾]?(?:身|手|腳|口|眼|頭|面|肚|心(?!水)|腰|喉嚨|聲喉|聲|鼻|耳仔|牙|脷|頸|背脊)|成?個?(?:人|樣|心|肚)|皮膚|頭髮)";
const turns = "(?:軟|痛|痹|痺|腫|乾|損|瞓|暈|花|盲|震|都|又|好|水|出|合|青|紅|黑|臭|爛|寡|跛|攣|梗|硬|抖|甩|脹|爆|跳|慌|酸|淡|寒|喐|郁|沙|啞|濕|凍|熱|反|唔|冇|咁|會|要|想|喊|嬲|笑|嘔|驚|以為|即刻|忍|嚇|死|飽|醉|傻|癲|嗌|停|無|晒|迷|鬆|油|涼|正|凸|擘|似|叫|就嚟|冚)";
const spent = "差啲|幾乎|連|貼地|[塊張對把條隻雙個](?:面|嘴|口|頭|眼|聲|腰|手|腳|肚|心)(?:紅|腫|痛|軟|震|青|白|黑|花|暈|麻|酸|沙|啞|爆|攣|硬|僵|都)|嘴(?:角|都|唇)|.{1,6}(?:狀態|程度|地步|境界)|(?![都就即先才又也還仲我你佢])\\p{Script=Han}{1,2}咗|幾(?:短|長|高|大|遠|深|夜|慘|癲|嚴重|辛苦|誇張|平|貴|盡)|死(?!者|人|因|亡|物|結|雞|剩|魚)|傻|癲|黐線|攰|癐|劫|嘔|暈|厭|滯|悶|爆(?!谷|炸|款|棚|滿)|喊(?!三聲|聲|話)|瞓(?:着|著|咗)|入(?:迷|神|晒|骨)|出(?:神|晒|血|汗)|忘(?:形|我)|失聲|甩|[周渾全成]身|成個人|停唔|唔(?:停|捨得|想|識停|願|敢|覺)|冇(?:停|晒)|無停|盡(?!頭)|夠(?=$|[喇啦算晒])|反白眼|人都|正(?=$|[㗎喇啦呀嘅]|晒)|[過入](?:晒|咗)|[手腳](?:軟|痹|痺|腫|震)|[一標][頭身額]|眼(?:都|花|瞓|腫|濕|紅|定|凸)|頭(?:都|暈|痛|大)|心(?:都|痛|寒|郁|酸|驚)|口(?:水|乾|寡|腫)|金睛火眼|天花龍鳳|七彩|飛起|熟(?!人|客|悉|食)|爛(?!gag|片|橙)|腫|似|(?![我你佢])\\p{Script=Han}{2,6}[咁噉](?:$|樣$)";
const strong = re("^(?:" + spent + "|好(?:鬼|夜|晏|耐|攰|眼瞓|悶|辛苦|嬲|感動|肉緊|投入|入神|肉酸|痛心|嘈|肚?餓|口渴|想(?!法)|驚|緊張|開心|傷心|心[痛酸動急煩]|激動|興奮|無聊|煩|羨慕|唔(?:舒服|開心)|火|喊|暈|頭痛)|咁(?!多|少|樣|上下))");
const whole = re("^(?:" + spent + "|(?:貴|平|靚|大|細|高|低|長|短|重|輕|厚|薄|硬|軟|甜|鹹|辣|酸|苦|淡|香|臭|滑|脆|難|快|慢|密|深|淺|闊|窄|圓|尖|新|舊|紅|綠|黃|藍|白|光|實|鬆|緊)(?=到|啲|過|晒|$|[喇啦㗎呀])|半(?:熟|溶|乾|透明|生熟)|好(?!多|嘢|戲|朋友|友|處|書|工|人|東西|球|波|結果|成績|消息)|咁(?!多|少|樣(?:嘅|$))|太(?!太|陽|空)|最(?!新)|極(?!限|端|點)|成(?!績|功|本|果|員)\\p{Script=Han}|一(?:身|頭|面|額|地|肚|塌糊塗|舊雲|嚿雲|鑊泡|團)|半(?:天吊|桶水|死|條命|夜|𠹌)|連|直頭|簡直|幾乎|差啲|差唔多|以為|變(?:咗|成|晒|做|到|女)|不得了|冇|無(?!線|綫|名|窮)|唔(?!同|少|止|到)|停|爽|高興|開心|辛苦|黑(?!社會|人|色)|紅晒|乾|濕|凍|熱|水|汗|火|溶|燶|散|碎|殘|喪|嗄|飽|醉|嬲|笑(?!話|容|片|聲|點)|嚇(?!人)|震|喘|反|鬼|貓(?:咗|晒)|夠(?!錢|貨|運|薑|鐘|時間|人|分)|埋(?:身|晒|堆)|上(?:癮|咗)|出(?:面|汁|咗)|金黃|七七八八|點(?:$|[啊呀樣])|街知巷聞|屎|有(?:氣|鞋|血|痰)|人(?:人|心|暈|唔|頭|哋(?=\\p{Script=Han}{2}))|[我你佢](?:哋)?(?=\\p{Script=Han}{2})|(?:大家|自己|個個|阿\\p{Script=Han}|老婆|老公|阿媽|阿爸|老豆)" + turns + "|" + body + turns + "|[個條塊班啲間隻本把架部對份張件](?!人$)\\p{Script=Han}{1,3}(?:" + turns + "|靚|\\p{Script=Han}(\\p{Script=Han})\\1)|\\p{Script=Han}{1,2}唔(?:到|住|落|切|掂|起|出|返|埋|郁|識|捨得|停|着|著|晒|使))");
/** 睇到我眼花花, 望到你心都寒: what one looks at does something to somebody. */
const moved = re("(?:睇|諗|望|追|引|逗|頂|影|剪)\\n(?:我(?:哋)?(?:\\p{Script=Han}{1,2}都|好|眼|心|頭|手|口|想|喊|嘔|死|攰|暈|嬲|傻|癲|瞓|啲)|[你佢](?:哋)?(?:眼|心|頭|手|口)|[我你佢](?:哋)?(\\p{Script=Han})\\1)|聽\\n我(?:眼|心|頭|想|好|喊)");
/** An object with its description, not an extent: 做到好好嘅成績, 買到咁平嘅嘢. */
const described = /^(?!好似|似|成身|個人|連)[^，。！？]{1,9}嘅(?=\p{Script=Han})(?!時候|時間|時$|話|[喎啦㗎囉啫咩])/u;

/** 唔 behind somebody or something says it doesn't get here. Behind a verb it says it doesn't work out. */
const subject = /(?:到|^|都|仲|又|就|但|我|你|佢|哋|人|啲|錢|間|車|船|貨|鐘|點|日|客|老師|係|未|個|系)唔$/u;
const atPerson = /(?:呃|搵|揾|睇|見|幫|嚇|掂|打|追|捉|勸|鬧|傷|傷害|影響|騙|估|猜|認|贏|跟|碰|摸|搞|郁|教|救|代替|取代|阻|攔|難|管)(?:我|你|佢|人)(?:哋)?唔$/u;
const potential = /(?<![覺記值懶難曉使捨])得$/u;
const question = /(?![使想要會敢肯好應願可係得])(\p{Script=Han})唔\1\p{Script=Han}?$/u;
/** 冇買到: didn't get round to it. 冇搵到 didn't find is a result. */
const never = /(?<![乜咩]都|唔)(?:冇|未)(?:睇|講|買|食|飲|攞|偷|用|賣|打)$/u;

/** 睇到而家港口有三艘船: that is what one sees now. 睇到而家都未完 goes on until now. */
const seenNow = /(?:睇|聽|望|見)\n(?:而家|依家|今日|今朝|今晚|朝早|夜晚|聽日|尋日)(?!都|先|仲|至|就)(?=.*[有係嘅]).{4,}/u;
/** 講到好似自己好叻, 講到嘞嘞聲: how somebody talks, and not what about. */
const spoken = /(?:講|寫|話|形容|吹|扮|裝)\n(?:好似|似|自己|大家|個個|嘞嘞|一嚿|天花|飛起|口沫|[^，]{1,12}[咁噉](?:$|嘅|啦)|[^，]{1,6}又.{1,3}又)/u;
/** 黑幫殺到喇: they are here. */
const storms = /殺\n(?:$|[喇啦嚟黎埋上入]|門|去|現場)/u;

/** `before` and `after` are the clause on either side of 到 and `next` the word behind it. */
export const cantoneseReach = (before: string, after: string, next?: {origin: string; part?: string}): Reach | undefined => {
  if (/唔$/u.test(before)) return atPerson.test(before) || !subject.test(before) ? "result" : undefined;
  if (/^(?:去|嚟(?!自)|來(?!自)|返(?!工|學)|[入出上落]去|達|時(?:候)?$|期|埗|處)/u.test(after)) return;
  if (never.test(before)) return "not";
  const tail = before.slice(-1) + "\n" + after;
  if (storms.test(tail)) return;
  if (seenNow.test(tail)) return "result";
  if (spoken.test(tail)) return "extent";
  if (/^(?:幾[時點耐]|.{0,6}為止)/u.test(after) || /(\p{Script=Han})\n\1(?!唔)/u.test(before.slice(-1) + "\n" + after)) return "until";
  if (/^極(?![度限之])/u.test(after)) return "extent";
  const sure = surely.test(before), going = act.test(before);
  if (fromStart.test(before) && otherEnd.test(after)) return "until";
  if (potential.test(before)) return "result";
  if (question.test(before)) return time.test(after) ? "until" : "result";
  if (sure) return /^(?:死(?!者|人|亡|訊|因)|手軟|攰|癲|傻|嘔|頭都|眼都)/u.test(after) ? "extent" : "result";
  if (time.test(after) || going && far.test(after) || price.test(tail)) return "until";
  const idiom = !!next && Array.from(next.origin).length === 4 && /^[ailvz]/.test(next.part ?? "");
  const sound = /聽$/u.test(before) && /^.{1,4}聲/u.test(after);
  const vivid = (pictured.test(after) || done.test(after) || idiom) && !described.test(after) && !sound;
  if (going) return vivid || /整\n(?:自己|人|[我你佢](?=\p{Script=Han}))/u.test(tail) || pair.test(after) || whole.test(after) && !described.test(after) ? "extent" : "result";
  if (attain.test(before)) return vivid || strong.test(after) && !described.test(after) || moved.test(tail) ? "extent" : "result";
  if (moves.test(before) && goal.test(after) || passes.test(tail)) return "result";
  if (/^(?:$|[喇啦呀啊吖嘅㗎喎囉嘞嚹啫咋咩吧呢添先])/u.test(after)) return;
  if (vivid || feels.test(before) || strong.test(after)) return "extent";
};
