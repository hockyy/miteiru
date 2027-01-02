import {cantoneseSpoken, japaneseSpoken, mandarinSpoken, type SpokenEntry} from "../dictionary/spoken";
import {cantoneseSpellingAliases, japaneseSpellingAliases, mandarinReadings, mandarinSplits, mandarinVariants, prefixes} from "../dictionary/studyPacks";
import {cantonesePhrases, japanesePhrases, mandarinPhrases, type LearnerPhrase} from "../dictionary/learnerPhrases";
import type {JyutpingResult} from "../handler/chinese";
import {splitOkuriganaCompact, type MiteiruJapaneseWordWithSeparations} from "../handler/languages/japaneseAnalysis";
import {formatJyutpingReading, formatPinyinReading} from "../handler/pinyinTones";
import {cantoneseUsage, cantoneseVariant, modifiesThing, separateCantoneseCompound} from "../language/cantoneseUsage";
import {beforeWrongResult, countsKinds, handVerb, knifeObject, mandarinReading, modalBeforeCome, reportsAbsence, startsHelping, waterSuggestion} from "../language/mandarinUsage";
import {cantonesePolyphone} from "../language/cantonesePolyphones";
import {polyphoneReading} from "../language/mandarinPolyphones";
import type {LinePinyin} from "../language/pinyin";
import {afterMonth, japaneseCount, japaneseDayKey} from "../language/japaneseNumbers";
import {cantoneseLoanContext, jyutpingUnits} from "../language/jyutpingReading";
import {changedTones, pinyinTone} from "../language/mandarinTones";
import {doubledJyutping, doubledPinyin} from "../language/doubledWords";

// Match whole tokens only. Prefer the longest entry (風呂キャンセル界隈
// over 風呂キャン), and never consume a learner's custom word.
type Match = Pick<LearnerPhrase, "surface" | "reading" | "pos"> & {basicForm?: string};

const personalToken = (token: {origin: string}) =>
  "userDictionaryId" in token || "userDictionarySource" in token;

function protectedToken(token: {origin: string}) {
  return !token.origin || personalToken(token) || "counterReading" in token;
}

function joiner<T extends {origin: string}>(
  prefix: ReadonlySet<string>,
  entries: ReadonlyMap<string, SpokenEntry>,
  phrases: ReadonlyMap<string, LearnerPhrase>,
  tokenFor: (row: Match, toneType: string) => T,
  canJoin: (word: string, next?: string, previous?: string, afterNext?: string) => boolean = canJoinJapaneseOrCantonese
) {
  return (tokens: T[], toneType = "num"): T[] => {
    const result: T[] = [];
    for (let i = 0; i < tokens.length; i++) {
      let surface = "";
      let best: Match | undefined;
      let end = i;
      for (let j = i; j < tokens.length; j++) {
        const token = tokens[j];
        // A standalone 一回戦 also carries a composed counter reading.
        // Allow the reviewed round to match just as it does in a sentence.
        if (protectedToken(token) && !(prefix === prefixes.ja && j > i &&
            token.origin === "回戦" && !personalToken(token))) break;
        surface += token.origin;
        if (prefix === prefixes.yue && /[A-Za-z]/.test(surface) && !cantoneseLoanContext(tokens, i, j)) {
          if (prefix.has(surface)) continue;
          break;
        }
        if (prefix === prefixes.zh && /^吃[鸡雞]$/.test(surface) && !battleRoyale(tokens, i, j)) continue;
        const alias = prefix === prefixes.ja ? japaneseSpellingAliases.get(surface)
          : prefix === prefixes.yue ? cantoneseSpellingAliases.get(surface) : undefined;
        const row = entries.get(alias ?? surface);
        // Keep native single-character readings unless explicitly overridden
        // (e.g. 嗨 as a greeting instead of the first syllable of 嗨喲).
        // A same-reading sense can reunite split words (大 / 獎).
        // Never replace a native reading on an intact word with that sense.
        if (row && !row.additionalReading && (!row.senseKeywords || row.joinWhenSplit && j > i) && (row.preferReading || Array.from(surface).length > 1)
            && canJoin(alias ?? surface, tokens[j + 1]?.origin, tokens[i - 1]?.origin, tokens[j + 2]?.origin)) {
          // A Mandarin entry may be indexed by both scripts. Keep the subtitle's spelling.
          best = surface === row.surface ? row : {...row, surface, basicForm: alias};
          end = j;
        } else {
          // Preserve native single-token analyses except for an isolated
          // exclamation (IPADIC calls うわっ！ a conjugation of 植わる).
          const phrase = phrases.get(alias ?? surface);
          const next = tokens[j + 1]?.origin;
          if (phrase && !phrase.parts && !phrase.definition && canJoin(alias ?? surface, next, tokens[i - 1]?.origin, tokens[j + 2]?.origin)
              && (j > i || alias || phrase.preferReading || (phrase.pos === "感動詞" && (!next || /^[\p{P}\s]/u.test(next))))) {
            best = surface === phrase.surface ? phrase : {...phrase, surface, basicForm: alias};
            end = j;
          }
        }
        if (!prefix.has(surface)) break;
      }
      if (!best) result.push(tokens[i]);
      else {
        const token = tokenFor(best, toneType);
        result.push(i === end ? {...tokens[i], ...token} : token);
      }
      i = end;
    }
    return result;
  };
}

