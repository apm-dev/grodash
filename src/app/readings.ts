import type { DecodedFrame, PowerReadings, SwitchName } from '../protocol';

const hex = (b: Uint8Array) => Array.from(b, (x) => x.toString(16).padStart(2, '0')).join(' ');

/**
 * The latest known state of the Power Station, merged from every decoded Frame.
 * JSON-safe, so it can be cached in local storage and shown greyed on the next open.
 */
export interface Readings {
  /** When the last Frame arrived (ms since epoch); null if none yet. */
  lastFrameAt: number | null;
  switches?: Record<SwitchName, boolean>;
  unknownSwitchBits?: number[];
  power?: Omit<PowerReadings, never>;
  timerWords?: number[];
  internalTemperaturesC?: number[];
  chargeLimitW?: number;
  battery?: {
    socPct: number;
    sohPct: number | null;
    currentA: number;
    temperaturesC: number[];
    cellVoltagesV: number[];
  };
  modelCode?: string;
  deptCode?: string;
  firmware?: Record<string, string>;
  hardware?: Record<string, string>;
  /** Kept in memory only; never written to local storage. */
  serial?: string;
  /** Anything we could not decode, latest per source, as hex. Shown raw in the details view. */
  unknown: Record<string, string>;
}

export const emptyReadings = (): Readings => ({ lastFrameAt: null, unknown: {} });

export function applyFrame(r: Readings, d: DecodedFrame, now: number): Readings {
  const next: Readings = { ...r, lastFrameAt: now, unknown: { ...r.unknown } };
  switch (d.kind) {
    case 'switch-states':
      next.switches = d.switches;
      next.unknownSwitchBits = d.unknownBits;
      break;
    case 'system':
      if (d.power) next.power = d.power;
      if (d.timerWords) next.timerWords = d.timerWords;
      if (d.temperaturesC) next.internalTemperaturesC = d.temperaturesC;
      if (d.display) next.chargeLimitW = d.display.chargeLimitW;
      for (const b of d.unknownBlocks) next.unknown[`0x51 block ${b.tag.toString(16)}`] = hex(b.value);
      break;
    case 'battery':
      next.battery = {
        socPct: d.socPct,
        sohPct: d.sohPct,
        currentA: d.currentA,
        temperaturesC: d.temperaturesC,
        cellVoltagesV: d.cellVoltagesV,
      };
      break;
    case 'versions':
      next.firmware = { ...d.firmware };
      next.hardware = { ...d.hardware };
      next.serial = d.serial;
      break;
    case 'model-info':
      next.modelCode = d.modelCode;
      next.deptCode = d.deptCode;
      for (const rec of d.unknownRecords) next.unknown[`0x0A record ${rec.tag.toString(16)}`] = rec.text;
      break;
    case 'unknown':
      next.unknown[`0x${d.cmd.toString(16).padStart(2, '0')} (${d.reason})`] = hex(d.payload);
      break;
  }
  return next;
}

const STORAGE_KEY = 'grodash:last-readings';

export function saveReadings(storage: Storage, r: Readings): void {
  const { serial: _serial, ...rest } = r;
  storage.setItem(STORAGE_KEY, JSON.stringify(rest));
}

export function loadReadings(storage: Storage): Readings | null {
  try {
    const raw = storage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Readings;
    return typeof parsed === 'object' && parsed && 'unknown' in parsed ? parsed : null;
  } catch {
    return null;
  }
}

export function clearReadings(storage: Storage): void {
  storage.removeItem(STORAGE_KEY);
}
