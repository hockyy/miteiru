import assert from "node:assert/strict";
import {spawnSync} from "node:child_process";
import {createHash} from "node:crypto";
import {existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync} from "node:fs";
import {tmpdir} from "node:os";
import {delimiter, join} from "node:path";
import {test} from "node:test";

type Step = {
  id?: string; if?: string; run?: string; uses?: string; env?: Record<string, string>;
  "timeout-minutes"?: number; with?: Record<string, string | number | boolean>;
};
type Job = {
  if?: string;
  with?: Record<string, string>;
  needs: string | string[]; "runs-on": string; environment?: string; permissions?: Record<string, string>;
  steps: Step[]; "timeout-minutes": number; outputs: Record<string, string>; secrets: Record<string, string>;
};
type Workflow = {
  jobs: Record<string, Job>;
  on: {workflow_call: {inputs: Record<string, {default?: boolean}>; secrets: Record<string, {required: boolean}>}};
};
declare const Bun: {YAML: {parse(text: string): Workflow}};

const script = "scripts/notarizeMacosRelease.sh";
const signing = Bun.YAML.parse(readFileSync(".github/workflows/sign-macos.yml", "utf8"));
const {sign, notarize, verify: verification, "notary-delay": delay} = signing.jobs;
const resume = notarize.steps.find(step => step.run?.includes(script));
assert.ok(resume?.run, "Expected a notarization recovery step");
const resumeCommand = resume.run;
const inspectCommand = signing.jobs.status.steps[0].run;
assert.ok(inspectCommand);
const dmg = "signed/Miteiru_8.5.0_aarch64.dmg";
const original = "signed disk image";
const digest = createHash("sha256").update(original).digest("hex");
const cdhash = "ab".repeat(20);
const id = "01234567-89ab-4cde-8012-3456789abcde";
const password = "test-password-never-log";
const info = "notarytool info " + id;
const staple = "stapler staple " + dmg;
const validate = "stapler validate " + dmg;
const verify = "codesign --verify --strict --verbose=2 " + dmg;
const assess = "spctl --assess --type open --context context:primary-signature --verbose=4 " + dmg;

function findBash() {
  if (process.platform !== "win32") return "/bin/bash";
  // The Windows system bash.exe starts WSL. Use Git Bash without a Linux distribution.
  const candidates = [
    join(process.env.ProgramFiles || "C:/Program Files", "Git/bin/bash.exe"),
    join(process.env.LOCALAPPDATA || "", "Programs/Git/bin/bash.exe"),
    ...(process.env.PATH || "").split(delimiter).map(path => join(path, "../bin/bash.exe"))
  ];
  const bash = candidates.find(existsSync);
  assert.ok(bash, "Install Git Bash to run macOS workflow tests on Windows");
  return bash;
}
const bash = findBash();

// Run the checked-in script and the workflow's actual digest guard in one isolated
// shell. Apple commands and delays are functions, even on a macOS developer host.
const fixtures = String.raw`
PATH=/usr/bin:/bin
bash() { local file=$1; shift; source "$file" "$@"; }
if command -v sha256sum >/dev/null; then
  shasum() { [[ "$1 $2" == "-a 256" ]] || return 1; shift 2; sha256sum "$@"; }
fi
attempts=0
sleeps=0
jq() { cat; }
sleep() {
  echo "sleep $1" >> calls
  (( ++sleeps <= 5 )) || exit 91
}
xcrun() {
  echo "$1 $2 $3" >> calls
  case "$1 $2" in
    "notarytool submit")
      [[ " $* " != *" --wait "* ]] || exit 93
      printf '{"id":"%s"}\n' "$MOCK_ID" ;;
    "notarytool info")
      [[ "$MOCK_STATUS" != offline ]] || return 70
      if [[ "$MOCK_STATUS" == unreadable ]]; then echo '{}'; return; fi
      printf '{"status":"%s"}\n' "$MOCK_STATUS" ;;
    "notarytool log") echo '{"issues":[]}' ;;
    "stapler staple") (( ++attempts > MOCK_FAILURES )) ;;
    "stapler validate") [[ "$MOCK_GATE" != validate ]] ;;
    *) exit 92 ;;
  esac
}
plutil() {
  [[ "$1" == -extract && "$3" == raw ]] || return 1
  local key value
  IFS='"' read -r _ key _ value _ < "$4"
  [[ "$key" == "$2" && -n "$value" ]] || return 1
  printf '%s\n' "$value"
}
codesign() {
  echo "codesign $*" >> calls
  if [[ "$1" == -d ]]; then
    printf 'Hash type=sha256 size=32\nCDHash=%s\n' "$MOCK_CDHASH" >&2
  fi
  [[ "$MOCK_GATE" != codesign ]]
}
spctl() { echo "spctl $*" >> calls; [[ "$MOCK_GATE" != spctl ]]; }
`;

