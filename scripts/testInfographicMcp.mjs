// Called by testAppMcp.mjs in its disposable Japanese Study profile. Only the parent starts the app.
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {
  constants, copyFileSync, existsSync, lstatSync, mkdirSync, readFileSync, realpathSync, writeFileSync,
} from 'node:fs';
import {tmpdir} from 'node:os';
import {basename, dirname, isAbsolute, join, relative, resolve, sep} from 'node:path';
import {fileURLToPath} from 'node:url';

const house = {
  text: '屋', meaning: 'house, shop', kun: ['や'], on: ['オク'], mandarin: ['wū'], jyutping: ['uk1'],
  radical: '尸', components: ['尸', '至'], memory: 'Picture stepping under a low roof as you arrive at a shop.',
};

const room = {
  kind: 'sentence', source: '部屋が散らかっている。', reading: 'へやがちらかっている。', meaning: 'The room is messy.',
  memory: 'Imagine walking in after the books have tumbled off a shelf. You can still see the mess.',
  words: [
    {text: '部屋', reading: 'へや', meaning: 'room', role: 'noun'},
    {text: 'が', meaning: 'marks the subject', role: 'particle'},
    {text: '散らかって', reading: 'ちらかって', meaning: 'get messy', role: 'て form of 散らかる'},
    {text: 'いる', meaning: 'the state continues', role: 'auxiliary verb'},
  ],
  grammar: [
    {text: '散らかっている', explanation: 'Things have been left out, so the room is now in a messy state.'},
    {text: '部屋が', explanation: 'が marks the room as the subject of the change.', parent: 0},
    {text: '散らかって', explanation: 'The intransitive verb 散らかる describes a change. Its final る becomes って here.', parent: 0},
    {text: 'いる', explanation: 'After this て form, いる tells us the result still holds.', parent: 0},
  ],
  // へや belongs to the whole word. The readings below are dictionary entries for individual kanji.
  characters: [
    {text: '部', meaning: 'part, section', on: ['ブ'], mandarin: ['bù'], jyutping: ['bou6'], radical: '邑', components: ['咅', '阝']},
    house,
    {text: '散', reading: 'ち', meaning: 'scatter', kun: ['ち.る', 'ち.らす', 'ち.らかる'], on: ['サン'],
      mandarin: ['sàn', 'sǎn'], jyutping: ['saan3', 'saan2'], radical: '攴'},
  ],
  layout: {theme: 'sun', showReadings: true},
  imageCaption: 'Books are scattered across the floor. What would you put away first?',
};

// The same illustration and Japanese lesson, with one noun and one state spanning links 3 and 4.
const multilingual = {
  ...room,
  comparisons: [
    {text: '部屋', reading: 'へや', meaning: 'room', entries: [
      {language: 'zh-Hans', text: '房间', reading: 'fángjiān', explanation: 'Use 间 to count rooms.'},
      {language: 'zh-Hant', text: '房間', reading: 'fángjiān', explanation: '間 is the traditional form of 间.'},
      {language: 'yue', text: '房', reading: 'fong2', explanation: '房 can stand alone in speech.'},
      {language: 'vi', text: 'căn phòng', explanation: 'The classifier căn goes before phòng.'},
    ]},
    {text: '散らかっている', reading: 'ちらかっている', meaning: 'is messy', entries: [
      {language: 'zh-Hans', text: '很乱', reading: 'hěn luàn', explanation: '很 can be neutral here.'},
      {language: 'zh-Hant', text: '很亂', reading: 'hěn luàn', explanation: 'No 是 is needed before 很亂.'},
      {language: 'yue', text: '好亂', reading: 'hou2 lyun6', explanation: '好 can add emphasis, like “very”.'},
      {language: 'vi', text: 'lộn xộn', explanation: 'Put it right after căn phòng, without là.'},
    ]},
  ],
};

