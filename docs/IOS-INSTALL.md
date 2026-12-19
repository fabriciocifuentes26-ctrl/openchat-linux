# Install OpenChat on iPhone or iPad (iOS 27)

OpenChat for iOS is a native SwiftUI app. It connects directly to the OpenChat REST API at `https://openchat-pjym.onrender.com`. It does not use a browser view or WebView.

The IPA is **unsigned**. That is normal. SideInstaller signs it with your own Apple ID when it installs the app.

## What you need

- An iPhone or iPad on **iOS 27**.
- A **free Apple ID**.
- A Wi-Fi connection.
- The free **LocalDevVPN** app from the App Store.
- **SideInstaller** from <https://sideinstaller.net>.
- The OpenChat IPA file: [`OpenChat-iOS.ipa`](https://github.com/fabriciocifuentes26-ctrl/openchat-linux/releases/download/ios-v1.0.0/OpenChat-iOS.ipa)

## Step 1: Turn on Developer Mode

1. Open **Settings → Privacy & Security**.
2. Scroll down and tap **Developer Mode**.
3. Turn it on and restart your phone when asked.
4. After the restart, unlock the phone and confirm **Turn On**.

## Step 2: Install LocalDevVPN

1. Open the App Store and install **LocalDevVPN**.
2. Open LocalDevVPN and connect it. Keep it connected while you install and refresh apps.

## Step 3: Install SideInstaller

1. Open **Safari** on the phone and go to <https://sideinstaller.net/install.html>.
2. Follow the steps on that page to put **SideInstaller** on your Home Screen.
3. Open SideInstaller.

SideInstaller is free and open source: <https://github.com/FrizzleM/SideInstaller>.

## Step 4: Sign in with your Apple ID

1. In SideInstaller, enter your **Apple ID** and password. They stay on your phone and are sent only to Apple.
2. If the phone asks to trust your Apple ID, open **Settings → General → VPN & Device Management**, tap your Apple ID, and tap **Trust**.

## Step 5: Install OpenChat

1. Open the OpenChat IPA link in Safari and download the file, or copy the link.
2. In SideInstaller, choose **Custom .ipa** (the custom IPA install option).
3. Pick the downloaded `OpenChat-iOS.ipa` from Files, or paste the direct link:
   `https://github.com/fabriciocifuentes26-ctrl/openchat-linux/releases/download/ios-v1.0.0/OpenChat-iOS.ipa`
4. Tap install and wait for SideInstaller to sign and install the app.
5. Open **OpenChat** on your Home Screen and log in with your OpenChat account.

If iPhone shows "Untrusted Developer", go to **Settings → General → VPN & Device Management**, tap your Apple ID, and tap **Trust**. Then open the app again.

## Keep the app working after 7 days

A free Apple ID signs apps for **7 days**. After that, the app stops opening until it is signed again.

- In SideInstaller, also install **SideStore**. SideStore refreshes your sideloaded apps on the phone. Keep LocalDevVPN connected so it can refresh.
- A free Apple ID can have **3 sideloaded apps** at a time.
- You can also repeat the Custom .ipa install to sign OpenChat again.

## If the install fails

- Make sure **Developer Mode** is on and LocalDevVPN is connected.
- Check that your iPhone is on **iOS 27**. SideInstaller's no-computer setup needs iOS 27.
- If you see an Apple ID sign-in error, sign out of SideInstaller and sign in again.
- If the app stops opening after a week, refresh it in SideStore or reinstall it with SideInstaller.

## Updates

Install the new IPA the same way: download the new `OpenChat-iOS.ipa` from the latest release and pick it in SideInstaller → **Custom .ipa**. If you set up SideStore, you can add the IPA there instead.

## Note for users in the EU, Japan, and Brazil

Alternative app marketplaces are allowed in these regions. You can install OpenChat from an alternative marketplace that offers it, or use the steps above.
