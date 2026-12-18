import type { NightWeather } from '../../engine/src/index.js';

/**
 * Live weather wiring (frontend only — the engine stays pure, no fetch there).
 *
 * Source: Open-Meteo hourly forecast (https://open-meteo.com), no API key.
 * We ask for temperature_2m in Asia/Kolkata local time and cut out tonight's
 * window in exactly the fixture's shape: 15 hourly values, 18:00 -> 08:00.
 * NightWeather has no wind field, so wind is deliberately not fetched/mapped.
 *
 * Honesty rules enforced here:
 * - A successful live fetch is labelled source='Open-Meteo', simulated=false,
 *   with the real fetchedAt timestamp.
 * - Anything unexpected (offline, HTTP error, missing/short/null data) throws.
 *   The caller must fall back to the simulated fixture AND say so in the UI.
 *   There is no silent fallback in this module.
 */

/** Demo room's city. Coordinates are Lucknow city centre, approximate. */
export const DEMO_CITY = { name: 'Lucknow', latitude: 26.85, longitude: 80.95 } as const;

export const NIGHT_START_HOUR = 18;
export const NIGHT_HOURS = 15; // 18:00 .. 08:00 inclusive, same as the fixture

export interface OpenMeteoHourly {
  time?: unknown;
  temperature_2m?: unknown;
}
export interface OpenMeteoResponse {
  hourly?: OpenMeteoHourly;
}

export function buildOpenMeteoUrl(latitude: number, longitude: number): string {
  const params = new URLSearchParams({
    latitude: String(latitude),
    longitude: String(longitude),
    hourly: 'temperature_2m',
    timezone: 'Asia/Kolkata',
    // past_days covers the ongoing night when opened after midnight
    // (window started yesterday 18:00); forecast_days covers tonight + tomorrow 08:00.
    past_days: '1',
    forecast_days: '2',
  });
  return `https://api.open-meteo.com/v1/forecast?${params.toString()}`;
}

/** IST is UTC+5:30 year-round (no DST), so fixed-offset math is exact. */
function istParts(now: Date): { year: number; month: number; day: number; hour: number } {
  const ist = new Date(now.getTime() + 5.5 * 60 * 60 * 1000);
  return {
    year: ist.getUTCFullYear(),
    month: ist.getUTCMonth() + 1,
    day: ist.getUTCDate(),
    hour: ist.getUTCHours(),
  };
}

function isoDate(year: number, month: number, day: number): string {
  const d = new Date(Date.UTC(year, month - 1, day));
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getUTCFullYear()}-${p(d.getUTCMonth() + 1)}-${p(d.getUTCDate())}`;
}

/**
 * Which night is "tonight" (IST)?
 * - 18:00-23:59: the night starting today 18:00.
 * - 00:00-08:59: the night already under way, started yesterday 18:00.
 * - 09:00-17:59: last night is over; the useful answer is the coming night,
 *   starting today 18:00.
 * Returns the local (Asia/Kolkata) start as 'YYYY-MM-DDTHH:00', matching
 * Open-Meteo's hourly.time strings when timezone=Asia/Kolkata.
 */
export function nightWindowStartLocal(now: Date): string {
  const { year, month, day, hour } = istParts(now);
  const startDay = hour < 9 ? day - 1 : day;
  return `${isoDate(year, month, startDay)}T${NIGHT_START_HOUR}:00`;
}

/** Human label for the window, e.g. "18 Dec 6pm → 19 Dec 8am IST". */
export function nightWindowLabel(now: Date): string {
  const start = nightWindowStartLocal(now); // YYYY-MM-DDTHH:00
  const [y, m, d] = start.slice(0, 10).split('-').map(Number);
  const fmt = (yy: number, mm: number, dd: number) =>
    new Date(Date.UTC(yy, mm - 1, dd)).toLocaleDateString('en-IN', {
      day: 'numeric', month: 'short', timeZone: 'UTC',
    });
  return `${fmt(y, m, d)} 6pm → ${fmt(y, m, d + 1)} 8am IST`;
}

/**
 * Map a canned-or-live Open-Meteo response to NightWeather.
 * Pure and network-free so it can be unit-tested with a fixture payload.
 * Throws on any shape problem — never invents temperatures.
 */
export function mapOpenMeteoToNightWeather(
  payload: OpenMeteoResponse,
  now: Date = new Date(),
): NightWeather {
  const times = payload?.hourly?.time;
  const temps = payload?.hourly?.temperature_2m;
  if (!Array.isArray(times) || !Array.isArray(temps)) {
    throw new Error('Open-Meteo response is missing hourly time/temperature_2m arrays.');
  }
  const startLocal = nightWindowStartLocal(now);
  const startIdx = times.indexOf(startLocal);
  if (startIdx === -1) {
    throw new Error(`Open-Meteo response does not contain tonight's window starting ${startLocal} IST.`);
  }
  const windowTemps = temps.slice(startIdx, startIdx + NIGHT_HOURS);
  if (windowTemps.length < NIGHT_HOURS) {
    throw new Error(
      `Open-Meteo response has only ${windowTemps.length} of ${NIGHT_HOURS} hourly values for tonight.`,
    );
  }
  const hourlyOutdoorC = windowTemps.map((t, i) => {
    if (typeof t !== 'number' || !Number.isFinite(t)) {
      throw new Error(`Open-Meteo temperature at ${String(times[startIdx + i])} is missing or not a number.`);
    }
    return Math.round(t * 10) / 10;
  });
  return {
    source: 'Open-Meteo',
    fetchedAt: now.toISOString(),
    simulated: false,
    hourlyOutdoorC,
  };
}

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

