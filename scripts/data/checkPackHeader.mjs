import {checkTableSchema} from '../../main/helpers/tableSchema.mjs';

/** Match the release row and the actual archive before staging any installer or upload. */
export function checkPackHeader(pack, bytes) {
  const dataset = 'language-pack/' + pack.id;
  const expected = checkTableSchema(dataset, pack);
  const codec = expected.schemaCategory === 'study-notes' ? 'text' : 'file';
  const bad = () => new Error('Invalid pack header for ' + pack.id);
  if (bytes.length < 12 || bytes.toString('latin1', 0, 8) !== 'MTRPACK2') throw bad();
  const end = 12 + bytes.readUInt32LE(8);
  if (end > bytes.length) throw bad();
  const header = JSON.parse(bytes.toString('utf8', 12, end));
  if (header?.format !== 2 || header.dataset !== dataset || header.codec !== codec || header.compression !== 'zstd') throw bad();
  checkTableSchema(dataset, header);
}