const compact = {
  kind: 'kanji', source: '屋', meaning: 'house, shop', reading: 'や', characters: [house],
  memory: 'Add 屋 to パン to get パン屋 (ぱんや), a bakery.', layout: {theme: 'ink', showReadings: true},
};

const long = {
  kind: 'sentence',
  source: '日曜日の朝、東の窓を開けると、昨夜の雨で洗われた庭の木の葉がきらきらと光っていたので、朝ご飯の前にカメラを持って外に出て、小さな水滴を一つずつ写真に撮りました。',
  reading: 'にちようびのあさ、ひがしのまどをあけると、ゆうべのあめであらわれたにわのこのはがきらきらとひかっていたので、あさごはんのまえにカメラをもってそとにでて、ちいさなすいてきをひとつずつしゃしんにとりました。',
  meaning: 'On Sunday morning I opened the east window. Rain-washed leaves sparkled in the garden, so I took my camera out before breakfast to photograph each drop.',
  words: [
    {text: '木の葉', reading: 'このは', meaning: 'leaves'},
    {text: 'きらきらと', meaning: 'with a sparkle'},
    {text: '水滴', reading: 'すいてき', meaning: 'drops of water'},
    {text: '一つずつ', reading: 'ひとつずつ', meaning: 'one at a time'},
  ],
  grammar: [
    {text: '写真に撮りました', explanation: 'The final verb tells us what the speaker did.'},
    {text: '光っていたので', explanation: 'The sparkling leaves explain why the speaker went outside with a camera.', parent: 0},
    {text: '窓を開けると', explanation: 'Opening the window brought the garden into view.', parent: 1},
  ],
};

const dense = {
  kind: 'sentence', source: '昨日は雨が降ったので、家で本を読みながら、温かいお茶を飲みました。',
  reading: 'きのうはあめがふったので、いえでほんをよみながら、あたたかいおちゃをのみました。',
  meaning: 'It rained yesterday, so I stayed home and drank warm tea while reading a book.',
  memory: 'Hear the rain against the window as you turn a page and take a sip.',
  words: [
    {text: '昨日', reading: 'きのう', meaning: 'yesterday', role: 'time'},
    {text: 'は', meaning: 'sets the topic', role: 'particle'},
    {text: '雨', reading: 'あめ', meaning: 'rain', role: 'noun'},
    {text: 'が', meaning: 'marks the subject', role: 'particle'},
    {text: '降った', reading: 'ふった', meaning: 'fell', role: 'past verb'},
    {text: 'ので', meaning: 'because', role: 'connector'},
    {text: '家で', reading: 'いえで', meaning: 'at home', role: 'location'},
    {text: '本を', reading: 'ほんを', meaning: 'a book', role: 'object of reading'},
    {text: '読みながら', reading: 'よみながら', meaning: 'while reading', role: 'simultaneous action'},
    {text: '温かい', reading: 'あたたかい', meaning: 'warm', role: 'い adjective'},
    {text: 'お茶を', reading: 'おちゃを', meaning: 'tea', role: 'object of drinking'},
    {text: '飲みました', reading: 'のみました', meaning: 'drank', role: 'polite past verb'},
  ],
  grammar: [
    {text: '飲みました', explanation: 'The main action ends in polite past tense.'},
    {text: '昨日は', explanation: 'は sets yesterday as the time frame for the story.', parent: 0},
    {text: '雨が降ったので', explanation: 'ので links the rain to the choice of an indoor activity.', parent: 0},
    {text: '家で', explanation: 'で marks the place where both activities happened.', parent: 0},
    {text: '読みながら', explanation: 'Attach ながら to the verb stem 読み. The same person reads and drinks.', parent: 0},
    {text: '本を', explanation: 'を marks the book as what the speaker reads.', parent: 4},
    {text: 'お茶を', explanation: 'を marks the tea as what the speaker drinks.', parent: 0},
    {text: '温かい', explanation: 'The adjective comes directly before the noun it describes.', parent: 6},
  ],
  characters: [
    {text: '雨', reading: 'あめ', meaning: 'rain', kun: ['あめ'], on: ['ウ'], mandarin: ['yǔ'], jyutping: ['jyu5'], radical: '雨'},
    {text: '降', reading: 'ふ', meaning: 'fall', kun: ['ふ.る'], on: ['コウ'], mandarin: ['jiàng'], jyutping: ['gong3'], radical: '阜'},
    {text: '家', reading: 'いえ', meaning: 'home', kun: ['いえ'], on: ['カ'], mandarin: ['jiā'], jyutping: ['gaa1'], radical: '宀'},
    {text: '本', reading: 'ほん', meaning: 'book', kun: ['もと'], on: ['ホン'], mandarin: ['běn'], jyutping: ['bun2'], radical: '木'},
    {text: '読', reading: 'よ', meaning: 'read', kun: ['よ.む'], on: ['ドク'], radical: '言'},
    {text: '茶', reading: 'ちゃ', meaning: 'tea', on: ['チャ', 'サ'], mandarin: ['chá'], jyutping: ['caa4'], radical: '艸'},
  ],
  layout: {theme: 'sky', showReadings: true},
};

