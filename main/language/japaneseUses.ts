/**
 * Everyday Japanese words that a dictionary's order explains badly. Several kana words share a spelling with one that
 * is mostly written in kanji (きのう with 機能, せい with 性), some change with the word beside them (着いたばかり,
 * 出かけるところ), and some open with a sense few people mean today (すごい "terrible").
 */
export interface JapaneseUse {
  /** The sense that fits, by its first gloss. */
  gloss: RegExp;
  pos?: RegExp;
  /** The word as it stands in the line, and its neighbours. Of punctuation only brackets and ・ count. */
  written?: RegExp;
  before?: RegExp;
  after?: RegExp;
  /** The headword that holds the sense, when it isn't the token itself. */
  lookup?: string;
}

const noun = /^名詞/;
/** 三つ is three before it is "three years of age". */
const numbers = Object.fromEntries("one two three four five six seven eight nine".split(" ").map((english, index) => [`${"一二三四五六七八九"[index]}つ`, [{gloss: new RegExp(`^${english}$`)}]]));
const USES: Readonly<Record<string, readonly JapaneseUse[]>> = {
  ...numbers,
  三つ子: [{gloss: /^triplets/}],
  はず: [{gloss: /^should \(be\)/}],
  // それは草 and 草生える laugh. 草が伸びる is grass.
  草: [{after: /^(?:生え|はえ|不可避)/, gloss: /^LOL/}, {before: /^$|(?:て|で|の|は|すぎ|過ぎ|[るたん])$/, after: /^$/, gloss: /^LOL/}],
  実況: [{before: /ゲー?ム?$|プレイ$/, gloss: /^Let's Play/}, {gloss: /^reporting live/}],
  やばい: [{gloss: /^crazy/}],
  よろしく: [{gloss: /^best regards/}],
  また: [{before: /^$/, after: /^$/, gloss: /^and$/}, {gloss: /^again/}],
  すぎる: [{before: /^(?:$|[をがはもに]$|から$|まで$)/, gloss: /^to pass through/}, {gloss: /^to be excessive/}],
  過ぎる: [{before: /^(?:$|[をがはもに]$|から$|まで$|時$|年$|月$|日$|分$|歳$)/, gloss: /^to pass through/}, {gloss: /^to be excessive/}],
  ライブ: [{after: /^(?:配信|カメラ|映像|中継|感|ストリーム|チャット)/, gloss: /^live \(/}, {gloss: /^live performance/}],
  名: [{pos: /助数詞/, gloss: /^counter for people/}, {after: /^(?:場面|シーン|曲|作|言|勝負|台詞|セリフ|コンビ|演技)/, gloss: /^famous/}],
  あと: [
    {after: /^(?:[\d０-９一二三四五六七八九十百千何数]|少し|ちょっと|もう|わずか|ほんの)/, gloss: /^more \(/}, {before: /^$/, gloss: /^also$/},
    {gloss: /^after$/}
  ],
  後: [{gloss: /^after$/}],
  やつ: [{gloss: /^fellow/}],
  元: [{after: /^(?!$|[のはがをにもとでへ、]$|から|より|まで|通り|どおり|取れ|手$)/, gloss: /^former/}],
  いや: [{before: /^$/, gloss: /^no$/}],
  金: [{before: /^[(（・]$/, after: /^[)）・]/, gloss: /^Friday/}],
  わけ: [{gloss: /^conclusion from/}],
  せい: [{gloss: /^consequence/}],
  いつか: [{gloss: /^sometime/}],
  きのう: [{gloss: /^yesterday/}],
  いける: [{gloss: /^to be good \(at\)/}],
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
  ええ: [{pos: /^形容詞/, gloss: /^good$/}],
  な: [{pos: /^助詞-終助詞/, before: /[うくぐすつぬぶむるん]$/, gloss: /^don't/}],
  ちょ: [{gloss: /^hey$/}],
  どっか: [{gloss: /^somewhere/}],
  により: [{gloss: /^according to/}],
  わたし: [{gloss: /^I$/}],
  まじ: [{gloss: /^serious/}],
  人: [{before: /[一二三四五六七八九十百千何数0-9０-９]$/, gloss: /^counter for people/}],
  ぶり: [{before: /(?:年|月|日|週|間|久し)$/, gloss: /^after \(period/}],
  つる: [{before: /^(?:足|脚|手|ふくらはぎ|が)$/, written: /^つ[っりらる]/, gloss: /^to cramp/}],
  空く: [{before: /^(?:お腹|おなか|腹|はら|小腹|が|も)$/, written: /^空い/, gloss: /^to be hungry/}],
  うまい: [{written: /く/, gloss: /^skillful/}, {before: /^が$/, gloss: /^skillful/}, {gloss: /^delicious/}],
  いかれる: [{gloss: /crazy/}],
  イカれる: [{gloss: /crazy/, lookup: "いかれる"}],
  だれか: [{gloss: /^someone/}],
  オレ: [{gloss: /^I$/, lookup: "おれ"}],
  リス: [{gloss: /^squirrel/, lookup: "りす"}],
  サル: [{gloss: /^monkey/, lookup: "さる"}],
  ウマ: [{gloss: /^horse/, lookup: "うま"}],
  イス: [{gloss: /^chair/, lookup: "いす"}],
  モノ: [{gloss: /^thing/, lookup: "もの"}],
  ハズ: [{gloss: /^should \(be\)/, lookup: "はず"}],
  カゼ: [{gloss: /^\(common\) cold|^cold/, lookup: "かぜ"}],
  かぜ: [{before: /^(?:の|お)$/, gloss: /cold$/}],
  スゴイ: [{written: /ク$|く$/, gloss: /^to a great extent/}, {gloss: /^amazing/}],
  ウマイ: [{gloss: /^delicious/, lookup: "うまい"}],
  イタイ: [{gloss: /^painful/, lookup: "いたい"}],
  かい: [{before: /[るたいだの]$/, gloss: /^yes\?/}],
  しま: [{gloss: /^island/}],
  かつら: [{gloss: /^wig/}],
  くず: [{gloss: /^waste/}],
  あう: [{gloss: /^to meet/}],
  あたり: [{pos: noun, gloss: /neighbou?rhood/}],
  すごい: [{written: /く$/, gloss: /^to a great extent/}, {gloss: /^amazing/}],
  凄い: [{written: /く$/, gloss: /^to a great extent/}, {gloss: /^amazing/}],
  大変: [{pos: /^副詞/, gloss: /^very/}, {gloss: /^difficult/}],
  たいへん: [{pos: /^副詞/, gloss: /^very/}, {gloss: /^difficult/}],
  まさか: [{gloss: /^by no means/}]
};

export interface JapaneseLineContext {
  pos?: string;
  /** The dictionary form. */
  surface?: string;
  written?: string;
  previous?: string;
  next?: string;
}

/** The reviewed use a word has in a line. */
export const japaneseUse = ({pos = "", surface = "", written = "", previous = "", next = ""}: JapaneseLineContext): JapaneseUse | undefined =>
  Object.hasOwn(USES, surface) ? USES[surface].find((use) => (!use.pos || use.pos.test(pos)) && (!use.written || use.written.test(written))
    && (!use.before || use.before.test(previous)) && (!use.after || use.after.test(next))) : undefined;
