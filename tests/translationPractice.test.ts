import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  englishWordRows,
  feedbackMessages,
  getPracticeLanguages,
  parsePracticeFeedback,
  parsePracticeSentence,
  type PracticeAnnotation,
  type PracticeSpan,
  sentenceMessages,
} from '../renderer/utils/translationPractice';

const excerpts = (text: string, spans: PracticeSpan[]) => spans.map(({ start, end }) => text.slice(start, end));

test('dictation guidance targets meaning and grammar, while typed feedback still checks spelling', () => {
  const pair = getPracticeLanguages('ja', false)!;
  const source = 'Learner source';
  const attempt = 'Private transcript';
  const typed = feedbackMessages(pair, source, attempt);
  assert.deepEqual(feedbackMessages(pair, source, attempt, false), typed);
  assert.match(typed[0].content, /mixed-language placeholders, spelling and grammar/);
  assert.doesNotMatch(typed[0].content, /mishearing|pronunciation/);
  const [system, data] = feedbackMessages(pair, source, attempt, true);
  assert.match(system.content, /Ignore spelling, kanji choice and punctuation/);
  assert.match(system.content, /mishearing.*without grading it wrong/);
  assert.match(system.content, /Never score pronunciation/);
  assert.doesNotMatch(system.content, /Learner source|Private transcript|placeholders, spelling and grammar/);
  assert.deepEqual(data, typed[1]);
});

test('practice pairs English with each study language in either direction', () => {
  for (const [code, name] of [['ja', 'Japanese'], ['zh-CN', 'Mandarin'], ['yue', 'Cantonese'], ['vi', 'Vietnamese']]) {
    assert.deepEqual(getPracticeLanguages(code, false), { source: 'English', target: name });
    assert.deepEqual(getPracticeLanguages(code, true), { source: name, target: 'English' });
  }
  for (const code of ['', 'en', 'unknown']) assert.equal(getPracticeLanguages(code, true), null);
});

test('sentence generation asks for one source sentence at the chosen level without an answer', () => {
  const [system, user] = sentenceMessages(getPracticeLanguages('yue', true)!, 'Beginner', 'Buying fruit');
  assert.equal(system.role, 'system');
  assert.match(system.content, /sentence in Cantonese .*translate into English/);
  assert.match(system.content, /colloquial Cantonese in Traditional Chinese/);
  assert.match(system.content, /Omit translations/);
  assert.equal(user.role, 'user');
  assert.deepEqual(JSON.parse(user.content), { level: 'Beginner', topic: 'Buying fruit' });
  assert.equal(parsePracticeSentence('```json\n{"sentence":"  呢個幾多錢？ "}\n```'), '呢個幾多錢？');
  assert.equal(parsePracticeSentence('{"sentence":"Hello.","translation":"こんにちは。"}'), 'Hello.');
  for (const raw of ['{}', '{"sentence":', '{"sentence":" "}', '{"sentence":1}', '{"sentence":"Hi.\\n你好。"}']) {
    assert.equal(parsePracticeSentence(raw), null);
  }
});

test('mixed-language attempts stay intact and receive specific corrections with readings', () => {
  const sentence = 'The global warming is a really an important issue because penguins can die';
  const attempt = 'グロバルヲーミンッグ は大事のissueです、penguinsはしねれるだから';
  const [system, user] = feedbackMessages(getPracticeLanguages('ja', false)!, sentence, attempt);
  assert.deepEqual(JSON.parse(user.content), { sentence, attempt });
  assert.equal(system.content.includes(attempt), false);
  assert.match(system.content, /mixed-language placeholders/);
  assert.match(system.content, /hiragana/);
  const feedback = {
    correct: false,
    translation: '地球温暖化は、ペンギンが死んでしまうおそれがあるため、本当に重要な問題です。',
    explanation: 'You used は to introduce the topic. Try おそれがある to describe a risk.',
    changes: [
      { source: 'global warming', original: 'グロバルヲーミンッグ', replacement: '地球温暖化', explanation: 'This is the usual term for global warming.', reading: 'ちきゅうおんだんか' },
      { source: 'important issue', original: '大事のissue', replacement: '重要な問題', explanation: '重要 takes な before a noun.', reading: 'じゅうようなもんだい' },
      { source: 'penguins', original: 'penguins', replacement: 'ペンギン', explanation: 'Use katakana for this loanword.', reading: 'ぺんぎん' },
    ],
  };
  const parsed = parsePracticeFeedback(JSON.stringify(feedback), sentence, attempt)!;
  assert.equal(parsed.sentence, sentence);
  assert.equal(parsed.attempt, attempt);
  assert.equal(parsed.changes.length, 3);
  parsed.changes.forEach((change, i) => {
    const input = feedback.changes[i];
    assert.deepEqual(excerpts(sentence, change.source), [input.source]);
    assert.deepEqual(excerpts(attempt, change.original), [input.original]);
    assert.deepEqual(excerpts(parsed.translation, change.replacement), [input.replacement]);
    assert.equal(change.reading, input.reading);
  });
});

