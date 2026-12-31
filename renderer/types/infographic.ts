import type {Draft, DraftChange} from '../../main/infographic/store';
import type {InfographicContent} from '../../main/infographic/model';
import type {InfographicExport} from '../platform/infographicMedia';
import type {PracticeFeedback} from '../utils/translationPractice';

export interface InfographicOptions {
  lang: string;
  selectedLine: string;
  openRouterApiKey: string;
  openRouterModel: string;
}

/** One studio per Study window. All writes use the revision currently on screen. */
export interface InfographicStudio {
  open: boolean;
  drafts: Draft[];
  draft: Draft | null;
  loading: boolean;
  busy: string | null;
  error: string;
  canGenerate: boolean;
  canvas: HTMLCanvasElement | null;
  previewError: string;
  omitted?: string[];
  rendering: boolean;
  file: InfographicExport | null;
  dirty: boolean;
  setDirty(value: boolean): void;
  /** Open a blank editor, or create a private local draft from a selected line. */
  begin(source?: string): Promise<boolean>;
  create(source: string, kind?: InfographicContent['kind']): Promise<boolean>;
  /** Create a new private sheet from the word map or checked translation on screen. */
  fromPractice(feedback: PracticeFeedback, toEnglish: boolean): Promise<boolean>;
  select(id: string): Promise<boolean>;
  /** Save a candidate, patches, restore or change sharing. The UI never supplies image IDs. */
  commit(change: DraftChange): Promise<boolean>;
  request(instruction?: string, includeFixes?: boolean): Promise<boolean>;
  generate(instruction?: string, includeFixes?: boolean): Promise<boolean>;
  cancel(): void;
  attach(source: string): Promise<boolean>;
  detach(): Promise<boolean>;
  preview(): Promise<boolean>;
  exportAvif(): Promise<boolean>;
  remove(): Promise<boolean>;
  close(): void;
}
