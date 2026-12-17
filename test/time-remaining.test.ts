import { describe, expect, it } from 'vitest';
import { estimate, formatDuration, formatMode, operatingMode, PowerAverage, type PowerFlow } from '../src/app/time-remaining';

const flow = (f: Partial<PowerFlow>): PowerFlow => ({ socPct: 50, inW: 0, outW: 0, acInW: f.inW ?? 0, dcInW: 0, ...f });
const spec = { capacityWh: 1072, sohPct: 100 };

describe('operatingMode', () => {
  it.each<[string, Partial<PowerFlow>, string]>([
    ['nothing flowing', {}, 'Standby'],
    ['load, no input', { outW: 100 }, 'On battery'],
    ['AC input, no load', { inW: 300 }, 'Charging (AC)'],
    ['solar input, no load', { inW: 200, acInW: 0, dcInW: 200 }, 'Charging (DC/solar)'],
    ['input above load', { inW: 300, outW: 100 }, 'Charging + bypass (AC)'],
    ['our captures: full, 110 W in, 101 W out', { socPct: 100, inW: 110, outW: 101 }, 'Bypass (AC)'],
    ['full and above 10 W net is still bypass', { socPct: 100, inW: 130, outW: 101 }, 'Bypass (AC)'],
    ['load above input', { inW: 100, outW: 400 }, 'Mains + battery (AC)'],
    ['full, input, no load', { socPct: 100, inW: 8 }, 'Full, on mains (AC)'],
  ])('%s → %s', (_, f, label) => expect(formatMode(operatingMode(flow(f)))).toBe(label));
});

describe('estimate', () => {
  it('bypass at 100 %: Full, plus how long the battery alone would last', () => {
    // 1072 Wh / 101 W = 636.8 min
    expect(estimate({ ...flow({ socPct: 100, inW: 110, outW: 101 }), ...spec })).toEqual({
      primary: 'Full',
      backup: 'Battery alone: ≈ 10 h 37 m at current load',
    });
  });

  it('on battery: time to empty from the drain', () => {
    // 536 Wh / 100 W = 321.6 min
    expect(estimate({ ...flow({ outW: 100 }), ...spec })).toEqual({ primary: '≈ 5 h 22 m to empty', backup: null });
  });

  it('charging with a load: time to full from the power reaching the battery', () => {
    // 20 % missing = 214.4 Wh at (300 − 100) W = 64.3 min; backup 857.6 Wh / 100 W
    expect(estimate({ ...flow({ socPct: 80, inW: 300, outW: 100 }), ...spec })).toEqual({
      primary: '≈ 1 h 4 m to full',
      backup: 'Battery alone: ≈ 8 h 35 m at current load',
    });
  });

  it('mains + battery: time to empty from the shortfall', () => {
    // 536 Wh / 300 W = 107.2 min
    expect(estimate({ ...flow({ inW: 100, outW: 400 }), ...spec }).primary).toBe('≈ 1 h 47 m to empty');
  });

  it('scales by battery health', () => {
    expect(estimate({ ...flow({ socPct: 100, outW: 536 }), capacityWh: 1072, sohPct: 50 }).primary).toBe('≈ 1 h 0 m to empty');
  });

  it('standby: nothing to estimate', () => {
    expect(estimate({ ...flow({}), ...spec })).toEqual({ primary: '—', backup: null });
  });
});

describe('formatDuration', () => {
  it.each([
    [0.4, '0 m'],
    [45, '45 m'],
    [200, '3 h 20 m'],
    [100 * 60, '> 99 h'],
  ])('%s min → %s', (min, text) => expect(formatDuration(min)).toBe(text));
});

describe('PowerAverage', () => {
  const sample = (inW: number, outW: number) => ({ inW, outW, acInW: inW, dcInW: 0 });
  it('averages over the last 30 s only', () => {
    const avg = new PowerAverage(30_000);
    avg.add(0, sample(100, 0));
    avg.add(20_000, sample(200, 50));
    expect(avg.average(25_000)).toEqual({ inW: 150, outW: 25, acInW: 150, dcInW: 0 });
    expect(avg.average(40_000)).toEqual(sample(200, 50));
    expect(avg.average(60_000)).toBeNull();
  });
});
