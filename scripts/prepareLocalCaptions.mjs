// node scripts/prepareLocalCaptions.mjs [--if-needed] [--test-wavs] [--alternates]
// LOCAL_CAPTIONS_ARCHIVE may point to a local copy of the pinned sherpa-onnx release.
// Only --test-wavs extracts the three example utterances. They stay outside the app's model folder.
import {execFileSync} from "node:child_process";
import {createHash} from "node:crypto";
import {createReadStream, createWriteStream} from "node:fs";
import {copyFile, mkdir, mkdtemp, readFile, rename, rm, writeFile} from "node:fs/promises";
import path from "node:path";
import {pipeline} from "node:stream/promises";
import {setTimeout as delay} from "node:timers/promises";
import {fileURLToPath} from "node:url";

const bin = fileURLToPath(new URL("../native/live-captions/bin/", import.meta.url));
const model = path.join(bin, "model");
const release = "https://github.com/k2-fsa/sherpa-onnx/releases/download/asr-models/";
const name = "sherpa-onnx-sense-voice-zh-en-ja-ko-yue-int8-2024-07-17";
const archiveHash = "7d1efa2138a65b0b488df37f8b89e3d91a60676e416f515b952358d83dfd347e";
const bundled = {
  "model.int8.onnx": "c71f0ce00bec95b07744e116345e33d8cbbe08cef896382cf907bf4b51a2cd51",
  "tokens.txt": "f449eb28dc567533d7fa59be34e2abca8784f771850c78a47fb731a31429a1dc",
  LICENSE: "221c6df10b0931a5629adad671ea48fb7747e034c414b6d2bfa275bc3dd4ea17",
};
const examples = {
  "test_wavs/ja.wav": "460bd8dccb0d2a5f4e29c628f837be4082d13defc64c3fc21dd1b6bb0e119095",
  "test_wavs/yue.wav": "0960b2db54ae202071d250e6462fbf74a3c863f0e3e7f01273e4939c996875a0",
  "test_wavs/zh.wav": "b77f1794fe374a0ba1ee1dc458bfaf9349496cbbfc32780c50ba3c5a7ad8e373",
};
const downloads = {
  "silero_vad.onnx": [release + "silero_vad.onnx", "9e2449e1087496d8d4caba907f23e0bd3f78d91fa552479bb9c23ac09cbb1fd6"],
  "MODEL_LICENSE.md": ["https://huggingface.co/FunAudioLLM/SenseVoiceSmall/raw/af041d3fdb11c1d2e2ea3e2f6bff6c2833be9bd3/MODEL_LICENSE.md",
    "43e61671aac902b3b60ca4f86f66c0e2b682f1326140ff3a7a7f602b184d8f91"],
  "LICENSE.silero": ["https://raw.githubusercontent.com/snakers4/silero-vad/446da2ad95fc90d67a3b12e12ea3f5410b9b3ec4/LICENSE",
    "2e63e9a38b6e8fc0c7bc37ce174caca1862870856c6daf5697cfb785e925520b"],
  "LICENSE.sherpa-onnx": ["https://raw.githubusercontent.com/k2-fsa/sherpa-onnx/dc5583f49917e4c95f6e7d862bb378e4ed5e9076/LICENSE",
    "cfc7749b96f63bd31c3c42b5c471bf756814053e847c10f3eb003417bc523d30"],
};
const notice = [
  "SenseVoiceSmall by FunAudioLLM / FunASR, Alibaba Group. See MODEL_LICENSE.md.",
  "https://huggingface.co/FunAudioLLM/SenseVoiceSmall",
  "INT8 ONNX conversion and tokens from sherpa-onnx, The Next-gen Kaldi development team.",
  release + name + ".tar.bz2",
  "Silero VAD by Silero Team. https://github.com/snakers4/silero-vad",
  "",
].join("\n");

