import assert from 'node:assert/strict';
import {test} from 'node:test';
import {createElement} from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import catalog from '../renderer/public/language-assets/japanese/grammar/jp_grammar.json';
import type {JpGrammarEntry} from '../renderer/types/jpGrammar';
import type {ConversationToken} from '../renderer/components/Meaning/relatedPhrases';
import {GrammarPractice} from '../renderer/components/Learn/GrammarLines';
import {grammarLineTranslation, HighlightedLine} from '../renderer/components/Learn/GrammarInLine';
import {grammarLessons} from '../renderer/utils/jpGrammarLessons';
import {examplePractice, practiceLessons} from '../renderer/utils/jpGrammarPractice';
import {fetchJpGrammarCatalog, searchGrammarEntries} from '../renderer/utils/jpGrammarCatalog';
import {matchGrammarInTokens} from '../renderer/utils/jpGrammarMatcher';

const entries = catalog.entries as JpGrammarEntry[];
const tokens = (...input: (string | ConversationToken)[]) =>
  input.map(item => typeof item === 'string' ? {origin: item} : item);
const v = (origin: string, basicForm = origin) => ({origin, basicForm, pos: '動詞-自立'});
const ids = (input: ConversationToken[], term?: string) => matchGrammarInTokens(input, entries, term).map(m => m.entry.id);

test('searches the local catalog by surface, kana, romaji, ID and English without hiding alternate senses', () => {
  assert.equal(entries.length, 831);
  const lookup = (query: string) => searchGrammarEntries(entries, query).map(entry => entry.id);
  for (const query of ['たことがある', 'タコトガアル', 'ta koto ga aru', 'N5-62']) {
    assert.equal(lookup(query)[0], 'N5-62', query);
  }
  assert.equal(lookup(' TE SHIMAU ')[0], 'N4-101');
  assert.equal(lookup('ちゃう')[0], 'N4-101');
  assert.ok(lookup('in order to').includes('N4-63'));
  assert.deepEqual(lookup('のに').slice(0, 2), ['N4-62', 'N4-63']);
  for (const [id, lesson] of Object.entries(grammarLessons)) {
    assert.ok(entries.some(entry => entry.id === id), id);
    assert.ok(lesson.pattern && lesson.tip && lesson.sentence && lesson.meaning);
  }
});

test('observed wants and feelings highlight the full ending and protect similar verbs', () => {
  const adjective = (origin: string, basicForm: string) => ({origin, basicForm, pos: '形容詞-自立'});
  for (const [token, id, answer] of [
    [v('行きたがってる', '行く'), 'N4-86', 'たがってる'],
    [v('見たがっていた', '見る'), 'N4-86', 'たがっていた'],
    [v('帰りたがらなかった', '帰る'), 'N4-86', 'たがらなかった'],
    [v('遊びたがる', '遊ぶ'), 'N4-86', 'たがる'],
    [v('怖がってる', '怖がる'), 'N4-16', 'がってる'],
    [adjective('痛がる', '痛い'), 'N4-16', 'がる'],
    [adjective('寒がっている', '寒い'), 'N4-16', 'がっている']
  ] as const) {
    const hits = matchGrammarInTokens(tokens('弟', 'が', token), entries, token.basicForm);
    assert.deepEqual(hits.map(h => [h.entry.id, h.sentence.slice(h.start, h.end)]), [[id, answer]]);
  }
  for (const token of [v('つながる'), v('上がる'), v('うたがってた', 'うたがう'),
    v('したがって', 'したがう'), {origin: 'したがって', pos: '接続詞'}]) {
    assert.equal(ids(tokens(token)).some(id => id === 'N4-16' || id === 'N4-86'), false);
  }
  assert.deepEqual(ids(tokens({...v('見たがる', '見る'), userDictionaryId: 'mine'})), []);
});

