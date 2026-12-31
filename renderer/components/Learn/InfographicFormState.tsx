import {useEffect, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent} from 'react';
import {infographicSchema, validateInfographic, type Issue} from '../../../main/infographic/model';
import {childPath, copyJson, isRecord} from '../../../main/infographic/validationJson';
import type {Schema} from '../../../main/infographic/validationSchema';
import {hasCtrlModifier} from '../../utils/platform';

/**
 * Editing state for an untrusted sheet candidate. Every edit touches one path and keeps the rest
 * exactly as it arrived, including unknown keys and values of the wrong type.
 */
export type Path = readonly (string | number)[];

export interface InfographicFormProps {
  content: unknown;
  issues: Issue[];
  disabled: boolean;
  onDirty: (dirty: boolean) => void;
  /** Receives the whole candidate, with any fields the learner has not repaired yet. */
  onSave: (next: unknown) => Promise<boolean>;
}

export const pointer = (path: Path) => path.reduce<string>((text, key) => childPath(text, String(key)), '');
export const keysOf = (path: string) =>
  path.split('/').slice(1).map(key => key.replace(/~1/g, '/').replace(/~0/g, '~'));

export function valueAt(root: unknown, path: Path): unknown {
  let node = root;
  for (const key of path) {
    if (typeof node !== 'object' || node === null || !Object.hasOwn(node, key)) return undefined;
    node = (node as Record<string | number, unknown>)[key];
  }
  return node;
}

/** Key order is not an edit: clearing a field and typing it again changes nothing. */
export function sameJson(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (Array.isArray(a)) return Array.isArray(b) && a.length === b.length && a.every((item, i) => sameJson(item, b[i]));
  if (!isRecord(a) || !isRecord(b)) return false;
  const keys = Object.keys(a);
  return keys.length === Object.keys(b).length && keys.every(key => Object.hasOwn(b, key) && sameJson(a[key], b[key]));
}

const childSchema = (schema: Schema | undefined, key: string | number): Schema | undefined =>
  schema?.type === 'array' ? schema.items
    : schema?.type === 'object' && Object.hasOwn(schema.properties, key) ? schema.properties[key] : undefined;
const isRequired = (schema: Schema | undefined, key: string | number) =>
  schema?.type === 'object' && schema.required.includes(String(key));
const isEmpty = (value: unknown) => Array.isArray(value) ? !value.length : isRecord(value) && !Object.keys(value).length;

/**
 * Copy only the containers on the way. Undefined removes the entry, and an optional section goes
 * with its last entry. A cleared row stays in its list so it can be filled in again.
 */
export function withValue(root: unknown, path: Path, value: unknown, schema: Schema | undefined = infographicSchema): unknown {
  if (!path.length) return value;
  const [key, ...rest] = path;
  const below = childSchema(schema, key);
  if (Array.isArray(root)) {
    const at = Number(key);
    const item = withValue(root[at], rest, value, below);
    return item === undefined ? root.filter((_, index) => index !== at) : Object.assign([...root], {[at]: item});
  }
  // A value of the wrong shape is repaired where it is shown, never overwritten by a field below it.
  if (root !== undefined && !isRecord(root)) return root;
  if (root === undefined && typeof key === 'number') return [withValue(undefined, rest, value, below)];
  const child = withValue(isRecord(root) ? root[key] : undefined, rest, value, below);
  if (isRecord(root) && child !== undefined && child === root[key]) return root;
  const next: Record<string, unknown> = isRecord(root) ? {...root} : {};
  const spare = value === undefined && rest.length && isEmpty(child) && !isRequired(schema, key);
  if (child === undefined || spare) delete next[key];
  else next[key] = child;
  return next;
}

export const schemaAt = (path: Path) => path.reduce<Schema | undefined>(childSchema, infographicSchema);

// Grammar parents are positions. Keep each link on the same entry when positions change.
export function parentOf(rows: readonly unknown[], index: number): number | undefined {
  const row = rows[index];
  const parent = isRecord(row) ? row.parent : undefined;
  return Number.isInteger(parent) && (parent as number) >= 0 && (parent as number) < rows.length ? parent as number : undefined;
}

function linkTo(row: unknown, parent: number | undefined) {
  if (!isRecord(row) || row.parent === parent) return row;
  const next = {...row};
  if (parent === undefined) delete next.parent;
  else next.parent = parent;
  return next;
}

