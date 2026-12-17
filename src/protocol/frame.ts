import { hasValidCrc, withCrc } from './crc';

/**
 * Frame layout, both directions:
 *
 *   prefix(2) | marker(2) = 00 10 | cmd(1) | length(2, BE) | payload(length) | crc(2, low first)
 *
 * Request Frames start with "MM" (4D 4D), Response Frames with "WL" (57 4C).
 * The meaning of the 00 10 marker is unknown; it is constant in every Frame seen so far.
 */
export const REQUEST_PREFIX = [0x4d, 0x4d] as const;
export const RESPONSE_PREFIX = [0x57, 0x4c] as const;
export const MARKER = [0x00, 0x10] as const;

/** Bytes before the payload. */
export const HEADER_LENGTH = 7;
export const CRC_LENGTH = 2;
/** Guard against a corrupt length field making us wait forever. No real Frame comes close. */
export const MAX_PAYLOAD_LENGTH = 1024;

export interface ResponseFrame {
  cmd: number;
  payload: Uint8Array;
  /** The complete Frame as received, for raw display and recording. */
  raw: Uint8Array;
}

export type ParseFailure = 'too-short' | 'bad-prefix' | 'bad-marker' | 'length-mismatch' | 'bad-crc';

export type ParseResult =
  | { ok: true; frame: ResponseFrame }
  | { ok: false; reason: ParseFailure; raw: Uint8Array };

/** Total Frame length implied by a header, or null if the header is incomplete. */
export function declaredFrameLength(bytes: Uint8Array): number | null {
  if (bytes.length < HEADER_LENGTH) return null;
  const payloadLength = (bytes[5]! << 8) | bytes[6]!;
  return HEADER_LENGTH + payloadLength + CRC_LENGTH;
}

export function parseResponseFrame(raw: Uint8Array): ParseResult {
  const fail = (reason: ParseFailure): ParseResult => ({ ok: false, reason, raw });
  if (raw.length < HEADER_LENGTH + CRC_LENGTH) return fail('too-short');
  if (raw[0] !== RESPONSE_PREFIX[0] || raw[1] !== RESPONSE_PREFIX[1]) return fail('bad-prefix');
  if (raw[2] !== MARKER[0] || raw[3] !== MARKER[1]) return fail('bad-marker');
  if (declaredFrameLength(raw) !== raw.length) return fail('length-mismatch');
  if (!hasValidCrc(raw)) return fail('bad-crc');
  return {
    ok: true,
    frame: { cmd: raw[4]!, payload: raw.slice(HEADER_LENGTH, raw.length - CRC_LENGTH), raw },
  };
}

/**
 * Builds Request Frame bytes. Deliberately not exported from the protocol package:
 * outside code must go through `encodeRequest`, which enforces the Request Allowlist.
 */
export function buildRequestFrame(cmd: number, payload: Uint8Array = new Uint8Array(0)): Uint8Array {
  if (payload.length > MAX_PAYLOAD_LENGTH) throw new RangeError('payload too long');
  const body = new Uint8Array(HEADER_LENGTH + payload.length);
  body.set(REQUEST_PREFIX, 0);
  body.set(MARKER, 2);
  body[4] = cmd & 0xff;
  body[5] = payload.length >>> 8;
  body[6] = payload.length & 0xff;
  body.set(payload, HEADER_LENGTH);
  return withCrc(body);
}
