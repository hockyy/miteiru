import React, { useCallback, useState, useEffect, useLayoutEffect, useMemo } from 'react';
import { FaChevronDown } from 'react-icons/fa';
import { Button } from '../Utils/Button';
import { useAppControls } from '../../hooks/useAppControls';
import { hasUserNoteContent, normalizeUserNoteEntry, type MiteiruUserEntry, type UserNoteExample } from '../../hooks/useUserNotes';
import { langpackNote } from '../../platform/languagePacks';
import { studyNoteView } from '../../../main/dictionary/studyPacks';
import { emptyUserNote } from '../../utils/aiUserNotePrompts';
import { isInflectionExample } from '../../utils/aiInflectionPrompts';
import { CopyButton } from '../Utils/CopyButton';
import { NoteExampleSentence, NoteUsageTip } from './NoteExampleSentence';
import {
  MEANING_FIELD_INPUT,
  MEANING_NOTE_DIVIDER,
  MEANING_NOTE_LABEL,
  MEANING_SECTION,
  MEANING_SECTION_HEADER,
  MEANING_SECTION_TITLE,
} from './meaningBoxTheme';

interface UserNotesSectionProps {
  popup?: boolean;
  privateLookup?: boolean;
  onEditingChange?: (editing: boolean) => void;
  term: string;
  lang: string;
  displayLang?: string;
  tokenizeMiteiru: (text: string) => Promise<unknown>;
  userNote: MiteiruUserEntry | null;
  isLoading?: boolean;
  readFailed?: boolean;
  onSave: (entry: MiteiruUserEntry) => Promise<void>;
  onDelete: () => Promise<void>;
  onAIGenerate: () => Promise<void>;
  isGenerating: boolean;
  onNavigateToTerm: (term: string) => void;
}

const MAX_RELATED_TERMS = 2;

const fieldInputClass = MEANING_FIELD_INPUT;
const sectionLabelClass = MEANING_NOTE_LABEL;

const cloneEntry = (entry: MiteiruUserEntry): MiteiruUserEntry => ({
  definition: entry.definition || '',
  usageNote: entry.usageNote || '',
  grammar: entry.grammar || '',
  funFact: entry.funFact || '',
  examples: (entry.examples || []).map((example) => ({
    sentence: example.sentence || '',
    meaning: example.meaning || '',
  })),
  relatedTerms: [...(entry.relatedTerms || [])],
  ...(entry.exampleFocus ? {exampleFocus: {...entry.exampleFocus}} : {}),
});

const NoteSection = ({
  title,
  hint,
  children,
  variant = 'default',
}: {
  title: string;
  hint?: string;
  children: React.ReactNode;
  variant?: 'default' | 'accent';
}) => (
  <section
    className={[
      MEANING_NOTE_DIVIDER + ' px-4 py-3.5',
      variant === 'accent' ? 'border-l-4 border-l-yellow-400 bg-yellow-100' : '',
    ].join(' ')}
  >
    <div className="mb-2 flex items-baseline justify-between gap-2">
      <h4 className={sectionLabelClass}>{title}</h4>
      {hint && <span className="text-[11px] font-medium text-blue-600">{hint}</span>}
    </div>
    {children}
  </section>
);

