# Releasing Miteiru

Tag the release commit on `main` after updating `package.json` and `docs/whats-new/<version>.md`. Push the commit and tag. Start the **Release** workflow from `main` so the protected macOS signing job can run. Published builds use the exact commit that the tag points to.

```bash
gh workflow run release.yml --ref main -f tag=vX.Y.Z -f platform=all -f publish=true -f draft=true
```

- It builds NSIS (Windows), DMG (macOS) and deb plus AppImage (Linux).
- It tests the Windows installer, the Linux AppImage and the macOS DMG. Windows also tests uninstalling.
- The command above creates or updates a draft. Check the installers, five language packs and smoke reports, then run `gh release edit vX.Y.Z --verify-tag --draft=false --latest`. Omit `-f draft=true` for automatic publication after all installers and packs are present.
- `-f publish=false` keeps test builds as workflow artifacts and skips Developer ID signing.
- `-f platform=windows` (or `macos`, `linux`) rebuilds one platform.

## Developer ID and notarization

The `macos-signing` GitHub Actions environment allows deployments only from the `main` branch. Keep the following secrets in that environment.

| Secret | Contents |
| --- | --- |
| `APPLE_CERTIFICATE` | Single-line base64 of a password-protected PKCS#12 export containing the Developer ID Application certificate and matching private key |
| `APPLE_CERTIFICATE_PASSWORD` | Password for the export |
| `APPLE_TEAM_ID` | Team ID on the certificate |
| `APPLE_ID` | Apple Account email used for notarization |
| `APPLE_PASSWORD` | Dedicated app-specific password from [Apple Account](https://account.apple.com/) |

The [signing workflow](../.github/workflows/sign-macos.yml) signs each libmpv library, the Live Captions helper, the app and its disk image. It uses hardened runtime and secure timestamps, deletes the temporary keychain, submits the DMG to Apple and staples the accepted ticket. A fresh runner checks Gatekeeper and the signatures and runs the app's smoke test before uploading the DMG.

For a draft that already contains a reviewed ad hoc DMG, calculate its SHA-256 locally. These commands replace only the macOS files after verification and leave the draft unpublished. Substitute the release version for `X.Y.Z`.

```bash
digest=$(shasum -a 256 Miteiru_X.Y.Z_aarch64.dmg | awk '{print $1}')
gh workflow run sign-macos.yml --ref main -f tag=vX.Y.Z -f source_sha256="$digest"
```

Protect the private key and keep an encrypted backup outside the checkout. A downloaded `.cer` contains the public certificate only. Renew the Developer ID Application identity before it expires and rotate the two PKCS#12 secrets together. The separate updater keys below have a different purpose.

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

## Testing an update locally

Sign a dummy file with a throwaway key, serve a `latest.json` from localhost, and build the app pointed at it. The override is only for the test build: an `http` endpoint needs `dangerousInsecureTransportProtocol`.

```bash
bun run tauri signer generate -w /tmp/test.key -p test --ci
bun run tauri signer sign -f /tmp/test.key -p test --app-version 8.0.1 Miteiru_8.0.1_x64-setup.exe
```

Then build with `TAURI_CONFIG` setting `plugins.updater.pubkey` to `/tmp/test.key.pub`, the endpoint to the local server, and `dangerousInsecureTransportProtocol: true`.
