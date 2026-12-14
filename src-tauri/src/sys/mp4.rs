//! Track discovery, 3GPP timed text and WebVTT in ordinary, self-contained ISO BMFF movies.
//! Walk only a fixed set of box paths. In particular, never load moov, index the video,
//! trust an external data reference or read a sample outside an mdat. Fragments and
//! unsupported edit/format features are left to the normal compatibility path.
use super::media::{write_temp, MediaInfo, MediaTrack, Timestamp};
use std::borrow::Cow;
use std::fs::File;
use std::io::{self, BufReader, Read, Result, Seek, SeekFrom, Write};
use std::path::PathBuf;

mod wvtt;

const MAX_BOXES: usize = 32_768;
const MAX_TRACKS: usize = 256;
const MAX_SAMPLES: u32 = 1_000_000;
const MAX_SAMPLE_BYTES: u32 = 256 * 1024;
const MAX_TRACK_BYTES: u64 = 256 * 1024 * 1024;
type FourCC = [u8; 4];

fn invalid() -> io::Error {
  io::Error::new(io::ErrorKind::InvalidData, "Damaged or unsupported MP4 layout")
}

fn check(condition: bool) -> Result<()> {
  if condition { Ok(()) } else { Err(invalid()) }
}

fn u16be(bytes: &[u8]) -> u16 {
  u16::from_be_bytes([bytes[0], bytes[1]])
}

fn u32be(bytes: &[u8]) -> u32 {
  u32::from_be_bytes([bytes[0], bytes[1], bytes[2], bytes[3]])
}

fn u64be(bytes: &[u8]) -> u64 {
  (u64::from(u32be(bytes)) << 32) | u64::from(u32be(&bytes[4..]))
}

/// Half-open byte interval, always contained in its parent.
#[derive(Clone, Copy, Debug)]
struct Span {
  start: u64,
  end: u64,
}

impl Span {
  fn len(self) -> u64 {
    self.end - self.start
  }

  fn skip(self, bytes: u64) -> Result<Self> {
    check(bytes <= self.len())?;
    Ok(Self {start: self.start + bytes, end: self.end})
  }
}

struct Input<R> {
  source: BufReader<R>,
  position: u64,
  remaining: usize,
  file: Span,
}

impl<R: Read + Seek> Input<R> {
  fn new(mut file: R) -> Result<Self> {
    let end = file.seek(SeekFrom::End(0))?;
    check(end <= i64::MAX as u64)?;
    Ok(Self {
      source: BufReader::with_capacity(4096, file),
      position: end,
      remaining: MAX_BOXES,
      file: Span {start: 0, end},
    })
  }

  fn read(&mut self, span: Span, dst: &mut [u8]) -> Result<()> {
    check(dst.len() as u64 <= span.len())?;
    if self.position != span.start {
      self.source.seek_relative(span.start as i64 - self.position as i64)?;
    }
    self.source.read_exact(dst)?;
    self.position = span.start + dst.len() as u64;
    Ok(())
  }

  fn field<const N: usize>(&mut self, span: Span, offset: u64) -> Result<[u8; N]> {
    let mut bytes = [0; N];
    self.read(span.skip(offset)?, &mut bytes)?;
    Ok(bytes)
  }

  fn next(&mut self, parent: &mut Span) -> Result<Option<(FourCC, Span)>> {
    if parent.len() == 0 {
      return Ok(None);
    }
    self.remaining = self.remaining.checked_sub(1).ok_or_else(invalid)?;
    let head = self.field::<8>(*parent, 0)?;
    let (len, header) = match u32be(&head) {
      0 => (parent.len(), 8),
      1 => (u64::from_be_bytes(self.field(*parent, 8)?), 16),
      n => (u64::from(n), 8),
    };
    check(len >= header && len <= parent.len())?;
    let body = Span {start: parent.start + header, end: parent.start + len};
    parent.start = body.end;
    Ok(Some(([head[4], head[5], head[6], head[7]], body)))
  }

