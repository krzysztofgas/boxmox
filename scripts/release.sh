#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."

version=${1:?usage: pnpm release <version>, for example pnpm release 0.2.0}
version=${version#v}
tag="v$version"
key=${TAURI_SIGNING_KEY_FILE:-$HOME/.tauri/boxmox.key}

fail() { echo "$*" >&2; exit 1; }

[[ $version =~ ^[0-9]+\.[0-9]+\.[0-9]+$ ]] || fail "Version must look like 1.2.3"
for cmd in gh jq podman makensis cargo-xwin; do
  command -v "$cmd" >/dev/null || fail "Missing $cmd (Arch: sudo pacman -S podman, yay -S nsis, cargo install cargo-xwin)"
done
rustup target list --installed | grep -qx x86_64-pc-windows-msvc || fail "Run: rustup target add x86_64-pc-windows-msvc"
[[ -s $key ]] || fail "Updater signing key not found at $key"
[[ -z $(git status --porcelain) ]] || fail "Commit or stash your changes first"
[[ $(git branch --show-current) == main ]] || fail "Switch to main first"
git fetch -q origin main --tags
git merge-base --is-ancestor origin/main HEAD || fail "main is behind origin/main: pull first"
! git rev-parse -q --verify "refs/tags/$tag" >/dev/null || fail "Tag $tag already exists"
repo=$(gh repo view --json nameWithOwner -q .nameWithOwner)

bumped=(package.json src-tauri/tauri.conf.json src-tauri/Cargo.toml src-tauri/Cargo.lock)
trap 'git checkout -- "${bumped[@]}"' ERR
for f in package.json src-tauri/tauri.conf.json; do
  jq --arg v "$version" '.version = $v' "$f" > "$f.tmp" && mv "$f.tmp" "$f"
done
sed -i "0,/^version = \".*\"/s//version = \"$version\"/" src-tauri/Cargo.toml

pnpm test

podman build -q -t boxmox-linux -f scripts/linux.Containerfile scripts >/dev/null
podman run --rm -v "$PWD":/src -v "$key":/key:ro -v boxmox-node-modules:/src/node_modules -v boxmox-cargo:/root/.cargo/registry \
  -e TAURI_SIGNING_PRIVATE_KEY=/key -e TAURI_SIGNING_PRIVATE_KEY_PASSWORD= -e CARGO_TARGET_DIR=/src/src-tauri/target/ubuntu \
  -e APPIMAGE_EXTRACT_AND_RUN=1 boxmox-linux sh -c "pnpm install --frozen-lockfile && pnpm tauri build --bundles appimage,deb,rpm"

export TAURI_SIGNING_PRIVATE_KEY=$key TAURI_SIGNING_PRIVATE_KEY_PASSWORD=""
pnpm tauri build --runner cargo-xwin --target x86_64-pc-windows-msvc --bundles nsis

linux=src-tauri/target/ubuntu/release/bundle
appimage=$(ls "$linux"/appimage/*_"$version"_*.AppImage)
deb=$(ls "$linux"/deb/*_"$version"_*.deb)
rpm=$(ls "$linux"/rpm/*-"$version"-*.rpm)
nsis=$(ls src-tauri/target/x86_64-pc-windows-msvc/release/bundle/nsis/*_"$version"_*-setup.exe)

entry() { jq -n --arg url "https://github.com/$repo/releases/download/$tag/$(basename "$1")" --rawfile sig "$1.sig" '{url: $url, signature: $sig}'; }
latest=$(mktemp -d)/latest.json
jq -n --arg v "$version" --arg date "$(date -u +%Y-%m-%dT%H:%M:%SZ)" \
  --argjson appimage "$(entry "$appimage")" --argjson deb "$(entry "$deb")" \
  --argjson rpm "$(entry "$rpm")" --argjson nsis "$(entry "$nsis")" \
  '{version: $v, notes: "", pub_date: $date, platforms: {
    "linux-x86_64": $appimage, "linux-x86_64-appimage": $appimage,
    "linux-x86_64-deb": $deb, "linux-x86_64-rpm": $rpm,
    "windows-x86_64": $nsis, "windows-x86_64-nsis": $nsis}}' > "$latest"

git commit -qm "Release $tag" -- "${bumped[@]}"
trap - ERR
git push --no-verify origin main
gh release create "$tag" --target "$(git rev-parse HEAD)" --title "boxmox $tag" --generate-notes \
  "$appimage" "$appimage.sig" "$deb" "$deb.sig" "$rpm" "$rpm.sig" "$nsis" "$nsis.sig" "$latest"
git fetch -q origin --tags
echo "Released $tag. The macOS build is added by GitHub Actions in a few minutes."
