import assert from 'node:assert/strict';
import {test} from 'node:test';
import {checkLine} from '../main/subtitling/check';
import {parseHuf} from '../main/subtitling/huf';
import {type Analyze, readLine} from '../main/subtitling/reference';
import {beatsOf} from '../main/subtitling/sounds';

type Word = string | [content: string, hiragana: string, extra?: object];
/** Without an analysis, the file's own words and readings carry the check. */
const offline: Analyze = async () => [];
const lineOf = (words: Word[], times = {startMs: 1000, endMs: 3000}) => parseHuf(JSON.stringify({
  format: 'holokara-unified-format', sentences: [{id: 'a', ...times, words: words.map(word => typeof word === 'string' ? {content: word}
    : {content: word[0], rubyMap: {hiragana: word[1]}, ...word[2]})}],
})).lines[0];
async function check(words: Word[], attempt: string, analyze = offline) {
  const read = await readLine(lineOf(words), analyze);
  const result = await checkLine(attempt, read, analyze);
  return {...result, kinds: result.notes.filter(note => !note.soft).map(note => note.kind), soft: result.notes.filter(note => note.soft).map(note => note.kind),
    marked: result.notes.map(note => attempt.slice(note.from, note.to)), states: result.tiles.map(tile => tile.state)};
}
const sound = (text: string) => beatsOf(text).beats.map(beat => beat.sound).join('·');

test('kana, katakana, half width and every common romanization read as the same beats', () => {
  for (const [kana, ...spellings] of [
    ['まっちゃ', 'matcha', 'maccha', 'マッチャ'], ['しんぶん', 'shinbun', 'shimbun', 'sinbun', 'ｼﾝﾌﾞﾝ'], ['こーひー', 'ko-hi-', 'kōhī', 'koohii', 'コーヒー'],
    ['こんにちわ', "kon'nichiwa", 'konnichiwa', 'konnnichiwa'], ['ほん', 'hon', 'honn'], ['じゃ', 'ja', 'jya', 'zya', 'dja'], ['がっつ', 'gattsu', 'ｶﾞｯﾂ'],
    ['やっち', 'yacchi', 'yatchi'], ['ふぁん', 'fan', 'ファン'], ['あちちめら', 'achichi mela', 'achichi mera'],
  ]) for (const spelling of spellings) assert.equal(sound(spelling), sound(kana), `${spelling} for ${kana}`);
  // Words keep apart: this お starts a word, it doesn't hold the one before.
  assert.equal(sound('hon o oku'), 'ほ·ん·お·お·く');
  assert.equal(sound('せんせえ'), sound('せんせい'));
  // Laughing isn't speech.
  assert.equal(sound('ｗｗｗ'), '');
  const [first, second] = beatsOf('きゃ、ｶﾞ').beats;
  assert.deepEqual([[first.from, first.to], [second.from, second.to]], [[0, 2], [3, 5]]);
});

test('a line can be written in kana, kanji or romaji', async () => {
  const line: Word[] = [['今日', 'きょう'], 'は', ['朝', 'あさ'], 'から', ['元気', 'げんき'], 'です'];
  for (const answer of ['今日は朝から元気です', 'きょうはあさからげんきです', 'キョウハ アサカラ ゲンキデス', 'kyou wa asa kara genki desu', 'kyō wa asa kara genki des', '今日 wa あさから genki です。']) {
    const result = await check(line, answer);
    assert.ok(result.done, `${answer}: ${JSON.stringify(result.notes)}`);
    assert.equal(result.caught, 6);
  }
  assert.ok(!(await check(line, '')).done);
  assert.deepEqual((await check(line, '')).states, Array(6).fill('missed'));
  assert.ok(!(await check(line, '！？')).done);
});

test('each kind of mishearing says what to listen for, at the place it happened', async () => {
  for (const [words, answer, kind, marked] of [
    [[['学校', 'がっこう']], 'がっこ', 'hold', ''], [['おばさん'], 'おばあさん', 'noHold', 'あ'], [[['待って', 'まって']], 'mate', 'stop', ''], [['して'], 'しって', 'noStop', 'っ'],
    [['みんな'], 'みな', 'n', ''], [['かに'], 'かんに', 'noN', 'ん'], [[['お客', 'おきゃく']], 'おきやく', 'glide', 'きや'], [[['大学', 'だいがく']], 'たいがく', 'voicing', 'た'],
    [[['名前', 'なまえ']], 'なまい', 'vowel', 'い'], [[['魚', 'さかな']], 'さかま', 'consonant', 'ま'], [[['魚', 'さかな']], 'さな', 'beatMissing', ''],
  ] as [Word[], string, string, string][]) {
    const result = await check(words, answer);
    assert.deepEqual(result.kinds, [kind], `${answer}: ${JSON.stringify(result.notes)}`);
    assert.equal(result.marked[0], marked, answer);
    assert.deepEqual(result.states, ['close']);
    assert.ok(!result.done);
  }
});