  fn find(&mut self, mut parent: Span, name: &FourCC) -> Result<Option<Span>> {
    while let Some((kind, body)) = self.next(&mut parent)? {
      if &kind == name {
        return Ok(Some(body));
      }
    }
    Ok(None)
  }

  fn required(&mut self, parent: Span, name: &FourCC) -> Result<Span> {
    self.find(parent, name)?.ok_or_else(invalid)
  }

  fn clock(&mut self, header: Span) -> Result<(u32, u64, u64)> {
    let (scale, duration, lang_offset) = match self.field::<1>(header, 0)?[0] {
      0 => {
        let fields = self.field::<8>(header, 12)?;
        (u32be(&fields), u64::from(u32be(&fields[4..])), 20)
      }
      1 => {
        let fields = self.field::<12>(header, 20)?;
        (u32be(&fields), u64be(&fields[4..]), 32)
      }
      _ => return Err(invalid()),
    };
    check(scale > 0 && duration != u64::MAX && !(lang_offset == 20 && duration == u64::from(u32::MAX)))?;
    Ok((scale, duration, lang_offset))
  }

  fn movie(&mut self) -> Result<Movie> {
    let mut top = self.file;
    let mut moov = None;
    let mut data = Vec::new();
    while let Some((code, body)) = self.next(&mut top)? {
      match &code {
        b"moov" => check(moov.replace(body).is_none())?,
        b"mdat" => {
          check(data.len() < 1024)?;
          data.push(body);
        }
        b"moof" => return Err(invalid()),
        _ => {}
      }
    }
    let mut contents = moov.ok_or_else(invalid)?;
    let mut clock = None;
    let mut tracks = Vec::new();
    while let Some((code, body)) = self.next(&mut contents)? {
      match &code {
        b"mvhd" => check(clock.replace(self.clock(body)?).is_none())?,
        b"trak" => {
          check(tracks.len() < MAX_TRACKS)?;
          tracks.push(body);
        }
        b"mvex" => return Err(invalid()),
        _ => {}
      }
    }
    let (scale, duration, _) = clock.ok_or_else(invalid)?;
    check(!tracks.is_empty() && !data.is_empty() && duration > 0)?;
    Ok(Movie {tracks, data, scale, duration})
  }

  fn description(&mut self, track: Span) -> Result<Description> {
    let mdia = self.required(track, b"mdia")?;
    let mdhd = self.required(mdia, b"mdhd")?;
    let (scale, _, offset) = self.clock(mdhd)?;
    let language = u16::from_be_bytes(self.field(mdhd, offset)?);
    let hdlr = self.required(mdia, b"hdlr")?;
    let handler = self.field(hdlr, 8)?;
    let minf = self.required(mdia, b"minf")?;
    let table = self.required(minf, b"stbl")?;
    let stsd = self.required(table, b"stsd")?;
    check(self.field::<8>(stsd, 0)? == 1u64.to_be_bytes())?;
    let mut entries = stsd.skip(8)?;
    let (format, entry) = self.next(&mut entries)?.ok_or_else(invalid)?;
    check(entries.len() == 0 && !matches!(&format, b"encv" | b"enca" | b"enct" | b"encs"))?;
    Ok(Description {handler, format, entry, language, scale, minf, table})
  }

