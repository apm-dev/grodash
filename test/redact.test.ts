import { describe, expect, it } from 'vitest';
import { parseResponseFrame, redactSerial } from '../src/protocol';
import { withCrc } from '../src/protocol/crc';
import { capturedFrames, hexToBytes } from './fixtures/frames';

/** Synthetic Response Frame; real 0C fixtures will replace these once captured. */
function responseFrame(cmd: number, payload: number[]): Uint8Array {
  return withCrc(new Uint8Array([0x57, 0x4c, 0x00, 0x10, cmd, payload.length >> 8, payload.length & 0xff, ...payload]));
}
const ascii = (s: string) => [...s].map((c) => c.charCodeAt(0));

describe('redactSerial', () => {
  it('leaves Frames without a serial untouched', () => {
    const raw = hexToBytes(capturedFrames.switchStatesNrfConnect.hex);
    expect(redactSerial(raw)).toEqual({ status: 'unchanged', bytes: raw });
  });

  it('replaces the serial in a 0C Frame and keeps the Frame valid', () => {
    const raw = responseFrame(0x0c, [0xab, 2, 1, 7, 0xfa, 6, ...ascii('SN1234'), 0xbb, 1, 3]);
    const result = redactSerial(raw);
    expect(result.status).toBe('redacted');
    if (result.status !== 'redacted') return;
    const parsed = parseResponseFrame(result.bytes);
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    expect([...parsed.frame.payload]).toEqual([0xab, 2, 1, 7, 0xfa, 6, ...ascii('XXXXXX'), 0xbb, 1, 3]);
  });

  it.each([
    ['no serial tag', [0xab, 2, 1, 7]],
    ['records that overrun the payload', [0xfa, 9, ...ascii('SN1234')]],
    ['trailing bytes after the records', [0xfa, 2, 0x41, 0x42, 0x99]],
    ['two serial tags', [0xfa, 1, 0x41, 0xfa, 1, 0x42]],
  ])('withholds a 0C Frame with %s', (_, payload) => {
    expect(redactSerial(responseFrame(0x0c, payload))).toEqual({ status: 'withheld' });
  });

  it('withholds bytes that do not parse as a Frame', () => {
    expect(redactSerial(new Uint8Array([0x53, 0x4e, 0x31]))).toEqual({ status: 'withheld' });
  });
});
