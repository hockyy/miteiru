import React, {useEffect} from 'react';
import {AudioLines, BookOpen, Captions, History, LoaderCircle, Play, RotateCcw, Square} from 'lucide-react';
import type useLiveCaptions from '../../hooks/useLiveCaptions';
import {liveCaptionRefreshIntervals} from '../../types/liveCaptions';
import {isMacPlatform} from '../../utils/platform';
import {captionModel} from '../../utils/languagePacks';
import {MiteiruSubtitleSlot, UI_SECTION, UI_SECTION_LIVE, UI_SELECT} from '../UI';
import {Button} from '../Utils/Button';
import {CopyButton} from '../Utils/CopyButton';
import {LiveCaptionHistory} from '../Subtitle/LiveCaptionHistory';
import {LiveCaptionActivity} from '../Subtitle/LiveCaptionActivity';
import {LiveCaptionSource} from '../Subtitle/LiveCaptionSource';
import {CaptionClickThrough, FloatCaptionButton} from '../Subtitle/FloatCaptionButton';
import {FloatingFontPicker} from '../Subtitle/FloatingFontPicker';
import {ShareCaptionsButton} from '../Subtitle/CaptionSharing';

interface LearnLiveCaptionControlProps {
  liveCaptions: ReturnType<typeof useLiveCaptions>;
  liveOverlay: React.ReactNode;
  onCopyCaption: (text: string) => void;
  /** Read keeps the current subtitle above the passage, with a shortcut to the full transcript. */
  onOpenHistory?: () => void;
}

