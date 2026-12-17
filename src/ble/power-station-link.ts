import { encodeRequest, type AllowedRequest } from '../protocol';

/** The only GATT service and characteristic grodash ever touches. */
export const SERVICE_UUID = 0xabf0;
export const CHARACTERISTIC_UUID = 0xabf1;
/** Advertised names seen so far: "YICHU:<wifi-mac>" (ours) and "YIchu:…" (reference repo). */
const NAME_PREFIXES = ['YICHU', 'YIchu'];
/** Minimum gap between Request Frames, matching the Vendor App's pacing. */
const WRITE_SPACING_MS = 100;

export interface LinkEvents {
  onChunk(bytes: Uint8Array): void;
  onDisconnected(): void;
}

/** True when the browser can remember granted devices (Auto-reconnect possible). */
export function supportsAutoReconnect(): boolean {
  return typeof navigator.bluetooth?.getDevices === 'function';
}

export function isWebBluetoothAvailable(): boolean {
  return 'bluetooth' in navigator;
}

/** Opens the Chooser, filtered to Power Stations. Must be called from a user gesture. */
export async function chooseDevice(): Promise<BluetoothDevice> {
  return navigator.bluetooth.requestDevice({
    filters: NAME_PREFIXES.map((namePrefix) => ({ namePrefix })),
    optionalServices: [SERVICE_UUID],
  });
}

/** Previously granted Power Stations; empty if the browser cannot remember devices. */
export async function rememberedDevices(): Promise<BluetoothDevice[]> {
  if (!supportsAutoReconnect()) return [];
  const devices = await navigator.bluetooth.getDevices();
  return devices.filter((d) => NAME_PREFIXES.some((p) => d.name?.startsWith(p)));
}

/**
 * Waits until a known device advertises, so the browser knows it is in range.
 * Connecting before that fails after a browser restart. Without advertisement watching
 * (no remembered-devices support), returns at once and lets the connect attempt decide.
 */
export async function waitForAdvertisement(device: BluetoothDevice, timeoutMs: number): Promise<void> {
  if (typeof device.watchAdvertisements !== 'function') return;
  const controller = new AbortController();
  let onAdvert = () => {};
  let timer: ReturnType<typeof setTimeout> | undefined;
  const seen = new Promise<void>((resolve, reject) => {
    onAdvert = () => resolve();
    timer = setTimeout(() => reject(new Error('Power Station not seen: is it on, in range, and free?')), timeoutMs);
  });
  device.addEventListener('advertisementreceived', onAdvert);
  try {
    await device.watchAdvertisements({ signal: controller.signal });
    await seen;
  } finally {
    clearTimeout(timer);
    controller.abort();
    device.removeEventListener('advertisementreceived', onAdvert);
    seen.catch(() => undefined); // already settled or abandoned: never an unhandled rejection
  }
}

export class PowerStationLink {
  private characteristic: BluetoothRemoteGATTCharacteristic | null = null;
  private writeChain: Promise<void> = Promise.resolve();

  private constructor(
    readonly device: BluetoothDevice,
    private readonly events: LinkEvents,
  ) {}

  static async connect(device: BluetoothDevice, events: LinkEvents): Promise<PowerStationLink> {
    const link = new PowerStationLink(device, events);
    await link.open();
    return link;
  }

  get connected(): boolean {
    return this.device.gatt?.connected === true && this.characteristic !== null;
  }

  /**
   * Sends one allowlisted Request Frame. Requests are queued; each waits until the previous one
   * was written plus a short gap. Resolves as soon as this request has been written.
   */
  send(request: AllowedRequest): Promise<Uint8Array> {
    const bytes = encodeRequest(request);
    const write = async () => {
      if (!this.characteristic) throw new Error('not connected');
      await this.characteristic.writeValueWithResponse(new Uint8Array(bytes));
    };
    const written = this.writeChain.then(write);
    this.writeChain = written
      .catch(() => undefined)
      .then(() => new Promise<void>((r) => setTimeout(r, WRITE_SPACING_MS)));
    return written.then(() => bytes);
  }

  disconnect(): void {
    this.teardown();
    this.device.gatt?.disconnect();
  }

  private async open(): Promise<void> {
    const gatt = this.device.gatt;
    if (!gatt) throw new Error('device has no GATT server');
    this.device.addEventListener('gattserverdisconnected', this.handleDisconnect);
    try {
      const server = await gatt.connect();
      const service = await server.getPrimaryService(SERVICE_UUID);
      const characteristic = await service.getCharacteristic(CHARACTERISTIC_UUID);
      characteristic.addEventListener('characteristicvaluechanged', this.handleValue);
      await characteristic.startNotifications();
      this.characteristic = characteristic;
    } catch (err) {
      this.disconnect();
      throw err;
    }
  }

  private readonly handleValue = (event: Event) => {
    const value = (event.target as BluetoothRemoteGATTCharacteristic).value;
    if (value) this.events.onChunk(new Uint8Array(value.buffer, value.byteOffset, value.byteLength).slice());
  };

  private readonly handleDisconnect = () => {
    const wasOpen = this.characteristic !== null;
    this.teardown();
    if (wasOpen) this.events.onDisconnected();
  };

  private teardown(): void {
    this.characteristic?.removeEventListener('characteristicvaluechanged', this.handleValue);
    this.characteristic = null;
    this.device.removeEventListener('gattserverdisconnected', this.handleDisconnect);
  }
}
