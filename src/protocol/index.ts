// Public surface of the protocol module. It knows nothing about Bluetooth.
// `buildRequestFrame` is intentionally not exported: use `encodeRequest`.
export { crc16Modbus, hasValidCrc } from './crc';
export { parseResponseFrame, type ResponseFrame, type ParseResult, type ParseFailure } from './frame';
export { FrameAssembler, type AssemblerOutput } from './assembler';
export { encodeRequest, ALLOWED_REQUESTS, type AllowedRequest } from './requests';
export {
  decodeFrame,
  STATUS_BITS,
  type Telemetry,
  type QueryReply,
  type DecodedFrame,
  type VersionsReply,
  type ModelInfoReply,
  type ComponentVersions,
  type SwitchStates,
  type SwitchName,
  type SystemReadings,
  type PowerReadings,
  type DisplaySettings,
  type BatteryReadings,
  type UnknownTelemetry,
} from './telemetry';
export { redactSerial, type RedactionResult } from './redact';