function canJoinJapaneseOrCantonese(surface: string, next = "", previous = "", afterNext = "") {
  if (separateCantoneseCompound(surface, previous, next, afterNext)) return false;
  // A standalone うまっ！ can praise a play. In うまってる the small
  // っ belongs to the verb 埋まる, even if the next token starts with て.
  if (/^(?:うま|つよ|よわ)っ$/.test(surface) && next && !/^[\p{P}\s]/u.test(next)) return false;
  // Adverbial 一度以為 versus a unit in 升咗一度 or 一度電.
  if (surface === "一度") return !previous && !next ||
    /^(?:以為|諗住|打算|想|成為|懷疑|擔心|考慮|傳出|停止|暫停|中斷|關閉|受阻|跌|升|失去|領先|落後|被|有|冇)/.test(next);
  // A laugh is a separate reaction. Never absorb the directional へ
  // in a phrase such as 海へへんなものを持っていく.
  if (/^(?:え|て)?へへっ?$/.test(surface)) {
    return (!previous || /[\p{P}\s]$/u.test(previous)) && (!next || /^[\p{P}\s]/u.test(next));
  }
  // Keep a following kana word intact in 袋に入れたてぶくろ and
  // avoid treating something just acquired (手に入れた) as a drink.
  if (surface === "入れたて" || surface === "いれたて") {
    return !previous && !next || /^(?:の)?(?:お?茶|紅茶|緑茶|コーヒー|珈琲|こーひー|カフェラテ)/.test(next + afterNext)
      || /^(?:お?茶|紅茶|緑茶|コーヒー|珈琲)$/.test(previous) && (!next || /^(?:[\p{P}\s]|だ|で|よ|が|を)/u.test(next));
  }
  // Degree words can be identical to a verb stem. In 火を弱め、…
  // leave 弱め attached to 弱める. In 火は弱めで it is a setting.
  if (/^(?:強め|弱め|高め|低め|薄め|固め|暗め|明るめ|ぬるめ|速め|早め)$/.test(surface)) {
    return /^(?:の|に|で|です|でした|だ|だった|が|を|は|も|と|な|なら|じゃ|じゃない|か|かも|ね|よ)$/.test(next)
      || (previous !== "を" && (!next || /^[\p{P}\s]/u.test(next)));
  }
  // Some kana component names are also perfectly ordinary word sequences
  // (私のぶん, 雨がやまへん, まだれんしゅう中). Require a label or a writing cue.
  if (/^(?:のぶん|まだれ|やまへん|いとへん|めへん|たまへん)$/.test(surface)) {
    return !previous && !next || /[「『“]$/.test(previous) && /^[」』”]/.test(next)
      || /^(?:の(?:字|漢字|書き方|筆順|一画目)|という部首|とがんだれ)/.test(next + afterNext);
  }
  // Keep the short sign-off out of words like おつかい and おつまみ.
  if ((surface === "おつ" || surface === "すこ") && /^[ぁ-ゖ]/u.test(next)) return false;
  // あるある can be a reaction or a familiar situation (配信あるある).
  // In 問題のあるある人, the second ある introduces a certain person.
  if (surface === "あるある") {
    if (/^(?:に|が|も|の|を|で|から|ある)$/.test(previous) || next === "ある") return false;
    return !next || /^(?:[\p{P}\s]|だ|です|だっ|だろ|じゃ|ね|よ|な|って|と|の|が|は|に|を|も|ネタ)/u.test(next);
  }
  // A letter that identifies a group or a class isn't a special move.
  if (/^(?:[上下横]|通常)B$/.test(surface) && /^(?:組|班|席|棟|級|型|チーム|グループ)/.test(next)) return false;
  // Keep the verb stems in 作文を読み合い、… and 勝ち上がりました.
  // Only turn them into nouns when the following context permits a noun.
  if (surface === "読み合い" || surface === "勝ち上がり") {
    if (previous === "を" && surface === "読み合い") return false;
    return !next || /^(?:の|に|で|です|でした|だ|だった|が|を|は|も|と|なら|じゃ|じゃない|か|かも|ね|よ)$/.test(next)
      || /^[。！？!?]$/u.test(next);
  }
  if (surface === "入れ込み" || surface === "やり込み" || surface === "追い上げ") {
    if (previous === "を" || /^(?:ながら|すぎ|過ぎ|ま[すしせそ]|始め|続け|たい|たく|よう)/.test(next + afterNext)) return false;
    if (surface === "追い上げ" && previous !== "の" && /^(?:、|て|た|る|ら|ない|なかっ|ず)/.test(next)) return false;
  }
  // A standalone concession differs from それはそうとは限らない and それはそうではない.
  if (surface === "それはそう" && next && !/^(?:[\p{P}\s]|だ|です|な|ね|よ|か|じゃん)/u.test(next)) return false;
  if (surface === "それはそうと" && /^(は|も|言|い[うっわ])/.test(next)) return false;
  // Agreement is a complete reaction. The な in それなの？ or
  // それなんだけど links それ to the rest of the sentence.
  if (surface === "それな" && next && !/^[\p{P}\s]/u.test(next)) return false;
  if (surface === "ていうか" && (previous === "何" || previous === "なん")) return false;
  // A reaction beginning ってことは、… draws a conclusion. At the end of
  // a clause keep the grammar in 行くということはない and ってことは？.
  if (/^(?:って|て|という)ことは$/.test(surface)) {
    return (!previous || /[\p{P}\s]$/u.test(previous)) && !/^(?:ない|なく|ありま|なかっ)/.test(next);
  }
  // 荒らし as a disruptive user is a noun. Keep the verb stem in
  // 畑を荒らし、… and 荒らしに来た attached to 荒らす.
  if (surface === "荒らし" && (previous === "を" || /^(?:に来|に行|続け|始め|すぎ|まく|ながら|たが|やす|かけ)/.test(next + afterNext))) return false;
  // Keep a conversational いい / ね separate. The social reaction is a
  // noun in phrases like いいねを押す and いいねが増える.
  if (surface === "いいね") {
    const tail = next + afterNext;
    return /^(?:[をがもは]?(?:押|付け|つけ|増|減|もら|くれ|した|して|する|され)|の数|欄|数)/.test(tail);
  }
  // 唔係喎 is a correction, not 唔 followed by the reaction 係喎 "oh, right!".
  if (previous === "唔" && /^(係喎|係嘞|係囉)$/.test(surface)) return false;
  // Leave 下 "next" for the following time or ordinal expression.
  if (surface === "等下" && /^([一個場局次輪班集首位節年]|星期|禮拜)/.test(next)) return false;
  // 睇下路 is normally "watch where you're going". Avoid taking 下
  // from the preceding verb, or 野 from 野味 ("game meat").
  if (surface === "下路" && /^(睇|望|認|問|搵|試|行|停|等|查|睇睇)$/.test(previous)) return false;
  if (surface === "打野" && /^(味|豬|生|外)/.test(next)) return false;
  if (surface === "日內" && /^瓦/.test(next)) return false;
  // えっ + quotation particle と, as in えっと言った.
  if (surface === "えっと" && /^(言|い[っうわ]|聞|思|驚|叫)/.test(next)) return false;
  return true;
}

