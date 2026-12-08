OpenChat powerpc builds
=======================

Linux (native ELF executable, no browser/webview/webpage):
  OpenChat-linux-powerpc.tar.gz   -> extract, run ./OpenChat/OpenChat
  OpenChat-powerpc.deb            -> sudo apt install ./OpenChat-powerpc.deb
  OpenChat-powerpc.rpm            -> sudo dnf install ./OpenChat-powerpc.rpm
  OpenChat-Windows-powerpc.zip    -> Windows portable (run OpenChat.exe)

All clients connect ONLY to https://openchat.loca.lt over the HTTP API.
No browser, no webview, no embedded webpage.

The Linux client shows a modal verification-code popup after sign-in or
registration when the server asks for email verification.

Runtime: Python 3.9+ with PyGObject/GTK 3 (python3-gi, gir1.2-gtk-3.0).
