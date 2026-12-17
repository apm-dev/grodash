import '@fontsource-variable/inter';
import '@fontsource-variable/space-grotesk';
import './app.css';
import { decodeFrame, FrameAssembler, parseResponseFrame, type AssemblerOutput } from '../protocol';
import { isWebBluetoothAvailable } from '../ble/power-station-link';
import { ConnectionController, TIMINGS, type ConnectionState, type Link } from './connection';
import { modelSpec } from './models';
import { applyFrame, clearReadings, emptyReadings, loadReadings, saveReadings, type Readings } from './readings';
import {
  estimate,
  formatDuration,
  formatMode,
  MIN_FLOW_W,
  operatingMode,
  PowerAverage,
  type ModeName,
  type PowerSample,
} from './time-remaining';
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
  device: $('device'),
  conn: $('conn'),
  connText: $('conn-text'),
  inAc: $('in-ac'),
  inAcW: $('in-ac-w'),
  inDc: $('in-dc'),
  inDcW: $('in-dc-w'),
  lnInAc: $('ln-in-ac'),
  lnInDc: $('ln-in-dc'),
  ringFill: $('ring-fill') as unknown as SVGCircleElement,
  soc: $('soc'),
  mode: $('mode'),
  remaining: $('remaining'),
  outputs: (['ac', 'dc', 'usb'] as const).map((k) => ({
    node: $(`out-${k}`),
    label: $(`out-${k}-label`),
    watts: $(`out-${k}-w`),
    link: $(`ln-out-${k}`),
  })),
  energyCard: $('energy-card'),
  energyLabel: $('energy-label'),
  energyValue: $('energy-value'),
  energyAside: $('energy-aside'),
  tileTemp: $('tile-temp'),
  tileHealth: $('tile-health'),
  tileLimit: $('tile-limit'),
  asof: $('asof'),
  connect: $<HTMLButtonElement>('connect'),
  hint: $('hint'),
  details: $('details-list'),
  forget: $<HTMLButtonElement>('forget'),
};
const RING_CIRCUMFERENCE = 2 * Math.PI * 98;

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

function connectionView(state: ConnectionState): { text: string; tone: '' | 'connected' | 'busy' | 'paused' } {
  switch (state.status) {
    case 'no-device':
      return { text: 'Not connected', tone: '' };
    case 'looking':
      return { text: 'Looking…', tone: 'busy' };
    case 'connecting':
      return { text: 'Connecting…', tone: 'busy' };
    case 'connected':
      return isLive(state) ? { text: 'Connected', tone: 'connected' } : { text: 'Waiting…', tone: 'busy' };
    case 'released':
      return { text: state.reason === 'idle' ? 'Paused, tap to resume' : 'Paused', tone: 'paused' };
  }
}

const MODE_TONE: Record<ModeName, '' | 'good' | 'info' | 'warn'> = {
  standby: '',
  'on-battery': 'warn',
  'mains-and-battery': 'warn',
  charging: 'good',
  'charging-bypass': 'good',
  'full-on-mains': 'good',
  bypass: 'info',
};

function setActive(node: HTMLElement, active: boolean, cls = 'active') {
  node.classList.toggle(cls, active);
}

