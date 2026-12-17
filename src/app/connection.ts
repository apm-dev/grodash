import type { AllowedRequest } from '../protocol';

/** Timings agreed in docs/v1-spec.md. */
export const TIMINGS = {
  /** While looking, offer the Chooser after this long. */
  offerChooserAfterMs: 15_000,
  /** How long one wait for an advertisement lasts before retrying. */
  advertisementWaitMs: 15_000,
  /** No Frame for this long while connected: readings are stale, reconnect. */
  staleAfterMs: 5_000,
  /** Visible but untouched for this long: release the connection. */
  idleReleaseAfterMs: 10 * 60_000,
  retryInitialMs: 2_000,
  retryMaxMs: 30_000,
} as const;

export interface Link {
  send(request: AllowedRequest): Promise<Uint8Array>;
  disconnect(): void;
}

export interface LinkEvents {
  onChunk(bytes: Uint8Array): void;
  onDisconnected(): void;
}

/** What the controller needs from Bluetooth; the real one wraps Web Bluetooth. */
export interface BluetoothAdapter<D> {
  rememberedDevice(): Promise<D | null>;
  /** Opens the Chooser. Must run inside a user gesture. Rejects if the user cancels. */
  choose(): Promise<D>;
  waitForAdvertisement(device: D, timeoutMs: number): Promise<void>;
  connect(device: D, events: LinkEvents): Promise<Link>;
  forget(device: D): Promise<void>;
}

export type ConnectionState =
  /** No Power Station known: show "Connect" (opens the Chooser). */
  | { status: 'no-device' }
  /** Waiting for a known Power Station to be in range and free. */
  | { status: 'looking'; offerChooser: boolean; lastError?: string }
  | { status: 'connecting' }
  | { status: 'connected' }
  /** Deliberately disconnected so the other client can connect. */
  | { status: 'released'; reason: 'hidden' | 'idle' };

export interface ControllerCallbacks {
  onState(state: ConnectionState): void;
  onChunk(bytes: Uint8Array): void;
  /** A fresh connection is up: reset reassembly, send the connect Queries. */
  onConnected(link: Link): void;
}

export class ConnectionController<D> {
  private state: ConnectionState = { status: 'no-device' };
  private device: D | null = null;
  private link: Link | null = null;
  /** Bumped whenever the current attempt or connection is superseded. */
  private generation = 0;
  private visible = true;
  private staleTimer: ReturnType<typeof setTimeout> | undefined;
  private idleTimer: ReturnType<typeof setTimeout> | undefined;
  private chooserTimer: ReturnType<typeof setTimeout> | undefined;
  private retryTimer: { timer: ReturnType<typeof setTimeout>; resolve: () => void } | undefined;

  constructor(
    private readonly ble: BluetoothAdapter<D>,
    private readonly callbacks: ControllerCallbacks,
  ) {}

  get current(): ConnectionState {
    return this.state;
  }

  /** On page open: Auto-reconnect if the browser remembers a Power Station. */
  async start(): Promise<void> {
    const remembered = await this.ble.rememberedDevice();
    if (remembered) {
      this.device = remembered;
      if (this.visible) void this.connectLoop();
    } else {
      this.setState({ status: 'no-device' });
    }
  }

  /** User tapped "Connect" / "Choose device". Call directly from the click handler. */
  async choose(): Promise<void> {
    let device: D;
    try {
      device = await this.ble.choose();
    } catch (err) {
      if (err instanceof DOMException && err.name === 'NotFoundError') return; // Chooser cancelled
      throw err;
    }
    this.stop();
    this.device = device;
    void this.connectLoop();
  }

  setVisible(visible: boolean): void {
    if (visible === this.visible) return;
    this.visible = visible;
    if (!visible) {
      if (this.device) this.release('hidden');
      return;
    }
    if (this.device && this.state.status === 'released') void this.connectLoop();
  }

  /** Any user interaction: restarts the idle countdown, or reconnects after an idle release. */
  interaction(): void {
    if (this.state.status === 'connected') this.armIdle();
    else if (this.state.status === 'released' && this.state.reason === 'idle' && this.visible) void this.connectLoop();
  }

  /** Every received Frame: restarts the stale countdown. */
  frameReceived(): void {
    if (this.state.status === 'connected') this.armStale();
  }

  async forget(): Promise<void> {
    const device = this.device;
    this.stop();
    this.device = null;
    this.setState({ status: 'no-device' });
    if (device) await this.ble.forget(device);
  }

  // ---------------------------------------------------------------- internals

  private async connectLoop(): Promise<void> {
    const device = this.device;
    if (!device) return;
    this.stop();
    const gen = this.generation;
    const current = () => gen === this.generation;
    this.setState({ status: 'looking', offerChooser: false });
    this.chooserTimer = setTimeout(() => {
      if (current() && this.state.status === 'looking') this.setState({ ...this.state, offerChooser: true });
    }, TIMINGS.offerChooserAfterMs);

    let delay: number = TIMINGS.retryInitialMs;
    while (current()) {
      try {
        await this.ble.waitForAdvertisement(device, TIMINGS.advertisementWaitMs);
        if (!current()) return;
        this.setState({ status: 'connecting' });
        const link = await this.ble.connect(device, {
          onChunk: (bytes) => current() && this.callbacks.onChunk(bytes),
          onDisconnected: () => current() && this.linkLost(),
        });
        if (!current()) {
          link.disconnect();
          return;
        }
        clearTimeout(this.chooserTimer);
        this.link = link;
        this.setState({ status: 'connected' });
        this.armStale();
        this.armIdle();
        this.callbacks.onConnected(link);
        return;
      } catch (err) {
        if (!current()) return;
        const lastError = err instanceof Error ? err.message : String(err);
        this.setState({ status: 'looking', offerChooser: true, lastError });
        await this.sleep(delay);
        delay = Math.min(delay * 2, TIMINGS.retryMaxMs);
      }
    }
  }

  /** The connection dropped without us asking: try to get it back. */
  private linkLost(): void {
    this.link = null;
    if (this.visible) void this.connectLoop();
    else this.release('hidden');
  }

  private release(reason: 'hidden' | 'idle'): void {
    this.stop();
    this.setState({ status: 'released', reason });
  }

  /** Cancels any attempt and closes any connection. Does not change state. */
  private stop(): void {
    this.generation++;
    clearTimeout(this.staleTimer);
    clearTimeout(this.idleTimer);
    clearTimeout(this.chooserTimer);
    if (this.retryTimer) {
      clearTimeout(this.retryTimer.timer);
      this.retryTimer.resolve();
      this.retryTimer = undefined;
    }
    const link = this.link;
    this.link = null;
    link?.disconnect();
  }

  private armStale(): void {
    clearTimeout(this.staleTimer);
    this.staleTimer = setTimeout(() => {
      if (this.state.status === 'connected') void this.connectLoop();
    }, TIMINGS.staleAfterMs);
  }

  private armIdle(): void {
    clearTimeout(this.idleTimer);
    this.idleTimer = setTimeout(() => {
      if (this.state.status === 'connected') this.release('idle');
    }, TIMINGS.idleReleaseAfterMs);
  }

  private sleep(ms: number): Promise<void> {
    return new Promise((resolve) => {
      this.retryTimer = { timer: setTimeout(resolve, ms), resolve };
    });
  }

  private setState(state: ConnectionState): void {
    this.state = state;
    this.callbacks.onState(state);
  }
}