export const UserNotesSection: React.FC<UserNotesSectionProps> = ({
  popup,
  privateLookup,
  onEditingChange,
  term,
  lang,
  displayLang = lang,
  tokenizeMiteiru,
  userNote,
  isLoading = false,
  readFailed = false,
  onSave,
  onDelete,
  onAIGenerate,
  isGenerating,
  onNavigateToTerm,
}) => {
  // MeaningBox keys this section by language and term. Neither a late pack read nor
  // a note saved elsewhere can overwrite text being edited.
  const [packed, setPacked] = useState<Awaited<ReturnType<typeof langpackNote>>>(null);
  const [traditional, setTraditional] = useState<boolean | null>(null);
  const [editing, setEditing] = useState<MiteiruUserEntry | null>(null);
  const [preview, setPreview] = useState(false);
  const [expanded, setOpen] = useState<boolean | null>(null);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState('');
  const hasSavedNote = hasUserNoteContent(userNote);
  const showingPack = !isLoading && !!packed && (!hasSavedNote || preview);
  const mandarin = lang.startsWith('zh');
  const selected = useMemo(() => {
    if (!showingPack || !packed) return userNote;
    const key = packed.matchedTerm || term;
    const preferHant = traditional ?? (displayLang === 'zh-Hant' || displayLang === 'zh-TW' || term !== key);
    const form = mandarin && preferHant ? packed.traditional : undefined;
    const view = studyNoteView(packed, !!form);
    const copy = normalizeUserNoteEntry(view);
    if (mandarin) {
      copy.exampleFocus = {term: form?.term ?? key, script: view.script === 'Hant' ? 'zh-Hant' : 'zh-Hans'};
    }
    return copy;
  }, [displayLang, mandarin, packed, showingPack, term, traditional, userNote]);
  const isEditing = !!editing;
  useLayoutEffect(() => {
    if (!isEditing || !onEditingChange) return;
    onEditingChange(true);
    return () => onEditingChange(false);
  }, [isEditing, onEditingChange]);
  const draft = editing ?? selected ?? emptyUserNote();
  const focusTerm = mandarin ? draft.exampleFocus?.term ?? term : showingPack ? packed.matchedTerm || term : term;
  const exampleLang = mandarin ? draft.exampleFocus?.script ?? lang : lang;
  const open = expanded ?? (hasSavedNote || showingPack);

  useEffect(() => {
    let current = true;
    langpackNote(lang, term).then((value) => {
      if (current) setPacked(value);
    }).catch(() => {
      if (current) setPacked(null);
    });
    return () => { current = false; };
  }, [lang, term]);

  const handleSave = useCallback(async () => {
    setSaving(true);
    setSaveError('');
    try {
      await onSave(normalizeUserNoteEntry(draft));
      setEditing(null);
      setPreview(false);
    } catch {
      setSaveError('Could not save your note. Your draft is still here. Please try again.');
    } finally {
      setSaving(false);
    }
  }, [draft, onSave]);

  const handleCancel = useCallback(() => {
    setEditing(null);
    setSaveError('');
  }, []);

  const handleDelete = async () => {
    setSaving(true);
    try {
      await onDelete();
      handleCancel();
    } catch {
      setSaveError('Could not delete your note. Please try again.');
    } finally {
      setSaving(false);
    }
  };

  const boldCurrentTerm = useCallback((text: string) => {
    if (!text || typeof text !== 'string') return '';
    if (!focusTerm) return text;

    try {
      const regex = new RegExp(`(${focusTerm.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')})`, 'gi');
      const parts = text.split(regex);
      return parts.map((part, index) =>
        part.toLowerCase() === focusTerm.toLowerCase()
          ? <strong key={index} className="font-semibold text-blue-800">{part}</strong>
          : part
      );
    } catch (error) {
      console.error('Error bolding focusTerm in text:', text, 'term:', focusTerm, error);
      return text;
    }
  }, [focusTerm]);

  const updateDraft = useCallback((patch: Partial<MiteiruUserEntry>) => {
    setEditing((current) => current ? { ...current, ...patch } : null);
  }, []);

  const handleAddExample = useCallback((example: UserNoteExample) => {
    if (!example.sentence.trim()) {
      return;
    }
    updateDraft({
      examples: [...draft.examples, {
        sentence: example.sentence.trim(),
        meaning: example.meaning.trim(),
      }],
    });
  }, [draft.examples, updateDraft]);

  const handleUpdateExample = useCallback((index: number, patch: Partial<UserNoteExample>) => {
    updateDraft({
      examples: draft.examples.map((example, itemIndex) => (
        itemIndex === index ? { ...example, ...patch } : example
      )),
    });
  }, [draft.examples, updateDraft]);

  const handleAddRelatedTerm = useCallback((value: string) => {
    const trimmed = value.trim();
    if (!trimmed || draft.relatedTerms.length >= MAX_RELATED_TERMS) {
      return;
    }
    updateDraft({ relatedTerms: [...draft.relatedTerms, trimmed] });
  }, [draft.relatedTerms, updateDraft]);

  const toggleOpen = useCallback(() => {
    setOpen(!open);
  }, [open]);

  const startEditing = useCallback(() => {
    setOpen(true);
    setEditing(selected ? cloneEntry(selected) : emptyUserNote());
  }, [selected]);

  const handleAIGenerate = useCallback(() => {
    // The new note replaces the whole one, including the learner's own text and conjugation examples.
    if (hasSavedNote && !window.confirm('Replace your note with a new AI note?')) return;
    setOpen(true);
    onAIGenerate();
  }, [hasSavedNote, onAIGenerate]);

  const showFunFact = Boolean(draft.funFact?.trim() || isEditing);

  const visibleExamples = useMemo(
    () => (isEditing ? draft.examples : draft.examples.filter((example) => !isInflectionExample(example.meaning))),
    [draft.examples, isEditing],
  );

  // While editing, only note operations are available. A new lookup, review grade or
  // close would otherwise unmount this editor and silently discard the learner's text.
  const writable = !isLoading && !readFailed && !isGenerating && !saving;
  const canEdit = !isEditing && writable && !(hasSavedNote && showingPack);
  const editingNow = isEditing && writable;
  useAppControls({
    scope: 'note', modal: isEditing ? 'lookup.note' : popup && 'lookup',
    dirty: isEditing ? 'Unsaved personal note' : undefined,
    state: {
      ...(!privateLookup && {term}), open, isEditing, isLoading, isGenerating, saving, saveError, readFailed, showingPack, hasSavedNote,
      // Only bundled lessons are public. Never serialize a saved note, draft or private
      // related term, even in an action's input choices.
      ...(!privateLookup && open && !isLoading && showingPack && !isEditing && {
        definition: draft.definition.slice(0, 2000), usageNote: draft.usageNote.slice(0, 2000),
        grammar: draft.grammar?.slice(0, 2000), funFact: draft.funFact.slice(0, 2000),
        examples: visibleExamples.slice(0, 12).map(example => ({
          sentence: example.sentence.slice(0, 1000), meaning: example.meaning.slice(0, 1000),
        })),
        relatedTerms: draft.relatedTerms.slice(0, MAX_RELATED_TERMS), exampleLang,
      }),
    },
    actions: {
      toggle: !isEditing && {label: 'Expand or collapse My Notes', run: toggleOpen},
      preview: !isEditing && !!packed && hasSavedNote && {
        label: 'Switch between the study pack and saved copy', run: () => { setPreview(!preview); setOpen(true); },
      },
      traditional: open && !isEditing && mandarin && showingPack && !!packed.traditional && {
        label: 'Traditional characters', args: {value: {type: 'boolean'}}, run: ({value}) => setTraditional(value),
      },
      related: popup && open && !isEditing && showingPack && draft.relatedTerms.length > 0 && (privateLookup ? {
        label: 'Look up a related term by its position, counting from 1.',
        args: {number: {type: 'integer', minimum: 1, maximum: Math.min(draft.relatedTerms.length, MAX_RELATED_TERMS)}},
        run: ({number}) => onNavigateToTerm(draft.relatedTerms[number - 1]),
      } : {
        label: 'Look up a related term',
        args: {term: {type: 'string', enum: draft.relatedTerms.slice(0, MAX_RELATED_TERMS)}},
        run: ({term}) => onNavigateToTerm(term),
      }),
      edit: canEdit && {label: 'Edit a personal note', run: startEditing},
      generate: canEdit && {
        label: 'Generate and save a personal note',
        confirm: 'Send this word to OpenRouter and its model provider and replace any saved note? Usage may cost money.',
        run: () => { setOpen(true); return onAIGenerate(); },
      },
      field: editingNow && {
        label: 'Replace one field of the draft',
        args: {
          field: {type: 'string', enum: ['definition', 'usageNote', 'grammar', 'funFact']},
          value: {type: 'string', maxLength: 2000},
        },
        confirm: 'Replace a field in your unsaved note?',
        run: ({field, value}) => updateDraft({[field]: value}),
      },
      example: editingNow && {
        label: 'Add an example to the draft',
        confirm: 'Add an example to your unsaved note?',
        args: {sentence: {type: 'string', minLength: 1, maxLength: 1000}, meaning: {type: 'string', maxLength: 1000, optional: true}},
        run: ({sentence, meaning = ''}) => {
          if (!sentence.trim()) throw new Error('Enter a sentence.');
          handleAddExample({sentence, meaning});
        },
      },
      addRelated: editingNow && draft.relatedTerms.length < MAX_RELATED_TERMS && {
        label: 'Add a related term to the draft',
        confirm: 'Add a related term to your unsaved note? Filling the last slot discards any unadded term in the field.',
        args: {term: {type: 'string', minLength: 1, maxLength: 100}},
        run: ({term}) => {
          if (!term.trim()) throw new Error('Enter a related term.');
          handleAddRelatedTerm(term);
        },
      },
      save: editingNow && {
        label: 'Save your draft', confirm: 'Save this draft and replace any saved note? Unadded examples and related terms will be lost.',
        run: handleSave,
      },
      cancel: editingNow && {label: 'Cancel editing', confirm: 'Discard your unsaved note changes?', run: handleCancel},
      delete: editingNow && hasSavedNote && {
        label: 'Delete your saved note', confirm: 'Delete this saved note and discard your unsaved changes?', run: handleDelete,
      },
    },
  });

  return (
    <section className={MEANING_SECTION}>
      <div className={`${MEANING_SECTION_HEADER} ${open ? '' : 'border-b-0'}`}>
        <button
          type="button"
          onClick={toggleOpen}
          aria-expanded={open}
          className="flex min-w-0 flex-1 items-center gap-2 text-left"
        >
          <FaChevronDown
            aria-hidden="true"
            className={`shrink-0 text-blue-900 transition-transform ${open ? 'rotate-180' : ''}`}
          />
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h3 className={MEANING_SECTION_TITLE}>My Notes</h3>
              {showingPack && !isEditing && (
                <span className="rounded-full bg-blue-100 px-2 py-0.5 text-[11px] font-bold text-blue-800">
                  Study pack
                </span>
              )}
              {showingPack && !isEditing && focusTerm !== term && mandarin && !packed.traditional && (
                <span className="break-words text-xs font-semibold text-blue-800">
                  {exampleLang === 'zh-Hant' ? 'Traditional' : 'Simplified'} form <b lang={exampleLang}>{focusTerm}</b>
                </span>
              )}
              {hasSavedNote && !showingPack && !isEditing && (
                <span className="rounded-full bg-green-100 px-2 py-0.5 text-[11px] font-bold text-green-800">
                  Saved
                </span>
              )}
              {isEditing && (
                <span className="rounded-full bg-blue-100 px-2 py-0.5 text-[11px] font-bold text-blue-800">
                  Editing
                </span>
              )}
            </div>
            <p className="mt-0.5 text-xs font-medium text-blue-700">
              {showingPack && !isEditing
                ? (hasSavedNote ? 'Your saved note is still used for Anki.' : 'Save a personal copy to include it in Anki.')
                : 'Saved notes are used for Anki export.'}
            </p>
          </div>
        </button>
        <div className="flex flex-wrap gap-2">
          {!isEditing ? (
            <>
              {packed && hasSavedNote && (
                <Button type="secondary" size="small" onPress={() => { setPreview(!preview); setOpen(true); }}>
                  {preview ? 'My copy' : 'View pack'}
                </Button>
              )}
              {!(showingPack && hasSavedNote) && <Button
                type="primary"
                size="small"
                disabled={isLoading || readFailed || isGenerating}
                onPress={startEditing}
              >
                {hasSavedNote ? 'Edit' : showingPack ? 'Edit a copy' : 'Add note'}
              </Button>}
              <Button
                type="secondary"
                size="small"
                onPress={handleAIGenerate}
                disabled={isLoading || readFailed || isGenerating || (hasSavedNote && showingPack)}
                title="Needs an OpenRouter key, set on Study a text (press X)"
              >
                {isGenerating ? 'Generating…' : 'AI generate'}
              </Button>
            </>
          ) : (
            <>
              <Button type="primary" size="small" disabled={saving} onPress={handleSave}>
                {saving ? 'Saving…' : 'Save'}
              </Button>
              <Button type="secondary" size="small" disabled={saving} onPress={handleCancel}>
                Cancel
              </Button>
            </>
          )}
        </div>
      </div>

      {readFailed && <p role="alert" className="px-4 py-2 text-sm font-semibold text-red-800">
        Could not load your saved notes. Editing is off to protect them. Reopen Miteiru to try again.
      </p>}
      {saveError && <p role="alert" className="px-4 py-2 text-sm font-semibold text-red-800">{saveError}</p>}
      {open || isEditing ? (
        isLoading ? <p className="px-4 py-3 text-sm text-blue-800">Loading your notes…</p> :
        readFailed && !showingPack ? null : !hasSavedNote && !showingPack && !isEditing ? (
        <div className="px-4 py-8 text-center">
          <p className="text-sm font-bold text-blue-900">No notes for “{term}” yet</p>
          <p className="mx-auto mt-1 max-w-md text-xs font-medium leading-relaxed text-blue-700">
            Generate with AI or write your own definition, usage tip, examples, and related terms.
          </p>
          <div className="mt-4 flex flex-wrap justify-center gap-2">
            <Button type="primary" onPress={startEditing} disabled={isGenerating}>
              Write manually
            </Button>
            <Button type="secondary" onPress={handleAIGenerate} disabled={isGenerating} title="Needs an OpenRouter key, set on Study a text (press X)">
              {isGenerating ? 'Generating…' : 'AI generate'}
            </Button>
          </div>
        </div>
      ) : (
        <fieldset disabled={saving} className="min-w-0">
          {mandarin && showingPack && packed.traditional && !isEditing && (
            <div role="group" aria-label="Mandarin lesson script" className="flex flex-wrap gap-1.5 px-4 pb-2 pt-3">
              {([false, true] as const).map(hant => (
                <button
                  key={String(hant)}
                  type="button"
                  aria-pressed={hant === (exampleLang === 'zh-Hant')}
                  className="break-words rounded-md border border-blue-300 px-2.5 py-1.5 text-xs font-semibold text-blue-900 hover:border-blue-700 aria-pressed:border-blue-800 aria-pressed:bg-blue-800 aria-pressed:text-white"
                  onClick={() => setTraditional(hant)}
                >
                  {hant ? 'Traditional' : 'Simplified'}{' '}
                  <b lang={hant ? 'zh-Hant' : 'zh-Hans'}>{hant ? packed.traditional?.term : packed.matchedTerm || term}</b>
                </button>
              ))}
            </div>
          )}
          <NoteSection title="Definition">
            {isEditing ? (
              <input
                type="text"
                value={draft.definition}
                onChange={(e) => updateDraft({ definition: e.target.value })}
                placeholder="Short English meaning for flashcards"
                className={fieldInputClass}
              />
            ) : (
              <p className="text-xl font-bold leading-snug text-blue-900">
                {draft.definition || <span className="text-sm font-medium italic text-blue-400">No definition</span>}
              </p>
            )}
          </NoteSection>

          <NoteSection title="Usage tip">
            {isEditing ? (
              <textarea
                value={draft.usageNote}
                onChange={(e) => updateDraft({ usageNote: e.target.value })}
                placeholder="One concise sentence on when or how to use this word"
                rows={2}
                className={`${fieldInputClass} resize-y`}
              />
            ) : (
              <NoteUsageTip
                text={draft.usageNote}
                focusTerm={focusTerm}
                fromPack={showingPack}
                lang={exampleLang}
                tokenizeMiteiru={tokenizeMiteiru}
                setMeaning={onNavigateToTerm}
              />
            )}
          </NoteSection>

          {(draft.grammar || isEditing) && (
            <NoteSection title="Grammar and patterns">
              {isEditing ? (
                <textarea
                  aria-label="Grammar and patterns"
                  value={draft.grammar ?? ''}
                  onChange={(e) => updateDraft({grammar: e.target.value})}
                  placeholder="A common expression or grammar pattern"
                  rows={2}
                  className={`${fieldInputClass} resize-y`}
                />
              ) : (
                <p lang={exampleLang} className="whitespace-pre-line text-sm font-medium leading-relaxed text-blue-800">
                  {boldCurrentTerm(draft.grammar ?? '')}
                </p>
              )}
            </NoteSection>
          )}

          {showFunFact && (
            <NoteSection title="Fun fact" variant="accent">
              {isEditing ? (
                <textarea
                  value={draft.funFact}
                  onChange={(e) => updateDraft({ funFact: e.target.value })}
                  placeholder="Optional etymology, culture note, or memory hook"
                  rows={2}
                  className={`${fieldInputClass} resize-y`}
                />
              ) : (
                <p className="text-sm font-medium leading-relaxed text-blue-800">{draft.funFact}</p>
              )}
            </NoteSection>
          )}

          <NoteSection title="Examples">
            {visibleExamples.length > 0 ? (
              <div className="space-y-2.5">
                {visibleExamples.map((example, index) => (
                  <div key={index} className="flex gap-2">
                    <div className="min-w-0 flex-grow rounded-lg border border-blue-300 bg-blue-50 px-3 py-2.5">
                      {isEditing ? (
                        <div className="space-y-2">
                          <input
                            type="text"
                            value={example.sentence}
                            onChange={(e) => handleUpdateExample(index, { sentence: e.target.value })}
                            placeholder="Example sentence"
                            className={fieldInputClass}
                          />
                          <input
                            type="text"
                            value={example.meaning}
                            onChange={(e) => handleUpdateExample(index, { meaning: e.target.value })}
                            placeholder="English meaning"
                            className={fieldInputClass}
                          />
                        </div>
                      ) : (
                        <>
                          <div className="flex items-start justify-between gap-2">
                            <div lang={exampleLang} className="min-w-0 flex-grow">
                              <NoteExampleSentence
                                key={exampleLang}
                                sentence={example.sentence}
                                focusTerm={focusTerm}
                                relatedTerms={showingPack || draft.exampleFocus ? draft.relatedTerms : undefined}
                                lang={exampleLang}
                                tokenizeMiteiru={tokenizeMiteiru}
                                setMeaning={onNavigateToTerm}
                              />
                            </div>
                            <CopyButton
                              text={example.sentence}
                              label="Copy"
                              className="border border-blue-600 bg-yellow-100 font-bold text-blue-900 hover:bg-yellow-200"
                            />
                          </div>
                          {example.meaning && (
                            <p className="mt-2 border-t-2 border-blue-200 pt-2 text-sm font-medium italic text-red-700">
                              {example.meaning}
                            </p>
                          )}
                        </>
                      )}
                    </div>
                    {isEditing && (
                      <button
                        type="button"
                        onClick={() => updateDraft({
                          examples: draft.examples.filter((_, itemIndex) => itemIndex !== index),
                        })}
                        className="shrink-0 rounded-md px-2 py-1 text-sm font-medium text-red-600 hover:bg-red-50"
                        title="Remove example"
                      >
                        Remove
                      </button>
                    )}
                  </div>
                ))}
              </div>
            ) : (
              <p className="text-sm font-medium italic text-blue-500">No examples yet</p>
            )}
            {isEditing && (
              <ExampleInput onAdd={handleAddExample} />
            )}
          </NoteSection>

          <NoteSection title="See also" hint={`up to ${MAX_RELATED_TERMS}`}>
            {draft.relatedTerms.length > 0 ? (
              <div className="flex flex-wrap gap-2">
                {draft.relatedTerms.map((relatedTerm, index) => (
                  <div key={index} className="flex items-center gap-1">
                    <button
                      type="button"
                      lang={exampleLang}
                      onClick={() => !isEditing && onNavigateToTerm(relatedTerm)}
                      className={[
                        'rounded-lg border border-blue-500 bg-yellow-100 px-3 py-1.5 text-sm font-bold text-blue-900',
                        !isEditing ? 'hover:bg-yellow-200 cursor-pointer' : '',
                      ].join(' ')}
                      disabled={isEditing}
                    >
                      {boldCurrentTerm(relatedTerm)}
                    </button>
                    {isEditing && (
                      <button
                        type="button"
                        onClick={() => updateDraft({
                          relatedTerms: draft.relatedTerms.filter((_, itemIndex) => itemIndex !== index),
                        })}
                        className="rounded-md px-1.5 text-sm text-red-600 hover:bg-red-50"
                        title="Remove"
                      >
                        ×
                      </button>
                    )}
                  </div>
                ))}
              </div>
            ) : (
              <p className="text-sm font-medium italic text-blue-500">No related terms yet</p>
            )}
            {isEditing && draft.relatedTerms.length < MAX_RELATED_TERMS && (
              <RelatedTermInput onAdd={handleAddRelatedTerm} />
            )}
          </NoteSection>

          {hasSavedNote && isEditing && (
            <div className={MEANING_NOTE_DIVIDER + ' px-4 py-3'}>
              <button
                type="button"
                className="text-sm font-bold text-red-700 hover:text-red-800"
                onClick={() => {
                  if (!confirm(`Delete your saved note for "${term}"?`)) return;
                  void handleDelete();
                }}
                disabled={saving}
              >
                Delete my note
              </button>
            </div>
          )}
        </fieldset>
        )
      ) : null}
    </section>
  );
};