test('all 831 offline lessons have distinct examples, translations and useful practice gaps', () => {
  assert.deepEqual(Object.keys(practiceLessons).sort(), entries.map(entry => entry.id).sort());
  assert.equal(new Set(Object.values(practiceLessons).map(l => l.sentence)).size, entries.length);
  for (const [id, {pattern, tip, sentence, meaning, start, end}] of Object.entries(practiceLessons)) {
    assert.ok(pattern.trim() && tip.trim() && /[a-z]/i.test(meaning), id);
    assert.doesNotMatch(sentence, /[[\]]/);
    assert.ok(start >= 0 && end > start && end <= sentence.length, id);
    assert.match(sentence.slice(start, end), /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]/u);
    assert.ok((sentence.slice(0, start) + sentence.slice(end)).replace(/[\p{P}\s]/gu, '').length >= 3, id);
  }
  const source = entries.filter(entry => entry.level === 'N1');
  const order = source.slice();
  const practice = examplePractice(source);
  assert.equal(practice.length, 10);
  assert.equal(new Set(practice.map(item => item.entry.id)).size, 10);
  assert.ok(practice.every(item => item.entry.level === 'N1' && practiceLessons[item.entry.id] === item.line));
  assert.deepEqual(source, order);
  assert.deepEqual(examplePractice([]), []);
  assert.equal(examplePractice(entries.slice(0, 3)).length, 3);
});

test('shares only the bundled catalog request and retries a failed or invalid response', async () => {
  const before = globalThis.fetch;
  let calls = 0;
  try {
    globalThis.fetch = (async (url: string) => {
      assert.equal(url, '/language-assets/japanese/grammar/jp_grammar.json');
      calls++;
      if (calls === 1) return new Response(null, {status: 404});
      return Response.json(calls === 2 ? {entries: [{}]} : catalog);
    }) as typeof fetch;
    await assert.rejects(fetchJpGrammarCatalog(), /404/);
    await assert.rejects(fetchJpGrammarCatalog(), /Invalid/);
    const [one, two] = await Promise.all([fetchJpGrammarCatalog(), fetchJpGrammarCatalog()]);
    assert.equal(one, two);
    assert.equal(calls, 3);
  } finally {
    globalThis.fetch = before;
  }
});

test('recognizes merged and split endings, contractions, polite variants and longer spans', () => {
  assert.deepEqual(ids(tokens(v('行った', '行く'), 'こと', 'が', 'あります', 'か')), ['N5-62']);
  assert.deepEqual(ids(tokens(v('行く'), 'こと', 'が', 'ある')), ['N4-35']);
  assert.deepEqual(ids(tokens(v('読んだ', '読む'), 'こと', 'ない')), ['N5-62']);
  assert.deepEqual(ids(tokens(v('泣いてる', '泣く'), 'ところ', 'です')), ['N4-105']);
  assert.deepEqual(ids(tokens(v('乗っちゃった', '乗る'), 'かも', 'しれません')), ['N4-101', 'N4-29']);
  assert.deepEqual(ids(tokens('私', 'の', {origin: 'かも', pos: '助詞-副助詞'}, '。')), ['N4-29']);
  assert.deepEqual(ids(tokens('池', 'の', {origin: 'かも', pos: '名詞-一般'}, '。')), []);
  assert.deepEqual(ids(tokens(v('しなくて', 'する'), 'も', 'いい', 'です')), ['N5-40']);
  assert.deepEqual(ids(tokens(v('降って', '降る'), 'も', '行く')), ['N4-106']);
  assert.deepEqual(ids(tokens(v('読んで', '読む'), 'も', '分からない')), ['N4-106']);
  assert.deepEqual(ids(tokens({origin: '暗くて', basicForm: '暗い', pos: '形容詞-自立'}, 'も', '見える')), ['N4-106']);
  assert.deepEqual(ids(tokens(v('休んで', '休む'), 'も', 'いい', 'です', 'か')), ['N5-70']);
  assert.deepEqual(ids(tokens(v('休んで', '休む'), 'も', '大丈夫')), []);
  assert.deepEqual(ids(tokens(v('勝って', '勝つ'), 'やる', 'ぞ')), ['N4-103']);
  assert.deepEqual(ids(tokens({origin: 'とても', pos: '副詞-一般'}, '寒い')), []);
  assert.deepEqual(ids(tokens(v('してなくて', 'する'), 'も', 'いい', 'です')), ['N5-66', 'N5-40']);
  assert.deepEqual(ids(tokens(v('泳げる', '泳ぐ'), 'よう', 'に', 'なった')), ['N4-126']);
  assert.deepEqual(ids(tokens(v('教えていた', '教える'), 'だけ', 'ませ', 'ん', 'か')), ['N4-95']);
  assert.deepEqual(ids(tokens(v('忘れないでください', '忘れる'))), ['N5-39']);
  assert.deepEqual(ids(tokens(v('読んでみたかった', '読む'))), ['N4-98']);
  assert.deepEqual(ids(tokens(v('履いてみて', '履く'), 'も', 'いい')), ['N4-98', 'N5-70']);
  assert.deepEqual(ids(tokens(v('読みたい', '読む'))), ['N5-63']);
  assert.deepEqual(ids(tokens(v('飲みたかった', '飲む'))), ['N5-63']);
  assert.deepEqual(ids(tokens(v('降る', '降る'), 'みたい')), []);
  assert.deepEqual(ids(tokens('いずれ', 'に', 'して', 'も')), ['N1-42']);
});

