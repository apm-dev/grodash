import { describe, expect, it } from 'vitest';
import { parseResponseFrame } from '../src/protocol';
import { capturedFrames, hexToBytes } from './fixtures/frames';

const captured = () => hexToBytes(capturedFrames.switchStatesNrfConnect.hex);

describe('parseResponseFrame', () => {
  it('parses the captured switch-states Frame', () => {
    const result = parseResponseFrame(captured());
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.frame.cmd).toBe(0x50);
    expect(result.frame.payload).toEqual(hexToBytes('00000413'));
  });

  it.each([
    ['too-short', '574C0010'],
    ['bad-prefix', '4D4C001050000400000413 3CBE'],
    ['bad-marker', '574C001150000400000413 3CBE'],
    ['length-mismatch', '574C001050000500000413 3CBE'],
    ['bad-crc', '574C001050000400000413 3CBF'],
  ])('reports %s', (reason, hex) => {
    const result = parseResponseFrame(hexToBytes(hex));
    expect(result).toMatchObject({ ok: false, reason });
  });
});
