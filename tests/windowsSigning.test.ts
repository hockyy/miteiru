import assert from "node:assert/strict";
import {spawnSync} from "node:child_process";
import {createHash} from "node:crypto";
import {existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync} from "node:fs";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {test} from "node:test";
import windowsCaptionFiles from "../scripts/windowsCaptionFiles.cjs";

type Step = {run?: string; uses?: string; id?: string; with?: Record<string, string>};
type Job = {steps: Step[]; permissions: Record<string, string>; environment?: string; if?: string};
declare const Bun: {YAML: {parse(text: string): {jobs: Record<string, Job>}}};
const {jobs} = Bun.YAML.parse(readFileSync(".github/workflows/release.yml", "utf8"));
const verify = jobs["verify-windows"];
const publish = jobs["publish-windows"];
const signing = jobs["sign-windows"];
const tag = "v1.2.3";
const installer = "Miteiru_1.2.3_x64-setup.exe";
const attestation = "https://github.com/test/repo/attestations/1";
const sha256 = createHash("sha256").update("tested").digest("hex");
const bash = process.platform !== "win32" ? "/bin/bash" : [
  join(process.env.ProgramFiles || "C:/Program Files", "Git/bin/bash.exe"),
  join(process.env.LOCALAPPDATA || "", "Programs/Git/bin/bash.exe")
].find(existsSync);
assert.ok(bash, "Install Git Bash to test release scripts on Windows");

function run(script: string, env: Record<string, string>, bytes = "tested") {
  const cwd = mkdtempSync(join(tmpdir(), "miteiru-windows-"));
  const manifest = join(cwd, "windows-verification.json");
  try {
    writeFileSync(join(cwd, installer), bytes);
    const mock = 'set -euo pipefail\nPATH=/usr/bin:/bin\ngh() { echo "$*"; }\nnode() { "$JS" "$@"; }\n';
    const result = spawnSync(bash, ["--noprofile", "--norc", "-c", mock + script], {
      cwd, encoding: "utf8", windowsHide: true, timeout: 10000,
      env: {
        NODE_ENV: "test", JS: process.execPath, SystemRoot: process.env.SystemRoot, TAG: tag, INSTALLER: installer,
        ATTESTATION: attestation, SHA256: sha256, GITHUB_REPOSITORY: "test/repo",
        GITHUB_OUTPUT: "outputs", GITHUB_REF: "refs/heads/main", GITHUB_SHA: "a".repeat(40), ...env
      }
    });
    assert.ifError(result.error);
    return {...result, stdout: result.stdout + (existsSync(join(cwd, "outputs")) ? readFileSync(join(cwd, "outputs"), "utf8") : ""),
      manifest: existsSync(manifest) && JSON.parse(readFileSync(manifest, "utf8"))};
  } finally {
    rmSync(cwd, {recursive: true, force: true});
  }
}

test("only a complete provider configuration on main can enable Windows signing", () => {
  const script = jobs.select.steps.find(step => step.id === "source")?.run;
  assert.ok(script);
  const env = {SIGN_MAC: "false", PUBLISH_WINDOWS: "true", PUBLISH: "false", WINDOWS_SIGNING: "", WINDOWS_PUBLISHER: ""};
  const unsigned = run(script, env);
  assert.equal(unsigned.status, 0, unsigned.stderr);
  assert.match(unsigned.stdout, /sign_windows=false/);
  assert.notEqual(run(script, {...env, WINDOWS_SIGNING: "azure"}).status, 0);
  assert.notEqual(run(script, {...env, WINDOWS_PUBLISHER: "Publisher"}).status, 0);
  const enabled = {...env, WINDOWS_SIGNING: "azure", WINDOWS_PUBLISHER: "Publisher"};
  assert.match(run(script, enabled).stdout, /sign_windows=true/);
  assert.notEqual(run(script, {...enabled, WINDOWS_SIGNING: "bad"}).status, 0);
  assert.notEqual(run(script, {...enabled, GITHUB_REF: "refs/heads/topic"}).status, 0);
  assert.match(run(script, {...enabled, PUBLISH_WINDOWS: "false"}).stdout, /sign_windows=false/);
});

test("the signing job and attestation job never run the downloaded app", () => {
  assert.equal(signing.environment, "windows-signing");
  assert.equal(signing.permissions["id-token"], "write");
  assert.deepEqual(verify.permissions, {contents: "read"});
  assert.doesNotMatch(JSON.stringify(verify), /azure\/login|secrets\./);
  assert.doesNotMatch(JSON.stringify([signing, publish]), /Start-Process|MITEIRU_SMOKE_TEST/);
  assert.match(verify.if || "", /sign_windows == 'false' && needs.sign-windows.result == 'skipped'/);
  assert.match(publish.if || "", /inputs.publish && needs.verify-windows.result == 'success'/);
  assert.equal(publish.permissions.attestations, "write");
  assert.equal(publish.permissions["id-token"], "write");
  assert.match(jobs["updater-manifest"].if || "", /needs.publish-windows.result == 'success'/);
});

