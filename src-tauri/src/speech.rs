//! Practice speech uses only installed Windows voices. The renderer owns playback and stop.

use tauri::ipc::Response;

#[derive(serde::Serialize)]
pub struct SpeechVoice {
  pub id: String,
  pub name: String,
}

#[tauri::command]
pub async fn speech_voices(lang: String) -> Result<Vec<SpeechVoice>, String> {
  #[cfg(windows)]
  {
    Ok(native::voices(&lang).await?.into_iter().map(|(voice, _)| voice).collect())
  }
  #[cfg(not(windows))]
  {
    let _ = lang;
    Err("unsupported".into())
  }
}

/// Returns an in-memory WAV. Never plays audio or forwards system errors or input to logs.
#[tauri::command]
pub async fn speech_synthesize(
  lang: String,
  text: String,
  voice: Option<String>,
  slow: bool,
) -> Result<Response, String> {
  #[cfg(windows)]
  {
    let text = checked_text(&text)?;
    let bytes = native::synthesize(&lang, text, voice.as_deref(), slow).await?;
    Ok(Response::new(bytes))
  }
  #[cfg(not(windows))]
  {
    let _ = (lang, text, voice, slow);
    Err("unsupported".into())
  }
}

#[cfg(any(windows, test))]
fn checked_text(text: &str) -> Result<&str, &'static str> {
  let text = text.trim();
  if text.chars().nth(500).is_some() {
    return Err("too-long");
  }
  if text.is_empty() || text.contains('\0') {
    return Err("failed");
  }
  Ok(text)
}

#[cfg(any(windows, test))]
fn locale(lang: &str) -> Result<&'static str, &'static str> {
  // Match full tags. A generic "zh" match would mix Mandarin and Cantonese.
  match lang {
    "ja" => Ok("ja-JP"),
    "zh-CN" | "zh-Hans" => Ok("zh-CN"),
    "zh-TW" | "zh-Hant" => Ok("zh-TW"),
    "yue" => Ok("zh-HK"),
    "vi" => Ok("vi-VN"),
    _ => Err("unsupported"),
  }
}

#[cfg(windows)]
mod native {
  use super::{locale, SpeechVoice};
  use std::time::Duration;
  use tokio::{sync::Semaphore, time::timeout};
  use windows::core::{Error, Result as WinResult, HSTRING};
  use windows::Media::SpeechSynthesis::{SpeechSynthesizer, VoiceInformation};
  use windows::Storage::Streams::DataReader;

  // A second request can replace a stopped one while Windows is still producing its stream.
  // Never queue an unbounded backlog of obsolete sentences.
  static SYNTHESIS: Semaphore = Semaphore::const_new(2);
  static ENUMERATION: Semaphore = Semaphore::const_new(4);
  const MAX_BYTES: u64 = 16 * 1024 * 1024;
  const MAX_SECONDS: u64 = 180;
  type Voice = (SpeechVoice, VoiceInformation);

  fn installed(locale: &str) -> WinResult<Vec<Voice>> {
    let all = SpeechSynthesizer::AllVoices()?;
    let default = SpeechSynthesizer::DefaultVoice().and_then(|v| v.Id()).ok();
    let mut voices = Vec::new();
    for index in 0..all.Size()? {
      let info = all.GetAt(index)?;
      if !info.Language()?.to_string_lossy().eq_ignore_ascii_case(locale) {
        continue;
      }
      let id = info.Id()?;
      let voice = SpeechVoice { id: id.to_string_lossy(), name: info.DisplayName()?.to_string_lossy() };
      if Some(&id) == default.as_ref() {
        voices.insert(0, (voice, info));
      } else {
        voices.push((voice, info));
      }
    }
    Ok(voices)
  }

