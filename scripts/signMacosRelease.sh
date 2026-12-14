#!/usr/bin/env bash
# Run on a fresh macOS runner. Never run the application while its signing key is present.
set -euo pipefail
: "${APPLE_CERTIFICATE:?Missing encrypted Developer ID PKCS#12}"
: "${APPLE_CERTIFICATE_PASSWORD:?Missing PKCS#12 password}"
: "${APPLE_TEAM_ID:?Missing Developer ID team}"
[[ "$(uname -s)" = Darwin && "$APPLE_TEAM_ID" =~ ^[A-Z0-9]{10}$ ]]
[[ "$1" =~ ^[0-9]+\.[0-9]+\.[0-9]+$ ]]
version=$1
name="Miteiru_${version}_aarch64.dmg"
source_dmg="$PWD/candidate/$name"
output="$PWD/signed/$name"
work=$(mktemp -d "$RUNNER_TEMP/miteiru-sign.XXXXXXXX")
keychain="$work/signing.keychain-db"
mount="$work/volume"
stage="$work/image"
app="$stage/Miteiru.app"
previous=()
while IFS= read -r chain; do
  previous+=("$chain")
done < <(security list-keychains -d user | sed -E 's/^[[:space:]]*"//; s/"$//')
cleanup() {
  hdiutil detach "$mount" >/dev/null 2>&1 || true
  if (( ${#previous[@]} )); then security list-keychains -d user -s "${previous[@]}" || true; fi
  security delete-keychain "$keychain" >/dev/null 2>&1 || true
  rm -f "$work/identity.p12"
}
trap cleanup EXIT
mkdir -p "$mount" "$stage" "$PWD/signed"

# Carry only the app and volume icon across. Recreate the Applications link ourselves.
hdiutil attach -readonly -nobrowse -mountpoint "$mount" "$source_dmg"
[[ -d "$mount/Miteiru.app" && ! -L "$mount/Miteiru.app" ]]
ditto --noqtn "$mount/Miteiru.app" "$app"
if [[ -f "$mount/.VolumeIcon.icns" && ! -L "$mount/.VolumeIcon.icns" ]]; then
  cp "$mount/.VolumeIcon.icns" "$stage/"
  SetFile -a C "$stage"
fi
hdiutil detach "$mount"
ln -s /Applications "$stage/Applications"
plist="$app/Contents/Info.plist"
[[ -z "$(find "$app" -type l -print)" ]]
[[ "$(plutil -extract CFBundleIdentifier raw "$plist")" = id.hocky.miteiru ]]
[[ "$(plutil -extract CFBundleShortVersionString raw "$plist")" = "$version" ]]
[[ "$(plutil -extract CFBundleVersion raw "$plist")" = "$version" ]]
[[ "$(plutil -extract CFBundleExecutable raw "$plist")" = miteiru ]]
lipo "$app/Contents/MacOS/miteiru" -verify_arch arm64

# A per-job keychain with one signing identity. Pin the public Developer ID G2 intermediate.
curl -fsSL --retry 3 https://www.apple.com/certificateauthority/DeveloperIDG2CA.cer -o "$work/g2.cer"
echo "f16cd3c54c7f83cea4bf1a3e6a0819c8aaa8e4a1528fd144715f350643d2df3a  $work/g2.cer" | shasum -a 256 -c -
keychain_password=$(openssl rand -hex 32)
security create-keychain -p "$keychain_password" "$keychain"
security set-keychain-settings -lut 3600 "$keychain"
security unlock-keychain -p "$keychain_password" "$keychain"
security import "$work/g2.cer" -k "$keychain" -t cert
(umask 077; printf '%s' "$APPLE_CERTIFICATE" | /usr/bin/base64 -D > "$work/identity.p12")
security import "$work/identity.p12" -k "$keychain" -f pkcs12 -P "$APPLE_CERTIFICATE_PASSWORD" -T /usr/bin/codesign
rm -f "$work/identity.p12"
unset APPLE_CERTIFICATE APPLE_CERTIFICATE_PASSWORD
security set-key-partition-list -S apple-tool:,apple:,codesign: -s -k "$keychain_password" "$keychain" >/dev/null
security list-keychains -d user -s "$keychain" "${previous[@]}"
security unlock-keychain -p "$keychain_password" "$keychain"
unset keychain_password
identity=$(security find-identity -v -p codesigning |
  awk -v team="($APPLE_TEAM_ID)" '/"Developer ID Application: / && index($0, team) {print $2}')
if [[ ! "$identity" =~ ^[A-Fa-f0-9]{40}$ ]]; then
  echo "::error::Expected one valid Developer ID Application identity for the configured team"
  exit 1
fi

# Resources are outside the standard nested-code locations. Sign each library and helper
# explicitly before sealing the outer application, keeping hardened library validation on.
# A leading '=' tells codesign this is an inline requirement, not a file path.
requirement="=anchor apple generic and certificate leaf[field.1.2.840.113635.100.6.1.13] exists and certificate leaf[subject.OU] = \"$APPLE_TEAM_ID\""
sign_code() {
  codesign --force --timestamp --options runtime --sign "$identity" "$1"
  codesign --verify --strict -R "$requirement" "$1"
}
resources="$app/Contents/Resources"
[[ -f "$resources/libmpv/libmpv.2.dylib" && -x "$resources/live-captions/MiteiruLiveCaptionsBridge" ]]
for library in "$resources"/libmpv/*.dylib; do
  sign_code "$library"
done
sign_code "$resources/live-captions/MiteiruLiveCaptionsBridge"
sign_code "$app"
codesign --verify --deep --strict --verbose=2 "$app"
hdiutil create -volname Miteiru -fs HFS+ -format UDZO -srcfolder "$stage" "$output"
codesign --force --timestamp --sign "$identity" "$output"
codesign --verify --strict -R "$requirement" "$output"
echo "Verified Developer ID signatures for Miteiru $version, its helper, libraries and disk image."