/** Would hanging this entry under the other one close a loop? */
export function makesLoop(rows: readonly unknown[], index: number, parent: number) {
  let next: number | undefined = parent;
  for (let step = 0; step <= rows.length && next !== undefined; step++) {
    if (next === index) return true;
    next = parentOf(rows, next);
  }
  return false;
}

const isGrammar = (path: Path) => path.length === 1 && path[0] === 'grammar';

export function removeAt(draft: unknown, path: Path): unknown {
  const owner = path.slice(0, -1);
  const rows = valueAt(draft, owner);
  if (!isGrammar(owner) || !Array.isArray(rows)) return withValue(draft, path, undefined);
  const at = Number(path[1]);
  const above = parentOf(rows, at);
  const shift = (index: number) => index > at ? index - 1 : index;
  const next = rows.flatMap((row, index) => {
    if (index === at) return [];
    const parent = parentOf(rows, index);
    if (parent === undefined) return [row];
    // What hung below the removed entry moves up to the entry above it.
    if (parent === at) return [linkTo(row, above === undefined || above === at || above === index ? undefined : shift(above))];
    return [linkTo(row, shift(parent))];
  });
  return withValue(draft, owner, next.length ? next : undefined);
}

export function moveRow(draft: unknown, path: Path, from: number, to: number): unknown {
  const rows = valueAt(draft, path);
  if (!Array.isArray(rows) || from === to || !(from in rows) || !(to in rows)) return draft;
  const order = rows.map((_, index) => index);
  order.splice(to, 0, ...order.splice(from, 1));
  return withValue(draft, path, order.map(index => {
    const parent = isGrammar(path) ? parentOf(rows, index) : undefined;
    return parent === undefined ? rows[index] : linkTo(rows[index], order.indexOf(parent));
  }));
}

/** The words in sentence order, when that alone makes every excerpt match. */
export function inSentenceOrder(draft: unknown): unknown {
  const source = valueAt(draft, ['source']);
  const rows = valueAt(draft, ['words']);
  if (typeof source !== 'string' || !Array.isArray(rows)) return undefined;
  const used = new Map<string, number>();
  const placed = rows.map(row => {
    const text = isRecord(row) && typeof row.text === 'string' ? row.text : '';
    const at = text ? source.indexOf(text, used.get(text) ?? 0) : -1;
    used.set(text, at + text.length);
    return {row, at};
  });
  if (placed.some(word => word.at < 0)) return undefined;
  const next = withValue(draft, ['words'], placed.sort((a, b) => a.at - b.at).map(word => word.row));
  return validateInfographic(next).some(issue => issue.code === 'source' && issue.path.startsWith('/words/')) ? undefined : next;
}

const names: Record<string, string> = {
  kind: 'Type', source: 'Japanese', reading: 'Reading', meaning: 'Meaning', memory: 'Memory hook',
  words: 'Word links', grammar: 'Grammar', characters: 'Kanji', layout: 'Look', imageCaption: 'Picture caption',
  theme: 'Color', showReadings: 'Show readings', text: 'Japanese', role: 'Role', explanation: 'Explanation',
  parent: 'Part of', radical: 'Radical', components: 'Parts', kun: 'Kun readings', on: 'On readings',
  mandarin: 'Mandarin', jyutping: 'Cantonese', review: 'Review', attempt: 'Your answer', summary: 'Summary',
  edits: 'Changes', before: 'You wrote', after: 'Better',
  comparisons: 'Across languages', entries: 'Expressions', language: 'Language',
};
const rowNames: Record<string, string> = {
  words: 'Word', grammar: 'Point', characters: 'Kanji', components: 'Part', kun: 'Kun reading', on: 'On reading',
  mandarin: 'Pinyin', jyutping: 'Jyutping', edits: 'Change',
  comparisons: 'Comparison', entries: 'Expression',
};
const lookup = (table: Record<string, string>, key: string) => Object.hasOwn(table, key) ? table[key] : undefined;