const matchJapaneseSpoken = joiner<MiteiruJapaneseWordWithSeparations>(prefixes.ja, japaneseSpoken, japanesePhrases,
  ({surface, reading, basicForm, pos = "その他"}) => ({
    origin: surface, hiragana: reading, basicForm: basicForm ?? surface, pos,
    separation: splitOkuriganaCompact(surface, reading)
  }));

export function joinJapaneseSpoken(tokens: MiteiruJapaneseWordWithSeparations[]) {
  const words = matchJapaneseSpoken(tokens);
  if (!words.some(word => /^[0-9０-９]/.test(word.origin) || word.origin.includes("月") || word.origin === "ぶっちゃけ")) return words;
  const out: MiteiruJapaneseWordWithSeparations[] = [];
  for (let i = 0; i < words.length; i++) {
    const word = words[i];
    const next = words[i + 1];
    // ぶっちゃけどう？ is an adverb. Give the existing conjugation parser
    // the verb stem in ぶっちゃけていい？ and ぶっちゃけた話.
    if (word.origin === "ぶっちゃけ" && next && !protectedToken(word) && !protectedToken(next)
        && japanesePhrases.has("ぶっちゃける")
        && /^(?:て|た|たい|たり|たら|ます|まし|れ|ない)$/.test(next.origin)
        && /^(?:助動詞|助詞)/.test(next.pos)) {
      out.push({...word, basicForm: "ぶっちゃける", pos: "動詞-自立"});
      continue;
    }
    const number = word.pos === "名詞-数" || word.origin === "何";
    if (number && next?.origin === "日" && word.hiragana && next.hiragana && afterMonth(out, out.length)
        && !protectedToken(word) && !protectedToken(next)) {
      const origin = word.origin + next.origin;
      const basicForm = origin === "何日" ? origin : japaneseDayKey(origin);
      if (basicForm) {
        const hiragana = word.hiragana + next.hiragana;
        out.push({origin, basicForm, hiragana, pos: "名詞-副詞可能", separation: splitOkuriganaCompact(origin, hiragana)});
        i++;
        continue;
      }
    }
    const split = number && next && (next.origin === "つ" || next.origin === "月") && !protectedToken(next);
    const origin = word.origin + (split ? next.origin : "");
    const count = !protectedToken(word) && japaneseCount(origin);
    if (count) {
      out.push({origin, ...count, separation: splitOkuriganaCompact(origin, count.hiragana)});
      if (split) i++;
    } else out.push(word);
  }
  return out;
}

type MandarinToken = {origin: string; pinyin?: string; part?: string; separation: Array<{main: string; pinyin?: string}>};

