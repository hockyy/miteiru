# Prepare a WinGet submission

Run on Windows with WinGet and Bun (or Node.js 22) after publishing a stable release.

```powershell
bun scripts/winget/prepare.mjs v8.6.1
```

The command checks the public GitHub installer name and SHA-256 against `windows-verification.json`, requires a Miteiru attestation link and runs `winget validate`. The three files appear in `dist/winget-submission/manifests/h/Hocky/Miteiru/8.6.1/` only after validation succeeds. Add `--out dist/winget-submission/verified` to use another root and keep an existing draft intact.

The local command checks release metadata and never installs or publishes anything. Run the [Test WinGet package workflow](../../.github/workflows/winget.yml) for the same tag. On a disposable Windows runner it compares the `winget download` file with the [attested GitHub release](../../docs/RELEASING.md). It separately tests the release installer with the manifest’s silent switch and checks Windows registration and removal.

```powershell
gh workflow run winget.yml --ref main -f tag=v8.6.1
```

Add `-f local_install=true` for the combined `winget install --manifest` test. A local manifest can trigger a Windows security dialog before setup starts. The hosted runner cannot answer it. A successful download and separate installation do not establish that this combined test passed.

Use the three manifests from a successful run and follow [Microsoft’s checklist](https://github.com/microsoft/winget-pkgs/blob/master/doc/FirstContribution.md). Record the actual test results in the submission. Use a clean Windows test machine or Windows Sandbox for interactive testing. Installing a local manifest by hand can change an existing Miteiru installation.