test("Windows releases verify the optional pack separately and keep it out of the installed app", () => {
  const captions = jobs.build.steps.find(step => step.run?.includes("prepareLocalCaptions.mjs"));
  assert.ok(captions?.run);
  assert.match(captions.run, /prepareLocalCaptions\.mjs.*--test-wavs[\s\S]+build:live-captions[\s\S]+buildCaptionsPack\.ts[\s\S]+localRecognizer/);
  const upload = jobs.build.steps.find(step => step.run?.includes('dist/captions/'))?.run;
  assert.ok(upload);
  assert.match(upload, /TAG -ne \$pin.releaseTag[\s\S]+gh release upload[\s\S]+asset.digest/);
  assert.doesNotMatch(upload, /--clobber/);
  const install = verify.steps.find(step => step.id === "smoke")?.run;
  assert.ok(install);
  assert.match(install, /NAudio.Wasapi.dll[\s\S]+Missing caption file/);
  assert.match(install, /sherpa-onnx.dll.*sherpa-onnx-c-api.dll.*onnxruntime.dll.*'model'[\s\S]+Installer left optional caption files/);
  assert.match(install, /--list-sources/);
  assert.ok(windowsCaptionFiles.includes("NAudio.Wasapi.dll"));
  assert.ok(!windowsCaptionFiles.some(name => /onnx|model/i.test(name)));
});

test("only tested installer bytes become the attested download, with explicit publisher status", () => {
  const index = publish.steps.findIndex(step => step.uses?.startsWith("actions/attest@"));
  const check = publish.steps[index - 1].run;
  const upload = publish.steps[index + 1].run;
  assert.ok(check && upload);
  assert.equal(publish.steps[index].with?.["subject-path"], "${{ env.INSTALLER }}");
  const script = check + "\n" + upload;
  for (const publisher of ["", "A & B"]) {
    const result = run(script, {PUBLISHER: publisher});
    assert.equal(result.status, 0, result.stderr);
    assert.deepEqual(result.manifest, {
      installer, sha256, attestation, authenticode: !!publisher, publisher: publisher || null
    });
    assert.ok(result.stdout.includes("release upload " + tag + " " + installer + " windows-verification.json"));
  }
  for (const result of [run(script, {}, "changed"), run(script, {ATTESTATION: ""}), run(script, {TAG: "v1.2.4"})]) {
    assert.notEqual(result.status, 0);
    assert.equal(result.manifest, false);
    assert.doesNotMatch(result.stdout, /release upload/);
  }
});

test("Authenticode verification rejects missing timestamps, wrong identities and invalid signatures",
  {skip: process.platform !== "win32"}, () => {
    const result = spawnSync("powershell.exe", ["-NoProfile", "-NonInteractive", "-Command", String.raw`
      $ErrorActionPreference = 'Stop'
      $verify = [scriptblock]::Create((Get-Content scripts/verifyWindowsSignature.ps1 -Raw))
      [void][scriptblock]::Create((Get-Content scripts/signWindowsRelease.ps1 -Raw))
      function Get-AuthenticodeSignature {
        param($LiteralPath)
        $cert = [pscustomobject]@{}
        $cert | Add-Member ScriptMethod GetNameInfo { 'Publisher' }
        [pscustomobject]@{
          Status = $status
          SignatureType = 'Authenticode'
          TimeStamperCertificate = $timestamp
          SignerCertificate = $cert
        }
      }
      foreach ($status in 'Valid', 'NotSigned', 'HashMismatch') {
        foreach ($publisher in 'Publisher', 'Wrong', '') {
          foreach ($timestamp in $true, $false) {
            $expected = ($status -eq 'NotSigned' -and !$publisher) -or
              ($status -eq 'Valid' -and $publisher -eq 'Publisher' -and $timestamp)
            try { & $verify -Path 'app.exe' -Publisher $publisher; $valid = $true } catch { $valid = $false }
            if ($valid -ne $expected) { throw "Incorrect verdict for $status/$publisher/$timestamp" }
          }
        }
      }
    `], {windowsHide: true, encoding: "utf8", timeout: 10000});
    assert.ifError(result.error);
    assert.equal(result.status, 0, result.stderr);
  });