test('missing beats share one note only at the same gap in the same word', async () => {
  const su = await check(['え', ['全然', 'ぜんぜん'], ['怖くない', 'こわくない'], 'わ'], 'えぜんぜんこわいわ');
  assert.deepEqual(su.notes.map(n => [n.kind, n.from, n.to, n.words, n.beats]), [['beatMissing', 7, 7, [2], 2]]);
  assert.deepEqual([su.done, su.caught, su.total, su.states[2]], [false, 3, 4, 'close']);

  const apart = await check(['こわくない'], 'こくい');
  assert.deepEqual(apart.notes.map(n => [n.from, n.beats]), [[1, 1], [2, 1]]);
  const across = await check(['きょうも', 'こわい'], 'きょうわい');
  assert.deepEqual(across.notes.map(n => [n.from, n.words, n.beats]), [[3, [0], 1], [3, [1], 1]]);
  for (const [word, answer, kind] of [['だいじょうぶ', 'だいぶ', 'hold'], ['てつだって', 'てつて', 'stop'], ['にほんご', 'にご', 'n']]) {
    const {notes} = await check([word], answer);
    assert.deepEqual(notes.map(n => [n.kind, n.beats]), [['beatMissing', 1], [kind, 1]]);
  }
});

test('missed words stay one gap, and particles are named as particles', async () => {
  const line: Word[] = [['猫', 'ねこ'], 'が', ['屋根', 'やね'], 'で', ['寝て', 'ねて'], 'いる'];
  const gap = await check(line, 'ねこがいる');
  assert.deepEqual([gap.kinds, gap.notes[0].beats, gap.notes[0].words], [['missing'], 5, [2, 3, 4]]);
  assert.deepEqual((await check(line, 'ねこはやねでねている')).kinds, ['particle']);
  assert.deepEqual((await check(line, 'ねこやねでねている')).kinds, ['particleMissing']);
  // One 待って heard out of two is one word missed, not two words half heard.
  const twice = await check([['待って', 'まって'], ['待って', 'まって']], 'まって');
  assert.deepEqual([twice.kinds, twice.caught], [['missing'], 1]);
});

test('は and へ as particles may be written as they sound, with a word about the spelling', async () => {
  const heard = await check(['これ', 'は', ['駅', 'えき'], 'へ', ['行く', 'いく'], ['本', 'ほん'], 'を', ['読む', 'よむ']], 'これわえきえいくほんおよむ');
  assert.ok(heard.done);
  assert.deepEqual(heard.soft, ['wa', 'e', 'o']);
  assert.deepEqual((await check(['これ', 'は', ['本', 'ほん']], 'kore wa hon')).notes, []);
  // Only as a particle. わな is not はな.
  assert.ok(!(await check([['花', 'はな']], 'わな')).done);
});

test('meaning-changing additions are never accepted', async () => {
  for (const [word, ...additions] of [
    ['だいじょうぶ', 'だいじょうぶじゃない', 'だいじょうぶじゃありません', 'daijoubu ja nai', 'だいじょうぶ、じゃない', 'だいじょうぶだ', 'まだだいじょうぶ'],
    ['いく', 'いくな', 'いくわけない', 'iku na', 'いくの', 'いくね', 'いくよ', 'iku ne', 'いく お', 'いくない'],
    ['たべたい', 'たべたいわけじゃない', 'たべたいとおもわない', 'ううん、たべたい', 'いや、たべたい', 'たべたいたべたい'],
  ]) for (const answer of additions) {
    const result = await check([word], answer);
    assert.ok(!result.done, answer);
    assert.ok(result.kinds.length > 0, answer);
  }
  const extra = await check(['だいじょうぶ'], 'だいじょうぶじゃない');
  assert.deepEqual([extra.kinds, extra.marked, extra.caught, extra.total], [['extra'], ['じゃない'], 1, 1]);
  // A word without a reading can be spelled by ear, but it doesn't swallow what follows.
  assert.ok((await check(['OK', 'です'], 'おーけーです')).done);
  assert.ok((await check(['OK', 'です'], 'ok desu')).done);
  for (const answer of ['おーけーじゃないです', 'okじゃないです', 'OKですか', 'おーけーなわけがないです']) assert.ok(!(await check(['OK', 'です'], answer)).done, answer);
});

