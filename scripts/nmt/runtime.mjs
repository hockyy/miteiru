// Validate only files from this allowlist, never paths supplied by metadata.
import {createHash} from 'node:crypto';
import {existsSync, readFileSync} from 'node:fs';
import {join} from 'node:path';

export function profile(lang) {
  switch (lang) {
    case 'ja': return {pair: 'en-ja', title: 'English → Japanese', args: []};
    case 'yue': return {pair: 'en-yue', title: 'English → Cantonese', args: ['--yue']};
    case 'zh-CN': return {pair: 'en-zh', title: 'English → Mandarin', args: ['--zh-CN']};
    default: throw new Error('Unknown offline translation language ' + lang);
  }
}

export function readModel(folder, lang) {
  const files = ['model.bin', 'config.json', 'source.spm', 'shared_vocabulary.json'];
  if (lang !== 'ja') files.push('target.spm');
  function get(file) {
    const data = readFileSync(join(folder, file));
    if (!data.length) throw new Error('Empty translator file ' + file);
    return data;
  }
  const entries = new Map(files.map(file => [file, get(file)]));
  const notice = get('NOTICE.txt');
  entries.set('NOTICE.txt', notice);
  if (lang === 'yue' && (notice.includes('Tatoeba.tsv') || existsSync(join(folder, 'Tatoeba.tsv')))) {
    entries.set('Tatoeba.tsv', get('Tatoeba.tsv'));
  }
  // Revision 1 of the published Japanese pack predates weight metadata.
  if (lang === 'ja' && !existsSync(join(folder, 'weights.json'))) return {entries, metadata: {}};
  const bytes = get('weights.json');
  const info = JSON.parse(bytes.toString('utf8'));
  const digest = value => typeof value === 'string' && /^[a-f0-9]{64}$/.test(value);
  const step = info.epoch ? 'e' + info.epoch : 'base';
  const prefix = info.round ? 'r' + info.round + '-' + step : step;
  if (info.schemaVersion !== 1 || info.source !== 'en' || info.target !== lang
      || info.format !== 'CTranslate2' || info.quantization !== 'int8'
      || ![info.epoch, info.round].every(n => Number.isSafeInteger(n) && n >= 0)
      || !digest(info.checkpointSha256) || !digest(info.modelSha256)
      || (info.parentCheckpointSha256 !== null && !digest(info.parentCheckpointSha256))
      || (info.round && (!info.epoch || !info.parentCheckpointSha256))
      || !info.upstream?.repo || !/^[a-f0-9]{40}$/.test(info.upstream.revision)
      || info.modelSha256 !== info.files?.['model.bin'] || info.version !== prefix + '-' + info.modelSha256.slice(0, 8)) {
    throw new Error('Invalid weight metadata for ' + lang);
  }
  for (const file of files) {
    if (info.files[file] !== createHash('sha256').update(entries.get(file)).digest('hex')) {
      throw new Error('Weight metadata mismatch for ' + file);
    }
  }
  entries.set('weights.json', bytes);
  return {entries, metadata: {version: info.version, modelSha256: info.modelSha256}};
}