test('uses grammatical evidence for homographs and never splits a noun to find a substring', () => {
  assert.deepEqual(ids(tokens(v('降る'), 'そう', 'です')), ['N4-80']);
  assert.deepEqual(ids(tokens(v('降りそう', '降る'), 'です')), ['N4-81']);
  assert.deepEqual(ids(tokens(v('来た', '来る'), {origin: 'のに', pos: '助詞-接続助詞'})), ['N4-62']);
  assert.deepEqual(ids(tokens(v('入れる'), 'の', 'に', '便利')), ['N4-63']);
  assert.deepEqual(ids(tokens('さよなら', '夕方', 'もしかして', 'みたい', 'のに', 'そうだ')), []);
  for (const token of [v('話そう', '話す'), v('勝てた', '勝つ'), v('育てない', '育てる'),
    v('捨てる'), v('捨てた', '捨てる'), v('ほどいた', 'ほどく'), {origin: 'まっている', pos: '名詞'}, {origin: 'してる'}]) {
    assert.deepEqual(ids([token]), [], token.origin);
  }
});

test('only identifies the passive with a likely agent and keeps longer constructions intact', () => {
  assert.deepEqual(ids(tokens('人', 'に', '道', 'を', v('聞かれた', '聞く'))), ['N4-118']);
  assert.deepEqual(ids(tokens('犬', 'に', v('追われた', '追う'))), ['N4-118']);
  assert.deepEqual(ids(tokens('先生', 'が', v('帰られた', '帰る'))), []);
  assert.deepEqual(ids(tokens('人', 'に', '、', 'を', v('聞かれた', '聞く'))), []);
  assert.deepEqual(ids(tokens('彼', 'に', v('照れる'))), []);
  assert.deepEqual(ids(tokens('焼きたて', 'の', 'パン')), ['N3-120']);
  assert.deepEqual(ids(tokens('ほたて', 'を', v('食べる'))), []);
  assert.deepEqual(ids(tokens(v('飲んで', '飲む'), 'ごらん')), ['N3-125']);
  assert.deepEqual(ids(tokens(v('会って', '会う'), '初めて', 'の', '旅行')), []);
  assert.deepEqual(ids(tokens(v('ひいて', 'ひく'), 'は', 'いけない', 'から')), ['N3-130']);
  assert.deepEqual(ids(tokens(v('言って', '言う'), 'も', '始まらない')), ['N3-133']);
});

test('conditions, suggestions, lists and formal requests respect word and sentence boundaries', () => {
  const arrived = v('着いたら', '着く');
  assert.deepEqual(ids(tokens(arrived, '、', '連絡', v('して', 'する')), '着く'), ['N4-87']);
  assert.deepEqual(ids(tokens(v('休んだら', '休む'), 'どう', '？')), ['N4-88']);
  assert.deepEqual(ids(tokens(v('休んだら', '休む'), 'どう', v('なる'), '？')), ['N4-87']);
  assert.deepEqual(ids(tokens(v('読んだり', '読む'), v('書いたり', '書く'), v('する'))), ['N5-64', 'N5-64']);
  assert.deepEqual(ids(tokens(v('わたり', 'わたる'))), []);
  assert.deepEqual(ids(tokens(v('お待ちください', '待つ'))), ['N4-65']);
  assert.deepEqual(ids(tokens(v('おしえてください', 'おしえる'))), ['N5-68']);
  assert.deepEqual(ids(tokens({origin: '寒く', basicForm: '寒い', pos: '形容詞'}, v('なった', 'なる'))), ['N5-44']);
  assert.deepEqual(ids(tokens(v('守るべきだ', '守る'))), ['N3-11']);
  assert.deepEqual(ids(tokens(v('守る'), 'べき', 'で', 'は', 'ない')), ['N3-12']);
});

