Name:           openchat-desktop
Version:        2.0.0
Release:        1%{?dist}
Summary:        OpenChat native desktop client
License:        MIT
URL:            https://openchat.loca.lt
Source0:        OpenChat
Source1:        openchat.desktop
Source2:        openchat.png
Requires:       python3
Requires:       python3-gobject
Requires:       gtk3

%description
Native GTK desktop client for OpenChat. Connects only to the
https://openchat.loca.lt API. No browser, webview, or embedded webpage.

%install
install -Dm755 %{SOURCE0} %{buildroot}%{_bindir}/openchat
install -Dm644 %{SOURCE1} %{buildroot}%{_datadir}/applications/openchat.desktop
install -Dm644 %{SOURCE2} %{buildroot}%{_datadir}/icons/hicolor/256x256/apps/openchat.png

%files
%{_bindir}/openchat
%{_datadir}/applications/openchat.desktop
%{_datadir}/icons/hicolor/256x256/apps/openchat.png

%changelog
* Sat Dec 05 2026 OpenChat <noreply@openchat.local> - 2.0.0-1
- Native GTK client build
