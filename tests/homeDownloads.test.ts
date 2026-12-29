import assert from 'node:assert/strict';
import {test} from 'node:test';
import React from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {DownloadsDialog} from '../renderer/components/Home/LanguagesPanel';
import type {LanguagePacksState} from '../renderer/hooks/useLanguagePacks';
import {languageModes} from '../renderer/languages/manifest';
import {alternativeCaptionPackId, CAPTIONS_PACK_ID, captionModel, installedMessage, missingPacks, type LanguagePack} from '../renderer/utils/languagePacks';
import captionPacks from '../scripts/captions-packs.json';
import {HookHost, loadHooks} from './helpers/reactHookHost';

const noop = () => undefined;
const translation: LanguagePack = {
  id: 'translation-en-ja-win-x64', title: 'English → Japanese', file: 'translator.mtrpack',
  languages: [], plugins: [], state: 'missing', dir: null, bytes: 85 * 1024 * 1024,
  sha256: 'hash', installedSha256: null,
};
function packState(changes: Partial<LanguagePack> = {}) {
  return {
    packsEnabled: true,
    status: {manifestFound: true, root: '', baseUrl: '', appVersion: '1', running: [], packs: [
      {...translation, id: 'japanese', title: 'Japanese', languages: ['japanese-kuromoji'], state: 'bundled'},
      {...translation, id: 'notes-ja', title: 'Japanese notes'},
      {...translation, ...changes},
    ]},
  } as LanguagePacksState;
}
const mediaTools = {
  toolsCheckDetails: {}, toolsCheckInProgress: false, isDownloading: false as const,
  onRefreshTools: noop, onOpenToolsFolder: noop, onDownloadTool: noop,
};

function button(node: React.ReactNode, prop: string, value: string): React.ReactElement<any> | undefined {
  if (!React.isValidElement<any>(node)) return;
  if (node.type === 'button' && node.props[prop] === value) return node;
  const {children} = node.props as {children?: React.ReactNode};
  for (const child of React.Children.toArray(children)) {
    const match = button(child, prop, value);
    if (match) return match;
  }
}

test('Home opens Downloads from the header and missing optional packs leave Japanese available', t => {
  const host = new HookHost();
  t.after(() => host.dispose());
  const {MainMenu} = loadHooks<typeof import('../renderer/components/Home/MainMenu')>('renderer/components/Home/MainMenu.tsx', host);
  const packs = packState();
  const read = () => host.render(() => MainMenu({
    packs, mediaTools, languageModes, tokenizerMode: 0, languageNotice: null, miteiruVersion: '1',
    isLoadingLanguage: false, ableToProceedToVideo: true,
    onLanguageChange: noop, onOpenVideo: noop, onOpenLearn: noop, onOpenFlash: noop,
  }) as React.ReactElement);
  const home = renderToStaticMarkup(read());
  assert.deepEqual(missingPacks(packs.status, 'japanese-kuromoji'), []);
  assert.match(home, /<header[^>]*>.*Downloads.*Star on GitHub.*<\/header>/);
  const header = home.match(/<header[^>]*>(.*?)<\/header>/)![1];
  const actions = [...header.matchAll(/<button[^>]*class="([^"]+)"/g)];
  assert.equal(actions.length, 2);
  for (const [, classes] of actions) {
    assert.match(classes, /\bh-9\b/);
    assert.match(classes, /\btext-sm\b/);
  }
  assert.match(home, /Watch a video/);
  assert.doesNotMatch(home, /role="dialog"|disabled=""|Download Japanese/);
  button(read(), 'aria-haspopup', 'dialog')!.props.onClick();
  const open = renderToStaticMarkup(read());
  assert.match(open, /role="dialog" aria-modal="true" aria-labelledby="downloads-title"/);
  assert.doesNotMatch(open, /<details/);
  assert.match(open, /Offline translation.*Study a text.*CPU.*85 MB.*Download English → Japanese/);
  assert.match(open, /Dictionaries.*Built in.*Optional study notes.*Optional media tools.*Get yt-dlp.*Get FFmpeg/);
  assert.match(open, /Install from a file.*Check for pack updates.*Open folder/);
});

test('Home offers a caption shortcut on supported systems once the language is ready', t => {
  const host = new HookHost();
  t.after(() => host.dispose());
  const {MainMenu} = loadHooks<typeof import('../renderer/components/Home/MainMenu')>('renderer/components/Home/MainMenu.tsx', host);
  const render = (supported: boolean, loading = false) => renderToStaticMarkup(host.render(() => MainMenu({
    languageModes, tokenizerMode: 0, languageNotice: null, miteiruVersion: '1',
    isLoadingLanguage: loading, ableToProceedToVideo: !loading, onOpenCaptions: supported ? noop : undefined,
    onLanguageChange: noop, onOpenVideo: noop, onOpenLearn: noop, onOpenFlash: noop,
  }) as React.ReactElement));
  assert.doesNotMatch(render(false), /Live captions/);
  assert.match(render(true), /Study a text.*Live captions.*Flashcards/);
  const captionButton = render(true, true).split('<button').find(part => part.split('</button>')[0].includes('Live captions'));
  assert.match(captionButton ?? '', /disabled=""/);
});