const ExampleInput = ({ onAdd }: { onAdd: (example: UserNoteExample) => void }) => {
  const [sentence, setSentence] = useState('');
  const [meaning, setMeaning] = useState('');

  const handleAdd = useCallback(() => {
    if (!sentence.trim()) {
      return;
    }
    onAdd({ sentence, meaning });
    setSentence('');
    setMeaning('');
  }, [meaning, onAdd, sentence]);

  return (
    <div className="mt-3 space-y-2 rounded-lg border border-dashed border-blue-400 bg-blue-50/80 p-3">
      <input
        type="text"
        value={sentence}
        onChange={(e) => setSentence(e.target.value)}
        placeholder="Example sentence"
        className={fieldInputClass}
      />
      <div className="flex gap-2">
        <input
          type="text"
          value={meaning}
          onChange={(e) => setMeaning(e.target.value)}
          onKeyDown={(e) => e.key === 'Enter' && handleAdd()}
          placeholder="English meaning (optional)"
          className={`${fieldInputClass} flex-grow`}
        />
        <Button type="primary" size="small" onPress={handleAdd}>
          Add
        </Button>
      </div>
    </div>
  );
};

const RelatedTermInput = ({ onAdd }: { onAdd: (value: string) => void }) => {
  const [value, setValue] = useState('');

  return (
    <div className="mt-3 flex gap-2 rounded-lg border border-dashed border-blue-400 bg-blue-50/80 p-3">
      <input
        type="text"
        value={value}
        onChange={(e) => setValue(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter') {
            onAdd(value);
            setValue('');
          }
        }}
        placeholder="Related term"
        className={`${fieldInputClass} flex-grow`}
      />
      <Button
        type="primary"
        size="small"
        onPress={() => {
          onAdd(value);
          setValue('');
        }}
      >
        Add
      </Button>
    </div>
  );
};
