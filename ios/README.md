# OpenChat for iOS

Native SwiftUI app. No WebView, no browser view. It talks only to the OpenChat REST API at `https://openchat-pjym.onrender.com`.

## Structure

- `project.yml` — XcodeGen project definition.
- `OpenChat/OpenChatApp.swift` — app entry, root view, splash.
- `OpenChat/Theme.swift` — Discord-style dark palette and helpers.
- `OpenChat/Models.swift` — data models and lenient JSON parsing.
- `OpenChat/Api.swift` — REST client (URLSession, async/await).
- `OpenChat/AppState.swift` — session, polling, data, navigation state.
- `OpenChat/AuthView.swift` — login, register, email verification.
- `OpenChat/MainView.swift` — server rail, channel list, friends, discover, bottom bar, notifications.
- `OpenChat/ChatView.swift` — channel and DM chat.
- `OpenChat/SettingsView.swift` — profile, appearance, logout, about.
- `OpenChat/Assets.xcassets` — app icon.

## Build

The GitHub Actions workflow `.github/workflows/ios-ipa.yml` builds the unsigned IPA on a macOS runner:

1. Install XcodeGen (`brew install xcodegen`).
2. Run `xcodegen generate` in `ios/`.
3. Run `xcodebuild` for `OpenChat` in Release with code signing disabled.
4. Zip `Payload/OpenChat.app` into `OpenChat-iOS.ipa`.
5. Upload the IPA artifact, and publish a GitHub Release when the workflow is started manually with a version.

Install guide for users: [`docs/IOS-INSTALL.md`](../docs/IOS-INSTALL.md).
