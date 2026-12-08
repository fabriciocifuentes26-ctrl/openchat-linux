OpenChat arm64 builds
=====================

Linux (native ELF executable, no browser/webview/webpage):
  OpenChat-linux-arm64.tar.gz   -> extract, run ./OpenChat/OpenChat
  OpenChat-arm64.deb            -> sudo apt install ./OpenChat-arm64.deb
  OpenChat-arm64.AppImage       -> chmod +x, run it
  OpenChat-arm64.rpm            -> sudo dnf install ./OpenChat-arm64.rpm
  OpenChat-arm64.flatpak        -> flatpak install ./OpenChat-arm64.flatpak  (needs org.gnome.Platform 50)
  OpenChat-Setup-arm64.exe      -> Windows installer (native WinForms client, no webview)
  OpenChat-Windows-arm64.zip    -> Windows portable (run OpenChat.exe)

All clients connect ONLY to https://openchat.loca.lt over the HTTP API.
No browser, no webview, no embedded webpage.

The Linux client shows a modal verification-code popup after sign-in or
registration when the server asks for email verification.

Runtime: Python 3.9+ with PyGObject/GTK 3 (python3-gi, gir1.2-gtk-3.0).
