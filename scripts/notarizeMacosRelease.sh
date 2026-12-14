#!/usr/bin/env bash
# Submitting the outer disk image also sends the app, its helper and all dylibs to Apple.
set -euo pipefail
: "${APPLE_ID:?Missing Apple Account}"
: "${APPLE_PASSWORD:?Missing app-specific password}"
: "${APPLE_TEAM_ID:?Missing team}"
dmg=$1
[[ -f "$dmg" && "$dmg" == *.dmg ]]
auth=(--apple-id "$APPLE_ID" --password "$APPLE_PASSWORD" --team-id "$APPLE_TEAM_ID")
unset APPLE_ID APPLE_PASSWORD APPLE_TEAM_ID
if [[ $# -eq 1 ]]; then
  submission="$RUNNER_TEMP/notary-submission.json"
  digest=$(shasum -a 256 "$dmg" | awk '{print $1}')
  xcrun notarytool submit "$dmg" "${auth[@]}" --output-format json > "$submission"
  id=$(plutil -extract id raw "$submission")
  [[ "$id" =~ ^[a-fA-F0-9-]{36}$ ]]
  printf 'submission=%s\ndigest=%s\n' "$id" "$digest" >> "$GITHUB_OUTPUT"
  echo "Apple notarization submission $id for SHA-256 $digest"
  exit 0
fi

id=${2:?Missing submission ID}
status="$RUNNER_TEMP/notary-status.json"
deadline=$((SECONDS + 4 * 60 * 60))
delay=15
failures=0
while true; do
  if xcrun notarytool info "$id" "${auth[@]}" --output-format json > "$status"; then
    result=$(plutil -extract status raw "$status")
    echo "Apple submission $id after ${SECONDS}s: $result"
    failures=0
    case "$result" in
      Accepted) break ;;
      "In Progress") ;;
      *)
        echo "::error::Apple returned $result for $id"
        xcrun notarytool log "$id" "${auth[@]}" || true
        exit 1
        ;;
    esac
  else
    failures=$((failures + 1))
    echo "Unable to reach Apple's notary service (attempt $failures)."
  fi
  if (( SECONDS >= deadline || failures >= 6 )); then
    echo "::error::Retry failed jobs to resume notarization request $id without resubmitting."
    exit 1
  fi
  sleep "$delay"
  if (( delay < 120 )); then delay=$((delay * 2)); fi
done
for delay in 0 15 30 60; do
  sleep "$delay"
  if xcrun stapler staple "$dmg"; then break; fi
done
xcrun stapler validate "$dmg"
codesign --verify --strict --verbose=2 "$dmg"
spctl --assess --type open --context context:primary-signature --verbose=4 "$dmg"
shasum -a 256 "$dmg"
