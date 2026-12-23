import assert from "node:assert/strict";
import {test} from "node:test";
import {englishInflections} from "../scripts/data/englishInflections";

function links(csv: string, dictionary: Record<string, string[]>) {
  const result = englishInflections(csv, new Map(Object.entries(dictionary)));
  for (const [word, targets] of result) {
    assert.equal(new Set(targets.map(target => target.word)).size, targets.length, word);
    for (const target of targets) {
      assert.notEqual(word, target.word);
      const inverse = target.label.endsWith(" of") ? target.label.slice(0, -3) : target.label + " of";
      assert.ok(result.get(target.word)?.some(other => other.word === word && other.label === inverse), word);
    }
  }
  return (term: string) => Object.fromEntries((result.get(term) ?? []).map(({word, label}) => [word, label]));
}

test("verbs link in both directions and distinguish tense from participles", () => {
  const forms = links([
    "go,verb,went,gone,going,goes",
    "bring,verb,brought,brought,bringing,brings",
    "study,verb,studied,,studying,studies",
    "run,verb,ran,ran,running,runs",
    "get,verb,got,got/gotten,getting,gets",
  ].join("\r\n"), {go: ["verb"], bring: ["verb"], study: ["verb"], run: ["verb"], get: ["verb"]});
  assert.deepEqual(forms("go"), {
    went: "past tense", gone: "past participle", going: "present participle", goes: "third-person singular",
  });
  assert.deepEqual(forms("went"), {go: "past tense of"});
  assert.deepEqual(forms("brought"), {bring: "past tense and past participle of"});
  assert.deepEqual(forms("studied"), {study: "past tense and past participle of"});
  assert.deepEqual(forms("running"), {run: "present participle of"});
  assert.deepEqual(forms("ran"), {run: "past tense of"});
  assert.deepEqual(forms("gotten"), {get: "past participle of"});
  assert.deepEqual(forms("got"), {get: "past tense and past participle of"});
});

test("unchanged verb tenses have labels without clickable loops", () => {
  const unchanged = new Map<string, string>();
  const result = englishInflections([
    "read,verb,read,read,reading,reads",
    "cut,verb,cut,cut,cutting,cuts",
    "beat,verb,beat,beaten,beating,beats",
    "run,verb,ran,ran,running,runs",
    "sheep,noun,sheep",
  ].join("\n"), new Map([["read", ["verb"]], ["cut", ["verb"]], ["beat", ["verb"]], ["run", ["verb"]], ["sheep", ["noun"]]]),
  (lemma, tenses) => { unchanged.set(lemma, tenses); });
  assert.deepEqual(Object.fromEntries(unchanged), {
    read: "past tense and past participle", cut: "past tense and past participle",
    beat: "past tense", run: "past participle",
  });
  for (const [word, forms] of result) assert.ok(!forms.some(form => form.word === word));
});

test("auxiliaries, irregular plurals and comparisons missing from the source", () => {
  const forms = links("person,noun,persons/person\nchild,noun,children", {
    be: ["verb"], have: ["verb"], do: ["verb"], can: ["verb"], person: ["noun"], child: ["noun"],
    many: ["adj"], little: ["adv"], ox: ["noun"],
  });
  assert.deepEqual(forms("be"), {
    am: "first-person singular", are: "second-person or plural present", is: "third-person singular",
    was: "past tense", were: "past tense", being: "present participle", been: "past participle",
  });
  assert.deepEqual(forms("had"), {have: "past tense and past participle of"});
  assert.deepEqual(forms("does"), {do: "third-person singular of"});
  assert.deepEqual(forms("done"), {do: "past participle of"});
  assert.deepEqual(forms("could"), {can: "past tense of"});
  assert.deepEqual(forms("children"), {child: "plural of"});
  assert.deepEqual(forms("person"), {people: "plural", persons: "plural"});
  assert.deepEqual(forms("oxen"), {ox: "plural of"});
  assert.deepEqual(forms("more"), {many: "comparative of"});
  assert.deepEqual(forms("least"), {little: "superlative of"});
});

test("keep alternate spellings, homographs and distinct meanings of a shared form", () => {
  const forms = links([
    "travel,verb,traveled/travelled,,traveling/travelling,travels",
    "learn,verb,learned/learnt,learnt,learning,learns",
    "index,noun,indexes/indices",
    "study,noun,studies/study",
    "study,verb,studied,,studying,studies",
    "life,noun,lives/life",
    "live,verb,lived,,living,lives",
    "good,adj,better,best",
    "well,adj,better,best",
    "well,adv,better,best",
    "fast,adj,faster,fastest",
    "fast,adv,faster,fastest",
  ].join("\n"), {
    travel: ["verb"], learn: ["verb"], index: ["noun"], study: ["noun", "verb"], life: ["noun"],
    live: ["verb"], good: ["adj"], well: ["adj", "adv"], fast: ["adj", "adv"],
  });
  assert.deepEqual(forms("traveled"), forms("travelled"));
  assert.deepEqual(forms("travelling"), {travel: "present participle of"});
  assert.deepEqual(forms("learned"), {learn: "past tense and past participle of"});
  assert.deepEqual(forms("learnt"), forms("learned"));
  assert.deepEqual(forms("index"), {indexes: "plural", indices: "plural"});
  assert.deepEqual(forms("studies"), {study: "plural and third-person singular of"});
  assert.deepEqual(forms("lives"), {life: "plural of", live: "third-person singular of"});
  assert.deepEqual(forms("better"), {good: "comparative of", well: "comparative of"});
  assert.deepEqual(forms("fast"), {faster: "comparative", fastest: "superlative"});
});

test("exclude names, noise, self-links and inflections without a corresponding dictionary sense", () => {
  const forms = links([
    "Aaron,noun,Aarons",
    "cyclops,noun,Cyclopes/cyclopses/cyclopes",
    "read,verb,read,read,reading,reads",
    "re-read,verb,reread/re-read,reread/re-read,rereading/re-reading,rereads/re-reads",
    "reread,verb,reread/re-read,reread/re-read,rereading/re-reading,rereads/re-reads",
    "sheep,noun,sheep",
    "information,noun,informations/information",
    "beautiful,adj,,",
    "fast,adj,faster,fastest",
    "abstract,verb,abstracted,,abstracting,abstracts",
    "unrelated,noun,some words/42/oops!",
    "broken,verb,malformed",
  ].join("\n"), {
    Aaron: ["noun"], cyclops: ["noun"], read: ["verb"], "re-read": ["verb"], reread: ["verb"],
    sheep: ["noun"], information: ["noun"], beautiful: ["adj"], abstract: ["adj"], unrelated: ["noun"],
    broken: ["verb"], quincunx: ["noun"],
  });
  assert.deepEqual(forms("cyclops"), {cyclopses: "plural", cyclopes: "plural"});
  assert.deepEqual(forms("read"), {reading: "present participle", reads: "third-person singular"});
  assert.equal(forms("reread")["re-read"], undefined);
  for (const key of ["Aaron", "Aarons", "Cyclopes", "sheep", "information", "beautiful", "fast", "faster",
    "abstract", "unrelated", "broken", "quincunx"]) assert.deepEqual(forms(key), {}, key);
});
