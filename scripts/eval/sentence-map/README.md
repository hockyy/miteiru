# Sentence map checks

The five UTF-8 TSV files contain 260 original exercises. Each row has the source, an English reference, one exact source phrase and its exact English counterpart. These links are examples for testing word order and highlighting. Other translations can be equally good.

Run the checks from the project root with Bun.

```sh
bun scripts/eval/sentenceMap.ts
bun scripts/eval/sentenceMap.ts --stress path/to/translations.jsonl
bun scripts/eval/sentenceMap.ts --predictions path/to/responses.jsonl
```

- The first command checks the supplied link for every exercise. It does not call a model.
- The optional stress test expects local transcript rows with `text` (English), `ja` and `yue`. It simulates one whole-sentence link for each translation and verifies the rendered text. Keep transcript data outside this folder.
- The predictions check accepts one JSON object per line with `id`, `lang`, `source` and the model's raw `response` string. It reads saved outputs locally. A parse failure counts toward the total. Exact reproduction includes punctuation and spacing. Lexical completeness counts rows where source links cover every letter and number.
- A valid response can still have a wrong meaning, pronunciation or explanation. Review examples for idioms, names, tense and negation alongside the structural results.
