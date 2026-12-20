import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  buildAnkiCardsForGrammarEntry,
  collectGrammarAnkiCards,
  getGrammarDeckName,
  hasGrammarAnkiContent,
} from '../renderer/components/Meaning/grammarAnkiExport';
import { JpGrammarEntry } from '../renderer/types/jpGrammar';

const sampleEntry: JpGrammarEntry = {
  id: 'N5-3',
  level: 'N5',
  index: 3,
  form: 'だけ',
  reading: 'dake',
  meaning: 'only; just',
};

const sampleNotes = {
  'N5-3': {
    usageNote: 'Follows nouns.',
    funFact: 'Very common.',
    examples: [{ sentence: 'これだけ。', meaning: 'Only this.' }],
    relatedGrammar: ['のみ'],
    updatedAt: 1,
  },
};

describe('grammarAnkiExport', () => {
  it('detects exportable grammar note content', () => {
    assert.equal(hasGrammarAnkiContent(null), false);
    assert.equal(hasGrammarAnkiContent({ examples: [], usageNote: '', funFact: '', relatedGrammar: [], updatedAt: 0 }), false);
    assert.equal(hasGrammarAnkiContent(sampleNotes['N5-3']), true);
  });

  it('exports explicitly saved lines without exposing them on the front or injecting HTML', () => {
    const note = {
      examples: [], usageNote: '', funFact: '', relatedGrammar: [], updatedAt: 0,
      lines: [{sentence: 'これだけでいい。', meaning: '<b>Just this.</b>', start: 2, end: 4}],
    };
    const [card] = collectGrammarAnkiCards([sampleEntry], {'N5-3': note}, 'ja');
    assert.ok(card);
    assert.doesNotMatch(card.front, /これだけ|Just this/);
    assert.match(card.back, /これだけでいい。/);
    assert.match(card.back, /&lt;b&gt;Just this/);
    assert.doesNotMatch(card.back, /<b>Just this/);
  });

  it('uses Grammar deck name', () => {
    assert.equal(getGrammarDeckName('ja'), 'Miteiru::Japanese::Grammar');
  });

  it('builds one Japanese-to-English card per grammar point', () => {
    const cards = buildAnkiCardsForGrammarEntry(sampleEntry, sampleNotes['N5-3'], 'ja');
    assert.equal(cards.length, 1);
    assert.equal(cards[0].deckName, 'Miteiru::Japanese::Grammar');
    assert.match(cards[0].front, /だけ/);
    assert.match(cards[0].back, /only; just/);
    assert.doesNotMatch(cards[0].front, /only; just/);
  });

  it('collects cards only for grammar ids with AI notes in catalog', () => {
    const cards = collectGrammarAnkiCards([sampleEntry], {
      ...sampleNotes,
      'N5-99': { examples: [], usageNote: '', funFact: '', relatedGrammar: [], updatedAt: 0 },
      'N4-1': sampleNotes['N5-3'],
    }, 'ja');

    assert.equal(cards.length, 1);
  });
});
