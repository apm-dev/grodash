import { describe, expect, it } from 'vitest';
import { decodeFrame, parseResponseFrame } from '../src/protocol';
import { applyFrame, emptyReadings, loadReadings, saveReadings } from '../src/app/readings';
import { modelSpec } from '../src/app/models';
import { capturedFrames, hexToBytes } from './fixtures/frames';

function decoded(hex: string) {
  const r = parseResponseFrame(hexToBytes(hex));
  if (!r.ok) throw new Error(r.reason);
  return decodeFrame(r.frame);
}

function allCaptured() {
  let r = emptyReadings();
  for (const [i, f] of Object.values(capturedFrames).entries()) r = applyFrame(r, decoded(f.hex), 1000 + i);
  return r;
}

class MemoryStorage implements Storage {
  private map = new Map<string, string>();
  get length() {
    return this.map.size;
  }
  clear() {
    this.map.clear();
  }
  getItem(k: string) {
    return this.map.get(k) ?? null;
  }
  key(i: number) {
    return [...this.map.keys()][i] ?? null;
  }
  removeItem(k: string) {
    this.map.delete(k);
  }
  setItem(k: string, v: string) {
    this.map.set(k, v);
  }
}

describe('Readings', () => {
  it('merges every captured Frame into one picture', () => {
    const r = allCaptured();
    expect(r.battery?.socPct).toBe(100);
    expect(r.power?.inputW).toBe(126);
    expect(r.switches?.acOutput).toBe(true);
    expect(r.chargeLimitW).toBe(350);
    expect(r.modelCode).toBe('MGI032GR1HEU');
    expect(r.firmware?.inverterAc).toBe('1.7.0');
    expect(Object.keys(r.unknown).sort()).toEqual(['0x0A record ac', '0x52 (unsupported-cmd)']);
    expect(r.lastFrameAt).toBeGreaterThan(1000);
  });

  it('knows the capacity of our model', () => {
    expect(modelSpec(allCaptured().modelCode)).toEqual({ name: 'INFINITY 1000', capacityWh: 1072 });
    expect(modelSpec('SOMETHING-ELSE')).toBeNull();
    expect(modelSpec('toString')).toBeNull();
  });

  it('round-trips through storage without the serial', () => {
    const storage = new MemoryStorage();
    const r = allCaptured();
    expect(r.serial).toBeDefined();
    saveReadings(storage, r);
    const { serial: _s, ...withoutSerial } = r;
    expect(loadReadings(storage)).toEqual(withoutSerial);
  });

  it('ignores corrupt storage', () => {
    const storage = new MemoryStorage();
    storage.setItem('grodash:last-readings', '{nope');
    expect(loadReadings(storage)).toBeNull();
  });
});
