#!/usr/bin/env bash
# Submitting the outer disk image also sends the app, its helper and all dylibs to Apple.
set -euo pipefail
: "${APPLE_ID:?Missing Apple Account}"
: "${APPLE_PASSWORD:?Missing app-specific password}"
: "${APPLE_TEAM_ID:?Missing team}"
dmg=$1
[[ -f "$dmg" && "$dmg" == *.dmg && $# -le 2 ]]
uuid='^[a-fA-F0-9]{8}-[a-fA-F0-9]{4}-[a-fA-F0-9]{4}-[a-fA-F0-9]{4}-[a-fA-F0-9]{12}$'
auth=(--apple-id "$APPLE_ID" --password "$APPLE_PASSWORD" --team-id "$APPLE_TEAM_ID")
unset APPLE_ID APPLE_PASSWORD APPLE_TEAM_ID
if [[ $# -eq 1 ]]; then
  submission="$RUNNER_TEMP/notary-submission.json"
  digest=$(shasum -a 256 "$dmg" | awk '{print $1}')
  xcrun notarytool submit "$dmg" "${auth[@]}" --output-format json > "$submission"
  id=$(plutil -extract id raw "$submission")
  [[ "$id" =~ $uuid ]]
  printf 'submission=%s\ndigest=%s\n' "$id" "$digest" >> "$GITHUB_OUTPUT"
  echo "Apple notarization submission $id for SHA-256 $digest"
  # Publish a public ticket reference only. It can be checked locally on any OS.
  details=$(codesign -d -vvv "$dmg" 2>&1 || true)
  cdhash=$(sed -n 's/^CDHash=//p' <<< "$details")
  {
    # shellcheck disable=SC2016 # Literal Markdown backticks in the job summary.
    printf '### Submitted to Apple\n\nRequest `%s`  \nSigned DMG SHA-256 `%s`\n' "$id" "$digest"
    if [[ "$cdhash" =~ ^[a-f0-9]{40}$ && "$details" == *"Hash type=sha256 size=32"* ]]; then
      # shellcheck disable=SC2016 # Literal Markdown backticks in the job summary.
      printf '\nCheck ticket availability locally with `bun scripts/checkMacosTicket.mjs --record 2/2/%s`.\n' "$cdhash"
    fi
  } >> "${GITHUB_STEP_SUMMARY:-/dev/null}"
  exit 0
fi

id=${2:?Missing submission ID}
[[ "$id" =~ $uuid ]]
status="$RUNNER_TEMP/notary-status.json"
pause_release() {
  echo "::error::$1 Retry only the notarize job for submission $id. Do not resubmit."
  {
    # shellcheck disable=SC2016 # Literal Markdown backticks in the job summary.
    printf '### Release paused\n\n%s\n\nApple request `%s`. The signed image is saved.\n\n' "$1" "$id"
    echo 'Use the local ticket check in the sign job summary. Once available, rerun only **notarize** to verify and staple the same image.'
  } >> "${GITHUB_STEP_SUMMARY:-/dev/null}"
  exit 1
}
# Never keep a hosted Mac open while Apple processes a request. A retry uses
# the exact signed bytes and submission ID from the original sign job.
if ! xcrun notarytool info "$id" "${auth[@]}" --output-format json > "$status"; then
  pause_release "Apple's notary service could not be reached."
fi
result=$(plutil -extract status raw "$status") || pause_release "Unreadable notary response."
echo "Apple submission $id: $result"
case "$result" in
  Accepted) ;;
  "In Progress") pause_release "Apple is still processing the submission." ;;
  Invalid|Rejected)
    echo "::error::Apple returned $result for $id"
    xcrun notarytool log "$id" "${auth[@]}" || true
    exit 1
    ;;
  *) pause_release "Unexpected notary response." ;;
esac
# Apple's ticket may take a few seconds to propagate after acceptance.
stapled=false
for delay in 0 15 30 60; do
  if (( delay )); then sleep "$delay"; fi
  if xcrun stapler staple "$dmg"; then stapled=true; break; fi
done
if [[ "$stapled" != true ]]; then pause_release "Apple accepted the image but stapling failed."; fi
xcrun stapler validate "$dmg"
codesign --verify --strict --verbose=2 "$dmg"
spctl --assess --type open --context context:primary-signature --verbose=4 "$dmg"
shasum -a 256 "$dmg"
