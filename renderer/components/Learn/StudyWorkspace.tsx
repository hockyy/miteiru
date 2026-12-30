import React, {useEffect, useRef, useState, type ReactNode} from 'react';
import {
  ArrowLeft, BookOpen, Captions, Inbox, ListOrdered, Mic, PanelLeft, PencilLine, Play, Settings, X,
} from 'lucide-react';
import {useStoreData} from '../../hooks/useStoreData';
import {useAppControls} from '../../hooks/useAppControls';
import {UI_COLUMN_BG, UI_HEADER_COLORS, UI_SECTION_LABEL} from '../UI';
import type {PracticeView} from './TranslationPractice';
import type {LiveCaptionsState} from '../../types/liveCaptions';

export type ReferenceTool = 'translate' | 'grammar' | 'characters';
export type StudyView = PracticeView | 'live';

/** Returning to Read restarts the Google Translate timer even without entering fresh text. */
export function studyViewDecision(target: string, current: StudyView, autoTranslate: boolean, historyAvailable: boolean) {
  if (target === 'read' && current !== 'closed' && autoTranslate) {
    return 'Resume Google auto-translate in Read? The selected line and future selections may be sent to Google.';
  }
  if (target === 'live' && historyAvailable) return 'Show your caption history in Miteiru?';
}

type Side = 'tools' | 'sentences';
const modes = [
  ['closed', 'Read', BookOpen], ['live', 'Live captions', Captions],
  ['practice', 'Practice', PencilLine], ['inbox', 'Inbox', Inbox],
] as const;

/** On small screens a side panel takes the place of the document until dismissed. */
export function useStudyPanels(autoShowLines: boolean) {
  const [width, setWidth] = useState(1200);
  const [toolsOpen, setToolsOpen] = useState(true);
  const [linesOpen, setLinesOpen] = useState<boolean | null>(null);
  const [front, setFront] = useState<Side | null>(null);
  useEffect(() => {
    const update = () => setWidth(window.innerWidth);
    update();
    window.addEventListener('resize', update);
    return () => window.removeEventListener('resize', update);
  }, []);
  const compact = width < 960;
  function show(side: Side, open = true) {
    if (compact) setFront(open ? side : null);
    else if (side === 'tools') setToolsOpen(open);
    else setLinesOpen(open);
  }
  return {
    width, compact, show,
    tools: compact ? front === 'tools' : toolsOpen,
    lines: compact ? front === 'sentences' : linesOpen ?? autoShowLines,
    document: !compact || !front,
    focusDocument: () => setFront(null),
  };
}

type Panels = ReturnType<typeof useStudyPanels>;
interface WorkspaceProps {
  panels: Panels;
  language: string;
  view: StudyView;
  onView: (view: StudyView) => void;
  liveStatus: LiveCaptionsState;
  micActive?: boolean;
  saving: boolean;
  inboxCount: number;
  lineCount: number;
  onHome: () => void;
  onSettings: () => void;
  onVideo: () => void;
  tool: ReferenceTool;
  onTool: (tool: ReferenceTool) => void;
  canExplore: boolean;
  japanese: boolean;
  reference: ReactNode;
  children: ReactNode;
  sentences: ReactNode;
  details: ReactNode;
}

const iconButton = 'inline-flex h-9 shrink-0 cursor-pointer items-center justify-center gap-1.5 rounded-lg px-2 text-sm font-bold text-blue-900 transition-colors hover:bg-yellow-100 aria-pressed:bg-white aria-pressed:text-blue-900 aria-pressed:shadow-[0_2px_0_0_#93c5fd] focus-visible:outline-blue-600';

