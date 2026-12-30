// A versioned synthetic profile for installed-app verification without provider calls.
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {readFileSync, realpathSync, writeFileSync} from 'node:fs';
import {join} from 'node:path';

export async function seedLegacyWord(profile) {
  const {DatabaseSync} = await import('node:sqlite');
  const db = new DatabaseSync(realpathSync(join(profile, 'learningStateDB.sqlite3')));
  try {
    // A future due date keeps this card out of the independent flashcard exercise.
    db.prepare('INSERT INTO kv (key, value) VALUES (?, ?)').run('ja/ランプ',
      JSON.stringify({level: 3, updTime: Date.now() + 86400000}));
  } finally {
    db.close();
  }
}

export function seedPrivateHistory(profile) {
  const file = join(profile, 'practice-history.json');
  const sentence = 'A small lamp shines.';
  const translation = '小さなランプが光る。';
  const explanation = 'The subject of shining takes が.';
  const words = [{source: [{start: 8, end: 12}], replacement: [{start: 3, end: 6}], reading: 'ランプ', gloss: 'lamp'}];
  const original = '小さなライトを光る。';
  const map = {sentence, translation, attempt: '', explanation: '', words, changes: [], correct: false};
  const change = {
    source: [{start: 8, end: 12}], original: [{start: 6, end: 7}], replacement: [{start: 6, end: 7}],
    kind: 'grammar', mark: 'underline', explanation, reading: '', pattern: '', example: '', exampleMeaning: '',
  };
  const tries = [original, translation].map((attempt, index) => ({
    id: randomUUID(), createdAt: 100 + index, attempt,
    feedback: {...map, attempt, correct: index === 1, explanation: index ? 'Good choice of particle.' : explanation,
      changes: index ? [] : [change]},
  }));
  const row = {
    id: randomUUID(), createdAt: 100, updatedAt: 101, lang: 'ja', toEnglish: false,
    level: 'Beginner', generated: true, sentence, map, tries,
    earlierMaps: [{...map, explanation: 'Read lamp as a loanword.', words: [{...words[0], gloss: 'small electric lamp'}]}],
  };
  const english = {
    id: randomUUID(), createdAt: 90, updatedAt: 90, lang: 'ja', toEnglish: true,
    level: 'Beginner', generated: false, sentence: translation,
    tries: [{id: randomUUID(), createdAt: 90, attempt: sentence, feedback: {
      ...map, sentence: translation, translation: sentence, attempt: sentence, correct: true, explanation: 'Good translation.',
      words: [{...words[0], source: words[0].replacement, replacement: words[0].source, gloss: 'electric lamp'}],
    }}],
  };
  const unanswered = Array.from({length: 25}, (_, index) => ({
    id: randomUUID(), createdAt: 10 + index, updatedAt: 10 + index, lang: 'ja', toEnglish: false,
    level: 'Beginner', generated: true, sentence: 'Another lamp ' + index, tries: [],
  }));
  // Fill the first retry page with private checks. The real Inbox check should be alone on page two.
  const retry = Array.from({length: 25}, (_, index) => {
    const at = 50 + index;
    const prompt = sentence + ' (' + index + ')';
    return {
      id: randomUUID(), createdAt: at, updatedAt: at, lang: 'ja', toEnglish: false,
      level: 'Beginner', generated: false, sentence: prompt,
      tries: [{id: randomUUID(), createdAt: at, attempt: original, feedback: {...tries[0].feedback, sentence: prompt}}],
    };
  });
  const contents = JSON.stringify({version: 1, records: [row, english, ...unanswered, ...retry]});
  writeFileSync(file, contents, {flag: 'wx'});
  const copies = new Set();

  return async ({act, tool, waitFor, control, getSnapshot}, {legacyWord = false} = {}) => {
    const {id} = row;
    const redacted = value => {
      const encoded = JSON.stringify(value);
      for (const text of [sentence, original, translation, explanation, 'Another lamp', 'ランプ', 'electric lamp']) {
        assert.ok(!encoded.includes(text), 'Private History text escaped into an MCP result');
      }
    };
    const perform = async (action, args) => { await act(action, args); redacted(getSnapshot()); };
    const copySheet = async (number, gloss, selected) => {
      const {card} = getSnapshot().state.practice;
      const request = inputs => tool('app_action', {instance: getSnapshot().instance, id: 'practice.infographic', inputs});
      await assert.rejects(request({card, number: number + 1}));
      await assert.rejects(request({card: 'stale', number}));
      await perform('practice.infographic', {card, number});
      await waitFor(s => s.state.infographic?.valid && control('infographic.export'), 'private Practice preview');
      const sheet = getSnapshot().state.infographic;
      assert.equal(sheet.shared, false);
      assert.ok(!copies.has(sheet.id) && control('infographic.export').requiresDecision);
      const drafts = JSON.parse(readFileSync(join(profile, 'config.json'), 'utf8')).infographic.drafts;
      assert.ok([...copies].every(id => drafts.some(d => d.id === id && !d.shared)), 'earlier copies survive restart');
      copies.add(sheet.id);
      const {candidate} = drafts.find(d => d.id === sheet.id);
      assert.equal(candidate.source, translation);
      assert.equal(candidate.meaning, sentence);
      assert.ok(!candidate.review, 'maps and English answers are never Japanese correction panels');
      assert.ok(candidate.words.some(w => w.text === 'ランプ' && w.meaning === gloss));
      await assert.rejects(tool('get_infographic', {id: sheet.id}));
      redacted(await tool('list_infographics'));
      await perform('infographic.close');
      assert.equal(getSnapshot().state.practice[selected], number);
      assert.equal(readFileSync(file, 'utf8'), contents);
    };
    const checkListening = async () => {
      if (process.platform !== 'win32') return;
      await waitFor(s => s.state.review?.speech?.available || s.state.review?.speech?.failed, 'private voice status');
      const {speech} = getSnapshot().state.review;
      redacted(getSnapshot());
      assert.equal(speech.speaking, null);
      if (speech.available) assert.ok(control('review.listen').requiresDecision);
      else assert.equal(speech.error, 'no-voice');
    };
    const browse = async () => {
      await perform('practice.history');
      await waitFor(s => s.state.history && !s.state.history.loading, 'loaded private practice history');
      const {state} = getSnapshot();
      assert.equal(state.study.view, 'history');
      assert.equal(state.history.failed, false);
      assert.ok(!control('history.remove') && !control('history.recover'));
      await perform('history.filter', {show: 'private'});
      const {items, pages} = getSnapshot().state.history;
      assert.equal(pages, 3);
      assert.equal(items.length, 25);
      assert.deepEqual(items[0], {id, number: 1, private: true});
    };
    await perform('study.view', {view: 'practice'});
    await browse();
    await perform('history.page', {page: 2});
    assert.equal(getSnapshot().state.history.items[0].number, 26);
    await perform('history.page', {page: 1});
    await perform('history.open', {id});
    const {practice} = getSnapshot().state;
    assert.equal(practice.saved, 'private');
    assert.equal(practice.inboxId, null);
    assert.equal(practice.provider, 'openrouter');
    assert.equal(practice.shownTry, 2);
    assert.equal(practice.feedback.correct, true);
    assert.equal(practice.feedback.words, 1);
    await checkListening();
    assert.ok(!control('review.saveWord'));
    await perform('practice.showTry', {number: 1});
    const checkVocabulary = async () => {
      await waitFor(s => s.state.review?.words?.items?.length, 'private Japanese vocabulary');
      const candidates = getSnapshot().state.review.words;
      assert.deepEqual(candidates.items, [{number: 1, status: legacyWord ? 'known' : 'new'}]);
      if (legacyWord) assert.ok(!control('review.saveWord'));
      else assert.ok(control('review.saveWord').requiresDecision);
      return candidates.token;
    };
    const token = await checkVocabulary();
    redacted(getSnapshot());
    assert.equal(getSnapshot().state.practice.feedback.correct, false);
    assert.equal(getSnapshot().state.practice.feedback.words, 1);
    await perform('review.tab', {tab: 'Word by word'});
    assert.equal(getSnapshot().state.review.tab, 'Word by word');
    await perform('practice.openMap');
    assert.equal(getSnapshot().state.practice.shownMap, 2);
    assert.ok(!control('review.saveWord') && !getSnapshot().state.review.words);
    await perform('practice.revise');
    assert.notEqual(await checkVocabulary(), token);
    if (legacyWord) console.log('Verified a legacy saved word stays Known before and after opening a word map.');
    redacted(getSnapshot());
    assert.equal(getSnapshot().state.practice.shownTry, 1);
    assert.equal(getSnapshot().state.practice.feedback.correct, false);
    assert.equal(getSnapshot().state.app.practicePending, false);
    assert.equal(getSnapshot().state.app.captionSession, 'idle');
    redacted(await tool('list_practice_requests'));
    assert.deepEqual(await tool('list_practice_requests', {id}), {total: 0, requests: []});
    await browse();
    await perform('history.open', {id, map: true});
    assert.equal(getSnapshot().state.review.mapOnly, true);
    await checkListening();
    assert.equal(getSnapshot().state.practice.feedback.words, 1);
    assert.equal(getSnapshot().state.practice.maps, 2);
    assert.equal(getSnapshot().state.practice.shownMap, 2);
    await perform('practice.showMap', {number: 1});
    assert.equal(getSnapshot().state.practice.shownMap, 1);
    assert.equal(getSnapshot().state.practice.feedback.hasExplanation, true);
    if (process.platform === 'win32') await copySheet(1, 'small electric lamp', 'shownMap');
    await perform('practice.showMap', {number: 2});
    assert.equal(getSnapshot().state.practice.feedback.hasExplanation, false);
    if (process.platform === 'win32') {
      await copySheet(2, 'lamp', 'shownMap');
      await browse();
      await perform('history.open', {id: english.id});
      await copySheet(1, 'electric lamp', 'shownTry');
    }
    await checkRetryHistory({perform, getSnapshot, waitFor, control, tool});
    await perform('study.view', {view: 'inbox'});
    assert.ok(!JSON.stringify(getSnapshot().state.inbox).includes(id));
    assert.equal(readFileSync(file, 'utf8'), contents);
  };
}