function run({status = "Accepted", submission = id, image = original, failures = 0,
  gate = "", submit = false, workflow = false, inspect = false, source = ""} = {}) {
  const dir = mkdtempSync(join(tmpdir(), "miteiru-notary-"));
  const read = (name: string) => readFileSync(join(dir, name), "utf8").trim();
  try {
    mkdirSync(join(dir, "signed"));
    mkdirSync(join(dir, "scripts"));
    writeFileSync(join(dir, script), readFileSync(script, "utf8").replace(/\r\n/g, "\n"));
    writeFileSync(join(dir, dmg), image);
    for (const file of ["calls", "summary", "outputs"]) writeFileSync(join(dir, file), "");
    const command = inspect ? inspectCommand : workflow ? resumeCommand : 'bash scripts/notarizeMacosRelease.sh "$@"';
    const args = workflow ? [] : submit ? [dmg] : [dmg, submission];
    const result = spawnSync(bash, ["--noprofile", "--norc", "-c", fixtures + command, "fixture", ...args], {
      cwd: dir, encoding: "utf8", windowsHide: true, timeout: 5000,
      env: {
        NODE_ENV: "test", SystemRoot: process.env.SystemRoot,
        GITHUB_REF: "refs/heads/main", SOURCE_SHA256: source,
        APPLE_ID: "tester@example.invalid", APPLE_TEAM_ID: "TESTTEAMID",
        APPLE_PASSWORD: password, RUNNER_TEMP: ".", GITHUB_OUTPUT: "outputs", GITHUB_STEP_SUMMARY: "summary",
        TAG: "v8.5.0", SUBMISSION: submission, DIGEST: digest, MOCK_ID: submission,
        MOCK_CDHASH: cdhash, MOCK_STATUS: status, MOCK_FAILURES: String(failures), MOCK_GATE: gate
      }
    });
    assert.ifError(result.error);
    assert.equal(result.signal, null);
    const log = result.stdout + result.stderr;
    const summary = read("summary");
    const outputs = read("outputs");
    assert.equal((log + summary + outputs).includes(password), false, "Apple password leaked");
    return {code: result.status, calls: read("calls").split(/\r?\n/).filter(Boolean), log, summary, outputs};
  } finally {
    rmSync(dir, {recursive: true, force: true});
  }
}

test("submit records the original digest and submission for a later runner", () => {
  const result = run({submit: true});
  assert.equal(result.code, 0, result.log);
  assert.deepEqual(result.calls, ["notarytool submit " + dmg, "codesign -d -vvv " + dmg]);
  assert.equal(result.outputs, "submission=" + id + "\ndigest=" + digest);
  assert.ok(result.summary.includes(id) && result.summary.includes(digest), result.summary);
  assert.ok(result.summary.includes("bun scripts/checkMacosTicket.mjs --record 2/2/" + cdhash), result.summary);
});

test("the delay uses only GitHub's environment timer and the Mac checks are time limited", () => {
  assert.equal(delay.needs, "sign");
  assert.equal(delay.environment, "macos-notary-delay");
  assert.equal(delay["runs-on"], "ubuntu-latest");
  assert.deepEqual(delay.permissions, {});
  assert.equal(delay.steps.length, 1);
  assert.match(delay.steps[0].run ?? "", /^echo "[\w .]+"$/);
  assert.doesNotMatch(JSON.stringify(delay), /secrets\.|checkout|sleep/);
  assert.deepEqual(notarize.needs, ["sign", "notary-delay"]);
  assert.equal(notarize["timeout-minutes"], 7);
  assert.equal(resume?.["timeout-minutes"], 5);
  assert.deepEqual(verification.needs, ["sign", "notarize"]);
});