/* ---------- 7-night outlook ---------- */
export interface OutlookNight {
  /** e.g. "Fri 19 Dec" */
  label: string;
  weather: NightWeather;
}

function nightLabelFromStartLocal(startLocal: string, addDays: number): string {
  const [y, m, d] = startLocal.slice(0, 10).split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d + addDays)).toLocaleDateString('en-IN', {
    weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC',
  });
}

/**
 * Map an Open-Meteo response to 7 consecutive nights (tonight + 6).
 * Pure; throws on any shape problem, same honesty rules as the single night.
 */
export function mapOpenMeteoToOutlook(payload: OpenMeteoResponse, now: Date = new Date()): OutlookNight[] {
  const times = payload?.hourly?.time;
  const temps = payload?.hourly?.temperature_2m;
  if (!Array.isArray(times) || !Array.isArray(temps)) {
    throw new Error('Open-Meteo outlook response is missing hourly arrays.');
  }
  const startLocal = nightWindowStartLocal(now);
  const startIdx = times.indexOf(startLocal);
  if (startIdx === -1) throw new Error(`Open-Meteo outlook lacks tonight's window (${startLocal} IST).`);
  const nights: OutlookNight[] = [];
  for (let n = 0; n < 7; n++) {
    const slice = temps.slice(startIdx + n * 24, startIdx + n * 24 + NIGHT_HOURS);
    if (slice.length < NIGHT_HOURS) throw new Error(`Open-Meteo outlook has only ${n} full nights.`);
    const hourlyOutdoorC = slice.map((t) => {
      if (typeof t !== 'number' || !Number.isFinite(t)) throw new Error('Open-Meteo outlook has a missing temperature.');
      return Math.round(t * 10) / 10;
    });
    nights.push({
      label: n === 0 ? `Aaj · ${nightLabelFromStartLocal(startLocal, 0)}` : nightLabelFromStartLocal(startLocal, n),
      weather: { source: 'Open-Meteo', fetchedAt: now.toISOString(), simulated: false, hourlyOutdoorC },
    });
  }
  return nights;
}

/** Fetch the real 7-night outlook. Throws on failure; caller labels the fallback. */
export async function fetchLiveOutlook(opts: FetchLiveWeatherOptions = {}): Promise<OutlookNight[]> {
  const now = opts.now ?? new Date();
  const fetchFn = opts.fetchFn ?? fetch;
  const params = new URLSearchParams({
    latitude: String(opts.latitude ?? DEMO_CITY.latitude),
    longitude: String(opts.longitude ?? DEMO_CITY.longitude),
    hourly: 'temperature_2m',
    timezone: 'Asia/Kolkata',
    past_days: '1',
    forecast_days: '9',
  });
  let res: Response;
  try {
    res = await fetchFn(`https://api.open-meteo.com/v1/forecast?${params.toString()}`, { signal: opts.signal });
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
