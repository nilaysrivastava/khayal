import { describe, expect, it } from 'vitest';
import {
  buildOpenMeteoUrl, fetchLiveWeather, mapOpenMeteoToNightWeather,
  nightWindowLabel, nightWindowStartLocal,
} from '../src/weather.js';

/**
 * Canned Open-Meteo-shaped payload (no network in tests).
 * Three IST days of hourly data; temperature encodes day+hour so the exact
 * slice picked is obvious: 17 Dec -> 100+h, 18 Dec -> 200+h, 19 Dec -> 300+h.
 */
function cannedPayload() {
  const time: string[] = [];
  const temperature_2m: (number | null)[] = [];
  const days: [string, number][] = [['2026-12-17', 100], ['2026-12-18', 200], ['2026-12-19', 300]];
  for (const [date, base] of days) {
    for (let h = 0; h < 24; h++) {
      time.push(`${date}T${String(h).padStart(2, '0')}:00`);
      temperature_2m.push(base + h);
    }
  }
  return { hourly: { time, temperature_2m } };
}

// IST = UTC+5:30. 18 Dec 2026, 19:00 IST = 13:30 UTC.
const eveningIst = new Date('2026-12-18T13:30:00Z');
// 18 Dec 2026, 09:07 IST = 03:37 UTC (morning: coming night is tonight).
const morningIst = new Date('2026-12-18T03:37:00Z');
// 19 Dec 2026, 02:00 IST = 18 Dec 20:30 UTC (night under way since 18 Dec 18:00).
const afterMidnightIst = new Date('2026-12-18T20:30:00Z');

describe('night window selection (IST)', () => {
  it('evening picks tonight 18:00', () => {
    expect(nightWindowStartLocal(eveningIst)).toBe('2026-12-18T18:00');
  });
  it('morning picks the coming night, not the one that just ended', () => {
    expect(nightWindowStartLocal(morningIst)).toBe('2026-12-18T18:00');
  });
  it('after midnight picks the night already under way', () => {
    expect(nightWindowStartLocal(afterMidnightIst)).toBe('2026-12-18T18:00');
  });
  it('labels the window for the UI', () => {
    expect(nightWindowLabel(eveningIst)).toBe('18 Dec 6pm → 19 Dec 8am IST');
  });
});

describe('mapOpenMeteoToNightWeather', () => {
  it('maps 15 hourly values 18:00 -> 08:00 with honest labelling', () => {
    const w = mapOpenMeteoToNightWeather(cannedPayload(), eveningIst);
    expect(w.source).toBe('Open-Meteo');
    expect(w.simulated).toBe(false);
    expect(w.fetchedAt).toBe(eveningIst.toISOString());
    expect(w.hourlyOutdoorC).toHaveLength(15);
    // 18 Dec 18:00..23:00 = 218..223, then 19 Dec 00:00..08:00 = 300..308.
    expect(w.hourlyOutdoorC).toEqual([
      218, 219, 220, 221, 222, 223, 300, 301, 302, 303, 304, 305, 306, 307, 308,
    ]);
  });

  it('rounds to one decimal like the fixture', () => {
    const p = cannedPayload();
    p.hourly.temperature_2m[p.hourly.time.indexOf('2026-12-18T18:00')] = 14.26;
    expect(mapOpenMeteoToNightWeather(p, eveningIst).hourlyOutdoorC[0]).toBe(14.3);
  });

  it('throws (never invents data) on missing arrays', () => {
    expect(() => mapOpenMeteoToNightWeather({}, eveningIst)).toThrow(/missing/);
    expect(() => mapOpenMeteoToNightWeather({ hourly: {} }, eveningIst)).toThrow(/missing/);
  });

  it('throws when tonight\'s window is absent', () => {
    const p = cannedPayload();
    p.hourly.time = p.hourly.time.slice(0, 24);
    p.hourly.temperature_2m = p.hourly.temperature_2m.slice(0, 24);
    expect(() => mapOpenMeteoToNightWeather(p, eveningIst)).toThrow(/does not contain/);
  });

  it('throws on a null temperature inside the window', () => {
    const p = cannedPayload();
    p.hourly.temperature_2m[p.hourly.time.indexOf('2026-12-19T03:00')] = null;
    expect(() => mapOpenMeteoToNightWeather(p, eveningIst)).toThrow(/missing or not a number/);
  });
});

describe('fetchLiveWeather', () => {
  it('builds an Open-Meteo URL with IST timezone and no API key', () => {
    const url = buildOpenMeteoUrl(26.85, 80.95);
    expect(url).toContain('api.open-meteo.com/v1/forecast');
    expect(url).toContain('latitude=26.85');
    expect(url).toContain('longitude=80.95');
    expect(url).toContain('hourly=temperature_2m');
    expect(url).toContain('timezone=Asia%2FKolkata');
    expect(url).not.toContain('apikey');
  });

  it('fetches and maps via an injected fetch (no network)', async () => {
    const fetchFn = async () =>
      ({ ok: true, status: 200, json: async () => cannedPayload() }) as Response;
    const w = await fetchLiveWeather({ now: eveningIst, fetchFn: fetchFn as typeof fetch });
    expect(w.source).toBe('Open-Meteo');
    expect(w.hourlyOutdoorC[0]).toBe(218);
  });

  it('throws on HTTP failure so the UI can fall back loudly', async () => {
    const fetchFn = async () => ({ ok: false, status: 503, json: async () => ({}) }) as Response;
    await expect(
      fetchLiveWeather({ now: eveningIst, fetchFn: fetchFn as typeof fetch }),
    ).rejects.toThrow(/HTTP 503/);
  });

  it('throws on network failure (offline) so the UI can fall back loudly', async () => {
    const fetchFn = async () => { throw new TypeError('Failed to fetch'); };
    await expect(
      fetchLiveWeather({ now: eveningIst, fetchFn: fetchFn as typeof fetch }),
    ).rejects.toThrow(/Could not reach Open-Meteo/);
  });
});
