import React from "react";
import {ChevronDown, Lightbulb} from "lucide-react";
import {englishKey, englishWords, type EnglishEntry} from "../../utils/englishDefinitions";
import {englishBaseForms} from "../../utils/englishLookup";
import {Button} from "../Utils/Button";

type Sense = EnglishEntry["senses"][number];
type Related = EnglishEntry["related"][number];

// WordNet's four parts of speech, and the 1913 abbreviations kept for the rest.
const PARTS: Record<string, string> = {
  noun: "Noun", verb: "Verb", adj: "Adjective", adv: "Adverb",
  "prep.": "Preposition", "interj.": "Interjection", "conj.": "Conjunction", "pron.": "Pronoun",
};
const CREDITS = {
  WordNet: "WordNet 3.1 · Princeton University",
  Webster: "Webster’s 1913 · historical dictionary",
};
/** How many meanings show before “more”, shared out so that every part of speech keeps at least one. */
const BRIEF = 4;

const RAIL = "grid grid-cols-[5.25rem_minmax(0,1fr)] gap-x-3 gap-y-3";
const RAIL_LABEL = "text-[13px] font-bold leading-6 text-blue-700";

const quote = (text: string) => "“" + text + "”";

// “past tense of go” explains the word on screen, so it leads. The rest are places to go next.
const isOrigin = ({label}: Related) => / of$|^base /.test(label);
const isAffix = ({label}: Related) => /^(prefix|suffix|without) /.test(label);

function byPart(senses: Sense[]) {
  const parts = new Map<string, Sense[]>();
  for (const sense of senses) parts.set(sense[0], [...parts.get(sense[0]) ?? [], sense]);
  return [...parts];
}

function Tip({children}: {children: React.ReactNode}) {
  return <p className="flex gap-2 border-l-[3px] border-yellow-300 pl-2.5 text-sm leading-relaxed text-blue-900">
    <Lightbulb size={15} className="mt-1 shrink-0 text-amber-600" aria-hidden="true"/>
    <span>{children}</span>
  </p>;
}

/** An example sentence with the word picked out, whichever form of it the sentence uses. */
function Example({text, term, headword}: {text: string; term: string; headword: string}) {
  const parts: React.ReactNode[] = [];
  let cursor = 0;
  for (const {start, end, surface} of englishWords(text)) {
    const key = englishKey(surface);
    if (key !== term && key !== headword && !englishBaseForms(key).includes(headword)) continue;
    parts.push(text.slice(cursor, start), <b key={start} className="font-bold text-blue-950">{surface}</b>);
    cursor = end;
  }
  return <p className="text-sm italic text-blue-800">“{parts}{text.slice(cursor)}”</p>;
}

function Forms({links, onVisit}: {links: Related[]; onVisit: (word: string) => void}) {
  return <ul className="flex flex-wrap gap-1.5">
    {links.map(({word, label}) => <li key={label + word} className="min-w-0">
      <Button type="secondary" size="small" onPress={() => onVisit(word)}>
        <span className="font-medium">{label}</span>{" "}<b className="text-blue-950">{word}</b>
      </Button>
    </li>)}
  </ul>;
}

interface EnglishEntryViewProps {
  /** The word on screen, and the same word as a dictionary key. */
  word: string;
  term: string;
  entry: EnglishEntry;
  /** All dictionary meanings are showing. The card keeps this, so it lasts from word to word. */
  expanded: boolean;
  onExpand: (expanded: boolean) => void;
  onVisit: (word: string) => void;
  onRetry: () => void;
}

/** The same selection of dictionary senses for the visible card and its native controls. */
export function englishEntryDisplay({note, senses}: EnglishEntry, expanded: boolean) {
  const generated = !!note && note.definition === senses[0]?.[1];
  const groups = byPart(senses);
  const brief = note && !generated ? 0 : senses.length > BRIEF ? Math.max(1, Math.floor(BRIEF / groups.length)) : Infinity;
  const extra = groups.reduce((sum, [, items]) => sum + Math.max(0, items.length - brief), 0);
  return {generated, groups, brief, extra, limit: expanded ? Infinity : brief};
}

