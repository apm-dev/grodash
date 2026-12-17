import type { ResponseFrame } from './frame';

/**
 * Bit positions in the cmd 0x50 switch-state bitmap.
 * Source: reference repo (types.ts at 1ae615b4). Bit meanings are NOT yet confirmed against
 * our own Power Station's display; see test/fixtures/frames.ts for what has been verified.
 */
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

export interface UnknownTelemetry {
  kind: 'unknown';
  cmd: number;
  payload: Uint8Array;
  /** Why it was not decoded: a command we do not decode yet, or one we do but whose payload was malformed. */
  reason: 'unsupported-cmd' | 'malformed-payload';
}

export type Telemetry = SwitchStates | UnknownTelemetry;

const KNOWN_BITS = new Set<number>(Object.values(STATUS_BITS));

export function decodeTelemetry(frame: ResponseFrame): Telemetry {
  switch (frame.cmd) {
    case 0x50:
      return decodeSwitchStates(frame);
    default:
      return { kind: 'unknown', cmd: frame.cmd, payload: frame.payload, reason: 'unsupported-cmd' };
  }
}

function decodeSwitchStates(frame: ResponseFrame): Telemetry {
  const p = frame.payload;
  if (p.length !== 4) {
    return { kind: 'unknown', cmd: frame.cmd, payload: p, reason: 'malformed-payload' };
  }
  const bitmap = ((p[0]! << 24) | (p[1]! << 16) | (p[2]! << 8) | p[3]!) >>> 0;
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
