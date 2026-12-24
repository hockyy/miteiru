# Data format: MTRPACK2

Miteiru ships big read-only data (stroke-order SVGs and the four dictionaries, see [#139](https://github.com/hockyy/miteiru/issues/139)) in one container format, `MTRPACK2`: a **sorted key-value table** in zstd blocks. A reader asks for one key (or a range of keys) and reads one block of the file, so nothing is unpacked or imported first, and the installer holds a few files instead of thousands. Adding a dataset is described in [ADDING_DATA.md](ADDING_DATA.md).

The code:

| What | Where |
| --- | --- |
| Reader (`openTable`, `get`, `scan`) | `main/helpers/dataTable.ts` |
| Writer (`writeTable`) | `scripts/data/writeTable.ts` |
| Codecs (`text`, `mmah-svg-1`) | `main/helpers/dataCodecs.ts` |
| Stroke tables build | `scripts/data/buildStrokePacks.ts`, run by `scripts/compressLanguageAssets.js` while staging |
| Dictionary tables build | `scripts/data/buildDictionaryTables.ts`, run by the same script |
| Native reader (dictionaries) | `src-tauri/src/sys/table.rs` (commands `table_open`, `table_close`, `table_get_many`, `table_values`), `openReadOnlyTable` in `renderer/platform/backend/shims/level.ts` |
| Language packs build | `scripts/data/buildLanguagePacks.ts` (`bun run build:language-packs`) |
| Language packs in the app | `src-tauri/src/sys/langpack.rs` (commands `langpack_status`, `langpack_install`, `langpack_install_file`, `langpack_cancel`, `langpack_remove`), `main/handler/languages/registry.ts` |
| Inspect a table | `scripts/data/inspectTable.ts` |
| zstd in the app | `src-tauri/src/sys/zstd.rs` (command `zstd_decompress`), `renderer/platform/backend/shims/zlib.ts` |

## File layout

All integers are little-endian.

| Bytes | Content |
| --- | --- |
| 0-7 | ASCII `MTRPACK2` |
| 8-11 | `H`, the header length in bytes (u32) |
| 12 to 12+`H` | the header: UTF-8 JSON |
| from 12+`H` | the data section: the blocks, one after the other |

Block offsets in the header count from the start of the data section (byte 12+`H`).

## Header

```json
{
  "format": 2,
  "dataset": "han-character-core/hanzi",
  "schemaCategory": "hanzi-strokes",
  "schemaVersion": 1,
  "version": "1.0.0",
  "codec": "mmah-svg-1",
  "compression": "zstd",
  "source": {"name": "Make Me a Hanzi", "url": "https://github.com/skishore/makemeahanzi", "license": "Arphic Public License and LGPL"},
  "entries": 9574,
  "blocks": [["00041.svg", 0, 61234, 52], ["0004e.svg", 61234, 60871, 49]]
}
```

- `format`: the container version, `2`. A reader refuses any other.
- `dataset`: an id for what the table holds, by convention `<plugin>/<name>`.
- `schemaCategory` and `schemaVersion` identify the [record schema](#schema-compatibility) that a reader must understand.
- `version`: the version of the data, free text. It records which source release was packed.
- `codec`: how a value turns into what the app reads (below).
- `compression`: `zstd`, the only one so far.
- `source`: where the data comes from: its `name`, `url` and `license`. Credits for the app are taken from here.
- `entries`: the number of entries. It must equal the sum of the block entry counts.
- `blocks`: one `[first key, offset, compressed length, entry count]` per block, in key order. The first key is the key of the block's first entry (JSON text, so keys must be valid UTF-8).

## Schema compatibility

Each category has its own positive integer version. The [schema registry](../native/rust/crates/miteiru-langdata/src/table-schemas.json)
maps each dataset to its category and the version this build understands. The
writer and both readers use that file. For example, a change to the layout
of study notes can move `study-notes` to v2 while `spoken` stays at v1.

| Dataset or pack | Category |
| --- | --- |
| `language-pack/notes-ja`, `language-pack/notes-yue`, `language-pack/notes-zh` | `study-notes` |
| `language-pack/spoken` | `spoken` |
| `language-pack/notes-en` and its inner `english/definitions` | `english-dictionary` and `english-definitions` respectively |
| Japanese, Mandarin, Cantonese, Vietnamese and Hanzi archives | Each has its own pack ID as its category |
| Japanese word and character tables | `jmdict` and `kanjidic` |
| Mandarin and Cantonese word tables | `chinese-dictionary` |
| Kanji and Hanzi stroke tables | `kanji-strokes` and `hanzi-strokes` |
| Windows translation archives for all three targets | `translation-runtime` |

### Reader contract

1. Select a supported dataset and codec for the requested operation. An
   archive with ID `notes-ja` must contain dataset `language-pack/notes-ja`.
   Two languages can share a schema without being interchangeable.
2. Read the category and version from the individual catalog row and again
   from the archive header. For each missing category, infer it from the
   dataset. Only a missing version defaults to 1. Reject explicit nulls,
   strings in the version field, booleans, fractions and unsupported values.
   A supplied category must match the registered category for that dataset.
   Generic tools treat unregistered tables as a separate v1 namespace named
   after the dataset. Applications should only decode datasets they recognize.
3. Require agreement with the supported version in **both** locations.
   Verify file size and SHA-256. Check each nested table against its own
   dataset, codec and schema before promoting the staged installation.
   Unsupported metadata must leave the last compatible copy active.
4. Store the validated category and version in the install marker. On restart,
   skip incompatible installs when selecting or pruning local versions.

The desktop catalog and study catalog keep `format: 1`. The table container
keeps `format: 2` and the `MTRPACK2` magic. The header's `version`, study
`revision`, archive checksum and model metadata have independent meanings.
Changing a gloss, adding an example or retraining weights normally changes
content only. Reinterpreting a key or changing a required field's type
requires a new schema version for that category and a compatible decoder.

The first explicit headers change archive bytes once. Never replace a
published digest or reissue an existing study revision. Clients predating
these checks ignore extra header fields, so incompatible study data must
also use a new release channel and filename generation. Keep
`study-packs-v1` compatible with v1 clients.

## Entries and order

An entry is a (key, value) pair. Keys are unique and sorted by their **UTF-8 bytes** (`Buffer.compare` order), not by JavaScript string order: the two differ for characters outside the Basic Multilingual Plane against high BMP characters (U+FFFF sorts after U+1F600 as a JS string, before it as bytes). Byte order is also SQLite's `BINARY` collation, which today's key-value store (`src-tauri/src/sys/kv.rs`) uses, so a table iterates in the order the dictionary code already expects.

Values are bytes; what they mean is up to the codec.

## Blocks

A block holds consecutive entries, about 128 KB of raw data (`blockBytes` in `writeTable`; a block closes once it reaches that size, so it is a little over). Each block is one zstd frame, written at level 19. Decompressed, a block is a repeated

```
[u32 key length][key bytes][u32 value length][value bytes]
```

with the keys ascending. Compression across many entries is where the savings come from: one stroke SVG is too small to compress well alone, 50 of them are not.

## Reading

```ts
import {get, scan} from "main/helpers/dataTable";

const value = await get(path, "065e5.svg");           // Buffer | null
const rows = await scan(path, {prefix: "raw/words/", limit: 20}); // [key, Buffer][], in key order
```

- `openTable(path)` parses and validates the header once per path and caches it; a failed open is not cached, so a later call tries again.
- A lookup binary-searches the blocks' first keys, reads that block with one ranged read (`fs.promises.open` and `handle.read`, which in the app is the worker's fs shim and the Rust command `fs_read_range`), decompresses it with `zlib.zstdDecompress`, and keeps about 8 decoded blocks per process (LRU). Concurrent readers of one block share the read.
- `scan({gte, lt, prefix, limit})` returns the entries in key order, reading the blocks it needs.
- `get` and `scan` return copies; the cache is never exposed.
- A corrupt table (bad magic, header, block bounds, a block that does not decompress or has the wrong entry count) rejects with a clear message. A missing file rejects with the `ENOENT` error of `open`, so callers can fall back, as `readStrokeSvg` does to loose files in development.

### zstd in the app

The app runs this code in a worker whose `node:zlib` is a shim over the browser's `DecompressionStream`, which has no zstd. The shim's `zstdDecompress(data, callback)` (same callback shape as `gunzip`) sends the compressed bytes to the Rust command `zstd_decompress` as a raw IPC body, like `kv_batch`, and gets the bytes back as a raw response. The Rust side (`src-tauri/src/sys/zstd.rs`) uses the `zstd` crate and refuses an output over 64 MiB, so a corrupt block cannot fill memory. A new Rust command is registered in `src-tauri/build.rs`, `src-tauri/permissions/app-commands.toml`, `src-tauri/permissions/autogenerated/` and `src-tauri/src/lib.rs`.

Tests and build scripts use Bun's implementation of `node:zlib` for zstd compression and decompression.

## Writing

```ts
import {writeTable} from "../scripts/data/writeTable";

writeTable("out/set.pack", {dataset, version, codec: "text", source}, entries /* [key, Buffer][] */);
```

`writeTable` sorts by key bytes, rejects duplicate keys and keys that are not valid UTF-8, packs the blocks, compresses each with `zlib.zstdCompressSync` at level 19, and writes the file. It fills in `format`, `compression`, `entries` and `blocks`. Run TypeScript build scripts directly with `bun scripts/data/<script>.ts`.

## Dictionary tables

JMdict, KANJIDIC, CC-CEDICT and CantoDict ship as tables with the `text` codec, beside where their JSON would be: `japanese/dict/jmdict.pack`, `japanese/dict/kanjidic.pack`, `mandarin/chinese/chinese.pack`, `cantonese/cantonese/cantodict.pack`. The keys are the ones the dictionaries' import has always written into the store, so every lookup returns what it returned from SQLite:

| Dictionary | Keys |
| --- | --- |
| JMdict | `raw/words/<id>` (word JSON), `indexes/kana/<text>-<id>` and `indexes/kanji/<text>-<id>` (value: the id), `raw/tags`, `raw/dictRevisions`, `raw/dictDate`, `raw/version` |
| KANJIDIC | `raw/characters/<literal>` (character JSON), `raw/dictDate`, `raw/version` |
| CC-CEDICT, CantoDict | `raw/words/<id>`, `raw/char/<id>` (entry JSON), `indexes/<form>-<id>` and `partial/<substring>-<id>` (value: the word id), `indexchar/<content>-<id>` (value: the character id), `raw/version` |
| all | `raw/miteiruDictionaryFormat` = `1`: a table without it is broken and refused |

Each dictionary module exports its import definition (`jmdictImport`, `kanjidicImport`, `chineseImport` in `main/dictionary/`), whose `writeEntries(raw, writer)` is the single definition of the keys. Development and the tests run it against a `level` store; the build runs it with a collecting writer, adds the metadata and the format marker, and writes the table with blocks of 256 KB (`blockBytes: 262144`: JMdict is 13.95 MB at 256 KB against 14.45 at 128 KB; a shared zstd dictionary gained only 1 to 4% and is not used). The header's `dataset` is `japanese/jmdict`, `japanese/kanjidic`, `mandarin/cc-cedict` or `cantonese/cantodict`, its `version` the file's version and date, and `source` its credit. The build then reads every entry back through the JS reader and fails on any difference.

`openDictionary` (`main/dictionary/levelDictionary.ts`) looks for the table first (the import path with `.json` replaced by `.pack`). With a table there is no import and no SQLite copy; without one (development, tests) the JSON is imported as before, rebuilding from an empty store. Opening a table also deletes the dictionary's old caches (the 7.x LevelDB folder at its store path, and `<store>.sqlite3` with `-wal` and `-shm`), never any other store.

### The native reader

Glossing a subtitle file asks for every distinct word in it, each needing several prefix scans and record fetches, so a worker-side reader (one IPC call and one decompression per block) would be far too slow. `src-tauri/src/sys/table.rs` serves a query in one call:

| Command | |
| --- | --- |
| `table_open(path) -> handle` | parses and validates the header and block index once; refcounted per path |
| `table_close(handle)` | drops one reference; the last closes the file |
| `table_get_many(handle, keys) -> (string or null)[]` | values in the order of the keys, null for a missing key |
| `table_values(handle, gte, lt, limit) -> string[]` | values (no keys) of the keys in `[gte, lt)` in key order; a `limit` below 0 means all, 0 none |

It validates what the JS reader does (magic, header, block bounds and order, entry counts, order inside each block) and reads blocks with positional reads (`seek_read` on Windows, `read_at` elsewhere), so concurrent queries never contend on a file position. Blocks are decompressed with the `zstd` crate into one LRU shared by all tables, with a budget of about 32 MB of decoded data. `table_get_many` groups its keys by block, so each block is read once per call. The worker side is `openReadOnlyTable(path)` in `renderer/platform/backend/shims/level.ts`, whose `get`, `getMany`, `values({gte, lt, limit}).all()` and `close` return what `Level` returns. In Bun (tests, build) `levelDictionary.ts` wraps `main/helpers/dataTable.ts` instead.

Both readers are tested against one committed table, `tests/fixtures/dictionary-fixture.pack` (written by `writeTable`; its entries are in `tests/helpers/dictionaryFixture.ts`), so they cannot drift apart.

## Codecs

A codec has an `id`, `encode(text) -> Buffer` for the build and `decode(Buffer) -> text` for the app. The table header names it; `codecFor(id)` finds it. The build checks `decode(encode(text)) === text` for every file.

### `text`

The value is the file's UTF-8 text. KanjiVG uses it: its files are already minified.

### `mmah-svg-1`

Make Me a Hanzi's stroke SVGs are one generator's output, so only what differs between characters is stored and decode rebuilds the exact text from a template. Per stroke the file has an outline path (twice: as a `fill="lightgray"` path and inside a `<clipPath>`), a median path with `stroke-dasharray`, and a CSS `@keyframes` block plus `#make-me-a-hanzi-animation-N` block with a few numbers. The template, in `main/helpers/dataCodecs.ts`, is the fixed grid and style header, one animation block per stroke, one lightgray outline per stroke, one clip block per stroke, and the closing tags.

A value is:

- byte 0 `0x01` (structured), then one line per stroke, tab-separated, trailing empty fields left out: outline, median, dasharray, dashoffset, percentage, duration, delay. Each is the text the file writes.
- byte 0 `0x00` (fallback), then the original file's text, for a file whose exact text the template does not reproduce.

The generator computes the numbers from the median's length, and a field that equals what its rule gives is left empty. Over all 9,574 characters (112,617 strokes) the rules hold for every dasharray (`"L 2L"`), dashoffset (`L + 128`), percentage (`round(100 * dashoffset / (dashoffset + 307.2))`) and delay (previous delay plus previous duration), and for all but 18 durations (`(5 * dashoffset + 1536) / 6144`, float rounding); those 18 are stored as written. Nothing is rounded or recomputed beyond what the encoder has compared with the file. If a file does not round-trip at all, it is stored with the fallback form; the build reports how many (0 today).

## Compressed asset files (.zst)

Language assets that are not tables are single files the app reads whole. A packaged build stores each one as `<name>.zst` (zstd level 19, 128 MB window, long-distance matching) beside where the plain file would be, and the plain and `.gz` copies are not shipped. Development keeps the sources as downloaded (plain, or `.gz` for IPADIC), so nothing is compressed there.

| Asset | Download | Shipped |
| --- | --- | --- |
| IPADIC `japanese/dict/*.dat` (12 files) | 20.5 MB gzipped | 12.3 MB |
| `mandarin/chinese/zh.jieba.txt` | 2.95 MB gzipped | 2.36 MB |
| `cantonese/cantonese/yue.jieba.txt` | 0.21 MB gzipped | 0.19 MB |
| `vietnamese/vietnamese/vnedict.txt` | 2.09 MB plain | 0.59 MB |
| `han-character-core/wanikani/kanji.json`, `radical.json` | plain | compressed |

Files the renderer fetches by URL (pitch accents, grammar) stay plain, since the page cannot decode zstd.

How they are read, always from the plain path, taking the first that exists of the plain file, `<path>.zst`, `<path>.gz`:

- The Japanese and Chinese tokenizers and the dictionary importer use `miteiru_langdata::asset::read_asset`. It reads and decompresses IPADIC and the Chinese word lists directly in Rust, with a 128 MiB limit per compressed asset.
- **JS**: `readAsset`, `readTextAsset` and `assetExists` in `main/helpers/assetFiles.ts`, decompressing with `zlib.zstdDecompress` (in the app, the shim's call to Rust). `readJsonFile` and the Vietnamese loader go through `readTextAsset`.

To add one: read it through one of those readers (never `fs.readFile` of the plain path), add its directory and name to `TARGETS` in `scripts/compressLanguageAssets.js`, and make sure `assetExists` is what finds it (a file that is only `.zst` has no plain path to `access`). `renderer/platform/smokeTest.ts` loads every language, so a packaged build fails its smoke test if a `.zst` path breaks.

## Language packs

The standard installer includes `language-packs.json`, the spoken dictionary and the renderer's offline study assets. The app downloads the core dictionaries from the matching GitHub release the first time each language is used. `bun run tauri:build:full` also bundles the core dictionaries. Both builds offer separate optional [study notes](STUDY_PACKS.md).

### Core packs

A core pack is an MTRPACK2 table with codec `file`. Each key is a file's path under `language-assets/` with `/` separators (`japanese/dict/jmdict.pack`). The value holds the file's bytes. The files are already compressed, so a pack uses zstd level 3 and blocks of about 1 MB. Larger files each occupy a separate block. The header's `dataset` is `language-pack/<id>`. Each table inside carries its own licence. The `version` is the first 12 hex digits of a SHA-256 over the sorted list of (key, SHA-256 of value). This keeps unchanged core packs byte-identical across app versions.

| Pack (file `Miteiru-language-<id>.mtrpack`) | Holds | Serves | Size |
| --- | --- | --- | --- |
| `japanese` | `japanese/**` except `pitch/` and `grammar/`, `han-character-core/kanji.pack`, `wanikani/**`, its `asset-manifest.json` | `japanese-kuromoji` | 30.2 MiB |
| `hanzi` | `han-character-core/hanzi.pack`, its `asset-manifest.json` | `mandarin-jieba`, `cantonese-jieba` | 10.9 MiB |
| `mandarin` | `mandarin/**` | `mandarin-jieba` | 12.7 MiB |
| `cantonese` | `cantonese/**` | `cantonese-jieba` | 8.1 MiB |
| `vietnamese` | `vietnamese/**` | `vietnamese` | 0.6 MiB |

Japanese pitch accents and the grammar catalogue stay in the app: the page fetches them from its own export. `main/language/studyData.ts` reads the pitch accents too, for the language tools (from disk under `renderer/public` in a checkout, else from the page's own origin), with the HSK levels and the Japanese JLPT levels and word frequencies in `study-data/`. A language needs every pack that serves it: Mandarin needs `mandarin` and `hanzi`.

`PACKS` and `EXCLUDED` in `scripts/data/buildLanguagePacks.ts` list what each pack takes. The build fails when a staged file is in no pack and not excluded, so new data cannot be left out without anyone noticing (`.DS_Store` is skipped). `bun run build:language-packs` stages and compresses `renderer/public/language-assets` in a temporary folder the way `stageTauriResources.mjs` does, and writes the packs and the manifest to `dist/language-packs/`. The release workflow does this in its own `language-packs` job, uploads new or changed files and the complete manifest, and hands the full folder to the build jobs.

### English dictionary

The [English pack builder](../scripts/data/buildEnglishPack.ts) combines WordNet
3.1, supplemental entries from Webster’s 1913 dictionary, edited notes and
verified word forms. See the [source notices](../main/dictionary/english-notes/NOTICE.txt).
Run `bun run build:english-pack` for this pack alone. The first run downloads
the pinned W1913, LemmInflect and English Speller Database data to
`dist/dictionary-sources`. The builder checks all three hashes on every run.

`Miteiru-language-notes-en.mtrpack` is a file pack with dataset
`language-pack/notes-en`. It holds the source notices and a compressed
`notes-en/dictionary.mtrpack` table. Each lowercase key maps to a JSON record
with meanings, optional usage guidance and links to forms. Inflections can
refer to a base word for its meanings. The renderer reads matching blocks
through the native table reader. The pack has no required language plugin
and `terms` counts all indexed spellings, including inflections.

### Study packs

The [study builder](../scripts/data/buildStudyPacks.ts) adds four MTRPACK2
tables to a normal language pack build. Each uses dataset
`language-pack/<id>` and version `v1-r<N>`, where N is a positive integer
that advances independently for each ID. The compressed file limit is
10,000,000 bytes per pack.

| ID | Codec | Keys and values |
| --- | --- | --- |
| `spoken` | `file` | One key `spoken/data.json` with UTF-8 JSON including format, ID, revision and the language tables |
| `notes-ja`, `notes-yue`, `notes-zh` | `text` | A term maps directly to a UTF-8 JSON lesson. The target block size and maximum individual value size are both 32 KiB. |

Study packs have empty `plugins` and `languages` arrays. The manifest
adds `revision` and `terms`. For `spoken`, the latter counts definitions
and phrases across the language tables. For notes it counts headwords.
The renderer loads the [character data](RADICAL_DATA.md) and Japanese
grammar catalogue from the app export independently of these tables.

### The manifest

The release workflow checks older public desktop releases for identical pack
names, byte counts and hashes. For each match, it adds a `releaseTag` to that
pack's row. The app substitutes this tag for the version in `baseUrl`. A
local mirror set with `MITEIRU_LANGUAGE_PACK_URL` serves all packs directly.
The app never needs to query GitHub for the location of a reused pack.

`language-packs.json` is bundled into each installer (`MITEIRU_LANGUAGE_PACKS_DIR=<folder>` makes `stageTauriResources.mjs` copy it from the build's output; without it the script builds the packs itself):

```json
{
  "format": 1,
  "appVersion": "8.0.0",
  "baseUrl": "https://github.com/hockyy/miteiru/releases/download/v8.0.0/",
  "packs": [{"id": "vietnamese", "title": "Vietnamese", "file": "Miteiru-language-vietnamese.mtrpack",
             "schemaCategory": "vietnamese", "schemaVersion": 1,
             "bytes": 618226, "sha256": "…", "plugins": ["vietnamese"], "languages": ["vietnamese"]}]
}
```

`plugins` are the `language-assets/` folders the pack fills, `languages` the language plugin IDs it serves, `bytes` and `sha256` the file's size and digest. `baseUrl` comes from the version and repository in `package.json`. A build without the file has no packs to offer. In this case `langpack_status` reports `manifestFound: false` and every language counts as available. A core pack is `bundled` when every folder in `plugins` has an `asset-manifest.json` in the resources. The spoken pack uses a separately verified file beside the manifest.

An explicit [study update check](STUDY_PACKS.md#prepare-a-data-only-update)
can offer a newer compatible revision and its digest for the current
session. Ordinary dictionary requests stay on the app manifest.

### Install, verify, remove

Packs install under the app's local data folder (`$MITEIRU_USER_DATA_DIR/language-packs` when that is set), never the roaming one and never the install folder:

```
<root>/<id>-<sha12>-<unix seconds>/language-assets/...    one pack's files
<root>/<id>-<sha12>-<unix seconds>/pack.json              {id, sha256, bytes, version, installedAt}, written last
<root>/.downloads/<file>.part                             a download in progress
<root>/.partial-<id>-<nanos>/                             an unpacking in progress
```

A download follows redirects and fails with `ENETWORK` if the connection takes over 20 seconds or no data arrives for 60 seconds. The installer hashes the download as it writes it. It rejects excess bytes immediately with `ESIZE`. A different final size or SHA-256 produces `ESIZE` or `ECHECKSUM`.

For a core pack the installer checks the header (format 2, codec `file`, dataset `language-pack/<id>` and declared entry count) before unpacking. Each key must be a nonempty relative path of at most 512 bytes with `/` separators. Backslashes, colons and empty, `.` or `..` segments are invalid. The installer writes into `.partial-…` and renames it into place only after writing `pack.json`. A local file selected through `langpack_install_file` also has to match a recognized digest. A Miteiru pack of another version produces `EVERSION` and the message identifies it. An unrecognized file produces `EBADPACK`.

For a core pack the newest valid install is `installed` when its SHA-256 matches the manifest, else `outdated`. The language keeps working until the new pack is downloaded. The backend worker reads language data from the bundled `language-assets` folder first, then from each installed or outdated pack's, asking again at every language load (`setLanguageAssetRoots` in `registry.ts`). A candidate counts when its plain, `.zst` or `.gz` form exists, or the table that replaces it (`x.json` or a folder `x` becomes `x.pack`).

Study packs stay compressed in `language-assets/<id>/data.mtrpack` in the install directory. The [native installer](../src-tauri/src/sys/langpack/study.rs) verifies the staged copy, validates the header, revision and records, and then activates it. Note keys never become file paths. The highest valid revision wins. For `spoken`, only downloaded revisions newer than the bundled copy take priority. The first read after startup or a file change checks the digest. Subsequent term lookups can read just the indexed block. The [character word index](../src-tauri/src/sys/langpack/study/examples.rs) scans the spellings lazily once per active region and digest.

`langpack_remove` deletes `pack.json` first so the pack stops counting at once, then tries to delete the folder. A table still open on Windows can block that. Startup cleanup removes incomplete downloads, partial installs and folders without valid markers. It retains the newest install per core pack and up to two distinct verified downloaded revisions per study pack. Restoring a previous study revision drops the active downloaded copy.

### Environment

- Set `MITEIRU_LANGUAGE_PACK_URL` to override the app manifest's `baseUrl` during testing. A trailing `/` is added. Standalone study revisions use the official data release URL.
- Set `MITEIRU_SMOKE_LANGUAGE_PACKS` to the folder of packs for the smoke test. With a local `MITEIRU_LANGUAGE_PACK_URL`, the test downloads Vietnamese and Mandarin notes, installs the remaining missing packs from files and checks both `installed` and `bundled` states. It then exercises the languages, spoken dictionary, notes and Japanese grammar. The release workflow serves `dist/language-packs` on `127.0.0.1:8765` for this.

## Inspecting a table

```
bun scripts/data/inspectTable.ts src-tauri/resources/language-assets/han-character-core/hanzi.pack
bun scripts/data/inspectTable.ts src-tauri/resources/language-assets/han-character-core/hanzi.pack 26085.svg
```

The first form prints the header summary (dataset, version, codec, source, entry and block counts); with a key it also prints that entry's decoded value. `bun scripts/stageTauriResources.mjs` creates the packaged tables.

## Versioning rules

- Bump `format` for a change to the container (layout, header meaning, block layout) that an old reader would misread. Readers refuse formats they do not know.
- Bump the codec id (`mmah-svg-1` to `mmah-svg-2`) for a change that old values would not decode under. Keep the old codec in `dataCodecs.ts` only while shipped tables use it; unreleased formats can simply be replaced.
- `version` in the header is the data's own version and changes with the data, not the format.
- Bump only the affected [category schema](#schema-compatibility) for incompatible keys or record layouts.

## Sizes

Dictionaries are larger than the gzipped JSON they replace by a few MB each (JMdict 9.59 MB gzipped, about 14 MB as a table), in exchange for no import, no 250 to 310 MB SQLite copy in the profile and no first-load wait.

Staged on Windows, from the full language assets: `kanji.pack` 3.59 MiB (was 6.83 as per-file gzip) and `hanzi.pack` 10.93 MiB (was 24.38). The staged resources hold a few dozen files instead of 21,315.
