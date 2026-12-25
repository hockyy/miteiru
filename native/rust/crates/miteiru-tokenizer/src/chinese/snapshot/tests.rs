use super::*;
use crate::lexicon::{ExtraWord, WordSource};
use std::fs;
use std::path::PathBuf;
use std::sync::atomic::{AtomicUsize, Ordering};

struct Fixture(PathBuf);

impl Fixture {
    fn compile(words: &str, language: Language) -> Self {
        static NEXT: AtomicUsize = AtomicUsize::new(0);
        let path = std::env::temp_dir().join(format!(
            "miteiru-chinese-{}-{}",
            std::process::id(),
            NEXT.fetch_add(1, Ordering::Relaxed)
        ));
        Tokenizer::compile_snapshot(&mut words.as_bytes(), language, &path).unwrap();
        Self(path)
    }

    fn open(&self, language: Language) -> Result<Tokenizer, String> {
        // SAFETY: each test owns a unique fixture and keeps it immutable while mapped.
        unsafe { Tokenizer::open_snapshot(&self.0, language) }
    }
}

impl Drop for Fixture {
    fn drop(&mut self) {
        let _ = fs::remove_file(&self.0);
    }
}

#[test]
fn mapped_and_owned_lattices_agree() {
    let words = "中文化 2 a\n中文 3 v\n中 1 n\n我 50 r\n喝 1 v\n喝 10053 vg\n零 0\n\
                 你 50 r\n好 50 l\n你好 500 l\n叻 50 a\n咖啡 1400 n\n冰 2173 n\n\
                 超 100 v\n過 100 u\n超過 1000 v\n小 10 a\n欣賞 100 v\n王欣 300 nr\n";
    for language in [Language::Mandarin, Language::Cantonese] {
        let image = Fixture::compile(words, language);
        Tokenizer::verify_snapshot(&image.0, language).unwrap();
        let copy = Tokenizer::read_snapshot(&image.0, language).unwrap();
        let mut mapped = image.open(language).unwrap();
        let mut owned = Tokenizer::with_dict(&mut words.as_bytes(), language).unwrap();
        assert_eq!(owned.word_count(), mapped.word_count());
        for word in words
            .lines()
            .filter_map(|line| line.split_whitespace().next())
        {
            assert!(mapped.has_word(word));
            assert_eq!(owned.tag(word), mapped.tag(word));
            assert_eq!(
                owned.base.lexicon.cost(word),
                mapped.base.lexicon.cost(word)
            );
        }
        for line in [
            "中文化中文中",
            "中\0中文",
            "小欣賞王欣",
            "超過五百",
            "你好叻！你好，",
            "我喝冰咖啡",
            "𠮷🐈かな Wi-Fi 12:30",
            "零",
            "",
        ] {
            for oov in [true, false] {
                assert_eq!(owned.cut(line, oov), mapped.cut(line, oov), "{line}");
                assert_eq!(owned.cut(line, oov), copy.cut(line, oov), "{line}");
            }
        }
        let clean = mapped.clone();
        for tokenizer in [&mut owned, &mut mapped] {
            tokenizer.set_app_words(["超過", "冰咖啡"]);
            tokenizer
                .replace_user_words(&[ExtraWord {
                    surface: "你好".into(),
                    source: WordSource::UserManual,
                }])
                .unwrap();
        }
        assert_eq!(
            owned.cut("超過冰咖啡你好叻", true),
            mapped.cut("超過冰咖啡你好叻", true)
        );
        assert_eq!(mapped.tag("你好"), None);
        assert_eq!(clean.tag("你好"), Some("l"));
        assert_eq!(clean.app_word_count(), 0);
        // Replacing by rename may fail on Windows, but a live mapping is never truncated.
        let _ = Tokenizer::compile_snapshot(&mut "".as_bytes(), language, &image.0);
        assert_eq!(mapped.tag("喝"), Some("vg"));
        assert_eq!(copy.tag("喝"), Some("vg"));
    }
}

#[test]
fn mapping_uses_the_checked_file_even_after_a_rename() {
    use std::io::{Seek, SeekFrom};

    let lang = Language::Mandarin;
    let image = Fixture::compile("舊詞 1 n\n", lang);
    let mut file = File::open(&image.0).unwrap();
    // The desktop cache reads through EOF to verify the file before mapping.
    let end = file.seek(SeekFrom::End(0)).unwrap();
    let renamed = image.0.with_extension("old");
    fs::rename(&image.0, &renamed).unwrap();
    let _original = Fixture(renamed);
    Tokenizer::compile_snapshot(&mut "新詞 1 v\n".as_bytes(), lang, &image.0).unwrap();
    // SAFETY: both fixtures stay immutable until the mappings are dropped.
    let mapped = unsafe { Tokenizer::open_snapshot_file(&file, lang) }.unwrap();
    assert_eq!(file.stream_position().unwrap(), end);
    assert_eq!(mapped.tag("舊詞"), Some("n"));
    assert_eq!(mapped.tag("新詞"), None);
    assert_eq!(image.open(lang).unwrap().tag("新詞"), Some("v"));
}

#[test]
fn empty_dictionary_is_supported() {
    let image = Fixture::compile("", Language::Mandarin);
    let mapped = image.open(Language::Mandarin).unwrap();
    assert_eq!(mapped.word_count(), 0);
    assert_eq!(mapped.cut("北京", true).concat(), "北京");
}

#[test]
fn malformed_records_fail_verification_and_cannot_panic_on_lazy_lookup() {
    let image = Fixture::compile("b 1 n\na 2 v\n", Language::Mandarin);
    assert!(image.open(Language::Cantonese).is_err());
    let lang = Language::Mandarin;
    let valid = Image::read(&image.0, kind(lang)).unwrap();
    let table_names = [b"meta", b"keys", b"ends", b"tags", b"cost"];
    for (table, bad) in [
        (b"meta", vec![0]),
        (b"keys", vec![b'a', b'a']),
        (b"keys", vec![b'a', 0]),
        (b"keys", vec![255, b'b']),
        (b"ends", vec![0; 8]),
        (b"ends", vec![255; 8]),
        (b"tags", vec![255; 8]),
        (b"cost", f64::NAN.to_le_bytes().repeat(2)),
        (b"cost", vec![0; 7]),
    ] {
        // Even with matching checksums, malformed records fail full verification.
        let tables = table_names.map(|name| (name, valid.table(name).unwrap()));
        let parts = tables
            .each_ref()
            .map(|(name, data)| (*name, if *name == table { &bad[..] } else { &data[..] }));
        image::write(&image.0, kind(lang), &parts).unwrap();
        assert!(Tokenizer::verify_snapshot(&image.0, lang).is_err());
        // Mapping reads records lazily. A bad row must never panic on lookup.
        if let Ok(mapped) = image.open(lang) {
            assert_eq!(mapped.cut("ab", true).concat(), "ab");
            mapped.tag("a");
            mapped.has_word("b");
        }
    }
}
