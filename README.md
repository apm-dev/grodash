# grodash

A local-only web app for monitoring a Growatt INFINITY 1000 portable power station over Bluetooth, from Chrome on macOS or Android. No cloud, no account, no backend: Telemetry never leaves your browser.

> **Unofficial.** grodash is not affiliated with, endorsed by, or supported by Growatt. The Bluetooth protocol was reverse-engineered and may be wrong for your firmware. Use at your own risk. Later versions can send Writes that switch real loads on and off; keep important loads under your own supervision.

**Status:** early development. The protocol module (framing, checksum, reassembly, switch-state decoding, serial redaction) is done, and there is a Frame capture page for collecting test fixtures. The real UI is not built yet.

- Spec: [docs/v1-spec.md](docs/v1-spec.md)
- Vocabulary: [GLOSSARY.md](GLOSSARY.md)
- Decisions: [docs/adr/](docs/adr/)

## Development

```sh
npm install   # install scripts are disabled via .npmrc
npm test
npm run typecheck
npm run dev     # then open http://localhost:5173/capture.html in Chrome
```
