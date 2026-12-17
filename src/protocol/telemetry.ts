import type { ResponseFrame } from './frame';

/*
 * Telemetry decoding. Layouts come from the reference repo (1ae615b4) and are checked against
 * Frames captured from our own Power Station. Whether each value matches the Power Station's
 * display is tracked in test/fixtures/frames.ts (`displayShowed`); until then, treat decoded
 * values as plausible, not proven.
 */

// ---------------------------------------------------------------- 0x50 switch states

/** Bit positions in the cmd 0x50 switch-state bitmap. */
export const STATUS_BITS = {
  acOutput: 1,
  dcOutput: 2,
  usbOutput: 3,
  acChargerConnected: 4,
  dcChargerConnected: 5,
  acConstantPower: 6,
  silentMode: 8,
  keySound: 9,
  wifi: 10,
} as const;

export type SwitchName = keyof typeof STATUS_BITS;

export interface SwitchStates {
  kind: 'switch-states';
  bitmap: number;
  switches: Record<SwitchName, boolean>;
  /** Set bits with no known meaning, shown raw. */
  unknownBits: number[];
}

// ---------------------------------------------------------------- 0x51 system

export interface PowerReadings {
  inputW: number;
  acInputW: number;
  dcInputW: number;
  outputW: number;
  acOutputW: number;
  dcOutputW: number;
  carW: number;
  wirelessW: number;
  usbAW: number;
  /** Per-port USB-C readings (words 12 and up); empty on our unit so far. */
  usbCPortsW: number[];
  /** All words of the block, for the details view; words 3, 8 and 11 have no known meaning. */
  words: number[];
}

export interface DisplaySettings {
  lightMode: number;
  backlight: number;
  chargeLimitW: number;
}

export interface SystemReadings {
  kind: 'system';
  power?: PowerReadings;
  /** Timer block as raw words; layout (remaining time, set, remaining) not yet verified. */
  timerWords?: number[];
  /** Internal sensors, °C. The first equals the battery temperature on our unit. */
  temperaturesC?: number[];
  display?: DisplaySettings;
  /** Blocks with an unknown tag or an unexpected size, shown raw. */
  unknownBlocks: { tag: number; value: Uint8Array }[];
}

// ---------------------------------------------------------------- 0x53 battery

export interface BatteryReadings {
  kind: 'battery';
  socPct: number;
  /** State of health; null if the byte is not a plausible percentage. */
  sohPct: number | null;
  /** Positive while charging, negative while discharging. */
  currentA: number;
  temperaturesC: number[];
  cellVoltagesV: number[];
}

// ---------------------------------------------------------------- shared

export interface UnknownTelemetry {
  kind: 'unknown';
  cmd: number;
  payload: Uint8Array;
  /** Why it was not decoded: a command we do not decode yet, or one we do but whose payload was malformed. */
  reason: 'unsupported-cmd' | 'malformed-payload';
}

export type Telemetry = SwitchStates | SystemReadings | BatteryReadings | UnknownTelemetry;

export function decodeTelemetry(frame: ResponseFrame): Telemetry {
  const decoded = decodeKnown(frame);
  return decoded ?? {
    kind: 'unknown',
    cmd: frame.cmd,
    payload: frame.payload,
    reason: KNOWN_CMDS.has(frame.cmd) ? 'malformed-payload' : 'unsupported-cmd',
  };
}

const KNOWN_CMDS = new Set([0x50, 0x51, 0x53]);

function decodeKnown(frame: ResponseFrame): Telemetry | null {
  switch (frame.cmd) {
    case 0x50:
      return decodeSwitchStates(frame.payload);
    case 0x51:
      return decodeSystem(frame.payload);
    case 0x53:
      return decodeBattery(frame.payload);
    default:
      return null;
  }
}

const KNOWN_BITS = new Set<number>(Object.values(STATUS_BITS));

function decodeSwitchStates(p: Uint8Array): SwitchStates | null {
  if (p.length !== 4) return null;
  const bitmap = u32(p, 0);
  const isSet = (bit: number) => ((bitmap >>> bit) & 1) === 1;
  const switches = Object.fromEntries(
    Object.entries(STATUS_BITS).map(([name, bit]) => [name, isSet(bit)]),
  ) as Record<SwitchName, boolean>;
  const unknownBits: number[] = [];
  for (let bit = 0; bit < 32; bit++) {
    if (isSet(bit) && !KNOWN_BITS.has(bit)) unknownBits.push(bit);
  }
  return { kind: 'switch-states', bitmap, switches, unknownBits };
}