test('an extra word replays its neighbours without marking them wrong', async () => {
  const text = ['きょう', 'も', 'だいじょうぶ', 'と', 'おもう'];
  const starts = [0, 450, 660, 1800, 2480];
  const timed = text.map((word, i): Word => [word, word, {startAtMs: starts[i]}]);
  const words = await readLine(lineOf(timed, {startMs: 36400, endMs: 40000}), offline);
  for (const [at, startMs, endMs] of [[3, 37060, 38880], [0, 36400, 36850], [5, 38880, 40000]]) {
    const attempt = text.toSpliced(at, 0, 'じゃない').join('');
    const {notes, tiles, caught, total, done} = await checkLine(attempt, words, offline);
    assert.deepEqual([caught, total, done], [5, 5, false]);
    assert.ok(tiles.every(tile => tile.state === 'caught'));
    assert.equal(notes.length, 1);
    const [note] = notes;
    assert.deepEqual([note.kind, attempt.slice(note.from, note.to), note.words, note.beats, note.soft], ['extra', 'じゃない', [], 0, false]);
    assert.deepEqual([note.startMs, note.endMs], [startMs, endMs]);
  }
});

test('fillers and exclamations around a line are welcome', async () => {
  for (const answer of ['あの、だいじょうぶ', 'えっと だいじょうぶ', 'えーとだいじょうぶ', 'あ、だいじょうぶ', 'うわー！だいじょうぶ', 'etto, daijoubu', 'あのー、えっと、だいじょうぶ', 'なんか だいじょうぶ',
    'だいじょうぶ、うん', 'ねえ、だいじょうぶ', 'まあ、だいじょうぶ', 'だいじょうぶー', 'だいじょうぶっ！', 'だいじょうぶｗｗｗ', 'うーん、だいじょうぶ']) {
    const result = await check(['だいじょうぶ'], answer);
    assert.ok(result.done, `${answer}: ${JSON.stringify(result.notes)}`);
  }
});

test('a noise that is all of the line is the line', async () => {
  const filler: Analyze = async text => [{origin: text, hiragana: text, pos: 'フィラー'}];
  for (const [line, right, wrong] of [
    ['えっと', ['えっと', 'えーと', 'えと', 'etto', 'eeto'], ['ばか', 'あの', 'え', 'えっとね', 'とえ']],
    ['あのー', ['あの', 'あのー', 'ano'], ['その', 'あ', 'あのね']],
    ['うーん', ['うーん', 'うん', 'uun'], ['うーん、だめ', 'ふーん', 'ん']],
  ] as [string, string[], string[]][]) {
    const [word] = await readLine(lineOf([line]), filler);
    assert.equal(word.kind, 'word');
    for (const answer of right) assert.ok((await check([line], answer, filler)).done, `${answer} for ${line}`);
    for (const answer of [...wrong, '', ' ', '！？', '…', 'ｗｗｗ']) {
      const result = await check([line], answer, filler);
      assert.ok(!result.done, `${answer} for ${line}`);
      assert.equal(result.total, 1);
    }
  }
  // Inside a sentence it may still be left out, and it doesn't count when it is.
  const tokens: Analyze = async () => [{origin: 'えっと', hiragana: 'えっと', pos: 'フィラー'}, {origin: '猫', hiragana: 'ねこ', pos: '名詞-一般'}, {origin: 'が', hiragana: 'が', pos: '助詞-格助詞-一般'}, {origin: 'いる', hiragana: 'いる', pos: '動詞-自立'}];
  const long: Word[] = ['えっと', '、', ['猫', 'ねこ'], 'が', 'いる'];
  const left = await check(long, 'ねこがいる', tokens);
  assert.deepEqual([left.done, left.caught, left.total, left.soft], [true, 3, 3, ['filler']]);
  const said = await check(long, 'えっとねこがいる', tokens);
  assert.deepEqual([said.done, said.caught, said.total], [true, 4, 4]);
  for (const answer of ['えっと', '！？', '']) assert.ok(!(await check(long, answer, tokens)).done, answer);
});

