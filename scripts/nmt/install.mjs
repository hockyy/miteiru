// Build and install the optional native translator. Training and export are separate.
import {execFileSync} from 'node:child_process';
import {copyFileSync, existsSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, renameSync, rmSync, writeFileSync} from 'node:fs';
import {homedir} from 'node:os';
import {dirname, join, resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {parseArgs} from 'node:util';

const root = fileURLToPath(new URL('../../', import.meta.url));
const {values} = parseArgs({options: {model: {type: 'string'}, dest: {type: 'string'}}});
const build = join(root, 'dist/nmt/native-static');
const model = resolve(values.model ?? join(root, 'dist/nmt/casual-int8'));
const dest = resolve(values.dest ?? join(homedir(), '.miteiru/translation/en-ja'));
const worker = process.platform === 'win32' ? 'miteiru-translate.exe' : 'miteiru-translate';
const marker = '.miteiru-native-en-ja';
const files = ['model.bin', 'config.json', 'source.spm', 'shared_vocabulary.json', 'NOTICE.txt'];
// The two DLLs are from the previous installation format. Upgrades drop them.
const owned = new Set([marker, worker, 'model', 'licenses', 'ctranslate2.dll', 'libiomp5md.dll']);

function checkDestination() {
  if (!existsSync(dest)) return;
  const stat = lstatSync(dest);
  if (!stat.isDirectory() || stat.isSymbolicLink()) throw new Error(`Expected a directory at ${dest}`);
  const entries = readdirSync(dest);
  if (entries.length && (!entries.includes(marker) || entries.some(file => !owned.has(file)))) {
    throw new Error(`Refusing to replace an unrelated folder at ${dest}`);
  }
}

checkDestination();
for (const file of [...files, 'target.spm']) {
  if (!existsSync(join(model, file))) throw new Error(`Missing ${file} in ${model}. Export the casual model first.`);
}
if (!readFileSync(join(model, 'source.spm')).equals(readFileSync(join(model, 'target.spm')))) {
  throw new Error('This translator requires a shared FuguMT tokenizer.');
}
const cmake = (...args) => execFileSync('cmake', args, {stdio: 'inherit', windowsHide: true});
cmake('-S', join(root, 'native/translation'), '-B', build, '-DCMAKE_BUILD_TYPE=Release');
cmake('--build', build, '--config', 'Release', '--target', 'miteiru-translate', '--parallel', '6');
mkdirSync(dirname(dest), {recursive: true});
const work = mkdtempSync(join(dirname(dest), '.miteiru-nmt-'));
const stage = join(work, 'ready');
const previous = join(work, 'previous');
try {
  cmake('--install', build, '--config', 'Release', '--component', 'translator', '--prefix', stage);
  mkdirSync(join(stage, 'model'));
  for (const file of files) copyFileSync(join(model, file), join(stage, 'model', file));
  writeFileSync(join(stage, marker), '1\n');
  const answer = execFileSync(join(stage, worker), [], {
    input: '{"text":"See you tomorrow."}\n', cwd: stage, encoding: 'utf8', timeout: 15000, windowsHide: true,
  });
  if (!/[ぁ-ヿ一-鿿]/u.test(JSON.parse(answer).translation ?? '')) throw new Error('No Japanese output from the worker.');

  checkDestination();
  if (existsSync(dest)) renameSync(dest, previous);
  try {
    renameSync(stage, dest);
  } catch (error) {
    if (existsSync(previous)) renameSync(previous, dest);
    throw error;
  }
  console.log(`Installed native English to Japanese translation at ${dest}`);
} finally {
  // Keep the backup if the previous installation couldn't be restored.
  if (!existsSync(previous) || !existsSync(stage)) rmSync(work, {recursive: true, force: true});
}
