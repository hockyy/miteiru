/**
 * Field editor for a study sheet, in the order the sheet is read. The candidate can come from an
 * assistant in any shape, so what does not fit is shown with a fix and never dropped or rewritten.
 * Edits stay here until onSave accepts them.
 */
import React from 'react';
import {CheckCircle2, ChevronDown, ChevronUp, Plus, Trash2, Undo2} from 'lucide-react';
import type {SheetFacts} from '../../../main/infographic/fill';
import {isRecord} from '../../../main/infographic/validationJson';
import {isToolLanguage, TOOL_LANGUAGES, toolLanguageInfo} from '../../../main/language/languages';
import {useInfographicTrees, useSheetDictionary} from '../../hooks/useInfographicTrees';
import {sheetTree} from '../../utils/infographicTree';
import type {RadicalData} from '../../utils/radicals/data';
import {charactersIn} from '../../utils/radicals/ids';
import {TreeDiagram} from '../Radicals/TreeDiagram';
import {UI_ACTION_BTN, UI_HINT_TEXT} from '../UI';
import {Button} from '../Utils/Button';
import {Choice, Panel, PartOf, Rows, TextField, Texts, UnknownFields, WrongValue} from './InfographicFormFields';
import {
  describePath, explainIssue, inSentenceOrder, pointer, schemaAt, useInfographicForm, withValue,
  type InfographicFormProps, type Path, type SheetForm,
} from './InfographicFormState';

export type {InfographicFormProps} from './InfographicFormState';

const kinds = [{value: 'sentence', label: 'Sentence'}, {value: 'word', label: 'Word'}, {value: 'kanji', label: 'Kanji'}];
// Swatches follow the page colors in paintInfographic.ts, where no choice means Auto.
const themes = [
  {label: 'Auto'}, {value: 'sun', label: 'Sun', swatch: 'bg-[#ffd02e]'},
  {value: 'sky', label: 'Sky', swatch: 'bg-[#a5d5ff]'}, {value: 'ink', label: 'Ink', swatch: 'bg-[#14224d]'},
];
const pair = 'grid gap-2.5 @min-[460px]:grid-cols-2';
const languages = TOOL_LANGUAGES.map(value => ({value, label: toolLanguageInfo(value).name}));

function Look({form}: {form: SheetForm}) {
  const layout = form.read(['layout']);
  const path = ['layout', 'showReadings'];
  const readings = form.read(path);
  return (
    <Panel label="Look">
      {layout !== undefined && !isRecord(layout) ? <WrongValue form={form} path={['layout']} label="Color and readings"/> : <>
        <Choice form={form} path={['layout', 'theme']} label="Color" options={themes}/>
        {readings !== undefined && typeof readings !== 'boolean' ? <WrongValue form={form} path={path} label="Show readings"/> : (
          <label className="flex w-fit cursor-pointer items-center gap-2 text-sm font-bold text-blue-900">
            <input type="checkbox" className="size-4 scroll-mb-56 accent-blue-700" disabled={form.locked} checked={readings !== false}
              data-path="/layout/showReadings"
              onChange={event => form.set(path, event.target.checked ? form.saved(path) === undefined ? undefined : true : false)}/>
            Show Japanese readings and phrase pronunciations
          </label>
        )}
        <UnknownFields form={form} path={['layout']}/>
      </>}
      <TextField form={form} path={['imageCaption']} label="Picture caption" long/>
    </Panel>
  );
}

/** A Practice review copied onto the sheet. Editing the copy leaves the learner's history alone. */
function Review({form}: {form: SheetForm}) {
  const review = form.read(['review']);
  return (
    <Panel label="Review" action={(
      <button type="button" className={UI_ACTION_BTN} disabled={form.locked} onClick={() => form.remove(['review'], 'the review')}>
        <Trash2 size={13} aria-hidden="true"/> Remove review
      </button>
    )}>
      {!isRecord(review) ? <WrongValue form={form} path={['review']} label="Review"/> : <>
        <p className={UI_HINT_TEXT}>This is a copy for the sheet. Your review in Practice stays as it was.</p>
        <TextField form={form} path={['review', 'attempt']} label="Your answer" lang="ja" long/>
        <TextField form={form} path={['review', 'summary']} label="Summary" long/>
        <Rows form={form} path={['review', 'edits']} label="Changes" noun="change" nested first="before" empty="No changes."
          title={row => [row.before, row.after].filter(text => typeof text === 'string').join(' → ')}>
          {at => <>
            <div className={pair}>
              <TextField form={form} path={[...at, 'before']} label="You wrote" lang="ja" long/>
              <TextField form={form} path={[...at, 'after']} label="Better" lang="ja" long/>
            </div>
            <TextField form={form} path={[...at, 'explanation']} label="Why" long/>
          </>}
        </Rows>
        <UnknownFields form={form} path={['review']}/>
      </>}
    </Panel>
  );
}

