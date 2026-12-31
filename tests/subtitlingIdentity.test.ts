import assert from 'node:assert/strict';
import {basename} from 'node:path';
import {test} from 'node:test';
import {createSubtitling} from '../main/subtitling/service';
import {memoryDisk} from './helpers/subtitlingDisk';

test('two new pairs with the same ID stay unassigned until the conflict is resolved', async () => {
  const folder = '/docs/Miteiru/Subtitling';
  const files = memoryDisk();
  const make = (name: string, id: string) => {
    files.put(`${folder}/${name}.mp4`, 'video');
    files.put(`${folder}/${name}.huf`, JSON.stringify({format: 'holokara-unified-format', id,
      sentences: [{startMs: 0, endMs: 1000, words: [{content: 'あ'}]}]}));
  };
  make('one', 'shared');
  make('two', 'shared');
  const service = createSubtitling({
    userData: '/profile', documents: '/docs', disk: files.disk, analyze: async () => [], notify: () => {},
    settings: async () => ({get: () => undefined, set: () => {}}),
  });
  const before = (await service.shelf()).clips;
  assert.equal(new Set(before.map(card => card.id)).size, 2);
  assert.ok(before.every(card => card.problem?.includes('HUF ID')));
  assert.equal(files.writes, 0, 'do not create drafts on a scan');
  make('two', 'new-id-for-copy');
  const after = (await service.shelf()).clips;
  assert.ok(after.every(card => !card.problem));
  assert.equal(new Set(after.map(card => card.id)).size, 2);
});

test('an earlier-sorting duplicate HUF ID cannot take over a draft or a pending review', async () => {
  const folder = '/docs/Miteiru/Subtitling';
  const line = 'sentence-001';
  const files = memoryDisk();
  const pair = (stem: string, content: string, id = 'kairos:shared') => {
    files.put(`${folder}/${stem}.mp4`, 'video');
    files.put(`${folder}/${stem}.huf`, JSON.stringify({
      format: 'holokara-unified-format', version: '0.1.0', title: 'Same title', id,
      sentences: [{id: line, startMs: 0, endMs: 1000, words: [{content}]}],
    }));
  };
  const restart = () => createSubtitling({
    userData: '/profile', documents: '/docs', disk: files.disk, analyze: async () => [], notify: () => {},
    settings: async () => ({get: () => undefined, set: () => {}}),
  });

  pair('M', '猫');
  let service = restart();
  const [original] = (await service.shelf()).clips;
  assert.equal((await service.open(original.id)).line.answer?.text, '猫');
  const asked = await service.ask(original.id, line, 'id', 'Kucing');
  const request = asked.line.translations.id.waiting!.id;
  const checkOriginal = async () => {
    const view = await service.open(original.id);
    assert.equal(basename(view.video), 'M.mp4');
    assert.equal(view.line.translations.id.text, 'Kucing');
    const inbox = await service.pending(1, request);
    assert.deepEqual(inbox.requests.map(item => [item.sentence, item.attempt]), [['猫', 'Kucing']]);
  };

  pair('A', '犬');
  const {clips} = await service.shelf();
  assert.equal(clips.length, 2);
  const writes = files.writes;
  await service.shelf();
  assert.equal(files.writes, writes, 'a known conflict does not rewrite the profile each time');
  await checkOriginal();
  assert.equal(clips.find(card => card.id === original.id)?.complete, 1);
  const duplicate = clips.find(card => card.id !== original.id)!;
  assert.match(duplicate.problem ?? '', /\bid\b/i);
  assert.deepEqual(duplicate.done, {ja: 0, en: 0, id: 0});
  await assert.rejects(service.open(duplicate.id));

  // Removing the owner must not turn the duplicate into the owner, even after a fresh scan on restart.
  files.contents.delete(`${folder}/M.huf`);
  files.contents.delete(`${folder}/M.mp4`);
  const reply = JSON.stringify({correct: true, explanation: 'The meaning comes through.', changes: []});
  for (const session of [service, restart()]) {
    const [remaining] = (await session.shelf()).clips;
    assert.deepEqual(remaining.done, {ja: 0, en: 0, id: 0});
    await assert.rejects(session.open(original.id));
    assert.equal((await session.pending(1, request)).total, 0);
    await assert.rejects(session.answer(request, reply));
  }

  pair('M', '猫');
  pair('A', '犬', 'kairos:separate');
  service = restart();
  const restored = (await service.shelf()).clips;
  const independent = restored.find(card => card.id !== original.id)!;
  assert.equal(independent.problem, undefined);
  assert.equal((await service.open(independent.id)).line.translations.id.text, '');
  await service.write(independent.id, line, 'id', 'Anjing');
  service = restart();
  await checkOriginal();
  await service.answer(request, reply);
  const other = (await service.open(independent.id)).line.translations.id;
  assert.deepEqual([other.text, other.reviews.length], ['Anjing', 0]);
  assert.equal((await service.open(original.id)).line.translations.id.reviews.length, 1);
});
