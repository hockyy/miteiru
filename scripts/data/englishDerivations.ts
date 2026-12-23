type Link = {word: string; label: string};

// WordNet often omits transparent compounds, especially verbs with re-. For
// ambiguous affixes, allow only linked senses or a reviewed, common base.
const examples: Record<string, string> = {
  'un-': 'do employment fold lock pack rest tie wrap zip',
  're-': 'build check consider count create design do fill heat learn make open paint play print read start think use visit write',
  'pre-': 'cook heat order pay plan record school view',
  'dis-': 'agree appear connect honest like loyal obey organized trust',
  'in-': 'active complete correct direct formal visible',
  'il-': 'legal literate logical',
  'im-': 'balance patient perfect polite possible practical',
  'ir-': 'regular relevant responsible reversible',
  'over-': 'charge cook eat estimate flow heat load pay react sleep think use work',
  'under-': 'charge cook estimate pay rate value',
  'anti-': 'bacterial social virus war',
  'inter-': 'act connect national',
  'sub-': 'group title zero',
  '-er': 'bake build dance drive farm learn paint read run sing speak swim teach work write',
  '-or': 'act create direct invent visit',
  '-ment': 'achieve agree develop encourage enjoy improve move pay',
  '-able': 'accept believe change comfort count drink enjoy love read teach understand use wash',
  '-hood': 'brother child father mother neighbor neighbour sister',
  '-ful': 'care help hope play use',
  '-less': 'care help hope use',
  '-ish': 'child fool self',
  '-ship': 'friend leader member partner',
  '-ity': 'able active creative possible real responsible',
  '-ation': 'form inform organize',
  '-ion': 'act collect communicate connect create educate protect select translate',
  '-ist': 'art piano science',
  '-ous': 'danger fame mystery nerve',
  '-en': 'bright dark deep short soft weak wide',
  '-y': 'cloud dirt fun noise rain snow sun wind',
  '-ive': 'act create decide impress protect',
  '-dom': 'free king',
  '-th': 'deep long strong warm wide',
  '-ism': 'capital ideal real social',
  '-ize': 'modern real',
  '-ise': 'modern real',
};

const prefixes = ['un', 'non', 're', 'pre', 'dis', 'mis', 'in', 'im', 'il', 'ir', 'over', 'under', 'anti', 'inter', 'sub', 'de', 'co'];
const suffixes = ['ness', 'ly', 'ful', 'less', 'er', 'or', 'able', 'ible', 'ment', 'hood', 'ship', 'ity', 'ation',
  'ion', 'ist', 'ism', 'ous', 'ive', 'al', 'ic', 'ish', 'age', 'dom', 'ize', 'ise', 'ify', 'en', 'th', 'y'];
const irregular = new Map([
  ['scientist', 'science'], ['pianist', 'piano'], ['decisive', 'decide'],
  ['strength', 'strong'], ['length', 'long'], ['depth', 'deep'], ['width', 'wide'],
]);

// Recover the spelling of the base. Every candidate still needs dictionary evidence.
function stems(stem: string, suffix: string) {
  const bases = [stem];
  if (stem.endsWith('i')) bases.push(stem.slice(0, -1) + 'y');
  if (/^[aeiouy]/.test(suffix)) {
    bases.push(stem + 'e');
    if (/([bdgmnprt])\1$/.test(stem)) bases.push(stem.slice(0, -1));
  }
  if (suffix === 'ly' && stem.endsWith('b')) bases.push(stem + 'le'); // possible → possibly
  if (suffix === 'ity' && stem.endsWith('bil')) bases.push(stem.slice(0, -2) + 'le');
  const special = irregular.get(stem + suffix);
  if (special) bases.push(special);
  return bases;
}

/** Direct, reversible word-building steps only. Tenses, plurals and comparisons are handled separately. */
export function englishDerivations(
  dictionary: ReadonlyMap<string, readonly string[]>,
  relations: ReadonlyMap<string, ReadonlySet<string>>,
): Map<string, Link[]> {
  const families = new Map<string, Link[]>();
  function add(from: string, word: string, label: string) {
    const row = families.get(from) ?? [];
    row.push({word, label});
    families.set(from, row);
  }
  for (const [word, parts] of dictionary) {
    // Some rare dictionary senses give misleading splits in ordinary speech.
    if (/^(armor|better|business|butter|corner|error|flower|grateful|letter|mistake|only|pretty|release|sewer|tower|uncle|under|universe)$/.test(word)) continue;
    const link = (base: string, affix: string) => {
      const source = dictionary.get(base);
      if (!source || base.length < 2) return false;
      const both = (pos: string) => source.includes(pos) && parts.includes(pos);
      const productive = ((affix === 'un-' || affix === 'non-') &&
        (both('adj') || (both('noun') && base.endsWith('ness')) || (both('adv') && base.endsWith('ly')))) ||
        (affix === 'mis-' && both('verb')) ||
        (affix === '-ness' && source.includes('adj') && parts.includes('noun')) ||
        (affix === '-ly' && source.includes('adj') && parts.includes('adv')) ||
        ((affix === '-ful' || affix === '-less') && source.includes('noun') && parts.includes('adj'));
      const reviewed = examples[affix]?.split(' ').includes(base);
      if (!productive && !reviewed && !relations.get(word)?.has(base) && !relations.get(base)?.has(word)) return false;
      if ((affix === '-er' || affix === '-or') && !parts.includes('noun')) return false;
      if (affix === '-er' && source.includes('adj') && !reviewed) return false;
      add(base, word, (affix.startsWith('-') ? 'suffix ' : 'prefix ') + affix);
      add(word, base, 'without ' + affix);
      return true;
    };
    for (const prefix of prefixes) {
      if (word.startsWith(prefix) && link(word.slice(prefix.length).replace(/^-/, ''), prefix + '-')) break;
    }
    for (const suffix of suffixes) {
      if (!word.endsWith(suffix)) continue;
      if (stems(word.slice(0, -suffix.length), suffix).some(base => link(base, '-' + suffix))) break;
    }
  }
  // Lead with the shorter base, then common prefixes and suffixes. Keep the
  // same order in every build regardless of the input files' insertion order.
  const rank = ({label}: Link) => label.startsWith('without ') ? 0 : label.startsWith('prefix ') ? 1 :
    /-(ly|ness|ful|less|able|er|ment)$/.test(label) ? 2 : 3;
  for (const row of families.values()) {
    row.sort((a, b) => rank(a) - rank(b) || a.word.length - b.word.length || (a.word === b.word ? 0 : a.word < b.word ? -1 : 1));
  }
  return families;
}
