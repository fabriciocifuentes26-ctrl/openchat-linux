# OpenChat native clients (Linux + macOS)

No browser, no webview and no embedded webpage. These clients talk only to
the OpenChat HTTP API at `https://openchat-pjym.onrender.com`.

## Linux (GTK3)

Source: `build/openchat_app.py`. The ELF launcher in `build/src/launcher_dl.c`
embeds that Python source and runs it with the system CPython + PyGObject/GTK 3.

## macOS (Tk)

Source: `native/mac/openchat_mac.py`. The app bundle carries a Python 3.12
framework (Tk included) under `Contents/Frameworks` and runs the script with
`Contents/MacOS/OpenChat`. The public builds are `OpenChat-macOS-x64.dmg` and
`OpenChat-macOS-arm64.dmg` (universal2 app).
