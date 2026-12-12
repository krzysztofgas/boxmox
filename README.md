# boxmox

App for Linux, macOS, Windows and iOS for managing LXC containers on a Proxmox VE node.

## Features

- Console opens the container's console in the Proxmox web UI in your browser, so you log in there.
- Ctrl+N (Cmd+N on macOS) starts a new container. F5 or Ctrl+R (Cmd+R) refreshes the list.
- Tasks that take longer than 10 seconds send a desktop notification when they finish.
- Only one window runs at a time, and it remembers its size and position.
- New containers get your SSH public key: `~/.ssh/id_ed25519.pub` is filled in automatically, or choose another `.pub` file (the picker opens in `~/.ssh`). With a key, the root password is optional.
- Updates itself from the GitHub releases (AppImage, deb, rpm, macOS and Windows installers). Installs from `pnpm app:install` show a notice instead: run `pnpm app:install` again to update.

## Requirements

A Proxmox VE API token. Create one under Datacenter → Permissions → API Tokens. Either uncheck "Privilege Separation", or give the token its own permissions:

1. Under Datacenter → Permissions → Roles, create a role with `VM.Allocate`, `VM.Audit`, `VM.PowerMgmt`, `VM.Config.CPU`, `VM.Config.Memory`, `VM.Config.Disk`, `VM.Config.Network`, `VM.Config.Options`, `VM.Snapshot`, `VM.Snapshot.Rollback`, `VM.Backup`, `Datastore.AllocateSpace`, `Datastore.AllocateTemplate`, `Datastore.Audit`, `SDN.Use`, `Sys.Audit` and `Sys.Modify`.
2. Under Datacenter → Permissions → Add → API Token Permission, give the token that role on path `/` with Propagate checked.

A privilege-separated token never has more rights than its user, so the user must hold the same privileges.

On the first connect boxmox shows the SHA-256 fingerprint of the node's certificate if it is self-signed. Compare it with Node → System → Certificates before you trust it. boxmox then accepts only that certificate.

If you used an older version that skipped certificate checks, open Settings and save once after upgrading to review and trust the certificate.

## Develop

Needs Node.js 22.18 or newer, pnpm, Rust and the [Tauri prerequisites](https://tauri.app/start/prerequisites/) for your system.

```sh
pnpm install
pnpm tauri dev
pnpm test
```

`pnpm install` points git at `.githooks`, so `pnpm test` runs before every `git push`. CI does not run the tests.

## Build

`pnpm tauri build` builds installers for the system it runs on:

| System | Output in `src-tauri/target/release/bundle/` |
|---|---|
| Linux | `deb/`, `rpm/`, `appimage/`, `pacman/` |
| macOS | `macos/boxmox.app`, `dmg/` |
| Windows | `msi/`, `nsis/` (setup `.exe`) |

macOS apps can only be built on a Mac. Local builds need the updater signing key: `TAURI_SIGNING_PRIVATE_KEY=~/.tauri/boxmox.key pnpm tauri build` (the key has no password), or add `-c '{"bundle":{"createUpdaterArtifacts":false}}'` to build without update files.

The builds are unsigned: on macOS, open the app once, then go to System Settings → Privacy & Security and click Open Anyway (if it is reported as damaged, run `xattr -dr com.apple.quarantine /Applications/boxmox.app`). On Windows, choose More info → Run anyway in the SmartScreen prompt.

## Release

Releases are built on your machine to save GitHub Actions minutes. Only the macOS (Apple Silicon) build runs on GitHub.

```sh
pnpm release 0.2.0
```

`scripts/release.sh` checks that `main` is clean and up to date, bumps the version in `package.json`, `src-tauri/tauri.conf.json` and `src-tauri/Cargo.toml`, runs the tests, builds the Linux AppImage, deb and rpm in an Ubuntu 22.04 container (so they run on older distributions than Arch) and the Windows setup `.exe` (cross-compiled with `cargo-xwin`), signs them for the updater, commits, pushes and publishes the GitHub release with `latest.json`. Publishing the release starts `.github/workflows/release.yml`, which builds the macOS app and adds it to the same release and to `latest.json`.

The script needs `gh` (logged in), `jq`, `podman` (rootless, `sudo pacman -S podman`), `makensis` (Arch: `yay -S nsis`, then copy `Stubs/*-x86-*` and `Plugins/x86-*` from the official NSIS zip of the same version into `/usr/share/nsis/`, because the AUR package ships only the amd64 ones), `cargo-xwin` (`cargo install cargo-xwin`), the `x86_64-pc-windows-msvc` Rust target and the updater signing key at `~/.tauri/boxmox.key` (or set `TAURI_SIGNING_KEY_FILE`).

The macOS build needs the same key as a repository secret, added once:

```sh
gh secret set TAURI_SIGNING_PRIVATE_KEY < ~/.tauri/boxmox.key
```

Its public key is in `plugins.updater.pubkey` in `src-tauri/tauri.conf.json`. If the private key is lost, installed apps can no longer update themselves.

## Install on iPhone

Needs a Mac with Xcode 15 or newer, Rust and pnpm. On the iPhone, turn on Settings → Privacy & Security → Developer Mode and connect it with USB.

```sh
APPLE_DEVELOPMENT_TEAM=ABCDE12345 pnpm ios:install
```

`scripts/ios-install.sh` adds the iOS Rust target, creates the Xcode project in `src-tauri/gen/apple` on first run, builds an `.ipa` and installs it on the connected iPhone (set `IPHONE_ID` to choose one of several). `APPLE_DEVELOPMENT_TEAM` is your team ID; a free Apple ID works after you add it in Xcode → Settings → Accounts. Then trust it on the iPhone under Settings → General → VPN & Device Management. Apps signed with a free Apple ID stop opening after 7 days: run the script again. The iOS app does not update itself, and choosing a key file is not available there.

## Install on Arch Linux

```sh
pnpm app:install
```

Builds the pacman package and installs it as `boxmox-bin`, which adds boxmox to the app launcher. Run it again after changes or when boxmox reports an update. Remove it with `sudo pacman -R boxmox-bin`.

## Settings

Stored in plain text, including the API token secret, in `config.json` inside the app's config folder (readable only by your user on Linux and macOS):

- Linux: `~/.config/com.chris.boxmox/`
- macOS: `~/Library/Application Support/com.chris.boxmox/`
- Windows: `%APPDATA%\com.chris.boxmox\`
