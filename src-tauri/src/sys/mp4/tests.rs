use super::*;
use std::io::Cursor;

fn atom(name: &FourCC, body: &[u8]) -> Vec<u8> {
  [((body.len() + 8) as u32).to_be_bytes().as_slice(), name, body].concat()
}

fn words(values: &[u32]) -> Vec<u8> {
  values.iter().flat_map(|v| v.to_be_bytes()).collect()
}

fn text(s: &str) -> Vec<u8> {
  [(s.len() as u16).to_be_bytes().as_slice(), s.as_bytes()].concat()
}

fn clock(wide: bool, scale: u32, duration: u32) -> Vec<u8> {
  let mut result = if wide { words(&[1 << 24, 0, 0, 0, 0, scale, 0, duration]) } else { words(&[0, 0, 0, scale, duration]) };
  result.extend([0x66, 0xa5, 0, 0]); // yue
  result
}

const STYLE: [u8; 8] = [0, 1, 0, 16, 255, 255, 255, 255];

fn fixture(wide: bool, edit: Option<&[u32]>, filler: usize) -> Vec<u8> {
  let mut entry = vec![0; 30];
  entry[7] = 1;
  entry.extend(STYLE);
  let samples = [&[0, 0][..], &text("佢哋去咗邊度？🎶"), &text("字幕\r\nsubtitle")];
  movie_file(wide, edit, filler, b"sbtl", atom(b"tx3g", &entry), samples)
}

fn movie_file(wide: bool, edit: Option<&[u32]>, filler: usize, handler: &FourCC,
              entry: Vec<u8>, [first, a, b]: [&[u8]; 3]) -> Vec<u8> {
  let mut file = atom(b"ftyp", b"isom\0\0\0\0");
  let mut payload = vec![1u8; filler];
  let offset = (file.len() + filler + if wide {16} else {8}) as u32;
  payload.extend(first);
  payload.extend(a);
  payload.extend([7; 11]); // media belonging to another track
  let next = offset + first.len() as u32 + a.len() as u32 + 11;
  payload.extend(b);
  if wide {
    file.extend(words(&[1]));
    file.extend(b"mdat");
    file.extend((payload.len() as u64 + 16).to_be_bytes());
    file.extend(payload);
  } else {
    file.extend(atom(b"mdat", &payload));
  }

  let mut desc = words(&[0, 1]);
  desc.extend(entry);
  let mut table = atom(b"stsd", &desc);
  table.extend(atom(b"stts", &words(&[0, 2, 1, 4000, 2, 16000])));
  table.extend(atom(b"stsc", &words(&[0, 2, 1, 2, 1, 2, 1, 1])));
  table.extend(atom(b"stsz", &words(&[0, 0, 3, first.len() as u32, a.len() as u32, b.len() as u32])));
  table.extend(if wide {
    atom(b"co64", &words(&[0, 2, 0, offset, 0, next]))
  } else {
    atom(b"stco", &words(&[0, 2, offset, next]))
  });

  let mut dref = words(&[0, 1]);
  dref.extend(atom(b"url ", &words(&[1])));
  let minf = [atom(b"dinf", &atom(b"dref", &dref)), atom(b"stbl", &table)].concat();
  let mut mdia = atom(b"mdhd", &clock(wide, 16000, 36000));
  mdia.extend(atom(b"hdlr", &[&[0; 8][..], handler].concat()));
  mdia.extend(atom(b"minf", &minf));
  let mut track = atom(b"tkhd", &words(&[1]));
  if let Some(values) = edit {
    track.extend(atom(b"edts", &atom(b"elst", &words(values))));
  }
  track.extend(atom(b"mdia", &mdia));
  track.extend(atom(b"udta", &atom(b"name", "粵語".as_bytes())));
  let mut movie = atom(b"mvhd", &clock(wide, 1000, 2250));
  movie.extend(atom(b"trak", &track));
  file.extend(atom(b"moov", &movie));
  file
}

fn extract(file: &[u8]) -> Result<String> {
  let mut input = Input::new(Cursor::new(file))?;
  let movie = input.movie()?;
  let track = movie.tracks[0];
  let desc = input.description(track)?;
  let format = input.subtitle(&desc)?.ok_or_else(invalid)?;
  let samples = input.samples(&desc)?;
  let time = input.timeline(track, movie.scale, desc.scale)?;
  let mut out = Vec::new();
  input.render(&movie, samples, time, format, &mut out)?;
  Ok(String::from_utf8(out).unwrap())
}

fn webvtt(config: &[u8], samples: [&[u8]; 3]) -> Vec<u8> {
  let mut entry = words(&[0, 1]);
  entry.extend(atom(b"vttC", config));
  movie_file(false, None, 0, b"text", atom(b"wvtt", &entry), samples)
}