const checkout = realpathSync(fileURLToPath(new URL('..', import.meta.url)));
const loop = join(checkout, 'dist', 'feature-loop');
// Exercise the review layout with an independent public fixture. Private sheets stay private.
const review = {
  kind: 'sentence', source: '子どもの頃は毎朝運動していました。', meaning: 'As a child I used to exercise every morning.',
  review: {
    attempt: '子どもの頃は毎朝運動しています。',
    summary: 'The sentence describes a habit in the past.',
    edits: [{before: 'しています', after: 'していました', explanation: '子どもの頃 sets the habit in childhood. Use the past form していました.'}],
  },
};
const oneself = {source: '自分', kind: 'word', meaning: 'oneself',
  characters: [{text: '自', meaning: 'self', radical: '自', components: ['㇒', '目'], memory: 'My cue.'}]};
const fixtures = {room, multilingual, oneself, compact, long, dense, review};
const samePath = (expected, actual) => assert.equal(relative(expected, actual), '', 'Unexpected fixture path: ' + actual);

function outputDirectory(names = Object.keys(fixtures)) {
  if (!process.env.MITEIRU_INFOGRAPHIC_OUT) return;
  const dest = resolve(process.env.MITEIRU_INFOGRAPHIC_OUT);
  const child = relative(loop, dest);
  assert.ok(child && !isAbsolute(child) && !child.split(sep).includes('..'), 'Choose a directory below dist/feature-loop');
  // Check every parent before creating the next directory, including existing junctions.
  let parent = checkout;
  for (const part of relative(checkout, dest).split(sep)) {
    parent = join(parent, part);
    if (!existsSync(parent)) mkdirSync(parent);
    samePath(parent, realpathSync(parent));
  }
  for (const name of names) assert.ok(!existsSync(join(dest, name + '.avif')), 'Choose an unused output directory');
  return dest;
}

function ffmpeg(args) {
  return execFileSync('ffmpeg', ['-nostdin', '-v', 'error', '-xerror', ...args, '-frames:v', '1', '-f', 'image2pipe', 'pipe:1'],
    {windowsHide: true, timeout: 30000, maxBuffer: 24 * 1024 * 1024});
}

