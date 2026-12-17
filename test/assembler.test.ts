import { describe, expect, it } from 'vitest';
import { FrameAssembler, type AssemblerOutput } from '../src/protocol';
import { capturedFrames, hexToBytes } from './fixtures/frames';

const frame = hexToBytes(capturedFrames.switchStatesNrfConnect.hex);
const hex = (b: Uint8Array) => Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('');
const summarize = (outs: AssemblerOutput[]) => outs.map((o) => `${o.type}:${hex(o.bytes)}`);

describe('FrameAssembler', () => {
  it('emits a Frame that arrives in one notification', () => {
    expect(summarize(new FrameAssembler().push(frame))).toEqual([`frame:${hex(frame)}`]);
  });

  it('reassembles a Frame split at every possible point', () => {
    for (let cut = 1; cut < frame.length; cut++) {
      const a = new FrameAssembler();
      expect(a.push(frame.slice(0, cut))).toEqual([]);
      expect(summarize(a.push(frame.slice(cut)))).toEqual([`frame:${hex(frame)}`]);
      expect(a.pendingBytes).toBe(0);
    }
  });

  it('splits two Frames delivered in one notification', () => {
    const both = new Uint8Array([...frame, ...frame]);
    expect(summarize(new FrameAssembler().push(both))).toEqual([
      `frame:${hex(frame)}`,
      `frame:${hex(frame)}`,
    ]);
  });

  it('emits leading garbage as junk and resyncs', () => {
    const outs = new FrameAssembler().push(new Uint8Array([0x01, 0x02, ...frame]));
    expect(summarize(outs)).toEqual(['junk:0102', `frame:${hex(frame)}`]);
  });

  it('skips a prefix whose length field is absurd', () => {
    const bogus = hexToBytes('574C0010 50 FFFF');
    const outs = new FrameAssembler().push(new Uint8Array([...bogus, ...frame]));
    expect(outs.at(-1)).toEqual({ type: 'frame', bytes: frame });
    expect(outs.slice(0, -1).every((o) => o.type === 'junk')).toBe(true);
  });

  it('returns a partial Frame as junk on reset', () => {
    const a = new FrameAssembler();
    a.push(frame.slice(0, 5));
    expect(summarize(a.reset())).toEqual([`junk:${hex(frame.slice(0, 5))}`]);
    expect(a.pendingBytes).toBe(0);
  });
});