/** "Word 2 · Meaning" for /words/1/meaning. A field the sheet does not know keeps its own name. */
export function describePath(path: string): string {
  const keys = keysOf(path);
  if (!keys.length) return 'Sheet';
  return keys.flatMap((key, index) => {
    if (!schemaAt(keys.slice(0, index + 1))) return [key];
    const row = index ? lookup(rowNames, keys[index - 1]) : undefined;
    if (row && /^\d+$/.test(key)) return [`${row} ${Number(key) + 1}`];
    if (lookup(rowNames, key) && /^\d+$/.test(keys[index + 1] ?? '')) return [];
    if (key === 'text' && keys[0] === 'characters') return ['Character'];
    if (key === 'text' && keys[2] === 'entries') return ['Wording'];
    return [lookup(names, key) ?? key];
  }).join(' · ');
}

const readingHelp: Record<string, string> = {
  reading: 'Write this in hiragana or katakana.',
  kun: 'Write this in hiragana, like はし.る.',
  on: 'Write this in katakana, like ソウ.',
  mandarin: 'Write one syllable with its tone, like hú or hu2.',
  jyutping: 'Write one syllable with its tone number, like wu4.',
};
const kindOf: Record<string, string> = {
  string: 'text', array: 'a list', object: 'a set of fields', boolean: 'on or off', integer: 'a number',
};

/** The checker writes for assistants. Say the same thing to a learner, and pass on anything unfamiliar. */
export function explainIssue({path, code, expected, message}: Issue): string {
  const keys = keysOf(path);
  switch (code) {
    // A change can leave out one side, but not both.
    case 'required': return expected === 'before or after' ? 'Fill in what you wrote, the better wording, or both.' : 'Not filled in yet.';
    case 'empty': return 'This looks blank.';
    case 'type': return `This should be ${lookup(kindOf, expected) ?? expected}.`;
    case 'unknown': return 'The sheet has no place for this.';
    case 'enum': return 'Choose one of the options.';
    case 'text': return 'This has line breaks or hidden characters.';
    case 'url': return 'Take the link out. A sheet holds plain text only.';
    case 'reading': return lookup(readingHelp, keys.findLast(key => !/^\d+$/.test(key)) ?? '') ?? message;
    case 'range': case 'index': return 'That entry isn’t in the list.';
    case 'cycle': return 'These entries are part of each other.';
    case 'kanji': return 'Use exactly one kanji.';
    case 'japanese': return 'Include some kana or kanji.';
    case 'source':
      if (keys[0] === 'words') return 'The sentence doesn’t have this after the word before it.';
      return keys[0] === 'characters' ? 'This kanji isn’t in the Japanese text.' : message;
    case 'limit': return 'This is too much for one sheet. Shorten it to save.';
    default: return message;
  }
}

export interface Repair {
  label: string;
  /** The whole candidate after the fix. */
  draft: unknown;
  done?: string;
}

// Japanese has no space at a line break. Other spacing, such as a full-width space, is the writer's own.
const wide = /[\u3000-\u30ff\u3400-\u9fff\uff00-\uffef\ud840-\ud888\udc00-\udfff]/;
const joinLines = (text: string) => text
  .replace(/[ \t]*[\r\n\t\p{Zl}\p{Zp}]+[ \t]*/gu, (run: string, at: number) =>
    wide.test(text[at - 1] ?? '') || wide.test(text[at + run.length] ?? '') ? '' : ' ')
  .replace(/[\p{Cc}\p{Cs}\u200b\u202a-\u202e\u2066-\u2069\ufeff]/gu, '').trim();