function stageArt(profile, folder) {
  const expected = join(profile, 'infographic-imports');
  assert.ok(isAbsolute(folder));
  samePath(expected, folder);
  samePath(join(realpathSync(profile), 'infographic-imports'), realpathSync(folder));
  const invalid = join(folder, 'invalid.png');
  const source = join(folder, 'messy-room.png');
  writeFileSync(invalid, 'invalid fixture', {flag: 'wx'});
  if (process.env.MITEIRU_INFOGRAPHIC_ART) {
    const path = resolve(process.env.MITEIRU_INFOGRAPHIC_ART);
    samePath(join(loop, 'infographic', 'design-b', 'messy-room.png'), realpathSync(path));
    copyFileSync(path, source, constants.COPYFILE_EXCL);
  } else {
    // A floor, a window and scattered books. Keep the default test independent of design assets.
    const blocks = [
      [0, 220, 640, 180, 'dfb884'], [370, 30, 190, 142, '80bfc7'], [460, 30, 10, 142, 'fff6e1'],
      [52, 286, 120, 72, 'db684f'], [211, 242, 86, 106, '46848a'], [450, 275, 108, 83, '9673a4'],
    ];
    const filter = ['color=c=0xffefca:s=640x400', ...blocks.map(([x, y, w, h, c]) =>
      `drawbox=x=${x}:y=${y}:w=${w}:h=${h}:color=0x${c}:t=fill`)].join(',');
    writeFileSync(source, ffmpeg(['-f', 'lavfi', '-i', filter, '-c:v', 'png']), {flag: 'wx'});
  }
  const png = readFileSync(source);
  assert.equal(png.toString('ascii', 1, 4), 'PNG');
  return {source, invalid, image: {width: png.readUInt32BE(16), height: png.readUInt32BE(20)}};
}

function checkAvif(profile, {preview, file}) {
  assert.ok(file && isAbsolute(file.path));
  const {path, width, height, bytes} = file;
  samePath(join(profile, 'Exports'), dirname(path));
  samePath(join(realpathSync(profile), 'Exports', basename(path)), realpathSync(path));
  assert.match(basename(path), /^Infographic-[0-9a-f]{32}\.avif$/);
  const info = lstatSync(path);
  assert.ok(info.isFile() && info.nlink === 1 && info.size === bytes && bytes > 0);
  assert.deepEqual({width, height}, preview);
  assert.ok(width > 0 && width <= 1440 && height > 0 && height <= 16000);
  assert.equal(readFileSync(path).toString('ascii', 4, 12), 'ftypavif');
  // Decode the full frame. A container header alone cannot prove an export is readable or nonblank.
  const pgm = ffmpeg(['-i', path, '-map', '0:v:0', '-pix_fmt', 'gray', '-c:v', 'pgm']);
  const header = `P5\n${width} ${height}\n255\n`;
  assert.equal(pgm.toString('ascii', 0, header.length), header);
  const pixels = pgm.subarray(header.length);
  assert.equal(pixels.length, width * height);
  assert.ok(pixels.some(pixel => pixel < 100) && pixels.some(pixel => pixel > 200), 'Blank export');
}

const guard = ({id, revision}) => ({id, revision});

