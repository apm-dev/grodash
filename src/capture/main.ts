import {
  decodeFrame,
  FrameAssembler,
  parseResponseFrame,
  redactSerial,
  type AllowedRequest,
  type AssemblerOutput,
  type DecodedFrame,
} from '../protocol';
import {
  chooseDevice,
  isWebBluetoothAvailable,
  PowerStationLink,
  rememberedDevices,
  supportsAutoReconnect,
  waitForAdvertisement,
} from '../ble/power-station-link';

// ---------------------------------------------------------------- recording

type EntryKind = 'rx-frame' | 'rx-bad' | 'rx-junk' | 'tx' | 'note' | 'event';
interface Entry {
  t: number;
  kind: EntryKind;
  bytes?: Uint8Array;
  text: string;
}

const entries: Entry[] = [];
const latestByCmd = new Map<number, { t: number; count: number; text: string; bytes: Uint8Array }>();
const PARTIAL_FRAME_TIMEOUT_MS = 1000;
const LOG_ROWS_SHOWN = 200;

// ---------------------------------------------------------------- DOM

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const statusEl = $('status');
const supportEl = $('support');
const btnConnect = $<HTMLButtonElement>('connect');
const btnReconnect = $<HTMLButtonElement>('reconnect');
const btnDisconnect = $<HTMLButtonElement>('disconnect');
const btnVersions = $<HTMLButtonElement>('q-versions');
const btnModel = $<HTMLButtonElement>('q-model');
const noteInput = $<HTMLInputElement>('note');
const btnNote = $<HTMLButtonElement>('add-note');
const rawExport = $<HTMLInputElement>('raw-export');
const btnExport = $<HTMLButtonElement>('export');
const btnClear = $<HTMLButtonElement>('clear');
const countsEl = $('counts');
const latestBody = document.querySelector<HTMLTableSectionElement>('#latest tbody')!;
const logBody = document.querySelector<HTMLTableSectionElement>('#log tbody')!;

const toHex = (b: Uint8Array) => Array.from(b, (x) => x.toString(16).padStart(2, '0')).join(' ');
const time = (t: number) => new Date(t).toLocaleTimeString(undefined, { hour12: false });
const cmdHex = (cmd: number) => `0x${cmd.toString(16).padStart(2, '0').toUpperCase()}`;

function setStatus(text: string, tone: 'ok' | 'err' | '' = '') {
  statusEl.textContent = text;
  statusEl.className = tone;
}

function cell(row: HTMLTableRowElement, text: string, className?: string) {
  const td = row.insertCell();
  td.textContent = text;
  if (className) td.className = className;
}

function record(kind: EntryKind, text: string, bytes?: Uint8Array) {
  const entry: Entry = bytes ? { t: Date.now(), kind, text, bytes } : { t: Date.now(), kind, text };
  entries.push(entry);
  const row = logBody.insertRow(0);
  row.className = kind.replace('rx-', '');
  cell(row, time(entry.t));
  cell(row, kind);
  cell(row, text);
  cell(row, bytes ? toHex(bytes) : '', 'hex');
  while (logBody.rows.length > LOG_ROWS_SHOWN) logBody.deleteRow(-1);
  countsEl.textContent = `${entries.length} entries recorded`;
}