test("only the reviewed 8.6.0 draft skips Apple submission and the timer", () => {
  const caller = Bun.YAML.parse(readFileSync(".github/workflows/release.yml", "utf8")).jobs["sign-macos"];
  assert.equal(caller.with?.developer_id_only, "${{ inputs.draft && inputs.tag == 'v8.6.0' }}");
  assert.equal(signing.on.workflow_call.inputs.developer_id_only.default, false);
  for (const task of [sign.steps.find(step => step.id === "submit"), delay, notarize]) {
    assert.equal(task?.if, "${{ !inputs.developer_id_only }}");
  }
  assert.match(verification.if ?? "", /!cancelled\(\) && needs.sign.result == 'success'/);
  assert.match(verification.if ?? "", /!inputs.developer_id_only && needs.notarize.result == 'success'/);
  assert.match(verification.if ?? "", /inputs.developer_id_only && inputs.tag == 'v8.6.0' && needs.notarize.result == 'skipped'/);
  const downloads = verification.steps.filter(step => step.with?.path === "signed");
  assert.deepEqual(downloads.map(step => step.if), ["${{ !inputs.developer_id_only }}", "inputs.developer_id_only"]);
  assert.equal(downloads[1].with?.["artifact-ids"], "${{ needs.sign.outputs.artifact_id || '0' }}");
  const target = sign.steps.find(step => step.run?.includes("echo \"DMG="))?.run;
  assert.ok(target);
  for (const [tag, draft, updater, ok] of [
    ["v8.6.0", "true", "false", true], ["v8.6.1", "true", "false", false],
    ["v8.6.0", "false", "false", false], ["v8.6.0", "true", "true", false]
  ] as const) {
    const result = spawnSync(bash, ["--noprofile", "--norc", "-c", 'gh() { echo "$DRAFT"; }\n' + target], {
      windowsHide: true, timeout: 5000, encoding: "utf8",
      env: {NODE_ENV: "test", SystemRoot: process.env.SystemRoot, GITHUB_REF: "refs/heads/main", GITHUB_ENV: "/dev/null",
        TAG: tag, SOURCE_SHA256: "", GITHUB_REPOSITORY: "test/repo", DEVELOPER_ID_ONLY: "true",
        HAS_UPDATER: updater, DRAFT: draft}
    });
    assert.ifError(result.error);
    assert.equal(result.status === 0, ok, result.stderr);
  }
});

test("a signed-only image must match the signing job before the smoke test runs", () => {
  const step = verification.steps.find(step => step.run?.includes("testSignedMacosRelease.sh"));
  assert.ok(step?.run);
  assert.equal(step.env?.DIGEST, "${{ needs.sign.outputs.digest }}");
  const dir = mkdtempSync(join(tmpdir(), "miteiru-signed-"));
  try {
    mkdirSync(join(dir, "signed"));
    const path = "signed/Miteiru_8.6.0_aarch64.dmg";
    for (const [signedOnly, bytes, expected] of [
      ["true", original, "--developer-id-only"], ["true", original + "!", null], ["false", "stapled", ""]
    ] as const) {
      writeFileSync(join(dir, path), bytes);
      const mock = 'bash() { echo "smoke $*"; }\n';
      const result = spawnSync(bash, ["--noprofile", "--norc", "-c", fixtures + mock + step.run], {
        cwd: dir, windowsHide: true, timeout: 5000, encoding: "utf8",
        env: {NODE_ENV: "test", SystemRoot: process.env.SystemRoot, TAG: "v8.6.0", DIGEST: digest, DEVELOPER_ID_ONLY: signedOnly}
      });
      assert.ifError(result.error);
      assert.equal(result.status === 0, expected !== null, result.stderr);
      if (expected === null) assert.doesNotMatch(result.stdout, /smoke /);
      else assert.ok(result.stdout.trim().endsWith(`smoke scripts/testSignedMacosRelease.sh ${path} 8.6.0 ${expected}`.trim()));
    }
  } finally {
    rmSync(dir, {recursive: true, force: true});
  }
});

test("a manual status check cannot sign, staple, publish or hold a Mac open", () => {
  const job = signing.jobs.status;
  assert.equal(job.if, "inputs.check_submission != ''");
  assert.equal(sign.if, "inputs.check_submission == ''");
  assert.equal(job.environment, "macos-signing");
  assert.equal(job["timeout-minutes"], 2);
  assert.deepEqual(job.permissions, {});
  assert.equal(job.steps.length, 1);
  assert.doesNotMatch(JSON.stringify(job), /APPLE_CERTIFICATE|checkout|sleep|submit |stapler|gh release/);
  for (const status of ["In Progress", "Accepted", "Rejected", "Invalid", "offline", "unreadable"]) {
    const result = run({status, inspect: true});
    assert.equal(result.code === 0, status === "In Progress" || status === "Accepted", result.log);
    assert.deepEqual(result.calls, status === "Rejected" || status === "Invalid" ? [info, "notarytool log " + id] : [info]);
    if (!result.code) assert.ok(result.summary.includes(status));
  }
  for (const args of [{submission: "bad"}, {source: digest}]) {
    const result = run({inspect: true, ...args});
    assert.notEqual(result.code, 0);
    assert.deepEqual(result.calls, []);
  }
});