function studio({act, tool, waitFor, control, profile, getSnapshot}) {
  assert.match(basename(realpathSync(profile)), /^miteiru-mcp-test-[a-zA-Z0-9]{6}$/);
  samePath(realpathSync(tmpdir()), dirname(realpathSync(profile)));
  assert.equal(getSnapshot().state.study.lang, 'ja');
  assert.ok(!getSnapshot().modal && !getSnapshot().unsaved.length);
  const state = () => getSnapshot().state.infographic;
  const get = id => tool('get_infographic', {id});
  const saved = id => JSON.parse(readFileSync(join(profile, 'config.json'), 'utf8')).infographic.drafts.find(d => d.id === id);

  async function ready(id, revision) {
    await waitFor(s => {
      const draft = s.state.infographic;
      return draft?.open && draft.shared && draft.id === id && draft.revision === revision &&
        !draft.busy && !draft.rendering && control('infographic.validate');
    }, 'shared infographic ' + id + ' revision ' + revision);
    const draft = await get(id);
    assert.equal(draft.revision, revision);
    assert.equal(draft.issueCount, state().issues);
    assert.equal(draft.issueCount, draft.issues.length);
    return draft;
  }

  async function create({source, kind}) {
    await act('infographic.create', {source, kind});
    const draft = await ready(state().id, state().revision);
    assert.equal(draft.source, source);
    assert.equal(draft.kind, kind);
    assert.ok(!draft.pending && !draft.image);
    return draft;
  }

  async function edit(action, draft, fields) {
    assert.ok(!draft.pending, 'Never replace a pending request');
    await act('infographic.' + action, {...guard(draft), ...fields});
    return ready(draft.id, draft.revision + 1);
  }
  const patch = (draft, operation) => edit('patch', draft, {patches: JSON.stringify([operation])});

  async function invalid(draft) {
    assert.ok(draft.issues.length);
    await act('infographic.validate', guard(draft));
    assert.equal(state().issues, draft.issues.length);
    assert.ok(!state().preview && !state().file && !control('infographic.preview') && !control('infographic.export'));
    await assert.rejects(tool('app_action', {
      instance: getSnapshot().instance, id: 'infographic.export', inputs: guard(draft),
    }), /unavailable/);
  }

  async function preview(draft) {
    assert.deepEqual(draft.issues, []);
    assert.equal(draft.raw, undefined);
    await act('infographic.validate', guard(draft));
    assert.equal(state().issues, 0);
    await act('infographic.preview', guard(draft));
    await waitFor(s => s.state.infographic?.preview && !s.state.infographic.rendering && control('infographic.export'),
      'preview ready for export');
    assert.deepEqual(guard(state()), guard(draft));
    return state().preview;
  }

  async function verifyExport(name, draft) {
    assert.deepEqual(draft.candidate, fixtures[name]);
    const size = await preview(draft);
    await act('infographic.export', guard(draft));
    await waitFor(s => s.state.infographic?.file, 'AVIF saved');
    assert.deepEqual(state().preview, size);
    const {file} = state();
    checkAvif(profile, state());
    console.log('Verified', name, size.width + ' × ' + size.height, file.bytes, 'bytes');
    return {draft, preview: size, file};
  }

  async function inbox() {
    if (state()?.open) await act('infographic.close');
    if (getSnapshot().state.study.view !== 'inbox') await act('study.view', {view: 'inbox'});
    await waitFor(s => !s.modal && !s.unsaved.length && s.state.study?.view === 'inbox', 'idle Inbox');
  }
  return {state, ready, get, saved, create, edit, patch, invalid, preview, verifyExport, inbox};
}

async function illustrate(api, ui) {
  const {act, waitFor, profile} = api;
  const initial = await ui.create(room);
  // Check the bundled dictionaries before the synthetic assistant supplies its own content.
  const {words, characters} = initial.candidate;
  assert.equal(words?.find(word => word.text === '部屋')?.reading, 'へや');
  assert.ok(!characters.some(row => ['部', '屋'].includes(row.text) && row.reading));
  const roof = characters.find(row => row.text === '屋');
  assert.ok(roof.kun.includes('や') && roof.on.includes('オク'));
  assert.ok(roof.mandarin.includes('wū') && roof.jyutping.includes('uk1'));
  assert.deepEqual(characters.find(row => row.text === '散').mandarin, ['sàn']);
  await waitFor(s => s.state.infographic?.importDirectory, 'staging folder');
  const {source, invalid, image} = stageArt(profile, ui.state().importDirectory);
  await assert.rejects(act('infographic.attach', {...guard(initial), source: invalid}), /could not finish|invalid|valid.*image/i);
  assert.deepEqual(await ui.ready(initial.id, initial.revision), initial);
  const attached = await ui.edit('attach', initial, {source});
  assert.deepEqual(attached.image, image);
  assert.deepEqual(attached.candidate, initial.candidate);
  return {attached, source};
}