function describe(t: DecodedFrame): string {
  switch (t.kind) {
    case 'unknown':
      return t.reason === 'unsupported-cmd'
        ? `not decoded yet (${t.payload.length} payload bytes)`
        : `MALFORMED payload (${t.payload.length} bytes)`;
    case 'switch-states': {
      const on = Object.entries(t.switches).filter(([, v]) => v).map(([k]) => k);
      const unknown = t.unknownBits.length ? `; unknown bits: ${t.unknownBits.join(', ')}` : '';
      return `on: ${on.join(', ') || 'none'}${unknown}`;
    }
    case 'system': {
      const parts: string[] = [];
      const p = t.power;
      if (p) {
        parts.push(`in ${p.inputW} W (AC ${p.acInputW}, DC ${p.dcInputW})`);
        parts.push(`out ${p.outputW} W (AC ${p.acOutputW}, DC ${p.dcOutputW}, USB-A ${p.usbAW}, USB-C ${p.usbCPortsW.join('/') || 0})`);
      }
      if (t.temperaturesC) parts.push(`temps ${t.temperaturesC.join(' / ')} °C`);
      if (t.display) parts.push(`charge limit ${t.display.chargeLimitW} W`);
      if (t.unknownBlocks.length) parts.push(`unknown blocks: ${t.unknownBlocks.map((b) => b.tag.toString(16)).join(', ')}`);
      return parts.join(' · ');
    }
    case 'versions': {
      const f = t.firmware;
      const h = t.hardware;
      return `firmware main ${f.mainControl}, DC ${f.inverterDc}, AC ${f.inverterAc}, BMS ${f.bms} · hardware main ${h.mainControl}, DC ${h.inverterDc}, AC ${h.inverterAc}, BMS ${h.bms} · serial ${t.serial.length} chars`;
    }
    case 'model-info':
      return `model ${t.modelCode} · dept ${t.deptCode}${t.unknownRecords.map((r) => ` · ${r.tag.toString(16)}: ${r.text}`).join('')}`;
    case 'battery': {
      const sign = t.currentA > 0 ? '+' : '';
      return [
        `${t.socPct} %`,
        `health ${t.sohPct ?? '?'} %`,
        `${sign}${t.currentA.toFixed(2)} A`,
        `${t.temperaturesC.join(' / ')} °C`,
        t.cellVoltagesV.length ? `cells ${t.cellVoltagesV.map((v) => v.toFixed(3)).join(' / ')} V` : 'no cell voltages',
      ].join(' · ');
    }
  }
}

function renderLatest() {
  latestBody.replaceChildren();
  for (const [cmd, v] of [...latestByCmd].sort(([a], [b]) => a - b)) {
    const row = latestBody.insertRow();
    cell(row, cmdHex(cmd));
    cell(row, time(v.t));
    cell(row, String(v.count));
    cell(row, v.text);
    cell(row, toHex(v.bytes), 'hex');
  }
}

// ---------------------------------------------------------------- receive path

const assembler = new FrameAssembler();
let partialTimer: ReturnType<typeof setTimeout> | undefined;

function handleOutputs(outputs: AssemblerOutput[]) {
  for (const out of outputs) {
    if (out.type === 'junk') {
      record('rx-junk', `${out.bytes.length} bytes outside any Frame`, out.bytes);
      continue;
    }
    const parsed = parseResponseFrame(out.bytes);
    if (!parsed.ok) {
      record('rx-bad', `bad Frame: ${parsed.reason}`, out.bytes);
      continue;
    }
    const text = describe(decodeFrame(parsed.frame));
    const prev = latestByCmd.get(parsed.frame.cmd);
    latestByCmd.set(parsed.frame.cmd, { t: Date.now(), count: (prev?.count ?? 0) + 1, text, bytes: out.bytes });
    record('rx-frame', `${cmdHex(parsed.frame.cmd)} ${text}`, out.bytes);
  }
  renderLatest();
}

function onChunk(bytes: Uint8Array) {
  clearTimeout(partialTimer);
  handleOutputs(assembler.push(bytes));
  if (assembler.pendingBytes > 0) {
    partialTimer = setTimeout(() => handleOutputs(assembler.reset()), PARTIAL_FRAME_TIMEOUT_MS);
  }
}

// ---------------------------------------------------------------- connection

let link: PowerStationLink | null = null;

function setConnected(connected: boolean) {
  btnConnect.disabled = connected;
  btnReconnect.disabled = connected;
  btnDisconnect.disabled = !connected;
  btnVersions.disabled = !connected;
  btnModel.disabled = !connected;
}

function onDisconnected() {
  clearTimeout(partialTimer);
  handleOutputs(assembler.reset());
  link = null;
  setConnected(false);
  setStatus('Disconnected');
  record('event', 'disconnected');
}

async function connectTo(device: BluetoothDevice) {
  setStatus(`Connecting to ${device.name ?? 'device'}…`);
  link = await PowerStationLink.connect(device, { onChunk, onDisconnected });
  setConnected(true);
  setStatus(`Connected to ${device.name ?? 'device'}`, 'ok');
  record('event', `connected to ${device.name ?? 'unnamed device'}`);
}