  fn list(&mut self, movie: &Movie) -> Result<MediaInfo> {
    let mut info = MediaInfo {
      duration: movie.duration as f64 / f64::from(movie.scale),
      ..MediaInfo::default()
    };
    for (index, &track) in movie.tracks.iter().enumerate() {
      let desc = self.description(track)?;
      let (kind, list) = match &desc.handler {
        b"vide" => ("video", &mut info.video_tracks),
        b"soun" => ("audio", &mut info.audio_tracks),
        b"sbtl" | b"subt" | b"clcp" => ("subtitle", &mut info.subtitle_tracks),
        b"text" if matches!(&desc.format, b"tx3g" | b"wvtt") => ("subtitle", &mut info.subtitle_tracks),
        // Keep data/timecode/chapter tracks in the stream index count only.
        b"meta" | b"tmcd" | b"hint" | b"text" => continue,
        _ => return Err(invalid()),
      };
      let tkhd = self.required(track, b"tkhd")?;
      let flags = self.field::<4>(tkhd, 0)?;
      check(flags[0] <= 1)?;
      let mut title = None;
      if let Some(udta) = self.find(track, b"udta")? {
        if let Some(name) = self.find(udta, b"name")? {
          if (1..=4096).contains(&name.len()) {
            let mut buf = vec![0; name.len() as usize];
            self.read(name, &mut buf)?;
            title = String::from_utf8(buf).ok().map(|s| s.trim_end_matches('\0').to_string()).filter(|s| !s.is_empty());
          }
        }
      }
      list.push(MediaTrack {
        index,
        kind,
        codec: self.codec(&desc)?.into(),
        language: language(desc.language),
        default: flags[3] & 1 != 0,
        title,
      });
    }
    Ok(info)
  }

  fn codec(&mut self, desc: &Description) -> Result<&'static str> {
    Ok(match &desc.format {
      b"avc1" | b"avc3" => "h264",
      b"hvc1" | b"hev1" | b"dvh1" | b"dvhe" => "hevc",
      b"av01" => "av1",
      b"vp09" => "vp9",
      b"vp08" => "vp8",
      b"mp4v" => "mpeg4",
      b"jpeg" | b"mjpa" | b"mjpb" => "mjpeg",
      b"apch" | b"apcn" | b"apco" | b"apcs" | b"ap4h" | b"ap4x" => "prores",
      b"mp4a" => {
        // mp4a can also carry MPEG audio. Read the object type in the ES descriptor.
        check(self.field::<2>(desc.entry, 8)? == [0, 0])?;
        let esds = self.required(desc.entry.skip(28)?, b"esds")?;
        let mut header = [0; 32];
        let len = esds.len().min(header.len() as u64) as usize;
        self.read(esds, &mut header[..len])?;
        match object_type(&header[..len]) {
          Some(0x40 | 0x66..=0x68) => "aac",
          Some(0x6b) => "mp3",
          _ => return Err(invalid()),
        }
      }
      b"ac-3" => "ac3",
      b"ec-3" => "eac3",
      b"Opus" => "opus",
      b"fLaC" => "flac",
      b"alac" => "alac",
      b".mp3" => "mp3",
      b"tx3g" => "mov_text",
      b"wvtt" => "webvtt",
      b"stpp" => "ttml",
      _ => return Err(invalid()),
    })
  }
}

fn object_type(bytes: &[u8]) -> Option<u8> {
  // Skip the tag and variable-length size in each MPEG-4 Systems descriptor.
  fn after_tag(mut bytes: &[u8], expected: u8) -> Option<&[u8]> {
    if *bytes.first()? != expected {
      return None;
    }
    bytes = &bytes[1..];
    for _ in 0..4 {
      let (&b, rest) = bytes.split_first()?;
      bytes = rest;
      if b & 0x80 == 0 {
        return Some(bytes);
      }
    }
    None
  }
  let es = after_tag(bytes.get(4..)?, 3)?;
  if *es.get(2)? & 0xe0 != 0 {
    return None;
  }
  after_tag(&es[3..], 4)?.first().copied()
}

fn language(code: u16) -> Option<String> {
  let chars = [(code >> 10) as u8, ((code >> 5) & 31) as u8, (code & 31) as u8];
  if !chars.iter().all(|c| (1..=26).contains(c)) {
    return None;
  }
  Some(chars.into_iter().map(|n| char::from(n + 0x60)).collect())
}

struct Movie {
  tracks: Vec<Span>,
  data: Vec<Span>,
  scale: u32,
  duration: u64,
}

