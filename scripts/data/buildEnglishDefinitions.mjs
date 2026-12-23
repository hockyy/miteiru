// Produce local, per-letter English lookups. WordNet's index lists senses in
// frequency order within each part of speech. The data file itself does not.
import {mkdirSync, readFileSync, writeFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {join} from 'node:path';

const source = fileURLToPath(new URL('../../node_modules/wordnet-db/dict/', import.meta.url));
const output = process.argv[2] ?? fileURLToPath(new URL('../../renderer/public/wordnet/', import.meta.url));
const letters = new Map();
const read = name => readFileSync(join(source, name), 'utf8').split(/\r?\n/);
const license = read('data.noun').filter(line => /^ +\d+ /.test(line))
  .map(line => line.replace(/^ +\d+ /, '').trimEnd()).join('\n');
if (!license.includes('WordNet 3.1 Copyright')) throw new Error('Missing WordNet notice');

for (const pos of ['noun', 'verb', 'adj', 'adv']) {
  const senses = new Map();
  for (const line of read('data.' + pos)) {
    if (!/^\d/.test(line)) continue;
    const [definition, example] = line.slice(line.indexOf('|') + 1).trim().split(/; "/, 2);
    senses.set(line.slice(0, 8), example
      ? [pos, definition, example.split('"')[0]]
      : [pos, definition]);
  }
  for (const line of read('index.' + pos)) {
    if (!/^[a-z]/.test(line)) continue;
    const [key, , count, , ...fields] = line.trim().split(/\s+/);
    if (!/^[a-z]+(?:['-][a-z]+)*$/.test(key)) continue;
    const letter = key[0];
    if (!letters.has(letter)) letters.set(letter, Object.create(null));
    const entries = letters.get(letter);
    const entry = entries[key] ??= [];
    for (const offset of fields.slice(-Number(count)).slice(0, 2)) {
      const sense = senses.get(offset);
      if (!sense) throw new Error('Missing WordNet sense for ' + key);
      entry.push(sense);
    }
  }
}

mkdirSync(output, {recursive: true});
let total = 0;
for (const [letter, entries] of letters) {
  total += Object.keys(entries).length;
  writeFileSync(join(output, letter + '.json'), JSON.stringify({license, entries}));
}
console.log('[english] Indexed', total, 'WordNet headwords');
