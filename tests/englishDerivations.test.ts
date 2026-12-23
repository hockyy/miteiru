import assert from 'node:assert/strict';
import {test} from 'node:test';
import {englishDerivations} from '../scripts/data/englishDerivations';

function lexicon(words: Record<string, string>) {
  const dictionary = new Map<string, string[]>();
  for (const [pos, line] of Object.entries(words)) {
    for (const word of line.split(' ')) dictionary.set(word, [...dictionary.get(word) ?? [], pos]);
  }
  return dictionary;
}

test('families link direct steps both ways, including a stem that takes two affixes', () => {
  const dictionary = lexicon({
    adj: 'happy unhappy helpful unhelpful careful careless',
    noun: 'help care happiness unhappiness teacher',
    adv: 'happily',
    verb: 'teach',
  });
  const families = englishDerivations(dictionary, new Map());
  assert.deepEqual(families.get('happy'), [
    {word: 'unhappy', label: 'prefix un-'},
    {word: 'happily', label: 'suffix -ly'},
    {word: 'happiness', label: 'suffix -ness'},
  ]);
  assert.deepEqual(families.get('helpful'), [
    {word: 'help', label: 'without -ful'},
    {word: 'unhelpful', label: 'prefix un-'},
  ]);
  assert.deepEqual(families.get('careless'), [{word: 'care', label: 'without -less'}]);
  assert.deepEqual(families.get('teach'), [{word: 'teacher', label: 'suffix -er'}]);
  assert.deepEqual(families.get('unhappy')[0], {word: 'happy', label: 'without un-'});
  assert.deepEqual(families.get('unhappiness'), [
    {word: 'unhappy', label: 'without -ness'},
    {word: 'happiness', label: 'without un-'},
  ]);
  assert.deepEqual(families, englishDerivations(new Map([...dictionary].reverse()), new Map()));
  for (const [base, links] of families) {
    assert.equal(new Set(links.map(link => link.word)).size, links.length);
    for (const {word} of links) assert.ok(families.get(word)?.some(item => item.word === base));
  }
});

test('handles common spelling changes and reviewed prefixes even when the dictionary has no pointers', () => {
  const dictionary = lexicon({
    verb: 'write rewrite run create',
    noun: 'writer runner creation beauty possibility science scientist strength',
    adj: 'beautiful possible impossible strong regular irregular',
    adv: 'possibly',
  });
  const families = englishDerivations(dictionary, new Map());
  for (const [base, word, label] of [
    ['write', 'rewrite', 'prefix re-'], ['write', 'writer', 'suffix -er'], ['run', 'runner', 'suffix -er'],
    ['create', 'creation', 'suffix -ion'], ['beauty', 'beautiful', 'suffix -ful'], ['possible', 'possibly', 'suffix -ly'],
    ['possible', 'possibility', 'suffix -ity'], ['possible', 'impossible', 'prefix im-'],
    ['regular', 'irregular', 'prefix ir-'], ['science', 'scientist', 'suffix -ist'], ['strong', 'strength', 'suffix -th'],
  ]) assert.ok(families.get(base)?.some(item => item.word === word && item.label === label), word);
});

test('ambiguous affixes need a matching lexical pointer and a real headword', () => {
  const dictionary = lexicon({noun: 'baker photocopier dealer', verb: 'photocopy deal'});
  const relations = new Map([['photocopier', new Set(['photocopy'])], ['baker', new Set(['bake'])]]);
  const families = englishDerivations(dictionary, relations);
  assert.equal(families.size, 2);
  assert.deepEqual(families.get('photocopy'), [{word: 'photocopier', label: 'suffix -er'}]);
  assert.deepEqual(families.get('photocopier'), [{word: 'photocopy', label: 'without -er'}]);
});

test('lookalikes, rare senses, comparisons and verb or noun inflections do not become derivations', () => {
  const dictionary = lexicon({
    noun: 'uncle cle butter corner corn business universe verse release lease letter better under longer cats cat',
    verb: 'butt lease let bet long walks walking walked walk cover discover',
    adj: 'busy pretty tty big bigger biggest long longer',
  });
  const relations = new Map([
    ['butter', new Set(['butt'])], ['letter', new Set(['let'])], ['longer', new Set(['long'])],
    ['walk', new Set(['walking', 'walked', 'walks'])], ['cat', new Set(['cats'])],
  ]);
  assert.equal(englishDerivations(dictionary, relations).size, 0);
});