  pub(super) async fn voices(lang: &str) -> Result<Vec<Voice>, &'static str> {
    let locale = locale(lang)?;
    // Windows may load voice packages on first access. Keep synchronous discovery off Tokio.
    let permit = ENUMERATION.try_acquire().map_err(|_| "failed")?;
    let task = tauri::async_runtime::spawn_blocking(move || {
      let _permit = permit;
      installed(locale)
    });
    match timeout(Duration::from_secs(10), task).await {
      Ok(Ok(Ok(voices))) => Ok(voices),
      _ => Err("failed"),
    }
  }

  fn select<'a>(voices: &'a [Voice], requested: Option<&str>) -> Result<&'a VoiceInformation, &'static str> {
    voices
      .iter()
      .find(|(voice, _)| Some(voice.id.as_str()) == requested)
      .or_else(|| voices.first())
      .map(|(_, info)| info)
      .ok_or("no-voice")
  }

  pub(super) async fn synthesize(
    lang: &str,
    text: &str,
    requested: Option<&str>,
    slow: bool,
  ) -> Result<Vec<u8>, &'static str> {
    let _permit = SYNTHESIS.try_acquire().map_err(|_| "failed")?;
    let voices = voices(lang).await?;
    let voice = select(&voices, requested)?;
    let wav = render(voice, text, slow).await.map_err(|_| "failed")?;
    if !valid_wav(&wav) {
      return Err("failed");
    }
    Ok(wav)
  }

  async fn render(voice: &VoiceInformation, text: &str, slow: bool) -> WinResult<Vec<u8>> {
    let synth = SpeechSynthesizer::new()?;
    synth.SetVoice(voice)?;
    // A disappearing voice must never cause Windows to substitute the system language.
    if synth.Voice()?.Id()? != voice.Id()? {
      return Err(Error::empty());
    }
    synth.Options()?.SetSpeakingRate(if slow { 0.8 } else { 1.0 })?;
    let operation = synth.SynthesizeTextToStreamAsync(&HSTRING::from(text))?;
    let stream = timeout(Duration::from_secs(20), operation.clone()).await.map_err(|_| {
      let _ = operation.Cancel();
      Error::empty()
    })??;

    let size = stream.Size()?;
    if !(1..=MAX_BYTES).contains(&size) {
      return Err(Error::empty());
    }
    let reader = DataReader::CreateDataReader(&stream.GetInputStreamAt(0)?)?;
    let load = reader.LoadAsync(size as u32)?;
    let read = timeout(Duration::from_secs(5), load.clone()).await.map_err(|_| {
      let _ = load.Cancel();
      Error::empty()
    })??;
    if u64::from(read) != size {
      return Err(Error::empty());
    }
    let mut bytes = vec![0; size as usize];
    reader.ReadBytes(&mut bytes)?;
    Ok(bytes)
  }

  // WinRT can produce a valid header with almost no audio. Measure sample frames, allowing
  // for WAV metadata chunks and different sample rates, and reject truncated payloads.
  fn valid_wav(bytes: &[u8]) -> bool {
    let Ok(reader) = hound::WavReader::new(bytes) else { return false };
    let spec = reader.spec();
    let rate = u64::from(spec.sample_rate);
    let frames = u64::from(reader.duration());
    let payload = u64::from(reader.len()) * u64::from(spec.bits_per_sample / 8);
    rate > 0 && frames * 10 >= rate && frames <= MAX_SECONDS * rate && payload <= reader.into_inner().len() as u64
  }

  #[cfg(test)]
  mod tests {
    use super::*;
    use crate::speech::{speech_synthesize, speech_voices};
    use tauri::ipc::{InvokeResponseBody, IpcResponse};

    fn pcm(frames: u32) -> Vec<u8> {
      let mut bytes = std::io::Cursor::new(Vec::new());
      let spec = hound::WavSpec {
        channels: 2,
        sample_rate: 1000,
        bits_per_sample: 16,
        sample_format: hound::SampleFormat::Int,
      };
      let mut writer = hound::WavWriter::new(&mut bytes, spec).unwrap();
      for _ in 0..frames * 2 {
        writer.write_sample(1_i16).unwrap();
      }
      writer.finalize().unwrap();
      bytes.into_inner()
    }

    #[test]
    fn checks_decoded_duration_and_complete_frames() {
      assert!(!valid_wav(b"invalid"));
      assert!(!valid_wav(&pcm(99)));
      let mut shortest = pcm(100);
      assert!(valid_wav(&shortest));
      shortest.pop();
      assert!(!valid_wav(&shortest));
      assert!(valid_wav(&pcm(180_000)));
      assert!(!valid_wav(&pcm(180_001)));
    }

    // Decode every frame of the raw IPC response in memory. No player or output device.
    async fn measure(lang: &str, text: &str, id: &str, slow: bool) -> f64 {
      let response = speech_synthesize(lang.into(), text.into(), Some(id.into()), slow).await.unwrap();
      let InvokeResponseBody::Raw(wav) = response.body().unwrap() else { panic!("expected binary WAV") };
      let mut reader = hound::WavReader::new(&wav[..]).unwrap();
      let mut nonzero = false;
      for sample in reader.samples::<i32>() {
        nonzero |= sample.unwrap() != 0;
      }
      assert!(nonzero);
      f64::from(reader.duration()) / f64::from(reader.spec().sample_rate)
    }

    #[tokio::test]
    async fn installed_voices_and_silent_synthesis() {
      assert_eq!(select(&[], None).err(), Some("no-voice"));
      let all = SpeechSynthesizer::AllVoices().unwrap();
      let default = SpeechSynthesizer::DefaultVoice().ok();
      for (lang, text) in [
        ("ja", "今日は良い天気なので、友達と公園まで歩いて行きます。"),
        ("zh-CN", "今天天气很好，我和朋友一起去公园散步。"),
        ("zh-TW", "今天天氣很好，我和朋友一起去公園散步。"),
        ("yue", "今日天氣好好，我同朋友一齊去公園散步。"),
        ("vi", "Hôm nay trời đẹp nên tôi cùng bạn đi bộ đến công viên."),
      ] {
        let list = speech_voices(lang.into()).await.unwrap();
        let voices = voices(lang).await.unwrap();
        let expected = locale(lang).unwrap();
        let count = (0..all.Size().unwrap())
          .filter(|&i| all.GetAt(i).unwrap().Language().unwrap().to_string_lossy().eq_ignore_ascii_case(expected))
          .count();
        assert_eq!(list.len(), count);
        if let Some(default) = &default {
          if default.Language().unwrap().to_string_lossy().eq_ignore_ascii_case(expected) {
            assert_eq!(list[0].id, default.Id().unwrap().to_string_lossy());
          }
        }
        let Some(first) = list.first() else {
          let error = speech_synthesize(lang.into(), text.into(), None, false).await.err();
          assert_eq!(error.as_deref(), Some("no-voice"));
          eprintln!("{lang} no-voice");
          continue;
        };
        for (voice, (_, info)) in list.iter().zip(&voices) {
          assert!(!voice.name.is_empty());
          assert!(info.Language().unwrap().to_string_lossy().eq_ignore_ascii_case(expected));
          assert_eq!(select(&voices, Some(&voice.id)).unwrap(), info);
        }
        assert_eq!(select(&voices, None).unwrap(), &voices[0].1);
        assert_eq!(select(&voices, Some("unavailable")).unwrap(), &voices[0].1);
        let normal = measure(lang, text, "unavailable", false).await;
        let slow = measure(lang, text, &first.id, true).await;
        eprintln!("{lang} normal={normal:.3}s slow={slow:.3}s");
        assert!(normal >= 0.1 && slow >= 1.15 * normal);
        if lang == "ja" {
          let long = "今日は良い天気です。".repeat(50);
          assert_eq!(long.chars().count(), 500);
          let seconds = measure(lang, &long, &first.id, true).await;
          eprintln!("{lang} 500 characters slow={seconds:.3}s");
          assert!((0.1..=MAX_SECONDS as f64).contains(&seconds));
        }
      }
    }
  }
}

