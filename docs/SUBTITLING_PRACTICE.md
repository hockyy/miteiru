# Subtitling practice

Choose Japanese on **Home** and open **Subtitle a clip**. Pick a clip to start translating.
The Japanese is already on the video and above your translation box. Its words are clickable.
Use the readings to follow fast speech, or click a word to look it up.

## Translate a line

1. The line plays as it opens. Choose **English** or **Indonesian** and type your subtitle. It appears on the video as you write.
2. Press **Enter** to compare. The clip's reference in that language stays hidden until you do. If the clip has no reference, **Enter** finishes the line.
3. Decide whether the meaning works. A different wording is fine. **Not quite** lets you try again. **Ask for a review** sends your translation and its Japanese source to your assistant inbox.
4. Press **Enter** again for the next unfinished line. One translation per line finishes the clip. Choose **Watch with my subtitles** or try the other language.

| Action | While typing | Anywhere else |
| --- | --- | --- |
| Compare or continue | Enter | |
| Hear the line | Alt + R | R |
| Play or pause | Alt + E | E |
| Previous or next line | Alt + ↑ / ↓ | ↑ / ↓ |
| Next unfinished line | Alt + N | N |

Use **Play line**, slow it down to 0.75× or 0.5×, or keep it repeating. Clicking a Japanese
block on the timeline plays that line and keeps your translation language. The source follows
the clip's own readings where they can be matched to the dictionary words.

The clip list shows where you stopped, your language and how many lines still need work.
Open the clip again to resume. **Next unfinished** visits drafts and retries first, skips
finished lines and wraps around. Earlier completions stay on your progress bars during retries.
The optional second language starts at its first blank line. The timeline covers your earlier
translation while you work on the other one.

You can keep English and Indonesian versions of the same line. When all three tracks have text,
**Watch with my subtitles** starts with Japanese and the translation you were working on. Turn
either translation on or off during playback. Replaying keeps those choices. Watch and Save wait
for your latest edit to finish saving.

## Comparing your translation

The comparison is yours to judge. A shorter line or a different way to say the same thing is fine. **Easy to read in time** only compares the length of your subtitle with its time on screen.

Choose **Not quite** and **Try again** to hear the line and write a fresh version. You can also choose **Start over** after a review. Previous reviews, including replies that arrive late, stay covered until you finish the new version. A review you request for the new wording can still arrive before you compare. English and Indonesian have separate attempts. Comparing one keeps the other covered while you work on it.

## Optional dictation clips

A clip author can explicitly set `"practice": "dictation"` at the top level of the HUF for a listening drill.
Regular clips, including existing Kairos pairs, open directly in translation practice.
Any older Japanese attempts are preserved separately from the supplied source.

In a dictation clip, type the Japanese in kana, kanji or romaji and press **Enter**. With an
input method, the first Enter confirms your text. **Show me the blanks** gives the number of
words and beats. Press a blank for its first sound and again for the word. **Alt + H** replays
the first missed part slowly. **Show the line** reveals the whole line. Select a translation
language to continue. After watching, **Practice the ones you opened** revisits missed lines.

The check compares sounds beat by beat. 聞いた, きいた and *kiita* count alike, and the particle
は can be わ or *wa*. It distinguishes おばさん from おばあさん, and tolerates emphasis,
fillers and reviewed spellings of names. **Mine was right** lets you correct a mistaken judgment.

## Your subtitles stay with you

Drafts, tries and reviews are saved in `subtitling.json` in your Miteiru profile. Miteiru never changes the clips or writes into their folder.

Nothing is sent anywhere until you press **Ask for a review**. That shares one subtitle and its Japanese line with the assistants connected to your [assistant inbox](TRANSLATION_PRACTICE.md), with up to two finished lines before it for context. The reply appears under the subtitle, also after a restart. **Take it back** removes a request that hasn't been answered.

If you move on while waiting, **Read it** takes you back to the reviewed line and language. Your draft stays where you left it.

## Clips

A clip is two files with the same name in one folder.

```text
Documents/Miteiru/Subtitling/
  funny-clip.mp4
  funny-clip.huf
```

Miteiru looks in `Documents/Miteiru/Subtitling` until you choose another folder. It reads that folder only, not the folders inside it. Videos can also be `.m4v`, `.mov`, `.mkv` or `.webm`. Use a video without burned-in subtitles, or the answers will be on screen.

The `.huf` file is a `holokara-unified-format` 0.1.0 document. Lyrics files in this format work as they are.

```json
{
  "format": "holokara-unified-format",
  "version": "0.1.0",
  "syncMs": 0,
  "id": "my-show:episode-3:hat",
  "title": "帽子が飛んだ",
  "singer": "Mela",
  "sentences": [
    {
      "id": "line-1",
      "startMs": 1200,
      "endMs": 2600,
      "words": [
        {"content": "帽子", "startAtMs": 0, "rubyMap": {"hiragana": "ぼうし", "romaji": "boushi"}},
        {"content": "が", "startAtMs": 500, "rubyMap": {"hiragana": "が"}},
        {"content": "飛んだ", "startAtMs": 640, "rubyMap": {"hiragana": "とんだ"}}
      ],
      "translations": {"en": "My hat took off.", "id": "Topiku terbang."}
    }
  ]
}
```

