import { buildRequestFrame } from './frame';

/**
 * The Request Allowlist: every Request Frame grodash may send. A request that is not
 * listed here cannot be encoded. Adding an entry is a reviewed decision.
 * See docs/v1-spec.md.
 */
const ALLOWLIST = {
  /** Query `0C`: firmware/hardware versions and serial number. */
  queryVersions: () => buildRequestFrame(0x0c),
  /** Query `0A`: dept code and model code. */
  queryModelInfo: () => buildRequestFrame(0x0a),
} as const satisfies Record<string, () => Uint8Array>;

export type AllowedRequest = keyof typeof ALLOWLIST;

export const ALLOWED_REQUESTS = Object.freeze(Object.keys(ALLOWLIST)) as readonly AllowedRequest[];

export function encodeRequest(request: AllowedRequest): Uint8Array {
  // Runtime check as well as the type: guards against casts and untyped callers.
  if (!Object.hasOwn(ALLOWLIST, request)) {
    throw new Error(`Request not on the Request Allowlist: ${String(request)}`);
  }
  return ALLOWLIST[request]();
}