#[test]
fn webvtt_recovers_overlapping_cues_in_start_order() {
  let a = atom(b"vttc", &[atom(b"iden", b"A"), atom(b"sttg", b"line:80% align:start"),
    atom(b"payl", "你去咗邊呀？\n<v A>喂！".as_bytes())].concat());
  let b = atom(b"vttc", &atom(b"payl", "買緊餸呀！🥬".as_bytes()));
  let both = [a.as_slice(), &b].concat();
  let file = webvtt(b"WEBVTT\r\n\r\n", [&a, &both, &b]);
  let mut input = Input::new(Cursor::new(&file)).unwrap();
  let movie = input.movie().unwrap();
  let info = input.list(&movie).unwrap();
  assert_eq!(info.subtitle_tracks[0].codec, "webvtt");
  assert_eq!(info.subtitle_tracks[0].language.as_deref(), Some("yue"));
  assert_eq!(extract(&file).unwrap(), concat!(
    "WEBVTT\n\nA\n00:00:00.000 --> 00:00:01.250 line:80% align:start\n你去咗邊呀？\n<v A>喂！\n\n",
    "00:00:00.250 --> 00:00:02.250\n買緊餸呀！🥬\n\n"));
  let nested = extract(&webvtt(b"", [&a, &both, &a])).unwrap();
  assert!(nested.contains("00:00:00.000 --> 00:00:02.250"));
  assert!(nested.ends_with("00:00:00.250 --> 00:00:01.250\n買緊餸呀！🥬\n\n"));
}

#[test]
fn webvtt_preserves_gaps_and_different_ids_on_consecutive_equal_lines() {
  let cue = |id: &[u8]| atom(b"vttc", &[atom(b"iden", id), atom(b"payl", "唔該".as_bytes())].concat());
  let a = cue(b"a");
  let gap = atom(b"vtte", &[]);
  let vtt = extract(&webvtt(b"WEBVTT", [&a, &gap, &a])).unwrap();
  assert!(vtt.contains("00:00:00.000 --> 00:00:00.250\n唔該\n\na\n00:00:01.250 --> 00:00:02.250"));
  let vtt = extract(&webvtt(b"WEBVTT", [&a, &cue(b"b"), &gap])).unwrap();
  assert!(vtt.contains("00:00:00.000 --> 00:00:00.250\n唔該\n\nb\n00:00:00.250 --> 00:00:01.250"));
}

#[test]
fn webvtt_rejects_malformed_fields_unsupported_features_and_unbounded_cue_batches() {
  let gap = atom(b"vtte", &[]);
  let payload = atom(b"payl", b"one");
  let cue = atom(b"vttc", &payload);
  let sample = |data: &[u8]| extract(&webvtt(b"WEBVTT", [&gap, data, &gap]));
  for cut in 1..cue.len() {
    assert!(sample(&cue[..cut]).is_err());
  }
  for bad in [
    atom(b"vtte", b"extra"), [gap.clone(), cue.clone()].concat(), atom(b"vttc", &[]),
    atom(b"vttc", &atom(b"iden", b"a")), atom(b"vttc", &payload.repeat(2)),
    atom(b"vttc", &atom(b"payl", &[0xff])), atom(b"vttc", &atom(b"payl", b"line\n\ntext")),
    atom(b"vttc", &atom(b"payl", b"00:00.000 --> 00:01.000")), atom(b"vttc", &atom(b"payl", b"a\0b")),
    cue.repeat(65), atom(b"vttc", &atom(b"payl", &vec![b'x'; MAX_SAMPLE_BYTES as usize])),
    words(&[u32::MAX, 0]), words(&[0, 0]),
  ] {
    assert!(sample(&bad).is_err());
  }
  for kind in [b"iden", b"sttg", b"ctim", b"vtta"] {
    let body = [atom(kind, b"id\nextra"), payload.clone()].concat();
    assert!(sample(&atom(b"vttc", &body)).is_err());
  }
  assert!(extract(&webvtt(b"WEBVTT\n\nSTYLE\n::cue {}", [&gap; 3])).is_err());
  let mut file = webvtt(b"WEBVTT", [&cue; 3]);
  let at = file.windows(4).position(|s| s == b"url ").unwrap() + 4;
  file[at..at + 4].fill(0);
  assert!(extract(&file).is_err());
}

#[test]
fn tracks_and_cues_with_both_box_and_offset_widths() {
  for wide in [false, true] {
    let file = fixture(wide, None, 0);
    let mut input = Input::new(Cursor::new(&file)).unwrap();
    let movie = input.movie().unwrap();
    let info = input.list(&movie).unwrap();
    assert_eq!(info.duration, 2.25);
    assert_eq!(info.subtitle_tracks, vec![MediaTrack {
      index: 0, kind: "subtitle", codec: "mov_text".into(), language: Some("yue".into()), title: Some("粵語".into()), default: true,
    }]);
    assert_eq!(
      extract(&file).unwrap(),
      "1\n00:00:00,250 --> 00:00:01,250\n佢哋去咗邊度？🎶\n\n2\n00:00:01,250 --> 00:00:02,250\n字幕\nsubtitle\n\n"
    );
  }
}

