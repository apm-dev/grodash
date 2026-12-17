# grodash

A local-only web app for monitoring a Growatt INFINITY 1000 portable power station over Bluetooth, from Chrome on macOS or Android. No cloud, no account, no backend: Telemetry never leaves your browser.

> **Unofficial.** grodash is not affiliated with, endorsed by, or supported by Growatt. The Bluetooth protocol was reverse-engineered and may be wrong for your firmware. Use at your own risk. Later versions can send Writes that switch real loads on and off; keep important loads under your own supervision.

**Status:** v1 (monitoring only) is done and verified on real hardware. Next: v2 (output control, starting with switching the Power Station's Wi-Fi off). A Frame capture page (`capture.html`) collects test fixtures.

**Use it:** https://apm-dev.github.io/grodash/ (install it from the browser menu to use it offline).

## Supported browsers

Web Bluetooth needs a Chromium-based browser:

| Browser | Works | Notes |
|---|---|---|
| Chrome on macOS | Yes | |
| Chrome on Android | Yes | |
| Brave on macOS and Android | Yes, after enabling Bluetooth | Brave turns Web Bluetooth off by default: open `brave://flags`, search "bluetooth", enable it, relaunch. |
| Safari, Firefox, iOS browsers | No | No Web Bluetooth support. |

For zero-tap reconnect on later visits, enable `chrome://flags/#enable-web-bluetooth-new-permissions-backend` (in Brave: `brave://flags`, same name). Without it, grodash asks you to pick the Power Station once per browser session.

- Spec: [docs/v1-spec.md](docs/v1-spec.md)
- Vocabulary: [GLOSSARY.md](GLOSSARY.md)
- Decisions: [docs/adr/](docs/adr/)

## Credits

Bundled fonts: [Inter](https://rsms.me/inter/) and [Space Grotesk](https://floriankarsten.github.io/space-grotesk/), both under the SIL Open Font License 1.1, via Fontsource. They are served from the app itself, never from a font CDN.

## Development

```sh
npm install   # install scripts are disabled via .npmrc
npm test
npm run typecheck
npm run dev     # then open http://localhost:5173/ (app) or /capture.html in Chrome
```