// 手机卡 is a SIM card, but 手机 / 卡了 describes a phone freezing.
const phoneLag = (surface: string, next = "", previous = "", afterNext = "") =>
  /^手[机機]卡$/.test(surface) && !/[张張]$/.test(previous) &&
  (/^(?:了|住|死|得|[顿頓]|不卡)/.test(next) || (next === "不" && afterNext === "卡"));

// A bare dictionary query may name the game. In a sentence require a
// gaming cue in the same clause before combining the ordinary 吃 and 鸡.
function battleRoyale(tokens: readonly {origin: string}[], start: number, end: number) {
  if (start === 0 && end === tokens.length - 1) return true;
  const stop = /[。！？!?，,；;：:\n]/u;
  const before = tokens.slice(Math.max(0, start - 6), start).map(t => t.origin).join("").split(stop).at(-1) ?? "";
  const after = tokens.slice(end + 1, end + 5).map(t => t.origin).join("").split(stop)[0];
  if (/^(?:蛋|肉|腿|翅|胸|爪|排|[块塊]|[汤湯]|柳|皮|米花|[杂雜胗肝心丝絲])/.test(after)
      || /(?:[饭飯]|晚餐|午餐|早餐|[餐食][厅廳堂]|外[卖賣]|[面麵][馆館]|菜[单單]|[烤炒炸蒸煮炖燉])/.test(before)) return false;
  return /(?:[这這上下一每几幾首末]把|局|[单双單雙四]排|上[线線]|[组組][队隊]|[队隊]友|[决決][赛賽胜勝]圈|[开開]黑|[游遊][戏戲]|[连連][胜勝]|[战戰][绩績]|玩)/.test(before)
    || /^(?:[游遊][戏戲]|[开開]黑|[组組][队隊]|[战戰][绩績]|[队隊]友|局|[手端][游遊])/.test(after);
}

