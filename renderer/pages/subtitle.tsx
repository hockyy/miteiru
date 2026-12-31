import React, {useCallback, useEffect, useMemo, useRef, useState} from 'react';
import Head from 'next/head';
import {useRouter} from 'next/router';
import {ArrowLeft, Check, Clapperboard, X} from 'lucide-react';
import type {Track, Translation} from '../../main/subtitling/types';
import MeaningBox from '../components/Meaning/MeaningBox';
import {ClipShelf} from '../components/Subtitling/ClipShelf';
import {JapanesePanel} from '../components/Subtitling/JapanesePanel';
import {Stage, type StageSubtitle, Transport} from '../components/Subtitling/Stage';
import {Timeline, trackColors} from '../components/Subtitling/Timeline';
import {TranslationPanel} from '../components/Subtitling/TranslationPanel';
import {useLineAt, WatchPanel} from '../components/Subtitling/WatchPanel';
import {LiveCaptionOverlay} from '../components/Subtitle/LiveCaptionOverlay';
import {MiteiruSubtitleSlot, UI_HEADER_COLORS} from '../components/UI';
import {useClipPlayer} from '../hooks/useClipPlayer';
import useLearningState from '../hooks/useLearningState';
import useMeaning from '../hooks/useMeaning';
import useMiteiruTokenizer from '../hooks/useMiteiruTokenizer';
import useRubyCopy from '../hooks/useRubyCopy';
import {useStoreData} from '../hooks/useStoreData';
import {useSubtitling} from '../hooks/useSubtitling';
import {useSubtitlingControls} from '../hooks/useSubtitlingControls';
import {languageCodes} from '../languages/manifest';
import {defaultLearningStyling} from '../utils/CJKStyling';
import {withCurrentDefaultFont} from '../utils/fonts';
import {isTextEntryTarget} from '../utils/keyboardTargets';
import {deskKey, editableTracks, isMissed, optionalTranslation, practiceProgress, toSrt, trackNames, translationLanguage, watchTracks, writtenTracks} from '../utils/subtitling';
import {withSubtitlingReadings} from '../utils/subtitlingReadings';
import {getMiteiruAppName} from '../utils/utils';

/** A part of a line is hard to place without a little of what's around it. */
const PART_MARGIN_MS = 120;
const PART_SPEED = 0.75;
const headerButton = 'inline-flex h-9 shrink-0 cursor-pointer items-center gap-1.5 rounded-lg px-2 text-sm font-bold text-blue-900 hover:bg-yellow-100 focus-visible:outline-blue-600 disabled:opacity-50';

