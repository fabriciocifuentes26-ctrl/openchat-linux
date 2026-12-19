OpenChat x86_64 builds
======================

Linux (native ELF executable, no browser/webview/webpage):
  OpenChat-linux-x86_64.tar.gz   -> extract, run ./OpenChat/OpenChat
  OpenChat-x86_64.deb            -> sudo apt install ./OpenChat-x86_64.deb
  OpenChat-x86_64.AppImage       -> chmod +x, run it
  OpenChat-x86_64.rpm            -> sudo dnf install ./OpenChat-x86_64.rpm
  OpenChat-x86_64.flatpak        -> flatpak install ./OpenChat-x86_64.flatpak  (needs org.gnome.Platform 50)
  OpenChat-Setup-x86_64.exe      -> Windows installer (native WinForms client, no webview)
  OpenChat-Windows-x86_64.zip    -> Windows portable (run OpenChat.exe)

All clients connect ONLY to https://openchat-pjym.onrender.com over the HTTP API.
No browser, no webview, no embedded webpage.

The Linux client shows a modal verification-code popup after sign-in or
registration when the server asks for email verification.

Runtime: Python 3.9+ with PyGObject/GTK 3 (python3-gi, gir1.2-gtk-3.0).