test('a noise can’t be glued to a short word to make it another one', async () => {
  for (const [line, ...answers] of [['ん', 'わん', 'えん', 'おん', 'はん'], ['えっ', 'うえっ', 'まえっ', 'いえっ'], ['いく', 'あいく', 'おいく', 'あのいく', 'いくあ'], ['はい', 'あはい', 'はいお'], ['ね', 'あのね', 'まね']]) {
    for (const answer of answers) assert.ok(!(await check([line], answer)).done, `${answer} for ${line}`);
  }
  // Apart from the word, or drawn out before a longer one, it is what people do.
  for (const [line, ...answers] of [['いく', 'あ、いく', 'えっと いく', 'a, iku'], ['だいじょうぶ', 'あーだいじょうぶ', 'うわーだいじょうぶ', 'えっとだいじょうぶ', 'え だいじょうぶ'], ['えっ', 'あ、えっ', 'え']]) {
    for (const answer of answers) assert.ok((await check([line], answer)).done, `${answer} for ${line}`);
  }
});

test('blank answers never finish a line, also a very short one or a name nobody can sound out', async () => {
  for (const line of [['あ'], ['はい'], ['OK'], ['BTS', 'です'], [['猫', 'ねこ']]] as Word[][]) {
    for (const answer of ['', '   ', '！？', '。。。', '♪', '\n', 'ｗｗｗ']) assert.ok(!(await check(line, answer)).done, `${JSON.stringify(answer)} for ${JSON.stringify(line)}`);
  }
  assert.ok((await check(['あ'], 'あ')).done);
  assert.ok((await check(['あ'], 'a!')).done);
  // The name has no reading, but leaving it out is noticed.
  assert.ok((await check(['OK'], 'ok')).done);
  const missing = await check(['BTS', 'です'], 'です');
  assert.deepEqual([missing.done, missing.kinds, missing.notes[0].beats], [false, ['missing'], 0]);
  assert.ok((await check(['BTS', 'です'], 'びーてぃーえすです')).done);
  assert.ok((await check(['BTS', 'です'], 'bts desu')).done);
});

test('laughter and sound descriptions are nothing to write down', async () => {
  const lines = (...texts: string[]) => parseHuf(JSON.stringify({format: 'holokara-unified-format', sentences: texts.map((content, i) => ({id: `${i}`, startMs: i * 100, endMs: i * 100 + 90, words: [{content}]}))})).lines.map(line => line.text);
  assert.deepEqual(lines('ｗｗｗ', 'www', 'w', '（笑）', '(拍手)', '【ゲーム音】', '[music]', '♪〜', '……', 'ｗｗ（笑）', '草', 'wow', '「うん」', 'やばいｗ'), ['草', 'wow', '「うん」', 'やばいｗ']);
  const read = await readLine(lineOf(['（笑）', 'やばい', 'ｗｗ', '（拍手）']), offline);
  assert.deepEqual(read.map(word => word.text), ['やばい']);
  assert.ok((await check(['（笑）', 'やばい', 'ｗｗ'], 'yabai www')).done);
});

test('drawn-out and clipped sounds are a matter of feeling, real stops and long vowels are not', async () => {
  const sigh: Word[] = ['はあ', 'やっぱり', 'ー', 'って', ['言って', 'いって']];
  for (const answer of ['haa yappari tte itte', 'はぁやっぱりーって言って', 'はやっぱりっていって']) assert.ok((await check(sigh, answer)).done, answer);
  assert.deepEqual((await check(sigh, 'haa yapari tte itte')).kinds, ['stop']);
  for (const answer of ['uwa sugoi', 'うわあああすごい', 'うわーすごーい']) assert.ok((await check(['うわー', 'すごい'], answer)).done, answer);
  for (const answer of ['a yaba', 'あっやばっ']) assert.ok((await check(['あっ', '、', 'やばっ'], answer)).done, answer);
  assert.ok((await check([['本当', 'ほんとう'], 'でしょう'], 'ほんとでしょ')).done);
  // えーって言って: the っ of って is really there.
  const quote: Word[] = ['えーっ', 'て', ['言って', 'いって']];
  assert.ok((await check(quote, 'eette itte')).done);
  assert.deepEqual((await check(quote, 'ee te itte')).kinds, ['stop']);
  assert.ok((await check(['やっちまった'], 'yatchimatta')).done);
});

