import type {MeaningContentState} from './MeaningBox/types';

/** Use the shown spelling's own kana to distinguish Japanese homographs on either side of a card. */
export function spokenWord(lang: string, written: string, entries: MeaningContentState[], index: number): string {
  if (lang !== 'ja' || entries.length < 2) return written;
  const readings = entries.map(entry => entry.single.find(form => form.text === written)?.reading?.trim());
  const selected = readings[index];
  return selected && readings.some(reading => reading && reading !== selected) ? selected : written;
}
