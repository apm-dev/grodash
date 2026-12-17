import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  ConnectionController,
  TIMINGS,
  type BluetoothAdapter,
  type ConnectionState,
  type Link,
  type LinkEvents,
} from '../src/app/connection';

type Device = { id: string };

class FakeLink implements Link {
  disconnected = false;
  constructor(readonly events: LinkEvents) {}
  send = vi.fn(async () => new Uint8Array());
  disconnect() {
    this.disconnected = true;
  }
  /** Simulates the Power Station dropping the connection. */
  drop() {
    this.events.onDisconnected();
  }
}

class FakeBle implements BluetoothAdapter<Device> {
  remembered: Device | null = null;
  chosen: Device | Error = { id: 'chosen' };
  inRange = true;
  links: FakeLink[] = [];
  forgotten: Device[] = [];
  async rememberedDevice() {
    return this.remembered;
  }
  async choose() {
    if (this.chosen instanceof Error) throw this.chosen;
    return this.chosen;
  }
  async waitForAdvertisement(_d: Device, timeoutMs: number) {
    if (this.inRange) return;
    await new Promise((r) => setTimeout(r, timeoutMs));
    throw new Error('not seen');
  }
  async connect(_d: Device, events: LinkEvents) {
    const link = new FakeLink(events);
    this.links.push(link);
    return link;
  }
  async forget(d: Device) {
    this.forgotten.push(d);
  }
  get lastLink() {
    return this.links.at(-1)!;
  }
}

function setup() {
  const ble = new FakeBle();
  const states: ConnectionState[] = [];
  const connected = vi.fn();
  const chunks: Uint8Array[] = [];
  const controller = new ConnectionController(ble, {
    onState: (s) => states.push(s),
    onChunk: (b) => chunks.push(b),
    onConnected: connected,
  });
  return { ble, controller, states, connected, chunks };
}

const flush = () => vi.advanceTimersByTimeAsync(0);

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

describe('opening grodash', () => {
  it('shows Connect when no Power Station is remembered', async () => {
    const { controller } = setup();
    await controller.start();
    expect(controller.current).toEqual({ status: 'no-device' });
  });

  it('Auto-reconnects to a remembered Power Station', async () => {
    const { ble, controller, connected } = setup();
    ble.remembered = { id: 'r' };
    await controller.start();
    await flush();
    expect(controller.current).toEqual({ status: 'connected' });
    expect(connected).toHaveBeenCalledTimes(1);
  });

  it('offers the Chooser after 15 s of looking, and keeps looking', async () => {
    const { ble, controller } = setup();
    ble.remembered = { id: 'r' };
    ble.inRange = false;
    await controller.start();
    await vi.advanceTimersByTimeAsync(TIMINGS.offerChooserAfterMs - 1);
    expect(controller.current).toEqual({ status: 'looking', offerChooser: false });
    await vi.advanceTimersByTimeAsync(1);
    expect(controller.current).toMatchObject({ status: 'looking', offerChooser: true });
    ble.inRange = true;
    await vi.advanceTimersByTimeAsync(TIMINGS.retryMaxMs);
    expect(controller.current).toEqual({ status: 'connected' });
  });
});

describe('Chooser', () => {
  it('connects to the chosen Power Station', async () => {
    const { controller } = setup();
    await controller.start();
    await controller.choose();
    await flush();
    expect(controller.current).toEqual({ status: 'connected' });
  });

  it('ignores a cancelled Chooser', async () => {
    const { ble, controller } = setup();
    await controller.start();
    ble.chosen = new DOMException('cancelled', 'NotFoundError');
    await controller.choose();
    expect(controller.current).toEqual({ status: 'no-device' });
  });
});

