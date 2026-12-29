; Hooks for Tauri's NSIS installer (bundle.windows.nsis.installerHooks in tauri.windows.conf.json).

; Keep Tauri's upgrade, WebView2 and uninstall logic. MUI reads these settings
; when it creates the native pages, before any of the install hooks run.
SetFont "Segoe UI" 9
!define MUI_HEADERIMAGE_RIGHT
!define MUI_TEXTCOLOR "172C46"
!define MUI_WELCOMEPAGE_TITLE "Welcome to Miteiru"
!define MUI_WELCOMEPAGE_TEXT "Click a word in the subtitles to look it up. Replay the line to hear it again.$\r$\n$\r$\nMiteiru installs for your Windows account. Choose your languages when you open the app.$\r$\n$\r$\nUpdating? Save your work and close Miteiru first."
!define MUI_DIRECTORYPAGE_TEXT_TOP "Choose Next to install Miteiru here, or Browse to pick a different folder."
!define MUI_DIRECTORYPAGE_TEXT_DESTINATION "Miteiru folder"
!define MUI_FINISHPAGE_TITLE "Miteiru is ready"
!define MUI_FINISHPAGE_TEXT "Choose a language, then drop a video onto the home screen or paste a YouTube link. Click a subtitle word to look it up."
!define MUI_FINISHPAGE_RUN_TEXT "Open Miteiru"
!define MUI_FINISHPAGE_SHOWREADME_NOTCHECKED
!define MUI_FINISHPAGE_LINK "See how to get started"
!define MUI_FINISHPAGE_LINK_LOCATION "https://miteiru.hocky.id/#how-to"
!define MUI_FINISHPAGE_LINK_COLOR "1258A8"
!define MUI_UNCONFIRMPAGE_TEXT_TOP "This removes Miteiru from your Windows account. Leave the box below unchecked to keep your app data."

; Go straight from a successful installation to the launch options. Errors
; still stay on the details page. Passive and silent updates keep their own flow.
!macro NSIS_HOOK_POSTINSTALL
  ${If} $PassiveMode = 0
  ${AndIfNot} ${Silent}
    SetAutoClose true
  ${EndIf}
!macroend

; The first 8.0.0 build (published 2026-11-07) installed its language data here: 21,301 files
; (141 MiB) in language-assets. Later builds download languages instead, but an install over it does not
; always remove them: reinstalling the same version and silent installs (/S) skip the uninstall of the
; old copy. Miteiru would then take the leftovers for bundled data, never offer the packs, and rebuild
; its dictionaries from them. So the folder goes before any file is copied; the full offline build
; (tauri.full.conf.json) copies its own right after.
!macro NSIS_HOOK_PREINSTALL
  ; Silent upgrades from 8.12.0 may leave the bundled recognizer behind.
  ; Remove only known files from the program folder. User packs live elsewhere.
  ${If} ${FileExists} "$INSTDIR\live-captions\*.*"
    !insertmacro CheckIfAppIsRunning "$INSTDIR\${MAINBINARYNAME}.exe" "${PRODUCTNAME}"
    Delete "$INSTDIR\live-captions\sherpa-onnx.dll"
    Delete "$INSTDIR\live-captions\sherpa-onnx-c-api.dll"
    Delete "$INSTDIR\live-captions\onnxruntime.dll"
    Delete "$INSTDIR\live-captions\licenses\onnxruntime.txt"
    Delete "$INSTDIR\live-captions\licenses\sherpa-onnx.txt"
    Delete "$INSTDIR\live-captions\model\model.int8.onnx"
    Delete "$INSTDIR\live-captions\model\silero_vad.onnx"
    Delete "$INSTDIR\live-captions\model\tokens.txt"
    Delete "$INSTDIR\live-captions\model\LICENSE"
    Delete "$INSTDIR\live-captions\model\LICENSE.silero"
    Delete "$INSTDIR\live-captions\model\LICENSE.sherpa-onnx"
    Delete "$INSTDIR\live-captions\model\MODEL_LICENSE.md"
    Delete "$INSTDIR\live-captions\model\NOTICE.txt"
    RMDir "$INSTDIR\live-captions\model"
    ClearErrors
  ${EndIf}
  ${If} ${FileExists} "$INSTDIR\language-assets\*.*"
    ; A running copy could hold files open, leaving half a folder behind: close it first, as the
    ; installer does before copying.
    !insertmacro CheckIfAppIsRunning "$INSTDIR\${MAINBINARYNAME}.exe" "${PRODUCTNAME}"
    RMDir /r "$INSTDIR\language-assets"
    ClearErrors
  ${EndIf}
!macroend