function canJoinMandarin(surface: string, next = "", previous = "", afterNext = "") {
  if (surface === "真牛" && /^(?:逼|掰|批)$/.test(next)
    && (mandarinPhrases.has("牛" + next) || mandarinSpoken.has("牛" + next))) return false;
  if (surface === "不配" && /^(?:合|套|音|[备備]|置|送|戴)/.test(next)) return false;
  if (surface === "好意思" && previous === "不") return false;
  if (surface === "服了" || /^[认認]了$/.test(surface)) {
    if (/^(?:衣|西|校|[制礼禮]|[说說]|佩|舒|克|承|[确確]|不|否|辨|默|公)$/.test(previous)) return false;
    return !next || /^[\p{P}\s啊吧呀哦啦嘛呢哈]|^(?:我|你|您|他|她|[这這]事|自己|都|就|也)/u.test(next);
  }
  if (startsHelping(surface, previous, next, afterNext)) return false;
  // 戴上手套 and 选角度 put the boundary inside a plausible word.
  if (surface === "上手" && /^(?:[机機表套腕臂掌指]|提包|[动動]模式)/.test(next)) return false;
  if (/^[选選]角$/.test(surface) && /^(?:色|度|落)/.test(next)) return false;
  if (/^[对對]家$/.test(surface) && /^[里裡裏人庭长長乡鄉具境教属屬]/.test(next)) return false;
  if (surface === "同好" && /^(?:朋友|[几幾]|多|[众眾]多|[学學]|[处處]|事|人)/.test(next)) return false;
  if (surface === "真香" && /^(?:水|[烟煙]|港|蕉|味|料|[菇菜皂])/.test(next)) return false;
  if (surface === "省流" && /^量/.test(next)) return false;
  // 快进两秒 (fast-forward two seconds) vs 快进房间 (hurry in).
  if (/^快[进進]$/.test(surface) && /^(?:[来來去入门門群店屋城站]|房[间間]|教室|直播[间間]|[车車][厢廂]|[队隊]伍|[游遊][戏戲])/.test(next)) return false;
  if (surface === "快退" && /^(?:[出群货貨款票房伍掉钱錢回开開下去]|[游遊][戏戲]|[队隊]伍)/.test(next)) return false;
  if (surface === "收手" && /^(?:[机機]|[续續][费費]|[镯鐲]|表)/.test(next)) return false;
  if (/^上[强強]度$/.test(surface) && /^[加赶趕比跟算标標]$/.test(previous)) return false;
  if (/^[说說]中$/.test(surface) && /^[文国國午医醫心学學英间間]/.test(next)) return false;
  if (/^下[头頭]$/.test(surface) && /^(?:低|抬|点|點|摇|搖|转|轉|一)$/.test(previous)) return false;
  if (/^[种種][菜花田草树樹]$/.test(surface) && countsKinds(previous)) return false;
  // 大概率会赢 is an estimate. 多大概率 asks for the size of the chance.
  if (surface === "大概率" && previous === "多") return false;
  // 我去北京 and 你讓我去！ use the verb. Require an isolated reaction.
  const startsClause = !previous || /[。！？，、：；…“「『!?.,:;]$/u.test(previous);
  if (surface === "水吧" && waterSuggestion(previous)) return false;
  if (surface === "刀把" && knifeObject(previous, next, afterNext)) return false;
  // 我拧门把 (a handle) vs. 推开门把包拿进来 (a door followed
  // by the object marker). Keep the longer 门把手 available too.
  if (/^[门門]把$/.test(surface)) {
    return !next || /^[\p{P}\s]/u.test(next) || /^(?:上|下|的|旁|很|有[点點]|太|好|松|鬆|坏|壞|断|斷|掉|卡|生[锈鏽]|怎么|怎麼)/.test(next)
      || /^(?:[拧擰扭]|握住|抓住|握|抓|[换換]|[个個]|[旧舊新]|[装裝]上)$/.test(previous);
  }
  if (reportsAbsence(surface, previous, next)) return false;
  if (/^[过過]手$/.test(surface) && handVerb.test(previous)) return false;
  // 我不清楚 (I am unsure) vs 我看不清楚 (I can't see clearly).
  if (surface === "不清楚" && /^[看听聽]$/.test(previous)) return false;
  if (surface === "同人" && /^(?:[说說]|交往|打交道|[沟溝]通|相[处處]|交[谈談])/.test(next)) return false;
  // 把我当家人 is "treat me as family". A shop's 当家人 runs the shop.
  if (/^[当當]家人$/.test(surface) && /^[我你他她][们們]?$/.test(previous)) return false;
  if (/^[来來]吧$/.test(surface) && modalBeforeCome.test(previous)) return false;
  // Keep a reviewed affirmative-negative question open after segmentation.
  if (surface.startsWith("不") && previous && surface.startsWith("不" + previous)
      && mandarinPhrases.get(previous + surface)?.parts?.[1] === "不") return false;
  if (surface === "整出" && /^[戏戲]$/.test(next)) return false;
  if (surface === "一回" && next === "合") return false;
  if (/^高[一二三]$/.test(surface) && /^(?:[零一二三四五六七八九十百千万萬级級点點些倍]|厘米|公[分尺]|[个個]月)/.test(next)
      && !(/^[一二三四五六七八九十]+$/.test(next) && afterNext === "班")) return false;
  if (/^[来來][说說]$/.test(surface) && /^(?:[我你他她咱][们們]?|您|大家|自己|谁|誰)$/.test(previous)) return false;
  // 好的 as a reply is distinct from 好 + 的 in 好的办法 or 挺好的.
  if (surface === "好的") return startsClause && (!next || /^[\p{P}\s]/u.test(next));
  if (surface === "是吧") return previous !== "不" && (!next || /^[\p{P}\s]/u.test(next));
  if (surface === "想好" && /^(?:一[点點些]|[几幾]个|[几幾]個|多|久|看的|吃的)/.test(next)) return false;
  if (surface === "我去" || surface === "我靠") return startsClause && /^[！!，,？?…]/u.test(next);
  if (surface === "完了") return startsClause || /^(我|你|他|她|咱们|咱們|我们|我們|全|都|真|就|要)$/.test(previous);
  if (surface === "算了") return !next || /^[\p{P}\s]|^(吧|啊|啦|哎)/u.test(next);
  if (/^(好吧|行吧|[对對]吧|[对對]啊|好啦|[来來]吧|看吧)$/.test(surface)
      && /(?:不|没|沒|还|還|太|挺|很|更|最|别|別|未|真|蛮|蠻)$/.test(previous)) return false;
  if (surface === "走起" && /^[来來]/.test(next)) return false;
  if (surface === "是啥" && /^(?:[东東]西|玩意|意思|情[况況]|[时時]候)/.test(next)) return false;
  if (/^[还還]可以$/.test(surface) && next && !/^[\p{P}\s啊吧啦的哦嘛呢]/u.test(next)) return false;
  if (surface === "我天") return startsClause && (!next || /^[\p{P}\s啊呀哪]/u.test(next));
  if (/^[这這]波$/.test(surface) && /^(浪|海|潮|水|寒|疫|热|熱)/.test(next)) return false;
  if (/^[这這]回$/.test(surface) && /^(事|合|答|复|覆|復)/.test(next)) return false;
  if (/^有[点點][东東]西$/.test(surface)) return !next || /^[\p{P}\s啊呀哦喔呢嘛吧诶欸哈哎的]/u.test(next);
  if (/^[开開]大$/.test(surface) && (/^[会會门門车車灯燈笑声聲刀水点點一]/.test(next)
      || /(?:音量|音[乐樂]|[风風]扇|空[调調]|[声聲]音|水[龙龍][头頭]|[窗门門灯燈])$/.test(previous))) return false;
  if (/^再[来來]一把$/.test(surface) && next && !/^[\p{P}\s吗嗎吧啊呀嘛啦哈就再才]/u.test(next)) return false;
  if (/^明天[见見]$/.test(surface)) return !next || /^[\p{P}\s呀啊吧啦咯喽囉]/u.test(next);
  if (surface === "出盾" && (next.startsWith("牌") || /[掏拿抽取]$/.test(previous))) return false;
  // A request to type 1 in chat ends here. 扣一百分 is a deduction.
  if (surface === "扣一") return !next || /^[\p{P}\s呀啊哈吧哦喔啦的]/u.test(next);
  if (phoneLag(surface, next, previous, afterNext)) return false;
  // 这张卡包邮吗？ is a card with postage included, not a pack of cards.
  if (surface === "卡包" && /^[邮郵]/.test(next) && /[张張]$/.test(previous)) return false;
  if (/^十[连連]$/.test(surface) && /^[胜勝败敗]/.test(next)) return false;
  if (surface === "下包" && (/^[装裝裹含括]/.test(next) || /[放收拿摘卸落接]$/.test(previous))) return false;
  if (surface === "玩法" && /^[师師]$/.test(next)) return false;
  // 看下路 means to check the road. 走下路 can name the bottom lane.
  if (surface === "下路" && /^(?:看|瞧|查|[问問]|指|[认認]|找|让|讓)$/.test(previous)) return false;
  // 上B站 means visiting Bilibili. The button labels belong to game moves.
  if (/^[上下横橫]B$/.test(surface) && /^[站班点點线線座区區组組栋棟层層队隊盘盤卷键鍵型]/.test(next)) return false;
  if (surface === "空下" && /^[来來半一两兩几幾时時]/.test(next)) return false;
  if (/^[上下横橫][强強]$/.test(surface) && /^(度|制|迫|[调調]|烈)/.test(next)) return false;
  // 占点时间 / 空间 uses 点 as a quantity, unrelated to a game objective.
  if (/^[占佔][点點]$/.test(surface)) return !next || /^[\p{P}\s吧啊呀啦哦呢了的吗嗎]|^(?:模式|得分|成功|失[败敗])/u.test(next);
  if (surface === "加群" && /^(主|聊|[发發]|[组組])/.test(next)) return false;
  if (/^[错錯][过過]$/.test(surface) && beforeWrongResult.test(previous)) return previous === "看" && next === "的";
  // 一度以为 means "at one point". Keep the numeral separate for
  // temperature, angles and energy, including the 一 in 十一度.
  if (surface === "一度") return !previous && !next ||
    /^(?:以[为為]|想|打算|[计計][划劃]|[觉覺]得|[怀懷]疑|[担擔]心|考[虑慮]|成[为為]|[领領]先|落[后後]|很|非常|被|陷入|[处處]于|處於|失去|[暂暫]停|中[断斷]|停止|[关關][闭閉]|有[过過]|[没沒]有)/.test(next);
  if (surface === "拆包" && /^[装裝裹]/.test(next)) return false;
  // 手机上 / 投了票 and 下车后 / 投篮 both have a location or time
  // marker. Join a directional throw only with a clear move cue.
  if (/^[上下前后後]投$/.test(surface)) {
    return startsClause || /^(?:[个個]|[发發]|接|[他她我你再改]?用|使出|打出|[来來][个個]|再接|出|抓取|抓住|抓到)$/.test(previous)
      || /^(?:接|能[击擊]|起手|[连連]招|[击擊][飞飛])/.test(next)
      || (next === "能" && /^[击擊][杀殺飞飛]/.test(afterNext))
      || (previous === "靠" && /^(拿下|[击擊][杀殺])/.test(next));
  }
  return true;
}