async function checkRetryHistory({perform, getSnapshot, waitFor, control, tool}) {
  const history = () => getSnapshot().state.history;
  const back = async () => {
    await perform('practice.history');
    await waitFor(s => s.state.history && !s.state.history.loading, 'retry list loaded');
  };
  const expectPage = (page, first, last) => {
    const view = history();
    assert.deepEqual(Object.keys(view).sort(), ['failed', 'filter', 'first', 'last', 'loading', 'page', 'pages', 'token', 'unreadable']);
    assert.ok(view.token);
    assert.deepEqual([view.filter, view.page, view.pages, view.first, view.last], ['retry', page, 2, first, last]);
    assert.deepEqual(Object.keys(control('history.open').inputs).sort(), ['number', 'token']);
    return view.token;
  };
  const covered = provider => {
    const {state, controls, unsaved} = getSnapshot();
    const {practice} = state;
    assert.equal(practice.provider, provider);
    assert.equal(practice.phase, 'again');
    assert.equal(practice.peeking, false);
    assert.ok(!practice.hasAttempt && !practice.feedback && !state.review && !unsaved.length);
    assert.ok(!controls.some(c => c.id.startsWith('review.')));
    assert.ok(!control('practice.infographic'));
    assert.ok(control('practice.try').requiresDecision);
    assert.ok(!state.app.practicePending);
  };
  await back();
  await perform('history.filter', {show: 'retry'});
  const token = expectPage(1, 1, 25);
  await perform('history.page', {page: 2});
  const second = expectPage(2, 26, 26);
  assert.notEqual(token, second);
  const open = inputs => tool('app_action', {instance: getSnapshot().instance, id: 'history.open', inputs});
  await assert.rejects(open({token, number: 26}), /must be one of|changed|expired/);
  await assert.rejects(open({token: second, number: 1}));
  await perform('history.open', {token: second, number: 26});
  covered('assistant');
  await perform('practice.peek');
  assert.equal(getSnapshot().state.practice.feedback.correct, false);
  await perform('practice.peek');
  covered('assistant');
  await back();
  expectPage(2, 26, 26);
  await perform('history.page', {page: 1});
  const fresh = expectPage(1, 1, 25);
  assert.notEqual(fresh, token);
  await perform('history.open', {token: fresh, number: 1});
  covered('openrouter');
  assert.ok(!control('practice.submit'), 'no paid request without a configured key');
  await perform('practice.peek');
  assert.equal(getSnapshot().state.practice.feedback.correct, false);
  await perform('practice.peek');
  covered('openrouter');
}
