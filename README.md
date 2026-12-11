# boxmox

Desktop app for Linux, macOS and Windows for managing LXC containers on a Proxmox VE node.

## Features

- Console opens the container's console in the Proxmox web UI in your browser, so you log in there.
- Ctrl+N (Cmd+N on macOS) starts a new container. F5 or Ctrl+R (Cmd+R) refreshes the list.
- Tasks that take longer than 10 seconds send a desktop notification when they finish.
- Only one window runs at a time, and it remembers its size and position.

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

## Build

`pnpm tauri build` builds installers for the system it runs on:

| System | Output in `src-tauri/target/release/bundle/` |
|---|---|
| Linux | `deb/`, `rpm/`, `appimage/`, `pacman/` |
| macOS | `macos/boxmox.app`, `dmg/` |
| Windows | `msi/`, `nsis/` (setup `.exe`) |

macOS apps can only be built on a Mac. The GitHub Actions workflow in `.github/workflows/build.yml` builds all three on every push and attaches the installers to the run as artifacts. The builds are unsigned: on macOS, open the app once, then go to System Settings → Privacy & Security and click Open Anyway (if it is reported as damaged, run `xattr -dr com.apple.quarantine /Applications/boxmox.app`). On Windows, choose More info → Run anyway in the SmartScreen prompt.

## Install on Arch Linux

```sh
pnpm app:install
```

Builds the pacman package and installs it as `boxmox-bin`, which adds boxmox to the app launcher. Run it again after changes to update. Remove it with `sudo pacman -R boxmox-bin`.

## Settings

Stored in plain text, including the API token secret, in `config.json` inside the app's config folder (readable only by your user on Linux and macOS):

- Linux: `~/.config/com.chris.boxmox/`
- macOS: `~/Library/Application Support/com.chris.boxmox/`
- Windows: `%APPDATA%\com.chris.boxmox\`