function Comparisons({form}: {form: SheetForm}) {
  return (
    <Rows form={form} path={['comparisons']} label="Across languages" noun="comparison"
      empty="Compare a whole word or phrase by meaning. Only locally supported matches appear on the picture.">
      {at => <>
        <div className={pair}>
          <TextField form={form} path={[...at, 'text']} label="Exact Japanese phrase" lang="ja" long/>
          <TextField form={form} path={[...at, 'reading']} label="Reading in kana" lang="ja" long/>
        </div>
        <TextField form={form} path={[...at, 'meaning']} label="Meaning here" long/>
        <Rows form={form} path={[...at, 'entries']} label="Expressions" noun="expression" nested first="language"
          empty="Add a natural equivalent. Leave uncertain readings blank.">
          {entry => {
            const value = form.read([...entry, 'language']);
            const lang = isToolLanguage(value) ? value : undefined;
            const reading = [...entry, 'reading'];
            const label = lang === 'ja' ? 'Kana' : lang === 'yue' ? 'Jyutping with tone numbers'
              : lang?.startsWith('zh-') ? 'Pinyin with tones' : 'Reading';
            return <>
              <Choice form={form} path={[...entry, 'language']} label="Language" options={languages}/>
              <div className={pair}>
                <TextField form={form} path={[...entry, 'text']} label={lang === 'vi' ? 'Expression with tone marks' : 'Expression'} lang={lang} long/>
                {(lang !== 'vi' || form.read(reading) !== undefined) &&
                  <TextField form={form} path={reading} label={label} lang={lang === 'ja' ? 'ja' : undefined} long/>}
              </div>
              <TextField form={form} path={[...entry, 'explanation']} label="Usage or grammar" long/>
            </>;
          }}
        </Rows>
      </>}
    </Rows>
  );
}

