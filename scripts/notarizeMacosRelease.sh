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
submission="$RUNNER_TEMP/notary-submission.json"
status="$RUNNER_TEMP/notary-status.json"
xcrun notarytool submit "$dmg" "${auth[@]}" --output-format json > "$submission"
id=$(plutil -extract id raw "$submission")
echo "Apple notarization submission $id"
xcrun notarytool wait "$id" "${auth[@]}" --timeout 4h --output-format json > "$status" || true
if [[ ! -s "$status" ]]; then
  xcrun notarytool info "$id" "${auth[@]}" --output-format json > "$status"
fi
result=$(plutil -extract status raw "$status")
if [[ "$result" != Accepted ]]; then
  echo "::error::Apple notarization status for $id is $result"
  xcrun notarytool log "$id" "${auth[@]}" || true
  exit 1
fi
echo "Apple accepted $id"
for delay in 0 15 30 60; do
  sleep "$delay"
  if xcrun stapler staple "$dmg"; then break; fi
done
xcrun stapler validate "$dmg"
codesign --verify --strict --verbose=2 "$dmg"
spctl --assess --type open --context context:primary-signature --verbose=4 "$dmg"
shasum -a 256 "$dmg"