struct Description {
  handler: FourCC,
  format: FourCC,
  entry: Span,
  language: u16,
  scale: u32,
  minf: Span,
  table: Span,
}

enum Subtitle {
  Tx3g([u8; 8]),
  WebVtt,
}

pub(super) fn tracks(file: File) -> Result<MediaInfo> {
  let mut input = Input::new(file)?;
  let movie = input.movie()?;
  input.list(&movie)
}

/// A small independent read-ahead window per table. No entry count determines an allocation.
/// 3072 is an exact multiple of all row sizes (4, 8, 12).
struct Rows {
  rest: Span,
  left: u32,
  width: usize,
  buf: [u8; 3072],
  at: usize,
  used: usize,
}

impl Rows {
  fn new(body: Span, count: u32, width: usize) -> Result<Self> {
    check(count <= MAX_SAMPLES && body.len() == u64::from(count) * width as u64)?;
    Ok(Self {rest: body, left: count, width, buf: [0; 3072], at: 0, used: 0})
  }

  fn next<R: Read + Seek>(&mut self, input: &mut Input<R>) -> Result<&[u8]> {
    check(self.left > 0)?;
    if self.at == self.used {
      self.used = self.rest.len().min(self.buf.len() as u64) as usize;
      input.read(self.rest, &mut self.buf[..self.used])?;
      self.rest = self.rest.skip(self.used as u64)?;
      self.at = 0;
    }
    self.left -= 1;
    self.at += self.width;
    Ok(&self.buf[self.at - self.width..self.at])
  }
}

struct Timeline {
  movie_scale: u32,
  scale: u32,
  lead: u64,
  start: u64,
  length: Option<u64>,
}

impl Timeline {
  fn ms(&self, ticks: u64) -> Result<i64> {
    // Convert once, after combining the leading empty edit (movie time) and media time.
    let scale = u128::from(self.scale);
    let movie = u128::from(self.movie_scale);
    let mut time = u128::from(ticks.saturating_sub(self.start)) * movie;
    if let Some(length) = self.length {
      time = time.min(u128::from(length) * scale);
    }
    time += u128::from(self.lead) * scale;
    let denom = movie * scale;
    i64::try_from((time * 1000 + denom / 2) / denom).map_err(|_| invalid())
  }
}

/// Table cursors can be resumed inside a chunk, without retaining the read-ahead buffers.
#[derive(Default, Clone, Copy)]
struct Walk {
  remaining: u32,
  fixed_size: u32,
  chunk: u32,
  next_chunk: u32,
  next_size: u32,
  per_chunk: u32,
  in_chunk: u32,
  in_run: u32,
  delta: u32,
  extent: usize,
  position: u64,
  bytes: u64,
}

struct Samples {
  timing: Rows,
  chunks: Rows,
  offsets: Rows,
  sizes: Rows,
  walk: Walk,
}

