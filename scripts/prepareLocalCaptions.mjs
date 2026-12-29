// node scripts/prepareLocalCaptions.mjs [--if-needed] [--test-wavs]
// LOCAL_CAPTIONS_ARCHIVE may point to a local copy of the pinned sherpa-onnx release.
// Only --test-wavs extracts the three example utterances. They stay outside the app's model folder.
import {execFileSync} from "node:child_process";
import {createHash} from "node:crypto";
import {createReadStream, createWriteStream} from "node:fs";
import {mkdir, mkdtemp, readFile, rename, rm, writeFile} from "node:fs/promises";
import path from "node:path";
import {pipeline} from "node:stream/promises";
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
  const response = await fetch(url);
  if (!response.ok) throw new Error("Download failed (" + response.status + ") for " + url);
  await pipeline(response.body, createWriteStream(file));
  await verify(file, hash);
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
} finally {
  await rm(temp, {recursive: true, force: true});
}
