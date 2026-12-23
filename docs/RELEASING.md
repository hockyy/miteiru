# Releasing Miteiru

Tag the release commit on `main` after updating `package.json` and `docs/whats-new/<version>.md`. Push the commit and tag. Start the **Release** workflow from `main` so the protected macOS signing job can run. Published builds use the exact commit that the tag points to.

```bash
gh workflow run release.yml --ref main -f tag=vX.Y.Z -f platform=all -f publish=true -f draft=true
```

- It builds NSIS (Windows), DMG (macOS) and deb plus AppImage (Linux).
- It tests the Windows installer, the Linux AppImage and the macOS DMG. Windows also tests uninstalling.
- The command above creates or updates a draft. Check the installers, smoke reports and ten pack sources, then run `gh release edit vX.Y.Z --verify-tag --draft=false --latest`. Omit `-f draft=true` for automatic publication after all installers and packs are present.
- `-f publish=false` keeps test builds as workflow artifacts and skips Developer ID, Authenticode and GitHub attestations.
- `-f platform=windows` (or `macos`, `linux`) rebuilds one platform.

Keep a copy of the complete `language-packs.json` from the build artifacts.
Starting with 8.11.1, the release includes this manifest and only new or changed
packs. Keep earlier public releases available. The installer fetches each reused
pack from its recorded `releaseTag` and checks its size and SHA-256. The workflow
artifact still contains every pack for offline testing, including `notes-en`.

Run `node scripts/releaseLanguagePacks.mjs verify vX.Y.Z <artifact-directory>`
before publishing a draft. To reconstruct the pack collection on another machine,
use `node scripts/releaseLanguagePacks.mjs download vX.Y.Z <empty-directory>`.
For a local installer targeting a public release, set `MITEIRU_LANGUAGE_PACKS_DIR`
to the complete workflow artifact. To prepare a new release locally, run
`node scripts/releaseLanguagePacks.mjs plan vX.Y.Z dist/language-packs` after
building the packs and use the resulting directory.