function CharacterFields({form, at, data}: {form: SheetForm; at: Path; data?: RadicalData}) {
  const row = form.read(at);
  const tree = sheetTree(data, row);
  const readings = [['kun', 'Kun'], ['on', 'On'], ['mandarin', 'Mandarin'], ['jyutping', 'Cantonese']].flatMap(([key, label]) => {
    const values = form.read([...at, key]);
    return Array.isArray(values) && values.length && values.every(value => typeof value === 'string')
      ? [<span key={key}><b>{label}</b> {values.join(' · ')}</span>] : [];
  });
  const errors = form.issues.some(issue => issue.path.startsWith(pointer(at) + '/'));
  return <>
    <div className="grid gap-2.5 @min-[460px]:grid-cols-[5.5rem_minmax(0,1fr)]">
      <TextField form={form} path={[...at, 'text']} label="Character" lang="ja" inputClass="text-xl"/>
      <TextField form={form} path={[...at, 'meaning']} label="Meaning" inputClass="@min-[460px]:h-[46px]"/>
    </div>
    <details className="space-y-2.5" ref={element => { if (element && errors) element.open = true; }}>
      <summary className="cursor-pointer text-sm font-bold text-blue-900">
        Edit readings and parts
        <span className="mt-1 flex flex-wrap gap-x-4 gap-y-1 font-medium">
          {readings}
          {isRecord(row) && typeof row.reading === 'string' && <span lang="ja"><b>Here</b> {row.reading}</span>}
        </span>
      </summary>
      <div className={pair}>
        <Texts form={form} path={[...at, 'kun']} label="Japanese kun readings" lang="ja"/>
        <Texts form={form} path={[...at, 'on']} label="Japanese on readings" lang="ja"/>
        <Texts form={form} path={[...at, 'mandarin']} label="Mandarin, in pinyin"/>
        <Texts form={form} path={[...at, 'jyutping']} label="Cantonese, in Jyutping"/>
        <TextField form={form} path={[...at, 'reading']} label="Reading here" lang="ja"/>
        <TextField form={form} path={[...at, 'radical']} label="Radical" lang="ja"/>
      </div>
      <Texts form={form} path={[...at, 'components']} label="Parts" lang="ja"/>
    </details>
    {tree && data && isRecord(row) && <div className="flex flex-wrap items-start gap-2 rounded-xl bg-blue-50 p-2.5">
      <details className="min-w-0 flex-1 basis-52 open:basis-full">
        <summary className="cursor-pointer text-sm font-bold text-blue-900">
          Character tree
          <span className="ml-2 inline-flex flex-wrap items-baseline gap-x-3 font-medium">
            {tree.analysis.radical && <span>Radical <b lang="ja" className="text-lg">{tree.fields.radical}</b> · {tree.analysis.radical.number}</span>}
            {tree.fields.components && <span>Parts <b lang="ja" className="text-lg">{tree.fields.components.join(' + ')}</b></span>}
          </span>
        </summary>
        <div className="mtree mt-2"><TreeDiagram analysis={tree.analysis} data={data} region="ja" deep={false}/></div>
      </details>
      {!!tree.changes.length && <button type="button" className={UI_ACTION_BTN} disabled={form.locked}
        onClick={() => form.repair(pointer(at), {
          label: 'Use built-in data', done: 'Updated from the character tree.',
          draft: withValue(form.draft, at, {...row, ...Object.fromEntries(tree.changes)}),
        })}>Use built-in data</button>}
    </div>}
    <TextField form={form} path={[...at, 'memory']} label="Memory hook" long/>
  </>;
}

function Characters({form, data, facts}: {form: SheetForm; data?: RadicalData; facts?: SheetFacts}) {
  const source = form.read(['source']);
  const rows = form.read(['characters']);
  const schema = schemaAt(['characters']);
  const listed = Array.isArray(rows) ? rows.map(row => isRecord(row) && typeof row.text === 'string' ? Array.from(row.text)[0] : '') : [];
  const room = schema?.type === 'array' ? schema.maxItems - listed.length : 0;
  const missing = typeof source === 'string' && room > 0 ? charactersIn(source).filter(glyph => !listed.includes(glyph)).slice(0, 8) : [];
  return (
    <Rows form={form} path={['characters']} label="Kanji" noun="kanji" empty="No kanji cards yet."
      extra={missing.map(glyph => (
        <button key={glyph} type="button" className={`${UI_ACTION_BTN} py-1.5`} disabled={form.locked}
          onClick={() => form.add(['characters'], {
            text: glyph, ...sheetTree(data, {text: glyph})?.fields, ...facts?.characters?.find(row => row.text === glyph),
          }, 'meaning')}>
          <Plus size={14} aria-hidden="true"/><span className="sr-only">Add </span><span lang="ja" className="text-sm">{glyph}</span>
        </button>
      ))}>
      {at => <CharacterFields form={form} at={at} data={data}/>}
    </Rows>
  );
}

