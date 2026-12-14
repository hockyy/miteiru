//! ISO/IEC 14496-30 WebVTT. Each sample describes *all* cues on screen
//! until the next change, including cues that began in an earlier sample.
use super::{check, invalid, u32be, Input, Span, Timestamp, MAX_SAMPLE_BYTES, MAX_TRACK_BYTES};
use std::collections::VecDeque;
use std::io::{Read, Result, Seek, Write};

// Basic headers have no effect on timing or rendering. Leave styles, regions,
// timestamp maps and other sample-entry extensions to the compatibility path.
pub(super) fn check_config<R: Read + Seek>(input: &mut Input<R>, mut entry: Span) -> Result<()> {
  if let Some((kind, data)) = input.next(&mut entry)? {
    check(&kind == b"vttC" && entry.len() == 0 && data.len() <= 4096)?;
    let mut header = vec![0; data.len() as usize];
    input.read(data, &mut header)?;
    let text = std::str::from_utf8(&header).map_err(|_| invalid())?;
    let text = text.strip_prefix('\u{feff}').unwrap_or(text).trim_end();
    check(text.is_empty() || text == "WEBVTT")?;
  }
  Ok(())
}

// The sample is already bounded and in memory. Only ordinary 32-bit boxes
// are supported here. Never follow a length beyond its immediate parent.
fn next<'a>(bytes: &mut &'a [u8]) -> Result<(&'a [u8], &'a [u8])> {
  check(bytes.len() >= 8)?;
  let len = u32be(bytes) as usize;
  check((8..=bytes.len()).contains(&len))?;
  let (item, rest) = bytes.split_at(len);
  *bytes = rest;
  Ok((&item[4..8], &item[8..]))
}

struct Cue {
  start: i64,
  end: i64,
  body: Box<[u8]>,
}

impl Cue {
  fn write(&self, out: &mut impl Write) -> Result<()> {
    let mut bytes = &self.body[..];
    let (mut id, mut settings, mut payload) = (None, None, None);
    while !bytes.is_empty() {
      let (kind, field) = next(&mut bytes)?;
      let text = std::str::from_utf8(field).map_err(|_| invalid())?;
      // A field must never introduce another timing line or an extra cue.
      check(!text.contains('\0') && !text.contains("-->"))?;
      match kind {
        b"iden" => check(!text.contains(['\r', '\n']) && id.replace(text).is_none())?,
        b"sttg" => check(!text.contains(['\r', '\n']) && settings.replace(text).is_none())?,
        b"payl" => check(payload.replace(text).is_none())?,
        _ => return Err(invalid()), // e.g. ctim needs a separate internal time base
      }
    }
    let body = payload.ok_or_else(invalid)?.trim_end_matches(['\r', '\n']);
    check(!body.is_empty() && body.lines().all(|line| !line.is_empty() && !line.contains('\r')))?;
    if let Some(id) = id.filter(|s| !s.is_empty()) {
      writeln!(out, "{id}")?;
    }
    write!(out, "{} --> {}", Timestamp::Vtt(self.start), Timestamp::Vtt(self.end))?;
    if let Some(settings) = settings.filter(|s| !s.is_empty()) {
      write!(out, " {settings}")?;
    }
    writeln!(out, "\n{body}\n")
  }
}

#[derive(Default)]
pub(super) struct Cues {
  pending: VecDeque<Cue>,
  bytes: usize,
  output: u64,
}

impl Cues {
  pub(super) fn sample(&mut self, out: &mut impl Write, mut data: &[u8], start: i64, end: i64) -> Result<()> {
    let full = data.len();
    while !data.is_empty() {
      let (kind, body) = next(&mut data)?;
      if kind == b"vtte" {
        check(full == 8)?;
        break;
      }
      check(kind == b"vttc" && !body.is_empty())?;
      // Each previous cue can continue at most once in this interval. Exact
      // equality includes the ID and settings, so different speakers stay apart.
      if let Some(cue) = self.pending.iter_mut().find(|cue| cue.end == start && &*cue.body == body) {
        cue.end = end;
      } else {
        // A very long first cue can otherwise pin arbitrarily many later ones.
        self.bytes += body.len();
        check(self.pending.len() < 64 && self.bytes <= 4 * MAX_SAMPLE_BYTES as usize)?;
        self.pending.push_back(Cue {start, end, body: body.into()});
      }
    }
    self.flush(out, start)
  }

  pub(super) fn flush(&mut self, out: &mut impl Write, until: i64) -> Result<()> {
    // Serialize in start order even if a nested cue finishes before its parent.
    while self.pending.front().is_some_and(|cue| cue.end <= until) {
      let cue = self.pending.pop_front().unwrap();
      self.bytes -= cue.body.len();
      // 64 covers both maximum-width timestamps, arrow and separators.
      self.output += cue.body.len() as u64 + 64;
      check(self.output <= MAX_TRACK_BYTES)?;
      cue.write(out)?;
    }
    Ok(())
  }
}

#[cfg(test)]
mod tests {
  use super::*;

  #[test]
  fn output_budget_and_write_failure_stop_before_publishing_more_cues() {
    let sample = b"\0\0\0\x11vttc\0\0\0\x09paylx";
    let mut out = Vec::new();
    let mut capped = Cues {output: MAX_TRACK_BYTES - 64, ..Cues::default()};
    capped.sample(&mut out, sample, 0, 200).unwrap();
    assert_eq!(capped.flush(&mut out, 200).unwrap_err().kind(), std::io::ErrorKind::InvalidData);
    assert!(out.is_empty());

    let mut cues = Cues::default();
    let mut full = &mut [0; 3][..];
    cues.sample(&mut full, sample, 0, 200).unwrap();
    assert_eq!(cues.flush(&mut full, 200).unwrap_err().kind(), std::io::ErrorKind::WriteZero);
  }
}
