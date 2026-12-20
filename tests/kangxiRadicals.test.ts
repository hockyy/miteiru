import assert from 'node:assert/strict';
import {test} from 'node:test';
import {kangxiRadicals} from '../renderer/utils/radicals/kangxi';

test('covers the 214 Kangxi radicals in canonical order using their unified forms', () => {
  assert.equal(kangxiRadicals.length, 214);
  for (const [index, {number, character}] of kangxiRadicals.entries()) {
    assert.equal(number, index + 1);
    // The ordered Kangxi symbols U+2F00..U+2FD5 normalize to the CJKRadicals.txt base forms.
    assert.equal(character, String.fromCodePoint(0x2f00 + index).normalize('NFKC'), String(number));
  }
});

test('each entry teaches a distinct tip using one of its example characters', () => {
  const tips = new Set<string>();
  for (const {character, meaning, variants, tip, examples} of kangxiRadicals) {
    assert.match(meaning, /[a-z]/i, character);
    assert.match(tip, /[a-z]/i, character);
    assert.ok(!tips.has(tip), character);
    tips.add(tip);
    assert.ok(examples.length >= 2, character);
    assert.ok(examples.some(example => tip.includes(example)), character);
    const forms = [character, ...variants, ...examples];
    assert.equal(new Set(forms).size, forms.length, character);
    for (const form of forms) assert.match(form, /^\p{Unified_Ideograph}$/u, character);
  }
});

test('includes common positional, simplified Chinese and Japanese forms without splitting surrogate pairs', () => {
  const forms = {
    人: '亻𠆢', 刀: '刂', 心: '忄㣺', 戶: '户戸', 手: '扌', 水: '氵氺', 火: '灬', 玉: '王', 竹: '𥫗', 糸: '糹纟',
    艸: '艹', 言: '訁讠', 足: '𧾷', 車: '车', 辵: '辶', 金: '釒钅', 門: '门', 靑: '青', 食: '飠饣', 黑: '黒',
    齊: '齐斉', 齒: '齿歯', 龍: '龙竜', 龜: '龟亀',
  };
  for (const [character, expected] of Object.entries(forms)) {
    const entry = kangxiRadicals.find(item => item.character === character);
    for (const form of expected) assert.ok(entry?.variants.includes(form), character + form);
  }
});

test('distinguishes shared shapes by position and separates similar-looking components', () => {
  const entries = (form: string) => kangxiRadicals.filter(r => r.character === form || r.variants.includes(form));
  assert.deepEqual(entries('阝').map(r => r.character), ['邑', '阜']);
  const [city, hill] = entries('阝');
  assert.match(city.tip, /^[^.]*\bright\b/i);
  assert.match(hill.tip, /^[^.]*\bleft\b/i);
  assert.ok(city.examples.includes('都') && hill.examples.includes('院'));
  assert.deepEqual(entries('月').map(r => r.character), ['月', '肉']);
  const [moon, flesh] = entries('月');
  assert.ok(moon.examples.includes('期') && flesh.examples.includes('腿'));
  assert.match(flesh.tip, /flesh/i);
  assert.deepEqual(entries('礻').map(r => r.character), ['示']);
  assert.deepEqual(entries('衤').map(r => r.character), ['衣']);
});

test('keeps representative Unihan radical assignments including uncommon entries', () => {
  const examples = {
    口: '唱', 囗: '困', 土: '坐', 士: '壯', 夂: '备', 夊: '夏', 支: '攰', 日: '明', 曰: '書', 示: '神',
    衣: '衫', 釆: '釈', 長: '镹', 高: '髞', 鬯: '鬱', 黍: '黐', 黹: '黼', 鼎: '鼐', 龜: '龝', 龠: '龢',
  };
  for (const [character, example] of Object.entries(examples)) {
    const entry = kangxiRadicals.find(item => item.character === character);
    assert.ok(entry?.examples.includes(example), character + example);
  }
});
