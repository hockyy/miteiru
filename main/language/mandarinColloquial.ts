type Word = {origin: string};

// A change of topic can be just a comma away in a subtitle. Use a
// bounded window within the current clause, even on unpunctuated lines.
export function clause(tokens: readonly Word[], index: number) {
  const stop = /[。！？!?，,；;：:\n]/u;
  const before = tokens.slice(Math.max(0, index - 6), index).map(t => t.origin).join("").split(stop).at(-1);
  const after = tokens.slice(index + 1, index + 7).map(t => t.origin).join("").split(stop)[0];
  return (before ?? "") + tokens[index].origin + after;
}

// Order a dish, request a song or tap a button. A counter or aspect
// particle can separate 点 from its object, even in a short subtitle.
const button = /^(?:[「“《]|[这這那][里裡裏]|[进進]去|[开開]|下一[步页頁集]|返回|[确確][认認]|提交|取消|[链鏈连連][接结結]|保存|[发發]布|[录錄]制|播放|按[钮鈕]|反[选選]|[后後]退|[左右][上下]角|[左右][键鍵]|[头頭]像|[图圖][标標示]|[选選][项項])/;
const dish = /^(?:外[卖賣]|菜|少糖|去冰|套餐|[饮飲]料|大?披[萨薩]|[汉漢]堡|蛋糕|[鸡雞]翅|甜[点點]|[饺餃]子|奶茶|咖啡|啤酒|[炒米]?[饭飯]|[面麵][条條])/;
const takesAmount = /^(?:[喝吃做买買找留给給加倒拿带帶来來要换換穿弄写寫学學挑泡发發补補凑湊存花省挤擠长長付充送刷抹沾抽回赚賺]|[创創]造|分出)$/;
const adjustsDegree = /^(?:[窄慢快多少高低近好]|[大小][声聲]|清楚|具体|具體|方便|便宜|小心|[当當]心|暖和|想[开開])$/;

function dianSense(tokens: readonly Word[], index: number) {
  const previous = tokens[index - 1]?.origin ?? "";
  const next = tokens[index + 1]?.origin ?? "";
  const before = tokens[index - 2]?.origin ?? "";
  const tail = tokens.slice(index + 1, index + 7).map(t => t.origin).join("");
  const object = tail.replace(/^(?:了|[过過]|一下|的是?)/, "");
  if (/^(?:[这這][个個]?)$/.test(previous) || /^[个個]$/.test(previous) && /^[这這]$/.test(before)) {
    if (/^(?:去|[来來]|到|出[发發]|才|[还還][没沒]|了)/.test(tail)) return "time";
  }
  if (/^[红紅黑白小]$/.test(previous) && (!next || /^[，。？！、裡里上]/.test(next))) return "dot";
  if (/^(?:[我你他她]的?)?名(?:字|[时時]|[吗嗎]|了|[，。！？]|$)/.test(object)) return "call";
  if (/^一?[个個]?[赞讚贊]/.test(object)) return "like";
  if (/^(?:一?[支根盏盞])?(?:[蜡蠟][烛燭]|[灯燈]|[烟煙]|火)/.test(object)) return "light";
  if (/^(?:[一二两兩几幾三四五六七八九十]?首)?歌/.test(object)) return "choose";
  if (button.test(object.replace(/^(?:[这這那][个個]|[左右上下][边邊面]的?)/, ""))
      || /^(?:鼠[标標]|滑鼠|[左右][键鍵])$/.test(previous)) return "tap";
  // 喝点咖啡 is a quantity. 点了两杯咖啡 is an order.
  if (takesAmount.test(previous) && !/^(?:一下|[头頭]|名|[这這那][个個])/.test(tail)) return "some";
  if (previous === "了" && (takesAmount.test(before) || /^(?:[有出贵貴晚差慢早多少高低快小大近远遠开開]|擦破)$/.test(before))) return "some";
  if (/^[一两兩几幾三四五六七八九十]?[碗份杯道盘盤瓶]/.test(object)
      || dish.test(object.replace(/^(?:[这這][么麼]多|[一两兩几幾三四五六七八九十]?[个個]?)/, ""))) return "order";
  if (adjustsDegree.test(previous)) return "some";
  if (/^(?:什[么麼]|啥|[吗嗎]|的|$)/.test(tail) && /(?:吃|[饭飯]|菜|[餐饭飯][厅廳店]|[点點][单單])/.test(clause(tokens, index))) return "order";
}