impl Samples {
  /// Consume exactly one sample in decode order. Require monotonic chunks, one description
  /// and a matching count in all four tables. Reject offsets into metadata or past mdat.
  fn next<R: Read + Seek>(&mut self, input: &mut Input<R>, movie: &Movie) -> Result<Option<(Span, u32)>> {
    let w = &mut self.walk;
    if w.remaining == 0 {
      check(w.in_run == 0 && w.in_chunk == 0 && self.timing.left == 0 && self.offsets.left == 0 && self.chunks.left == 0)?;
      return Ok(None);
    }
    if w.in_chunk == 0 {
      w.chunk += 1;
      if w.chunk == w.next_chunk {
        if w.chunk == 1 {
          let row = self.chunks.next(input)?;
          check(u32be(row) == 1 && u32be(&row[8..]) == 1)?;
          w.per_chunk = u32be(&row[4..]);
        } else {
          w.per_chunk = w.next_size;
        }
        if self.chunks.left > 0 {
          let row = self.chunks.next(input)?;
          w.next_chunk = u32be(row);
          check(w.next_chunk > w.chunk && w.next_chunk - w.chunk < self.offsets.left && u32be(&row[8..]) == 1)?;
          w.next_size = u32be(&row[4..]);
        }
      }
      check(w.per_chunk > 0 && w.per_chunk <= w.remaining)?;
      w.in_chunk = w.per_chunk;
      let offset = self.offsets.next(input)?;
      let position = if offset.len() == 8 { u64be(offset) } else { u64::from(u32be(offset)) };
      check(position >= w.position)?;
      while movie.data.get(w.extent).is_some_and(|span| span.end <= position) {
        w.extent += 1;
      }
      check(position >= movie.data.get(w.extent).ok_or_else(invalid)?.start)?;
      w.position = position;
    }
    if w.in_run == 0 {
      let row = self.timing.next(input)?;
      w.in_run = u32be(row);
      w.delta = u32be(&row[4..]);
      check(w.in_run > 0 && w.in_run <= w.remaining)?;
    }
    let size = if w.fixed_size != 0 { w.fixed_size } else { u32be(self.sizes.next(input)?) };
    let start = w.position;
    check(size <= MAX_SAMPLE_BYTES && u64::from(size) <= movie.data[w.extent].end - start)?;
    w.bytes += u64::from(size);
    check(w.bytes <= MAX_TRACK_BYTES)?;
    w.position += u64::from(size);
    w.in_run -= 1;
    w.in_chunk -= 1;
    w.remaining -= 1;
    Ok(Some((Span {start, end: w.position}, w.delta)))
  }
}

impl<R: Read + Seek> Input<R> {
  /// Accept one unit-rate media edit, optionally preceded by a gap. Repeated or
  /// reordered sections need the general demuxer.
  fn timeline(&mut self, track: Span, movie_scale: u32, scale: u32) -> Result<Timeline> {
    let mut time = Timeline {movie_scale, scale, lead: 0, start: 0, length: None};
    let Some(edts) = self.find(track, b"edts")? else {return Ok(time)};
    let edit = self.required(edts, b"elst")?;
    let header = self.field::<8>(edit, 0)?;
    let count = u32be(&header[4..]);
    check(header[0] <= 1 && (1..=2).contains(&count))?;
    let mut body = edit.skip(8)?;
    for i in 0..count {
      let (duration, start, rate) = if header[0] == 1 {
        let row = self.field::<20>(body, 0)?;
        body = body.skip(20)?;
        (u64be(&row), u64be(&row[8..]) as i64, u32be(&row[16..]))
      } else {
        let row = self.field::<12>(body, 0)?;
        body = body.skip(12)?;
        (u64::from(u32be(&row)), i64::from(u32be(&row[4..]) as i32), u32be(&row[8..]))
      };
      check(rate == 0x10000 && duration > 0)?;
      if i + 1 < count {
        check(start == -1)?;
        time.lead = duration;
      } else {
        time.start = u64::try_from(start).map_err(|_| invalid())?;
        time.length = Some(duration);
      }
    }
    check(body.len() == 0)?;
    Ok(time)
  }

  fn rows(&mut self, body: Span, width: usize) -> Result<Rows> {
    let header = self.field::<8>(body, 0)?;
    check(u32be(&header) == 0)?;
    Rows::new(body.skip(8)?, u32be(&header[4..]), width)
  }