function Fields({form, data, facts}: {form: SheetForm; data?: RadicalData; facts?: SheetFacts}) {
  const {draft} = form;
  const root = schemaAt([]);
  const unknown = isRecord(draft) && root?.type === 'object' && Object.keys(draft).some(key => !Object.hasOwn(root.properties, key));
  const misplaced = form.issues.some(issue => issue.code === 'source' && issue.path.startsWith('/words/'));
  return <>
    <Panel label="Main text">
      <Choice form={form} path={['kind']} label="Type" options={kinds}/>
      <TextField form={form} path={['source']} label="Japanese" lang="ja" inputClass="text-lg" long/>
      <TextField form={form} path={['reading']} label="Reading" lang="ja" long/>
      <TextField form={form} path={['meaning']} label="Meaning" long/>
    </Panel>
    {form.read(['review']) !== undefined && schemaAt(['review']) && <Review form={form}/>}
    <Look form={form}/>
    <Rows form={form} path={['words']} label="Word links" noun="word" empty="Link each word to its meaning, in the order of the sentence."
      extra={misplaced && inSentenceOrder(draft) !== undefined && (
        <button type="button" className={`${UI_ACTION_BTN} py-1.5`} disabled={form.locked} onClick={form.sortWords}>Put in sentence order</button>
      )}>
      {at => <div className={`${pair} @min-[680px]:grid-cols-4`}>
        <TextField form={form} path={[...at, 'text']} label="Japanese" lang="ja"/>
        <TextField form={form} path={[...at, 'meaning']} label="Meaning"/>
        <TextField form={form} path={[...at, 'reading']} label="Reading" lang="ja"/>
        <TextField form={form} path={[...at, 'role']} label="Role"/>
      </div>}
    </Rows>
    <Comparisons form={form}/>
    <Rows form={form} path={['grammar']} label="Grammar" noun="point" empty="No grammar notes yet.">
      {(at, index) => <>
        <div className={pair}>
          <TextField form={form} path={[...at, 'text']} label="Japanese" lang="ja"/>
          <PartOf form={form} path={at} index={index}/>
        </div>
        <TextField form={form} path={[...at, 'explanation']} label="Explanation" long/>
      </>}
    </Rows>
    <Characters form={form} data={data} facts={facts}/>
    <Panel label="Memory hook"><TextField form={form} path={['memory']} label="Memory hook" long hideLabel/></Panel>
    {unknown && <Panel label="Not used on the sheet"><UnknownFields form={form} path={[]}/></Panel>}
  </>;
}

function IssueLinks({form}: {form: SheetForm}) {
  // Start with what is wrong. What is only unfinished comes after it.
  const ordered = [...form.issues].sort((a, b) => Number(form.isMissing(a)) - Number(form.isMissing(b)));
  return (
    <ul id={`${form.id}-issues`} className="max-h-40 space-y-0.5 overflow-y-auto rounded-lg border border-blue-200 bg-white p-1.5">
      {ordered.map(issue => (
        <li key={`${issue.path} ${issue.code}`}>
          <button type="button" onClick={() => form.reveal(issue.path)}
            className="group w-full rounded-md px-2 py-1 text-left text-sm leading-snug text-blue-950 hover:bg-yellow-100">
            <span className="font-bold underline decoration-blue-300 underline-offset-2 group-hover:decoration-blue-700">{describePath(issue.path)}</span>{' '}
            <span className={form.isMissing(issue) ? 'text-amber-800' : 'text-red-800'}>{explainIssue(issue)}</span>
          </button>
        </li>
      ))}
    </ul>
  );
}

