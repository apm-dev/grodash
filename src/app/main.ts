import { decodeFrame, FrameAssembler, parseResponseFrame, type AssemblerOutput } from '../protocol';
import { isWebBluetoothAvailable } from '../ble/power-station-link';
import { ConnectionController, TIMINGS, type ConnectionState, type Link } from './connection';
import { modelSpec } from './models';
import { applyFrame, clearReadings, emptyReadings, loadReadings, saveReadings, type Readings } from './readings';
import { estimate, formatMode, operatingMode, PowerAverage, type PowerSample } from './time-remaining';
import { webBluetooth } from './web-bluetooth';

// ---------------------------------------------------------------- state

let readings: Readings = loadReadings(localStorage) ?? emptyReadings();
const average = new PowerAverage();
const assembler = new FrameAssembler();
const PARTIAL_FRAME_TIMEOUT_MS = 1000;
const SAVE_EVERY_MS = 5000;
let partialTimer: ReturnType<typeof setTimeout> | undefined;
let lastSave = 0;

// ---------------------------------------------------------------- DOM

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const el = {
  main: $('main'),
  conn: $('conn'),
  soc: $('soc'),
  mode: $('mode'),
  remaining: $('remaining'),
  backup: $('backup'),
  batteryTemp: $('battery-temp'),
  input: $('input'),
  output: $('output'),
  swAc: $('sw-ac'),
  swDc: $('sw-dc'),
  swUsb: $('sw-usb'),
  asof: $('asof'),
  connect: $<HTMLButtonElement>('connect'),
  hint: $('hint'),
  details: $('details-list'),
  forget: $<HTMLButtonElement>('forget'),
};

const clock = (t: number) => new Date(t).toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' });
const watts = (w: number | undefined) => (w === undefined ? '—' : `${Math.round(w)} W`);
const list = (xs: number[] | undefined, unit: string, digits = 1) =>
  xs && xs.length ? `${xs.map((x) => x.toFixed(digits)).join(' / ')} ${unit}` : '—';

// ---------------------------------------------------------------- connection

const controller = new ConnectionController(webBluetooth, {
  onState: () => render(),
  onChunk,
  onConnected,
});

function onConnected(link: Link) {
  handleOutputs(assembler.reset());
  link
    .send('queryModelInfo')
    .then(() => link.send('queryVersions'))
    .catch((err) => console.warn('Query failed', err));
}

function onChunk(bytes: Uint8Array) {
  clearTimeout(partialTimer);
  handleOutputs(assembler.push(bytes));
  if (assembler.pendingBytes > 0) {
    partialTimer = setTimeout(() => handleOutputs(assembler.reset()), PARTIAL_FRAME_TIMEOUT_MS);
  }
}

function handleOutputs(outputs: AssemblerOutput[]) {
  if (!outputs.length) return;
  const now = Date.now();
  for (const out of outputs) {
    if (out.type === 'junk') continue;
    const parsed = parseResponseFrame(out.bytes);
    if (!parsed.ok) continue;
    const decoded = decodeFrame(parsed.frame);
    readings = applyFrame(readings, decoded, now);
    if (decoded.kind === 'system' && decoded.power) average.add(now, sampleOf(decoded.power));
    controller.frameReceived();
  }
  if (now - lastSave > SAVE_EVERY_MS) save();
  render();
}

const sampleOf = (p: { inputW: number; outputW: number; acInputW: number; dcInputW: number }): PowerSample => ({
  inW: p.inputW,
  outW: p.outputW,
  acInW: p.acInputW,
  dcInW: p.dcInputW,
});

function save() {
  lastSave = Date.now();
  saveReadings(localStorage, readings);
}

// ---------------------------------------------------------------- rendering

function isLive(state: ConnectionState): boolean {
  return state.status === 'connected' && readings.lastFrameAt !== null && Date.now() - readings.lastFrameAt < TIMINGS.staleAfterMs;
}

function connectionText(state: ConnectionState): string {
  switch (state.status) {
    case 'no-device':
      return 'Not connected';
    case 'looking':
      return 'Looking for Power Station…';
    case 'connecting':
      return 'Connecting…';
    case 'connected':
      return isLive(state) ? 'Connected' : 'Connected, waiting for readings…';
    case 'released':
      return state.reason === 'idle' ? 'Paused while idle: tap anywhere to resume' : 'Paused';
  }
}

function render() {
  const state = controller.current;
  const live = isLive(state);
  const b = readings.battery;
  const p = readings.power;

  el.conn.textContent = connectionText(state);
  el.conn.className = live ? 'connected' : '';
  el.main.classList.toggle('stale', !live);

  el.soc.textContent = b ? String(b.socPct) : '—';
  el.input.textContent = watts(p?.inputW);
  el.output.textContent = watts(p?.outputW);
  const sw = readings.switches;
  el.swAc.classList.toggle('on', !!sw?.acOutput);
  el.swDc.classList.toggle('on', !!sw?.dcOutput);
  el.swUsb.classList.toggle('on', !!sw?.usbOutput);

  const spec = modelSpec(readings.modelCode);
  // Live: 30 s average. Not live: the last reading, shown greyed like everything else.
  const flow = (live && average.average(Date.now())) || (p ? sampleOf(p) : null);
  if (b && flow) {
    el.mode.textContent = formatMode(operatingMode({ ...flow, socPct: b.socPct }));
    const est = spec ? estimate({ ...flow, socPct: b.socPct, sohPct: b.sohPct, capacityWh: spec.capacityWh }) : null;
    el.remaining.textContent = est ? est.primary : 'Unknown model: no time estimate';
    el.backup.textContent = est?.backup ?? '';
  } else {
    el.mode.textContent = '';
    el.remaining.textContent = '—';
    el.backup.textContent = '';
  }
  const batteryTemp = b?.temperaturesC[0];
  el.batteryTemp.textContent = batteryTemp === undefined ? '' : `Battery ${batteryTemp.toFixed(1)} °C`;

  el.asof.textContent = !live && readings.lastFrameAt ? `as of ${clock(readings.lastFrameAt)}` : '';

  const offerChooser = state.status === 'no-device' || (state.status === 'looking' && state.offerChooser);
  el.connect.hidden = !offerChooser;
  el.connect.textContent = state.status === 'no-device' ? 'Connect' : 'Choose device';
  el.hint.hidden = !(state.status === 'looking' && state.offerChooser);
  el.hint.textContent =
    state.status === 'looking'
      ? `Is it on, in range, or connected to your other device?${state.lastError ? ` (${state.lastError})` : ''}`
      : '';
  el.forget.hidden = state.status === 'no-device';

  renderDetails(spec?.name);
}

