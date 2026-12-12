#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."

fail() {
  echo "$1" >&2
  exit 1
}

[[ "$(uname -s)" == Darwin ]] || fail "iOS builds need a Mac with Xcode. Run this script on macOS."
xcrun --find devicectl >/dev/null 2>&1 || fail "Install Xcode 15 or newer, open it once, then run: sudo xcode-select -s /Applications/Xcode.app"
command -v pnpm >/dev/null || fail "Install pnpm first: https://pnpm.io/installation"
command -v rustup >/dev/null || fail "Install Rust with rustup first: https://rustup.rs"
[[ -n "${APPLE_DEVELOPMENT_TEAM:-}" ]] || fail "Set APPLE_DEVELOPMENT_TEAM to your Apple team ID, e.g. APPLE_DEVELOPMENT_TEAM=ABCDE12345 pnpm ios:install. Add your Apple ID in Xcode → Settings → Accounts; the team ID is shown under Membership at developer.apple.com/account or as OU in: security find-certificate -c 'Apple Development' -p | openssl x509 -noout -subject"

devices="$(mktemp)"
trap 'rm -f "$devices"' EXIT
xcrun devicectl list devices --json-output "$devices" >/dev/null
device="${IPHONE_ID:-}"
i=0
while [[ -z "$device" ]] && plutil -extract "result.devices.$i.identifier" raw -o - "$devices" >/dev/null 2>&1; do
  if [[ "$(plutil -extract "result.devices.$i.hardwareProperties.deviceType" raw -o - "$devices" 2>/dev/null)" == iPhone &&
    "$(plutil -extract "result.devices.$i.connectionProperties.tunnelState" raw -o - "$devices" 2>/dev/null)" != unavailable ]]; then
    device="$(plutil -extract "result.devices.$i.identifier" raw -o - "$devices")"
  fi
  i=$((i + 1))
done
if [[ -z "$device" ]]; then
  xcrun devicectl list devices >&2 || true
  fail "No iPhone found. Connect it with USB, unlock it, tap Trust, and turn on Settings → Privacy & Security → Developer Mode. To pick a device, set IPHONE_ID to its Identifier from the list above."
fi

rustup target add aarch64-apple-ios
pnpm install --frozen-lockfile
[[ -d src-tauri/gen/apple ]] || pnpm tauri ios init --ci
pnpm tauri ios build --export-method debugging

ipa="$(find src-tauri/gen/apple/build -name '*.ipa' 2>/dev/null | head -n 1 || true)"
[[ -n "$ipa" ]] || fail "The build finished but no .ipa was found in src-tauri/gen/apple/build"
xcrun devicectl device install app --device "$device" "$ipa"
echo "Installed boxmox. If iOS blocks it, trust your Apple ID under Settings → General → VPN & Device Management. Apps signed with a free Apple ID expire after 7 days; run this script again to renew."
