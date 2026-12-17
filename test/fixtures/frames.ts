/**
 * Frames captured from OUR OWN Power Station. Never add Frames from the reference repo here.
 * Serial numbers must be replaced with a placeholder (and the CRC recomputed) before committing.
 */
export interface CapturedFrame {
  hex: string;
  source: string;
  capturedOn: string;
  /** What the Power Station's own display showed at the time, if anyone checked. */
  displayShowed: string | null;
}

export const capturedFrames = {
  /** Last cached value of ABF1 read with nRF Connect (Android), before grodash existed. */
  switchStatesNrfConnect: {
    hex: '574C001050000400000413 3CBE',
    source: 'nRF Connect read of characteristic 0xABF1',
    capturedOn: '2026-12-17',
    displayShowed: null,
  },
} satisfies Record<string, CapturedFrame>;

export function hexToBytes(hex: string): Uint8Array {
  const clean = hex.replace(/\s+/g, '');
  if (clean.length % 2 !== 0 || /[^0-9a-f]/i.test(clean)) throw new Error(`bad hex: ${hex}`);
  return Uint8Array.from(clean.match(/../g)!, (b) => parseInt(b, 16));
}
