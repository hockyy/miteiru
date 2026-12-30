/** Keep the credit visible on the image, including when it is saved outside Miteiru. */
export const INFOGRAPHIC_DICTIONARY_CREDIT =
  "JMdict & KANJIDIC2 © EDRDG · adapted · CC BY-SA 4.0 · IDS Andrew West · Jyutping CanCLID";

const edrdg = {
  credit: "Electronic Dictionary Research and Development Group",
  license: "CC BY-SA 4.0",
  licenseUrl: "https://creativecommons.org/licenses/by-sa/4.0/"
};

/** The export uses selected facts and short glosses. Keep these links out of editable study text. */
export const INFOGRAPHIC_DICTIONARY_SOURCES = [
  {...edrdg, name: "JMdict", use: "Selected English word glosses by spelling, reading and part of speech",
    url: "https://www.edrdg.org/wiki/index.php/JMdict-EDICT_Dictionary_Project"},
  {...edrdg, name: "KANJIDIC2", use: "Selected meanings, kun and on readings, classical radical and tone-marked Mandarin",
    url: "https://www.edrdg.org/wiki/index.php/KANJIDIC_Project"},
  {name: "BabelStone IDS 16.0", credit: "Andrew West (魏安)", use: "Visible components from regional Japanese layouts",
    license: "Personal and commercial use permitted under section 2", url: "https://www.babelstone.co.uk/CJK/IDS_16.TXT"},
  {name: "to-jyutping 3.1.1", credit: "© 2024 Cantonese Computational Linguistics Infrastructure Development Workgroup (CanCLID)",
    use: "One standalone Cantonese reading per character", license: "BSD-2-Clause", url: "https://github.com/CanCLID/to-jyutping"},
  {name: "IPADIC", credit: "© 2000–2003 Nara Institute of Science and Technology",
    use: "Japanese tokenization and contextual readings", license: "IPADIC licence",
    url: "https://github.com/taku910/mecab/tree/master/mecab-ipadic"},
  {name: "WanaKana", credit: "© 2013 WaniKani Community Github", use: "Kana conversion",
    license: "MIT", url: "https://github.com/WaniKani/WanaKana"}
] as const;
