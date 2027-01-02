# Native Mandarin and Cantonese tokenization

Miteiru owns the decoder and scoring in `miteiru-tokenizer::chinese`. The decoder uses cedarwood 0.4 for its double-array trie. No dictionary, corpus, or neural model is downloaded.

## Method and research

A unigram maximum-probability word lattice and jieba's DAG maximum-probability route optimize the same objective: the sum of token log probabilities. Renaming a DAG to a lattice does not improve accuracy. The important differences here are candidate coverage, frequency calibration, OOV policy, and avoiding repeated work. Miteiru enumerates trie prefixes directly while solving the route, stores precomputed negative log probabilities, borrows token slices, and never constructs a second DAG or re-looks up each edge. The base trie, app trie, and user trie compete in one context-preserving route.

Research considered:

- [Kudo, ACL 2018, unigram language-model segmentation](https://aclanthology.org/P18-1007/): globally scored alternatives, rather than greedy longest matching. This paper concerns subwords for translation, not evidence that its training recipe is the best Chinese word segmenter.
- [jieba-rs maintainer's performance study](https://messense.me/making-jieba-rs-2-4x-faster): avoid regex, logarithms, string-keyed lookups, and unnecessary allocation in hot paths. The original evaluation used version 0.8.1, matching the app at the time.
- [PyCantonese's documented segmenter](https://docs.pycantonese.org/stable/word_segmentation.html): its current hybrid uses Cantonese-specific training data. A Mandarin HMM is not a Cantonese model. Those external dictionaries/corpora/models were **not downloaded**.
- [Lam, Lau and Lee, 2024, Multi-Tiered Cantonese Word Segmentation](https://aclanthology.org/2024.lrec-main.1047/): Cantonese has competing legitimate segmentation conventions. Miteiru's target is dictionary-look-up-able learning units, not an unsupported claim of universal linguistic word boundaries.
- [cedarwood 0.4.6](https://docs.rs/cedarwood/0.4.6/cedarwood/): a data structure only; no segmentation or language model logic comes from it.

### OOV alternatives

Jieba's BMES HMM can invent useful names, but also joins pronouns, classifiers and Cantonese particles into tokens without a dictionary entry. A lexicon-trained BMES model or character-bigram model would have no real inter-word observations: a bag of dictionary headwords is not a segmented sentence corpus. Neural/CRF/transformer segmenters need weights and training data that the app does not ship. It would be misleading to label an unvalidated pseudo-trained model "state of the art".

The constrained choice is typed OOV backoff: preserve Latin/digit words, internal hyphens/apostrophes, handles, decimals, percentages, time labels, Chinese numeral runs and contiguous whitespace. Familiar names beginning with 阿/小/老 and names preceding recognizable titles get competing hypotheses. Their priors use the shipped `nr` tags and square-root-weighted name-character counts; this is a limited heuristic, not a general trained name recognizer. Other unknown Han falls back to singletons. App dictionary candidates and saved user words resolve known unknowns in the same lattice. The public `hmm` bridge argument is retained for compatibility; it enables typed OOV and name handling, not the removed jieba HMM.

Productive numeral/classifier, A-not-A and language-specific grammatical boundaries are filtered when lexicons are built. Cantonese has its own particle and colloquial-word exceptions, rather than inheriting Mandarin aspect rules. Context-independent filters cannot resolve every sense: a valid headword can still cross the intended word boundary. The authored corpus is tuning/stress material. Only gold dev was used for gold tuning. The source was frozen as Git blob `ec628aa9bfac82910350d785d6db94c6facc3fb2` before one final held-out scoring run; no held-out error cases were inspected and no later parameter changes were made.

## Frequencies and overlays

Base probabilities come from the pack's frequencies. Repeated words take the last frequency, as before. Counts are accumulated with overflow checking; malformed frequencies/NUL words are rejected. The route minimizes the sum of negative log probabilities and breaks exact ties toward the longer edge.

Missing app headwords have no corpus counts. Their pseudo-frequency is the count just sufficient to compete with the base segmentation of that headword, with a 1.5× odds margin, capped at the observed 90th-percentile base count for the same length bucket (one, two, three-or-more characters). These are data-informed priors, not observed counts for new words. The percentile and policy margins were selected on dev. The base total stays fixed, so adding words does not silently rescale every existing edge. App-only candidates ending in productive language-specific particles or forming recognizable productive phrases are conservatively withheld. Dictionary membership can restore ambiguous aspect-ending base entries, such as lexical 超過, but also admits wrong senses such as noun 穿着 in a verbal context; that limitation is visible in the review.

Saved AI and manual words use that same base-derived competition cost with 4× and 64× odds margins respectively; manual entries win more readily. These margins encode source priority, not fabricated frequency observations. Their readings and meanings remain outside Rust. All enabled, non-suppressed user words are replaced atomically in a separate light trie; the immutable base and app tries are shared by `Arc`. Disable/removal/revision changes therefore need no base reload. Invalid updates leave the old tokenizer intact. Mandarin/Cantonese pass the whole line through this route, then exact saved-word tokens use `userDictionaryToken`; Vietnamese retains its fragmenting pre-pass.

## Corrections to the word lists

The Mandarin pack carries jieba's list from 2012. No dictionary explains 230,000 of its 584,000 entries (批作业, 铺满, 长江大桥), and it lacks words of today (微信, 淡定) and many Traditional forms (群眾, 家裡). [`revision.rs`](../native/rust/crates/miteiru-tokenizer/src/chinese/revision.rs) corrects it while the list loads, so the installed packs stay as they are:

- `data/zh-cuts.bin` names the entries that go. It holds a hash for each block of 1,024 lines, and a block whose hash differs is used as it is. Another list is therefore never cut by mistake.
- `data/zh-added.txt.gz` holds the words that come: Traditional forms with the count of their simplified form, idioms, longer compounds, and the reviewed words of [`mandarinWords.txt`](../scripts/data/mandarinWords.txt). These skip the grammar filter, since 当地 and 受不了 are words although they end in 地 and 了. A word without a known count gets the count that beats its own pieces by 1.5×, as for app headwords.

[`buildMandarinList.ts`](../scripts/data/buildMandarinList.ts) explains the choice and writes both files. To add or remove a word, edit `mandarinWords.txt`, then run

```sh
bun scripts/data/buildMandarinList.ts
cargo build --release --manifest-path native/rust/Cargo.toml -p miteiru-node
bun scripts/data/buildMandarinWords.ts
cargo build --release --manifest-path native/rust/Cargo.toml -p miteiru-node
bun scripts/eval/languageGaps.ts scores
```

The Cantonese list is small: 35,000 words, and CantoDict has 44,600 more that it cuts apart (水果, 落班, 開學). [`buildCantoneseList.ts`](../scripts/data/buildCantoneseList.ts) adds 31,900 words in the same way, and [`cantoneseWords.txt`](../scripts/data/cantoneseWords.txt) holds the reviewed ones. CantoDict also lists phrases, so a pair of characters needs the Mandarin list as a second witness, and a character that works alone in most sentences (食, 好, 有) needs a review. F1 went from 97.85 to 98.29 on dev and from 97.20 to 97.59 on test, and exact lines from 107 to 114 and from 89 to 94 of 150.

Of its longer entries, 730 that no dictionary explains (某程度, 遊戲規則) fall apart into words that have a meaning. Places and names stay.

Its counts are poor too: 死火 1, 手信 7, 法文 8. Where two words want the same character, the rarer one could win: 買手/信, 車死/火. [`weighCantoneseWords.ts`](../scripts/data/weighCantoneseWords.ts) estimates from public sentences how often each word is really used. 750 words that lost a character to a rarer one carry that count in `cantoneseWords.txt`, with the longer words that contain them, and 140 cuts a count can't decide are in `yueBoundaries.json`. Among 120,000 tokens of the Hong Kong Cantonese Corpus, those that cross the edge of one of its words went from 256 to 218. Most of the rest are another way to divide (唔/係咁). An estimate for every word of the list changed as many cuts for the worse as for the better.

For Mandarin, on the gold sets this moved F1 from 95.99 to 96.58 (Hans dev), 96.11 to 96.91 (Hans test), 96.29 to 96.87 (Hant dev) and 96.23 to 97.24 (Hant test), and exact lines from 79, 81, 79 and 77 to 87, 92, 85 and 88 of 150. Only dev lines were read while tuning. Loading the list went from 165 to 145 ms.

## Runtime headwords

Pack files and their sha256 hashes are untouched. `sys::table::chinese_headwords` reads only blocks intersecting `indexes/` through `indexes0`. It enumerates simplified and traditional keys, strips the exact referenced storage id, and deduplicates headwords. It does not parse dictionary entry JSON, load the substring index, or fill the lookup block cache. Decoded blocks are discarded one at a time. Development's JSON fallback deserializes only `words[].content` and `words[].simplified`, not character records.

Mandarin uses CC-CEDICT; Cantonese uses CantoDict. Cross-language CEDICT augmentation for Cantonese must be justified by a separate dev ablation before being enabled.

## Reproduce

`bun scripts/compareChineseTokenizer.ts <existing language-assets> <scratch output>` builds an optimized comparison binary under the required shared target directory. It reports base load time, retained/peak requested heap bytes (a counting allocator, not RSS), warm throughput, dictionary token share, Han character coverage, changed-line share, and JSONL predictions. The base and app-headword modes each run in a fresh process with the same allocator instrumentation and corpus. Prediction generation occurs outside the timed throughput loop. Repeat measurements on an idle machine before comparing small differences.

There are **500 distinct authored Mandarin sentences and 500 Cantonese sentences**, covering casual dialogue, names, numbers, computing, travel, food, punctuation and mixed Latin/emoji. Traditional Mandarin is converted with the repo's existing OpenCC dependency; Cantonese naturally rewrites many of the same scenarios. These are not 1,500 independent annotations. Fourteen existing test/fixture snippets are added to each variant, including intentionally cross-language snippets. Gold fixtures are explicitly excluded from the collector. These sentences are stress/comparison material, not a gold accuracy benchmark.

Passing the gold fixture directory as the third argument uses **dev files only**. Test predictions are generated separately after parameters are frozen and scored with the gold branch's `scripts/evalTokenizers.ts`. Do not tune from the final test report or silently update the gold.

Standalone predictions, after preparing headwords with the comparison script (use `yue` and the Cantonese paths for Cantonese):

```powershell
$env:CARGO_TARGET_DIR='C:/Users/miki/miteiru/src-tauri/target'
$assets='C:/Users/miki/miteiru/renderer/public/language-assets' # Existing local assets.
$output=Join-Path $env:TEMP 'miteiru-chinese-review'
bun scripts/compareChineseTokenizer.ts $assets $output
cargo run --release --manifest-path native/rust/Cargo.toml -p miteiru-tokenizer --example chinese_eval -- native zh "$assets/mandarin/chinese/zh.jieba.txt" "$output/zh-Hans.headwords.txt" tests/fixtures/tokenizer-eval/zh-Hans.dev.jsonl "$output/zh-Hans.native.dev.jsonl" true
bun scripts/evalTokenizers.ts --predictions "$output/zh-Hans.native.dev.jsonl" --variant zh-Hans --split dev
```

The example accepts `{id,text}` JSONL, ignores additional fields, writes `{id,tokens}` JSONL and asserts exact reconstruction. Set the headwords argument to `-` to use the base word list. The final flag enables or disables typed and name handling for out-of-vocabulary words. JS pinyin and jyutping generation preserves the resulting token surfaces.

## Evidence and review status

See [the evaluation report](chinese-tokenizer-evaluation.md), [the reviewed differences](chinese-tokenizer-review.md) and [machine-readable evidence](../tests/fixtures/chinese-tokenizer/evidence.json). The difference judgments are by the implementation agent with the candidates visible, not a blind independent judge or a human evaluation. The gold is independently annotated/adjudicated LLM data, not human-validated accuracy.

The combined change is a **draft**. Warm throughput and aggregate held-out accuracy improve, but the reviewed app-overlay sample has too many wrong-sense/productive-phrase merges to satisfy the owner's near-zero-worse acceptance rule. The sample was completed after the model freeze; it is reported without post-test tuning. Further work must use dev evidence and disclose the already-observed test aggregates.

The scratch CDP helper `scripts/chineseTokenizerCdp.mjs` connects to an already launched isolated test app. Always set `MITEIRU_USER_DATA_DIR` to a new scratch profile and `MITEIRU_MUTED=1`; use a scratch Tauri `--config` for `additionalBrowserArgs`. Keep `frontendDist` relative (`../app`): an absolute Windows drive path can be parsed as a URL. Stop only the PIDs launched for the test. Never use the real profile or an installer.
