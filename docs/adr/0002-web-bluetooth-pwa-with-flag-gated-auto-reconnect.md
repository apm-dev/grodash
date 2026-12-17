# One Web Bluetooth PWA, with Auto-reconnect gated on an experimental Chrome flag

grodash is a single static web app, installed as a PWA from GitHub Pages and used in Chrome on both macOS and Android. We rejected native apps (Swift for macOS, Kotlin for Android), even though they can do zero-tap reconnect today without flags. The cost of two codebases, Android signing and permissions outweighed it for a tool opened a few times a day, and we have no always-on host to run a daemon.

As of Chrome 159 (Dec 2026), remembering a granted device across sessions (`getDevices()` and advertisement watching) works only behind `chrome://flags/#enable-web-bluetooth-new-permissions-backend`. Google tentatively plans to ship it by default around M169. grodash detects whether the capability is present: if it is, it does Auto-reconnect; if not, it falls back to the Chooser, filtered so it lists only the Power Station. If the flag changes or disappears, the app gets slower but keeps working. It gets the zero-tap experience back once Chrome ships the feature, without code changes.

Android Chrome requires a secure origin for Web Bluetooth, and http to a LAN IP is blocked. That is why the app is hosted on GitHub Pages rather than on the Mac or the home router. Telemetry never leaves the browser; GitHub only delivers the code.
