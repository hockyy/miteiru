# Prepare a WinGet submission

Run on Windows with WinGet and Bun (or Node.js 22) after publishing a stable release.

```powershell
bun scripts/winget/prepare.mjs v8.6.1
```

The command checks the public GitHub installer name and SHA-256 against `windows-verification.json`, requires a Miteiru attestation link and runs `winget validate`. The three files appear in `dist/winget-submission/manifests/h/Hocky/Miteiru/8.6.1/` only after validation succeeds. Add `--out dist/winget-submission/verified` to use another root and keep an existing draft intact.

The local command checks release metadata and never installs or publishes anything. Run the [Test WinGet package workflow](../../.github/workflows/winget.yml) for the same tag. It checks the [GitHub attestation](../../docs/RELEASING.md), generates the manifests, installs the published build on a disposable Windows runner and verifies its registration and removal.

```powershell
gh workflow run winget.yml --ref main -f tag=v8.6.1
```

Use the three manifests from a successful run and follow [Microsoft’s checklist](https://github.com/microsoft/winget-pkgs/blob/master/doc/FirstContribution.md) to submit the package. Installing a local manifest by hand can change an existing Miteiru installation.