test('dictionary readings always follow the language being studied', () => {
  const prompt = (lang: string, toEnglish = false) => feedbackMessages(getPracticeLanguages(lang, toEnglish)!, 's', 'a')[0].content;
  assert.match(prompt('zh-CN'), /Simplified Chinese/);
  assert.match(prompt('zh-CN'), /Pinyin/);
  assert.match(prompt('yue'), /Jyutping/);
  assert.match(prompt('vi'), /Leave "reading" empty/);
  assert.match(prompt('ja'), /every English word in the source sentence to Japanese/);
  assert.match(prompt('ja', true), /from Japanese into English/);
  assert.match(prompt('ja', true), /every English word in the final translation to Japanese/);
  assert.match(prompt('ja', true), /hiragana/);
});

test('feedback tolerates missing or malformed details and distinguishes insertions and deletions', () => {
  const sentence = '学校へ行きました。';
  const attempt = 'I went the school.';
  const parse = (value: unknown) => parsePracticeFeedback(JSON.stringify(value), sentence, attempt);
  const basic = { correct: false, translation: 'I went to school.', explanation: 'Check the verb and preposition.' };
  const insertion = { original: '', replacement: 'to', explanation: 'Use to for the destination.' };
  const deletion = { original: 'the', replacement: '', explanation: 'Omit the article here.' };
  const changes = [null, {}, insertion, { ...deletion, original: 0 }, deletion, { ...insertion, explanation: '' }];
  assert.deepEqual(parse(basic), { ...basic, sentence, attempt, changes: [], words: [] });
  const defaults = { source: [], kind: 'meaning', mark: 'strike', reading: '', pattern: '', example: '', exampleMeaning: '' };
  assert.deepEqual(parse({ ...basic, changes })?.changes, [
    { ...defaults, original: [], replacement: [{ start: 7, end: 9 }], explanation: insertion.explanation },
    { ...defaults, original: [{ start: 7, end: 10 }], replacement: [], explanation: deletion.explanation },
  ]);
  for (const value of [null, {}, { ...basic, correct: 'false' }, { ...basic, translation: ' ' }, { ...basic, explanation: 1 }]) {
    assert.equal(parse(value), null);
  }
});

test('a correct answer stays intact and explanatory notes never strike it out', () => {
  const sentence = '学校へ行きました。';
  const attempt = 'I went to school.';
  const feedback = {
    correct: true, translation: 'I headed to school.', explanation: 'The past tense works here.',
    changes: [{ source: '行きました', original: 'went', replacement: 'headed', mark: 'strike', explanation: 'Past tense of go.' }],
  };
  const parsed = parsePracticeFeedback('```json\n' + JSON.stringify(feedback) + '\n```', sentence, attempt)!;
  assert.equal(parsed.translation, attempt);
  assert.equal(parsed.changes[0].mark, 'highlight');
  assert.deepEqual(parsed.changes[0].original, [{ start: 2, end: 6 }]);
  assert.deepEqual(parsed.changes[0].replacement, []);
});

test('many-to-many syntax notes resolve occurrences and reordered passages on each line', () => {
  const sentence = 'If I go, I will call.';
  const attempt = '行くなら、電話しますなら。';
  const translation = '行ったら、電話します。';
  const note: PracticeAnnotation = {
    source: [{ text: 'I', occurrence: 3 }, 'If', { text: 'I', occurrence: 2 }],
    original: [{ text: 'なら', occurrence: 2 }, 'なら', 'なら'],
    replacement: ['電話します', { start: 0, end: 4 }],
    kind: 'grammar', mark: 'underline', explanation: 'Use the conditional once in the first clause.',
    pattern: 'Vた + ら', example: '着いたら、電話します。', exampleMeaning: 'I will call when I arrive.',
  };
  const raw = JSON.stringify({ correct: false, translation, explanation: 'Use one conditional.', changes: [note, note] });
  const { changes } = parsePracticeFeedback(raw, sentence, attempt)!;
  assert.equal(changes.length, 1);
  const change = changes[0];
  assert.deepEqual(excerpts(sentence, change.source), ['If', 'I', 'I']);
  assert.deepEqual(excerpts(attempt, change.original), ['なら', 'なら']);
  assert.deepEqual(excerpts(translation, change.replacement), ['行ったら', '電話します']);
  for (const key of ['kind', 'mark', 'pattern', 'example', 'exampleMeaning'] as const) assert.equal(change[key], note[key]);
});

test('invalid, fractional or split Unicode ranges are discarded without losing useful matches', () => {
  const attempt = '🐧e\u0301ペン';
  const bad = [
    'missing', { text: 'ペン', occurrence: 0 }, { text: 'ペン', occurrence: 2 },
    { start: -1, end: 0 }, { start: 0, end: 1 }, { start: 2, end: 3 }, { start: 0.5, end: 2 },
    { start: 4, end: 4 }, { start: 4, end: 2 }, { start: 4, end: 7 }, 'e', null, true, {},
  ];
  const raw = JSON.stringify({
    correct: false, translation: 'ペンギン', explanation: 'Check the spelling.',
    changes: [
      { source: 'absent', original: bad, explanation: 'Entirely invalid.' },
      { original: [...bad, '🐧', { start: 4, end: 6 }], replacement: 'ペンギン', explanation: 'Keep the loanword.', kind: 'bogus', mark: 'red' },
    ],
  });
  const { changes } = parsePracticeFeedback(raw, 'penguin', attempt)!;
  assert.equal(changes.length, 1);
  assert.deepEqual(changes[0].original, [{ start: 0, end: 2 }, { start: 4, end: 6 }]);
  assert.equal(changes[0].kind, 'meaning');
  assert.equal(changes[0].mark, 'strike');
});