function StudyHeader({panels, language, view, onView, liveStatus, micActive, saving, inboxCount, lineCount, onHome, onSettings, onVideo}: WorkspaceProps) {
  const liveIndicator = liveStatus === 'running' ? (micActive ? 'Microphone on' : 'On') : liveStatus === 'starting' ? 'Starting' : liveStatus === 'error' ? 'Error' : '';
  return (
    <header className={`${UI_HEADER_COLORS} grid shrink-0 grid-cols-[1fr_auto] items-center gap-2 px-2 py-2 sm:px-4 min-[900px]:grid-cols-[1fr_auto_1fr]`}>
      <div className="flex items-center gap-1">
        <button type="button" className={iconButton} onClick={onHome} title="Return home">
          <ArrowLeft size={17} aria-hidden="true"/> Home
        </button>
        <span className="mx-1 hidden h-5 w-px bg-blue-300 sm:block"/>
        <button type="button" className={iconButton} aria-pressed={panels.tools}
          aria-label="Study tools" title="Translation, grammar and character tools"
          onClick={() => panels.show('tools', !panels.tools)}>
          <PanelLeft size={18} aria-hidden="true"/>
          <span className="hidden min-[430px]:inline">Tools</span>
        </button>
        <span className="ml-2 hidden text-sm font-semibold text-blue-800 min-[1080px]:inline">{language}</span>
      </div>
      <nav aria-label="Study" className="order-last col-span-2 flex justify-center gap-1 rounded-xl border border-blue-200 bg-white p-1 shadow-[0_2px_0_0_#bfdbfe] min-[900px]:order-none min-[900px]:col-span-1">
        {modes.map(([key, title, Icon]) => key === 'live' && liveStatus === 'unsupported' ? null : (
          <button type="button" key={key} disabled={saving} onClick={() => onView(key)}
            aria-pressed={view === key && panels.document}
            title={key === 'live' && liveIndicator ? `Live captions · ${liveIndicator}` : title}
            className="inline-flex h-9 flex-auto cursor-pointer items-center justify-center gap-1.5 whitespace-nowrap rounded-lg px-1 text-sm font-extrabold text-blue-900 transition-colors hover:bg-yellow-100 focus-visible:outline-blue-600 disabled:opacity-60 aria-pressed:bg-blue-700 aria-pressed:text-white aria-pressed:shadow-[0_2px_0_0_#1e3a8a] min-[460px]:px-2 min-[900px]:flex-none min-[1120px]:px-4">
            {key === 'live' && micActive ? <Mic size={16} aria-hidden="true"/> :
              <Icon size={16} className="hidden min-[460px]:block" aria-hidden="true"/>}
            {key === 'live' ? <>
              <span className="hidden min-[460px]:inline">{title}</span>
              <span className="min-[460px]:hidden">Live<span className="sr-only"> captions</span></span>
              {liveIndicator && <span className={`size-2 rounded-full ring-1 ring-white ${liveStatus === 'error' ? 'bg-red-500' : liveStatus === 'starting' ? 'bg-amber-400' : 'bg-green-500'}`}>
                <span className="sr-only">{liveIndicator}</span>
              </span>}
            </> : title}
            {key === 'inbox' && inboxCount > 0 && <span className="rounded-md bg-yellow-200 px-1.5 text-xs tabular-nums text-blue-950">{inboxCount}</span>}
          </button>
        ))}
      </nav>
      <div className="flex items-center justify-end gap-1">
        <button type="button" className={iconButton} aria-label="Sentences" title="Sentences and Anki cards"
          aria-pressed={panels.lines} onClick={() => panels.show('sentences', !panels.lines)}>
          <ListOrdered size={18} aria-hidden="true"/>
          <span className="hidden min-[520px]:inline min-[900px]:max-[979px]:hidden">Sentences</span>
          {lineCount > 0 && <span className="text-xs tabular-nums">{lineCount}</span>}
        </button>
        <button type="button" className={iconButton} aria-label="Back to video" title="Back to video" onClick={onVideo}>
          <Play size={17} aria-hidden="true"/><span className="hidden min-[1050px]:inline">Video</span>
        </button>
        <button type="button" className={iconButton} aria-label="Settings" title="Settings (X)" onClick={onSettings}>
          <Settings size={18} aria-hidden="true"/>
        </button>
      </div>
    </header>
  );
}