test('advanced forms keep lookalikes, time spans and polite announcements distinct', () => {
  assert.deepEqual(ids(tokens('内容', 'に関する', '質問')), ['N3-76']);
  assert.deepEqual(ids(tokens('橋', 'に', 'まつわる', '話')), ['N1-119']);
  assert.deepEqual(ids(tokens('友達', 'を通じて', v('知った', '知る'))), ['N3-95']);
  assert.deepEqual(ids(tokens('一年', 'を通じて', '暖かい')), []);
  assert.deepEqual(ids(tokens('本日', 'をもちまして', '終了')), ['N1-154']);
  assert.deepEqual(ids(tokens('気持ち', 'を', 'もって', '話す')), []);
  assert.deepEqual(ids(tokens('実話', 'を', 'もと', 'に', v('する'))), ['N2-124']);
  assert.deepEqual(ids(tokens('設定', 'を', '元', 'に', v('戻す'))), []);
  assert.deepEqual(ids(tokens('さすが', 'に', '無理')), []);
  assert.deepEqual(ids(tokens(v('なる'), 'べく')), []);
  assert.deepEqual(ids(tokens('経験', 'の', 'いかん', 'に', 'かかわらず')), ['N1-38']);
  assert.deepEqual(ids(tokens(v('聞いた', '聞く'), 'ところ', 'で', 'も')), []);
});

test('limits gaps to one clause, checks the repeated predicate and skips overridden spans', () => {
  const ending = v('食べていません', '食べる');
  assert.deepEqual(ids(tokens('まだ', '朝食', 'を', ending)), ['N5-28']);
  assert.deepEqual(ids(tokens('まだ', '。', ending)), ['N5-66']);
  assert.deepEqual(ids(tokens('まだ', ...Array(11).fill('あ'), ending)), ['N5-66']);
  assert.deepEqual(ids(tokens(v('読めば', '読む'), v('読む'), 'ほど')), ['N3-7']);
  assert.deepEqual(ids(tokens(v('読めば', '読む'), v('見る'), 'ほど')), []);
  for (const override of [{aiRetokenized: true}, {userDictionaryId: 'a'}, {userDictionarySource: 'manual'},
    {userDictionaryMeaning: 'mine'}, {origin: '。'}]) {
    assert.deepEqual(ids(tokens(v('行った', '行く'), {origin:'こと', ...override}, 'が', 'ある')), []);
  }
});

test('restricts the popup to an unambiguous word and practices just the matching sentence', () => {
  const line = tokens('別の文', '。', '映画', 'を', v('見ている', '見る'), 'ところ', 'です', '。', '次の文');
  assert.deepEqual(ids(line, '見る'), ['N4-105']);
  assert.deepEqual(ids(line, '見ている'), ['N4-105']);
  assert.deepEqual(ids(line, '映画'), []);
  assert.deepEqual(ids([...line, v('見た', '見る')], '見る'), []);
  const [match] = matchGrammarInTokens(line, entries, '見る');
  assert.equal(grammarLineTranslation([match], line, 'One paragraph.'), undefined);
  assert.equal(grammarLineTranslation([match], line.slice(2, -1), ' Watching a film. '), 'Watching a film.');
  assert.equal(grammarLineTranslation([match], line.slice(2, -1), match.sentence), undefined);
  assert.equal(match.sentence, '映画を見ているところです。');
  assert.equal(match.sentence.slice(match.start, match.end), 'ているところ');
  const markup = renderToStaticMarkup(createElement(HighlightedLine, {line: match}));
  assert.match(markup, /<mark[^>]*>ているところ<\/mark>/);
  const practice = renderToStaticMarkup(createElement(GrammarPractice, {
    items: [{entry: match.entry, line: {...match, meaning: 'Private translation'}}], onFinish() {},
  }));
  assert.match(practice, /Show answer/);
  assert.doesNotMatch(practice, /ているところ|Private translation|別の文|次の文/);
});
