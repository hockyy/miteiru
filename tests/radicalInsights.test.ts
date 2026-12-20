import assert from 'node:assert/strict';
import fs from 'node:fs';
import {fileURLToPath} from 'node:url';
import {test} from 'node:test';
import {radicalInsights, type RadicalInsight} from '../renderer/utils/radicals/insights';

const VALID_KINDS = new Set<RadicalInsight['kind']>(['history', 'shape', 'sound']);
const ALLOWED_HOSTS = new Set([
  'humanum.arts.cuhk.edu.hk',
  'www.shuowen.org',
  'www.unicode.org',
]);

function isSingleHan(value: string): boolean {
  return Array.from(value).length === 1 && /^\p{Unified_Ideograph}$/u.test(value);
}

function uppercaseHexCodePoint(character: string): string {
  return character.codePointAt(0)!.toString(16).toUpperCase().padStart(4, '0');
}

test('radicalInsights covers at least 50 single Han characters with valid shape and balanced kinds', () => {
  const entries = Object.entries(radicalInsights);
  assert.ok(entries.length >= 50, `expected at least 50 entries, got ${entries.length}`);

  const kindCounts: Record<RadicalInsight['kind'], number> = {history: 0, shape: 0, sound: 0};

  for (const [character, entry] of entries) {
    assert.ok(isSingleHan(character), `key ${JSON.stringify(character)} must be a single Han ideograph`);
    assert.deepEqual(
      Object.keys(entry).sort(),
      ['compare', 'kind', 'source', 'text'],
      `entry ${character} must have exact RadicalInsight fields`,
    );
    assert.ok(VALID_KINDS.has(entry.kind), `entry ${character} has invalid kind ${String(entry.kind)}`);
    kindCounts[entry.kind]++;

    assert.equal(typeof entry.text, 'string');
    assert.equal(entry.text, entry.text.trim(), `entry ${character} text must be trimmed`);
    assert.ok(!/[\r\n]/.test(entry.text), `entry ${character} text must be single-line`);
    assert.ok(!/<\/?[a-z][^>]*>/i.test(entry.text), `entry ${character} text must not contain HTML`);
    assert.ok(!/\b(?:TODO|TBD|FIXME)\b/i.test(entry.text), `entry ${character} text must not contain placeholders`);
    assert.ok(
      entry.text.length >= 60 && entry.text.length <= 320,
      `entry ${character} text length (${entry.text.length}) should stay concise and informative`,
    );
  }

  for (const kind of VALID_KINDS) {
    assert.ok(kindCounts[kind] >= 15, `expected at least 15 ${kind} insights, got ${kindCounts[kind]}`);
  }
});

test('radicalInsights declares no duplicate keys in source', () => {
  const sourcePath = fileURLToPath(new URL('../renderer/utils/radicals/insights.ts', import.meta.url));
  const sourceText = fs.readFileSync(sourcePath, 'utf8');
  const declaredKeys = [...sourceText.matchAll(/^\s+'([^']+)':\s+insight\(/gm)].map((match) => match[1]);
  assert.equal(
    declaredKeys.length,
    Object.keys(radicalInsights).length,
    'every insight entry should be accounted for in source key check',
  );
  assert.equal(
    new Set(declaredKeys).size,
    declaredKeys.length,
    'insights.ts must not contain duplicate character keys',
  );
});

test('every insight uses a safe, character-specific https URL from maintained scholarly resources', () => {
  const entries = Object.entries(radicalInsights);
  const seenUrls = new Set<string>();

  for (const [character, entry] of entries) {
    assert.equal(typeof entry.source, 'string');
    assert.equal(entry.source, entry.source.trim(), `source for ${character} must be trimmed`);
    assert.ok(!/[\s\u0000-\u001f\u007f]/.test(entry.source), `source for ${character} contains unsafe whitespace/control chars`);

    const parsed = new URL(entry.source);
    assert.equal(parsed.protocol, 'https:', `source for ${character} must use https`);
    assert.equal(parsed.username, '', `source for ${character} must not embed credentials`);
    assert.equal(parsed.password, '', `source for ${character} must not embed credentials`);
    assert.equal(parsed.hash, '', `source for ${character} should not rely on fragments`);
    assert.ok(ALLOWED_HOSTS.has(parsed.hostname), `unexpected source host ${parsed.hostname} for ${character}`);

    if (parsed.hostname === 'humanum.arts.cuhk.edu.hk') {
      assert.equal(parsed.pathname, '/Lexis/lexi-mf/search.php');
      assert.equal(
        parsed.searchParams.get('word'),
        character,
        `CUHK URL word param must match key ${character}`,
      );
    } else if (parsed.hostname === 'www.shuowen.org') {
      assert.match(
        parsed.pathname,
        /^\/view\/[1-9]\d*$/,
        `Shuowen.org URL for ${character} must link to an exact /view/<id> entry`,
      );
      assert.equal(parsed.search, '', `Shuowen.org URL for ${character} should not carry query params`);
    } else if (parsed.hostname === 'www.unicode.org') {
      assert.equal(parsed.pathname, '/cgi-bin/GetUnihanData.pl');
      assert.equal(
        parsed.searchParams.get('codepoint'),
        uppercaseHexCodePoint(character),
        `Unihan URL codepoint must match key ${character}`,
      );
    }

    assert.ok(!seenUrls.has(entry.source), `duplicate source URL ${entry.source} for ${character}`);
    seenUrls.add(entry.source);
  }
});

test('insights provide distinct examples, distinct prose, and multi-script regional coverage', () => {
  const entries = Object.entries(radicalInsights);
  const seenTexts = new Set<string>();
  const allCompareChars = new Set<string>();

  for (const [character, entry] of entries) {
    assert.ok(!seenTexts.has(entry.text), `duplicate teaching text on ${character}`);
    seenTexts.add(entry.text);

    assert.ok(Array.isArray(entry.compare), `compare for ${character} must be an array`);
    assert.ok(
      entry.compare.length >= 2 && entry.compare.length <= 4,
      `compare for ${character} should have 2-4 characters, got ${entry.compare.length}`,
    );

    const localCompare = new Set<string>();
    for (const item of entry.compare) {
      assert.ok(isSingleHan(item), `compare item ${JSON.stringify(item)} in ${character} must be a single Han ideograph`);
      assert.notEqual(item, character, `compare for ${character} must not repeat its own key`);
      assert.ok(!localCompare.has(item), `compare for ${character} contains duplicate ${item}`);
      localCompare.add(item);
      allCompareChars.add(item);
    }
  }

  assert.ok(allCompareChars.size >= 100, `expected broad distinct compare vocabulary, got ${allCompareChars.size}`);

  // Representative coverage across Traditional Mandarin, Simplified Mandarin, HK Cantonese, Japanese kanji,
  // and key graphical contrasts (including left vs right 阝).
  const expectedByRegion = {
    traditional: ['陽', '補', '聞', '聽', '賣', '門'],
    simplified: ['决', '广', '厂', '从', '听', '汉', '气', '书'],
    cantonese: ['冇', '睇', '靚', '搵', '嘅', '嚟', '嘢', '唔', '啲', '喺'],
    japanese: ['働', '畑', '峠', '込', '駅', '鉄', '読', '桜', '仏', '体', '医'],
    contrasts: ['陽', '都', '肝', '冷', '神', '補', '未', '末', '己', '已', '辨'],
  };

  for (const [group, characters] of Object.entries(expectedByRegion)) {
    for (const ch of characters) {
      assert.ok(Object.hasOwn(radicalInsights, ch), `expected ${group} example ${ch} in radicalInsights`);
    }
  }
});