async function assistantRoundTrip({tool, control}, ui, draft) {
  const instruction = 'Explain the resulting state and keep the word 部屋 together.';
  const queued = await ui.edit('request', draft, {instruction});
  const id = queued.requestId;
  assert.ok(queued.pending && id && id !== draft.id && id === ui.state().requestId);
  assert.ok(control('infographic.request')?.requiresDecision);
  const {requests, total} = await tool('list_infographic_requests', {id});
  assert.equal(total, 1);
  assert.equal(requests.length, 1);
  const [task] = requests;
  assert.equal(task.id, id);
  assert.equal(task.draftId, draft.id);
  assert.equal(task.revision, queued.revision);
  assert.equal(task.source, room.source);
  assert.ok(task.instructions.includes(instruction));
  assert.doesNotMatch(task.instructions, /messy-room\.png|infographic-imports|data:image/);

  const partial = structuredClone(room);
  delete partial.meaning;
  partial.words[2].meaning = 7;
  const reply = {id, response: JSON.stringify(partial)};
  const result = await tool('answer_infographic_request', reply);
  assert.ok(result.answered && result.id === id && result.draftId === draft.id);
  assert.equal(result.revision, queued.revision + 1);
  assert.equal(result.issueCount, 2);
  await assert.rejects(tool('answer_infographic_request', reply), /no longer pending/);
  assert.deepEqual(await tool('list_infographic_requests', {id}), {total: 0, requests: []});
  const broken = await ui.ready(draft.id, result.revision);
  const expected = structuredClone(partial);
  for (const card of expected.characters) {
    const prior = draft.candidate.characters.find(row => row.text === card.text);
    for (const key of ['kun', 'on', 'components', 'reading']) {
      if (!card[key] && prior[key]) card[key] = prior[key];
    }
  }
  assert.deepEqual(broken.candidate, expected);
  assert.deepEqual(broken.image, draft.image);
  assert.deepEqual(broken.issues, result.issues);
  assert.deepEqual(broken.issues.map(issue => [issue.path, issue.code]).sort(),
    [['/meaning', 'required'], ['/words/2/meaning', 'type']]);
  assert.ok(broken.issues.every(issue => issue.message && issue.expected === 'string'));
  assert.ok(!broken.pending && !ui.state().requestId);
  await ui.invalid(broken);
  // A second click includes the saved issues without retyping the edits.
  const retry = await ui.edit('request', broken, {includeFixes: true});
  const [repair] = (await tool('list_infographic_requests', {id: retry.requestId})).requests;
  const context = JSON.parse(repair.instructions.split('\n').at(-1));
  assert.deepEqual(context.fixes, broken.issues);
  assert.doesNotMatch(repair.instructions, /messy-room\.png|infographic-imports|data:image/);
  const revised = structuredClone(room);
  delete revised.characters[1].on;
  delete revised.characters[1].kun;
  delete revised.characters[1].radical;
  const answer = await tool('answer_infographic_request', {id: retry.requestId, response: JSON.stringify(revised)});
  const valid = await ui.ready(broken.id, answer.revision);
  assert.deepEqual(valid.issues, []);
  assert.deepEqual(valid.candidate, {...room, characters: expected.characters});
  assert.deepEqual(valid.image, draft.image);
  return ui.edit('candidate', valid, {raw: reply.response});
}

