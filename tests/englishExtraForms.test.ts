import assert from "node:assert/strict";
import {test} from "node:test";
import {extraEnglishForms} from "../scripts/data/englishExtraForms";
import {englishInflections} from "../scripts/data/englishInflections";

test("ESDB continuations merge by spelling and part of speech, with no possessives or guessed forms", () => {
  const source = [
    "35 [] 70 [moby] 85 [ukacd]: butterfly <n>",
    "50 [12dicts]: - <n>: butterfly's",
    "60 [brif]: - <n>: butterflies",
    "",
    "50 [12dicts]: A Z: fertilize <v>",
    "50 [12dicts]: B: fertilise <v>",
    "70 [moby]: B: - <v>: fertilised, fertilising, -",
    "70 [moby]: A Z: - <v>: fertilized, fertilizing, fertilizes",
    "80 [enable]: B: - <v>: -, -, fertilises",
    "",
    "70 [moby]: ad-lib <v>: ad-libbed, ad-libbing, -",
    "85 [ukacd]: - <v>: -, -, ad-libs",
    "",
    "80 [enable]: airy <aj>: airier, -",
    "80 [enable]: - <aj>: -, airiest",
    "70 [moby]: - <n>: airies",
    "",
    "70 [moby]: - <aj>: -, airiest",
  ].join("\r\n");
  assert.equal(extraEnglishForms(source, ""), [
    "butterfly,noun,butterflies",
    "fertilise,verb,fertilised,,fertilising,fertilises",
    "fertilize,verb,fertilized,,fertilizing,fertilizes",
    "ad-lib,verb,ad-libbed,,ad-libbing,",
    "airy,adj,airier,airiest",
  ].join("\n"));
});

test("skip names, dialect exclusions, qualifiers, ambiguous variants, malformed continuations and conflicts", () => {
  const source = [
    "70 [moby]: Alice <n>: Alices",
    "70 [name]: alice <n/name>: alices",
    "70 [moby]: town hall <n>: town halls",
    "70 [moby]: bass <n> {fish}: basses",
    "35 AU [extra]: aftie <n>: afties, aftie's",
    "50 [12dicts]: D: drongo <n>: drongos",
    "50 [12dicts]: A Dv: behavior <n>: behaviors",
    "85 [ukacd]: scrog <n>: scrogs",
    "80 [enable]: - <n>: scrogs",
    "70 [moby]: child <n>: child's",
    "70 [moby]: leaf <n>: (leaves | ~: leafs)",
    "80 [enable]: art <n>: arts~",
    "70 [moby]: try <v>: -, runs, tries",
    "70 [moby]: stray <v>: strayed, straying",
    "70 [moby]: fast <aj>: faster, wrongest",
    "70 [moby]: book <n>: books, words",
    "70 [moby]: travel <v>: travelled, travelling, travels",
    "80 [enable]: - <v>: traveled, traveling, travels",
    "80 [enable]: - <v>: -, -, travels",
  ].join("\n");
  assert.equal(extraEnglishForms(source, ""), "");
});

test("respect primary irregulars and invariant plurals, and let lookup verify the lemma's part of speech", () => {
  const primary = "dive,verb,dove,dived,diving,dives\nsheep,noun,sheep\nacme,noun,\nitchy,adj,,";
  const source = [
    "50 [12dicts]: dive <v>: dived, diving, dives",
    "50 [12dicts]: sheep <n>: sheeps",
    "50 [12dicts]: acme <n>: acmes",
    "50 [12dicts]: itchy <aj>: itchier, itchiest",
    "70 [moby]: aardwolf <n>: aardwolves, aardwolf's",
    "70 [moby]: adman <n>: admen, adman's, admen's",
    "70 [moby]: quantify <v>: quantified, quantifying, quantifies",
    "70 [moby]: hover <n>: hovers",
  ].join("\n");
  const extra = extraEnglishForms(source, primary);
  assert.doesNotMatch(extra, /dive,|sheep,/);
  const links = englishInflections(primary + "\n" + extra, new Map([
    ["dive", ["verb"]], ["acme", ["noun"]], ["itchy", ["adj"]], ["aardwolf", ["noun"]],
    ["adman", ["noun"]], ["quantify", ["verb"]], ["hover", ["verb"]],
  ]));
  assert.deepEqual(links.get("dove"), [{word: "dive", label: "past tense of"}]);
  assert.deepEqual(links.get("acmes"), [{word: "acme", label: "plural of"}]);
  assert.deepEqual(links.get("itchier"), [{word: "itchy", label: "comparative of"}]);
  assert.deepEqual(links.get("aardwolves"), [{word: "aardwolf", label: "plural of"}]);
  assert.deepEqual(links.get("admen"), [{word: "adman", label: "plural of"}]);
  assert.deepEqual(links.get("quantified"), [{word: "quantify", label: "past tense and past participle of"}]);
  assert.equal(links.has("hovers"), false);
});
