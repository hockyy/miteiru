/**
 * bun scripts/eval/sentenceMap.ts                              One supplied link per TSV row
 * bun scripts/eval/sentenceMap.ts --stress [translations.jsonl] Synthetic whole-sentence links
 * bun scripts/eval/sentenceMap.ts --predictions <file.jsonl>    Saved {id,lang,source,response}
 *
 * Offline structural checks only. Correct offsets and complete coverage do not
 * establish translation quality, accurate grammar, or a meaningful contrast.
 */
import {readFileSync, readdirSync} from 'node:fs';
import path from 'node:path';
import {createElement} from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {AIAnalysisDisplay} from '../../renderer/components/Learn/AIAnalysisDisplay';
import {mapAnalysisPhrases} from '../../renderer/utils/analysisMap';
import {parseSentenceAnalysis} from '../../renderer/utils/parseSentenceAnalysis';

const read = (file: string) => readFileSync(file, 'utf8');
const lines = (raw: string) => raw.split(/\r?\n/).filter(line => line.trim());

// Never log a transcript, a response, or a JSON parser error containing either.
function* records(raw: string) {
  for (const [i, line] of lines(raw).entries()) {
    let data: Record<string, unknown> = {};
    try {
      data = JSON.parse(line) ?? {};
    } catch {
      // Count malformed records, including an incomplete final line, by ordinal.
    }
    const id = typeof data.id === 'string' && /^[\w.:-]{1,64}$/.test(data.id) ? data.id : 'row-' + (i + 1);
    yield {data, id};
  }
}

type Checks = Record<string, {rows: number; passed: number; problemIds: string[]}>;

function matchesLink(lang: string, fields: string[], render: boolean) {
  if (fields.length !== 4 || fields.some(s => !s.trim())) return false;
  const [source, translation, text, match] = fields;
  // A placeholder gloss forces a real quote match rather than a fallback.
  const analysis = parseSentenceAnalysis(JSON.stringify({
    translation, phrases: [{text, role: 'Diagnostic', gloss: '—', match}],
  }));
  if (analysis?.translation !== translation || analysis.phrases.length !== 1) return false;
  const [hit] = mapAnalysisPhrases(source, translation, analysis.phrases);
  if (!hit?.english || source.slice(hit.start, hit.end) !== text
    || translation.slice(hit.english.start, hit.english.end) !== match) return false;
  if (!render) return true;

  // Each synthetic pair should occupy one source button and one English
  // button. Use React's own escaping for quotes, ampersands and markup.
  const html = renderToStaticMarkup(createElement(AIAnalysisDisplay, {source, lang, analysis, isLoading: false}));
  return html.includes('>' + renderToStaticMarkup(source) + '</span>')
    && html.includes('>' + renderToStaticMarkup(translation) + '</button>');
}

function checkLink(report: Checks, lang: string, id: string, fields: string[], render = false) {
  const stats = report[lang] ??= {rows: 0, passed: 0, problemIds: []};
  stats.rows++;
  if (matchesLink(lang, fields, render)) stats.passed++;
  else stats.problemIds.push(id);
}

export function checkSentenceMapCorpus(): Checks {
  const folder = path.join(__dirname, 'sentence-map');
  const report: Checks = {};
  for (const file of readdirSync(folder).filter(f => f.endsWith('.tsv')).sort()) {
    const stem = file.slice(0, -4);
    const lang = stem.startsWith('ja-') ? 'ja' : stem;
    lines(read(path.join(folder, file))).forEach((line, i) => {
      checkLink(report, lang, stem + ':' + (i + 1), line.split('\t'));
    });
  }
  return report;
}

export function stressSentenceMap(raw: string): Checks {
  const report: Checks = {};
  for (const {data, id} of records(raw)) {
    for (const lang of ['ja', 'yue']) {
      const source = data[lang];
      const english = data.text;
      const fields = typeof source === 'string' && typeof english === 'string'
        ? [source, english, source, english] : [];
      checkLink(report, lang, id, fields, true);
    }
  }
  return report;
}

function counters() {
  return {
    rows: 0, parsed: 0, exact: 0, exactIgnoringSpacesAndPunctuation: 0,
    allPhrasesMatched: 0, fullCoverage: 0, lexicallyComplete: 0,
    sourceChars: 0, coveredChars: 0, coveragePct: 0, phrases: 0, matched: 0,
    links: 0, linkedRows: 0, quotes: 0, resolvedQuotes: 0, contrastRows: 0,
    problemIds: {} as Record<string, string[]>,
  };
}

