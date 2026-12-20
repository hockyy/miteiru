import {characterRow, type RadicalData, type Region} from './data';
import {characterFamilies} from './families';
import {radicalInsights} from './insights';
import {analyzeCharacter, visibleParts, type Branch, type CharacterAnalysis} from './tree';

/** Compare displayed modern readings, independently of the historical
 * sound classification. Keep the diaeresis in ü when removing tone marks. */
export function contrastReadings(region: Region, left: string[], right: string[]) {
  if (!left[0] || !right[0]) return;
  if (region === 'ja') {
    // The full index includes rare readings. Compare the on-readings on
    // the two cards, so a secondary match cannot contradict the examples.
    const on = (value: string) => /^[ァ-ヴー]+$/u.test(value);
    const a = left.find(on);
    const b = right.find(on);
    if (a && b && a === b) return 'Shared on-reading · ' + a;
    if (a && b && left.some(value => on(value) && right.includes(value))) return 'Compare on-readings · ' + a + ' / ' + b;
    return;
  }
  const [a, b] = [left[0], right[0]];
  if (a === b) return 'Same reading here · ' + a;
  const plain = region === 'yue'
    ? (s: string) => s.replace(/[1-6]$/, '')
    : (s: string) => s.normalize('NFD').replace(/[\u0300\u0301\u0304\u030c]/g, '');
  if (plain(a) === plain(b)) return 'Same syllable, different tones · ' + a + ' / ' + b;
}

/** Use direct links only. Sharing a shape is weaker evidence than sharing
 * an attested phonetic component. The same mark can even be two radicals. */
export function compareCharacters(data: RadicalData, region: Region, a: string, b: string) {
  const first = analyzeCharacter(data, a, region, {levels: 1});
  const second = analyzeCharacter(data, b, region, {levels: 1});
  const sameIndex = !!first.radical && first.radical.number === second.radical?.number;
  const related = first.variants.includes(b) || second.variants.includes(a);
  const sound = first.soundPart?.glyph;
  const sharedSound = sound && sound === second.soundPart?.glyph ? sound : undefined;
  const common = [...new Set(first.parts.map(part => part.glyph)
    .filter(value => value && second.parts.some(part => part.glyph === value)))];
  const differentKeys = !sameIndex && first.radicalPart && second.radicalPart
    && first.radicalPart.glyph === second.radicalPart.glyph;
  // The suggestions are an invitation to explore. For example 未 suggests
  // 木 as well as 末, but its tip about the upper bar only describes 未/末.
  const lesson = [a, b, sharedSound].flatMap(key => {
    const note = key && radicalInsights[key];
    return note && (key === a || note.compare.includes(a)) && (key === b || note.compare.includes(b))
      && note.text.includes(a) && note.text.includes(b) ? [note] : [];
  })[0];

  let title = 'Compare the shapes';
  let tip = '';
  if (differentKeys) {
    title = 'One shape, two radicals';
    tip = [first, second].map(({glyph, radicalPart, radical}) =>
      'In ' + glyph + ', ' + radicalPart.glyph + ' represents ' + radical.character + ' (' + radical.meaning + ').').join(' ');
  } else if (related) {
    title = 'Related spellings';
    tip = sameIndex ? 'Both are filed under ' + first.radical.character + '. Compare the stroke counts and the parts that change.'
      : 'These spellings are linked in the index. Their dictionary radicals differ.';
  } else if (sharedSound) {
    title = 'Shared sound clue · ' + sharedSound;
    const left = first.meaningPart;
    const right = second.meaningPart;
    tip = left && right && left.glyph !== right.glyph
      ? 'Keep ' + sharedSound + ' in view. The meaning clue changes from ' + left.glyph + ' to ' + right.glyph + '.'
      : 'Compare the readings below. A shared sound clue can survive changes in pronunciation.';
  } else if (lesson?.kind === 'shape') {
    title = 'Spot the difference';
    tip = lesson.text;
  } else if (sound === b || second.soundPart?.glyph === a) {
    const base = sound === b ? b : a;
    title = 'Sound clue · ' + base;
    tip = base + ' contributes a sound clue to ' + (base === b ? a : b) + '. Its modern readings may differ.';
  } else if (sameIndex) {
    title = 'Shared radical · ' + first.radical.character;
    tip = 'Both are indexed under radical ' + first.radical.number + ' (' + first.radical.meaning + ').';
  } else if (common.length) {
    title = 'Shared shape · ' + common.join(' · ');
    tip = 'These parts look alike. That alone cannot tell us how either character developed.';
  }
  const soundTip = contrastReadings(region, first.readings, second.readings);
  const detail = lesson?.text !== tip ? lesson?.text : undefined;
  return {first, second, title, tip, sharedSound, common, related, sameIndex,
    source: lesson?.source, detail, soundTip};
}

/** Offer a small, varied set. A previous visit and deliberate comparisons
 * have priority over the much larger same-radical and same-layout lists. */
export function compareSuggestions(data: RadicalData, region: Region, current: CharacterAnalysis, nearby: string[]) {
  const {glyph, variants} = current;
  const families = characterFamilies(data, current, region);
  const familiar = data.index.familiar?.[region === 'zhHant' ? 'zh' : region];
  const examples = families.filter(group => group.kind !== 'layout').flatMap(group => group.members.slice(0, 4));
  const options = new Set([
    ...variants, ...(radicalInsights[glyph]?.compare ?? []),
    ...families.filter(group => group.kind === 'sound').flatMap(group => group.members.slice(0, 3)),
    ...nearby, ...examples.filter(value => familiar?.includes(value)), ...examples,
    ...'清情晴請',
  ]);
  return [...options].filter(value => value !== glyph && !!characterRow(data, value)).slice(0, 10);
}

/** Within a card, keep the exact occurrence, even for the two 木 in 林.
 * Across cards, only connect an unambiguous match. Anonymous subgroups
 * share the color of the top-level layer that contains them. */
export function matchingLayer(tree: Branch, selected: Branch | string | undefined) {
  if (!selected) return null;
  if (typeof selected !== 'string') {
    const own = tree.children.findIndex(part => part === selected || (!part.glyph && visibleParts(part).includes(selected)));
    if (own >= 0) return own;
  }
  const glyph = typeof selected === 'string' ? selected : selected.glyph;
  if (!glyph) return null;
  const hits = visibleParts(tree).filter(part => part.glyph === glyph);
  if (hits.length !== 1) return null;
  const index = tree.children.indexOf(hits[0]);
  return index >= 0 ? index : null;
}
