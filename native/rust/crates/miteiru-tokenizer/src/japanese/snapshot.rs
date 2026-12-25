//! A Japanese tokenizer in one file. Loading a language pack unpacks 100 MB of dictionary files and
//! JMdict; this holds the tables that come out of it, and opening it reads only a few pages.

use super::dictionary::{Dictionary, Sizes, Tables};
use super::lemmas::Lemmas;
use super::Tokenizer;
use crate::image::{self, u32_at, Image, Kind};
use std::fs::File;
use std::path::Path;

/// Raise the version for any change to the tables, to what they mean, or to `lemmas::hash`.
const KIND: Kind = Kind {
    name: *b"JPTK",
    version: 2,
};

impl Tokenizer {
    /// Writes the dictionary and its lemmas to `path`, for [`Tokenizer::open_snapshot`] here or on
    /// another machine. The file is replaced whole or not at all, and the same dictionaries always
    /// give the same bytes.
    ///
    /// App and user words are not part of it: set them after opening.
    pub fn write_snapshot(&self, path: &Path) -> Result<(), String> {
        if !self.app.words.is_empty() || !self.user.words.is_empty() {
            return Err("A tokenizer snapshot cannot hold app or user words".into());
        }
        let merged;
        let mut lemmas = &self.lemmas;
        if lemmas.has_added() {
            merged = lemmas.merged()?;
            lemmas = &merged;
        }
        let Sizes {
            right_count,
            default_category,
            wide,
        } = self.dictionary.sizes();
        let (left, right) = self.noun_context;
        let numbers: Vec<u8> = [
            right_count as u32,
            default_category as u32,
            u32::from(wide),
            u32::from(left),
            u32::from(right),
            self.adjective_template.unwrap_or(u32::MAX),
            lemmas.homes() as u32,
        ]
        .into_iter()
        .flat_map(u32::to_le_bytes)
        .collect();
        let dictionary = self.dictionary.tables().list();
        let mut tables: Vec<(&[u8; 4], &[u8])> = vec![(b"nums", &numbers)];
        tables.extend(dictionary.iter().map(|(name, table)| (*name, &table[..])));
        tables.push((b"lidx", lemmas.groups()));
        tables.push((b"lemm", lemmas.records()));
        image::write(path, KIND, &tables)
    }

    /// Opens a snapshot by mapping it, without reading its tables: pages come in as text needs them,
    /// and take none of the process's own memory. The tokenizer works like the one that wrote it,
    /// and takes app words, user words and lemmas as usual.
    ///
    /// Only the file's header and small tables are checked. Damage elsewhere can give wrong words
    /// but never a panic; [`Tokenizer::verify_snapshot`] finds it.
    ///
    /// # Safety
    ///
    /// Nothing may write to or truncate the file while the tokenizer is alive. Renaming another file
    /// over it is fine.
    pub unsafe fn open_snapshot(path: &Path) -> Result<Self, String> {
        // SAFETY: the caller promises what `map` asks for.
        Self::from_image(&unsafe { Image::map(path, KIND) }?)
    }

    /// Like [`Tokenizer::open_snapshot`], for a file the caller has already opened and protected.
    /// It may be closed afterwards.
    ///
    /// # Safety
    ///
    /// As for [`Tokenizer::open_snapshot`].
    pub unsafe fn open_snapshot_file(file: &File) -> Result<Self, String> {
        // SAFETY: the caller promises what `map_file` asks for.
        Self::from_image(&unsafe { Image::map_file(file, KIND) }?)
    }

    /// Reads a snapshot into memory and checks all of it. Slower than mapping, and safe wherever the
    /// file may change.
    pub fn read_snapshot(path: &Path) -> Result<Self, String> {
        Self::from_image(&image::verify(path, KIND)?)
    }

    /// Checks a whole snapshot against its checksums, for whoever has just made or downloaded it.
    pub fn verify_snapshot(path: &Path) -> Result<(), String> {
        Self::read_snapshot(path).map(|_| ())
    }