async function guarded(action: () => Promise<void>) {
  try {
    await action();
  } catch (err) {
    const msg = err instanceof Error ? `${err.name}: ${err.message}` : String(err);
    if (err instanceof DOMException && err.name === 'NotFoundError') {
      setStatus('Chooser closed without picking a device');
      return;
    }
    setStatus(msg, 'err');
    record('event', `error: ${msg}`);
  }
}

btnConnect.addEventListener('click', () => guarded(async () => connectTo(await chooseDevice())));

btnReconnect.addEventListener('click', () =>
  guarded(async () => {
    const [device] = await rememberedDevices();
    if (!device) throw new Error('no remembered Power Station');
    setStatus('Looking for Power Station…');
    await waitForAdvertisement(device, 15_000);
    await connectTo(device);
  }),
);

btnDisconnect.addEventListener('click', () => {
  link?.disconnect();
  onDisconnected();
});

function sendQuery(request: AllowedRequest) {
  return guarded(async () => {
    if (!link) throw new Error('not connected');
    const bytes = await link.send(request);
    record('tx', `sent ${request}`, bytes);
  });
}
btnVersions.addEventListener('click', () => sendQuery('queryVersions'));
btnModel.addEventListener('click', () => sendQuery('queryModelInfo'));

// ---------------------------------------------------------------- notes, export, clear

function addNote() {
  const text = noteInput.value.trim();
  if (!text) return;
  record('note', text);
  noteInput.value = '';
}
btnNote.addEventListener('click', addNote);
noteInput.addEventListener('keydown', (e) => e.key === 'Enter' && addNote());

/** The advertised name embeds the Power Station's Wi-Fi MAC: keep it out of publishable exports. */
const hideDeviceName = (text: string) => text.replace(/YICHU:[0-9A-F]{12}/gi, 'YICHU:<redacted>');

btnExport.addEventListener('click', () => {
  const raw = rawExport.checked;
  let withheld = 0;
  const out = entries.flatMap((e) => {
    const text = raw ? e.text : hideDeviceName(e.text);
    const base = { t: new Date(e.t).toISOString(), kind: e.kind, text };
    if (!e.bytes) return [base];
    if (raw || e.kind === 'tx') return [{ ...base, hex: toHex(e.bytes) }];
    const r = redactSerial(e.bytes);
    if (r.status === 'withheld') {
      withheld++;
      return [];
    }
    return [{ ...base, hex: toHex(r.bytes), redacted: r.status === 'redacted' }];
  });
  const doc = {
    format: 'grodash-capture/1',
    exportedAt: new Date().toISOString(),
    serial: raw ? 'RAW: contains serial number, do not publish' : 'redacted',
    withheld,
    entries: out,
  };
  const blob = new Blob([JSON.stringify(doc, null, 2)], { type: 'application/json' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `grodash-capture-${raw ? 'RAW-' : ''}${new Date().toISOString().replace(/[:.]/g, '-')}.json`;
  a.click();
  URL.revokeObjectURL(a.href);
  if (withheld) setStatus(`Exported; ${withheld} entries withheld because the serial could not be ruled out`);
});

btnClear.addEventListener('click', () => {
  entries.length = 0;
  latestByCmd.clear();
  logBody.replaceChildren();
  renderLatest();
  countsEl.textContent = '';
});

// ---------------------------------------------------------------- startup

async function init() {
  if (!isWebBluetoothAvailable()) {
    setStatus('Web Bluetooth is not available. Use Chrome on http://localhost or HTTPS.', 'err');
    btnConnect.disabled = true;
    return;
  }
  const auto = supportsAutoReconnect();
  supportEl.textContent = auto
    ? 'Auto-reconnect: available (browser remembers granted devices).'
    : 'Auto-reconnect: not available. Enable chrome://flags/#enable-web-bluetooth-new-permissions-backend to test it.';
  const remembered = await rememberedDevices();
  if (remembered.length) {
    btnReconnect.hidden = false;
    btnReconnect.textContent = `Reconnect ${remembered[0]!.name ?? 'remembered device'}`;
  }
}
void init();
