import { describe, expect, it } from 'vitest';
import { decodeFrame, parseResponseFrame, type ResponseFrame } from '../src/protocol';
import { capturedFrames, hexToBytes } from './fixtures/frames';

function frameOf(hex: string): ResponseFrame {
  const r = parseResponseFrame(hexToBytes(hex));
  if (!r.ok) throw new Error(r.reason);
  return r.frame;
}
const raw = (cmd: number, payload: number[]): ResponseFrame => ({
  cmd,
  payload: new Uint8Array(payload),
  raw: new Uint8Array(),
});

// None of these values has been checked against the Power Station's display yet.

describe('switch states (cmd 0x50)', () => {
  it('decodes the captured Frame', () => {
    expect(decodeFrame(frameOf(capturedFrames.switchStatesNrfConnect.hex))).toEqual({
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
    expect(decodeFrame(raw(0x50, [1, 2]))).toMatchObject({ kind: 'unknown', reason: 'malformed-payload' });
  });
});

describe('system readings (cmd 0x51)', () => {
  it('decodes the captured Frame: AC pass-through, about 126 W in and 116 W out', () => {
    const t = decodeFrame(frameOf(capturedFrames.systemCapture1.hex));
    expect(t.kind).toBe('system');
    if (t.kind !== 'system') return;
    expect(t.power).toMatchObject({
      inputW: 126,
      acInputW: 126,
      dcInputW: 0,
      outputW: 116,
      acOutputW: 116,
      dcOutputW: 0,
      usbAW: 0,
      usbCPortsW: [],
    });
    expect(t.temperaturesC).toEqual([31.7, 43.7, 58.6, 58.6, 41.2]);
    expect(t.display).toEqual({ lightMode: 0, backlight: 0, chargeLimitW: 350 });
    expect(t.timerWords).toEqual(new Array(13).fill(0));
    expect(t.unknownBlocks).toEqual([]);
  });

  it('keeps unknown blocks raw', () => {
    const t = decodeFrame(raw(0x51, [0xcc, 2, 0x12, 0x34]));
    expect(t).toEqual({ kind: 'system', unknownBlocks: [{ tag: 0xcc, value: new Uint8Array([0x12, 0x34]) }] });
  });

  it('rejects records that overrun the payload', () => {
    expect(decodeFrame(raw(0x51, [0xaa, 9, 0]))).toMatchObject({ kind: 'unknown', reason: 'malformed-payload' });
  });

  it('decodes negative temperatures', () => {
    const t = decodeFrame(raw(0x51, [0xac, 2, 0xff, 0x9c]));
    expect(t).toMatchObject({ temperaturesC: [-10] });
  });
});

describe('battery readings (cmd 0x53)', () => {
  it('decodes the captured Frame: full battery, small charge current', () => {
    expect(decodeFrame(frameOf(capturedFrames.batteryCapture1.hex))).toEqual({
      kind: 'battery',
      socPct: 100,
      sohPct: 100,
      currentA: 0.4,
      temperaturesC: [31.7],
      cellVoltagesV: [3.342],
    });
  });

  it('decodes a discharging (negative) current', () => {
    const p = new Array(32).fill(0);
    p[0] = 50;
    p[1] = 99;
    [p[6], p[7], p[8], p[9]] = [0xff, 0xff, 0xff, 0x26]; // -218 → -2.18 A
    p[29] = 1;
    [p[30], p[31]] = [0x00, 0xfa];
    expect(decodeFrame(raw(0x53, p))).toMatchObject({ socPct: 50, sohPct: 99, currentA: -2.18, temperaturesC: [25] });
  });

  it('treats a truncated payload as malformed', () => {
    expect(decodeFrame(raw(0x53, [100, 100]))).toMatchObject({ kind: 'unknown', reason: 'malformed-payload' });
  });
});

describe('commands not decoded yet', () => {
  it('passes the all-zero 0x52 Frame through raw', () => {
    const t = decodeFrame(frameOf(capturedFrames.unknown52Capture1.hex));
    expect(t).toMatchObject({ kind: 'unknown', cmd: 0x52, reason: 'unsupported-cmd' });
  });
});

describe('Query replies', () => {
  it('decodes the versions reply (0x0C), serial redacted', () => {
    expect(decodeFrame(frameOf(capturedFrames.versionsCapture2.hex))).toEqual({
      kind: 'versions',
      firmware: { mainControl: '0.0.0', inverterDc: '1.7.0', inverterAc: '1.7.0', bms: '0.0.0' },
      hardware: { mainControl: '0.0.0', inverterDc: '1.4.0', inverterAc: '1.4.0', bms: '0.0.0' },
      serial: 'X'.repeat(30),
      unknownRecords: [],
    });
  });

  it('decodes the model-info reply (0x0A)', () => {
    expect(decodeFrame(frameOf(capturedFrames.modelInfoCapture2.hex))).toEqual({
      kind: 'model-info',
      deptCode: 'YDDYAA995H',
      modelCode: 'MGI032GR1HEU',
      unknownRecords: [{ tag: 0xac, text: 'eCandle' }],
    });
  });
});