/** What an English word means: its note, its dictionary meanings, and the words it is related to. */
export function EnglishEntryView({word, term, entry, expanded, onExpand, onVisit, onRetry}: EnglishEntryViewProps) {
  const {note, senses, source, headword = term, related = [], unchanged, unavailable} = entry;
  const origins = related.filter(isOrigin);
  const family = related.filter(isAffix);
  const forms = related.filter(link => !isOrigin(link) && !isAffix(link));

  // A note without an editor's definition restates the first sense. Show that sense once, in the
  // list, and add the note to it only if it says something the example and the forms do not.
  const {generated, groups, brief, extra, limit} = englishEntryDisplay(entry, expanded);
  const repeated = generated && (note.note === quote(senses[0][2]) ||
    related.some(({label}) => note.note.includes(label.replace(/ of$/, ""))));
  const tip = note && !repeated && <Tip>{note.note}</Tip>;

  // One “plural of life” already says whose meanings these are. Two origins leave it open.
  const named = headword !== term && !(origins.length === 1 && origins[0].word === headword);

  return <div className="space-y-3.5">
    {origins.length > 0 && <Forms links={origins} onVisit={onVisit}/>}

    {note && !generated && <div className="space-y-2">
      <p className="text-lg font-bold leading-snug">{note.definition}</p>
      {tip}
    </div>}

    {unavailable ? <div className="space-y-2">
      <p>Couldn’t open the English dictionary.</p>
      <Button size="small" onPress={onRetry}>Try again</Button>
    </div> : !note && !senses.length && <p>
      {related.length > 0
        ? <>{quote(word)} has no meaning of its own here. Try a related word.</>
        : <>No entry for {quote(word)}. It may be a name or a rare spelling. You can keep what it means here as a note.</>}
    </p>}

    {limit > 0 && senses.length > 0 && <div className="space-y-2">
      {named && <p className="text-sm text-blue-800">Meanings of <b className="text-blue-950">{headword}</b></p>}
      <dl className={RAIL}>
        {groups.map(([part, items]) => {
          const shown = items.slice(0, limit);
          return <React.Fragment key={part}>
            <dt className={RAIL_LABEL}>{PARTS[part] ?? part}</dt>
            <dd>
              <ol className={"space-y-1.5" + (shown.length > 1 ? " list-decimal pl-4 marker:text-xs marker:font-bold marker:text-blue-700" : "")}>
                {shown.map((sense, i) => <li key={i} className="space-y-1">
                  <p>{sense[1]}</p>
                  {sense[2] && <Example text={sense[2]} term={term} headword={headword}/>}
                  {generated && sense === senses[0] && tip}
                </li>)}
              </ol>
            </dd>
          </React.Fragment>;
        })}
      </dl>
    </div>}

    {(extra > 0 || (limit > 0 && senses.length > 0 && source)) &&
      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
        {extra > 0 && <Button type="link" className="-ml-1 font-bold text-blue-800" aria-expanded={expanded} onPress={() => onExpand(!expanded)}>
          {expanded ? "Fewer meanings"
            : extra + (brief ? " more " : " dictionary ") + (extra === 1 ? "meaning" : "meanings")}
          <ChevronDown size={14} className={expanded ? "rotate-180" : undefined} aria-hidden="true"/>
        </Button>}
        {limit > 0 && source && <p className="text-xs text-blue-700">{CREDITS[source]}</p>}
      </div>}

    {(unchanged || forms.length > 0 || family.length > 0) && <dl className={RAIL + " border-t border-blue-100 pt-3.5"}>
      {(unchanged || forms.length > 0) && <><dt className={RAIL_LABEL}>Forms</dt><dd className="space-y-2">
        {unchanged && <p className="text-sm text-blue-900"><b>{unchanged.word}</b> is also the {unchanged.label}.</p>}
        {forms.length > 0 && <Forms links={forms} onVisit={onVisit}/>}
      </dd></>}
      {family.length > 0 && <><dt className={RAIL_LABEL}>Word family</dt><dd><Forms links={family} onVisit={onVisit}/></dd></>}
    </dl>}
  </div>;
}
