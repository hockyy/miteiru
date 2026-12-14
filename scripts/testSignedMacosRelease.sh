#!/usr/bin/env bash
# A second macOS runner tests the signed download with no signing credentials.
set -euo pipefail
dmg=$1
version=$2
mode=${3:-}
if [[ -n "$mode" ]]; then
  [[ "$mode" == --developer-id-only && "$version" == 8.6.0 ]]
  echo "8.6.0 uses Developer ID only. Skipping ticket and Gatekeeper checks."
else
  xcrun stapler validate "$dmg"
  spctl --assess --type open --context context:primary-signature --verbose=4 "$dmg"
fi
codesign --verify --strict "$dmg"
volume=$(mktemp -d "$RUNNER_TEMP/miteiru-test.XXXXXXXX")
app="$volume/Miteiru.app"
cleanup() {
  if [[ -n "${server:-}" ]]; then kill "$server" 2>/dev/null || true; fi
  hdiutil detach "$volume" || true
}
trap cleanup EXIT
hdiutil attach -readonly -nobrowse -mountpoint "$volume" "$dmg"
codesign --verify --deep --strict --verbose=2 "$app"
if [[ -z "$mode" ]]; then
  spctl --assess --type execute --verbose=4 "$app"
fi
[[ "$(readlink "$volume/Applications")" == /Applications ]]
team=$(codesign -dv --verbose=4 "$dmg" 2>&1 | sed -n 's/^TeamIdentifier=//p')
[[ "$team" =~ ^[A-Z0-9]{10}$ ]]
requirement="=anchor apple generic and certificate leaf[field.1.2.840.113635.100.6.1.13] exists and certificate leaf[subject.OU] = \"$team\""
codesign --verify --strict -R "$requirement" "$dmg"
resources="$app/Contents/Resources"
for code in "$app" "$resources/live-captions/MiteiruLiveCaptionsBridge" "$resources"/libmpv/*.dylib; do
  codesign --verify --strict -R "$requirement" "$code"
  details=$(codesign -dv --verbose=4 "$code" 2>&1)
  [[ "$details" == *"(runtime)"* && "$details" == *"Timestamp="* ]]
done

export MITEIRU_USER_DATA_DIR="$RUNNER_TEMP/miteiru-profile"
export MITEIRU_SMOKE_LANGUAGE_PACKS="$PWD/dist/language-packs"
export MITEIRU_LANGUAGE_PACK_URL='http://127.0.0.1:8765/'
python3 -m http.server --bind 127.0.0.1 8765 --directory "$MITEIRU_SMOKE_LANGUAGE_PACKS" &
server=$!
bash scripts/runSmokeTest.sh "$app/Contents/MacOS/miteiru" "$PWD/smoke.json" "$PWD/smoke.png"
python3 - "$version" <<'PY'
import json, sys
with open("smoke.json") as report:
    results = json.load(report)
checks = "page zoom backend store analyzer player youtube mkv scrollWindow aiStream languages".split()
for check in set(checks) | results.keys():
    if results.get(check, {}).get("ok") is not True:
        sys.exit(f'Failed or missing check: {check} {results.get(check)}')
if results["backend"]["value"] != sys.argv[1]:
    sys.exit("Signed app has the wrong version")
if results["languages"]["value"]["packs"]["via"]["vietnamese"] != "download":
    sys.exit("Language pack download was not tested")
print(json.dumps(results, indent=2))
PY
# Keep a sealed app for the optional in-app update archive after the DMG detaches.
ditto "$app" "$RUNNER_TEMP/Miteiru.app"