| Field | Needed | Use |
| --- | --- | --- |
| `sentences[].id` | Recommended | Drafts belong to it. Keep it when you correct a file. |
| `startMs`, `endMs`, `syncMs` | Yes (`syncMs` optional) | A line plays from start to end exactly, with no padding. |
| `words[].content` | Yes | Joined, they make the line. A line without speech is skipped: ♪, ｗｗｗ or a description in brackets such as （笑）. |
| `words[].rubyMap.hiragana`, or `readings` | Recommended | What is actually said. It wins over Miteiru's own reading. `readings` is one reading or a list, first one first. |
| `words[].rubyMap.romaji` | Optional | Supplies the pronunciation if kana is missing. On a revealed word, a matching spelling such as `fansa` for ファンサ can also replace a dictionary spelling that breaks up the sound. |
| `words[].startAtMs` | Optional | Milliseconds from the start of the line, for **Hear it**. Words may share a time. Two different times in a line are enough. Without them, or if they're out of order, Miteiru estimates from the beats. |
| `words[].aliases` | Optional | Reviewed spellings of a name in Latin letters, such as `["Mizumiya Su"]` for 水宮枢. Only the exact name counts, in any letter case. |
| `translations.en`, `translations.id` | Optional | Covered until the learner has written their own. `translation` works too. |
| `id` | Optional | Keeps drafts when the files are renamed. Otherwise they follow the folder's name and the file's. |
| `title`, `singer` | Optional | Shown on the clip's card. |

If you correct a line later, the learner's drafts stay and the line says that it changed.

When just the listening times change, keep the same clip and line IDs. Go back to **Clips**,
choose **Look for new clips** and reopen the clip to use the new times in playback and SRT files.

Give each clip a unique top-level `id`. Different clips can reuse line IDs such as `sentence-001`. If two files in the folder claim the same clip ID, Miteiru keeps known progress with the original filename and marks the copy on the shelf. Keep the original name, give the copy a new ID or remove it, then choose **Look for new clips**. If neither file can be identified as the original, both stay unavailable until the conflict is resolved.

## With a connected assistant

The page has [app controls](LOCAL_API.md#subtitling-practice) for opening clips, moving between lines, playing, writing, checking and watching. An assistant sees scores and states only. The clip's lines, its translations and the learner's words stay in the window. No control accepts a file or folder path.

Reviews use the same two tools as Translation practice. `list_practice_requests` includes subtitles the learner has sent, with `source` of `Japanese` and `target` of `English` or `Indonesian`. Follow the `instructions` of each request. A paraphrase that carries the meaning is correct. Say what works and keep the learner’s wording. If a change matters, explain the Japanese phrase behind it. A correction that leaves the subtitle unchanged or suggests only a style preference stays pending for the reviewer to reconsider.

## For developers

| Where | What |
| --- | --- |
| [`main/subtitling/huf.ts`](../main/subtitling/huf.ts) | Reads the file. |
| [`main/subtitling/sounds.ts`](../main/subtitling/sounds.ts), [`reference.ts`](../main/subtitling/reference.ts), [`check.ts`](../main/subtitling/check.ts) | Turn writing into beats, the line into words, and compare the two. |
| [`main/subtitling/service.ts`](../main/subtitling/service.ts) | Owns the drafts. `view()` is the one place that decides what the window may see. |
| [`renderer/utils/linePlayback.ts`](../renderer/utils/linePlayback.ts) | Plays one line and stops at its end. |
| [`renderer/pages/subtitle.tsx`](../renderer/pages/subtitle.tsx) | The page. |

```bash
bun test subtitling linePlayback
node scripts/testSubtitlingMcp.mjs
```

The second command opens a hidden Miteiru with a temporary profile and generated clips, and works through a clip with the real player. It never opens your own profile or clips. Build the debug app first, as in [the isolated desktop test](LOCAL_API.md#reproduce-the-isolated-desktop-test). To check an installed Windows build, add `--installed` and the folder with that release's language pack archives.

Use `--release` with the same pack folder to check a Windows release build before installing it.
A profile with its own `Subtitling` folder uses it instead of the one in Documents. That is how the tests keep to their own clips.

To exercise two finished Kairos exports, supply two titled HUFs with distinct clip IDs, a shared sentence ID and matching MP4s. This Windows test copies only those two pairs to a temporary profile. It checks video seeks, writes dummy translations on the shared line, restarts the test app, and verifies each draft after reversing the filenames of the copies.

```powershell
node scripts/testSubtitlingMcp.mjs --installed <pack-directory> --pairs <first.huf> <second.huf>
```

For two clips with both translation references, replace `--pairs` with `--finish`.
It verifies that Japanese is supplied on every line, completes one translation and then the
other, tests retries and checks that no Japanese attempts were recorded. The second clip
uses the opposite language order. Both translations are checked after a restart.
