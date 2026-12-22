import {createRoot} from 'react-dom/client';
import {invoke} from '@tauri-apps/api/core';
import {langpackInstallFile, langpackStatus} from './languagePacks';
import {TRANSLATION_PACK_ID} from '../utils/languagePacks';
import {LearnStudyPanel} from '../components/Learn/LearnStudyPanel';

const sentences = [
  'See you tomorrow.',
  'What are you doing tonight?',
  'I forgot my umbrella at home.',
  'Do you want to get coffee after work?',
  'I think we should take the next train.',
  'The global warming is a really an important issue because penguins can die',
];

function waitFor<T extends Element>(mount: HTMLElement, label: string, find: () => T | undefined | null, timeout = 20000) {
  return new Promise<T>((resolve, reject) => {
    const check = () => {
      const element = find();
      if (!element) return;
      observer.disconnect();
      clearTimeout(timer);
      resolve(element);
    };
    const observer = new MutationObserver(check);
    const timer = setTimeout(() => {
      observer.disconnect();
      reject(new Error(`Timed out waiting for ${label}`));
    }, timeout);
    observer.observe(mount, {subtree: true, childList: true, attributes: true, characterData: true});
    check();
  });
}

// Hidden WebView2 windows can suspend animation frames. Keep the layout measurement
// separate so neither the timer nor the layout time is reported as a frame.
function nextFrameMs(started: number) {
  return new Promise<number | null>(resolve => {
    const frame = requestAnimationFrame(() => {
      clearTimeout(timer);
      resolve(Math.round(performance.now() - started));
    });
    const timer = setTimeout(() => {
      cancelAnimationFrame(frame);
      resolve(null);
    }, document.hidden ? 200 : 2000);
  });
}

export async function benchmarkTranslation() {
  const pack = (await langpackStatus()).packs.find(p => p.id === TRANSLATION_PACK_ID);
  const {smokeLanguagePacks} = await invoke<{smokeLanguagePacks?: string}>('sys_info');
  let installation = 'existing';
  if (pack && pack.state !== 'installed') {
    if (smokeLanguagePacks) {
      await langpackInstallFile([smokeLanguagePacks, pack.file].join('/'));
      installation = 'file';
    } else installation = 'download';
  }
  const mount = document.createElement('div');
  Object.assign(mount.style, {position: 'fixed', inset: '0 auto 0 0', width: '440px', zIndex: '10000'});
  document.body.append(mount);
  const root = createRoot(mount);
  const noop = () => undefined;
  try {
    root.render(<LearnStudyPanel lang="ja" languageLoaded openRouterApiKey="" openRouterModel=""
      onMoveToAnalyzer={noop} onLookup={noop} onOpenSettings={noop} />);
    const input = await waitFor(mount, 'the Study panel', () =>
      mount.querySelector<HTMLTextAreaElement>('textarea[aria-label="Text to translate"]'));
    if (installation === 'download') {
      const button = await waitFor(mount, 'Download offline translator', () =>
        mount.querySelector<HTMLButtonElement>('button[aria-label="Download offline translator"]:enabled'));
      button.click();
      const finished = await waitFor(mount, 'the downloaded pack', () => mount.querySelector('[role="alert"]') ??
        Array.from(mount.querySelectorAll('button')).find(b => b.textContent === 'Translate offline'), 135000);
      if (finished.matches('[role="alert"]')) throw new Error(finished.textContent ?? 'Download failed');
    }
    if (!await window.backend.invoke('translation:offline-ready')) throw new Error('Offline translator is not installed.');
    const result = 'p[role="status"][lang="ja"]';
    const samples = [];
    const edit = (source: string) => {
      // Use the native setter so React sees the subsequent input event as a change.
      Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!.call(input, source);
      input.dispatchEvent(new Event('input', {bubbles: true}));
    };
    for (const source of sentences) {
      edit(source);
      const submit = await waitFor(mount, 'Translate offline', () => mount.querySelector(result) ? null :
        Array.from(mount.querySelectorAll<HTMLButtonElement>('button:enabled')).find(b => b.textContent === 'Translate offline'));
      const started = performance.now();
      submit.click();
      const output = await waitFor(mount, source, () => mount.querySelector(`${result}, p[role="alert"]`));
      const text = output.textContent?.trim() ?? '';
      if (!output.matches(result) || !/[\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Han}]/u.test(text)
        || !output.getBoundingClientRect().height) throw new Error(`No Japanese result for "${source}": ${text}`);
      const layoutMs = Math.round(performance.now() - started);
      samples.push({source, text, layoutMs, frameMs: await nextFrameMs(started)});
    }
    const [cold, ...warm] = samples;
    const dictionary = Array.from(mount.querySelectorAll('button')).find(b => b.textContent?.includes('Word by word'));
    if (!dictionary) throw new Error('Word by word unavailable');
    dictionary.click();
    const list = await waitFor(mount, 'offline dictionary', () =>
      mount.querySelector('ol[aria-label="English to Japanese dictionary"], [role="alert"]'));
    const words = list.querySelectorAll('li').length;
    if (words !== sentences.at(-1)!.split(' ').length || !list.textContent?.includes('ペンギン')) {
      throw new Error(`Unexpected word list: ${list.textContent}`);
    }
    dictionary.click();
    // Include the typing delay and first rendered frame, then erase a character to revisit a cached draft.
    const live = [];
    for (const source of ['Are you free', 'Are you free?', 'Are you free']) {
      const previous = mount.querySelector(result);
      const started = performance.now();
      edit(source);
      const output = await waitFor(mount, 'live translation', () => {
        const next = mount.querySelector(result);
        return next === previous ? null : next;
      });
      const text = output.textContent?.trim();
      const frameMs = await nextFrameMs(started);
      live.push({ source, text, frameMs, cached: mount.textContent.includes('Cached') });
    }
    if (!live[0].text || live[0].text !== live[2].text || !live[2].cached || live[1].cached) {
      throw new Error('Live backspace did not reuse the previous translation.');
    }
    const median = (times: number[]) => times.sort((a, b) => a - b)[Math.floor(times.length / 2)];
    return {
      installation, words, cold, warm, live,
      warmMedianLayoutMs: median(warm.map(s => s.layoutMs)),
      warmMedianFrameMs: warm.some(s => s.frameMs === null) ? null : median(warm.map(s => s.frameMs!)),
    };
  } finally {
    root.unmount();
    mount.remove();
  }
}
