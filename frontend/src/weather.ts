import type { NightWeather } from '../../engine/src/index.js';
import {
  DEMO_CITY, buildOpenMeteoUrl, mapOpenMeteoToNightWeather, mapOpenMeteoToOutlook,
  nightLabelFromStartLocal, nightWindowStartLocal, type OpenMeteoResponse, type OutlookNight,
} from '../../engine/src/openmeteo.js';

/**
 * Live weather wiring for the browser. The pure Open-Meteo mapping lives in
 * engine/src/openmeteo.ts so the Lambda's scheduled run uses the exact same
 * code; this file only does the fetch. Honesty rules: a successful live fetch
 * is labelled source='Open-Meteo', simulated=false, real fetchedAt; anything
 * unexpected throws and the caller falls back AND says so on screen.
 */
export {
  DEMO_CITY, buildOpenMeteoUrl, mapOpenMeteoToNightWeather, mapOpenMeteoToOutlook,
  nightWindowLabel, nightWindowStartLocal,
} from '../../engine/src/openmeteo.js';
export type { OpenMeteoHourly, OpenMeteoResponse, OutlookNight } from '../../engine/src/openmeteo.js';
export const NIGHT_START_HOUR = 18;
export const NIGHT_HOURS = 15;

export interface FetchLiveWeatherOptions {
  latitude?: number;
  longitude?: number;
  now?: Date;
  /** Injectable for tests; defaults to the browser/global fetch. */
  fetchFn?: typeof fetch;
  signal?: AbortSignal;
}

/** Fetch tonight's real forecast. Throws on failure; caller handles fallback. */
export async function fetchLiveWeather(
  opts: FetchLiveWeatherOptions = {},
): Promise<NightWeather> {
  const now = opts.now ?? new Date();
  const fetchFn = opts.fetchFn ?? fetch;
  const url = buildOpenMeteoUrl(
    opts.latitude ?? DEMO_CITY.latitude,
    opts.longitude ?? DEMO_CITY.longitude,
  );
  let res: Response;
  try {
    res = await fetchFn(url, { signal: opts.signal });
  } catch (err) {
    throw new Error(
      `Could not reach Open-Meteo (${err instanceof Error ? err.message : 'network error'}).`,
    );
  }
  if (!res.ok) {
    throw new Error(`Open-Meteo returned HTTP ${res.status}.`);
  }
  const payload = (await res.json()) as OpenMeteoResponse;
  return mapOpenMeteoToNightWeather(payload, now);
}

/** Fetch the real 7-night outlook. Throws on failure; caller labels the fallback. */
export async function fetchLiveOutlook(opts: FetchLiveWeatherOptions = {}): Promise<OutlookNight[]> {
  const now = opts.now ?? new Date();
  const fetchFn = opts.fetchFn ?? fetch;
  const url = buildOpenMeteoUrl(opts.latitude ?? DEMO_CITY.latitude, opts.longitude ?? DEMO_CITY.longitude, 9);
  let res: Response;
  try {
    res = await fetchFn(url, { signal: opts.signal });
  } catch (err) {
    throw new Error(`Could not reach Open-Meteo outlook (${err instanceof Error ? err.message : 'network error'}).`);
  }
  if (!res.ok) throw new Error(`Open-Meteo outlook returned HTTP ${res.status}.`);
  return mapOpenMeteoToOutlook((await res.json()) as OpenMeteoResponse, now);
}

/**
 * Simulated 7-night extension of a base night — used in demo mode and as the
 * labelled fallback when live outlook fails. Offsets are fixed and disclosed.
 */
export const SIMULATED_OUTLOOK_OFFSETS_C = [0, -1.2, 0.9, -2.6, -0.7, 1.8, 3.1];
export function simulatedOutlook(base: NightWeather, now: Date = new Date()): OutlookNight[] {
  const startLocal = nightWindowStartLocal(now);
  return SIMULATED_OUTLOOK_OFFSETS_C.map((off, n) => ({
    label: n === 0 ? `Aaj · ${nightLabelFromStartLocal(startLocal, 0)}` : nightLabelFromStartLocal(startLocal, n),
    weather: {
      source: 'SIMULATED 7-night extension (fixed offsets from the demo night)',
      fetchedAt: base.fetchedAt,
      simulated: true,
      hourlyOutdoorC: base.hourlyOutdoorC.map((t) => Math.round((t + off) * 10) / 10),
    },
  }));
}