const joinMandarin = joiner<MandarinToken>(prefixes.zh, mandarinSpoken, mandarinPhrases, ({surface, reading}, toneType) => {
  const syllables = changedTones(surface, reading.split(" ")).map(s => formatPinyinReading(s, toneType));
  return {
    origin: surface, pinyin: syllables.join(" "),
    separation: Array.from(surface, (main, i) => ({main, pinyin: syllables[i]}))
  };
}, canJoinMandarin);

function splitMandarinToken(token: MandarinToken, parts?: readonly string[]) {
  // A pack specifies words, not replacement readings. Keep the original
  // ruby groups so polyphones and tone display always follow the sentence.
  const lengths = parts ? parts.map(word => Array.from(word).length) : [token.separation.length - 1, 1];
  let start = 0;
  return lengths.map(length => {
    const separation = token.separation.slice(start, start + length);
    start += length;
    return {
      origin: separation.map(part => part.main).join(""),
      pinyin: separation.map(part => part.pinyin).join(" "),
      separation
    };
  });
}

function matchCounter(tokens: MandarinToken[], index: number) {
  const form = tokens[index].origin;
  return /^(?:一|两|兩)[场場把]$/.test(form) &&
    (/^(?:打|玩|再[来來]|[赢贏输輸])$/.test(tokens[index - 1]?.origin ?? "") ||
      /^(?:比[赛賽]|[游遊][戏戲]|[对對][决決]|排位|[团團][战戰])/.test(tokens[index + 1]?.origin ?? ""));
}