function Subtitling() {
  const router = useRouter();
  const {lang, tokenizeMiteiru, tokenizerModeLoaded} = useMiteiruTokenizer();
  const ready = tokenizerModeLoaded && lang === languageCodes.japanese;
  const desk = useSubtitling();
  const {shelf, clip, text, busy, error, edit, act, go, savedClip, closeClip} = desk;
  const player = useClipPlayer(clip?.video ?? null);
  const {clock, phase, playing, speed, playRange, playFrom, pause, resume, onEnded} = player;
  const {meaning, setMeaning, undo} = useMeaning();
  const [, setRuby] = useRubyCopy();
  const {getLearningStateClass, changeLearningState, setLearningLevel, getLearningState} = useLearningState(lang);
  const [styling] = useStoreData('user.styling.learning', defaultLearningStyling, withCurrentDefaultFont);
  const [preferred, setPreferred] = useStoreData<Translation>('subtitling.language', 'en');
  const [watching, setWatching] = useState(false);
  const [ended, setEnded] = useState(false);
  const [shown, setShown] = useState<Track[]>(['ja', 'en']);
  const input = useRef<HTMLTextAreaElement>(null);
  const line = clip?.line;
  const lines = useMemo(() => clip?.lines ?? [], [clip?.lines]);
  const track = clip?.track ?? 'ja';
  const index = lines.findIndex(item => item.id === line?.id);

  const [lineStart, lineEnd] = [line?.startMs ?? 0, line?.endMs ?? 0];
  const playLine = useCallback(() => { if (lineEnd) playRange({startMs: lineStart, endMs: lineEnd}); }, [lineStart, lineEnd, playRange]);
  const playPart = useCallback(({startMs, endMs}: {startMs: number; endMs: number}) => {
    playRange({startMs: Math.max(lineStart, startMs - PART_MARGIN_MS), endMs: Math.min(lineEnd, endMs + PART_MARGIN_MS)}, {rate: Math.min(PART_SPEED, speed), once: true});
  }, [lineStart, lineEnd, playRange, speed]);
  // Hear each line as it opens, once. Coming back from watching is not opening.
  const place = clip ? `${clip.id} ${clip.line.id}` : '';
  const heard = useRef('');
  useEffect(() => {
    if (!place) heard.current = '';
    if (phase !== 'ready' || !place || watching || heard.current === place) return;
    heard.current = place;
    playLine();
  }, [phase, place, watching, playLine]);
  // Ready to type on every new line, and again when the dictionary closes.
  const covered = !!line?.ja.open;
  useEffect(() => { if (place && !watching && !meaning) input.current?.focus({preventScroll: true}); }, [place, track, covered, watching, meaning]);
  useEffect(() => { onEnded(() => setEnded(true)); }, [onEnded]);

  const openLine = useCallback(async (at: number, next?: Track, retry?: boolean) => {
    const target = lines[at];
    if (!target) return null;
    setMeaning('');
    const update = await go(target.id, next ?? track, retry);
    // Pressing the line that's already open is asking to hear it.
    if (update && target.id === line?.id && !watching && (next === undefined || retry)) {
      playLine();
      input.current?.focus({preventScroll: true});
    }
    return update;
  }, [lines, go, track, line?.id, playLine, setMeaning, watching]);
  const translate = useCallback((next: Translation) => { void setPreferred(next); void openLine(index, next); }, [openLine, index, setPreferred]);

  // Missed lines, covered again and heard one after another. Ids, because the list on screen changes as they are caught.
  const [drill, setDrill] = useState<string[]>([]);
  const drillFrom = useCallback(async (ids: string[]) => {
    const at = lines.findIndex(item => item.id === ids[0]);
    const update = at >= 0 ? await openLine(at, 'ja', true) : null;
    if (update) setDrill(ids);
    return update;
  }, [lines, openLine]);
  const missed = useMemo(() => lines.filter(isMissed).map(item => item.id), [lines]);
  const left = useMemo(() => drill.filter(id => id !== line?.id), [drill, line?.id]);
  const language = track === 'ja' ? translationLanguage(lines, lines[index], preferred) : track;
  const progress = useMemo(() => practiceProgress(lines, index, track, preferred), [lines, index, track, preferred]);
  const {remaining, following, nextTrack, extra} = progress;
  const optional = !drill.length && !watching ? optionalTranslation(lines, track, progress) : undefined;
  const nextLine = useMemo(() => {
    if (left.length) return () => drillFrom(left);
    if (following && nextTrack) return () => {
      setDrill([]);
      return openLine(lines.indexOf(following), nextTrack);
    };
  }, [left, drillFrom, following, lines, nextTrack, openLine]);

  const watch = useCallback(async (from = 0) => {
    if (!watching) {
      const saved = await savedClip();
      if (!saved) return false;
      const tracks = watchTracks(saved.lines, language);
      if (!tracks.length) return false;
      setShown(tracks);
    }
    setMeaning('');
    setEnded(false);
    setWatching(true);
    playFrom(from, 1);
    return true;
  }, [savedClip, language, playFrom, setMeaning, watching]);
  const stopWatching = useCallback(() => { pause(); setWatching(false); setEnded(false); }, [pause]);
  const redo = useCallback(async () => {
    const update = await drillFrom(missed);
    if (update && watching) {
      heard.current = '';
      stopWatching();
    }
    return update;
  }, [drillFrom, missed, stopWatching, watching]);
  const save = useCallback(async (which: Track) => {
    const saved = await savedClip();
    if (!saved) return false;
    const srt = toSrt(saved.lines, which);
    if (!srt) return false;
    return window.backend.invoke('saveFile', ['srt'], srt, `${saved.title.replace(/[\\/:*?"<>|]+/g, ' ').trim() || 'subtitles'}.${which}.srt`);
  }, [savedClip]);
  const leaveClip = useCallback(async () => { stopWatching(); setDrill([]); setMeaning(''); return closeClip(); }, [closeClip, setMeaning, stopWatching]);

  useSubtitlingControls({desk: {...desk, closeClip: leaveClip}, player, ready, watching, shown, playLine, playPart, openLine, watch, stopWatching, setShown, save,
    missed: missed.length, drilling: drill.length > 0 ? left.length : null, redo, nextLine: nextLine || undefined, optional});

  const firstMiss = phase === 'ready' && track === 'ja' && line?.ja.open && line.ja.checked?.trim()
    ? line.ja.check?.notes.find(note => !note.soft) : undefined;
  useEffect(() => {
    if (!place && !meaning) return;
    const hear = () => watching ? resume() : playLine();
    const run = {
      closeWord: () => setMeaning(''), hear, toggle: () => playing ? pause() : hear(), stopWatching,
      hearMiss: firstMiss && (() => playPart(firstMiss)),
      previous: () => { void openLine(index - 1); }, next: () => { void openLine(index + 1); },
      unfinished: !busy && nextLine ? () => { void nextLine(); } : undefined,
    };
    const onKey = (event: KeyboardEvent) => {
      const key = deskKey(event, {typing: isTextEntryTarget(event.target), word: !!meaning, watching});
      const action = key && run[key];
      if (!action) return;
      event.preventDefault();
      if (!event.repeat || (key !== 'hearMiss' && key !== 'unfinished')) action();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [place, meaning, watching, index, openLine, playLine, playPart, firstMiss, pause, playing, resume, stopWatching, setMeaning, busy, nextLine]);

  const at = useLineAt(clock, lines);
  const subtitles: StageSubtitle[] = watching ? shown.map(key => ({lang: key, text: lines[at]?.drafts[key].subtitle ?? ''}))
    : clip?.translationOnly && line?.answer ? [{lang: 'ja', text: line.answer.text}, {lang: track, text}] : [{lang: track, text}];
  const translated = !!line && (track === 'ja' ? line.translations.en.compared || line.translations.id.compared : line.translations[track].compared);
  // A speaker can use a different reading from the dictionary. Prefer the clip's own readings.
  const tokenizeAnswer = useCallback(async (value: string) =>
    withSubtitlingReadings(await tokenizeMiteiru(value), line?.answer), [tokenizeMiteiru, line?.answer]);
  const renderLine = (value: string) => <MiteiruSubtitleSlot className="overflow-x-auto px-2 py-3"><LiveCaptionOverlay caption={value} lang={languageCodes.japanese} tokenizeMiteiru={tokenizeAnswer} setMeaning={setMeaning}
    // Meanings under the words would do the translating, so they wait until the learner has written one.
    subtitleStyling={{...styling, showMeaning: styling.showMeaning && translated, text: {...styling.text, fontSize: `${Math.min(34, parseFloat(styling.text.fontSize) || 34)}px`}}}
    getLearningStateClass={getLearningStateClass} changeLearningState={changeLearningState} setRubyCopyContent={setRuby}/></MiteiruSubtitleSlot>;

  const blocked = tokenizerModeLoaded && !ready ? 'Subtitling clips needs Japanese. Go to Home, choose Japanese and come back.' : undefined;
  const notice = desk.arrived;
  const review = notice && notice.clip === clip?.id && (notice.line !== line?.id || notice.lang !== track) ? lines.findIndex(item => item.id === notice.line) : -1;
  const popup = <MeaningBox lang={lang} meaning={meaning} setMeaning={setMeaning} tokenizeMiteiru={tokenizeMiteiru} setLearningLevel={setLearningLevel}
    getLearningState={getLearningState} onBack={undo} showCloseButton/>;
  const head = <Head><title>{`${clip ? `${clip.title} · ` : ''}${getMiteiruAppName()}`}</title></Head>;

  if (!clip || !line) return <>
    {head}
    <ClipShelf shelf={shelf} busy={busy} error={error} blocked={blocked} onHome={() => router.push('/home')} onOpen={desk.openClip}
      onChoose={desk.chooseFolder} onStandard={desk.useStandardFolder} onRefresh={desk.refresh}/>
  </>;

  const panel = {line, text, busy: !!busy, input, onText: edit, onNext: nextLine && (() => { void nextLine(); }), renderLine};
  return <>
    {head}
    {popup}
    <div className="flex h-screen w-screen min-w-0 flex-col overflow-hidden text-blue-950">
      <header className={`${UI_HEADER_COLORS} z-[2] flex shrink-0 items-center gap-2 px-2 py-2 sm:px-4`}>
        <button type="button" className={headerButton} disabled={!!busy} onClick={leaveClip}><ArrowLeft size={17} aria-hidden="true"/> Clips</button>
        <div className="min-w-0 flex-1 text-center">
          <h1 lang="ja" className="truncate text-sm font-extrabold text-blue-950">{clip.title}</h1>
          {clip.people.length > 0 && <p className="truncate text-xs font-semibold text-blue-800">{clip.people.join(', ')}</p>}
        </div>
        <span role="status" className={`hidden text-xs font-semibold min-[720px]:inline ${desk.saveState === 'failed' ? 'text-red-800' : 'text-blue-800'}`}>
          {{saved: 'Saved', saving: 'Saving…', failed: 'Not saved'}[desk.saveState]}
        </span>
        <button type="button" aria-label={watching ? 'Back to the lines' : 'Watch with my subtitles'} disabled={!watching && (phase !== 'ready' || !!busy || !writtenTracks(lines, track, text).length)}
          onClick={() => watching ? stopWatching() : watch()} aria-pressed={watching}
          className="inline-flex h-9 shrink-0 cursor-pointer items-center gap-2 rounded-xl bg-blue-700 px-3 text-sm font-extrabold text-white shadow-[0_2px_0_0_#1e3a8a] hover:bg-blue-800 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-800 disabled:cursor-default disabled:opacity-45">
          <Clapperboard size={17} aria-hidden="true"/> <span className="hidden min-[620px]:inline">{watching ? 'Back to the lines' : 'Watch with my subtitles'}</span>
        </button>
      </header>
      {error && <div role="alert" className="z-[2] flex items-center gap-3 border-b border-red-200 bg-red-50 px-4 py-2 text-sm font-semibold text-red-900">
        <p className="flex-1">{error}</p><button type="button" className="cursor-pointer rounded p-1 hover:bg-red-100" aria-label="Dismiss" onClick={desk.dismissError}><X size={16}/></button>
      </div>}
      {notice && review >= 0 && <div role="status" className="z-[2] flex items-center gap-3 border-b border-yellow-200 bg-yellow-100 px-4 py-2 text-sm font-bold text-blue-950">
        <p className="flex-1">Your {trackNames[notice.lang]} review for line {review + 1} is here.</p>
        <button type="button" className="cursor-pointer rounded-lg border border-blue-200 bg-white px-2.5 py-1 text-xs hover:bg-yellow-50" onClick={() => {
          desk.dismissArrived();
          if (watching) stopWatching();
          void openLine(review, notice.lang);
        }}>Read it</button>
        <button type="button" className="cursor-pointer rounded p-1 hover:bg-yellow-200" aria-label="Later" onClick={desk.dismissArrived}><X size={16}/></button>
      </div>}

      <div className="flex min-h-0 flex-1">
        <div className="@container flex min-w-[190px] shrink-0 flex-col" style={{width: 'clamp(190px, calc((100vh - 250px) * var(--video-aspect, 0.5625) + 40px), 52vw)'}}>
          <Stage player={player} subtitles={subtitles}/>
          <Transport player={player} shortcut="Alt + R" onPlay={() => watching ? ended ? watch() : resume() : playLine()}/>
        </div>
        <main className="flex min-w-0 flex-1 flex-col border-l border-blue-200 bg-blue-50">
          {watching ? <div className="mx-auto flex min-h-0 w-full max-w-3xl flex-1 flex-col p-3 sm:p-4">
            <WatchPanel translationOnly={clip.translationOnly} title={clip.title} lines={lines} clock={clock} shown={shown} ended={ended} onShown={setShown} onPlay={watch} onClose={stopWatching} onSave={save}
              onRedo={missed.length ? () => void redo() : undefined} onEdit={id => { stopWatching(); void openLine(lines.findIndex(item => item.id === id)); }}/>
          </div> : <>
            <nav aria-label="Subtitle tracks" className="shrink-0 px-3 pt-3 sm:px-5"><div className="mx-auto flex max-w-3xl flex-wrap items-center gap-2">
              <p className="text-sm font-extrabold text-blue-950">Line {line.number} <span className="font-semibold text-blue-800">of {lines.length}</span></p>
              {!drill.length && (nextLine && following && nextTrack
                ? <button type="button" disabled={!!busy} onClick={() => void nextLine()} aria-keyshortcuts="Alt+N N"
                    title={`${extra ? 'Extra practice' : 'Next unfinished'} · Line ${following.number} · ${trackNames[nextTrack]} (Alt + N)`}
                    className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-blue-200 bg-white px-2 py-1 text-xs font-bold text-blue-800 hover:bg-yellow-100">
                    {remaining} left · {extra ? `Next in ${trackNames[extra]}` : 'Next unfinished'} <kbd className="hidden min-[1040px]:inline">Alt + N</kbd>
                  </button>
                : <span className="text-xs font-bold text-blue-800">{extra ? `Last line in ${trackNames[extra]}` : remaining ? 'Last one left' : 'All lines done'}</span>)}
              {drill.length > 0 && <span className="inline-flex items-center gap-1 rounded-lg bg-yellow-200 py-1 pl-2.5 pr-1 text-xs font-bold text-blue-950">
                Hearing missed lines again{left.length > 0 && ` · ${left.length} left`}
                <button type="button" className="cursor-pointer rounded p-0.5 hover:bg-yellow-300" aria-label="Stop going through missed lines" onClick={() => setDrill([])}><X size={14}/></button>
              </span>}
              <span className="mr-auto"/>
              <div className="flex gap-1 rounded-xl border border-blue-200 bg-white p-1 shadow-[0_2px_0_0_#bfdbfe]">
                {editableTracks(clip.translationOnly).map(key => {
                  const draft = lines[index]?.drafts[key];
                  const done = draft?.done && !draft.retry;
                  return <button key={key} type="button" aria-pressed={track === key} disabled={!!busy} onClick={() => key === 'ja' ? void openLine(index, 'ja') : translate(key)}
                    className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-lg px-2.5 text-sm font-extrabold text-blue-900 hover:bg-yellow-100 aria-pressed:bg-blue-700 aria-pressed:text-white">
                    {done ? <Check size={14} strokeWidth={3.5} aria-label="done"/> : <span aria-hidden="true" className={`size-2 rounded-full ring-1 ring-white ${trackColors[key].dot}`}/>}
                    {trackNames[key]}
                  </button>;
                })}
              </div>
            </div></nav>
            <div key={`${line.id} ${track}`} className="@container min-h-0 flex-1 overflow-y-auto px-3 py-3 sm:px-5">
              <div className="mx-auto max-w-3xl space-y-3 pb-4">
                {line.changed && <p className="rounded-xl border border-yellow-200 bg-yellow-100 px-3 py-2 text-sm font-semibold text-blue-950">This line was corrected in the clip since you worked on it. Your subtitles are unchanged.</p>}
                {track === 'ja' ? <JapanesePanel {...panel} drilling={drill.length > 0} preferred={language} onCheck={() => void act('check', text)} onHint={word => void act('hint', word)}
                  onReveal={() => void act('reveal')} onAgain={() => { void act('again', 'ja'); playLine(); }} onAccept={() => void act('accept')} onPlay={playPart} onTranslate={translate}/>
                  : <TranslationPanel key={`${place} ${track}`} {...panel} lang={track} optional={optional}
                    onWatch={!remaining && !drill.length && phase === 'ready' ? () => void watch() : undefined}
                    onMore={optional?.next && optional.track !== track ? () => void openLine(optional.next! - 1, optional.track) : undefined}
                    onCompare={() => void act('compare', track, text)} onAgain={async () => {
                    if (await act('again', track)) { input.current?.focus({preventScroll: true}); playLine(); }
                  }}
                    onJudge={verdict => void act('judge', track, verdict)} onAsk={() => void act('ask', track, text)} onWithdraw={() => void act('withdraw', track)}
                    onJapanese={() => void openLine(index, 'ja')}/>}
              </div>
            </div>
          </>}
        </main>
      </div>
      <Timeline translationOnly={clip.translationOnly} lines={lines} current={watching ? lines[at]?.id ?? '' : line.id} track={track} clock={clock} disabled={!!busy}
        blind={!watching && (track === 'ja' ? line.ja.open : !translated)} coverPending={!watching && track !== 'ja'} onGo={(id, key) => {
        // While watching, the gutter still belongs to the line that was open before.
        const target = id ? lines.findIndex(item => item.id === id) : index;
        if (watching) stopWatching();
        void openLine(target, target === index && key === track ? undefined : key);
      }}/>
    </div>
  </>;
}

export default Subtitling;