test('the note limit applies after discarding invalid and duplicate notes', () => {
  const attempt = 'abcdefghijklm';
  const notes = Array.from(attempt, original => ({ original, explanation: 'Check this letter.', mark: 'highlight' }));
  const changes = [null, notes[0], ...notes];
  const raw = JSON.stringify({ correct: false, translation: 'A', explanation: 'Check the spelling.', changes });
  const parsed = parsePracticeFeedback(raw, 'A', attempt)!;
  assert.equal(parsed.changes.length, 12);
  assert.equal(parsed.changes[0].mark, 'highlight');
  assert.deepEqual(parsed.changes[11].original, [{ start: 11, end: 12 }]);
});

test('dictionary rows include contractions, shared phrases, omitted articles and unmapped words', () => {
  const sentence = "I’ll look up a word I don't know.";
  const attempt = '知らない単語を調べます。';
  const lookup = { source: 'look up', replacement: '調べます', gloss: 'consult a dictionary', reading: 'しらべます' };
  const article = { source: 'a', replacement: '', gloss: 'Japanese has no indefinite article.' };
  const words = [lookup, lookup, article,
    { source: 'word', replacement: '単語', gloss: 'word', reading: 'たんご' },
    { source: ["don't", 'know'], replacement: '知らない', gloss: 'be unfamiliar with' },
    { source: "don't", replacement: 'ない', gloss: 'negative ending' },
    null, { source: 'I', gloss: 0 }, { source: 'missing', replacement: 'absent', gloss: 'Invalid.' },
  ];
  const raw = JSON.stringify({ correct: true, explanation: 'Natural phrasing.', words });
  const feedback = parsePracticeFeedback(raw, sentence, attempt)!;
  const rows = englishWordRows(feedback, false);
  assert.equal(feedback.words.length, 5);
  assert.deepEqual(excerpts(sentence, rows.map(row => row.english)), ['I’ll', 'look', 'up', 'a', 'word', 'I', "don't", 'know']);
  assert.deepEqual(rows.map(row => row.matches.length), [0, 1, 1, 1, 1, 0, 2, 1]);
  assert.equal(rows[1].matches[0], rows[2].matches[0]);
  assert.equal(rows[2].matches[0].reading, 'しらべます');
  assert.deepEqual(rows[3].matches[0], { source: [rows[3].english], replacement: [], gloss: article.gloss, reading: '' });
  assert.deepEqual(excerpts(feedback.translation, rows[4].matches[0].replacement), ['単語']);
});

test('short English words prefer their standalone occurrence and repeats can be mapped separately', () => {
  const sentence = 'I saw a cat and a dog.';
  const words = [
    { source: 'a', replacement: '猫', gloss: 'an unspecified cat' },
    { source: { text: 'a', occurrence: 5 }, replacement: '犬', gloss: 'an unspecified dog' },
  ];
  const feedback = parsePracticeFeedback(JSON.stringify({ correct: true, explanation: 'Correct.', words }), sentence, '猫と犬を見た。')!;
  const rows = englishWordRows(feedback, false);
  assert.deepEqual(rows.map(row => row.matches.length), [0, 0, 1, 0, 0, 1, 0]);
  assert.equal(rows[2].matches[0].gloss, words[0].gloss);
  assert.equal(rows[5].matches[0].gloss, words[1].gloss);
});

test('reverse dictionary anchors come from the source and corrected English, never the draft', () => {
  const sentence = '学校へ行きました。';
  const raw = JSON.stringify({
    correct: false, translation: 'I went to school.', explanation: 'Use past tense.',
    changes: [{ original: 'go', replacement: 'went', explanation: 'Past tense of go.' }],
    words: [
      { source: '', replacement: 'I', gloss: 'The Japanese subject is implied.' },
      { source: '行きました', replacement: 'went', reading: 'いきました', gloss: 'past form of go' },
      { source: { start: 0, end: 2 }, replacement: 'school', gloss: 'school' },
    ],
  });
  const feedback = parsePracticeFeedback(raw, sentence, 'I go school.')!;
  const rows = englishWordRows(feedback, true);
  assert.deepEqual(excerpts(feedback.translation, rows.map(row => row.english)), ['I', 'went', 'to', 'school']);
  assert.deepEqual(rows[0].matches[0].source, []);
  assert.deepEqual(excerpts(sentence, rows[1].matches[0].source), ['行きました']);
  assert.deepEqual(rows[2].matches, []);
  assert.deepEqual(excerpts(sentence, rows[3].matches[0].source), ['学校']);
  assert.deepEqual(excerpts(feedback.attempt, feedback.changes[0].original), ['go']);
});
