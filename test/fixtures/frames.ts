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
  /** First capture with grodash (macOS Chrome), idle stream, no display notes taken. */
  switchStatesCapture1: {
    hex: '574C0010500004000004133CBE',
    source: 'grodash capture page, export 2026-12-17T18:08Z',
    capturedOn: '2026-12-17',
    displayShowed: null,
  },
  systemCapture1: {
    hex:
      '574C0010510049' +
      'AA18 007E007E0000000000740074000000000000000000000000' +
      'AB1A 0000000000000000000000000000000000000000000000000000' +
      'AC0A 013D01B5024A024A019C' +
      'BA05 000000015E' +
      '41DC',
    source: 'grodash capture page, export 2026-12-17T18:08Z',
    capturedOn: '2026-12-17',
    displayShowed: null,
  },
  unknown52Capture1: {
    hex: '574C0010520024' + '00'.repeat(36) + '236D',
    source: 'grodash capture page, export 2026-12-17T18:08Z',
    capturedOn: '2026-12-17',
    displayShowed: null,
  },
  batteryCapture1: {
    hex:
      '574C0010530035' +
      '6464 00000002 00000028' +
      '00'.repeat(19) +
      '01 013D' +
      '00'.repeat(18) +
      '01 0D0E' +
      '4970',
    source: 'grodash capture page, export 2026-12-17T18:08Z',
    capturedOn: '2026-12-17',
    displayShowed: null,
  },
  /** Reply to Query 0C, serial already replaced with Xs by the capture page export. */
  versionsCapture2: {
    hex:
      '574C00100C0048' +
      'AB03000000 AC03010700 AD03010700 AE03000000' +
      'BB03000000 BC03010400 BD03010400 BE03000000' +
      'FA1E' + '58'.repeat(30) +
      '14D6',
    source: 'grodash capture page, export 2026-12-17T18:33Z (redacted)',
    capturedOn: '2026-12-17',
    displayShowed: null,
  },
  /** Reply to Query 0A. */
  modelInfoCapture2: {
    hex:
      '574C00100A0023' +
      'AA0A 59444459414139393548' + // "YDDYAA995H"
      'AB0C 4D4749303332475231484555' + // "MGI032GR1HEU"
      'AC07 6543616E646C65' + // "eCandle"
      'BD83',
    source: 'grodash capture page, export 2026-12-17T18:33Z',
    capturedOn: '2026-12-17',
    displayShowed: null,
  },
} satisfies Record<string, CapturedFrame>;

export function hexToBytes(hex: string): Uint8Array {
  const clean = hex.replace(/\s+/g, '');
  if (clean.length % 2 !== 0 || /[^0-9a-f]/i.test(clean)) throw new Error(`bad hex: ${hex}`);
  return Uint8Array.from(clean.match(/../g)!, (b) => parseInt(b, 16));
}
