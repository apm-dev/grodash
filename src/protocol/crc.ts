/**
 * CRC-16/MODBUS: reflected polynomial 0xA001, initial value 0xFFFF.
 * Frames carry it low byte first, after every other byte of the Frame.
 */
export function crc16Modbus(bytes: Uint8Array, end = bytes.length): number {
  let crc = 0xffff;
  for (let i = 0; i < end; i++) {
    crc ^= bytes[i]!;
    for (let bit = 0; bit < 8; bit++) {
      crc = crc & 1 ? (crc >>> 1) ^ 0xa001 : crc >>> 1;
    }
  }
  return crc;
}

/** True when the last two bytes are the CRC (low, high) of everything before them. */
export function hasValidCrc(frame: Uint8Array): boolean {
  if (frame.length < 2) return false;
  const crc = crc16Modbus(frame, frame.length - 2);
  return frame[frame.length - 2] === (crc & 0xff) && frame[frame.length - 1] === crc >>> 8;
}

/** Returns a copy of `body` with its CRC appended (low byte first). */
export function withCrc(body: Uint8Array): Uint8Array {
  const crc = crc16Modbus(body);
  const out = new Uint8Array(body.length + 2);
  out.set(body);
  out[body.length] = crc & 0xff;
  out[body.length + 1] = crc >>> 8;
  return out;
}