test('a reviewed stage name counts exactly as its owner writes it, and nothing close to it does', async () => {
  const su: Word[] = [['水宮枢', 'みずみやすう', {aliases: ['Mizumiya Su']}], 'です'];
  for (const answer of ['Mizumiya Su desu', 'MIZUMIYA SU です', 'mizumiya suu desu', '水宮枢です', 'みずみやすうです']) assert.ok((await check(su, answer)).done, answer);
  for (const answer of ['Mizumiya Sun desu', 'mizumiyasu desu', 'Mizumiya Su da', 'Mizumiya desu', 'Mizumiya Su wa desu', 'Mizumiya Su Mizumiya Su desu']) assert.ok(!(await check(su, answer)).done, answer);
  const mela: Word[] = [['熱千めら', 'あちちめら', {aliases: ['Achichi Mela']}], 'が', ['来た', 'きた']];
  assert.ok((await check(mela, 'Achichi Mela ga kita')).done);
  assert.deepEqual((await check(mela, 'Achichi Mela wa kita')).kinds, ['particle']);
  assert.ok(!(await check(mela, 'Achichi Melo ga kita')).done);
  // Without the reviewed spelling, the usual rules apply.
  assert.deepEqual((await check([['水宮枢', 'みずみやすう']], 'Mizumiya Su')).kinds, ['hold']);
});

test('the same kanji is read as in the clip, and another one with the same sound only gets a note', async () => {
  const line: Word[] = [['私', 'あたし'], 'が', ['聞いた', 'きいた']];
  assert.ok((await check(line, '私が聞いた')).done);
  // A stand-in for the analysis: it reads kanji the clip doesn't have.
  const analyze: Analyze = async text => text === '聴いた' ? [{origin: '聴いた', hiragana: 'きいた', pos: '動詞-自立'}] : [];
  const other = await checkLine('私が聴いた', await readLine(lineOf(line), offline), analyze);
  assert.ok(other.done);
  assert.deepEqual(other.notes.map(note => [note.kind, note.soft]), [['kanji', true]]);
});

test('one spelling with two readings in a line is read either way, whichever fits', async () => {
  const crowd: Word[] = [['人気', 'にんき'], '、', ['人気', 'ひとけ']];
  for (const answer of ['人気、人気', '人気、ひとけ', 'にんき、人気', 'にんき、ひとけ', 'ninki, hitoke', '人気人気']) {
    const result = await check(crowd, answer);
    assert.ok(result.done, `${answer}: ${JSON.stringify(result.notes)}`);
    assert.deepEqual([result.caught, result.total], [2, 2]);
  }
  for (const answer of ['人気', '人気、人', '人気、人気、人気', 'ひとけ、にんき', '元気、人気']) assert.ok(!(await check(crowd, answer)).done, answer);
  const both: Word[] = [['私', 'わたし'], 'が', ['私', 'あたし'], 'に', ['言った', 'いった']];
  for (const answer of ['私が私に言った', 'わたしが私に言った', '私があたしに言った']) assert.ok((await check(both, answer)).done, answer);
  assert.deepEqual((await check(both, '私は私に言った')).kinds, ['particle']);
  // Many repeats stay quick.
  const many: Word[] = Array.from({length: 24}, (_, i): Word => ['私', i % 2 ? 'わたし' : 'あたし']);
  const from = performance.now();
  assert.ok((await check(many, '私'.repeat(24))).done);
  assert.ok(performance.now() - from < 2000);
});