    fn from_image(image: &Image) -> Result<Self, String> {
        let numbers = image.table(b"nums")?;
        let number =
            |index| u32_at(&numbers, index).ok_or("Invalid tokenizer snapshot: missing number");
        let sizes = Sizes {
            right_count: number(0)? as usize,
            default_category: number(1)? as usize,
            wide: number(2)? != 0,
        };
        let dictionary = Dictionary::open(Tables::from_image(image)?, sizes)?;
        let (left, right) = (number(3)? as u16, number(4)? as u16);
        let template = Some(number(5)?).filter(|template| *template != u32::MAX);
        let homes = number(6)? as usize;
        let lemmas = Lemmas::open(image.table(b"lidx")?, image.table(b"lemm")?, homes)?;
        Ok(Self::new(dictionary, lemmas, (left, right), template))
    }
}

#[cfg(test)]
mod tests {
    use super::super::fixture::{tokenizer, TEXTS};
    use super::super::{DictionaryWord, Token};
    use super::*;
    use crate::lexicon::{ExtraWord, WordSource};
    use std::path::PathBuf;

    struct Scratch(PathBuf);

    impl Scratch {
        fn new(name: &str) -> Self {
            let name = format!("miteiru-japanese-{}-{name}.snapshot", std::process::id());
            Self(std::env::temp_dir().join(name))
        }
    }

    impl Drop for Scratch {
        fn drop(&mut self) {
            let _ = std::fs::remove_file(&self.0);
        }
    }

    fn tokens(tokenizer: &Tokenizer) -> Vec<Vec<Token>> {
        let texts = TEXTS.iter();
        texts
            .flat_map(|text| {
                [
                    tokenizer.tokenize(text),
                    tokenizer.tokenize_with_suffixes(text),
                ]
            })
            .collect()
    }

    #[test]
    fn an_opened_tokenizer_gives_the_same_tokens() {
        let scratch = Scratch::new("same");
        let built = tokenizer();
        built.write_snapshot(&scratch.0).unwrap();
        let file = File::open(&scratch.0).unwrap();
        // SAFETY: nothing writes to the file while it is mapped.
        let handle = unsafe { Tokenizer::open_snapshot_file(&file) }.unwrap();
        drop(file);
        // SAFETY: as above.
        let mapped = unsafe { Tokenizer::open_snapshot(&scratch.0) }.unwrap();
        let read = Tokenizer::read_snapshot(&scratch.0).unwrap();
        for opened in [&mapped, &handle, &read] {
            assert_eq!(tokens(opened), tokens(&built));
            assert!(opened.has_surface("猫舌") && !opened.has_surface("犬"));
        }
        assert!(mapped.memory_bytes() < 1000 && read.memory_bytes() > 10_000);
        let texts = |tokens: Vec<Token>| -> Vec<String> {
            tokens.into_iter().map(|t| t.surface_form).collect()
        };
        assert_eq!(
            texts(mapped.tokenize_with_suffixes("猫が食べた")),
            ["猫", "が", "食べた"]
        );
        // An adjective made from the すごい template and a JMdict lemma.
        assert_eq!(texts(mapped.tokenize("ラグい！")), ["ラグい", "！"]);
    }

    #[test]
    fn half_width_text_gets_the_usual_spelling_as_its_base() {
        let words = tokenizer().tokenize("ﾊﾟｿｺﾝＰＣ");
        let forms: Vec<_> = words
            .iter()
            .map(|t| (t.surface_form.as_str(), t.basic_form.as_str()))
            .collect();
        // ＰＣ is a word of its own here, but PC is cheaper.
        assert_eq!(forms, [("ﾊﾟｿｺﾝ", "パソコン"), ("ＰＣ", "ＰＣ")]);
    }