/** One-step fixes for the learner to choose. None of them invents text or runs by itself. */
export function repairsFor(draft: unknown, {path: at, code}: Issue): Repair[] {
  const path = keysOf(at);
  const value = valueAt(draft, path);
  const schema = schemaAt(path);
  const owner = schemaAt(path.slice(0, -1));
  const key = path.at(-1);
  const inList = owner?.type === 'array';
  const optional = inList || (owner?.type === 'object' && !isRequired(owner, key));
  const put = (label: string, next: unknown): Repair => ({label, draft: withValue(draft, path, next)});
  const drop = (label: string): Repair => ({label, draft: removeAt(draft, path)});
  switch (code) {
    case 'unknown': {
      const record = valueAt(draft, path.slice(0, -1));
      const free = typeof value === 'string' && value.trim() && owner?.type === 'object' && isRecord(record)
        ? owner.required.filter(name => {
          const field = owner.properties[name];
          return field.type === 'string' && !field.enum && !Object.hasOwn(record, name);
        }) : [];
      const target = (name: string) => path[2] === 'entries' && name === 'text' ? 'Wording' : lookup(names, name) ?? name;
      return [...free.map(name => ({
        label: `Use as ${target(name)}`,
        draft: withValue(removeAt(draft, path), [...path.slice(0, -1), name], value),
        done: `Moved “${key}” to ${target(name)}.`,
      })), drop('Remove')];
    }
    case 'type': {
      const fixes: Repair[] = [];
      if (schema?.type === 'string' && (typeof value === 'number' || typeof value === 'boolean')) {
        fixes.push(put(`Use “${value}”`, String(value)));
      }
      if (schema?.type === 'array' && value !== null) fixes.push(put('Make it a list', [value]));
      if (schema?.type === 'object') {
        if (Array.isArray(value) && value.length === 1 && isRecord(value[0])) fixes.push(put('Take it out of the list', value[0]));
        if (typeof value === 'string' && value.trim() && Object.hasOwn(schema.properties, 'text')) {
          fixes.push(put(path[2] === 'entries' ? 'Use as Wording' : 'Use as Japanese', {text: value}));
        }
      }
      if (!path.length) fixes.push(put('Start with empty fields', {}));
      else if (inList) fixes.push(put('Clear', schema?.type === 'object' ? {} : ''));
      else fixes.push(drop('Clear'));
      return fixes;
    }
    case 'required': return schema?.type === 'array' && !schema.minItems ? [put('Leave it empty', [])] : [];
    case 'notation': return [drop('Leave it out')];
    case 'empty':
      if (value !== '') return [inList ? put('Clear', '') : drop('Clear')];
      return optional && !inList ? [drop('Leave it out')] : [];
    case 'text': {
      const text = typeof value === 'string' ? joinLines(value) : '';
      const fixed = put('Remove line breaks', text);
      return text && !validateInfographic(fixed.draft).some(issue => issue.path === at && issue.code === code) ? [fixed] : [];
    }
    case 'enum': return optional ? [drop('Use Auto')] : [];
    case 'range': case 'index': case 'cycle': return [drop('Make it a main point')];
    default: return [];
  }
}

interface Undo {
  /** What happened, as a full sentence. */
  label: string;
  /** The top-level field to put back, or null for the whole sheet. */
  section: string | null;
  before: unknown;
}

export interface FormState {
  /** The last version known to be saved. */
  base: unknown;
  draft: unknown;
  /** Sent to onSave and not answered yet. */
  sent?: {value: unknown};
  /** A newer version that arrived during unsaved edits. */
  incoming?: {content: unknown};
  /** Content that cannot be walked safely, such as a cyclic or huge value. */
  blocked?: Issue;
  undo?: Undo;
  /** Fields being typed in. A problem that is new there waits until the learner moves on. */
  typing: string[];
  result: '' | 'saved' | 'failed';
}

export function startForm(content: unknown): FormState {
  // Nothing is lost by showing blank fields for null. It is replaced only when the learner types.
  const {value, issue} = content === undefined ? {value: undefined, issue: undefined} : copyJson(content);
  const base = value === null ? undefined : value;
  return {base, draft: base, blocked: issue, typing: [], result: ''};
}

/** Take in the version the editor now holds, without ever replacing edits that are not saved. */
export function receiveContent(state: FormState, content: unknown): FormState {
  const next = startForm(content);
  const {base} = next;
  if (!next.blocked && !state.blocked) {
    if (sameJson(base, state.base)) return state.incoming ? {...state, incoming: undefined} : state;
    if (sameJson(base, state.draft) || (state.sent && sameJson(base, state.sent.value))) return {...state, base, incoming: undefined};
  }
  return sameJson(state.draft, state.base) ? next : {...state, incoming: {content}};
}

/** Typing changes one value. Anything else can move fields, so it also ends every wait for a blur. */
function edited(state: FormState, draft: unknown, section: string | null, typing: string[], undo?: Undo): FormState {
  if (sameJson(draft, state.draft)) return typing === state.typing ? state : {...state, typing};
  // Undo puts one section back, so it ends when that section changes again.
  const keep = state.undo && section !== null && state.undo.section !== null && state.undo.section !== section;
  return {...state, draft, typing, result: '', undo: undo ?? (keep ? state.undo : undefined)};
}

