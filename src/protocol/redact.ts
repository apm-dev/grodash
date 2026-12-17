import { withCrc } from './crc';
import { parseResponseFrame } from './frame';

/** Response to Query 0C: TLV records, one of which (tag 0xFA) is the serial number. */
const VERSIONS_CMD = 0x0c;
const SERIAL_TAG = 0xfa;
const PLACEHOLDER = 0x58; // "X"

export type RedactionResult =
  | { status: 'unchanged'; bytes: Uint8Array }
  | { status: 'redacted'; bytes: Uint8Array }
  /** We could not locate the serial with certainty, so the Frame must not be published. */
  | { status: 'withheld' };

/**
 * Prepares a received Frame for publishing as a test fixture: the serial number is replaced
 * with Xs of the same length and the CRC recomputed, so the fixture still parses.
 * Anything that might contain a serial but cannot be parsed cleanly is withheld.
 */
export function redactSerial(raw: Uint8Array): RedactionResult {
  const parsed = parseResponseFrame(raw);
  if (!parsed.ok) return { status: 'withheld' }; // unparseable bytes could hide a serial fragment
  if (parsed.frame.cmd !== VERSIONS_CMD) return { status: 'unchanged', bytes: raw };

  const payload = parsed.frame.payload.slice();
  const serial = findTlvValue(payload, SERIAL_TAG);
  if (!serial) return { status: 'withheld' };
  payload.fill(PLACEHOLDER, serial.start, serial.end);

  const body = raw.slice(0, raw.length - 2);
  body.set(payload, 7);
  return { status: 'redacted', bytes: withCrc(body) };
}

/**
 * Strict `<tag:1><len:1><value:len>` walk. Returns null unless the records consume the
 * payload exactly and the tag occurs exactly once.
 */
function findTlvValue(payload: Uint8Array, tag: number): { start: number; end: number } | null {
  let found: { start: number; end: number } | null = null;
  let i = 0;
  while (i < payload.length) {
    if (i + 2 > payload.length) return null;
    const t = payload[i]!;
    const len = payload[i + 1]!;
    const start = i + 2;
    const end = start + len;
    if (end > payload.length) return null;
    if (t === tag) {
      if (found) return null;
      found = { start, end };
    }
    i = end;
  }
  return found;
}