test('the analysis cuts words the way they are heard', async () => {
  const analyze = (tokens: [string, string, string][]): Analyze => async () => tokens.map(([origin, hiragana, pos]) => ({origin, hiragana, pos}));
  const cut = async (text: string, tokens: [string, string, string][]) => (await readLine(lineOf([text]), analyze(tokens))).map(word => `${word.text}:${word.beats.map(beat => beat.kana).join('')}:${word.kind}`);
  assert.deepEqual(await cut('ひげです', [['ひ', 'ひ', '名詞-一般'], ['げ', 'げ', '名詞-接尾-一般'], ['です', 'です', '助動詞']]), ['ひげ:ひげ:word', 'です:です:word']);
  assert.deepEqual(await cut('3個だ', [['3', '', '名詞-数'], ['個', 'こ', '名詞-接尾-助数詞'], ['だ', 'だ', '助動詞']]), ['3個:さんこ:word', 'だ:だ:word']);
  assert.deepEqual(await cut('行くんだ', [['行く', 'いく', '動詞-自立'], ['ん', 'ん', '名詞-非自立-一般'], ['だ', 'だ', '助動詞']]), ['行く:いく:word', 'んだ:んだ:word']);
  assert.deepEqual(await cut('えっと、猫が', [['えっと', 'えっと', 'フィラー'], ['、', '、', '記号-読点'], ['猫', 'ねこ', '名詞-一般'], ['が', 'が', '助詞-格助詞-一般']]), ['えっと:えっと:filler', '猫:ねこ:word', 'が:が:particle']);
  // The analysis sees やばい. The line keeps its drawn-out spelling.
  let seen = '';
  const words = await readLine(lineOf(['やばーいｗｗ']), async text => { seen = text; return [{origin: 'やばい', hiragana: 'やばい', pos: '形容詞-自立'}, {origin: 'ｗｗ', hiragana: 'だぶりゅー', pos: '記号-アルファベット'}]; });
  assert.deepEqual([seen, words.map(word => word.text)], ['やばいｗｗ', ['やばーい']]);
  // The file heard あたし where the dictionary says わたし, and キミ is one word in it.
  const line = lineOf([['私', 'あたし'], ['達', 'たち'], 'は']);
  const read = await readLine(line, analyze([['私達', 'わたしたち', '名詞-代名詞-一般'], ['は', 'は', '助詞-係助詞']]));
  assert.deepEqual(read.map(word => [word.text, word.beats.map(beat => beat.kana).join('')]), [['私達', 'あたしたち'], ['は', 'は']]);
});

test('corrections point at their moment in the clip, by the file’s word times when it has them', async () => {
  const at = (word: Word, startAtMs: number): Word => [word[0], word[1], {startAtMs}];
  const timed = [at(['猫', 'ねこ'], 0), at(['が', 'が'], 900), at(['鳴く', 'なく'], 900)];
  const words = await readLine(lineOf(timed), offline);
  assert.deepEqual(words.map(word => [word.startMs, word.endMs]), [[1000, 1900], [1900, 2267], [2267, 3000]]);
  const [note] = (await checkLine('ねこがなか', words, offline)).notes;
  assert.deepEqual([note.kind, note.startMs, note.endMs], ['vowel', 2267, 3000]);
  // Several words can share a time. The two there are still place もう and 一回 apart.
  const shared = await readLine(lineOf([at(['もう', 'もう'], 0), at(['一', 'いっ'], 280), at(['回', 'かい'], 280), at(['。', ''], 280)], {startMs: 1000, endMs: 2000}), offline);
  assert.deepEqual(shared.map(word => [word.text, word.startMs, word.endMs]), [['もう', 1000, 1280], ['一', 1280, 1640], ['回', 1640, 2000]]);
  // Out of order, outside the line or missing: no times at all is better than wrong ones.
  for (const times of [[0, 500, 300], [0, 200, 2500], [-50, 100, 200], [0, NaN, 400]]) {
    const three = ['もう', '一回', 'だけ'].map((text, i) => at([text, 'あい'], times[i]));
    assert.ok(lineOf(three).words.every(word => word.at === undefined), `${times}`);
  }
  // Miteiru's own exports repeat one time on every word. Beats are the better guess then.
  const flat = await readLine(lineOf([at(['猫', 'ねこ'], 0), at(['が', 'が'], 0), at(['鳴く', 'なく'], 0)]), offline);
  assert.deepEqual(flat.map(word => word.startMs), [1000, 1800, 2200]);
});

test('a check never carries the line, its readings or a name’s spelling', async () => {
  const words: Word[] = [['秘密', 'ひみつ', {aliases: ['Secret Name']}], 'の', ['計画', 'けいかく']];
  for (const answer of ['', 'ひみず', 'けいかく', 'himitsu wa keikaku']) {
    const {notes, tiles, caught, total, done} = await check(words, answer);
    const text = JSON.stringify({notes, tiles, caught, total, done});
    for (const secret of ['秘密', '計画', 'Secret']) assert.ok(!text.includes(secret), `${answer} → ${text}`);
    if (!answer.includes('ひみつ') && !answer.includes('himitsu')) assert.ok(!text.includes('ひみつ'), text);
  }
});