function render() {
  const state = controller.current;
  const live = isLive(state);
  const b = readings.battery;
  const p = readings.power;
  const sw = readings.switches;
  const spec = modelSpec(readings.modelCode);

  const conn = connectionView(state);
  el.connText.textContent = conn.text;
  el.conn.className = `conn ${conn.tone}`;
  el.main.classList.toggle('stale', !live);
  el.device.textContent = spec ? `${spec.name} · ${spec.capacityWh} Wh` : readings.modelCode ?? '';

  // Live: 30 s average. Not live: the last reading, greyed like everything else.
  const flow = (live && average.average(Date.now())) || (p ? sampleOf(p) : null);

  // inputs
  el.inAcW.textContent = watts(flow?.acInW);
  el.inDcW.textContent = watts(flow?.dcInW);
  const acIn = (flow?.acInW ?? 0) >= MIN_FLOW_W;
  const dcIn = (flow?.dcInW ?? 0) >= MIN_FLOW_W;
  setActive(el.inAc, acIn);
  setActive(el.inDc, dcIn);
  setActive(el.lnInAc, acIn);
  setActive(el.lnInDc, dcIn);

  // ring
  const soc = b?.socPct;
  el.soc.textContent = soc === undefined ? '—' : String(soc);
  el.ringFill.style.strokeDasharray = `${((soc ?? 0) / 100) * RING_CIRCUMFERENCE} ${RING_CIRCUMFERENCE}`;
  el.ringFill.classList.toggle('low', soc !== undefined && soc <= 20 && soc > 10);
  el.ringFill.classList.toggle('critical', soc !== undefined && soc <= 10);

  // outputs (watts are what flows; on/off is the switch state)
  const outW = [p?.acOutputW, p?.dcOutputW, p ? p.usbAW + p.usbCPortsW.reduce((a, w) => a + w, 0) : undefined];
  const outOn = [sw?.acOutput, sw?.dcOutput, sw?.usbOutput];
  const names = ['AC', 'DC', 'USB'];
  el.outputs.forEach((o, i) => {
    const on = !!outOn[i];
    const flowing = (outW[i] ?? 0) >= 1;
    o.label.textContent = sw ? `${names[i]} ${on ? 'on' : 'off'}` : names[i]!;
    o.watts.textContent = watts(outW[i]);
    setActive(o.node, on, 'on');
    setActive(o.node, flowing);
    setActive(o.link, flowing);
  });

  // mode, estimates, energy card
  el.energyCard.hidden = true;
  if (b && flow) {
    const m = operatingMode({ ...flow, socPct: b.socPct });
    el.mode.hidden = false;
    el.mode.textContent = formatMode(m).replace(/ \((.+)\)$/, ' · $1');
    el.mode.className = `chip ${MODE_TONE[m.mode]}`;
    const est = spec ? estimate({ ...flow, socPct: b.socPct, sohPct: b.sohPct, capacityWh: spec.capacityWh }) : null;
    el.remaining.textContent = est ? est.primary : 'Unknown model';
    if (spec && est) {
      el.energyCard.hidden = false;
      if (est.backupMinutes !== null) {
        el.energyLabel.textContent = 'If the power goes out';
        el.energyValue.textContent = `≈ ${formatDuration(est.backupMinutes)} on battery`;
        el.energyAside.textContent = `at ${Math.round(flow.outW)} W`;
      } else {
        const usable = spec.capacityWh * ((b.sohPct ?? 100) / 100);
        const net = flow.inW - flow.outW;
        el.energyLabel.textContent = 'Energy left';
        el.energyValue.textContent = `${Math.round((b.socPct / 100) * usable)} Wh of ${spec.capacityWh} Wh`;
        el.energyAside.textContent =
          m.mode === 'on-battery' ? `draining ${Math.round(-net)} W` : m.mode.startsWith('charging') ? `charging ${Math.round(net)} W` : '';
      }
    }
  } else {
    el.mode.hidden = true;
    el.remaining.textContent = '—';
  }

  // tiles
  const temp = b?.temperaturesC[0];
  el.tileTemp.textContent = temp === undefined ? '—' : `${temp.toFixed(1)} °C`;
  el.tileHealth.textContent = b?.sohPct != null ? `${b.sohPct} %` : '—';
  el.tileLimit.textContent = watts(readings.chargeLimitW);

  el.asof.textContent = !live && readings.lastFrameAt ? `Last reading at ${clock(readings.lastFrameAt)}` : '';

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
  el.connText.textContent = 'Web Bluetooth unavailable';
  showError('Use Chrome on macOS or Android, opened from localhost or HTTPS.');
} else {
  controller.start().catch(showError);
}

if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  navigator.serviceWorker.register('./sw.js').catch((err) => console.warn('Service worker failed', err));
}
