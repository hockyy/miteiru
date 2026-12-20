import {alternateRadicals, characterRow, description, type RadicalData, type Region} from './data';
import {isIdeograph} from './ids';
import {analyzeCharacter, matchesRadical, type CharacterAnalysis} from './tree';

export interface TreeQuestion {
  glyph: string;
  prompt: string;
  choices: string[];
  answer: string;
  reason: string;
}

export const practiceCharacters: Record<Region, string> = {
  ja: '語読話晴休清字海駅校森楽持間花部院家時場食旅新見線道聞朝親国明情洗銀働教',
  zh: '清字晴河语说请校海吃妈好明湖问部院情洗住打想休林喝忙睛江饭姐桥地红间铁',
  zhHant: '清字晴河語說請校海吃媽好明湖問部院情洗住打想休林喝忙睛江飯姐橋地紅間鐵',
  yue: '睇嘅喺唔飲諗咁嘢語清情講聽話飯說校食部院休明海晴湖問忙住打唱燈街貓們陪開',
};

const shuffle = <T,>(values: T[], random: () => number) => {
  const result = [...values];
  for (let i = result.length - 1; i > 0; i--) {
    const other = Math.floor(random() * (i + 1));
    [result[i], result[other]] = [result[other], result[i]];
  }
  return result;
};

export function practiceSet(data: RadicalData, region: Region, focus: string, random: () => number = Math.random) {
  const pool = shuffle([...new Set(practiceCharacters[region])], random);
  const result: TreeQuestion[] = [];
  const seen = new Set<string>();

  function create(analysis: CharacterAnalysis, kind: number): TreeQuestion | null {
    const {glyph, radical, alternateRadicals: other, radicalPart, soundPart, parts} = analysis;
    if (!radical || other.length || !radicalPart || parts.length < 2 || glyph === radical.character) return null;
    const identity = radicalPart.glyph === radical.character ? radical.character :
      radicalPart.glyph + ' is a form of ' + radical.character;
    const reason = identity + ' · ' + radical.meaning + ' · radical ' + radical.number + '.';
    if (kind === 0) {
      const wrong = [...'人水木言食金心女口日月目肉手土火糸邑阜'].filter(example =>
        !matchesRadical(radical, example, '') && !parts.some(part => part.glyph === example));
      return {
        glyph, prompt: 'Which dictionary radical indexes this character?',
        choices: shuffle([radical.character, ...shuffle(wrong, random).slice(0, 2)], random),
        answer: radical.character, reason,
      };
    }
    if (kind === 1 && soundPart && parts.length <= 3 &&
      parts.every(part => isIdeograph(part.glyph)) && new Set(parts.map(part => part.glyph)).size === parts.length) {
      return {
        glyph, prompt: 'Which part offers a sound clue?',
        choices: shuffle(parts.map(part => part.glyph), random), answer: soundPart.glyph,
        reason: soundPart.glyph + ' gives a sound clue. Readings can change over time.',
      };
    }
    if (kind === 2) {
      const answer = radical.examples.find(value => value !== glyph && characterRow(data, value)?.[0] === radical.number);
      if (!answer) return null;
      const wrong = pool.filter(value => value !== glyph && value !== answer &&
        characterRow(data, value)?.[0] !== radical.number && !alternateRadicals(data, value).includes(radical.number) &&
        !description(data, value, region).includes(radicalPart.glyph));
      if (wrong.length < 2) return null;
      return {
        glyph, prompt: 'Which character shares its dictionary radical?',
        choices: shuffle([answer, ...shuffle(wrong, random).slice(0, 2)], random), answer, reason,
      };
    }
    return null;
  }

  for (const kind of [0, 1, 2, 1, 0]) {
    for (const glyph of [focus, ...pool]) {
      if (!glyph || seen.has(glyph)) continue;
      const question = create(analyzeCharacter(data, glyph, region, {levels: 1}), kind);
      if (!question) continue;
      result.push(question);
      seen.add(glyph);
      break;
    }
  }
  return result;
}