const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));

/** Drag by pointer or use the arrow keys. Write the preference only after a drag finishes. */
function Divider({label, value, min, max, onChange, vertical = false, reverse = false}: {
  label: string; value: number; min: number; max: number;
  onChange: (value: number, save: boolean) => void; vertical?: boolean; reverse?: boolean;
}) {
  const drag = useRef<{position: number; value: number; size: number} | null>(null);
  const adjust = (delta: number) => delta * (reverse ? -1 : 1);
  return <div role="separator" tabIndex={0} aria-label={label} aria-orientation={vertical ? 'horizontal' : 'vertical'}
    aria-valuemin={Math.round(min)} aria-valuemax={Math.round(max)} aria-valuenow={Math.round(value)}
    className={`group relative z-[1] shrink-0 touch-none bg-blue-200 hover:bg-blue-400 focus-visible:bg-blue-600 focus-visible:outline-none ${vertical ? 'h-px cursor-row-resize' : 'w-px cursor-col-resize'}`}
    onKeyDown={event => {
      const keys = vertical ? ['ArrowUp', 'ArrowDown'] : ['ArrowLeft', 'ArrowRight'];
      if (!keys.includes(event.key)) return;
      event.preventDefault();
      onChange(clamp(value + adjust(event.key === keys[0] ? -2 : 2), min, max), true);
    }}
    onPointerDown={event => {
      if (event.button !== 0) return;
      event.preventDefault();
      const parent = event.currentTarget.parentElement!;
      drag.current = {position: vertical ? event.clientY : event.clientX, value, size: vertical ? parent.clientHeight : parent.clientWidth};
      event.currentTarget.setPointerCapture(event.pointerId);
    }}
    onPointerMove={event => {
      if (!drag.current) return;
      const {position, value: start, size} = drag.current;
      const delta = ((vertical ? event.clientY : event.clientX) - position) / size * 100;
      onChange(clamp(start + adjust(delta), min, max), false);
    }}
    onLostPointerCapture={() => {
      if (drag.current) onChange(value, true);
      drag.current = null;
    }}>
    <div className={vertical ? 'absolute inset-x-0 -top-1 h-2' : 'absolute inset-y-0 -left-1 w-2'}/>
  </div>;
}

function useSplit(key: string, initial: number) {
  const [saved, save] = useStoreData(key, initial);
  const [value, setValue] = useState<number | null>(null);
  return [value ?? saved, (next: number, persist: boolean) => {
    setValue(next);
    if (persist) return save(next);
  }] as const;
}

