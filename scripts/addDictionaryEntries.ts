import {parseArgs} from "node:util";
import {importDictionary} from "../main/headless/dictionaryImport";
import {resolveProfile} from "../main/headless/profile";

async function main() {
  const {values} = parseArgs({options: {
    write: {type: "boolean"}, enable: {type: "boolean"}, profile: {type: "string"}, help: {type: "boolean"}
  }});
  if (values.help) {
    console.log("npm run dictionary:add -- [--profile DIR] [--enable] [--write] < entries.json");
    console.log("Reads a JSON array of {language, surface, reading, meaning} from stdin. Previews by default.");
    return;
  }
  const profile = resolveProfile({profile: values.profile});
  let text = "";
  for await (const part of process.stdin.setEncoding("utf8")) {
    text += part;
    if (text.length > 4_000_000) throw new Error("Input too large.");
  }
  let entries: unknown;
  try { entries = JSON.parse(text.replace(/^\uFEFF/, "")); } catch { throw new Error("Expected valid JSON on stdin."); }
  const result = await importDictionary(profile.userData, entries, values);
  console.log(JSON.stringify(result));
}

main().catch(error => {
  console.error(error.message);
  process.exitCode = 1;
});
