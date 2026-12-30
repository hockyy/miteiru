/** Controls for one path of a sheet. The form owns all state, so nothing here uses a hook. */
import React from 'react';
import {ArrowDown, ArrowUp, Plus, Trash2, X} from 'lucide-react';
import {isRecord} from '../../../main/infographic/validationJson';
import {isToolLanguage} from '../../../main/language/languages';
import {UI_ACTION_BTN, UI_FIELD_INPUT, UI_HINT_TEXT, UI_SECTION, UI_SECTION_LABEL, UI_SELECT} from '../UI';
import {
  describePath, explainIssue, makesLoop, parentOf, pointer, schemaAt, type Path, type SheetForm,
} from './InfographicFormState';

interface FieldProps {
  form: SheetForm;
  path: Path;
  label: string;
  className?: string;
}

const labelClass = 'text-xs font-bold text-blue-900';
// Keep a field that takes focus clear of the save bar.
const controlClass = `${UI_FIELD_INPUT} scroll-mb-56 read-only:bg-slate-50 aria-invalid:border-red-500 data-missing:border-amber-400`;
const iconButton = 'inline-flex size-7 shrink-0 items-center justify-center rounded-md text-blue-800 hover:bg-yellow-100 disabled:cursor-not-allowed disabled:opacity-35';
const domId = (form: SheetForm, path: Path) => form.id + pointer(path);
const notesId = (form: SheetForm, path: Path) => `${domId(form, path)}/notes`;

/** What is wrong at exactly this path, with the fixes that need no typing. */
export function Notes({form, path, name}: {form: SheetForm; path: Path; name?: string}) {
  const notes = form.notes(path);
  if (!notes.length) return null;
  return (
    <div id={notesId(form, path)} className="mt-1 space-y-1">
      {notes.map(issue => (
        <div key={issue.code} className={`flex flex-wrap items-center gap-x-2 gap-y-1 text-xs font-semibold ${form.isMissing(issue) ? 'text-amber-800' : 'text-red-800'}`}>
          <p className="min-w-0">{name && `${name}: `}{explainIssue(issue)}</p>
          {!form.locked && form.repairs(issue).map(fix => (
            <button key={fix.label} type="button" className={UI_ACTION_BTN} onClick={() => form.repair(issue.path, fix)}>{fix.label}</button>
          ))}
        </div>
      ))}
    </div>
  );
}

/** A value no control can hold. Show all of it, so the learner decides what is worth keeping. */
export function WrongValue({form, path, label, className = ''}: FieldProps) {
  return (
    <div role="group" aria-label={label} data-path={pointer(path)}
      className={`min-w-0 rounded-lg border border-red-300 bg-red-50 p-2 focus:outline-2 focus:outline-blue-600 ${className}`}>
      <p className={labelClass}>{label}</p>
      <code className="mt-1 block max-h-28 overflow-auto whitespace-pre-wrap break-all rounded-md bg-white px-2 py-1 font-mono text-xs text-slate-800">
        {JSON.stringify(form.read(path))}
      </code>
      <Notes form={form} path={path}/>
    </div>
  );
}

function inputProps(form: SheetForm, path: Path) {
  const at = pointer(path);
  const notes = form.notes(path);
  const wrong = notes.some(issue => !form.isMissing(issue));
  return {
    'data-path': at,
    'data-missing': (notes.length > 0 && !wrong) || undefined,
    'aria-invalid': wrong || undefined,
    'aria-describedby': notes.length ? notesId(form, path) : undefined,
    // Read-only keeps the cursor in place while the editor saves. Disabling the field would drop it.
    readOnly: form.locked,
    autoComplete: 'off',
    onFocus: () => form.enter(at),
    onBlur: () => form.leave(at),
  };
}