// Count Unicode code points, excluding whitespace between buttons. Punctuation
// counts. A parse failure contributes its entire source to the denominator.
const characters = (s: string) => Array.from(s.replace(/\s/gu, '')).length;
const withoutPunctuation = (s: string) => s.replace(/[\s\p{P}]/gu, '');
const lettersAndNumbers = (s: string) => s.match(/[\p{L}\p{N}]/gu)?.length ?? 0;

export function evaluatePredictions(raw: string) {
  const report: Record<string, ReturnType<typeof counters>> = {};
  for (const {data, id} of records(raw)) {
    const lang = typeof data.lang === 'string' && /^[a-z]{2,3}(-[A-Z]{2})?$/.test(data.lang) ? data.lang : 'unknown';
    const stats = report[lang] ??= counters();
    const issue = (kind: string) => (stats.problemIds[kind] ??= []).push(id);
    const source = typeof data.source === 'string' ? data.source : '';
    const total = characters(source);
    stats.rows++;
    stats.sourceChars += total;
    if (!total || typeof data.response !== 'string') {
      issue('invalidRecord');
      continue;
    }
    const analysis = parseSentenceAnalysis(data.response);
    if (!analysis) {
      issue('parse');
      continue;
    }
    stats.parsed++;
    const {translation, phrases} = analysis;
    const mapped = mapAnalysisPhrases(source, translation, phrases);
    const excerpts = mapped.map(row => source.slice(row.start, row.end)).join('');
    const covered = characters(excerpts);
    const links = mapped.filter(row => row.english);
    stats.phrases += phrases.length;
    stats.matched += mapped.length;
    stats.coveredChars += covered;
    stats.links += links.length;
    const joined = phrases.map(p => p.text).join('');
    if (joined === source) stats.exact++;
    else issue('reproduction');
    if (phrases.length && withoutPunctuation(joined) === withoutPunctuation(source)) stats.exactIgnoringSpacesAndPunctuation++;
    if (mapped.length && mapped.length === phrases.length) stats.allPhrasesMatched++;
    else issue('source');
    if (covered === total) stats.fullCoverage++;
    else issue('coverage');
    // Spans are exact, disjoint source slices. Count rows with no uncovered
    // letters or numbers even when the model leaves punctuation in a gap.
    const lexical = lettersAndNumbers(source);
    if (lexical && lettersAndNumbers(excerpts) === lexical) stats.lexicallyComplete++;
    else if (lexical) issue('lexicalGap');
    if (links.length) stats.linkedRows++;
    else issue('noLinks');
    if (mapped.some(row => row.phrase.contrast)) stats.contrastRows++;
    if (!translation) issue('noTranslation');
    const exactLinks = links.filter(({phrase, english}) =>
      phrase.match === translation.slice(english!.start, english!.end));
    const quotes = phrases.filter(p => p.match).length;
    stats.quotes += quotes;
    stats.resolvedQuotes += exactLinks.length;
    if (exactLinks.length < quotes) issue('unresolvedQuote');
  }
  for (const row of Object.values(report)) {
    if (row.sourceChars) row.coveragePct = Number((100 * row.coveredChars / row.sourceChars).toFixed(2));
  }
  return report;
}

if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(__filename)) {
  const [mode, file] = process.argv.slice(2);
  try {
    if (mode === '--predictions' && file) {
      console.log(JSON.stringify({mode: 'Saved responses, structural counts only', languages: evaluatePredictions(read(file))}, null, 2));
    } else if (mode === '--stress' || !mode) {
      const report = mode
        ? stressSentenceMap(read(file ?? 'dist/lex-research/corpus/translations.jsonl'))
        : checkSentenceMapCorpus();
      const label = mode ? 'Synthetic whole-sentence links rendered locally' : 'One supplied diagnostic link per sentence';
      console.log(JSON.stringify({mode: label, languages: report}, null, 2));
      if (!Object.keys(report).length || Object.values(report).some(r => r.problemIds.length)) process.exitCode = 1;
    } else {
      console.error('Usage: bun scripts/eval/sentenceMap.ts [--stress [file.jsonl] | --predictions file.jsonl]');
      process.exitCode = 1;
    }
  } catch {
    console.error('Could not complete the local sentence map check. Verify the input file and format.');
    process.exitCode = 1;
  }
}