export function LearnLiveCaptionControl({
  liveCaptions, liveOverlay, onCopyCaption, onOpenHistory,
}: LearnLiveCaptionControlProps) {
  const {supported, running, starting, error, caption, history, refreshIntervalMs, setRefreshIntervalMs, toggle, source, floating} = liveCaptions;
  const {setOpen} = history;
  const compact = !!onOpenHistory;
  useEffect(() => {
    if (!supported || compact) return;
    setOpen(true);
    return () => setOpen(false);
  }, [supported, compact, setOpen]);

  if (!supported) return null;
  const active = running && !starting && !error;
  const text = active ? caption.trim() : '';
  const local = source && source.options.kind !== 'windows';
  const mic = source?.options.kind === 'mic';
  const provider = local ? captionModel(source.options.packId).label : isMacPlatform() ? 'Apple Live Captions' : 'Windows Live Captions';
  const selected = source && (mic ? source.devices?.microphones : source.devices?.apps)
    ?.filter(item => source.options.ids.includes(item.id)).map(item => item.name).join(', ');
  const input = mic ? 'Microphone' : source?.options.kind === 'apps' ? 'Selected apps' : 'System audio';
  const Icon = starting ? LoaderCircle : running ? Square : error ? RotateCcw : Play;
  return (
    <div className="@container space-y-4 text-blue-950">
      <section aria-label="Live captions" className={active ? UI_SECTION_LIVE : UI_SECTION}>
        <div className={`flex flex-wrap items-center gap-2 border-b px-3 py-2.5 ${active ? 'border-green-200' : 'border-blue-100 bg-white'}`}>
          <h2 className="mr-auto flex items-center gap-2 text-sm font-extrabold">
            <Captions size={20} aria-hidden="true" className={active ? 'text-green-700' : 'text-blue-700'}/>
            {mic && compact ? 'Mic captions' : 'Live captions'}
            {active && <LiveCaptionActivity local={!!local}/>}
          </h2>
          <div className="ml-auto flex flex-wrap items-center justify-end gap-2">
            {!compact && <label className="flex items-center gap-2 text-xs font-bold text-blue-800">
              <span className="hidden whitespace-nowrap @min-[460px]:inline">Update every</span>
              <select className={`${UI_SELECT} w-auto`} value={refreshIntervalMs} aria-label="Caption refresh"
                onChange={event => setRefreshIntervalMs(Number(event.currentTarget.value))}>
                {liveCaptionRefreshIntervals.map(ms => <option key={ms} value={ms}>{ms === 1000 ? '1 s' : `${ms} ms`}</option>)}
              </select>
            </label>}
            {active && floating && <FloatCaptionButton control={floating}/>}
            {liveCaptions.sharing && <ShareCaptionsButton sharing={liveCaptions.sharing}/>}
            {onOpenHistory && (
              <Button type="secondary" size="small" onPress={onOpenHistory}>
                <History size={15} aria-hidden="true"/>History
              </Button>
            )}
            <Button type={running ? 'secondary' : 'primary'} size="small"
              disabled={(starting && !error) || (!running && source?.canStart === false)} onPress={toggle}>
              <Icon size={14} aria-hidden="true" className={starting ? 'motion-safe:animate-spin' : ''}/>
              {starting && !error ? 'Starting…' : running ? 'Stop' : error ? 'Retry' : mic ? 'Start mic captions' : 'Start captions'}
            </Button>
          </div>
        </div>
        {floating?.error && <p role="alert" className="bg-amber-50 px-3 py-2 text-xs text-amber-900">{floating.error}</p>}
        {(running || starting) && (!compact || local || floating?.open) && (
          <div className="flex items-center gap-2 bg-white px-3 pt-2 text-xs font-bold text-blue-800">
            <p className="mr-auto truncate" title={selected}>
              {provider}{local && ` · ${input}`}{selected && ` · ${selected}`}
            </p>
            {floating && <CaptionClickThrough control={floating}/>}
          </div>
        )}
        {!compact && !running && !starting && <LiveCaptionSource source={source} disabled={false}/>}
        {!compact && liveCaptions.floatingFont && <FloatingFontPicker font={liveCaptions.floatingFont}/>}
        <div className="bg-white">
          {error ? (
            <p role="alert" className="select-text bg-red-50 px-4 py-3 text-sm text-red-800 [overflow-wrap:anywhere]">{error}</p>
          ) : text ? (
            // Anchor the newest words at the bottom when a long caption wraps.
            <div className={`flex flex-col-reverse overflow-auto ${compact ? 'max-h-[max(11rem,30vh)]' : 'max-h-[max(12rem,35vh)]'}`}>
              <MiteiruSubtitleSlot className={`shrink-0 px-2 ${compact ? 'py-2' : 'min-h-32 py-4'}`}>
                {liveOverlay}
              </MiteiruSubtitleSlot>
            </div>
          ) : (
            <div className={`flex flex-col items-center justify-center gap-2 px-4 text-center ${compact ? 'py-3' : 'min-h-32 py-5'}`}>
              {!compact && <AudioLines size={28} aria-hidden="true" className={active ? 'text-green-700' : 'text-blue-600'}/>}
              <p role="status" className="text-sm font-bold">
                {starting ? `Starting ${provider}…` : running ? 'Waiting for captions…' :
                  source?.options.kind === 'mic' ? 'Follow speech from your microphone.' : 'Follow a stream or video playing on your computer.'}
              </p>
              {!compact && !starting && <p className="text-sm text-blue-800">
                {running ? 'When a caption appears, select a word to look it up.' : 'Start captions, then select any word to look it up.'}
              </p>}
            </div>
          )}
          {text && <div className="flex flex-wrap items-center justify-end gap-2 px-3 pb-3">
            {!compact && <p className="mr-auto text-xs text-blue-800">Select a word to look it up.</p>}
            <div className="flex items-center gap-2">
              <CopyButton text={text} className="border-blue-200 font-bold text-blue-900 hover:bg-yellow-100"/>
              <Button type="secondary" size="small" onPress={() => onCopyCaption(text)}>
                <BookOpen size={15} aria-hidden="true"/>Add to Read
              </Button>
            </div>
          </div>}
        </div>
      </section>
      {!compact && <>
        {history.error && <p role="alert" className="text-sm text-red-800">{history.error}</p>}
        <LiveCaptionHistory entries={history.entries} onRead={onCopyCaption} onClear={history.clear}/>
      </>}
    </div>
  );
}
