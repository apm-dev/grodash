# grodash

A local-only web app for monitoring a Growatt INFINITY 1000 portable power station over Bluetooth, from Chrome on macOS or Android. No cloud, no account, no backend: Telemetry never leaves your browser.

> **Unofficial.** grodash is not affiliated with, endorsed by, or supported by Growatt. The Bluetooth protocol was reverse-engineered and may be wrong for your firmware. Use at your own risk. Later versions can send Writes that switch real loads on and off; keep important loads under your own supervision.

**Status:** v1 (monitoring only) is built and awaiting hardware verification. A Frame capture page (`capture.html`) collects test fixtures.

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