describe('releasing the connection', () => {
  async function connected() {
    const s = setup();
    await s.controller.start();
    await s.controller.choose();
    await flush();
    return s;
  }

  it('releases when the page is hidden and reconnects when visible again', async () => {
    const { ble, controller } = await connected();
    const first = ble.lastLink;
    controller.setVisible(false);
    expect(first.disconnected).toBe(true);
    expect(controller.current).toEqual({ status: 'released', reason: 'hidden' });
    controller.setVisible(true);
    await flush();
    expect(controller.current).toEqual({ status: 'connected' });
    expect(ble.links).toHaveLength(2);
  });

  it('releases after 10 minutes without interaction', async () => {
    const { ble, controller } = await connected();
    // Keep Frames flowing so the stale timer does not interfere.
    const feed = setInterval(() => controller.frameReceived(), 1000);
    await vi.advanceTimersByTimeAsync(TIMINGS.idleReleaseAfterMs - 1000);
    controller.interaction();
    await vi.advanceTimersByTimeAsync(TIMINGS.idleReleaseAfterMs - 1000);
    expect(controller.current).toEqual({ status: 'connected' });
    await vi.advanceTimersByTimeAsync(1000);
    expect(controller.current).toEqual({ status: 'released', reason: 'idle' });
    expect(ble.lastLink.disconnected).toBe(true);
    clearInterval(feed);
    controller.interaction();
    await flush();
    expect(controller.current).toEqual({ status: 'connected' });
  });

  it('does not reconnect on interaction after a hidden release', async () => {
    const { controller } = await connected();
    controller.setVisible(false);
    controller.interaction();
    await flush();
    expect(controller.current).toEqual({ status: 'released', reason: 'hidden' });
  });
});

describe('stale and dropped connections', () => {
  async function connected() {
    const s = setup();
    await s.controller.start();
    await s.controller.choose();
    await flush();
    return s;
  }

  it('reconnects when no Frame arrives for 5 s', async () => {
    const { ble, controller } = await connected();
    await vi.advanceTimersByTimeAsync(TIMINGS.staleAfterMs - 1);
    controller.frameReceived();
    await vi.advanceTimersByTimeAsync(TIMINGS.staleAfterMs - 1);
    expect(ble.links).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(ble.links[0]!.disconnected).toBe(true);
    expect(ble.links).toHaveLength(2);
    expect(controller.current).toEqual({ status: 'connected' });
  });

  it('reconnects after the Power Station drops the connection', async () => {
    const { ble, controller } = await connected();
    ble.lastLink.drop();
    await flush();
    expect(ble.links).toHaveLength(2);
    expect(controller.current).toEqual({ status: 'connected' });
  });

  it('ignores chunks and drops from a superseded link', async () => {
    const { ble, controller, chunks } = await connected();
    const old = ble.lastLink;
    controller.setVisible(false);
    old.events.onChunk(new Uint8Array([1]));
    old.drop();
    await flush();
    expect(chunks).toEqual([]);
    expect(controller.current).toEqual({ status: 'released', reason: 'hidden' });
  });

  it('backs off between failed attempts, capped at 30 s', async () => {
    const { ble, controller } = setup();
    ble.remembered = { id: 'r' };
    const connect = vi.spyOn(ble, 'connect').mockRejectedValue(new Error('GATT error'));
    await controller.start();
    await flush();
    const times: number[] = [];
    connect.mockImplementation(async () => {
      times.push(Date.now());
      throw new Error('GATT error');
    });
    await vi.advanceTimersByTimeAsync(2_000 + 4_000 + 8_000 + 16_000 + 30_000 + 30_000);
    const gaps = times.slice(1).map((t, i) => t - times[i]!);
    expect(gaps).toEqual([4_000, 8_000, 16_000, 30_000, 30_000]);
    expect(controller.current).toMatchObject({ status: 'looking', offerChooser: true, lastError: 'GATT error' });
  });
});

describe('forget', () => {
  it('disconnects, forgets the device and returns to no-device', async () => {
    const { ble, controller } = setup();
    ble.remembered = { id: 'r' };
    await controller.start();
    await flush();
    await controller.forget();
    expect(ble.lastLink.disconnected).toBe(true);
    expect(ble.forgotten).toEqual([{ id: 'r' }]);
    expect(controller.current).toEqual({ status: 'no-device' });
  });
});