#[cfg(test)]
mod tests {
  use super::*;

  #[test]
  fn exact_study_locales_keep_cantonese_separate() {
    assert_eq!(locale("ja"), Ok("ja-JP"));
    assert_eq!(locale("vi"), Ok("vi-VN"));
    assert_eq!(locale("yue"), Ok("zh-HK"));
    assert_eq!(locale("zh-CN"), Ok("zh-CN"));
    assert_eq!(locale("zh-TW"), Ok("zh-TW"));
    assert_eq!(locale("zh-Hans"), locale("zh-CN"));
    assert_eq!(locale("zh-Hant"), locale("zh-TW"));
    assert_eq!(locale("zh"), Err("unsupported"));
    assert_eq!(locale("en"), Err("unsupported"));
  }

  #[test]
  fn trims_and_bounds_unicode_scalars() {
    assert_eq!(checked_text(" \n\t"), Err("failed"));
    assert_eq!(checked_text("a\0b"), Err("failed"));
    let full = "𠮷".repeat(500);
    assert_eq!(checked_text(&format!("  {full}\n")), Ok(full.as_str()));
    assert_eq!(checked_text(&format!("{full}字")), Err("too-long"));
  }

  #[tokio::test]
  async fn errors_are_fixed_codes_even_for_invalid_inputs() {
    let unavailable = speech_voices("unknown".into()).await.err();
    assert_eq!(unavailable.as_deref(), Some("unsupported"));
    for (text, code) in [(" ".into(), "failed"), ("字".repeat(501), "too-long")] {
      let error = speech_synthesize("ja".into(), text, None, false).await.err();
      assert_eq!(error.as_deref(), Some(if cfg!(windows) { code } else { "unsupported" }));
    }
  }
}
