# Subtitling practice

Write down the Japanese you hear in a short clip, translate it into English or Indonesian, then watch the clip with your own subtitles.

Open it from **Home → Subtitle a clip** with Japanese selected.

## Practice a line

1. Each line plays when you open it. Press **Play line**, slow it down to 0.75× or 0.5×, or keep it repeating.
2. Write what you hear in kana, kanji or romaji and press **Enter**. Your words appear on the clip as you type.
3. Miteiru shows the words you caught. The rest stay blank, with a dot for every beat. The notes say what to listen for, such as a small っ, a held vowel or a different particle. **Hear it** plays just that part, slowly.
4. Change your answer and check again. If you're stuck, press a blank for its first sound, and again for the word. **Show the line** opens all of it.
5. Choose **Put it in English** or **Indonesian**. The clip's own translation stays covered until you've written yours. Then compare them and decide whether they mean the same.

If you can't catch anything yet, **Show me the blanks** tells you how many words there are and how long each one is.

| Key | While typing | Anywhere else |
| --- | --- | --- |
| Check or compare | Enter | |
| Hear the line | Alt + R | R |
| Hear the first missed part slowly | Alt + H | H |
| Play or pause | Alt + E | E |
| Previous or next line | Alt + ↑ / ↓ | ↑ / ↓ |
| Next unfinished line | Alt + N | N |

With a Japanese input method, the first Enter chooses the kanji and the next one checks. Empty Enter leaves the hints covered. Once the Japanese is finished, Enter opens the translation you started on this line or the language you have been using in this clip.
After a check, **Alt + H** plays the missed part once at 0.75× or your slower speed. Your cursor stays
in the answer box and the answer stays covered. Use **Hear it** on another note to replay that part.
If you added a word, the replay plays the words around that spot so you can hear how they join.
In your marked answer, two dots in one gap mean two missing beats at that spot.
When you open the line, the readings above the words follow the clip where they can be matched to the dictionary words.

**Try it again** covers a finished line and keeps your earlier result and your finished subtitle. **Watch with my subtitles** plays the whole clip with what you wrote. At the end, **Practice the ones you opened** covers those lines again and takes you through them. Save any track as an `.srt` file from there.

The clip list shows where you stopped, the language you were writing in and how many lines still need work. Open a clip to return to that exact line and language. **Next unfinished** skips lines you finished and wraps around to the start. It takes you straight to a translation you started once you have finished the Japanese.

One translation per line is enough. A draft or **Not quite** keeps that line on your list to finish.
The progress bars keep credit for earlier work while you retry.

When you finish a language, choose **Watch with my subtitles** or try the other language.
The second option takes you to its first blank line. After each comparison, press **Enter**
to continue in that language. **Alt + N** visits drafts and retries first, skips lines you
already translated and wraps around once. The timeline covers your other translation on
lines you still have to try. You can switch back to it whenever you want.

You can keep English and Indonesian versions of the same line. When all three tracks have text,
**Watch with my subtitles** starts with Japanese and the translation you were working on. Turn
either translation on or off during playback. Replaying keeps those choices. Watch and Save wait
for your latest edit to finish saving.

### How the check decides

It compares sounds, beat by beat, so 聞いた, きいた and *kiita* are the same answer. The particle は may be written わ or *wa*. If the sound is right but the spelling or kanji differs from the clip, you get a note and the line still counts.

- Extra words hold a line back, because だいじょうぶじゃない is not だいじょうぶ. Fillers such as えっと and あの are fine to add or leave out, unless the filler is all that's said.
- A name in Latin letters without a reading can be spelled as you like, but it can't be left out.
- Drawing out a sound for effect (やばーい) is optional. Real long vowels and stops are not: おばさん and おばあさん are different people.
- Files can be wrong. After you've seen the line, **Mine was right** counts your answer.

The comparison is yours to judge. A shorter line or a different way to say the same thing is fine. **Easy to read in time** only compares the length of your subtitle with its time on screen.

Choose **Not quite** and **Try again** to hear the line and write a fresh version. You can also choose **Start over** after a review. Previous reviews, including replies that arrive late, stay covered until you finish the new version. A review you request for the new wording can still arrive before you compare. English and Indonesian have separate attempts. Comparing one keeps the other covered while you work on it.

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

For two clips with kana readings and both translation references, replace `--pairs` with
`--finish`. This checks an incorrect Japanese attempt and replays the missed part. It finishes
one translation, then follows the optional second language through the whole clip. The second
clip uses the opposite language order. All three tracks are checked after a restart.