const topOf = (path: Path) => path.length ? String(path[0]) : null;
/** The one top-level field that differs. Null means more than one, so Undo has to put the whole sheet back. */
function changedField(a: unknown, b: unknown): string | null {
  if (!isRecord(a) || !isRecord(b)) return null;
  const changed = [...new Set([...Object.keys(a), ...Object.keys(b)])].filter(key => !sameJson(a[key], b[key]));
  return changed.length === 1 ? changed[0] : null;
}
const isIssue = (value: unknown): value is Issue =>
  isRecord(value) && ['path', 'code', 'expected', 'message'].every(key => typeof value[key] === 'string');

/** Move to a field, or to the closest thing on screen that contains it. */
export function revealPath(root: HTMLElement | null, path: string) {
  if (!root) return;
  const targets = [...root.querySelectorAll<HTMLElement>('[data-path]')];
  let target: HTMLElement | undefined;
  for (let at = path; !target; at = at.slice(0, Math.max(0, at.lastIndexOf('/')))) {
    target = targets.find(element => element.dataset.path === at) ?? (at ? undefined : root);
  }
  // Rows and headings take focus only when something leads there, never from a click beside a field.
  const disclosure = target.closest?.('details');
  if (disclosure) disclosure.open = true;
  if (target.tabIndex < 0) {
    target.tabIndex = -1;
    target.addEventListener('blur', () => target.removeAttribute('tabindex'), {once: true});
  }
  target.focus({preventScroll: true});
  if (target !== root) target.scrollIntoView({block: 'center'});
}

let forms = 0;