// These words share a spelling with an ordinary, often literal sense.
// An uncertain match falls through to the entry's default hint.
export function colloquialSense(tokens: readonly Word[], index: number) {
  const word = tokens[index].origin;
  const previous = tokens[index - 1]?.origin ?? "";
  const next = tokens[index + 1]?.origin ?? "";
  switch (word) {
    case "点": case "點": return dianSense(tokens, index);
    case "服": {
      const tail = tokens.slice(index + 1, index + 6).map(t => t.origin).join("");
      if (/^(?:了|下|[过過])?(?:[这這那]?[种種]?|[一二两兩三四五六七八九十半几幾\d]+[片粒包次剂劑]?)?[药藥]/.test(tail)
          || /^了?[一二两兩三四五六七八九十半几幾\d]+[次片粒包剂劑]/.test(tail)) return "dose";
      if (/^(?:他|她|你|您|自己|谁|誰)/.test(next) && /^(?:真|很|最|只|太|挺|佩|我|就是|就|不)$/.test(previous)) return "admire";
      if (/^(?:了|不服|[吗嗎]|[气氣])/.test(tail) || /^(?:我|真|佩|心|不|打|[彻徹]底)$/.test(previous)) return "concede";
      break;
    }
    case "肝": {
      const text = clause(tokens, index);
      if (/(?:[医醫]生|[检檢]查|肝功能|脂肪|乙肝|[护護]肝|[猪豬鸡雞鸭鴨]肝|肝病|肝[脏臟癌炎])/u.test(text)) break;
      if (/(?:皮[肤膚]|刷[级級]|[装裝][备備]|副本|[游遊][戏戲]|任[务務]|[动動][画畫]|通宵|熬夜|活[动動]|等[级級]|[进進]度|[别別]再肝|[继繼][续續]肝|接[着著]肝|肝(?:爆|到|完|了|一|[几幾]|通宵)|[还還]在肝)/.test(text)) return "grind";
      break;
    }
    case "蹭": {
      const tail = tokens.slice(index + 1, index + 6).map(t => t.origin).join("");
      if (/^(?:了|到)?(?:一?[点點]|[个個]|一[下波])?(?:[伤傷]害|血量|[输輸]出)/.test(tail)) return "chip";
      if (/^(?:了|[个個]|[你他她我]的)?[车車](?![门門身窗轮輪胎漆牌])/u.test(tail)) return "ride";
      if (/^(?:了|[个個]|一[顿頓]|一[下点點]|[点點]|[你他她我]的)?(?:[饭飯]|[网網]|[热熱]度|流量|[课課]|空[调調]|吃|喝)/.test(tail)) return "free";
      break;
    }
    case "撞车": case "撞車": {
      const text = clause(tokens, index);
      if (/(?:[车車][祸禍]|[两兩][辆輛]|追尾|[红紅][灯燈]|[车車]速|[开開][车車]|公路|高速|事故)/.test(text)) break;
      if (/(?:排位|匹配|[单單双雙]排|[组組][队隊]|[队隊]友|[这這]局)/.test(text)) return "match";
      if (/(?:直播|[时時][间間]|[课課]程|比[赛賽]|[会會][议議]|[决決][赛賽]|[档檔]期|[节節]目|安排|[考面][试試]|[两兩][场場])/.test(text)) return "clash";
      break;
    }
    case "吃鸡": case "吃雞":
      if (/(?:玩|一起|[游遊][戏戲]|[组組][队隊]|上[线線])/.test(clause(tokens, index)) && next !== "了") return "game";
      break;
    case "伏地魔":
      if (/(?:哈利|波特|魔法|巫[师師]|小[说說]|反派|[电電]影|角色|[书書][里裡裏])/.test(clause(tokens, index))) return "fiction";
      break;
    case "陨石": case "隕石":
      if (/(?:空下|[击擊][飞飛]|[复復][归歸]|[回返][场場]|[抓挂掛]崖|大[乱亂][斗鬥])/.test(clause(tokens, index))) return "spike";
      break;
    case "补人": case "補人":
      if (/(?:少[一二两兩三]?[个個]?人|缺人|缺[员員]|[请請]假|[招新]人|排班|招聘|空缺)/.test(clause(tokens, index))) return "fill";
      if (/(?:倒地|[队隊]友|[对對]面|[补補][枪槍]|[击擊]倒)/.test(clause(tokens, index))) return "finish";
      break;
    case "看戏": case "看戲":
      if (/(?:[剧劇]院|[戏戲]院|[戏戲]票|[京越][劇剧]|[戏戲]台)/.test(clause(tokens, index))) break;
      if (/(?:在旁[边邊]|光看|群[里裡裏]|[帮幫]忙|[围圍][观觀]|吵|[队隊]友|吃瓜|[别別]看|[进進]去看)/.test(clause(tokens, index))) return "sidelines";
      break;
    case "玩不起":
      if (/(?:[价價][格钱錢]|太[贵貴]|[钱錢]|[万萬]|[设設][备備]|[预預]算|成本)/.test(clause(tokens, index))) return "cost";
      break;
    case "不好意思":
      if (/^(?:再|去|[说說]|[问問]|收|开口|開口|拒[绝絕]|麻[烦煩]|[当當]面|提|打[扰擾])/.test(next)) return "shy";
      break;
    case "好意思":
      if (/^(?:哪|哪[里裡裏])$/.test(previous) || /我[怎哪]|我[还還]好意思/.test(clause(tokens, index))) return "embarrassed";
      break;
    case "不配":
      if (/(?:衣服|外套|[颜顏]色|[裤褲鞋裙]|帽子|[衬襯]衫|[搭相]配)/.test(clause(tokens, index))) return "mismatch";
      break;
    case "配合":
      if (/^(?:不|要|得|[请請]|[会會]|[应應][该該]|[愿願]意|互相|一起|大家)$/.test(previous) || /^(?:一下|我|你|[队隊]友|得|他|她)/.test(next)) return "cooperate";
      break;
    case "网卡": case "網卡": {
      const text = clause(tokens, index);
      // In 我这边网卡 the tokenizer can join the subject 网 to its predicate 卡.
      if (/(?:[无無][线線]|有[线線]|[驱驅][动動]|[电電][脑腦]|USB|[安插换換买買装裝拆][了个個一张張]*[网網]卡|[网網]卡(?:型[号號]|接口|坏了|壞了))/i.test(text)) return "hardware";
      if (/(?:[我你他她](?:[这這那][边邊])?[网網]卡|[网網]卡(?:得|到|[顿頓]|死了|了)|[断斷][断斷][续續][续續]|延[迟遲]很高)/.test(text)) return "lag";
      return "hardware";
    }
    case "上岸": {
      const text = clause(tokens, index);
      if (/(?:游泳|[游遊爬跳拉救]上岸|下水|河[边邊]|海[边邊]|船|[码碼][头頭]|沙[滩灘]|潜水|潛水|[河湖海江水][里裡裏]|落水)/.test(text)) return "shore";
      if (!/(?:考|面[试試]|求[职職]|[录錄]取|[进進]面|[应應]聘|[毕畢][业業]|[终終][于於]|[顺順]利|祝.{0,5}上岸)/.test(text)) return "shore";
      break;
    }
    case "裂开": case "裂開":
      if (!/(?:我|整[个個]人|心[态態]|人都)(?:真的?|直接|要|快|都|又|已[经經]){0,3}裂[开開]/.test(clause(tokens, index))) return "crack";
      break;
    case "可不":
      if (!next || /^[嘛啊呀，。！!？?]/.test(next)) return "agree";
      return "refuse";
    case "贼": case "賊":
      if (/^(?:好|快|慢|[贵貴]|[难難]|便宜|香|[帅帥]|漂亮|可[爱愛]|有意思|高|[强強]|[远遠]|冷|[热熱])/.test(next)
          && !/^(?:小|[个個]|[抓捉防])$/.test(previous)) return "very";
      break;
    case "坑":
      if (/^(?:了|我|你|他|她|[队隊]友|人|自己)/.test(next)) return "fail";
      if (/^(?:其[实實]|就是|原[来來])(?:是)?一?[个個]坑/.test(clause(tokens, index))
          || /(?:套餐|[价價]格|[价價][钱錢]|便宜|[买買]|[贵貴]|收[费費]|花[钱錢]|[骗騙]人)/.test(clause(tokens, index))) return "scam";
      break;
    case "刷新": {
      const text = clause(tokens, index);
      if (/(?:[纪紀][录錄]|最好成[绩績]|[个個]人最佳|新高)/.test(text)) return "record";
      if (/(?:野怪|怪物|刷怪|怪.{0,4}刷新|道具|物[资資]|[宝寶]箱)/.test(text)) return "respawn";
      break;
    }
    case "模组": case "模組":
      if (/(?:[摄攝]像[头頭]|[镜鏡][头頭]|相[机機]|手机|手機|硬件|硬體|[电電]源|芯片|模[组組]化)/.test(clause(tokens, index))) return "module";
      return "mod";
    case "整点": case "整點":
      if (/^(?:[货貨](?:物|品)|[库庫]存|物[资資])/.test(next)) return "count";
      if (!/^(?:[儿兒]|吃|喝|夜宵|[饭飯]|菜|酒|[东東]西|[点點]心|零食|面|麵|活|新|花[样樣]|好[玩吃喝]|[热熱]的|冰的|啥|什[么麼])/.test(next)) return "clock";
      return "some";
    case "大腿": {
      const text = clause(tokens, index);
      if (/(?:大腿(?:根|肌|骨|[内內外]側|疼|酸|痛|受[伤傷])|[锻鍛][炼煉]|[运運][动動]|[爬登]山|跑步)/.test(text)) return "leg";
      if (/(?:抱.{0,2}大腿|[队隊](?:[里裡裏]的?|的)?大腿|[这這](?:局|把).{0,4}大腿|大腿[带帶]我)/.test(text)) return "carry";
      return "leg";
    }
    case "辅助": case "輔助":
      if (/^(?:功能|工具|[设設][备備]|[驾駕][驶駛]|[软軟]件)/.test(next)) return "aid";
      if (/(?:[打玩缺当當选選]?[辅輔]助位|打[辅輔]助|玩[辅輔]助|[这這](?:把|局)|[队隊]友|[还還]差一?[个個]?[辅輔]助|中路|下路)/.test(clause(tokens, index))) return "support";
      return "aid";
    case "输出": case "輸出":
      if (/(?:音[频頻]|[视視][频頻]|文件|[设設][备備]|[耳手]机|耳機|格式|[数數][据據]|[软軟]件|[电電][压壓]|信[号號]|[接端]口)/.test(clause(tokens, index))) return "output";
      if (/(?:[这這](?:把|局)|[队隊]|[伤傷]害|我[来來]扛|放心[输輸]出|[输輸]出位|[团團][战戰]|打[输輸]出|[输輸]出不[够夠]|秒[伤傷])/.test(clause(tokens, index))) return "damage";
      return "output";
    case "开票": case "開票": {
      const text = clause(tokens, index);
      if (/(?:[选選][举舉]|投票|[选選]票|票[数數]|得票|票箱|候[选選]|[计計]票|[选選]民)/.test(text)) return "ballots";
      if (/(?:[发發]票|[报報][销銷]|收[据據]|金[额額]|[这這][笔筆]|[钱錢]|公司|[税稅]|[费費]用|抬[头頭])/.test(text)
          || /^(?:要|能|可以|需要|方便)$/.test(previous) && /^[吗嗎]?$/.test(next)) return "invoice";
      if (/(?:售票|[门門]票|演唱[会會]|音[乐樂][节節]|演出|[抢搶]|[几幾][点點]|[订訂]票|[预預]售|[开開]票[时時][间間])/.test(text)) return "sale";
      break;
    }
    case "票数": case "票數":
      if (/(?:售票|[门門]票|[订訂]票|[买買]票|[购購]票|[车車]票|[机機]票|座位|退票)/.test(clause(tokens, index))) return "tickets";
      break;
    case "票":
      // 两张票 counts tickets. 两票 counts votes, including a winning margin.
      if (/^(?:[买買卖賣抢搶订訂退取验驗检檢张張车車机機球饭飯门門]|[电電]影)$/.test(previous)) return "ticket";
      if (/^(?:[零〇一二三四五六七八九十两兩百千几幾\d]+|多少|反[对對]|[赞贊]成|支持|[弃棄][权權])$/.test(previous)
          || /票投[给給]|[选選][举舉]|候[选選]人|得票|票之差|[获獲]得.{0,3}票/.test(clause(tokens, index))) return "vote";
      break;
    case "投": {
      const tail = tokens.slice(index + 1, index + 7).map(t => t.origin).join("");
      if (/^(?:了|[过過])?(?:[给給]?[我你他她][们們]?)?[一两兩二三四五六七八九十几幾\d]*票/.test(tail)
          || /^(?:[给給][谁誰])/.test(tail) || previous === "票") return "vote";
      if (/^(?:了|[过過])?(?:[一两兩三四五六七八九十几幾\d]*份)?(?:[简簡][历歷]|履[历歷]|申[请請]|稿子)/.test(tail)) return "send";
      if (/^(?:了|[过過])?(?:[一两兩三]分球|球|[篮籃])/.test(tail)) return "shot";
      break;
    }
    case "运营": case "運營":
      if (/(?:[游遊][戏戲][里裡中]|[经經][济濟]|前期|后期|後期|[这這]局|[资資]源|[阵陣]容|操作很[强強])/.test(clause(tokens, index))) return "game";
      break;
    case "新人":
      if (/^[对對]$/.test(previous) || /(?:婚[礼禮]|新[郎娘]|[结結]婚|[红紅]包|喜酒)/.test(clause(tokens, index))) return "wedding";
      break;
    case "犯规": case "犯規": {
      const text = clause(tokens, index);
      if (/(?:裁判|判[罚罰]|[篮籃]球|足球|球[员員]|吹哨|吹了|[罚罰]球|[几幾一两兩三四五六]次)/.test(text)) return "foul";
      if (/^(?:太|好|真|有[点點])$/.test(previous) && /(?:笑|可[爱愛]|[帅帥]|漂亮|好看|好[听聽]|[颜顏]值|眼神)/.test(text)) return "tease";
      break;
    }
    case "裁判":
      if (/^(?:[说說]|[举舉]|吹|示意|判|[认認][为為]|[给給]|叫|决定|決定|[摇搖]|[没沒])/.test(next)
          || /^(?:名|位|[个個]|[当當]|[请請]|[问問]|找)$/.test(previous)) return "ref";
      break;
    case "前任": case "现任": case "現任": {
      if (/^(?:主席|校[长長]|[队隊][长長]|[总總][统統]|教[练練]|[经經]理|老[板闆]|部[长長]|[领領][导導]|[总總]理|[会會][长長]|市[长長])/.test(next)) break;
      if (/^(?:我|你|他|她|跟|和|[跟和]你|[见見]到|[见見]|[联聯]系|[联聯]繫|找)$/.test(previous) ||
          /(?:分手|复合|復合|複合|[谈談][恋戀][爱愛]|[男女]朋友|[结結]婚|[现現]任.{0,4}前任|前任.{0,4}[现現]任)/.test(clause(tokens, index))) return word === "前任" ? "ex" : "dating";
      break;
    }
    case "对象": case "對象":
      if (/^(?:我|你|他|她|找|有|[还還]?[没沒]有?|[带帶]|[谈談]|相[亲親])$/.test(previous) ||
          /(?:[谈談][恋戀][爱愛]|[结結]婚|相[亲親]|介[绍紹]了?[个個]?[对對]象|分手)/.test(clause(tokens, index))) return "dating";
      break;
    case "復合": return "couple";
    case "复合": case "複合":
      if (/^(?:材料|型|肥|句|[词詞]|[镜鏡][头頭]|物|[结結][构構]|函[数數]|式|弓|地板)/.test(next)) return "compound";
      if (/(?:前任|[男女]朋友|[他她我你][们們]|分手|[离離]婚|又|想|[请請]求|打算|可能|感情|[复復複]合了)/.test(clause(tokens, index))) return "couple";
      break;
    case "上场": case "上場": {
      const tail = next + (tokens[index + 2]?.origin ?? "");
      if (/^(?:[谁誰][赢贏输輸]|比分|的[结結]果|[赢贏输輸]了)/.test(tail)) return "previous";
      if (/^比[赛賽]$/.test(next) && !/^(?:想|要|能|去|[让讓]|可以|得|[该該]|第一次|一|[刚剛]|[准準][备備])$/.test(previous)
          && !/^比[赛賽](?:[前后後时時了吧]|的[时時]候)/.test(tail)) return "previous";
      if (/(?:替[补補]|球[员員]|[选選]手|半[场場]|比[赛賽]|教[练練]|首[发發]|[队隊]友|出[战戰])/.test(clause(tokens, index))) return "play";
      if (/(?:台[词詞]|演出|舞[台臺]|表演|唱歌|跳舞|演[员員])/.test(clause(tokens, index))) return "stage";
      break;
    }
    case "松": case "鬆":
      if (/^了?一口[气氣]/.test(next + (tokens[index + 2]?.origin ?? ""))) return "relief";
      break;
    case "一口气": case "一口氣":
      if (/^(?:[松鬆]|喘|吸|[叹嘆]|[憋咽吐])$/.test(previous)
          || previous === "了" && /^[松鬆喘吸叹嘆憋咽吐]$/.test(tokens[index - 2]?.origin ?? "")) return "breath";
      if (/^(?:[看跑喝吃听聽读讀买買写寫打做说說讲講赢贏背唱玩走跳冲衝爬解刷]|完成|拿下)/.test(next)) return "straight";
      break;
    case "路人":
      if (previous === "纯" || previous === "純" || /(?:[听聽][过過]|粉[丝絲]|歌手|[观觀][众眾]|[评評][论論]|怎[么麼]看|[饭飯]圈|[视視]角)/.test(clause(tokens, index))) return "outsider";
      break;
    case "闻": case "聞":
      if (/^(?:[着著]|起[来來]|一下|香水|味道|[闻聞])/.test(next) || /到.{0,5}(?:味|香|臭)/.test(clause(tokens, index))) return "smell";
      break;
    case "真香": {
      const text = clause(tokens, index);
      if (/(?:嘴上|[说說]不|打[脸臉]|[结結]果|[还還]是|真香了)/.test(text)) return "change";
      if (/(?:[闻聞]着|聞著|[闻聞]起[来來]|[汤湯]|[饭飯]|[面麵]包|[烤炒]|[鸡雞]|[饺餃]子|蛋糕|咖啡|[这這]茶|[这這]花|[这這]道菜|[这這]菜|外[卖賣]|香水|味道)/.test(text)) return "smell";
      break;
    }
    case "代入":
      if (/(?:公式|方程|[数數]值|[变變]量|求解|未知[数數]|代入法)/.test(clause(tokens, index))) return "math";
      break;
    case "路透":
      if (/(?:[新网網][剧劇]|[剧劇][组組]|拍[摄攝]|海[报報]|造型|片[场場]|[剧劇]透)/.test(clause(tokens, index))) return "set";
      if (/^(?:[报報][道導]|社|消息|快[讯訊]|[记記]者|援引|[称稱])/.test(next) || /^(?:据|據|援引)$/.test(previous)) return "news";
      break;
    case "对家": case "對家":
      if (/(?:打牌|麻将|麻將|出牌|搭[档檔]|坐[我你他她]?[对對]家|[扑撲]克|[桥橋]牌)/.test(clause(tokens, index))) return "cards";
      break;
    case "断层": case "斷層":
      if (/^(?:第|[领領]先|[夺奪]冠)/.test(next)) return "lead";
      break;
    case "限流":
      if (/(?:[视視][频頻]|[账帳賬帐][号號]|[贴帖]子|[点點][赞讚贊]|平[台臺]|播放量|流量|博主|作品|推[荐薦])/.test(clause(tokens, index))) return "posts";
      break;
    case "冲浪": case "衝浪":
      if (/(?:[网網]上|上[网網]|[网網][络絡路]|互[联聯][网網]|手[机機]|微博)/.test(clause(tokens, index))) return "web";
      break;
    case "打卡": {
      const text = clause(tokens, index);
      if (/(?:[上下]班|公司|考勤|[迟遲]到|[员員]工|工[厂廠]|[办辦]公室)/.test(text)) return "clock";
      if (/(?:每天|[坚堅]持|[连連][续續]|第.{1,4}天|背[单單][词詞]|[学學][习習]|[运運][动動]|[锻鍛][炼煉])/.test(text)) return "habit";
      if (/(?:[网網][红紅]|旅行|景[点點]|餐[厅廳]|店|拍照|合影|旅游|旅遊|[圣聖]地)/.test(text)) return "visit";
      break;
    }
    case "关掉": case "關掉":
      if (/^(?:[这這那][个個]?)?(?:[视視]窗|窗口|[页頁]面|[网網][页頁]|程[序式]|[软軟][件體])/.test(next + (tokens[index + 2]?.origin ?? "")) || /^(?:[视視]窗|窗口|[页頁]面|[网網][页頁])$/.test(previous)) return "close";
      break;
    case "访问": case "訪問":
      if (/(?:[网網][站页頁路址]|[网網][络絡]|[页頁]面|[链鏈連连][接结結]|服[务務]器|[资資]料|文件|[数數][据據]|[权權]限)/.test(clause(tokens, index))) return "open";
      break;
    case "窗口":
      if (/^(?:[几幾一二两兩三四五六七八九十\d]?[号號]|售票|[挂掛][号號]|服[务務])$/.test(previous)
          || /(?:[签簽][证證]|改[签簽]|[办辦]理|排[队隊]|[买買取退售]票|[缴繳交][费費])/.test(clause(tokens, index))) return "counter";
      break;
    case "账号": case "帐号": case "帳號": case "賬號":
      if (/^(?:[删刪]|退出|登出)$/.test(previous)) return "profile";
      if (/(?:切[换換]|[注註][册冊]|登[录錄入]|[删刪]除|[注註][销銷]|被封|封了|申[请請]|找回|[这這那][个個]|[创創]建|[绑綁]定|申[诉訴])/.test(clause(tokens, index))) return "profile";
      break;
    case "登录": case "登錄":
      if (/^(?:[资資]料|[数數][据據]|[书書]目|[档檔]案|[条條]目)$/.test(next)) return "record";
      break;
    case "注销": case "註銷":
      if (/^[账帳賬帐][号號户戶]/.test(next)) return "account";
      break;
    case "失败": case "失敗":
      if (/^(?:登[录錄入]|[注註][册冊]|付款|支付|[连連]接|[载載]入|上[传傳]|下[载載]|[发發]送|保存|安[装裝]|[验驗][证證]|[请請]求|提交|操作|更新|[还還]原|[备備]份|解[锁鎖])$/.test(previous)) return "status";
      break;
    case "密码": case "密碼":
      if (/^(?:摩[尔爾]斯|[财財]富|流量|成功|暗[号號])$/.test(previous)) return "code";
      break;
    case "退出":
      if (/^(?:全[屏螢]|[游遊][戏戲]|程[序式]|[应應]用|系[统統]|[软軟][件體]|模式|房[间間])/.test(next)) return "screen";
      if (/^(?:登[录錄入]|[账帳賬][号號])/.test(next)) return "logout";
      break;
    case "起飞": case "起飛": {
      const text = clause(tokens, index);
      if (/(?:[飞飛][机機]|航班|跑道|[机機][场場]|[飞飛]行|[无無]人[机機]|延[误誤]|降落)/.test(text)) break;
      if (/(?:播放量|粉[丝絲]|流量|[销銷]量|股[价價]|[这這]局|[经經][济濟]|[装裝][备備]|[队隊]友|[满滿][级級]|拿一分)/.test(text)) return "surge";
      break;
    }
    case "损": case "損":
      if (/^(?:[我你他她][们們]?|人|[别別]人|朋友|同[学學])$/.test(next)) return "tease";
      if (/^(?:很|挺|太|真|可|好|[这這][么麼]|有[点點])$/.test(previous)) return "mean";
      break;
    case "小号": case "小號": {
      const text = clause(tokens, index);
      if (/(?:吹|[乐樂][队隊]|[乐樂]器|演奏|管[乐樂]|小[号號]手)/.test(text)) return "trumpet";
      if (/(?:[这這那]件|衣服|外套|[试試]穿|尺[码碼]|大[号號]|中[号號]|[颜顏]色|[裤褲]子|尺寸|鞋子)/.test(text)) return "size";
      if (/(?:[账賬帳][号號]|登[录錄入]|[注註][冊册]|[网網]友|私信|大[号號]被|[评評][论論]|[发發]帖|用小[号號][发發]|[开開建切换換]了?一?[个個]?小[号號]|[游遊][戏戲])/.test(text)) return "account";
      break;
    }
    case "马甲": case "馬甲": {
      const text = clause(tokens, index);
      if (/(?:衣服|穿|羽[绒絨]|保暖|毛衣|[这這那一]件|[风風]衣)/.test(text)) return "vest";
      if (/(?:[论論][坛壇]|[网網]友|[账賬帳][号號]|[网網]名|[换換披]了?[个個]?[马馬]甲|[认認]得你)/.test(text)) return "alias";
      break;
    }
    case "下饭": case "下飯": {
      const text = clause(tokens, index);
      if (/(?:炒肉|[这這道盘盤]菜|辣椒|[酱醬]菜|咸菜|鹹菜|米[饭飯]|[鱼魚]香|[饭飯]菜)/.test(text)) return "rice";
      if (/(?:操作|[这這]波|[队隊]友|失[误誤]|[这這那]局|[选選]手|[打玩]得|[这這]手)/.test(text)) return "blunder";
      if (/(?:[综綜][艺藝]|[节節]目|[视視][频頻]|[网網][剧劇]|[部追看][剧劇]|[动動]漫|[电電]影)/.test(text)) return "show";
      break;
    }
    case "拿捏":
      if (/被[^，。！？]{0,5}拿捏/.test(clause(tokens, index))) return "control";
      break;
    case "沙发": case "沙發":
      if (/(?:[抢搶]到?|坐等|前排|[评評][论論]|[发發]帖|[楼樓]主)/.test(clause(tokens, index))) return "first";
      break;
    case "盖楼": case "蓋樓":
      if (/(?:[评評][论論]|回复|回覆|[楼樓]主|抽[奖獎]|帖子|回帖|[签簽]到)/.test(clause(tokens, index))) return "replies";
      break;
    case "灌水":
      if (/(?:[评評][论論]|[剧劇]|第?几集|帖[子]?|[论論][坛壇]|群[里裡裏]|[频頻]道|刷屏|聊天|文章)/.test(clause(tokens, index))) return "filler";
      break;
    case "抽象": {
      const text = clause(tokens, index);
      if (/(?:概念|定[义義]|理[论論]|[艺藝][术術]|[绘繪][画畫]|抽象[画畫派]|具体|具體|思[维維]|代[码碼]|[数數][学學])/.test(text)) return "abstract";
      if (/(?:操作|玩法|搞抽象|[这這]波|[视視][频頻]|[弹彈]幕|整活|剪[辑輯]|[队隊]友|表情包)/.test(text)) return "weird";
      break;
    }
    case "天花板": {
      const text = clause(tokens, index);
      if (/(?:漏水|[灯燈]|油漆|[牆墙]|水印|房[间間]|[层層]高|天花板上|天花板掉)/.test(text)) return "ceiling";
      if (/(?:[颜顏]值|美食|夜宵|水平|[实實]力|性能|同[价價]位|[战戰]力|行[业業]|[领領]域|[游遊][戏戲]|同[类類]|天花板[级級])/.test(text)) return "best";
      break;
    }
    case "搬运": case "搬運": {
      const text = clause(tokens, index);
      if (/(?:家具|家[电電]|行李|箱子|[货貨]物|搬家|材料|搬[运運]工|搬[运運][费費])/.test(text)) return "carry";
      if (/(?:[视視][频頻]|影片|平台|作品|原[创創]|授[权權]|作者|转载|轉載|切片|剪[辑輯]|[账賬帳][号號]|原帖)/.test(text)) return "repost";
      break;
    }
    case "代餐":
      if (/(?:奶昔|[饭飯]|午餐|[饮飲]料|蛋白|[减減]肥|[饼餅]干|喝|代餐粉)/.test(clause(tokens, index))) return "meal";
      break;
    case "开荒": case "開荒":
      if (/(?:[农農]田|土地|种地|種地|耕[种種]|[垦墾]荒)/.test(clause(tokens, index))) return "land";
      if (/(?:副本|[游遊][戏戲]|[组組][队隊]|[团團][灭滅]|[开開]服|新服|新[区區]|武器|[队隊]友|攻略|[装裝][备備])/.test(clause(tokens, index))) return "progress";
      break;
    case "坐牢": {
      const text = clause(tokens, index);
      if (/(?:判|法院|入[狱獄]|[监監][狱獄]|犯罪|[诈詐][骗騙]|[违違]法|坐牢.{0,3}年|[偷抢搶]|[杀殺]人|[贪貪]污|警察|放出[来來]|出[狱獄])/.test(text)) return "prison";
      if (/(?:[这這那上下一]局|[游遊][戏戲]|排位|打野|上路|下路|中路|[队隊]友|排了半天|掉分|匹配|坐牢局)/.test(text)) return "grind";
      break;
    }
    case "省流":
      if (/(?:[网網]速|[数數][据據]|[网網]络|網絡|模式|[设設]置|流量|套餐)/.test(clause(tokens, index))) return "data";
      break;
    case "副本": {
      const text = clause(tokens, index);
      if (/(?:文件|合同|[备備]份|打印|[证證][书書]|[护護]照|[复複]印|原件|正本)/.test(text)) return "copy";
      if (/(?:打|刷|通[关關]|[开開]荒|[组組][队隊]|[进進]入|[团團][灭滅]|[游遊][戏戲]|掉落|[难難]度|[队隊]友|[装裝][备備]|攻略)/.test(text)) return "dungeon";
      break;
    }
    case "低下":
      if (/^(?:了)?[头頭]/.test(next + (tokens[index + 2]?.origin ?? "")) || /^[头頭]$/.test(previous)) return "lower";
      break;
  }
}
