// Each download is self-contained. Users can install a language-specific
// variant without downloading the standard model or a separate runtime first.
import {createHash} from "node:crypto";
import {mkdirSync, readFileSync, writeFileSync} from "node:fs";
import {join} from "node:path";
import {contentVersion, packFileName} from "./buildLanguagePacks";
import {writeTable} from "./writeTable";

const bin = "native/live-captions/bin";
const publish = join(bin, "Release/net8.0-windows/win-x64/publish");
const pin = "scripts/captions-packs.json";
const output = "dist/captions";
const sha256 = (data: Buffer) => createHash("sha256").update(data).digest("hex");

function build(suffix: string, title: string, repo: string) {
  const id = `captions-sensevoice${suffix}-win-x64`;
  const files: Record<string, string> = {};
  const entries: [string, Buffer][] = [];
  function add(root: string, name: string, source = name) {
    let data = readFileSync(join(root, source));
    // Git's autocrlf setting must not change an archive's pinned checksum.
    if (name.startsWith("licenses/")) data = Buffer.from(data.toString("utf8").replace(/\r\n/g, "\n"));
    files[name] = sha256(data);
    entries.push(["live-captions/" + name, data]);
  }
  for (const name of ["sherpa-onnx.dll", "sherpa-onnx-c-api.dll", "onnxruntime.dll",
    "licenses/onnxruntime.txt", "licenses/sherpa-onnx.txt"]) add(publish, name);
  for (const name of ["model.int8.onnx", "silero_vad.onnx", "tokens.txt", "LICENSE", "LICENSE.silero",
    "LICENSE.sherpa-onnx", "MODEL_LICENSE.md", "NOTICE.txt"]) add(join(bin, "model" + suffix), "model/" + name, name);

  const file = packFileName(id);
  const target = join(output, file);
  const {schema, bytes} = writeTable(target, {
    dataset: "language-pack/" + id,
    version: contentVersion(entries),
    codec: "file",
    source: {
      name: "SenseVoiceSmall by FunAudioLLM / FunASR, Alibaba Group, with Silero VAD and sherpa-onnx",
      url: "https://huggingface.co/" + repo,
      license: "See the model and licenses directories in this pack."
    },
  }, entries, {blockBytes: 1024 * 1024, soloBytes: 1024 * 1024, level: 3});
  const sha = sha256(readFileSync(target));
  console.log(`Built ${target} (${bytes} bytes, SHA-256 ${sha})`);
  return {id, ...schema, title, file, releaseTag: "v8.12.1", bytes, sha256: sha, plugins: [], languages: [], files};
}

mkdirSync(output, {recursive: true});
const metadata = [
  build("", "Local live captions", "FunAudioLLM/SenseVoiceSmall"),
  build("-yue", "Cantonese · SenseVoice-s-Yue", "ASLP-lab/WSYue-ASR"),
  build("-zh", "Mandarin + English · SenseVoice TW", "chung223/SenseVoiceSmall-zh-TW-CodeSwitch"),
  build("-ja", "Japanese · SenseVoice Cabin R2", "doanhlt/cabin-asr-cjk-sensevoice-small-lwf-r2"),
];
if (process.argv.includes("--write-pin")) {
  writeFileSync(pin, JSON.stringify(metadata, null, 2) + "\n");
} else if (JSON.stringify(JSON.parse(readFileSync(pin, "utf8"))) !== JSON.stringify(metadata)) {
  throw new Error("Unexpected caption pack contents. Check the pinned runtime and model versions.");
}
