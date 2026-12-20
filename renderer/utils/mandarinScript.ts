import {mandarinPhrases, mandarinSpoken, mandarinVariants} from '../../main/dictionary/studyPacks';

// This selects the initial display of authored examples. It doesn't change
// the dictionary key, the text being studied or the user's own notes.
function spelling(word: string) {
  const entry = mandarinPhrases.get(word) ?? mandarinSpoken.get(word);
  if (entry?.traditional) return word === entry.traditional;
  if (mandarinVariants.has(word)) return true;
  // Short function words often have no supplement. Avoid ambiguous forms
  // such as 只, 后, 干 and 台 that are valid in both scripts.
  const hant = /[這麼嗎讓歡說幾對會還個點樣學現實來沒時們過當見話裡邊東聲聽簡語讀車問誰給從頭開關為體發買遊戲書長覺電認識與風請愛國]/.test(word);
  const hans = /[这吗让欢说对会还个点样学现实来没时们过当见话边东声听简语读车问谁给从头开关为体发买戏书长觉电认识与风请爱国]/.test(word);
  return hant === hans ? undefined : hant;
}

export function exampleLanguage(lang: string, term: string, line: readonly {origin: string}[] = []) {
  if (lang !== 'zh-CN' || !term) return lang;
  const own = spelling(term);
  if (own !== undefined) return own ? 'zh-Hant' : lang;
  // With a shared headword like 直播 use an unambiguous surrounding
  // subtitle. A related lookup may no longer belong to that line.
  if (!line.some(token => token.origin === term)) return lang;
  let traditional = false;
  for (const token of line) {
    const form = spelling(token.origin);
    if (form === false) return lang;
    if (form) traditional = true;
  }
  return traditional ? 'zh-Hant' : lang;
}