function renderDetails(modelName: string | undefined) {
  const r = readings;
  const b = r.battery;
  const p = r.power;
  const sw = r.switches;
  const rows: [string, string, boolean?][] = [
    ['Battery health', b?.sohPct != null ? `${b.sohPct} %` : '—'],
    ['Battery current', b ? `${b.currentA > 0 ? '+' : ''}${b.currentA.toFixed(2)} A` : '—'],
    ['Battery temperature', list(b?.temperaturesC, '°C')],
    ['Cell voltage', list(b?.cellVoltagesV, 'V', 3)],
    ['AC input', watts(p?.acInputW)],
    ['DC input', watts(p?.dcInputW)],
    ['AC output', watts(p?.acOutputW)],
    ['DC output', watts(p?.dcOutputW)],
    ['USB-A', watts(p?.usbAW)],
    ['USB-C', p?.usbCPortsW.length ? p.usbCPortsW.map((w) => `${w} W`).join(' / ') : '—'],
    ['Car port', watts(p?.carW)],
    ['Wireless', watts(p?.wirelessW)],
    // Internal sensor 1 matches the battery temperature; the others are not identified yet.
    ['Other temperature sensors (unidentified)', list(r.internalTemperaturesC?.slice(1), '°C')],
    ['Charge limit', watts(r.chargeLimitW)],
    [
      'Other switches',
      sw
        ? (['acChargerConnected', 'dcChargerConnected', 'acConstantPower', 'silentMode', 'keySound', 'wifi'] as const)
            .map((k) => `${k} ${sw[k] ? 'on' : 'off'}`)
            .join(', ')
        : '—',
    ],
    ['Unknown switch bits', r.unknownSwitchBits?.length ? r.unknownSwitchBits.join(', ') : '—'],
    ['Timers (raw)', r.timerWords ? r.timerWords.join(' ') : '—', true],
    ['Model', r.modelCode ? `${modelName ?? 'unknown model'} (${r.modelCode})` : '—'],
    ['Dept code', r.deptCode ?? '—'],
    ['Firmware', r.firmware ? Object.entries(r.firmware).map(([k, v]) => `${k} ${v}`).join(', ') : '—'],
    ['Hardware', r.hardware ? Object.entries(r.hardware).map(([k, v]) => `${k} ${v}`).join(', ') : '—'],
    ['Serial', r.serial ?? '—'],
    ...Object.entries(r.unknown).map(([k, v]): [string, string, boolean] => [`Unknown ${k}`, v, true]),
    ['Power average (30 s)', (() => {
      const a = average.average(Date.now());
      return a ? `in ${a.inW.toFixed(0)} W (AC ${a.acInW.toFixed(0)}, DC ${a.dcInW.toFixed(0)}), out ${a.outW.toFixed(0)} W` : '—';
    })()],
  ];
  const frag = document.createDocumentFragment();
  for (const [term, value, raw] of rows) {
    const dt = document.createElement('dt');
    dt.textContent = term;
    const dd = document.createElement('dd');
    dd.textContent = value;
    if (raw) dd.className = 'raw';
    frag.append(dt, dd);
  }
  el.details.replaceChildren(frag);
}

// ---------------------------------------------------------------- events

function showError(err: unknown) {
  el.hint.hidden = false;
  el.hint.textContent = err instanceof Error ? err.message : String(err);
}

el.connect.addEventListener('click', () => controller.choose().catch(showError));

el.forget.addEventListener('click', () => {
  if (!confirm('Forget this Power Station? You will need to pick it in the Chooser again.')) return;
  readings = emptyReadings();
  average.clear();
  clearReadings(localStorage);
  controller.forget().catch(showError);
  render();
});

document.addEventListener('visibilitychange', () => {
  const visible = document.visibilityState === 'visible';
  if (!visible) save();
  controller.setVisible(visible);
});
window.addEventListener('pagehide', save);
for (const type of ['pointerdown', 'keydown'] as const) {
  document.addEventListener(type, () => controller.interaction(), { passive: true });
}

// Keep "as of", staleness and the averaged estimate current between Frames.
setInterval(render, 1000);

// ---------------------------------------------------------------- startup

render();
if (!isWebBluetoothAvailable()) {
  el.conn.textContent = 'Web Bluetooth unavailable';
  showError('Use Chrome on macOS or Android, opened from localhost or HTTPS.');
} else {
  controller.start().catch(showError);
}

if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  navigator.serviceWorker.register('./sw.js').catch((err) => console.warn('Service worker failed', err));
}