  fn samples(&mut self, desc: &Description) -> Result<Samples> {
    // The single sample entry must refer to this file. Never follow a URL/URN.
    let dinf = self.required(desc.minf, b"dinf")?;
    let refs = self.required(dinf, b"dref")?;
    check(self.field::<8>(refs, 0)? == 1u64.to_be_bytes() && self.field::<2>(desc.entry, 6)? == [0, 1])?;
    let mut entries = refs.skip(8)?;
    let (kind, url) = self.next(&mut entries)?.ok_or_else(invalid)?;
    check(&kind == b"url " && entries.len() == 0 && url.len() == 4 && self.field::<4>(url, 0)? == [0, 0, 0, 1])?;

    let mut table = desc.table;
    let (mut stts, mut stsc, mut stsz, mut offset) = (None, None, None, None);
    while let Some((kind, body)) = self.next(&mut table)? {
      match &kind {
        b"stts" => check(stts.replace(body).is_none())?,
        b"stsc" => check(stsc.replace(body).is_none())?,
        b"stsz" => check(stsz.replace(body).is_none())?,
        b"stco" => check(offset.replace((body, 4)).is_none())?,
        b"co64" => check(offset.replace((body, 8)).is_none())?,
        b"ctts" | b"stz2" | b"senc" | b"saiz" | b"saio" => return Err(invalid()),
        _ => {}
      }
    }
    let size = stsz.ok_or_else(invalid)?;
    let header = self.field::<12>(size, 0)?;
    let fixed_size = u32be(&header[4..]);
    let count = u32be(&header[8..]);
    check(u32be(&header) == 0 && count <= MAX_SAMPLES)?;
    let (offsets, width) = offset.ok_or_else(invalid)?;
    Ok(Samples {
      timing: self.rows(stts.ok_or_else(invalid)?, 8)?,
      chunks: self.rows(stsc.ok_or_else(invalid)?, 12)?,
      offsets: self.rows(offsets, width)?,
      sizes: Rows::new(size.skip(12)?, if fixed_size == 0 {count} else {0}, 4)?,
      walk: Walk { remaining: count, fixed_size, next_chunk: 1, ..Walk::default() },
    })
  }

  fn subtitle(&mut self, desc: &Description) -> Result<Option<Subtitle>> {
    if !matches!(&desc.handler, b"sbtl" | b"subt" | b"text") {
      return Ok(None);
    }
    match &desc.format {
      b"tx3g" => Ok(Some(Subtitle::Tx3g(self.field(desc.entry, 30)?))),
      b"wvtt" => {
        wvtt::check_config(self, desc.entry.skip(8)?)?;
        Ok(Some(Subtitle::WebVtt))
      }
      _ => Ok(None),
    }
  }

  fn render(&mut self, movie: &Movie, mut samples: Samples, time: Timeline, format: Subtitle, out: &mut impl Write) -> Result<()> {
    let mut buffer = Vec::new();
    let mut ticks = 0u64;
    let mut start = time.ms(0)?;
    let mut cue = 0;
    let mut vtt = wvtt::Cues::default();
    if let Subtitle::WebVtt = format {
      out.write_all(b"WEBVTT\n\n")?;
    }
    while let Some((sample, delta)) = samples.next(self, movie)? {
      ticks += u64::from(delta);
      let end = time.ms(ticks)?;
      if end > start {
        buffer.resize(sample.len() as usize, 0);
        if !buffer.is_empty() {
          self.read(sample, &mut buffer)?;
        }
        match &format {
          Subtitle::Tx3g(style) if !buffer.is_empty() => write_sample(out, &buffer, style, start, end, &mut cue)?,
          Subtitle::Tx3g(_) => {}
          Subtitle::WebVtt => vtt.sample(out, &buffer, start, end)?,
        }
      }
      start = end;
    }
    vtt.flush(out, start)
  }
}

fn decode_text(bytes: &[u8]) -> Result<Cow<'_, str>> {
  if bytes.starts_with(&[0xfe, 0xff]) || bytes.starts_with(&[0xff, 0xfe]) {
    check(bytes.len() % 2 == 0)?;
    let le = bytes[0] == 0xff;
    let units = bytes[2..].chunks_exact(2).map(|pair| {
      if le {u16::from_le_bytes([pair[0], pair[1]])} else {u16be(pair)}
    });
    let text = char::decode_utf16(units).collect::<std::result::Result<String, _>>().map_err(|_| invalid())?;
    return Ok(Cow::Owned(text));
  }
  let utf8 = bytes.strip_prefix(&[0xef, 0xbb, 0xbf]).unwrap_or(bytes);
  std::str::from_utf8(utf8).map(Cow::Borrowed).map_err(|_| invalid())
}

