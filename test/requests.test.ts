import { describe, expect, it } from 'vitest';
import { ALLOWED_REQUESTS, encodeRequest, type AllowedRequest } from '../src/protocol';
import { hexToBytes } from './fixtures/frames';

describe('Request Allowlist', () => {
  it('holds exactly the v1 Queries', () => {
    expect([...ALLOWED_REQUESTS].sort()).toEqual(['queryModelInfo', 'queryVersions']);
  });

  // Expected bytes computed independently (Python CRC), not with our own implementation.
  it('encodes Query 0C', () => {
    expect(encodeRequest('queryVersions')).toEqual(hexToBytes('4D4D00100C0000 4D1A'));
  });

  it('encodes Query 0A', () => {
    expect(encodeRequest('queryModelInfo')).toEqual(hexToBytes('4D4D00100A0000 AD1B'));
  });

  it('refuses anything not on the allowlist, even past the type system', () => {
    for (const name of ['setSwitch', 'toString', '__proto__', 'constructor']) {
      expect(() => encodeRequest(name as AllowedRequest)).toThrow(/Request Allowlist/);
    }
  });
});