export function StudyWorkspace(props: WorkspaceProps) {
  const {panels, children, reference, sentences, details, tool, onTool, canExplore, japanese} = props;
  const {compact, width, tools, lines} = panels;
  const [left, resizeLeft] = useSplit('learn.layout.leftColumnWidth', 30);
  const [oldMiddle] = useStoreData('learn.layout.middleColumnWidth', 48);
  const [right, resizeRight] = useSplit('learn.layout.rightColumnWidth', 100 - left - oldMiddle);
  const [height, resizeHeight] = useSplit('learn.layout.sentencesSectionHeight', 45);
  const minLeft = 31000 / width;
  const minRight = 23000 / width;
  const maxLeft = Math.min(55, 100 - 40000 / width - (lines ? minRight : 0));
  const leftPercent = clamp(left, minLeft, maxLeft);
  const maxRight = Math.min(50, 100 - 40000 / width - (tools ? leftPercent : 0));
  const rightPercent = clamp(right, minRight, maxRight);
  const showList = props.lineCount > 0 || !details;
  const showHeight = lines && !!details && showList;
  useAppControls({
    scope: 'layout',
    state: {
      compact,
      toolsWidth: tools ? compact ? 100 : leftPercent : null,
      sentencesWidth: lines ? compact ? 100 : rightPercent : null,
      sentencesHeight: showHeight ? height : null,
    },
    actions: {
      toolsWidth: !compact && tools && {
        label: 'Set the Study tools width as a percentage of the workspace.',
        args: {percent: {type: 'number', minimum: minLeft, maximum: maxLeft}},
        run: ({percent}) => resizeLeft(percent, true),
      },
      sentencesWidth: !compact && lines && maxRight > minRight && {
        label: 'Set the Sentences panel width as a percentage of the workspace.',
        args: {percent: {type: 'number', minimum: minRight, maximum: maxRight}},
        run: ({percent}) => resizeRight(percent, true),
      },
      sentencesHeight: showHeight && {
        label: 'Set the percentage of the panel above the Anki card.',
        args: {percent: {type: 'number', minimum: 20, maximum: 80}},
        run: ({percent}) => resizeHeight(percent, true),
      },
    },
  });
  const tabs: [ReferenceTool, string][] = [['translate', 'Translate']];
  if (japanese) tabs.push(['grammar', 'Grammar']);
  if (canExplore) tabs.push(['characters', 'Characters']);
  return (
    <div className="flex h-screen w-full min-w-0 flex-col overflow-hidden bg-white text-blue-950">
      <StudyHeader {...props}/>
      <div className="flex min-h-0 flex-1">
        <aside aria-label="Study tools" hidden={!tools} className="min-w-0 shrink-0 bg-white"
          style={{width: compact ? '100%' : `${leftPercent}%`}}>
          <div className="flex h-full flex-col">
            <div className="flex shrink-0 items-center gap-0.5 border-b border-yellow-200 bg-yellow-100 px-2">
              {tabs.map(([id, name]) => <button key={id} type="button" aria-pressed={tool === id}
                title={id === 'characters' ? 'Character tree' : name}
                className="h-11 cursor-pointer border-b-2 border-transparent px-2 text-[13px] font-extrabold text-blue-900 hover:bg-yellow-200 focus-visible:outline-blue-600 aria-pressed:border-blue-700 aria-pressed:text-blue-700"
                onClick={() => onTool(id)}>{name}</button>)}
              <button type="button" className={`ml-auto ${iconButton}`} aria-label="Close study tools"
                onClick={() => panels.show('tools', false)}><X size={16}/></button>
            </div>
            <div className="min-h-0 flex-1">{reference}</div>
          </div>
        </aside>
        {!compact && tools && <Divider label="Study tools width" value={leftPercent} min={minLeft} max={maxLeft} onChange={resizeLeft}/>}
        <div hidden={!panels.document} className={`min-w-0 flex-1 overflow-hidden ${UI_COLUMN_BG}`}>{children}</div>
        {!compact && lines && <Divider label="Sentence list width" value={rightPercent} min={minRight} max={maxRight} onChange={resizeRight} reverse/>}
        <aside aria-label="Sentences and Anki cards" hidden={!lines} className="min-w-0 shrink-0 bg-white"
          style={{width: compact ? '100%' : `${rightPercent}%`}}>
          <div className="flex h-full flex-col">
            <div className={`${UI_SECTION_LABEL} flex h-11 shrink-0 items-center gap-2`}>
              <h2 className="text-sm font-extrabold">{showList ? 'Sentences' : 'Study results'}</h2>
              {props.lineCount > 0 && <span className="text-xs font-bold tabular-nums text-blue-800">{props.lineCount}</span>}
              <button type="button" className={`ml-auto ${iconButton}`} aria-label="Close sentences"
                onClick={() => panels.show('sentences', false)}><X size={16}/></button>
            </div>
            <div className="flex min-h-0 flex-1 flex-col">
              {showList && <div className="min-h-0 overflow-y-auto p-2" style={{height: details ? `${height}%` : '100%'}}>{sentences}</div>}
              {details && showList && <Divider label="Sentence list height" value={height} min={20} max={80} onChange={resizeHeight} vertical/>}
              {details && <div className="min-h-0 flex-1 overflow-hidden p-2">{details}</div>}
            </div>
          </div>
        </aside>
      </div>
    </div>
  );
}