#[test]
fn leading_gap_and_trimming_use_their_own_time_bases() {
  for edit in [
    vec![0, 2, 500, u32::MAX, 65536, 1500, 8000, 65536],
    vec![1 << 24, 2, 0, 500, u32::MAX, u32::MAX, 65536, 0, 1500, 0, 8000, 65536],
  ] {
    let srt = extract(&fixture(true, Some(&edit), 13)).unwrap();
    assert!(srt.contains("00:00:00,500 --> 00:00:01,250"));
    assert!(srt.contains("00:00:01,250 --> 00:00:02,000"));
  }
  assert!(extract(&fixture(false, Some(&[0, 1, 1000, 0, 32768]), 0)).is_err());
}

#[test]
fn unicode_boms_and_face_styles() {
  for little in [false, true] {
    let bytes: Vec<u8> = "\u{feff}📜字幕".encode_utf16()
      .flat_map(|v| if little {v.to_le_bytes()} else {v.to_be_bytes()}).collect();
    assert_eq!(decode_text(&bytes).unwrap(), "📜字幕");
    assert!(decode_text(&bytes[..bytes.len() - 1]).is_err());
  }
  let mut sample = text("🎶粵語。");
  let mut style = vec![0, 1, 0, 1, 0, 3];
  style.extend(STYLE);
  style[8] = 7;
  sample.extend(atom(b"styl", &style));
  let mut out = Vec::new();
  write_sample(&mut out, &sample, &STYLE, 0, 1000, &mut 0).unwrap();
  assert_eq!(String::from_utf8(out).unwrap(), "1\n00:00:00,000 --> 00:00:01,000\n🎶<b><i><u>粵語</u></i></b>。\n\n");
  for n in 0..sample.len() {
    let _ = write_sample(&mut Vec::new(), &sample[..n], &STYLE, 0, 1000, &mut 0);
  }
}

#[test]
fn rejects_bad_tables_out_of_file_offsets_and_external_references() {
  for (id, offset, value) in [
    (b"stco", 8, 0), (b"stco", 8, u32::MAX), (b"stco", 12, 24),
    (b"stsc", 8, 2), (b"stsc", 12, 0), (b"stsc", 16, 2), (b"stsc", 20, 1),
    (b"stts", 8, 0), (b"stts", 16, 4), (b"stsz", 8, u32::MAX), (b"stsz", 12, MAX_SAMPLE_BYTES + 1),
    (b"url ", 0, 0), (b"mdhd", 12, 0), (b"stsd", 4, 2),
  ] {
    let mut file = fixture(false, None, 0);
    let at = file.windows(4).position(|v| v == id).unwrap() + 4 + offset;
    file[at..at + 4].copy_from_slice(&value.to_be_bytes());
    assert!(extract(&file).is_err(), "{id:?} + {offset}");
  }
  let mut fragmented = fixture(true, None, 0);
  fragmented.extend(atom(b"moof", b""));
  assert!(extract(&fragmented).is_err());
  let mut size_zero = fixture(false, None, 0);
  let at = size_zero.windows(4).position(|v| v == b"moov").unwrap();
  size_zero[at - 4..at].fill(0);
  assert!(extract(&size_zero).is_ok());
}

#[test]
fn truncated_and_randomly_damaged_inputs_do_not_panic() {
  let base = fixture(true, None, 0);
  for end in 0..base.len() {
    assert!(extract(&base[..end]).is_err());
  }
  let mut seed = 12345u32;
  for _ in 0..2000 {
    let mut file = base.clone();
    for _ in 0..3 {
      seed = seed.wrapping_mul(1_664_525).wrapping_add(1_013_904_223);
      let at = (seed >> 8) as usize % file.len();
      file[at] = seed as u8;
    }
    let _ = extract(&file);
    let mut input = Input::new(Cursor::new(&file)).unwrap();
    if let Ok(movie) = input.movie() {
      let _ = input.list(&movie);
    }
  }
}

#[test]
fn listing_skips_media_instead_of_reading_the_file() {
  struct Counting {
    file: Cursor<Vec<u8>>,
    bytes: usize,
  }
  impl Read for Counting {
    fn read(&mut self, dst: &mut [u8]) -> Result<usize> {
      let n = self.file.read(dst)?;
      self.bytes += n;
      Ok(n)
    }
  }
  impl Seek for Counting {
    fn seek(&mut self, pos: SeekFrom) -> Result<u64> {
      self.file.seek(pos)
    }
  }
  let file = Cursor::new(fixture(false, None, 4 * 1024 * 1024));
  let mut input = Input::new(Counting {file, bytes: 0}).unwrap();
  let movie = input.movie().unwrap();
  input.list(&movie).unwrap();
  assert!(input.source.get_ref().bytes < 16 * 1024);
}

#[test]
fn row_cache_refills_on_whole_records_only() {
  for width in [4, 8, 12] {
    let bytes = (0..1234u32).flat_map(|v| v.to_be_bytes().repeat(width / 4)).collect::<Vec<_>>();
    let mut input = Input::new(Cursor::new(bytes)).unwrap();
    let mut rows = Rows::new(input.file, 1234, width).unwrap();
    for i in 0..1234 {
      assert_eq!(u32be(rows.next(&mut input).unwrap()), i);
    }
    assert!(rows.next(&mut input).is_err());
  }
}