export function useInfographicForm({content, issues, disabled, onDirty, onSave}: InfographicFormProps) {
  const [id] = useState(() => `sheet-form-${++forms}`);
  const [state, setState] = useState(() => startForm(content));
  /** The list of issues opens by itself for a version that was saved or arrived with something wrong. */
  const [list, setList] = useState<boolean | null>(null);
  const [asking, setAsking] = useState(false);
  const root = useRef<HTMLElement>(null);
  const goal = useRef<string | null>(null);
  const saving = useRef(false);
  const report = useRef(onDirty);
  const {draft, base, blocked, incoming, undo, typing} = state;
  const dirty = !sameJson(draft, base);

  useLayoutEffect(() => { report.current = onDirty; });
  useEffect(() => { setState(current => receiveContent(current, content)); }, [content]);
  // The editor clears its flag after each save. Repeat ours in case something was typed meanwhile.
  useEffect(() => { report.current(dirty); }, [dirty, content, state.sent]);
  useEffect(() => () => report.current(false), []);
  useLayoutEffect(() => {
    if (goal.current === null) return;
    revealPath(root.current, goal.current);
    goal.current = null;
  });

  const earlier = useMemo(() => blocked ? [blocked] : validateInfographic(base ?? null), [base, blocked]);
  const found = useMemo(() => {
    if (blocked) return [blocked];
    const own = validateInfographic(draft ?? {});
    const same = (a: Issue, b: Issue) => a.path === b.path && a.code === b.code;
    // Something only the editor can check stays listed until that value is edited.
    const others = (Array.isArray(issues) ? issues : []).filter((issue, index, all) => isIssue(issue)
      && ![...earlier, ...own, ...all.slice(0, index).filter(isIssue)].some(known => same(known, issue))
      && sameJson(valueAt(draft, keysOf(issue.path)), valueAt(base, keysOf(issue.path))));
    return [...own, ...others];
  }, [draft, base, blocked, earlier, issues]);
  /** Blank is unfinished, not wrong. */
  const isMissing = (issue: Issue, root = draft) =>
    issue.code === 'required' || (issue.code === 'empty' && valueAt(root, keysOf(issue.path)) === '');
  // Kana is often unfinished while it is being typed, so a new problem there waits.
  const shown = found.filter(issue => isMissing(issue) || !typing.includes(issue.path));
  const listOpen = shown.length > 0 && (list ?? earlier.some(issue => !isMissing(issue, base)));
  const tooLarge = found.some(issue => issue.code === 'limit' || issue.code === 'unsafe');
  const locked = disabled || !!blocked;
  const canSave = dirty && !locked && !state.sent && !incoming && !tooLarge;

  /** Change the layout of the form and say where to go next. */
  function restructure(update: (draft: unknown) => unknown, section: string | null, focus: string, label?: string) {
    if (locked) return;
    setAsking(false);
    goal.current = focus;
    setState(current => {
      const before = section === null ? current.draft : valueAt(current.draft, [section]);
      return edited(current, update(current.draft), section, [], label ? {label, section, before} : undefined);
    });
  }
  const ask = (next: boolean, focus: string) => {
    goal.current = focus;
    setAsking(next);
  };

  async function save() {
    if (!canSave || saving.current) return false;
    saving.current = true;
    setAsking(false);
    setState(current => ({...current, sent: {value: draft}, typing: [], result: ''}));
    let saved = false;
    try {
      saved = await onSave(copyJson(draft).value) === true;
    } catch (error) {
      console.warn('[infographic] The fields could not be saved:', error);
    }
    saving.current = false;
    setState(current => ({
      ...current, sent: undefined, result: saved ? 'saved' : 'failed',
      // A version that already arrived through content is newer than the one sent.
      base: saved && current.base === base ? draft : current.base,
    }));
    return saved;
  }

  return {
    id, root, draft, blocked, incoming, undo, dirty, locked, canSave, tooLarge, listOpen, isMissing, save,
    asking: asking && dirty,
    saving: !!state.sent,
    result: state.result,
    issues: shown,
    read: (path: Path) => valueAt(draft, path),
    saved: (path: Path) => valueAt(base, path),
    notes: (path: Path) => shown.filter(issue => issue.path === pointer(path)),
    repairs: (issue: Issue) => repairsFor(draft, issue),
    /** Undefined clears the field, so a blank optional field is simply absent. */
    set(path: Path, value: unknown) {
      if (locked) return;
      setAsking(false);
      setState(current => edited(current, withValue(current.draft, path, value), topOf(path), current.typing));
    },
    add(path: Path, item: unknown, field = '') {
      const rows = valueAt(draft, path);
      const at = Array.isArray(rows) ? rows.length : 0;
      restructure(current => withValue(current, [...path, at], item), topOf(path), pointer(field ? [...path, at, field] : [...path, at]));
    },
    remove(path: Path, name: string) {
      restructure(current => removeAt(current, path), topOf(path), pointer(path), `Removed ${name}.`);
    },
    move(path: Path, from: number, to: number) {
      const rows = valueAt(draft, path);
      const last = Array.isArray(rows) ? rows.length - 1 : 0;
      // Stay on the same arrow of the row that moved, or on the other one at either end.
      const arrow = to === 0 ? 'down' : to === last || to < from ? 'up' : 'down';
      restructure(current => moveRow(current, path, from, to), topOf(path), `${pointer([...path, to])}/#${arrow}`);
    },
    sortWords() {
      restructure(current => inSentenceOrder(current) ?? current, 'words', '/words', 'Put the words in sentence order.');
    },
    repair(path: string, {draft: next, done}: Repair) {
      const verb = valueAt(next, keysOf(path)) === undefined ? 'Removed' : 'Changed';
      restructure(() => next, changedField(draft, next), path, done ?? `${verb} ${describePath(path)}.`);
    },
    undoLast() {
      if (!undo) return;
      const {section, before} = undo;
      restructure(current => section === null ? before : withValue(current, [section], before), section, section === null ? '' : pointer([section]));
    },
    enter: (path: string) => setState(current => current.typing.includes(path)
      || found.some(issue => issue.path === path && !isMissing(issue)) ? current : {...current, typing: [...current.typing, path]}),
    // Leaving a field can add a line below it. Wait, so the click that left it still lands on its target.
    leave: (path: string) => void setTimeout(() => setState(current => current.typing.includes(path)
      ? {...current, typing: current.typing.filter(item => item !== path)} : current), 250),
    reveal: (path: string) => revealPath(root.current, path),
    toggleList: () => setList(!listOpen),
    askDiscard: () => ask(true, '#keep'),
    keepEditing: () => ask(false, '#discard'),
    discard() {
      if (locked || state.sent) return;
      ask(false, '');
      setState(current => ({...startForm(undefined), base: current.base, draft: current.base}));
    },
    keepMine: () => setState(current => current.incoming
      ? {...current, base: startForm(current.incoming.content).base, incoming: undefined} : current),
    takeNewer() {
      ask(false, '');
      setState(current => current.incoming ? startForm(current.incoming.content) : current);
    },
    onKeyDown(event: KeyboardEvent) {
      if (!hasCtrlModifier(event) || event.altKey || event.shiftKey || event.key.toLowerCase() !== 's') return;
      event.preventDefault();
      void save();
    },
  };
}

export type SheetForm = ReturnType<typeof useInfographicForm>;
