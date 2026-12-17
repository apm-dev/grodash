import { declaredFrameLength, MAX_PAYLOAD_LENGTH, HEADER_LENGTH, RESPONSE_PREFIX } from './frame';

export type AssemblerOutput =
  /** Bytes forming one complete Frame by length. Validity (CRC etc.) is checked by the parser. */
  | { type: 'frame'; bytes: Uint8Array }
  /** Bytes that could not be part of a Frame, kept for raw display. */
  | { type: 'junk'; bytes: Uint8Array };

/**
 * Turns the BLE notification stream into whole Frames. One notification may hold part of a
 * Frame, exactly one, or several; the length field tells us where each Frame ends.
 * Bytes before a Response prefix are emitted as junk.
 *
 * Time is not handled here: the transport calls `reset()` when it reconnects or when a partial
 * Frame has been buffered too long.
 */
export class FrameAssembler {
  private buffer = new Uint8Array(0);

  push(chunk: Uint8Array): AssemblerOutput[] {
    const merged = new Uint8Array(this.buffer.length + chunk.length);
    merged.set(this.buffer);
    merged.set(chunk, this.buffer.length);
    this.buffer = merged;
    return this.drain();
  }

  /** Discards any partial Frame, returning it as junk if there was one. */
  reset(): AssemblerOutput[] {
    const leftover = this.buffer;
    this.buffer = new Uint8Array(0);
    return leftover.length ? [{ type: 'junk', bytes: leftover }] : [];
  }

  get pendingBytes(): number {
    return this.buffer.length;
  }

  private drain(): AssemblerOutput[] {
    const out: AssemblerOutput[] = [];
    for (;;) {
      const start = findPrefix(this.buffer);
      if (start === -1) {
        // Keep a trailing 0x57: it may be the first half of a prefix split across notifications.
        const keep = this.buffer.at(-1) === RESPONSE_PREFIX[0] ? 1 : 0;
        this.emitJunk(out, this.buffer.length - keep);
        return out;
      }
      this.emitJunk(out, start);

      const total = declaredFrameLength(this.buffer);
      if (total === null) return out; // header incomplete
      if (total - HEADER_LENGTH - 2 > MAX_PAYLOAD_LENGTH) {
        // Corrupt length: this prefix was not a real Frame start. Skip it and resync.
        this.emitJunk(out, 1);
        continue;
      }
      if (this.buffer.length < total) return out; // wait for the rest
      out.push({ type: 'frame', bytes: this.buffer.slice(0, total) });
      this.buffer = this.buffer.slice(total);
    }
  }

  private emitJunk(out: AssemblerOutput[], count: number): void {
    if (count <= 0) return;
    out.push({ type: 'junk', bytes: this.buffer.slice(0, count) });
    this.buffer = this.buffer.slice(count);
  }
}

function findPrefix(bytes: Uint8Array): number {
  for (let i = 0; i + 1 < bytes.length; i++) {
    if (bytes[i] === RESPONSE_PREFIX[0] && bytes[i + 1] === RESPONSE_PREFIX[1]) return i;
  }
  return -1;
}
