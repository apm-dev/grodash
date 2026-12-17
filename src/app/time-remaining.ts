/** Power below this is treated as "nothing flowing" (sensor noise, standby draw). */
export const MIN_FLOW_W = 5;
/** Net battery power below this is treated as neither charging nor discharging. */
export const MIN_NET_W = 10;
export const AVERAGE_WINDOW_MS = 30_000;

export interface PowerSample {
  inW: number;
  outW: number;
  acInW: number;
  dcInW: number;
}

/** Average power flows over a sliding time window. */
export class PowerAverage {
  private samples: { t: number; s: PowerSample }[] = [];

  constructor(private readonly windowMs = AVERAGE_WINDOW_MS) {}

  add(t: number, s: PowerSample): void {
    this.samples.push({ t, s });
    this.prune(t);
  }

  average(now: number): PowerSample | null {
    this.prune(now);
    const n = this.samples.length;
    if (!n) return null;
    const sum = { inW: 0, outW: 0, acInW: 0, dcInW: 0 };
    for (const { s } of this.samples) {
      sum.inW += s.inW;
      sum.outW += s.outW;
      sum.acInW += s.acInW;
      sum.dcInW += s.dcInW;
    }
    return { inW: sum.inW / n, outW: sum.outW / n, acInW: sum.acInW / n, dcInW: sum.dcInW / n };
  }

  clear(): void {
    this.samples = [];
  }

  private prune(now: number): void {
    const from = now - this.windowMs;
    while (this.samples.length && this.samples[0]!.t < from) this.samples.shift();
  }
}

export type ModeName =
  /** Nothing in, nothing out. */
  | 'standby'
  /** No input; loads run from the battery. */
  | 'on-battery'
  /** Input charges the battery; no loads. */
  | 'charging'
  /** Input charges the battery and runs loads. */
  | 'charging-bypass'
  /** Input runs the loads; the battery is full or holding steady. */
  | 'bypass'
  /** Input present but smaller than the load; the battery makes up the difference. */
  | 'mains-and-battery'
  /** Input present, battery full, no loads. */
  | 'full-on-mains';

export type InputSource = 'AC' | 'DC' | 'AC + DC';

export interface OperatingMode {
  mode: ModeName;
  source: InputSource | null;
}

export interface PowerFlow extends PowerSample {
  socPct: number;
}

/** Derives the Operating Mode from power flows and battery level. */
export function operatingMode(f: PowerFlow): OperatingMode {
  const hasIn = f.inW >= MIN_FLOW_W;
  const hasOut = f.outW >= MIN_FLOW_W;
  const net = f.inW - f.outW;
  const source = inputSource(f);
  if (!hasIn) return { mode: hasOut ? 'on-battery' : 'standby', source: null };
  if (net <= -MIN_NET_W) return { mode: 'mains-and-battery', source };
  if (net >= MIN_NET_W && f.socPct < 100) return { mode: hasOut ? 'charging-bypass' : 'charging', source };
  return { mode: hasOut ? 'bypass' : 'full-on-mains', source };
}

function inputSource(f: PowerFlow): InputSource | null {
  const ac = f.acInW >= MIN_FLOW_W;
  const dc = f.dcInW >= MIN_FLOW_W;
  return ac && dc ? 'AC + DC' : ac ? 'AC' : dc ? 'DC' : null;
}

export const MODE_LABELS: Record<ModeName, string> = {
  standby: 'Standby',
  'on-battery': 'On battery',
  charging: 'Charging',
  'charging-bypass': 'Charging + bypass',
  bypass: 'Bypass',
  'mains-and-battery': 'Mains + battery',
  'full-on-mains': 'Full, on mains',
};

export function formatMode(m: OperatingMode): string {
  const label = MODE_LABELS[m.mode];
  return m.source ? `${label} (${m.source === 'DC' ? 'DC/solar' : m.source})` : label;
}

export interface Estimates {
  /** Time to full while charging, or to empty while the battery is draining. */
  primary: string;
  /** While loads run on mains: how long the battery alone would last at the current load. */
  backup: string | null;
}

/**
 * Time estimates from the averaged power flows.
 * - Charging: (100 % − SOC) × usable capacity ÷ power going into the battery (input − output).
 * - Draining: SOC × usable capacity ÷ power coming out of the battery (output − input).
 * - Backup, whenever mains runs loads: SOC × usable capacity ÷ output.
 * Usable capacity = nominal capacity × battery health.
 */
export function estimate(f: PowerFlow & { sohPct: number | null; capacityWh: number }): Estimates {
  const usableWh = f.capacityWh * ((f.sohPct ?? 100) / 100);
  const toEmpty = (drainW: number) => ((f.socPct / 100) * usableWh * 60) / drainW;
  const toFull = (chargeW: number) => (((100 - f.socPct) / 100) * usableWh * 60) / chargeW;
  const { mode } = operatingMode(f);
  const net = f.inW - f.outW;

  let primary: string;
  switch (mode) {
    case 'charging':
    case 'charging-bypass':
      primary = `≈ ${formatDuration(toFull(net))} to full`;
      break;
    case 'on-battery':
    case 'mains-and-battery':
      primary = f.socPct <= 0 ? 'Empty' : `≈ ${formatDuration(toEmpty(-net))} to empty`;
      break;
    case 'bypass':
    case 'full-on-mains':
      primary = f.socPct >= 100 ? 'Full' : 'Holding steady';
      break;
    case 'standby':
      primary = '—';
      break;
  }

  const mainsRunsLoads = mode === 'bypass' || mode === 'charging-bypass' || mode === 'mains-and-battery';
  const backup =
    mainsRunsLoads && f.socPct > 0 ? `Battery alone: ≈ ${formatDuration(toEmpty(f.outW))} at current load` : null;
  return { primary, backup };
}

export function formatDuration(minutes: number): string {
  const m = Math.round(minutes);
  if (m >= 100 * 60) return '> 99 h';
  const h = Math.floor(m / 60);
  return h ? `${h} h ${m % 60} m` : `${m} m`;
}