export function TextField({form, path, label, className = '', inputClass = '', long, lang, hideLabel}: FieldProps & {
  /** Wraps onto more lines. The text itself stays on one line. */
  long?: boolean; lang?: string; inputClass?: string; hideLabel?: boolean;
}) {
  const value = form.read(path);
  if (value !== undefined && typeof value !== 'string') return <WrongValue form={form} path={path} label={label} className={className}/>;
  const schema = schemaAt(path);
  const max = schema?.type === 'string' ? schema.maxLength : undefined;
  const text = typeof value === 'string' ? value : '';
  const length = Array.from(text).length;
  const props = {
    ...inputProps(form, path), id: domId(form, path), lang, value: text,
    className: `${controlClass} ${inputClass}`,
    onChange: (event: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => form.set(path, event.target.value || undefined),
  };
  return (
    <div className={`min-w-0 ${className}`}>
      <div className="mb-1 flex items-baseline justify-between gap-2">
        <label htmlFor={props.id} className={hideLabel ? 'sr-only' : labelClass}>{label}</label>
        {max && length > max * .8 && <span aria-hidden="true" className={`ml-auto text-xs font-semibold tabular-nums ${length > max ? 'text-red-800' : 'text-blue-800'}`}>{length}/{max}</span>}
      </div>
      {long ? <textarea {...props} rows={Math.min(5, Math.max(1, Math.ceil(length / 32)))}
        className={`${props.className} block resize-none field-sizing-content`}
        onKeyDown={event => { if (event.key === 'Enter' && !event.nativeEvent.isComposing) event.preventDefault(); }}/>
        : <input type="text" {...props}/>}
      <Notes form={form} path={path}/>
    </div>
  );
}

export function Choice({form, path, label, options}: FieldProps & {
  options: readonly {value?: string; label: string; swatch?: string}[];
}) {
  const value = form.read(path);
  if (value !== undefined && typeof value !== 'string') return <WrongValue form={form} path={path} label={label}/>;
  const at = pointer(path);
  const known = options.some(option => option.value === value);
  const target = known ? value : options[0].value;
  return (
    <fieldset disabled={form.locked} className="min-w-0" aria-describedby={form.notes(path).length ? notesId(form, path) : undefined}>
      <legend className={labelClass}>{label}</legend>
      <div className="mt-1 flex flex-wrap gap-1.5">
        {options.map(option => (
          <label key={option.label} className="flex cursor-pointer items-center gap-1.5 rounded-lg border border-blue-200 bg-white px-2.5 py-1.5 text-sm font-bold text-blue-900 hover:bg-yellow-100 has-checked:border-yellow-300 has-checked:bg-yellow-100 has-focus-visible:ring-2 has-focus-visible:ring-blue-500">
            <input type="radio" name={domId(form, path)} value={option.value ?? ''} className="scroll-mb-56 accent-blue-700" checked={value === option.value}
              data-path={option.value === target ? at : undefined} onChange={() => form.set(path, option.value)}/>
            {option.swatch && <span aria-hidden="true" className={`size-4 rounded-full border border-blue-950/20 ${option.swatch}`}/>}
            {option.label}
          </label>
        ))}
      </div>
      {!known && value !== undefined && <p className="mt-1 text-xs font-semibold text-red-800">This says “{String(value)}”.</p>}
      <Notes form={form} path={path}/>
    </fieldset>
  );
}

/** Short texts side by side, such as several on readings. A blank one stays until the learner removes it. */
export function Texts({form, path, label, lang, className = ''}: FieldProps & {lang?: string}) {
  const value = form.read(path);
  if (value !== undefined && !Array.isArray(value)) return <WrongValue form={form} path={path} label={label} className={className}/>;
  const items: unknown[] = Array.isArray(value) ? value : [];
  const schema = schemaAt(path);
  const full = schema?.type === 'array' && items.length >= schema.maxItems;
  return (
    <div role="group" aria-label={label} className={`min-w-0 ${className}`}>
      <p data-path={pointer(path)} className={`${labelClass} w-fit rounded-sm focus:outline-2 focus:outline-blue-600`}>{label}</p>
      <div className="mt-1 flex flex-wrap items-center gap-1.5">
        {items.map((item, index) => {
          const at = [...path, index];
          const name = describePath(pointer(at));
          return (
            <span key={index} className="flex min-w-0 max-w-full items-center rounded-lg border border-blue-300 bg-white has-aria-invalid:border-red-500 has-data-missing:border-amber-400 has-[input:focus]:ring-2 has-[input:focus]:ring-yellow-200">
              {typeof item === 'string' ? <input type="text" {...inputProps(form, at)} lang={lang} aria-label={name} value={item} size={8}
                className="w-auto min-w-14 max-w-full scroll-mb-56 rounded-l-lg bg-transparent py-1.5 pl-2 text-sm font-medium field-sizing-content focus:outline-none"
                onChange={event => form.set(at, event.target.value)}/>
                : <code data-path={pointer(at)} aria-label={name} className="max-h-20 min-w-0 overflow-auto break-all py-1.5 pl-2 font-mono text-xs text-red-800">{JSON.stringify(item)}</code>}
              <button type="button" className={iconButton} disabled={form.locked} aria-label={`Remove ${name}`} title="Remove"
                onClick={() => form.remove(at, name)}><X size={14} aria-hidden="true"/></button>
            </span>
          );
        })}
        <button type="button" className={UI_ACTION_BTN} disabled={form.locked || full} title={full ? 'This list is full' : undefined}
          aria-label={`Add to ${label}`} onClick={() => form.add(path, '')}><Plus size={13} aria-hidden="true"/> Add</button>
      </div>
      <Notes form={form} path={path}/>
      {items.map((_, index) => <Notes key={index} form={form} path={[...path, index]} name={items.length > 1 ? `Number ${index + 1}` : undefined}/>)}
    </div>
  );
}

/** Fields the sheet does not know, kept until the learner decides. */
export function UnknownFields({form, path}: {form: SheetForm; path: Path}) {
  const record = form.read(path);
  const schema = schemaAt(path);
  if (!isRecord(record) || schema?.type !== 'object') return null;
  return <>{Object.keys(record).filter(key => !Object.hasOwn(schema.properties, key))
    .map(key => <WrongValue key={key} form={form} path={[...path, key]} label={key}/>)}</>;
}

export function Panel({label, action, children}: {label: string; action?: React.ReactNode; children: React.ReactNode}) {
  return (
    <section aria-label={label} className={UI_SECTION}>
      <div className={`${UI_SECTION_LABEL} flex min-h-10 items-center justify-between gap-2`}><h3>{label}</h3>{action}</div>
      <div className="space-y-3 p-3">{children}</div>
    </section>
  );
}

/** An ordered list of small forms, with a way to add, move and remove each one. */
export function Rows({form, path, label, noun, empty, first = 'text', title, nested, extra, children}: FieldProps & {
  noun: string; empty: string;
  /** The field to start typing in after adding a row. */
  first?: string;
  title?: (row: Record<string, unknown>) => unknown;
  nested?: boolean; extra?: React.ReactNode; children: (path: Path, index: number) => React.ReactNode;
}) {
  const value = form.read(path);
  const rows: unknown[] = Array.isArray(value) ? value : [];
  const schema = schemaAt(path);
  const max = schema?.type === 'array' ? schema.maxItems : 0;
  const broken = value !== undefined && !Array.isArray(value);
  const Heading = nested ? 'h4' : 'h3';
  return (
    <section aria-label={label} className={nested ? 'overflow-hidden rounded-lg border border-blue-200' : UI_SECTION}>
      <div className={nested ? 'flex items-center gap-2 bg-blue-50 px-3 py-2 text-sm font-bold text-blue-900' : `${UI_SECTION_LABEL} flex min-h-10 items-center gap-2`}>
        <Heading data-path={broken ? undefined : pointer(path)} className="rounded-sm focus:outline-2 focus:outline-blue-600">{label}</Heading>
        <span className="text-xs font-semibold tabular-nums text-blue-800">{rows.length} of {max}</span>
      </div>
      {broken ? <div className="p-3"><WrongValue form={form} path={path} label={label}/></div> : <>
        {form.notes(path).length > 0 && <div className="px-3 pt-2"><Notes form={form} path={path}/></div>}
        {!rows.length && <p className="px-3 pt-3 text-sm text-blue-800">{empty}</p>}
        <ol className="divide-y divide-blue-100">
          {rows.map((row, index) => {
            const at = [...path, index];
            const name = isRecord(row) ? (title ? title(row) : row.text) : undefined;
            const text = typeof name === 'string' ? name : '';
            const spoken = `${noun} ${index + 1}`;
            return (
              <li key={index} className="p-3">
                <div role="group" aria-label={text ? `${spoken}, ${text}` : spoken} data-path={isRecord(row) ? pointer(at) : undefined}
                  className="space-y-2.5 rounded-md focus:outline-2 focus:outline-offset-4 focus:outline-blue-600">
                  <div className="flex items-center gap-2">
                    <span className="flex size-6 shrink-0 items-center justify-center rounded-md bg-blue-100 text-xs font-extrabold tabular-nums text-blue-900">{index + 1}</span>
                    <span lang={isRecord(row) && isToolLanguage(row.language) ? row.language : 'ja'}
                      className="min-w-0 flex-1 truncate text-sm font-bold text-blue-950">{text}</span>
                    <button type="button" className={iconButton} disabled={form.locked || index === 0} data-path={`${pointer(at)}/#up`}
                      aria-label={`Move ${spoken} up`} title="Move up" onClick={() => form.move(path, index, index - 1)}><ArrowUp size={15} aria-hidden="true"/></button>
                    <button type="button" className={iconButton} disabled={form.locked || index === rows.length - 1} data-path={`${pointer(at)}/#down`}
                      aria-label={`Move ${spoken} down`} title="Move down" onClick={() => form.move(path, index, index + 1)}><ArrowDown size={15} aria-hidden="true"/></button>
                    <button type="button" className={iconButton} disabled={form.locked}
                      aria-label={`Remove ${spoken}`} title="Remove" onClick={() => form.remove(at, text ? `${spoken}, “${text}”` : spoken)}><Trash2 size={15} aria-hidden="true"/></button>
                  </div>
                  {isRecord(row) ? <>
                    <Notes form={form} path={at}/>
                    {children(at, index)}
                    <UnknownFields form={form} path={at}/>
                  </> : <WrongValue form={form} path={at} label={spoken}/>}
                </div>
              </li>
            );
          })}
        </ol>
        <div className="flex flex-wrap items-center gap-1.5 p-3">
          <button type="button" className={`${UI_ACTION_BTN} py-1.5`} disabled={form.locked || rows.length >= max} onClick={() => form.add(path, {}, first)}>
            <Plus size={14} aria-hidden="true"/> Add {noun}
          </button>
          {extra}
          {rows.length >= max && <span className={UI_HINT_TEXT}>{max} is the most one sheet holds.</span>}
        </div>
      </>}
    </section>
  );
}

/** Which grammar entry this one belongs to. Stored as a position, shown as the entry itself. */
export function PartOf({form, path, index}: {form: SheetForm; path: Path; index: number}) {
  const at = [...path, 'parent'];
  const value = form.read(at);
  const rows = form.read(path.slice(0, -1)) as unknown[];
  if (value !== undefined && !Number.isInteger(value)) return <WrongValue form={form} path={at} label="Part of"/>;
  const {readOnly, ...props} = inputProps(form, at);
  const id = domId(form, at);
  return (
    <div className="min-w-0">
      <label htmlFor={id} className={`${labelClass} mb-1 block`}>Part of</label>
      <select {...props} id={id} lang="ja" disabled={readOnly} value={value === undefined ? '' : String(value)}
        className={`${UI_SELECT} scroll-mb-56 text-sm aria-invalid:border-red-500`}
        onChange={event => form.set(at, event.target.value === '' ? undefined : Number(event.target.value))}>
        <option value="">Nothing. It’s a main point</option>
        {value !== undefined && parentOf(rows, index) === undefined && <option value={String(value)}>{Number(value) + 1} (missing)</option>}
        {rows.map((row, other) => {
          const text = isRecord(row) && typeof row.text === 'string' ? row.text : '';
          return (other !== index || value === index) && <option key={other} value={other} disabled={makesLoop(rows, index, other)}>{other + 1} {text}</option>;
        })}
      </select>
      <Notes form={form} path={at}/>
    </div>
  );
}