// Each fine-tune has a published sherpa-onnx export with the same token
// table as the original. Never run upstream Python or load a training checkpoint.
const funAsrLicense = "7dba975a2069691db4992b0592d70828b330d2f8a30a71450f4e152a554e84f8";
const alternates = [
  {
    language: "yue",
    repo: "csukuangfj/sherpa-onnx-sense-voice-zh-en-ja-ko-yue-int8-2025-09-09",
    revision: "355f4d4884d8afd08aef04b9007a8556d7b463b2",
    prefix: "",
    sha256: "12ca1a2ae7ecf3e0019ef2822307ee0b5cadc9196569e379b4c4026f8205276d",
    credits: [
      "SenseVoice-s-Yue by ASLP-lab, fine-tuned on WenetSpeech-Yue. Apache 2.0 (LICENSE).",
      "https://huggingface.co/ASLP-lab/WSYue-ASR/tree/4a74a91430485d7456cb786f1d0ff0aba1185ded/sensevoice_small_yue",
      "INT8 ONNX conversion and tokens by csukuangfj for sherpa-onnx.",
    ],
  },
  {
    language: "zh",
    repo: "chung223/SenseVoiceSmall-zh-TW-CodeSwitch",
    revision: "f31c46da61682f2aca0430428715e9e3d8d51986",
    prefix: "sherpa-onnx/",
    sha256: "1d793100f14f45b1026e46a6c8ef87028b365624c6bf989430338f9f2e1494a2",
    license: funAsrLicense,
    credits: [
      "SenseVoiceSmall-zh-TW-CodeSwitch v2 by chung223. FunASR Model License v1.1 (LICENSE).",
      "Taiwanese Mandarin and English fine-tune, INT8 ONNX conversion and tokens by chung223.",
      "Training sources include Common Voice zh-TW (CC0), YODAS (CC BY 3.0), ASCEND, AISHELL-4",
      "and AliMeeting (CC BY-SA 4.0). See the model card for full credits.",
    ],
  },
  {
    language: "ja",
    repo: "doanhlt/cabin-asr-cjk-sensevoice-small-lwf-r2",
    revision: "8097f35c30f0af1851d48a09d19497bf4e0d7645",
    prefix: "package/",
    sha256: "6c5cd9645db875a9366322f6fe44288a655a0d90520da625116c9b3432e5b33c",
    license: funAsrLicense,
    credits: [
      "cabin-asr-cjk-sensevoice-small-lwf-r2 by doanhlt. FunASR Model License v1.1 (LICENSE).",
      "Cabin CJK fine-tune, INT8 ONNX conversion and tokens by doanhlt.",
      "Training sources include YODAS2 (Li et al., CC BY 3.0) and FLEURS (Conneau et al., CC BY 4.0).",
      "https://huggingface.co/doanhlt/cabin-asr-cjk-sensevoice-small-lwf-r2/tree/8097f35c30f0af1851d48a09d19497bf4e0d7645/attribution",
    ],
  },
];

async function matches(file, hash) {
  const digest = createHash("sha256");
  try {
    for await (const data of createReadStream(file)) digest.update(data);
  } catch (error) {
    if (error.code === "ENOENT") return false;
    throw error;
  }
  return digest.digest("hex") === hash;
}

async function verify(file, hash) {
  if (!await matches(file, hash)) throw new Error("SHA-256 mismatch for " + file);
}

async function download(url, file, hash) {
  console.log("[local captions] Fetching " + url);
  for (let attempt = 1; ; attempt++) {
    try {
      const response = await fetch(url, {signal: AbortSignal.timeout(10 * 60_000)});
      if (!response.ok) {
        await response.body?.cancel();
        throw new Error("Download failed (" + response.status + ") for " + url);
      }
      await pipeline(response.body, createWriteStream(file));
      return await verify(file, hash);
    } catch (error) {
      if (attempt >= 3) throw error;
      console.warn("[local captions] Retrying " + url + " after " + error.message);
      await delay(1000 * attempt);
    }
  }
}