async function repairRoom({act}, ui, broken) {
  const image = ui.saved(broken.id).image;
  assert.ok(image.id && !JSON.stringify(broken).includes(image.id));
  const addMeaning = {op: 'add', path: '/meaning', value: room.meaning};
  const partial = await ui.patch(broken, addMeaning);
  assert.deepEqual(partial.candidate, {...broken.candidate, meaning: room.meaning});
  assert.deepEqual(partial.image, broken.image);
  assert.deepEqual(partial.issues.map(issue => issue.path), ['/words/2/meaning']);
  await ui.invalid(partial);
  await assert.rejects(act('infographic.patch', {...guard(broken), patches: JSON.stringify([addMeaning])}),
    /revision|stale|changed/i);
  assert.deepEqual(await ui.get(partial.id), partial);

  const fixed = await ui.patch(partial, {op: 'replace', path: '/words/2/meaning', value: room.words[2].meaning});
  assert.deepEqual(fixed.candidate, room);
  assert.deepEqual(fixed.image, broken.image);
  await ui.preview(fixed);

  // A good preview must disappear when the next attempt cannot even be parsed.
  const raw = '{\n  "meaning": }';
  const syntax = await ui.edit('candidate', fixed, {raw});
  assert.equal(syntax.raw, raw);
  assert.equal(syntax.issues[0].code, 'syntax');
  assert.match(syntax.issues[0].message, /line 2, column/);
  assert.deepEqual(syntax.candidate, room);
  assert.deepEqual(ui.saved(syntax.id).good, room);
  await ui.invalid(syntax);

  const corrected = await ui.edit('candidate', syntax, {raw: JSON.stringify(room)});
  assert.deepEqual(corrected.issues, []);
  const cycle = await ui.patch(corrected, {op: 'add', path: '/grammar/0/parent', value: 1});
  assert.deepEqual(cycle.issues.map(issue => issue.path).sort(), ['/grammar/0/parent', '/grammar/1/parent']);
  assert.ok(cycle.issues.every(issue => issue.code === 'cycle'));
  await ui.invalid(cycle);
  const complete = await ui.patch(cycle, {op: 'remove', path: '/grammar/0/parent'});
  assert.deepEqual(complete.candidate, room);
  assert.deepEqual(complete.image, broken.image);
  assert.deepEqual(ui.saved(complete.id).image, image);
  return complete;
}

async function checkList(tool, records) {
  const {drafts} = await tool('list_infographics');
  const ids = new Set();
  for (const {draft} of Object.values(records)) {
    const {id, revision, source, kind} = draft;
    ids.add(id);
    assert.deepEqual(drafts.find(row => row.id === id), {id, revision, source, kind, pending: false, issueCount: 0});
  }
  assert.equal(ids.size, Object.keys(fixtures).length);
}

