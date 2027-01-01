<div align="center">

<img src="renderer/public/images/logo.png" width="96" alt="Miteiru logo"/>

# Miteiru 見ている

**Learn Japanese, Mandarin, Cantonese and Vietnamese from what you watch.**

A free desktop video player with interactive subtitles for Windows, macOS and Linux.<br/>
Click a word to look it up, replay the line and save a sentence to Anki.

[![Latest release](https://img.shields.io/github/v/release/hockyy/miteiru?color=7c3aed&label=release)](https://github.com/hockyy/miteiru/releases/latest)
[![Downloads](https://img.shields.io/github/downloads/hockyy/miteiru/total?color=2563eb)](https://github.com/hockyy/miteiru/releases)
[![Stars](https://img.shields.io/github/stars/hockyy/miteiru?color=eab308)](https://github.com/hockyy/miteiru/stargazers)
[![Platforms](https://img.shields.io/badge/platform-Windows%20%7C%20macOS%20%7C%20Linux-0ea5e9)](#download)
[![License: CC BY-NC-SA 4.0](https://img.shields.io/badge/license-CC%20BY--NC--SA%204.0-64748b)](LICENSE.md)

**[Download Miteiru](https://miteiru.hocky.id/#download)** · **[Try a subtitle](https://miteiru.hocky.id/)** · **[Watch the 36-second tour](https://youtu.be/-yslFBRBM2c)**
</div>

**Need a first video?** [The Seaside Train](https://miteiru.hocky.id/seaside-train) is an 18-second reading exercise. Drop the free MKV into Miteiru, choose Japanese, Mandarin, Cantonese or Vietnamese and set English as the second track. Try clicking the word for “train” as it crosses the bridge.

## Why Miteiru?

- **Stay with the scene.** When you see 天気 in a Japanese subtitle, click it to read てんき and see “weather”. Press **R** to hear the whole line again. You can open 気 to see how to write it, then watch for it in another word like 元気.
- **Look up English, too.** Choose English as the **Translation** track and click a word. Download **English dictionary and notes** once to look up words offline, explore related forms like *write*, *wrote* and *written*, and save personal notes. You can also find the pack in **Home → Downloads → Study notes**.
- **Your videos, your subtitles.** Drop in local files (MKV, MP4, HEVC, AV1, multiple audio tracks: anything [mpv](https://mpv.io) plays, with no converting) with `.srt`, `.ass`, `.vtt` or `.lrc` subtitles, or paste a YouTube link and pick one of its caption tracks.
- **Dictionaries stay on your computer.** JMdict, KANJIDIC, CC-CEDICT, CantoDict and VNEDict work offline once a language is downloaded. No account, no subscription, no server.
- **Learn with two subtitle tracks.** Keep a translation underneath the dialogue. Mark words you recognize, review them with flashcards or [send a sentence to Anki](https://miteiru.hocky.id/sentence-mining).

| Try a lesson | What to listen for |
| --- | --- |
| [Japanese with furigana](https://miteiru.hocky.id/learn-japanese-with-anime) | How 見た leads back to 見る in the dictionary |
| [Mandarin with pinyin](https://miteiru.hocky.id/learn-mandarin) | Why 不 changes tone in 不贵 and 不远 |
| [Cantonese with Jyutping](https://miteiru.hocky.id/learn-cantonese) | How spoken Cantonese differs from written Chinese subtitles |
| [Vietnamese with VNEDict](https://miteiru.hocky.id/learn-vietnamese) | When two syllables belong together, as in đi bộ |

## Features

<img src="https://github.com/user-attachments/assets/3d326302-5b88-4411-afbf-d90999751239" alt="Click any word, pitch accent, every conjugation, kanji broken down"/>
<img src="https://github.com/user-attachments/assets/9039a77d-8b6e-4810-8a22-53511fff1553" alt="Colour what you know, flashcards, one-click Anki cards, karaoke lyrics"/>
<img src="https://github.com/user-attachments/assets/027c8bd5-215f-4dcc-8193-99e43d827bec" alt="Two subtitles at once, every line on the seek bar, settings in plain words, fonts for every script"/>
<img src="https://github.com/user-attachments/assets/28ec9537-8f24-404b-bdde-3feb6d24ced9" alt="Local files and YouTube, AI translations, dictionaries offline, sync with a GitHub Gist"/>

<details>
<summary><b>Everything else</b></summary>

- `[` / `]` shift a subtitle's timing when it's out of sync.
- Lyrics search on [LRCLIB](https://lrclib.net) for music videos.
- Optional AI translations (formal, neutral or casual, with grammar notes), using your own OpenRouter key.
- Notes on words, a vocabulary sidebar, and syncing your progress through a GitHub Gist.
- Bundled subtitle fonts (Noto Sans JP, SC and TC), or any font installed on your computer.
- Choose **Original ASS** on either subtitle track to keep its colors, positioning and fonts, including fonts embedded in ASS or SSA files and attached to MKV videos. Words in the main subtitles and English translations stay clickable. Choose **Miteiru** to use your own subtitle settings.
- **Live captions** on Home opens the same tab as **Study → Live captions**. Click a word, search the last 100 lines, or copy just the matches in chronological order. **Add to Read** selects a line without replacing your text. History stays in memory after Stop until you clear it or quit. In the video player, open **History** beside the caption controls.
- On Windows, start captions and choose **Float** to keep them above a stream in another app. Drag the words to move them. Hover to switch **Motion** off, close the window or stop listening. **Click-through** in Study or the player's caption settings lets you use the controls underneath. Turn it off there to move the window again.
- Choose **Floating caption font** in Study → Live captions or the player's live caption settings. Preview built-in fonts, search installed fonts or type a family name. Hover over the floating window to switch built-in fonts while listening. Miteiru remembers the choice separately from your regular subtitles. Choose **Fredoka** to restore the default.
- System captions are the default on Windows and Apple silicon Macs with macOS 26 or later. On Windows, choose **System audio** (the default playback device), **Apps** (one or more apps with audio sessions), or **Microphone** (one input) to use local recognition. A browser shares audio across its tabs. Start playback and use **Refresh** if an app is missing.
- For local captions, select Japanese, Cantonese or Chinese (Mandarin) on Home. Choose a source in **Live captions** or the player's **Caption settings**, then press Start. Recognition runs on this PC. Spoken Cantonese uses Hong Kong Traditional characters. Stop before changing the source. Leaving Study and Video stops local capture.
- Pick **SenseVoice Small** (standard for all three languages) or the alternative for your language in **Caption model**. SenseVoice-s-Yue targets conversational Cantonese, SenseVoice TW targets Taiwanese Mandarin with English, and SenseVoice Cabin R2 is an experimental option for Japanese. The Cantonese and Mandarin alternatives omit punctuation.
- Download one model in the source picker or **Home → Downloads → Live captions**. Each [pack](docs/whats-new/8.12.1.md) also works with **Install from a file**. Windows Live Captions works without these downloads. Captions require the [x64 .NET Desktop Runtime](https://dotnet.microsoft.com/download/dotnet/10.0) (8 or later). Use Windows 11 for individual app capture.
- The local meter shows **Quiet**, **Audio** or **Voice** for your selected input. If you select multiple apps, the meter follows their combined audio. Windows and Apple system captions show **Words** when a caption arrives.

</details>

## Download

<div align="center">
<a href="https://github.com/hockyy/miteiru/releases/latest"><img width="9%" src="https://github.com/user-attachments/assets/16dc7cea-a70b-43ec-bb9e-01d7ef5c57ea" alt="kiwi"/></a>
<a href="https://github.com/hockyy/miteiru/releases/latest"><img width="60%" src="https://github.com/user-attachments/assets/4262c051-270c-43db-a701-3d6807de4696" alt="Download Miteiru"/></a>
<a href="https://github.com/hockyy/miteiru/releases/latest"><img width="7%" src="https://github.com/user-attachments/assets/644a8c51-06d8-4895-9940-d2f66156e622" alt="pomegranate"/></a>
</div>

Choose your platform on the **[official download page](https://miteiru.hocky.id/#download)** or go straight to **[GitHub Releases](https://github.com/hockyy/miteiru/releases/latest)**.

| Platform | File | Note |
| --- | --- | --- |
| Windows 10/11 x64 | `Miteiru_<version>_x64-setup.exe` | [Check the file against GitHub](https://miteiru.hocky.id/#check-windows) before opening it. [Windows setup and SmartScreen help](https://miteiru.hocky.id/install-windows). |
| macOS (Apple silicon) | `Miteiru_<version>_aarch64.dmg` | Open the disk image and drag Miteiru into Applications. With [Miteiru’s Homebrew tap](https://github.com/hockyy/homebrew-tap), run `brew install --cask hockyy/tap/miteiru`. |
| Linux | `Miteiru_<version>_amd64.deb` or `.AppImage` | Built on Ubuntu 22.04. Video plays through the system's libmpv: the `.deb` installs it; for the AppImage, install `libmpv2` (or `libmpv1` on Ubuntu 22.04). |

Upgrading from 7.x keeps your words, notes and settings: Miteiru 8 reads the same data folder.

For manual updates, save your work, close Miteiru and install the new version. Keep your app data if prompted.

[Privacy and optional online services](https://miteiru.hocky.id/privacy) · [Report an AI response](https://miteiru.hocky.id/privacy#report) · [Press kit](https://miteiru.hocky.id/about#press)

<details>
<summary>macOS: what the warning looks like</summary>

![The macOS dialog about an unidentified developer](https://github.com/hockyy/miteiru/assets/19528709/a440a119-49cf-45f1-8c42-93289d20e01e)

</details>

## Quick start

1. Open Miteiru and pick your language. Its dictionaries download the first time you use it (sizes [below](#languages)).
2. Drag a video into the window (with its subtitle files, if you have them), or paste a YouTube link with **Ctrl+V**.
3. In the subtitle picker, your language goes on top and English underneath. Change either if you like.
4. Click any word. **R** repeats the line, **X** opens the settings, **Z** shows the controls and **Ctrl+H** goes home. Every shortcut is listed on the home screen.

> [!TIP]
> - Miteiru reads common text subtitles in MKV and MP4 files directly. [yt-dlp](https://github.com/yt-dlp/yt-dlp) retrieves YouTube captions. The optional FFmpeg tools prepare YouTube audio clips for transcription and handle extra subtitle formats. Check **Home → Downloads → Media tools**.
> - **Anime subtitles:** many Japanese ones are on [kitsunekko](https://kitsunekko.net/).

## Languages

| | 🇯🇵 Japanese | 🇨🇳 Mandarin | 🇭🇰 Cantonese | 🇻🇳 Vietnamese |
| --- | --- | --- | --- | --- |
| Words split by | Miteiru's tokenizer (IPADIC) | Miteiru's tokenizer (Mandarin word list) | Miteiru's tokenizer (Cantonese word list) | Longest match |
| Readings | Furigana, romaji | Pinyin | Jyutping | |
| Dictionary | JMdict, KANJIDIC | CC-CEDICT | CantoDict | VNEDict |
| Extras | Pitch accent, conjugations, kanji strokes | Simplified and traditional, hanzi strokes | Tone marks | A meaning under every word |

**Core dictionaries download on first use** from the same release as the app and stay on your computer.

| Language | Download |
| --- | --- |
| Japanese (dictionaries, kanji, WaniKani levels, tokenizer) | 30 MB |
| Chinese (Mandarin) | 12.7 MB, plus the 10.9 MB hanzi stroke data it shares with Cantonese |
| Cantonese | 8.1 MB, plus the same hanzi stroke data |
| Vietnamese | 0.6 MB |

For **offline installation**, copy the `Miteiru-language-<name>.mtrpack` files from the [release](https://github.com/hockyy/miteiru/releases) that matches your app version. Select each one under **Home → Downloads → Install from a file…**. A full build with `bun run tauri:build:full` includes the core dictionaries.

More detail in [README_LANGUAGES.md](README_LANGUAGES.md).

### Translate and practice

Choose Japanese and open **Study a text**. Under **Tools → Translate**, type an English sentence. **Word by word · Offline** shows possible Japanese meanings as you type, including notes for words like “the”.

On Windows x64, install an [offline translator](docs/OFFLINE_TRANSLATION.md) for **Japanese, Cantonese or Mandarin** from **Home → Downloads → Translation** or directly in Study. Type English to see a translation as you pause. Press **Ctrl+Enter** for an immediate result. The Mandarin pack supports both Simplified and Traditional characters.

For corrections, select **Practice** at the top of Study, write a sentence or request one, then try translating it. Mixed-language attempts are welcome. Use the [assistant inbox](docs/TRANSLATION_PRACTICE.md) or OpenRouter to get feedback. Hover over a correction to see which phrases go together, or select it to see why the wording changed.

### Subtitle a clip

Choose Japanese and open **Subtitle a clip**. Each line plays with its Japanese subtitle already visible. Translate it into English or Indonesian, compare your version with the clip’s, then watch with your own subtitles. [How it works, and how to add clips](docs/SUBTITLING_PRACTICE.md).

### Study a word offline

The [spoken dictionary](docs/SPOKEN_DICTIONARY.md) adds everyday phrases, internet slang and gaming vocabulary to Japanese, Cantonese and Mandarin. These study features work without an API key.

- **My Notes** has optional [study packs](docs/STUDY_PACKS.md) with over 6,000 lessons per language. In **Home → Downloads**, download a pack under **Optional study notes**. Click a word and choose **Edit a copy** to make a lesson your own. **Check for pack updates** lets you update the content separately from the app.
- **Study a text → Tools → Characters** lets you explore [kanji and hanzi](docs/RADICAL_DATA.md). Compare 清 and 情 to see how 青 contributes a sound clue. Follow the parts, try a word in a sentence or practice identifying radicals.
- **Study a text → Tools → Grammar** lets you search Japanese patterns by form, romaji or meaning and filter by JLPT level. When **Grammar in this line** appears, choose **Save line** to practice with that sentence later.

## FAQ

<details>
<summary><b>Is it really free?</b></summary>

Yes: no account, no ads, no subscription. Miteiru is licensed under [CC BY-NC-SA 4.0](LICENSE.md): you may share and adapt it for non-commercial use, with credit, under the same license.

</details>

<details>
<summary><b>Does it need the internet?</b></summary>

After you install a language pack, local videos, subtitles and dictionary lookups work offline. The optional Windows translation packs also run offline. Downloads, YouTube, OpenRouter, lyrics search and optional sync use the internet.

</details>

<details>
<summary><b>Can an AI assistant find videos for me?</b></summary>

Yes. Claude and other AI apps that take MCP servers can search YouTube for videos in your language, check how many of their words you've saved, and open the one you pick in Miteiru with its subtitles set up. **Settings → AI → AI assistants** shows the command to add and copies it. Miteiru needs to be open while they work. Details, and the local API for other programs: [docs/LOCAL_API.md](docs/LOCAL_API.md).

</details>

<details>
<summary><b>The YouTube subtitle list is empty</b></summary>

The subtitle picker says why. Usually yt-dlp is missing or outdated. Put a current `yt-dlp` in Miteiru's tools folder or on your PATH, then load the link again.

</details>

<details>
<summary><b>Found a bug or have an idea?</b></summary>

[Open an issue](https://github.com/hockyy/miteiru/issues/new/choose) or start a thread in [Discussions](https://github.com/hockyy/miteiru/discussions).

</details>

## Support Miteiru

If Miteiru helps you learn, **[give it a ⭐](https://github.com/hockyy/miteiru/stargazers)**: stars are how other learners find it. Telling your study group, class or Discord server about it helps even more.

## For developers

Miteiru uses [Tauri](https://tauri.app), a Next.js interface in the system webview, a Rust shell (`src-tauri/`) and [libmpv](https://mpv.io) for video.

Install [Bun](https://bun.com/docs/installation), stable **Rust** and [Tauri's system dependencies](https://tauri.app/start/prerequisites/) (on Linux also `libmpv-dev`). Use the Bun version pinned by `packageManager` in [package.json](package.json). CI and release builds read the same pin. Building and running Miteiru needs no separate Node.js installation.

`script:initrepo` downloads language assets from the [assets release](https://github.com/hockyy/miteiru/releases/tag/assets) into `renderer/public/language-assets`. Windows and macOS builds fetch a pinned LGPL libmpv on their own.

```bash
bun install --frozen-lockfile
bun run script:initrepo
bun run dev              # the app with hot reload
bun run build            # installers for this OS (NSIS, DMG, or deb and AppImage)
bun run lint
bun run test             # builds the Rust addon before running the tests
```

`bun run build` includes the Live Captions helper on Windows and macOS. To build just the helper, run `bun run build:live-captions`. For dependency updates, `bun run update:safe` considers versions published at least seven days ago.

To build the separate Windows x64 packs, run `bun run build:local-captions`. The command verifies and packages INT8 [SenseVoiceSmall](https://huggingface.co/FunAudioLLM/SenseVoiceSmall) by FunAudioLLM / FunASR, Alibaba Group, and three fine-tunes. Each archive in `dist/captions/` includes Silero VAD, [sherpa-onnx](https://github.com/k2-fsa/sherpa-onnx), ONNX Runtime, credits and licences. The app checks archives against `scripts/captions-packs.json` and verifies the installed files before starting local recognition. Individual app capture uses Windows process loopback (build 20348 or later). The picker identifies apps by process tree, so closing a selected app stops capture.

Language assets:

```bash
bun run script:download-language-assets
bun run script:pack-language-assets
bun run script:unpack-language-assets
bun run script:download-language-assets mandarin han-character-core
```

`bun run tauri:build` includes the spoken dictionary and language pack manifest. `bun run build:language-packs` writes core dictionaries and study packs to `dist/language-packs/`. The full build also bundles the core dictionaries. `MITEIRU_FORCE_ASSET_DOWNLOAD=1` redownloads existing zips. See [releasing](docs/RELEASING.md), [data formats](docs/DATA_FORMAT.md), [adding a dataset](docs/ADDING_DATA.md) and [building study packs](docs/STUDY_PACKS.md). Contributions are welcome under the [contribution guidelines](CONTRIBUTING.md).

## Credits and license

Chinese subtitle conversions use an in-house Rust port of [opencc-js 1.4.1](https://github.com/nk2028/opencc-js) (MIT and Apache-2.0).

Dictionary data comes from JMdict and KANJIDIC ([EDRDG](https://www.edrdg.org/)), CC-CEDICT, CantoDict, VNEDict, KanjiVG and Make Me a Hanzi, each under its own license. Some 2,300 Vietnamese words that VNEDict lacks come from [Wiktionary](https://en.wiktionary.org/wiki/Category:Vietnamese_lemmas) through [kaikki.org](https://kaikki.org/dictionary/Vietnamese/), shortened, under CC BY-SA 4.0. Some 1,200 Cantonese words that CantoDict lacks have the meaning of [CC-CEDICT](https://cc-cedict.org/), shortened, under CC BY-SA 4.0. Japanese pitch accents come from [Kanjium](https://github.com/mifunetoshiro/kanjium) and Mandarin HSK levels from [complete-hsk-vocabulary](https://github.com/drkameleon/complete-hsk-vocabulary) (MIT). Japanese JLPT levels come from Jonathan Waller's [JLPT Resources](http://www.tanos.co.uk/jlpt/) through [yomitan-jlpt-vocab](https://github.com/stephenmk/yomitan-jlpt-vocab), and word frequencies from [wordfreq](https://github.com/rspeer/wordfreq) by Robyn Speer; both are CC BY-SA 4.0, kept with their licence and notices in `renderer/public/study-data/japanese-levels/`. Video playback uses [libmpv](https://mpv.io) and [FFmpeg](https://ffmpeg.org) in their LGPL 2.1 builds; the licence text ships with the app.

The [character data credits](renderer/public/study-data/miteiru-radicals/NOTICE.txt) cover Unihan, BabelStone IDS, Shuowen, OpenCC and Rime Cantonese. The optional [AI-assisted study notes](docs/STUDY_PACKS.md#selection-evaluation-and-credits) are available under CC BY-SA 4.0.

The Japanese tokenizer is Miteiru's own Rust lattice and suffix engine, reading the existing IPADIC pack, JMdict and Your dictionary. Its kuromoji.js compatibility reference and IPADIC notices are in `native/rust/crates/miteiru-tokenizer/NOTICE`. The Apache-2.0 text ships beside them. See [the tokenizer design and evaluation](docs/JAPANESE_TOKENIZER.md).

Japanese kana and romaji conversion uses an in-house port of the MIT-licensed [WanaKana 5.3.1](https://github.com/WaniKani/WanaKana).

Miteiru is made by [Hocky Yudhiono](https://github.com/hockyy) and licensed under [CC BY-NC-SA 4.0](LICENSE.md). It is provided as is; use it at your own risk. Found a security issue? Email [miteiru@hocky.id](mailto:miteiru@hocky.id) or open an issue.