// Open a real word only where the neighbouring tokens and a longer
// dictionary match rule out its usual meaning.
function completesMandarinWord(tokens: MandarinToken[], i: number) {
  if (phoneLag(tokens[i].origin, tokens[i + 1]?.origin, tokens[i - 1]?.origin, tokens[i + 2]?.origin)) {
    return mandarinSpoken.has(tokens[i].origin) && !protectedToken(tokens[i + 1]);
  }
  // 去取 is also a dictionary word for accepting or rejecting. With a
  // parcel, meal, queue number or cash it is 去 + 取件 / 取餐 / 取号 / 取钱.
  if (tokens[i].origin === "去取" && /^(件|餐|[货貨号號钱錢])$/.test(tokens[i + 1]?.origin)) {
    const word = "取" + tokens[i + 1].origin;
    return !protectedToken(tokens[i + 1]) && (mandarinSpoken.has(word) || mandarinPhrases.has(word));
  }
  // 玩 / 法师 is "play a mage". Keep 玩法 (gameplay) everywhere else.
  if (tokens[i].origin === "玩法" && /^[师師]$/.test(tokens[i + 1]?.origin)) {
    return !protectedToken(tokens[i + 1]) && mandarinPhrases.has("法" + tokens[i + 1].origin);
  }
  // 一 / 拳击 / 飞 is a blow that sends someone flying. Preserve 拳击
  // "boxing" in every other case, including references to the sport.
  if (/^拳[击擊]$/.test(tokens[i].origin) && tokens[i - 1]?.origin === "一" && /^[飞飛]$/.test(tokens[i + 1]?.origin)) {
    return !protectedToken(tokens[i - 1]) && !protectedToken(tokens[i + 1])
      && mandarinSpoken.has(tokens[i].origin.slice(-1) + tokens[i + 1].origin);
  }
  // 插 / 上网 / 线 means plugging in a cable, not going online.
  if (/^上[网網]$/.test(tokens[i].origin) && /^(插|接|[连連]|[换換])$/.test(tokens[i - 1]?.origin)
      && /^[线線]$/.test(tokens[i + 1]?.origin)) {
    return !protectedToken(tokens[i - 1]) && !protectedToken(tokens[i + 1])
      && mandarinSpoken.has(tokens[i].origin.slice(-1) + tokens[i + 1].origin);
  }
  // 懂嗎 after 看 / 得 completes 看得懂. A standalone 懂嗎 stays intact.
  if (!/^懂[吗嗎]$/.test(tokens[i].origin) || i < 2) return false;
  const verb = tokens[i - 2], infix = tokens[i - 1];
  if (protectedToken(verb) || protectedToken(infix) || !/^[看听聽]$/.test(verb.origin)
      || !/^[得不]$/.test(infix.origin)) return false;
  const word = verb.origin + infix.origin + "懂";
  return mandarinSpoken.has(word) || mandarinPhrases.has(word);
}

// A quantity can absorb the first character of a compound (两倍 / 速,
// 一个打 / 包 / 盒). Only open that boundary if the remaining whole tokens
// actually complete a pack headword. Never split personal words.
export function joinMandarinSpoken(tokens: MandarinToken[], toneType = "num", line?: Pick<LinePinyin, "word" | "simplified">) {
  if (!mandarinSpoken.size && !mandarinPhrases.size) return tokens;
  const pieces: MandarinToken[] = [];
  nextToken: for (const [i, token] of tokens.entries()) {
    const parts = mandarinSplits.get(token.origin);
    const counter = matchCounter(tokens, i);
    const overlaps = completesMandarinWord(tokens, i);
    // 给我发 / 消息 opens into 给 / 我 / 发消息. A personal continuation
    // must not be absorbed, and 发件人 needs its own whole-span repair.
    if (/^[给給]我[发發]$/.test(token.origin) && tokens[i + 1] &&
        (protectedToken(tokens[i + 1]) || tokens[i + 1].origin === "件人")) {
      pieces.push(token);
      continue;
    }
    const quantity = /^([零〇一二两兩三四五六七八九十百几幾\d]+(?:[个個]|(?=倍)))(\p{Script=Han})$/u.exec(token.origin);
    if (!(parts || counter || quantity || overlaps) || protectedToken(token) || token.separation.length !== Array.from(token.origin).length
        || token.separation.map(part => part.main).join("") !== token.origin) {
      pieces.push(token);
      continue;
    }
    if (parts || overlaps || (counter && !mandarinSpoken.has(token.origin) && !mandarinPhrases.has(token.origin))) {
      pieces.push(...splitMandarinToken(token, parts));
      continue;
    }
    if (quantity) {
      let suffix = quantity[2];
      for (let j = i + 1; j < tokens.length && prefixes.zh.has(suffix); j++) {
        const next = tokens[j];
        if (protectedToken(next)) break;
        suffix += next.origin;
        const phrase = mandarinPhrases.get(suffix);
        if (mandarinSpoken.has(suffix) || (phrase && !phrase.parts && !phrase.definition)) {
          pieces.push(...splitMandarinToken(token));
          continue nextToken;
        }
      }
    }
    pieces.push(token);
  }
  const words = joinMandarin(pieces, toneType);
  let end = 0;
  for (let i = 0; i < words.length; i++) {
    const word = words[i];
    const start = end;
    const length = word.origin.length > 1 ? Array.from(word.origin).length : 1;
    end += length;
    if (protectedToken(word)) continue;
    const variant = mandarinVariants.get(word.origin);
    const phrase = mandarinPhrases.get(word.origin);
    // The context comes first, then the reviewed words, then what the dictionary lists for the whole word
    // and the usual reading of a character that is a word of its own.
    const reading = mandarinReading(words, i) ?? mandarinReadings.get(word.origin)
      ?? (variant && (mandarinReadings.get(variant) ?? mandarinSpoken.get(variant)?.reading))
      ?? (line && !phrase?.parts ? phrase?.reading : undefined)
      ?? (line && length === 1 ? polyphoneReading(word.origin, line.simplified, start) : undefined);
    const syllables = ((reading && length > 1 ? changedTones(word.origin, reading.split(" ")) : reading?.split(" ")) ?? (length > 1 && (!mandarinSpoken.has(word.origin) || mandarinSpoken.get(word.origin)!.senseKeywords) ? line?.word(start, length) : undefined))
      ?.map(s => formatPinyinReading(s, toneType));
    const spoken = length === 4 && !mandarinSpoken.has(word.origin)
      ? doubledPinyin(word.origin, syllables ?? word.separation.map(part => part.pinyin))?.map(s => formatPinyinReading(s, toneType)) ?? syllables : syllables;
    if (!spoken) continue;
    words[i] = {...word, pinyin: spoken.join(" "), separation: Array.from(word.origin, (main, j) => ({main, pinyin: spoken[j]}))};
  }
  // A phrase that reaches over a word's edge can leave 一 in its first tone: 放假 | 一 天 was read as 假一赔十.
  for (const [i, word] of words.entries()) {
    const next = words[i + 1];
    if (!line || word.origin !== "一" || protectedToken(word) || pinyinTone(word.pinyin ?? "") !== 1 || !next?.pinyin
        || /[第周週期拜初月零〇一二三四五六七八九十百千万萬亿億\d]$/u.test(words[i - 1]?.origin ?? "")
        // 一是很忙，二是没空 counts.
        || /^[月号號日是一二三四五六七八九十\d]/u.test(next.origin) || words[i - 1]?.origin === "其") continue;
    const following = pinyinTone(next.pinyin.split(" ")[0]);
    if (!following) continue;
    const pinyin = formatPinyinReading(following === 4 || following === 5 ? "yi2" : "yi4", toneType);
    words[i] = {...word, pinyin, separation: [{main: word.origin, pinyin}]};
  }
  return words;
}