fn segment(out: &mut impl Write, text: &str, flags: u8) -> Result<()> {
  if text.is_empty() {
    return Ok(());
  }
  check(flags & !7 == 0)?;
  for (flag, open) in [(1, b"<b>"), (2, b"<i>"), (4, b"<u>")] {
    if flags & flag != 0 {
      out.write_all(open)?;
    }
  }
  if text.contains('\r') {
    out.write_all(text.replace("\r\n", "\n").replace('\r', "\n").as_bytes())?;
  } else {
    out.write_all(text.as_bytes())?;
  }
  for (flag, close) in [(4, b"</u>"), (2, b"</i>"), (1, b"</b>")] {
    if flags & flag != 0 {
      out.write_all(close)?;
    }
  }
  Ok(())
}

fn styled(out: &mut impl Write, text: &str, extra: &[u8], default: &[u8; 8]) -> Result<()> {
  // Support ordered, non-overlapping face-style runs. Fonts, colours, highlights
  // and other modifiers go to FFmpeg so unsupported formatting is never silently dropped.
  check(extra.len() >= 10 && u32be(extra) as usize == extra.len() && &extra[4..8] == b"styl")?;
  check(extra.len() == 10 + usize::from(u16be(&extra[8..])) * 12)?;
  let mut chars = text.chars();
  let mut index = 0;
  for record in extra[10..].chunks_exact(12) {
    let first = u16be(record);
    let last = u16be(&record[2..]);
    check(first >= index && last >= first && record[4..6] == default[..2] && record[7..] == default[3..])?;
    // Style offsets count Unicode characters, not bytes. Advance one iterator across all runs.
    for (end, flags) in [(first, default[2]), (last, record[6])] {
      let rest = chars.as_str();
      if end > index {
        chars.nth(usize::from(end - index - 1)).ok_or_else(invalid)?;
        segment(out, &rest[..rest.len() - chars.as_str().len()], flags)?;
      }
      index = end;
    }
  }
  segment(out, chars.as_str(), default[2])
}

fn write_sample(out: &mut impl Write, sample: &[u8], style: &[u8; 8], start: i64, end: i64, cue: &mut u32) -> Result<()> {
  check(sample.len() >= 2)?;
  let length = usize::from(u16be(sample));
  check(length <= sample.len() - 2)?;
  if length == 0 {
    return Ok(());
  }
  let text = decode_text(&sample[2..2 + length])?;
  check(!text.contains('\0'))?;
  let extra = &sample[2 + length..];
  *cue += 1;
  writeln!(out, "{cue}\n{} --> {}", Timestamp::Srt(start), Timestamp::Srt(end))?;
  if extra.is_empty() {
    segment(out, text.trim_matches(['\r', '\n']), style[2])?;
  } else {
    styled(out, &text, extra, style)?;
  }
  out.write_all(b"\n\n")
}

pub(super) fn extract_subtitle(file: File, index: usize) -> Result<Option<PathBuf>> {
  let mut input = Input::new(file)?;
  let movie = input.movie()?;
  let Some(&track) = movie.tracks.get(index) else { return Ok(None) };
  let desc = input.description(track)?;
  let Some(format) = input.subtitle(&desc)? else { return Ok(None) };
  let ext = match format { Subtitle::Tx3g(_) => "srt", Subtitle::WebVtt => "vtt" };
  let samples = input.samples(&desc)?;
  let time = input.timeline(track, movie.scale, desc.scale)?;
  write_temp(index, ext, |out| input.render(&movie, samples, time, format, out)).map(Some)
}

#[cfg(test)]
mod tests;