export async function checkInfographics(api) {
  const ui = studio(api);
  const output = outputDirectory();
  const {schema, repair} = await api.tool('infographic_schema');
  const character = schema.properties.characters.items.properties;
  const entry = schema.properties.comparisons.items.properties.entries;
  assert.deepEqual(entry.items.properties.language.enum, ['ja', 'zh-Hans', 'zh-Hant', 'yue', 'vi']);
  assert.equal(entry.minItems, 1);
  assert.match(character.radical.description, /dictionary radical/);
  assert.match(character.components.items.description, /IDS order/);
  assert.deepEqual(repair.operations, ['add', 'replace', 'remove']);
  assert.deepEqual(schema.required, ['kind', 'source', 'meaning']);
  assert.equal(Array.from(long.source).length, schema.properties.source.maxLength);
  for (const key of ['words', 'grammar', 'characters']) assert.equal(dense[key].length, schema.properties[key].maxItems);

  const {attached, source} = await illustrate(api, ui);
  const broken = await assistantRoundTrip(api, ui, attached);
  const repaired = await repairRoom(api, ui, broken);
  const records = {room: await ui.verifyExport('room', repaired)};
  // The older editable draft lists both noun/adjective and verb readings. Only the verb fits here.
  const skipped = ['/characters/2/mandarin/1', '/characters/2/jyutping/1'];
  assert.deepEqual(ui.state().omitted, skipped);
  const copy = await ui.edit('attach', await ui.create(room), {source});
  const base = await ui.edit('candidate', copy, {raw: JSON.stringify(room)});
  const groups = structuredClone(multilingual.comparisons);
  const path = '/comparisons/1/entries/2/reading';
  groups[1].entries[2].reading = 'hou lyun';
  const invalid = await ui.patch(base, {op: 'add', path: '/comparisons', value: groups});
  assert.deepEqual(invalid.issues.map(issue => issue.path), [path]);
  await ui.invalid(invalid);
  // Unsupported readings and same-glyph guesses remain editable without blocking the rest.
  const kanaPath = '/comparisons/0/reading';
  const pinyinPath = '/comparisons/0/entries/0/reading';
  const guess = await ui.edit('patch', invalid, {patches: JSON.stringify([
    {op: 'replace', path, value: 'hou2 lyun3'},
    {op: 'replace', path: kanaPath, value: 'へya'},
    {op: 'replace', path: pinyinPath, value: 'fán gjiān'},
    {op: 'add', path: '/comparisons/0/entries/-', value: {language: 'zh-Hant', text: '部屋'}},
  ])});
  await ui.preview(guess);
  assert.deepEqual(ui.state().omitted, [kanaPath, pinyinPath, '/comparisons/0/entries/4', path, ...skipped]);
  assert.deepEqual(await ui.get(guess.id), guess);
  const linked = await ui.edit('patch', guess, {patches: JSON.stringify([
    {op: 'replace', path, value: multilingual.comparisons[1].entries[2].reading},
    {op: 'replace', path: kanaPath, value: multilingual.comparisons[0].reading},
    {op: 'replace', path: pinyinPath, value: multilingual.comparisons[0].entries[0].reading},
    {op: 'remove', path: '/comparisons/0/entries/4'},
  ])});
  assert.deepEqual(linked.image, attached.image);
  records.multilingual = await ui.verifyExport('multilingual', linked);
  assert.deepEqual(ui.state().omitted, skipped);
  assert.ok(records.multilingual.preview.height > records.room.preview.height);
  const repeated = structuredClone(oneself);
  repeated.characters[0].components = ['自'];
  const wrong = await ui.edit('candidate', await ui.create(oneself), {raw: JSON.stringify(repeated)});
  await api.waitFor(() => api.control('infographic.useTree'), 'bundled character tree');
  assert.deepEqual(ui.state().treeRows, [1]);
  const fixed = await ui.edit('useTree', wrong, {number: 1});
  assert.ok(!api.control('infographic.useTree'));
  assert.deepEqual(fixed.candidate, oneself);
  await api.waitFor(() => api.control('infographic.fillDictionary'), 'missing local readings');
  const filled = await ui.edit('fillDictionary', fixed, {});
  const card = filled.candidate.characters[0];
  assert.ok(card.on.includes('ジ') && card.kun.includes('みずか.ら'));
  assert.equal(card.memory, 'My cue.');
  assert.equal(card.meaning, 'self');
  assert.deepEqual(card.components, ['㇒', '目']);
  assert.ok(!api.control('infographic.fillDictionary'));
  const restored = await ui.edit('candidate', filled, {raw: JSON.stringify(oneself)});
  records.oneself = await ui.verifyExport('oneself', restored);
  for (const [name, content] of Object.entries({compact, long, dense, review})) {
    const initial = await ui.create(content);
    const draft = await ui.edit('candidate', initial, {raw: JSON.stringify(content)});
    records[name] = await ui.verifyExport(name, draft);
  }
  await checkList(api.tool, records);
  await ui.inbox();
  if (output) {
    for (const [name, {file}] of Object.entries(records)) {
      copyFileSync(file.path, join(output, name + '.avif'), constants.COPYFILE_EXCL);
    }
  }
  return records;
}

export async function checkReopenedInfographics(api, records) {
  const ui = studio(api);
  await checkList(api.tool, records);
  for (const {draft, preview, file} of Object.values(records)) {
    await api.act('infographic.open', {id: draft.id});
    const reopened = await ui.ready(draft.id, draft.revision);
    assert.deepEqual(reopened, draft);
    assert.deepEqual(await ui.preview(reopened), preview);
    assert.equal(ui.state().file, null, 'A previous export must not be advertised for a reopened editor');
    assert.equal(lstatSync(file.path).size, file.bytes);
  }
  await ui.inbox();
}