    #[test]
    fn words_are_set_after_opening() {
        let scratch = Scratch::new("words");
        let mut built = tokenizer();
        let user = [ExtraWord {
            surface: "猫が".into(),
            source: WordSource::UserManual,
        }];
        let add = |tokenizer: &mut Tokenizer| {
            tokenizer.set_user_words(&user);
            tokenizer.add_spoken_words(vec![("ことば".into(), "ことば".into())]);
            tokenizer.add_missing_lemma("がた", 32);
        };
        built.write_snapshot(&scratch.0).unwrap();
        // SAFETY: nothing writes to the file while it is mapped.
        let mut mapped = unsafe { Tokenizer::open_snapshot(&scratch.0) }.unwrap();
        let plain = tokens(&mapped);
        add(&mut built);
        add(&mut mapped);
        assert_eq!(tokens(&mapped), tokens(&built));
        assert_ne!(tokens(&mapped), plain);
        assert!(
            built.write_snapshot(&scratch.0).is_err(),
            "user and app words"
        );
        built.set_user_words(&[]);
        assert!(built.write_snapshot(&scratch.0).is_err(), "app words");
        // Replacing the dictionary words of an opened tokenizer works too.
        mapped.set_dictionary_words([DictionaryWord {
            surface: "食べる".into(),
            reading: "たべる".into(),
            conditions: 0,
            noun: false,
        }]);
        mapped.set_user_words(&[]);
        assert_eq!(mapped.tokenize_with_suffixes("食べた").len(), 2);
    }

    #[test]
    fn added_lemmas_are_written_and_the_bytes_are_always_the_same() {
        let (first, second) = (Scratch::new("first"), Scratch::new("second"));
        let mut built = tokenizer();
        built.add_missing_lemma("すごがる", 2);
        built.add_missing_lemma("猫", 1);
        built.write_snapshot(&first.0).unwrap();
        let read = Tokenizer::read_snapshot(&first.0).unwrap();
        assert_eq!(
            (read.lemmas.get("すごがる"), read.lemmas.get("猫")),
            (Some(2), Some(128))
        );
        read.write_snapshot(&second.0).unwrap();
        assert!(std::fs::read(&first.0).unwrap() == std::fs::read(&second.0).unwrap());
    }

    #[test]
    fn verify_finds_damage_that_opening_does_not() {
        let scratch = Scratch::new("verify");
        tokenizer().write_snapshot(&scratch.0).unwrap();
        Tokenizer::verify_snapshot(&scratch.0).unwrap();
        let mut bytes = std::fs::read(&scratch.0).unwrap();
        let last = bytes.iter().rposition(|byte| *byte != 0).unwrap();
        bytes[last] ^= 1;
        std::fs::write(&scratch.0, &bytes).unwrap();
        // SAFETY: nothing writes to the file while it is mapped.
        assert!(unsafe { Tokenizer::open_snapshot(&scratch.0) }.is_ok());
        assert!(Tokenizer::verify_snapshot(&scratch.0).is_err());
        assert!(Tokenizer::read_snapshot(&scratch.0).is_err());
        bytes.pop();
        std::fs::write(&scratch.0, &bytes).unwrap();
        // SAFETY: as above.
        assert!(
            unsafe { Tokenizer::open_snapshot(&scratch.0) }.is_err(),
            "cut short"
        );
    }

    #[test]
    fn a_damaged_snapshot_never_panics() {
        let scratch = Scratch::new("damage");
        tokenizer().write_snapshot(&scratch.0).unwrap();
        let whole = std::fs::read(&scratch.0).unwrap();
        // Past the header, which has its own checksum. Zeros are padding or empty cells; most of
        // the damage goes where there is something to damage.
        let used: Vec<_> = (32 + 14 * 24..whole.len())
            .filter(|index| whole[*index] != 0)
            .collect();
        let mut random = 0x2545_f491_4f6c_dd1du64;
        let mut next = move |limit: usize| {
            random ^= random << 13;
            random ^= random >> 7;
            random ^= random << 17;
            (random % limit as u64) as usize
        };
        let mut opened = 0;
        for round in 0..3000 {
            let mut bytes = whole.clone();
            for _ in 0..1 + round % 4 {
                let index = if next(4) == 0 {
                    368 + next(whole.len() - 368)
                } else {
                    used[next(used.len())]
                };
                bytes[index] = next(256) as u8;
            }
            let image = Image::from_bytes(bytes, KIND).unwrap();
            if let Ok(damaged) = Tokenizer::from_image(&image) {
                opened += 1;
                tokens(&damaged);
                let _ = damaged.lemmas.merged();
            }
        }
        assert!(opened > 1000, "{opened}");
    }
}