async function prepareAlternate({language, repo, revision, prefix, sha256, license, credits}, temp, cached) {
  const dir = path.join(bin, "model-" + language);
  await mkdir(dir, {recursive: true});
  const url = "https://huggingface.co/" + repo;
  const resolve = url + "/resolve/" + revision + "/";
  const remote = {
    "model.int8.onnx": [resolve + prefix + "model.int8.onnx", sha256],
    "tokens.txt": [resolve + prefix + "tokens.txt", bundled["tokens.txt"]],
  };
  if (license) remote.LICENSE = [resolve + "LICENSE", license];
  for (const [file, [source, hash]] of Object.entries(remote)) {
    const target = path.join(dir, file);
    if (cached && await matches(target, hash)) continue;
    const staging = path.join(temp, file);
    await download(source, staging, hash);
    await rename(staging, target);
  }
  // Reuse the verified VAD and upstream licenses. ASLP-lab declares
  // Apache 2.0 on its model card, the same license text as sherpa-onnx.
  const shared = Object.keys(downloads);
  if (!license) shared.push("LICENSE");
  for (const file of shared) {
    const source = file === "LICENSE" ? "LICENSE.sherpa-onnx" : file;
    const target = path.join(dir, file);
    const hash = downloads[source][1];
    if (cached && await matches(target, hash)) continue;
    const staging = path.join(temp, file);
    await copyFile(path.join(model, source), staging);
    await verify(staging, hash);
    await rename(staging, target);
  }
  const text = [
    "SenseVoiceSmall by FunAudioLLM / FunASR, Alibaba Group. See MODEL_LICENSE.md.",
    "https://huggingface.co/FunAudioLLM/SenseVoiceSmall",
    ...credits,
    url + "/tree/" + revision,
    "sherpa-onnx by The Next-gen Kaldi development team. https://github.com/k2-fsa/sherpa-onnx",
    "Silero VAD by Silero Team. https://github.com/snakers4/silero-vad",
    "",
  ].join("\n");
  const noticePath = path.join(dir, "NOTICE.txt");
  if (await readFile(noticePath, "utf8").catch(() => "") !== text) await writeFile(noticePath, text);
  console.log("[local captions] Verified " + repo + " in " + dir);
}

await mkdir(model, {recursive: true});
const temp = await mkdtemp(path.join(bin, ".local-captions-"));
try {
  const cached = process.argv.includes("--if-needed");
  const files = process.argv.includes("--test-wavs") ? {...bundled, ...examples} : bundled;
  const members = [];
  const destination = file => path.join(examples[file] ? bin : model, file);
  for (const [file, hash] of Object.entries(files)) {
    if (!cached || !await matches(destination(file), hash)) members.push(file);
  }
  if (members.length) {
    const archive = process.env.LOCAL_CAPTIONS_ARCHIVE || path.join(temp, name + ".tar.bz2");
    if (process.env.LOCAL_CAPTIONS_ARCHIVE) await verify(archive, archiveHash);
    else await download(release + name + ".tar.bz2", archive, archiveHash);
    execFileSync("tar", ["-xjf", archive, "-C", temp, ...members.map(file => name + "/" + file)]);
    for (const file of members) {
      const source = path.join(temp, name, file);
      await verify(source, files[file]);
      await mkdir(path.dirname(destination(file)), {recursive: true});
      await rename(source, destination(file));
    }
  }
  for (const [file, [url, hash]] of Object.entries(downloads)) {
    const target = path.join(model, file);
    if (cached && await matches(target, hash)) continue;
    const source = path.join(temp, file);
    await download(url, source, hash);
    await rename(source, target);
  }
  const noticePath = path.join(model, "NOTICE.txt");
  if (await readFile(noticePath, "utf8").catch(() => "") !== notice) await writeFile(noticePath, notice);
  console.log("[local captions] Verified SenseVoiceSmall and Silero VAD in " + model);
  if (process.argv.includes("--alternates")) {
    for (const alternate of alternates) await prepareAlternate(alternate, temp, cached);
  }
} finally {
  await rm(temp, {recursive: true, force: true});
}
