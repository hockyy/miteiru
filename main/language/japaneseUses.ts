/**
 * Everyday Japanese words that a dictionary's order explains badly. Several kana words share a spelling with one that
 * is mostly written in kanji (きのう with 機能, せい with 性), some change with the word beside them (着いたばかり,
 * 出かけるところ), and some open with a sense few people mean today (すごい "terrible").
 */
export interface JapaneseUse {
  /** The sense that fits, by its first gloss. */
  gloss: RegExp;
  pos?: RegExp;
  /** The word as it stands in the line, how it is read there, and its neighbours. Of punctuation only brackets and ・ count. */
  written?: RegExp;
  reading?: RegExp;
  before?: RegExp;
  after?: RegExp;
  /** The few words in front of it. */
  lead?: RegExp;
  /** The headword that holds the sense, when it isn't the token itself. */
  lookup?: string;
  /** What a subtitle says of it in short, and behind a negative ending. */
  hint?: readonly [string, string?];
}

const noun = /^名詞/;
/** What follows 大変 when it is hard, and いや when something is disliked. */
const predicate = "(?:な|なの|なん|なら|だ|だっ.*|です|でし.*|で|に|そう.*|さ|の|じゃ.*|や|やっ.*|ね|よ|わ|は|が|も|を|か|と|だろ.*|らしい|みたい|かも.*|って|けど.*|けれど.*|から|し|まで|より|すぎ.*|過ぎ.*)";
/** Talk that is well done, unlike a tasty meal. */
const skill = "(?:口先|口|話|話術|歌|腕|絵|字|演技|芝居|運転|英語|日本語|やり方|使い方|教え方|言い方|ギター|ピアノ)";
/** 三つ is three before it is "three years of age". */
const numbers = Object.fromEntries("one two three four five six seven eight nine".split(" ").map((english, index) => [`${"一二三四五六七八九"[index]}つ`, [{gloss: new RegExp(`^${english}$`)}]]));
const hard: readonly JapaneseUse[] = [{pos: /^副詞/, gloss: /^very/}, {after: new RegExp(`^(?!${predicate}$).`), gloss: /^very/}, {gloss: /^difficult/}];
const USES: Readonly<Record<string, readonly JapaneseUse[]>> = {
  ...numbers,
  三つ子: [{gloss: /^triplets/}],
  はず: [{gloss: /^should \(be\)/}],
  // それは草 and 草生える laugh. 草が伸びる is grass.
  草: [{after: /^(?:生え|はえ|不可避)/, gloss: /^LOL/}, {before: /^$|(?:て|で|の|は|すぎ|過ぎ|[るたん])$/, after: /^$/, gloss: /^LOL/}],
  実況: [{before: /ゲー?ム?$|プレイ$/, gloss: /^Let's Play/}, {gloss: /^reporting live/}],
  やばい: [{gloss: /^crazy/}],
  た: [{pos: /^助動詞/, gloss: /^did$/}],
  ねえ: [{before: /^$/, after: /^(?!(?:よ|わ|な|ん|の|だろ.*|から|けど|ぞ|ぜ|し|か|のか|って)$)/, gloss: /^hey$/}],
  ねー: [{before: /^$/, gloss: /^hey$/}],
  他: [{reading: /^ほか/, after: /^に$/, gloss: /^besides/}, {reading: /^ほか/, gloss: /^another \(person/}],
  ほか: [{after: /^に$/, gloss: /^besides/}, {gloss: /^another \(person/}],
  間: [
    {reading: /^あいだ/, lead: /(?:[るただい]|この|その|あの|もの|[年月日週]間?|時間|しばらくの|少しの|夏の|冬の|休みの|留守の|授業の)$/, gloss: /^period of time/},
    {reading: /^あいだ/, gloss: /^between/}
  ],
  方: [{reading: /^かた/, pos: /接尾/, gloss: /^method of/}, {reading: /^かた/, pos: noun, gloss: /^person$/}],
  かた: [{pos: /接尾|非自立/, lead: /[いきしちにひみりぎじびえけせてねへめれげぜべ]$/, gloss: /^method of/, lookup: "方"}],
  君: [{reading: /^きみ/, gloss: /^you$/}],
  位: [{reading: /^[くぐ]らい/, gloss: /^approximately/, lookup: "くらい"}],
  日: [{reading: /^(?:にち|か)/, lead: /(?:[二三四五六七八九2-9２-９][、,，・][二三四五六七八九0-9０-９]|数|何)$/, gloss: /^counter for days/}],
  得る: [{lead: /ざるを$/, gloss: /^to be able to/, hint: ["can", "can't"]}, {pos: /非自立|接尾/, gloss: /^to be able to/, hint: ["can", "can't"]}],
  公: [{before: /[ァ-ヺー]$/, gloss: /^duke/}],
  よろしく: [{gloss: /^best regards/}],
  また: [{before: /^$/, after: /^$/, gloss: /^and$/}, {gloss: /^again/}],
  すぎる: [{before: /^に$/, written: /(?:ない|なかった|ません|ず|ぬ)/, gloss: /^to be no more than/, hint: ["no more than"]}, {before: /^(?:$|[をがはもに]$|から$|まで$)/, gloss: /^to pass through/}, {gloss: /^to be excessive/}],
  過ぎる: [{before: /^に$/, written: /(?:ない|なかった|ません|ず|ぬ)/, gloss: /^to be no more than/, hint: ["no more than"]}, {before: /^(?:$|[をがはもに]$|から$|まで$|時$|年$|月$|日$|分$|歳$)/, gloss: /^to pass through/}, {gloss: /^to be excessive/}],
  ライブ: [{after: /^(?:配信|カメラ|映像|中継|感|ストリーム|チャット)/, gloss: /^live \(/}, {gloss: /^live performance/}],
  名: [{pos: /助数詞/, gloss: /^counter for people/}, {after: /^(?:場面|シーン|曲|作|言|勝負|台詞|セリフ|コンビ|演技)/, gloss: /^famous/}],
  あと: [
    {after: /^(?:[\d０-９一二三四五六七八九十百千何数]|少し|ちょっと|もう|わずか|ほんの)/, gloss: /^more \(/}, {before: /^$/, gloss: /^also$/},
    {gloss: /^after$/}
  ],
  後: [{gloss: /^after$/}],
  やつ: [{gloss: /^fellow/}],
  元: [{after: /^(?!$|[のはがをにもとでへ、]$|から|より|まで|通り|どおり|取れ|手$)/, gloss: /^former/}],
  いや: [{before: /^$/, after: new RegExp(`^(?!${predicate}$)`), gloss: /^no$/}, {pos: /^(?:接続詞|感動詞)/, gloss: /^no$/}],
  金: [{before: /^[(（・]$/, after: /^[)）・]/, gloss: /^Friday/}],
  わけ: [{gloss: /^conclusion from/}],
  せい: [{gloss: /^consequence/}],
  いつか: [{gloss: /^sometime/}],
  きのう: [{gloss: /^yesterday/}],
  いける: [
    // 行かないといけない has to go. 触ってはいけない must not.
    {written: /^いけ(?:な[いかくけ]|ませ|ね[えぇー]?|ん|ず)/, lead: /(?:な(?:い|く)(?:と|ては|ちゃ)|なけれ?ば|なきゃ|なけりゃ|ねば)$/, gloss: /^have to/, lookup: "なければいけない", hint: ["have to"]},
    {written: /^いけ(?:な[いかくけ]|ませ|ね[えぇー]?|ん|ず)/, lead: /(?:[てで](?:は|も)?|ちゃ|じゃ)$/, gloss: /^must not/, lookup: "いけない"},
    {written: /^いけ(?:な[いかくけ]|ませ|ね[えぇー]?|ん|ず)/, before: /^(?!(?:に|へ|まで)$)/, gloss: /^bad$/, lookup: "いけない"},
    {gloss: /^to be good \(at\)/}
  ],
  とこ: [{gloss: /^place/}],
  もん: [{pos: /^助詞/, gloss: /^indicates reason/}, {pos: noun, gloss: /^thing/}],
  ふり: [{gloss: /^pretence/}],
  そば: [{before: /^(?:の|この|その|すぐ)$/, gloss: /^near/}, {after: /^(?:に|へ|から)$/, gloss: /^near/}],
  うち: [
    {before: /(?:い|る|た|ない)$/, after: /^(?:に|は)$/, gloss: /^while/}, {before: /^の$/, after: /^(?:で|の|から)$/, gloss: /^among/},
    {before: /^(?:の|その|この|今の)$/, after: /^(?:の|で)$/, gloss: /^among/}, {before: /^その$/, gloss: /^before very long/, lookup: "そのうち"},
    {pos: noun, gloss: /^one's home/}
  ],
  よる: [{pos: /^動詞/, gloss: /^to be due to/}],
  ばかり: [{before: /[ただ]$/, gloss: /^just \(finished/}],
  ところ: [{before: /[ただ]$/, after: /^(?:だ|です|だった|でした|に|で|へ|なの|な)$/, gloss: /^was just doing/},
    {before: /[うくぐすつぬぶむる]$/, after: /^(?:だ|です|だった|でした|なの|な)$/, gloss: /^about to/}],
  そう: [{pos: /特殊-助動詞語幹/, gloss: /\b(?:hear|said|say)\b/, lookup: "そうだ"}, {pos: /助動詞語幹/, gloss: /^appearing that/}],
  くせ: [{before: /(?:の|な|る|た|い)$/, after: /^に$/, gloss: /^and yet/, lookup: "くせに"}],
  ため: [{gloss: /^sake/}],
  為: [{gloss: /^sake/}],
  おかげ: [{gloss: /^assistance/}],
  にくい: [{pos: /非自立|接尾/, gloss: /^difficult to/}],
  だい: [{before: /^(?:どう|なん|なに|何|誰|だれ|どこ|いつ|なぜ|そう|ん|の)$/, gloss: /^is it\?/, lookup: "だい"}],
  いえ: [{pos: /^(?:接続詞|感動詞)/, gloss: /^no$/}],
  そりゃ: [{gloss: /^that is/}],
  わし: [{gloss: /^I$/}],
  よせ: [{pos: noun, gloss: /^to cease/, lookup: "よす"}],
  おい: [{pos: noun, after: /^(?:が|は|の|を|と|に|も)$/, gloss: /^nephew/}, {gloss: /^hey!/}],
  ちくしょう: [{gloss: /^damn it/}],
  せる: [{gloss: /causative/}],
  ごめん: [{after: /^(?:だ|です|な|の|は)$/, pos: noun, gloss: /^not wanting/}, {gloss: /^I'm sorry/}],
  ちゃ: [{pos: /^助詞/, gloss: /^if \(an action/}],
  くん: [{gloss: /^Mr/}],
  ちゃん: [{gloss: /^suffix for/}],
  いずれ: [{pos: /^副詞/, gloss: /^sooner or later/}],
  いかん: [{gloss: /^bad/}],
  いかが: [{gloss: /^how$/}],
  かも: [{after: /^(?:を|が|の|肉|鍋|南蛮)$/, gloss: /^duck/}, {gloss: /^may$/}],
  まわり: [{gloss: /^surroundings/}],
  とおり: [{before: /(?:[のただるいう]|その|この|あの)$/, gloss: /^the same status/}],
  通り: [{before: /(?:[のただるいう]|その|この|あの)$/, after: /^(?:に|だ|です|の|で|、|だった|、?)$/, gloss: /^the same status/}],
  ええ: [{pos: /^形容詞/, after: /^(?:な|やん?|ねん|わ|で|か|よ|と|の|ん|(?!言|い)[\p{Script=Han}ァ-ヺ])/u, gloss: /^good$/}, {gloss: /^yes$/}],
  な: [{pos: /^助詞-終助詞/, before: /[うくぐすつぬぶむるん]$/, gloss: /^don't/}],
  ちょ: [{gloss: /^hey$/}],
  どっか: [{gloss: /^somewhere/}],
  により: [{gloss: /^according to/}],
  開く: [{reading: /^ひら/, lead: /(?:会|会議|会見|パーティー?|宴|祭り?|展|コンサート|ライブ|イベント|教室|式|セミナー|オフ会)を$/, gloss: /^to hold/}],
  にわたる: [{gloss: /^throughout/, lookup: "にわたって"}],
  わたし: [{gloss: /^I$/}],
  まじ: [{gloss: /^serious/}],
  人: [{before: /[一二三四五六七八九十百千何数0-9０-９]$/, gloss: /^counter for people/}],
  ぶり: [{before: /(?:年|月|日|週|間|久し)$/, gloss: /^after \(period/}],
  つる: [{before: /^(?:足|脚|手|ふくらはぎ|が)$/, written: /^つ[っりらる]/, gloss: /^to cramp/}],
  空く: [
    {lead: /(?:腹|なか|はら)[がはも]?$/, written: /^空[いか]/, gloss: /^to be hungry/}, {reading: /^あ/, lead: /穴[がはも]?$/, gloss: /^to open/, hint: ["to open"]},
    {reading: /^あ/, gloss: /^to be vacant/}
  ],
  うまい: [{written: /く/, gloss: /^skillful/}, {before: /^が$/, gloss: /^skillful/}, {lead: new RegExp(`${skill}[のはも]?$`), gloss: /^skillful/}, {gloss: /^delicious/}],
  いかれる: [{gloss: /crazy/}],
  イカれる: [{gloss: /crazy/, lookup: "いかれる"}],
  だれか: [{gloss: /^someone/}],
  かぜ: [{before: /^(?:の|お)$/, gloss: /cold$/}],
  スゴイ: [{written: /ク$|く$/, gloss: /^to a great extent/}, {gloss: /^amazing/}],
  かい: [{before: /[るたいだの]$/, gloss: /^yes\?/}],
  しま: [{gloss: /^island/}],
  かつら: [{gloss: /^wig/}],
  くず: [{gloss: /^waste/}],
  あう: [{pos: /非自立|接尾/, gloss: /^to do \.\.\. to each other/, lookup: "合う"}, {gloss: /^to meet/}],
  あたり: [{pos: noun, gloss: /neighbou?rhood/}],
  すごい: [{written: /く$/, gloss: /^to a great extent/}, {gloss: /^amazing/}],
  凄い: [{written: /く$/, gloss: /^to a great extent/}, {gloss: /^amazing/}],
  大変: hard,
  たいへん: hard,
  まさか: [{gloss: /^by no means/}]
};

export interface JapaneseLineContext {
  pos?: string;
  /** The dictionary form. */
  surface?: string;
  written?: string;
  /** Kana of the word as it stands in the line. */
  reading?: string;
  /** The words beside it: "" at either end, and undefined where nothing is known of the line. */
  previous?: string;
  next?: string;
  lead?: string;
  /** The use found before, for a request that leaves the line behind. */
  use?: number;
}

/** What stands beside the word at `index`. `text` gives the line's pieces, and undefined beyond its ends. */
export const besideWord = (text: (index: number) => string | undefined, index: number): Pick<JapaneseLineContext, "previous" | "next" | "lead"> => {
  // The brackets of a date, 5日（金）, say as much as a word does.
  const says = (piece: string | undefined) => piece !== undefined && (/[\p{L}\p{N}]/u.test(piece) || /^[()（）・]/.test(piece)) ? piece : "";
  let lead = "";
  for (let at = index - 1; at >= index - 4 && /[\p{L}\p{N}、，,・]/u.test(text(at) ?? ""); at--) lead = text(at) + lead;
  return {previous: says(text(index - 1)), next: says(text(index + 1)), lead};
};

const fits = (rule: RegExp | undefined, text: string | undefined) => !rule || text !== undefined && rule.test(text);

/** Which of its reviewed uses a word has in a line. */
export const japaneseUseIndex = ({pos = "", surface = "", written = "", reading, previous, next, lead}: JapaneseLineContext): number | undefined => {
  if (!Object.hasOwn(USES, surface)) return;
  const index = USES[surface].findIndex((use) => fits(use.pos, pos) && fits(use.written, written) && fits(use.reading, reading)
    && fits(use.before, previous) && fits(use.after, next) && fits(use.lead, lead));
  return index < 0 ? undefined : index;
};

/** The reviewed use a word has in a line. */
export const japaneseUse = (context: JapaneseLineContext): JapaneseUse | undefined => {
  const index = context.use ?? japaneseUseIndex(context);
  return index === undefined || !Object.hasOwn(USES, context.surface ?? "") ? undefined : USES[context.surface!][index];
};
