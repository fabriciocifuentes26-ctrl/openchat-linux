# OpenChat Linux builds, releases and auto-updater

This repository carries the complete OpenChat v2 source tree plus every Linux
build under `build/`, and publishes all architectures to GitHub Releases.

## Auto-updater

`updater/openchat-updater` is a small Python daemon used by **OpenChatOS** and
by any Linux desktop:

- it polls `version.json` **every 0.1 seconds**;
- when `version` changes it downloads that architecture's `.flatpak` from the
  GitHub Release, verifies its SHA-256, reinstalls it, and reopens OpenChat;
- on PowerPC (no Flatpak runtime) it falls back to the `.tar.gz` client, which
  is installed under `~/.local/share/openchat/<version>`.

`version.json` is the single source of truth:

```json
{
  "version": "2.0.0",
  "release_url": "https://github.com/fabriciocifuentes26-ctrl/openchat-linux/releases/download/v2.0.0",
  "assets": {
    "x86_64": { "flatpak": "OpenChat-x64.flatpak", "flatpak_sha256": "..." },
    "arm64":  { "flatpak": "OpenChat-arm64.flatpak", "flatpak_sha256": "..." },
    "powerpc": { "tar": "OpenChat-linux-powerpc.tar.gz", "tar_sha256": "..." }
  }
}
```

### Install it on a normal Linux desktop

```bash
./updater/install-updater.sh          # per-user (~/.local/bin + autostart)
sudo ./updater/install-updater.sh     # system-wide (/usr/bin + global autostart)
```

### Run it once / test an update

```bash
# check now, install the published version, reopen OpenChat
./updater/openchat-updater --once

# watch continuously (10 checks per second)
./updater/openchat-updater --watch --interval 0.1

# see what would happen without changing anything
./updater/openchat-updater --once --dry-run --force

# use another manifest (for example a local test server)
./updater/openchat-updater --once --version-url http://127.0.0.1:8000/version.json
```

### Bump the version

1. Edit `version.json` (`version`, `release_url`, checksums).
2. Commit and push the tag:

```bash
git tag v2.0.1
git push origin main v2.0.1
```

The **Release OpenChat (all architectures)** workflow then attaches every
artifact from `build/x64`, `build/x86_64`, `build/arm64` and `build/powerpc`,
plus `version.json`, to the GitHub Release. The running updater notices the
changed `version.json` and upgrades itself.

## OpenChatOS integration

The OpenChatOS image (`fabriciocifuentes26-ctrl/openchat-os`) installs
`kdenlive`, Blender 2.79b, Blender 2.93 and `OpenChat-x64.rpm` at image build
time, and ships `updater/openchat-updater` as a desktop autostart service so the
Flatpak build is kept current and relaunched automatically.
