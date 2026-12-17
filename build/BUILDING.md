# OpenChat build outputs

Every Linux client here is a **native ELF executable** that renders its own GTK
UI styled like the OpenChat site (dark `#0b0d12` panels, violet `#7c5cff`
accent). It talks to `https://openchat-pjym.onrender.com` over HTTP only. There is **no
browser, no webview, and no embedded webpage** anywhere in these builds.

## Built on this host

| Artifact | x86_64 | x64 | arm64 | powerpc |
|---|---|---|---|---|
| `.tar.gz` (ELF client) | yes | yes | yes | yes |
| `.deb` | yes | yes | yes | yes |
| `.rpm` | yes | yes | yes | yes |
| `.AppImage` | yes | yes | yes | n/a (no AppImage runtime for powerpc) |
| `.flatpak` | yes | yes | yes | n/a (no Flatpak runtime for powerpc) |
| Windows `Setup.exe` | yes | yes | yes | n/a (no Windows for powerpc) |
| Windows portable `.zip` | yes | yes | yes | yes (AnyCPU .NET client) |

Windows `OpenChat.exe` is rebuilt from `desktop/src` with .NET Framework 4.8 and
now defaults to `https://openchat-pjym.onrender.com` instead of `localhost:3000`.

## Runtime requirements

- Python 3.9+
- PyGObject + GTK 3 (`python3-gi`, `gir1.2-gtk-3.0` on Debian/Ubuntu)

The ELF embeds the client and runs it in-process with the system CPython; if the
in-process runtime is unavailable it falls back to the system `python3`.

Flatpak bundles target `org.gnome.Platform//50`, which carries GTK 3 and
PyGObject. AppImages use the host GTK/PyGObject stack.

## Network resilience

The public tunnel occasionally stalls while reconnecting. The client now:

- Verifies codes with a 30 s timeout and up to 3 automatic attempts.
- Retries idempotent reads (health, `/me`, channels, messages, friends, DMs).
- Uses a 90 s timeout for login/register/resend, because the server sends the
  verification email inline.
- Shows "Still waiting for the server..." after 8 s and a clear retry hint
  instead of the raw "read operation timed out" error.
- Retries message/channel/DM loads up to 5 times with short 0.8-4 s backoff and
  treats a 502 as "tunnel reconnecting", keeping the current messages on screen
  and retrying quietly after 1.5 s.
- The tunnel watchdog checks every 15 s and restarts a genuinely dead tunnel
  after 3 consecutive failed probes (~45 s). Isolated 502s are treated as edge
  flakiness and do not trigger a restart, which previously caused a subdomain
  re-acquisition storm. It checks the local server first, so it does not churn
  when only the app server is restarting.

## Verification popup

Sign-in and registration open a modal verification-code dialog whenever the
server responds with `verificationRequired`, with Verify, Resend and Cancel.