test('filtering keeps active progress and cancellation accessible even outside the current category', t => {
  const host = new HookHost();
  t.after(() => host.dispose());
  const {LanguagesPanel} = loadHooks<typeof import('../renderer/components/Home/LanguagesPanel')>(
    'renderer/components/Home/LanguagesPanel.tsx', host);
  const packs = packState();
  packs.busy = true;
  packs.active = {packId: translation.id, pluginId: null, packCount: 1, packIndex: 0, progress: null,
    fraction: 0.45, doneBytes: translation.bytes / 2, totalBytes: translation.bytes, installing: false, cancelable: true};
  const read = () => host.render(() => LanguagesPanel({packs, mediaTools}));
  button(read(), 'children', 'Study notes')!.props.onClick();
  const html = renderToStaticMarkup(read());
  assert.match(html, /42.5 of 85 MB.*aria-valuenow="45".*Cancel English → Japanese download/);
  assert.match(html, /Optional study notes/);
  assert.doesNotMatch(html, /Offline translation|Built in|Optional media tools/);
  button(read(), 'children', 'All')!.props.onClick();
  assert.match(renderToStaticMarkup(read()), /Offline translation/);
});

test('local captions are optional, removable and separate from dictionaries', t => {
  const host = new HookHost();
  t.after(() => host.dispose());
  const {LanguagesPanel} = loadHooks<typeof import('../renderer/components/Home/LanguagesPanel')>(
    'renderer/components/Home/LanguagesPanel.tsx', host);
  const packs = packState();
  const read = () => host.render(() => LanguagesPanel({packs}));
  const html = () => renderToStaticMarkup(read());
  assert.doesNotMatch(html(), /Local live captions/);
  const pack = {...translation, id: CAPTIONS_PACK_ID, title: 'Local live captions', bytes: 162879091};
  packs.status.packs.push(pack);
  assert.deepEqual(missingPacks(packs.status, 'japanese-kuromoji'), []);
  button(read(), 'children', 'Dictionaries')!.props.onClick();
  assert.doesNotMatch(html(), /Local live captions/);
  button(read(), 'children', 'Live captions')!.props.onClick();
  assert.match(html(), /Windows Live Captions works without these downloads.*155 MB.*Download Local live captions/);
  pack.state = 'installed';
  pack.dir = 'installed';
  assert.match(html(), /Remove Local live captions/);
  assert.match(installedMessage(packs.status, pack), /Choose a source/);
});

test('the catalog and language picker agree on every standalone model', () => {
  const packs = packState();
  const ids = [CAPTIONS_PACK_ID, ...['yue', 'zh', 'ja'].map(alternativeCaptionPackId)];
  assert.deepEqual(captionPacks.map(pack => pack.id), ids);
  for (const pack of captionPacks) {
    assert.equal(captionModel(pack.id).id, pack.id);
    assert.deepEqual(pack.languages, []);
    assert.deepEqual(pack.plugins, []);
    assert.equal(pack.file, `Miteiru-language-${pack.id}.mtrpack`);
    packs.status.packs.push({...pack, state: 'missing', dir: null, installedSha256: null});
  }
  const html = renderToStaticMarkup(React.createElement(DownloadsDialog, {packs, onClose: noop}));
  const categories = html.slice(html.indexOf('Windows Live Captions works')).split('Dictionaries');
  for (const pack of captionPacks) {
    assert.ok(categories[0].includes('Download ' + pack.title));
    assert.ok(!categories[1].includes(pack.title));
  }
});

test('the translator follows the normal update and removal flow and only appears when offered', () => {
  const packs = packState({state: 'outdated', dir: 'installed'});
  const html = () => renderToStaticMarkup(React.createElement(DownloadsDialog, {packs, mediaTools, onClose: noop}));
  assert.match(html(), /Update English → Japanese.*Remove English → Japanese/);
  packs.status.packs = packs.status.packs.filter(pack => pack.id !== translation.id);
  assert.doesNotMatch(html(), /Offline translation|English → Japanese/);
  packs.status.manifestFound = false;
  assert.match(html(), /Optional media tools.*Open tools folder/);
  assert.doesNotMatch(html(), /Install from a file|Download Japanese notes/);
});

test('Downloads offers the Chinese translators online and uses a portable archive when available', () => {
  const packs = packState({weightVersion: 'v1'});
  const cantonese = {...translation, id: 'translation-en-yue-win-x64', title: 'English → Cantonese', weightVersion: 'e3-e4a51aa8'};
  const mandarin = {...translation, id: 'translation-en-zh-win-x64', title: 'English → Mandarin', weightVersion: 'r1-e4-10b53fc1'};
  packs.status.packs.push(cantonese, mandarin);
  const html = () => renderToStaticMarkup(React.createElement(DownloadsDialog, {packs, onClose: noop}));
  assert.match(html(), /Study a text → Tools → Translate.*v1.*Download English → Japanese.*e3-e4a51aa8.*Download English → Cantonese.*r1-e4-10b53fc1.*Download English → Mandarin.*Simplified and Traditional Chinese.*Dictionaries/);
  cantonese.local = true;
  assert.match(html(), /Ready to install.*Install English → Cantonese.*Download English → Mandarin/);
  mandarin.state = 'outdated';
  mandarin.dir = 'installed';
  assert.match(html(), /Update English → Mandarin.*Remove English → Mandarin/);
});