test("the release caller names the Apple secrets for the protected jobs", () => {
  const caller = Bun.YAML.parse(readFileSync(".github/workflows/release.yml", "utf8")).jobs["sign-macos"];
  for (const name of ["APPLE_CERTIFICATE", "APPLE_CERTIFICATE_PASSWORD", "APPLE_TEAM_ID", "APPLE_ID", "APPLE_PASSWORD"]) {
    assert.equal(caller.secrets[name], "${{ secrets." + name + " }}");
    assert.equal(signing.on.workflow_call.secrets[name].required, true);
  }
  assert.equal(sign.environment, "macos-signing");
  assert.equal(notarize.environment, "macos-signing");
  assert.doesNotMatch(JSON.stringify(verification), /macos-signing|secrets\.APPLE_/);
});

test("resume uses immutable artifacts and the sign job's original submission and digest", () => {
  for (const [source, target] of [["sign", "notarize"], ["notarize", "verify"]]) {
    const producer = signing.jobs[source];
    const upload = producer.steps.find(step => step.with?.path === "signed/*.dmg");
    assert.ok(upload?.id && upload.with);
    assert.equal(upload.with["retention-days"], 30);
    assert.equal(upload.with.overwrite, undefined);
    assert.match(String(upload.with.name), /github\.run_attempt/);
    assert.equal(producer.outputs.artifact_id, "${{ steps." + upload.id + ".outputs.artifact-id }}");
    const download = signing.jobs[target].steps.find(step => step.with?.path === "signed");
    assert.ok(download?.with);
    assert.equal(download.with["artifact-ids"], "${{ needs." + source + ".outputs.artifact_id || '0' }}");
    assert.equal(download.with["merge-multiple"], true);
  }
  assert.equal(resume?.env?.SUBMISSION, "${{ needs.sign.outputs.submission }}");
  assert.equal(resume?.env?.DIGEST, "${{ needs.sign.outputs.digest }}");
});

test("resume checks the retained DMG digest before contacting Apple", () => {
  const changed = run({workflow: true, image: original + "!"});
  assert.notEqual(changed.code, 0);
  assert.deepEqual(changed.calls, []);
  const accepted = run({workflow: true});
  assert.equal(accepted.code, 0, accepted.log);
  assert.deepEqual(accepted.calls, [info, staple, validate, verify, assess]);
});

test("pending submission releases the runner immediately and explains how to resume", () => {
  const result = run({status: "In Progress"});
  assert.notEqual(result.code, 0);
  assert.deepEqual(result.calls, [info]);
  assert.ok(result.summary.includes(id), result.summary);
  assert.match(result.summary, /re-?run|retry|resume/i);
});

for (const status of ["offline", "unreadable", "unknown"]) {
  test(status + " response releases the runner after one lookup", () => {
    const result = run({status});
    assert.notEqual(result.code, 0);
    assert.deepEqual(result.calls, [info]);
    assert.ok(result.summary.includes(id), result.summary);
  });
}

test("malformed submission identifiers never reach Apple or become job outputs", () => {
  const submission = "a".repeat(36);
  const result = run({submission});
  assert.notEqual(result.code, 0);
  assert.deepEqual(result.calls, []);
  const malformed = run({submit: true, submission});
  assert.notEqual(malformed.code, 0);
  assert.equal(malformed.outputs, "");
});

for (const status of ["Invalid", "Rejected"]) {
  test(status + " returns diagnostics without attempting to staple", () => {
    const result = run({status});
    assert.notEqual(result.code, 0);
    assert.deepEqual(result.calls, [info, "notarytool log " + id]);
  });
}

test("only an accepted ticket gets bounded stapling retries", () => {
  const delayed = run({failures: 2});
  assert.equal(delayed.code, 0, delayed.log);
  assert.deepEqual(delayed.calls, [info, staple, "sleep 15", staple, "sleep 30", staple, validate, verify, assess]);
  const exhausted = run({failures: 100});
  assert.notEqual(exhausted.code, 0);
  assert.deepEqual(exhausted.calls, [info, staple, "sleep 15", staple, "sleep 30", staple, "sleep 60", staple]);
});

for (const [gate, last] of [["validate", validate], ["codesign", verify], ["spctl", assess]]) {
  test("a failed " + gate + " check stops the release", () => {
    const result = run({gate});
    assert.notEqual(result.code, 0);
    assert.equal(result.calls.at(-1), last);
  });
}
