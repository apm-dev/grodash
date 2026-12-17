# grodash v1 spec

**Status: done.** Verified on real hardware on 2026-12-17: Chrome and Brave on macOS and Android, Mac ↔ phone switching, deployed to GitHub Pages.

Agreed in the design session of 2026-12-17. Vocabulary: see [GLOSSARY.md](../GLOSSARY.md). Key decisions: [ADR 0001](adr/0001-own-controller-not-myenergy-dashboard.md), [ADR 0002](adr/0002-web-bluetooth-pwa-with-flag-gated-auto-reconnect.md).

## What it is

- grodash is our own app, MIT-licensed. `myenergy-dashboard` is read as protocol reference only; none of its code is used or run.
- One installable PWA, used in Chrome on macOS and Android. It is tested on the Mac at `http://localhost` first, then hosted on GitHub Pages.
- Local-only: no backend, no cloud, and Telemetry never leaves the browser.

## Connection

- Uses only service `0xABF0` and characteristic `0xABF1`. The custom service `59462f12-…` is never touched.
- Auto-reconnect when the browser supports remembered devices (today: the `enable-web-bluetooth-new-permissions-backend` flag). Otherwise, a "Connect" button opens the Chooser, filtered to the Power Station.
- On open with Auto-reconnect: show "Looking for Power Station…". After 15 s, also offer "Choose device", with the hint "is it on, in range, or connected to your other device?"
- Release the connection when the page is hidden, or after 10 minutes visible with no interaction. Reconnect on return or tap. This leaves the Power Station's single connection free for the other device.
- One Power Station at a time (the most recently granted), with a "Forget this Power Station" action.

## Display

- **Main view:** battery %, Operating Mode (with input source: AC, DC/solar), time to full or empty, Backup Time, input W, output W, the AC/DC/USB states (read-only), and Battery Temperature.
- **Details view:** everything else: battery health, per-port W, the unidentified internal temperature sensors, battery current, cell voltages, charge limit, timers, firmware and serial. Unknown Telemetry is shown raw.
- **Last reading:** cached in local storage and shown on open, greyed and labelled "as of HH:MM". Marked stale when no Frame arrives for 5 s while connected; that triggers a reconnect.
- **Operating Mode:** derived from the 30 s average of input and output power and the battery level. Below 5 W counts as no flow; below 10 W net counts as the battery holding steady.
  - Standby: no input, no output. On battery: output, no input.
  - Charging / Charging + bypass: input exceeds output by 10 W or more and battery below 100 %.
  - Mains + battery: output exceeds input by 10 W or more.
  - Bypass: input runs the loads, battery full or steady. Full on mains: input, battery full, no load.
- **Time estimates** (usable capacity = nominal capacity × battery health):
  - Charging: (100 % − SOC) × usable capacity ÷ (input − output). Shown as "≈ 1 h 4 m to full".
  - Draining: SOC × usable capacity ÷ (output − input). Shown as "≈ 5 h 22 m to empty".
  - Bypass or Full on mains: "Full" at 100 %, otherwise "Holding steady".
  - **Backup Time**, whenever mains runs loads: SOC × usable capacity ÷ output. Shown as "Battery alone: ≈ 10 h 37 m at current load".
  - Nominal capacity comes from the model code (`0A`): `MGI032GR1HEU` (INFINITY 1000) = 1072 Wh, from the Power Station's label. Unknown model: no estimate.
- English only. W, Wh, °C, V and A. 24-hour time unless the browser's locale says otherwise.

## Request Allowlist

- Every Request Frame must be on the Request Allowlist; any other is refused.
- v1 allowlist: the Queries `0C` (versions and serial) and `0A` (model code). Nothing else. ASCII `YICHU|…` Queries are not used.

## Protocol code and tests

- The protocol code (framing, checksum, reassembly, Telemetry decoding) knows nothing about Bluetooth.
- It is tested against Frames captured from our own Power Station, never against the reference repo's fixtures.
- Details view offers "record raw Frames" export. By default it replaces the serial number with a placeholder and recalculates the checksum, so fixtures are safe to publish. A checkbox allows a raw export.
- Unknown commands, bits and tags never crash the app; they are shown raw.

## Stack

TypeScript, Vite and Vitest. Zero runtime dependencies, plain DOM, exact versions in the lockfile, install scripts disabled.

## v1 is done when

- Battery %, input W, output W and AC/DC/USB states match the Power Station's own display in three situations: idle, charging from AC, and powering an AC load.
- Auto-reconnect works across a page reload, a Chrome restart, and switching between the Mac and the phone.
- The raw Frames recorded during those sessions are committed as test fixtures.

## Roadmap

- **v2:** Wi-Fi off first. It is the only Wi-Fi Write; Wi-Fi on is never allowed. Then AC/DC/USB switching with a confirmation step.
- **v3:** alerts and automation. These only work while the app is open.
- **Maybe never:** history, and settings (charge limit, timers).
- **Dropped:** LAN control over the Power Station's Wi-Fi (no listening ports), router hosting, native apps, Docker.