For compatible vocabulary or lesson changes, use the
[study pack revision process](STUDY_PACKS.md#prepare-a-data-only-update).
Review changed revisions against the latest published manifest before
tagging an app release, including any standalone study pack updates.

## Windows signing and verification

For Windows releases, including drafts, run **Release** from `main`. A clean runner installs, tests and uninstalls the app. An isolated job checks the installer hash against the tested bytes, records [GitHub build provenance](https://github.com/hockyy/miteiru/attestations) and uploads the installer and `windows-verification.json`. To check a download with the GitHub CLI, substitute its version for `X.Y.Z`.

```powershell
gh attestation verify Miteiru_X.Y.Z_x64-setup.exe --repo hockyy/miteiru --signer-workflow hockyy/miteiru/.github/workflows/release.yml --source-ref refs/heads/main
Get-AuthenticodeSignature .\Miteiru_X.Y.Z_x64-setup.exe
```

The first check establishes which workflow published those bytes. The second shows the publisher that Windows can verify. Without a Windows signing identity, the installer remains unsigned and the verification file reports `authenticode: false` with a null publisher. Even a signed download can initially trigger [SmartScreen](https://learn.microsoft.com/windows/apps/package-and-deploy/smartscreen-reputation).

### Signing on a Windows workstation

Install the Windows SDK and the issuer's hardware or cloud signing client. Use a publicly trusted code-signing certificate with its key available in the current user's Personal store. Select its thumbprint from the first command and pass it to the second.

```powershell
Get-ChildItem Cert:\CurrentUser\My -CodeSigningCert | Select-Object Subject, Thumbprint, NotAfter
.\scripts\signWindowsRelease.ps1 -CertificateThumbprint YOUR_40_HEX_DIGIT_THUMBPRINT
```

This builds the Live Captions helper and NSIS installer locally. The script checks the timestamped installer and staged helper signatures. Tauri restores the unsigned Cargo executable after packaging, so inspect the installed `miteiru.exe` to check the app signature. A local certificate does not grant GitHub runners access to that key.

### Signing automatically with Azure Artifact Signing

1. Check [Public Trust eligibility](https://learn.microsoft.com/azure/artifact-signing/quickstart) and complete identity validation. Assign the signing principal the **Artifact Signing Certificate Profile Signer** role at the certificate profile scope.
2. Protect a GitHub environment named `windows-signing` by allowing deployments from `main` only. Configure [Azure OIDC federation](https://learn.microsoft.com/azure/developer/github/connect-from-azure-openid-connect) for the subject `repo:hockyy/miteiru:environment:windows-signing`. No private key or client secret goes into GitHub.
3. Set environment variables in that GitHub environment for `AZURE_CLIENT_ID`, `AZURE_TENANT_ID`, `AZURE_SUBSCRIPTION_ID`, `WINDOWS_SIGNING_ENDPOINT` (for example `https://eus.codesigning.azure.net`), `WINDOWS_SIGNING_ACCOUNT` and `WINDOWS_SIGNING_PROFILE`.
4. Set two **repository variables** together. Use `azure` for `WINDOWS_SIGNING` and the certificate's exact Windows simple display name for `WINDOWS_PUBLISHER`. Make the first run a draft and verify the download before publication.

Once enabled, a missing setting, failed signature, wrong publisher or missing timestamp stops publication. Tauri signs the Windows binaries while bundling, before creating any updater signature. The verification runner checks the installed app, uninstaller and Live Captions executable and DLL. It never receives Azure credentials. Do not alter the installer after signing, as that would invalidate its digest and updater signature.

### Other Windows distribution channels

After publishing the GitHub installer, [prepare and test the WinGet package](../scripts/winget/README.md) on a temporary runner. For distribution through the Microsoft Store, use the separate [MSIX packaging guide](WINDOWS_STORE.md) with the reserved Partner Center identity.

## Developer ID and notarization

Restrict both GitHub Actions environments to the `main` branch. Configure `macos-notary-delay` with a [10-minute wait timer](https://docs.github.com/en/actions/reference/workflows-and-actions/deployments-and-environments#wait-timer) and no secrets. Keep the five Apple secrets in `macos-signing`. The [release workflow](../.github/workflows/release.yml) passes their names to the [signing workflow](../.github/workflows/sign-macos.yml). Only the `sign` and `notarize` jobs use this protected environment.

| Secret | Contents |
| --- | --- |
| `APPLE_CERTIFICATE` | Single-line base64 of a password-protected PKCS#12 export containing the Developer ID Application certificate and matching private key |
| `APPLE_CERTIFICATE_PASSWORD` | Password for the export |
| `APPLE_TEAM_ID` | Team ID on the certificate |
| `APPLE_ID` | Apple Account email used for notarization |
| `APPLE_PASSWORD` | Dedicated app-specific password from [Apple Account](https://account.apple.com/) |

Keep an encrypted backup of the private key outside the checkout. A downloaded `.cer` contains the public certificate only. Renew the Developer ID Application identity before it expires and rotate the two PKCS#12 secrets together. The Tauri updater uses separate keys.

### Normal release

The `v8.6.0` draft is a one-time exception. With `draft=true`, the Release workflow verifies the Developer ID signatures, signed image hash and installed app on a fresh Mac. It skips submission, the wait timer, stapling and Gatekeeper assessment. This path requires a manual-install build and an unpublished draft. All other tags use the normal steps below.

1. `sign` applies Developer ID signatures and secure timestamps to the libmpv libraries, Live Captions helper, app and disk image. It enables hardened runtime for the code, deletes the temporary keychain, saves the signed DMG and submits it once. The job summary records the Apple request ID and the SHA-256 of the submitted DMG.
2. GitHub waits 10 minutes before assigning a runner to `notary-delay`. The wait consumes no runner minutes. A short Ubuntu job then lets `notarize` start.
3. `notarize` downloads the original artifact by ID, verifies the DMG hash and asks Apple for its status once. An `In Progress` result fails the job promptly and blocks publication. After acceptance, the job staples and validates the ticket, with up to four stapling attempts for ticket propagation. The check and stapling step has a five-minute limit within a seven-minute job.
4. `verify` checks Gatekeeper and the nested signatures on a fresh Mac, then smoke-tests the installed app before uploading the verified files. See [Apple's notarization workflow](https://developer.apple.com/documentation/security/customizing-the-notarization-workflow).

### Resume an existing submission

If Apple is still processing the request or the status check failed, **keep the original run and signed DMG**. Rerunning `sign`, rerunning all jobs or dispatching signing with a source hash creates a new submission. Re-signing changes the signed bytes.

Copy the `bun scripts/checkMacosTicket.mjs --record` command, including the record name, from the successful `sign` summary and run it locally on any OS. The [ticket checker](../scripts/checkMacosTicket.mjs) sends only a public code-signature record name to Apple. It needs no Apple credentials. If the summary lacks a command, use the [saved image](#signed-image-backups-and-older-runs).

| Exit code | Meaning | Next step |
| --- | --- | --- |
| `0` | Apple has a public ticket | Retry `notarize` to confirm acceptance and staple it. |
| `2` | No public ticket found | Check later or query Apple directly. Pending and rejected requests can both produce this result. |
| `1` | Inconclusive | Check the error, the supplied record or the signed DMG hash before trying again. |

For the authoritative status, use `xcrun notarytool info SUBMISSION_ID --keychain-profile PROFILE` on a Mac with a saved credentials profile, or [Apple's authenticated status API](https://developer.apple.com/documentation/notaryapi/get-submission-status). For `Invalid` or `Rejected`, review the Apple log in the failed job or run `xcrun notarytool log SUBMISSION_ID --keychain-profile PROFILE`. Correct the reported issues before submitting a new build.

From Windows or Linux, the signing workflow also offers a **status-only** check. Pass the submission UUID and leave `source_sha256` empty. It runs one short job on a hosted Mac with no checkout or release write access. Use the free local check for routine monitoring. A successful status check can still say `In Progress` in its summary.

```bash
gh workflow run sign-macos.yml --ref main -f tag=vX.Y.Z -f check_submission=SUBMISSION_ID
```

Once a ticket is available or Apple confirms acceptance, select **Re-run this job** on `notarize` in Actions. The [CLI equivalent](https://cli.github.com/manual/gh_run_rerun) uses the numeric `databaseId` of the latest `notarize` job from the original run. Replace the uppercase placeholders below.

```bash
gh run view RUN_ID --json jobs --jq '.jobs[] | [.name, .databaseId, .conclusion] | @tsv'
gh run rerun --job NOTARIZE_JOB_ID
```

This skips signing and the initial delay. GitHub reruns dependent jobs, including verification. A **Release** run can publish automatically if the original inputs allowed it. If only `verify` failed for a transient reason, retry that job using its own ID.

### Signed image backups and older runs

Current runs retain `macos-pending-notarization-<attempt>` and `macos-notarized-<attempt>` for 30 days. Published macOS builds also retain the language packs for 30 days. To preserve the submitted bytes, download the pending artifact from the successful signing attempt before it expires. Use its full name and the **signed DMG SHA-256** from the submission summary or log. The draft's source hash and the artifact ZIP hash refer to different files.

```bash
gh run download RUN_ID --name ARTIFACT_NAME --dir ../submission-RUN_ID
bun scripts/checkMacosTicket.mjs ../submission-RUN_ID/Miteiru_X.Y.Z_aarch64.dmg SIGNED_DMG_SHA256
```

[GitHub reruns](https://docs.github.com/en/actions/how-tos/manage-workflow-runs/re-run-workflows-and-jobs) use the original revision and are available for 30 days from the initial run. Older runs used `macos-pending-notarization` with seven-day retention and could poll Apple on a Mac for four hours. Confirm acceptance before retrying those runs. A local copy preserves the image for manual recovery on a Mac. It cannot restore an expired Actions artifact to the original job.

### First-time signing of an existing draft

For a draft that already contains a reviewed ad hoc DMG, calculate its SHA-256 locally. These commands replace only the macOS files after verification and leave the draft unpublished. Substitute the release version for `X.Y.Z`.

```bash
digest=$(shasum -a 256 Miteiru_X.Y.Z_aarch64.dmg | awk '{print $1}')
gh workflow run sign-macos.yml --ref main -f tag=vX.Y.Z -f source_sha256="$digest"
```

## In-app updates

Installed copies check `https://github.com/hockyy/miteiru/releases/latest/download/latest.json`, a few seconds after starting. That is `plugins.updater` in `src-tauri/tauri.conf.json`.

`latest.json` lists, for each platform, the update file and its signature:

| Platform | Update file |
| --- | --- |
| Windows | the NSIS installer |
| macOS | `Miteiru_<version>_aarch64.app.tar.gz` |
| Linux | the AppImage |

The Release workflow's last job writes `latest.json` from the `.sig` files the build jobs uploaded (`scripts/makeUpdaterManifest.mjs`).

The app installs an update only if its signature matches the public key built into it, and only if the signature was made for the version `latest.json` announces (`requireSignedVersion`). A tampered `latest.json` can't push an old release, and nobody without the private key can push a file.

### One-time setup: the signing key

Until this is done, release builds don't check for updates (the public key in `tauri.conf.json` is empty), and releases ship without update files.

1. Make the key pair. Keep the private key and its password somewhere safe, such as a password manager. **If they are lost, installed copies can never be updated again**; users would have to reinstall by hand.
   ```bash
   bun run tauri signer generate -w ~/.tauri/miteiru.key
   ```
2. Give the Release workflow the private key and its password:
   ```bash
   gh secret set TAURI_SIGNING_PRIVATE_KEY < ~/.tauri/miteiru.key
   gh secret set TAURI_SIGNING_PRIVATE_KEY_PASSWORD
   ```
3. Put the public key in the app. Copy the contents of `~/.tauri/miteiru.key.pub` into `plugins.updater.pubkey` in `src-tauri/tauri.conf.json` and merge that. The public key isn't secret.

From the next release on, the workflow signs the update files and publishes `latest.json`. Copies built from that point on update themselves.

If both keys are absent, the workflow reports manual installation once in the job summary. If only one key is configured, the workflow stops before packaging.

### Which installs update

- Windows (NSIS, passive install), macOS (the app bundle is replaced) and the Linux AppImage update themselves.
- The `.deb` doesn't; users install the new `.deb`.
- Development and debug builds never check.
- The smoke test (`MITEIRU_SMOKE_TEST`) doesn't check either.

## Update the Homebrew cask

Once Apple has accepted the release and the signed image is public, update the version and SHA-256 in [the publisher’s cask](https://github.com/hockyy/homebrew-tap/blob/main/Casks/miteiru.rb). Use the final stapled disk image. The checksum changes when the ticket is added.

On a Mac, download the published asset to an empty folder and compare its digest with GitHub’s.

```sh
version=8.6.1
file="Miteiru_${version}_aarch64.dmg"
gh release download "v$version" --repo hockyy/miteiru --pattern "$file"
shasum -a 256 "$file"
gh release view "v$version" --repo hockyy/miteiru --json assets --jq '.assets[] | select(.name | endswith(".dmg")) | .digest'
xcrun stapler validate "$file"
```

After pushing the cask, check [the Mac installation test](https://github.com/hockyy/homebrew-tap/actions/workflows/check.yml). It installs from Homebrew, verifies Gatekeeper and the version, runs the player with the published language packs and uninstalls it.

## Testing an update locally

Sign a dummy file with a throwaway key, serve a `latest.json` from localhost, and build the app pointed at it. The override is only for the test build: an `http` endpoint needs `dangerousInsecureTransportProtocol`.

```bash
bun run tauri signer generate -w /tmp/test.key -p test --ci
bun run tauri signer sign -f /tmp/test.key -p test --app-version 8.0.1 Miteiru_8.0.1_x64-setup.exe
```

Then build with `TAURI_CONFIG` setting `plugins.updater.pubkey` to `/tmp/test.key.pub`, the endpoint to the local server, and `dangerousInsecureTransportProtocol: true`.
