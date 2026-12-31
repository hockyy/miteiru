import {infographicSchema} from '../../main/infographic/model';
import {isRecord} from '../../main/infographic/validationJson';
import {characterRow, loadRadicals, type RadicalData} from './radicals/data';
import {isIdeograph} from './radicals/ids';
import {analyzeCharacter} from './radicals/tree';

export async function sheetRadicals(glyphs: string, load = loadRadicals) {
  if (!glyphs) return;
  const common = await load().catch(() => undefined);
  if (!common) return;
  const missing = Array.from(glyphs).find(glyph => isIdeograph(glyph) && !characterRow(common, glyph));
  return missing ? load(missing).catch(() => common) : common;
}

/** Only offer complete, attested Japanese forms. The radical can be the whole
 * kanji, even when its visual decomposition contains no copy of that radical. */
export function sheetTree(data: RadicalData | undefined, row: unknown) {
  if (!data || !isRecord(row) || typeof row.text !== 'string' || !isIdeograph(row.text)) return;
  const analysis = analyzeCharacter(data, row.text, 'ja', {levels: 1, splitRadical: true});
  const {radical, parts} = analysis;
  const fields: {radical?: string; components?: string[]} = {};
  if (radical) fields.radical = radical.character;
  const max = infographicSchema.properties.characters.items.properties.components.maxItems;
  if (parts.length >= 2 && parts.length <= max && parts.every(part => part.glyph && part.glyph !== row.text)) {
    fields.components = parts.map(part => part.glyph!);
  }
  if (!fields.radical && !fields.components) return;
  // Don't hide malformed values that the form asks the learner to repair separately.
  const changes = Object.entries(fields).filter(([key, value]) => {
    const prior = row[key];
    if (prior === undefined) return true;
    if (key === 'radical') return typeof prior === 'string' && prior !== value;
    return Array.isArray(prior) && prior.every(part => typeof part === 'string')
      && (prior.length !== value.length || prior.some((part, index) => part !== value[index]));
  });
  return {analysis, fields, changes};
}
