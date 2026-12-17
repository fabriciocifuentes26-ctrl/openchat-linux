# OpenChat build outputs

Each Linux artifact is a **native ELF executable** (not a Python script) that
renders its own GTK UI styled like the OpenChat site (dark `#0b0d12` panels,
violet `#7c5cff` accent). It connects **only** to `https://openchat-pjym.onrender.com`
through the OpenChat HTTP API. There is **no browser, no webview, and no
embedded webpage**.

## Layout

- `x86_64/` — x86-64 Linux + Windows x64
- `x64/`    — same x86-64 artifacts under the x64 name
- `arm64/`  — AArch64 Linux + Windows arm64 installer
- `powerpc/`— 32-bit PowerPC Linux (Windows for PowerPC does not exist)

## Per-architecture files

- `OpenChat-linux-<arch>.tar.gz` — ELF client + desktop file + icon
- `OpenChat-<arch>.deb` — Debian package (native ELF, no webview)
- `OpenChat-<arch>.rpm` — RPM package
- `OpenChat-<arch>.flatpak` — Flatpak bundle (GNOME 50 runtime)
- `OpenChat-<arch>.AppImage` — x86_64/x64/arm64
- `OpenChat-Setup-<arch>.exe` — real Windows installer (extracts and launches the native client)
- `OpenChat-Windows-<arch>.zip` — portable Windows client
- `SHA256SUMS.txt` — checksums for the folder

## Verification flow

Sign-in and registration show a **modal verification-code popup** as soon as the
server returns `verificationRequired`, with Verify, Resend and Cancel. The chat
window opens on success. Tested against the live API.

## Not available on this build host

- **PowerPC AppImage / Flatpak** — no runtime exists for PowerPC.
- **PowerPC Windows build** — Windows does not target PowerPC.

See `BUILDING.md` for build details.