function decodeSystem(p: Uint8Array): SystemReadings | null {
  const blocks = parseTlv(p);
  if (!blocks) return null;
  const out: SystemReadings = { kind: 'system', unknownBlocks: [] };
  for (const { tag, value } of blocks) {
    if (tag === 0xaa && value.length >= 22 && value.length % 2 === 0) {
      const w = words(value);
      out.power = {
        inputW: w[0]!,
        acInputW: w[1]!,
        dcInputW: w[2]!,
        outputW: w[4]!,
        acOutputW: w[5]!,
        dcOutputW: w[6]!,
        carW: w[7]!,
        wirelessW: w[9]!,
        usbAW: w[10]!,
        usbCPortsW: w.slice(12),
        words: w,
      };
    } else if (tag === 0xab && value.length % 2 === 0) {
      out.timerWords = words(value);
    } else if (tag === 0xac && value.length >= 2 && value.length % 2 === 0) {
      out.temperaturesC = words(value).map((w) => toI16(w) / 10);
    } else if (tag === 0xba && value.length === 5) {
      out.display = { lightMode: value[1]!, backlight: value[2]!, chargeLimitW: u16(value, 3) };
    } else {
      out.unknownBlocks.push({ tag, value });
    }
  }
  return out;
}

/** Fixed offsets: SOC 0, SOH 1, current 6..9, sensor count 29, temperatures from 30. */
function decodeBattery(p: Uint8Array): BatteryReadings | null {
  if (p.length < 32) return null;
  const sensorCount = p[29]!;
  const tempsEnd = 30 + sensorCount * 2;
  if (sensorCount === 0 || tempsEnd > p.length) return null;
  const temperaturesC: number[] = [];
  for (let off = 30; off < tempsEnd; off += 2) temperaturesC.push(toI16(u16(p, off)) / 10);
  return {
    kind: 'battery',
    socPct: p[0]!,
    sohPct: p[1]! <= 100 ? p[1]! : null,
    currentA: (u32(p, 6) | 0) / 100,
    temperaturesC,
    cellVoltagesV: trailingCells(p, tempsEnd),
  };
}

/**
 * The payload ends with `<count:1><mV:u16 × count>`. Its start is only known from the end,
 * so try each count and accept the first that lands on a matching count byte with plausible
 * voltages. Returns [] if none fits.
 */
function trailingCells(p: Uint8Array, minStart: number): number[] {
  for (let count = 1; count <= 32; count++) {
    const at = p.length - 1 - count * 2;
    if (at < minStart) break;
    if (p[at] !== count) continue;
    const cells: number[] = [];
    for (let i = 0; i < count; i++) cells.push(u16(p, at + 1 + i * 2) / 1000);
    if (cells.every((v) => v >= 1.5 && v <= 4.5)) return cells;
  }
  return [];
}

/** Strict `<tag:1><len:1><value>` walk; null unless the records consume the payload exactly. */
function parseTlv(p: Uint8Array): { tag: number; value: Uint8Array }[] | null {
  const out: { tag: number; value: Uint8Array }[] = [];
  let i = 0;
  while (i < p.length) {
    if (i + 2 > p.length) return null;
    const end = i + 2 + p[i + 1]!;
    if (end > p.length) return null;
    out.push({ tag: p[i]!, value: p.slice(i + 2, end) });
    i = end;
  }
  return out;
}

const u16 = (b: Uint8Array, off: number) => (b[off]! << 8) | b[off + 1]!;
const u32 = (b: Uint8Array, off: number) =>
  ((b[off]! << 24) | (b[off + 1]! << 16) | (b[off + 2]! << 8) | b[off + 3]!) >>> 0;
const toI16 = (w: number) => (w & 0x8000 ? w - 0x10000 : w);
function words(b: Uint8Array): number[] {
  const out: number[] = [];
  for (let i = 0; i + 1 < b.length; i += 2) out.push(u16(b, i));
  return out;
}