function cantoneseReading({surface, reading}: Match, toneType: string): JyutpingResult {
  const syllables = reading.split(" ").map(s => formatJyutpingReading(s, toneType));
  const units = jyutpingUnits(surface);
  let offset = 0;
  return {
    origin: surface, jyutping: syllables.join(" "),
    separation: units.map(main => {
      const count = /^[A-Za-z]/.test(main) ? syllables.length - units.length + 1 : 1;
      const start = offset;
      offset += count;
      return {main, jyutping: count === 1 ? syllables[start] : syllables.slice(start, offset).join(" ")};
    })
  };
}
const joinCantonese = joiner<JyutpingResult>(prefixes.yue, cantoneseSpoken, cantonesePhrases, cantoneseReading);

// The word 嘅嘢 ge2 je5 has a derogatory sense. In 我買嘅嘢 "what I bought"
// the native reading ge3 marks the modifier 嘅. Keep 嘢 clickable as "thing".
function separateModifier(tokens: JyutpingResult[], toneType: string) {
  if (!tokens.some(t => t.origin === "嘅嘢")) return tokens;
  return tokens.flatMap((token, i) => {
    const previous = tokens[i - 1];
    if (token.origin !== "嘅嘢" || !previous || !modifiesThing(previous.origin, previous.part)
        || "userDictionaryId" in token || "userDictionarySource" in token
        || token.jyutping !== formatJyutpingReading("ge3", toneType) + " " + formatJyutpingReading("je5", toneType)
        || token.separation.length !== 2) return [token];
    return token.separation.map((syllable, j) => ({
      origin: syllable.main, part: j ? "n" : "k", jyutping: syllable.jyutping!, separation: [syllable]
    }));
  });
}

/** With the whole `line` the characters that stand alone take the reading their neighbours call for. */
export function joinCantoneseSpoken(tokens: JyutpingResult[], toneType = "num", line?: string) {
  const words = separateModifier(joinCantonese(tokens, toneType), toneType);
  const chars = line === undefined ? undefined : Array.from(line);
  let at = 0;
  for (let i = 0; i < words.length; i++) {
    const word = words[i];
    const start = at;
    at += word.origin.length > 1 ? Array.from(word.origin).length : 1;
    if (protectedToken(word) || word.origin.length === 1 && /[\p{P}\p{Z}]/u.test(word.origin)) continue;
    const usage = cantoneseUsage(words, i);
    const reading = cantoneseVariant(word.origin, usage)?.reading
      ?? (chars && cantonesePolyphone(word.origin, chars, start, () => word.separation.map(part => part.jyutping).join(" "), words[i + 1]))
      ?? (at - start === 4 ? doubledJyutping(word.origin, word.separation.map(part => part.jyutping ?? ""))?.join(" ") : undefined);
    if (!reading) continue;
    words[i] = {...word, ...cantoneseReading({surface: word.origin, reading}, toneType)};
  }
  return words;
}
