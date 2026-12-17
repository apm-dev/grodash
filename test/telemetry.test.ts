import { describe, expect, it } from 'vitest';
import { decodeTelemetry, parseResponseFrame, type ResponseFrame } from '../src/protocol';
import { capturedFrames, hexToBytes } from './fixtures/frames';

function frameOf(hex: string): ResponseFrame {
  const r = parseResponseFrame(hexToBytes(hex));
  if (!r.ok) throw new Error(r.reason);
  return r.frame;
}

describe('decodeTelemetry: switch states (cmd 0x50)', () => {
  it('decodes the captured Frame (bit meanings not yet checked against the display)', () => {
    const t = decodeTelemetry(frameOf(capturedFrames.switchStatesNrfConnect.hex));
    expect(t).toEqual({
      kind: 'switch-states',
      bitmap: 0x413,
      switches: {
        acOutput: true,
        dcOutput: false,
        usbOutput: false,
        acChargerConnected: true,
        dcChargerConnected: false,
        acConstantPower: false,
        silentMode: false,
        keySound: false,
        wifi: true,
      },
      unknownBits: [0],
    });
  });

  it('treats a wrong-sized payload as malformed instead of guessing', () => {
    const t = decodeTelemetry({ cmd: 0x50, payload: new Uint8Array([1, 2]), raw: new Uint8Array() });
    expect(t).toMatchObject({ kind: 'unknown', reason: 'malformed-payload' });
  });
});

describe('decodeTelemetry: commands not decoded yet', () => {
  it('passes them through raw', () => {
    const t = decodeTelemetry({ cmd: 0x52, payload: new Uint8Array([9]), raw: new Uint8Array() });
    expect(t).toEqual({ kind: 'unknown', cmd: 0x52, payload: new Uint8Array([9]), reason: 'unsupported-cmd' });
  });
});