function SaveBar({form}: {form: SheetForm}) {
  const {issues, dirty, saving, incoming, undo, listOpen, canSave, locked} = form;
  const missing = issues.filter(issue => form.isMissing(issue)).length;
  const wrong = issues.length - missing;
  const counts = [wrong > 0 && `${wrong} to fix`, missing > 0 && `${missing} to fill in`].filter(Boolean).join(', ');
  let status = dirty ? 'Unsaved edits' : '';
  if (saving) status = 'Saving…';
  else if (form.tooLarge && dirty) status = 'Too much to save. Shorten it first.';
  else if (form.result === 'failed' && dirty) status = 'Not saved. Your edits are still here.';
  else if (form.result === 'saved' && !dirty) status = 'Saved';
  const Chevron = listOpen ? ChevronDown : ChevronUp;
  return (
    <div role="group" aria-label="Check and save" className="sticky bottom-0 z-[2] mt-3 space-y-2 rounded-xl border border-blue-200 bg-blue-50 p-2.5 shadow-[0_-6px_18px_-10px_rgba(30,58,138,0.45)]">
      {incoming && <div role="alert" className="flex flex-wrap items-center gap-2 rounded-lg border border-yellow-300 bg-yellow-100 p-2 text-sm">
        <p className="min-w-0 flex-1 basis-52 font-semibold">A newer version of this sheet arrived. Which one do you want?</p>
        <button type="button" className={UI_ACTION_BTN} onClick={form.keepMine}>Keep my edits</button>
        <button type="button" className={UI_ACTION_BTN} onClick={form.takeNewer}>Use the newer one</button>
      </div>}
      {undo && <div className="flex flex-wrap items-center gap-2 px-1 text-sm text-blue-900">
        <p role="status" className="min-w-0">{undo.label}</p>
        <button type="button" className={UI_ACTION_BTN} disabled={locked} onClick={form.undoLast}><Undo2 size={13} aria-hidden="true"/> Undo</button>
      </div>}
      {listOpen && <IssueLinks form={form}/>}
      {form.asking ? <div className="flex flex-wrap items-center gap-2">
        <p className="min-w-0 flex-1 basis-40 px-1 text-sm font-semibold text-blue-950">Discard every edit since the last save?</p>
        <button type="button" data-path="#keep" className={`${UI_ACTION_BTN} py-1.5`} onClick={form.keepEditing}>Keep editing</button>
        <Button type="danger" size="small" className="py-1.5" disabled={locked || saving} onPress={form.discard}>Discard edits</Button>
      </div> : <div className="flex flex-wrap items-center gap-2">
        {issues.length ? <button type="button" aria-expanded={listOpen} aria-controls={listOpen ? `${form.id}-issues` : undefined} onClick={form.toggleList}
          className={`inline-flex items-center gap-1 rounded-lg border bg-white px-2.5 py-1.5 text-xs font-bold hover:bg-yellow-100 ${wrong ? 'border-red-300 text-red-800' : 'border-amber-300 text-amber-900'}`}>
          {counts} <Chevron size={14} aria-hidden="true"/>
        </button> : <span className="inline-flex items-center gap-1 px-1 text-xs font-bold text-emerald-800">
          <CheckCircle2 size={14} aria-hidden="true"/> Nothing to fix
        </span>}
        <p role="status" className={`min-w-0 flex-1 text-xs font-semibold ${form.result === 'failed' && dirty ? 'text-red-800' : 'text-blue-900'}`}>{status}</p>
        {dirty && <button type="button" data-path="#discard" className={`${UI_ACTION_BTN} py-1.5`} disabled={locked || saving} onClick={form.askDiscard}>Discard edits</button>}
        {/* Not natively disabled, so pressing it never drops keyboard focus. */}
        <Button size="small" className="py-1.5 aria-disabled:cursor-not-allowed aria-disabled:opacity-45" aria-disabled={!canSave} onPress={() => void form.save()}>Save edits</Button>
      </div>}
    </div>
  );
}

export function InfographicForm(props: InfographicFormProps) {
  const form = useInfographicForm(props);
  const {draft, blocked} = form;
  const data = useInfographicTrees(blocked ? undefined : draft);
  const {facts, filled} = useSheetDictionary(blocked ? undefined : draft, form.read(['source']) !== form.saved(['source']));
  return (
    <section ref={form.root} aria-label="Sheet content" onKeyDown={form.onKeyDown}
      className="@container min-w-0 text-blue-950 outline-none [overflow-wrap:anywhere] [&_button:enabled]:cursor-pointer [&_button:focus-visible]:ring-2 [&_button:focus-visible]:ring-blue-500">
      {blocked ? <div role="alert" className="rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-900">
        <p className="font-bold">This sheet can’t be edited here.</p>
        <p>{blocked.path && `${describePath(blocked.path)}: `}{blocked.message} Nothing was changed.</p>
      </div> : <>
        <div className="space-y-3">
          {filled !== undefined && <div className="flex flex-wrap items-center gap-2 rounded-xl border border-blue-200 bg-white p-3">
            <button type="button" className={UI_ACTION_BTN} disabled={form.locked} onClick={() => form.repair('', {
              label: 'Fill from dictionary', done: 'Filled missing fields from the local dictionary.', draft: filled,
            })}>Fill from dictionary</button>
            <span className={UI_HINT_TEXT}>Fills blank fields only. Keeps your edits and works offline.</span>
          </div>}
          {draft === undefined || isRecord(draft) ? <Fields form={form} data={data} facts={facts}/> : <WrongValue form={form} path={[]} label="This reply isn’t a set of fields"/>}
        </div>
        <SaveBar form={form}/>
      </>}
    </section>
  );
}
