# Microsoft Store package for Windows

The [local packaging command](../scripts/makeWindowsStore.mjs) turns an existing x64 Miteiru release into an unsigned MSIX for [Partner Center](https://partner.microsoft.com/dashboard). It leaves the executable, NSIS installer, release resources and GitHub workflow untouched. It cannot register, sign, install or publish the app.

## Get the Store identity

Start at [Microsoft Store developer enrollment](https://developer.microsoft.com/en-us/microsoft-store/register). Sign in if already registered. Choose the correct account type for your publishing activity, complete Microsoft's identity check and review the agreements. [First publication requires Partner Center](https://learn.microsoft.com/en-us/windows/apps/publish/msstore-dev-cli/overview).

In Partner Center, create an **MSIX** app, reserve its name and open **Product management → Product identity**. Copy the [identity values](https://learn.microsoft.com/windows/apps/publish/view-app-identity-details) exactly, including case, spaces and the publisher's `CN=` prefix.

| Command option | Value |
| --- | --- |
| `--identity` | `Package/Identity/Name` |
| `--publisher` | `Package/Identity/Publisher` |
| `--publisher-name` | `Package/Properties/PublisherDisplayName` |
| `--display-name` | Reserved app name shown to customers |

The numeric Store ID and package family name serve other purposes. Neither belongs in `--identity`.

## Package a release

Use Windows with Bun, the project's installed dependencies and the x64 **MakeAppx** tool from the Windows SDK. Start from the repository root after a normal Windows release build has populated `src-tauri/target/release/miteiru.exe` and `src-tauri/resources/`. Substitute all four values below. The sample identity only exercises packaging and is unsuitable for submission.

```powershell
bun scripts/makeWindowsStore.mjs `
  --identity 'Miteiru.LocalPackagingTest' `
  --publisher 'CN=Miteiru Local Packaging Test' `
  --publisher-name 'Miteiru Test & Review' `
  --display-name 'Miteiru Packaging Test'
```

The command validates the release version, architecture and language-pack manifest. It copies the app, libmpv, Live Captions helper, language-pack manifest and license notices to a temporary directory. Tauri creates the three Windows logo sizes from Miteiru's icon. MakeAppx validates, packs and unpacks the MSIX, then the script compares every extracted payload file against the original by SHA-256.

The result is `dist/windows-store/<identity>_<version>.0_x64.msix`. The Store reserves the fourth version component. Increment the app version for each new submission. Move an earlier local package aside before repeating the same command.

## Check before submission

- Include the [desktop privacy policy](https://miteiru.hocky.id/privacy), [support contact](https://miteiru.hocky.id/privacy#report) and an accurate disclosure of optional OpenRouter features. Review [Store policies](https://learn.microsoft.com/en-us/windows/apps/publish/store-policies) including consent, generative content safeguards and the reporting process. Confirm the support mailbox receives reports.
- Use [The Seaside Train](https://miteiru.hocky.id/seaside-train) for a repeatable playback check. Open the downloaded MKV, select Japanese with English underneath and click 電車 as the train arrives. Switch study languages and verify that the other three tracks and dictionaries work.
- The Store [signs certified MSIX packages for free](https://learn.microsoft.com/windows/apps/package-and-deploy/code-signing-options). The local output is unsigned and cannot be installed normally. The NSIS installer distributed through GitHub still needs its own Authenticode identity.
- Use the matching published GitHub language packs. Verify all five filenames, sizes and SHA-256 digests against the staged manifest. Store builds must use Store app updates. The script refuses a configured Tauri updater public key. Use a fresh executable built from the same configuration.
- The package targets x64 Windows 10 version 2004 and later. It relies on WebView2 already being present. Live Captions uses the .NET Desktop Runtime (8 or later) and requires a compatible Windows version. The optional SenseVoice model and ONNX runtime are available separately from Home → Downloads → Live captions. Check the availability and setup instructions for optional yt-dlp and FFmpeg tools.
- In the [MSIX submission](https://learn.microsoft.com/windows/apps/publish/publish-your-app/msix/create-app-submission), explain why the app requests `runFullTrust`. Miteiru is a Win32 desktop player that opens local media, loads libmpv and starts helper processes. Review Store policies, media rights, third-party licenses, privacy disclosures, screenshots, age ratings and certification notes.
- Before making the app public, test a signed build on clean Windows machines. Check first launch, video playback, language downloads, profile storage, upgrade and uninstall. MSIX can redirect application data, so verify migration from an existing NSIS install separately. Successful MakeAppx validation alone cannot establish runtime compatibility or Store acceptance.
