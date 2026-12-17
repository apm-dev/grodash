import { describe, expect, it } from 'vitest';
import { crc16Modbus, hasValidCrc } from '../src/protocol';
import { capturedFrames, hexToBytes } from './fixtures/frames';

describe('crc16Modbus', () => {
  it('matches the CRC-16/MODBUS check value', () => {
    expect(crc16Modbus(new TextEncoder().encode('123456789'))).toBe(0x4b37);
  });

  it('validates the Frame captured from our Power Station', () => {
    expect(hasValidCrc(hexToBytes(capturedFrames.switchStatesNrfConnect.hex))).toBe(true);
  });

  it('rejects a Frame with one flipped bit', () => {
    const bytes = hexToBytes(capturedFrames.switchStatesNrfConnect.hex);
    bytes[8] = bytes[8]! ^ 0x01;
    expect(hasValidCrc(bytes)).toBe(false);
  });
});
