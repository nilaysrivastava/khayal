import type {
  Direction, EnsembleResult, HourPoint, NightWeather, RiskBand, RoomProfile, SimulationResult,
} from './types.js';

/**
 * Pure thermal engine for Khayal. Zero cloud imports, zero dependencies.
 *
 * Model: lumped-capacitance room.
 *   C * dT/dt = Q_heater + Q_solar + Q_occupant - UA*(T_in - T_out) - draughtLoss
 * Bed-zone temperature = room temperature - a gradient that depends on how
 * close the bed is to the window and how draughty the room is.
 * This is a planning estimate, not a thermometer. See README "Honesty".
 */

export const NIGHT_START_HOUR = 18;
export const NIGHT_HOURS = 15; // 18:00 .. 08:00 inclusive

export function hourLabel(hour: number): string {
  const h = ((hour % 24) + 24) % 24;
  if (h === 0) return '12am';
  if (h < 12) return `${h}am`;
  if (h === 12) return '12pm';
  return `${h - 12}pm`;
}

const SOLAR_PEAK: Record<Direction, { hour: number; wPerM2: number }> = {
  // Northern-hemisphere winter: south-facing glass gains most, midday.
  S: { hour: 12.5, wPerM2: 260 },
  SE: { hour: 10.5, wPerM2: 210 },
  SW: { hour: 14.5, wPerM2: 210 },
  E: { hour: 9, wPerM2: 160 },
  W: { hour: 16, wPerM2: 150 },
  NE: { hour: 8, wPerM2: 70 },
  NW: { hour: 17, wPerM2: 60 },
  N: { hour: 12.5, wPerM2: 35 },
};

/** Solar heat gain (W) through the window at a given hour of day. */
export function solarGainW(direction: Direction, windowAreaM2: number, hour: number): number {
  const peak = SOLAR_PEAK[direction];
  const sigma = 2.2; // hours
  const shape = Math.exp(-((hour - peak.hour) ** 2) / (2 * sigma * sigma));
  const glazingTransmittance = 0.55;
  return peak.wPerM2 * windowAreaM2 * glazingTransmittance * shape;
}

const DRAUGHT_ACH = { low: 0.5, medium: 1.2, high: 2.6 } as const;
const INSULATION_FACTOR = { poor: 1.35, average: 1.0, good: 0.72 } as const;
const BED_GRADIENT_C = { 'near-window': 1.9, middle: 0.55, 'far-from-window': 0.25 } as const;

export interface RoomModifiers {
  uaScale?: number;
  draughtScale?: number;
  bedBonusC?: number; // e.g. extra blanket: perceived warmth at the bed, not room air
  bedBonusDecayHours?: number; // hot-water bottle: bonus decays over the night
}

export function roomVolumeM3(room: RoomProfile): number {
  return room.roomLengthM * room.roomWidthM * room.ceilingHeightM;
}

/** Overall heat-loss coefficient UA (W/K), fabric + window + roof. */
export function heatLossCoefficientWPerK(room: RoomProfile): number {
  const floorArea = room.roomLengthM * room.roomWidthM;
  const wallArea = 2 * (room.roomLengthM + room.roomWidthM) * room.ceilingHeightM - room.windowAreaM2;
  const wallU = 1.9; // uninsulated brick, W/m2K
  const windowU = 5.0; // single glazing
  const roofU = room.topFloor ? 1.6 : 0.35; // room above buffers a non-top floor
  const ua = wallArea * wallU + room.windowAreaM2 * windowU + floorArea * roofU;
  // Only part of the envelope faces outside / unheated space in a typical flat.
  const exposedFraction = 0.32;
  return ua * exposedFraction * INSULATION_FACTOR[room.insulation] * room.calibrationFactor;
}

export function draughtLossWPerK(room: RoomProfile): number {
  // 0.33 Wh/m3K is the volumetric heat capacity of air.
  return DRAUGHT_ACH[room.draught] * roomVolumeM3(room) * 0.33;
}

export interface SimulateOptions extends RoomModifiers {
  outdoorOffsetC?: number;
  initialOffsetC?: number;
}

export function simulateNight(
  room: RoomProfile,
  weather: NightWeather,
  opts: SimulateOptions = {},
): SimulationResult {
  const volume = roomVolumeM3(room);
  // Effective thermal capacitance: air + furniture + inner wall layers.
  const capacitanceJK = volume * 1200 * 42;
  const ua = heatLossCoefficientWPerK(room) * (opts.uaScale ?? 1);
  const draught = draughtLossWPerK(room) * (opts.draughtScale ?? 1);
  const bedGradient =
    BED_GRADIENT_C[room.bedPosition] * (room.draught === 'high' ? 1.25 : room.draught === 'low' ? 0.8 : 1);

  let tIn = room.initialIndoorC + (opts.initialOffsetC ?? 0);
  const points: HourPoint[] = [];
  const dtH = 0.25;

  for (let i = 0; i < NIGHT_HOURS; i++) {
    const hour = (NIGHT_START_HOUR + i) % 24;
    const outdoor = weather.hourlyOutdoorC[i] + (opts.outdoorOffsetC ?? 0);
    const bedBonus =
      (opts.bedBonusC ?? 0) *
      (opts.bedBonusDecayHours ? Math.exp(-i / opts.bedBonusDecayHours) : 1);
    points.push({
      hour,
      label: hourLabel(hour),
      outdoorC: round1(outdoor),
      roomC: round1(tIn),
      bedC: round1(tIn - bedGradient + bedBonus),
    });
    if (i === NIGHT_HOURS - 1) break;

    // Integrate to the next hour in 15-minute steps, interpolating outdoors.
    for (let s = 0; s < 1 / dtH; s++) {
      const frac = i + s * dtH;
      const outNow =
        weather.hourlyOutdoorC[i] +
        (weather.hourlyOutdoorC[i + 1] - weather.hourlyOutdoorC[i]) * (s * dtH) +
        (opts.outdoorOffsetC ?? 0);
      const hourNow = (NIGHT_START_HOUR + frac) % 24;
      const heaterW = room.heaterOnHours.includes(Math.floor(hourNow))
        ? room.heaterPowerW * 0.95
        : 0;
      const solarW = solarGainW(room.windowDirection, room.windowAreaM2, hourNow);
      const occupantW = 70;
      const lossW = (ua + draught) * (tIn - outNow);
      tIn += ((heaterW + solarW + occupantW - lossW) / capacitanceJK) * dtH * 3600;
    }
  }

  const minPoint = points.reduce((a, b) => (b.bedC < a.bedC ? b : a), points[0]);
  return {
    points,
    minBedC: minPoint.bedC,
    minBedHourLabel: minPoint.label,
    hoursBelow16: points.filter((p) => p.bedC < 16).length,
    hoursBelow13: points.filter((p) => p.bedC < 13).length,
  };
}

/** Deterministic seeded RNG so ensembles are reproducible in tests and demo. */
export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function gaussian(rng: () => number): number {
  // Box-Muller
  const u = Math.max(rng(), 1e-9);
  const v = rng();
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
}

export interface EnsembleSample {
  uaScale: number;
  draughtScale: number;
  outdoorOffsetC: number;
  initialOffsetC: number;
}

export function drawSamples(runs: number, seed = 42): EnsembleSample[] {
  const rng = mulberry32(seed);
  return Array.from({ length: runs }, () => ({
    uaScale: Math.exp(gaussian(rng) * 0.16),
    draughtScale: Math.exp(gaussian(rng) * 0.3),
    outdoorOffsetC: gaussian(rng) * 1.1,
    initialOffsetC: gaussian(rng) * 0.7,
  }));
}

function percentile(sorted: number[], p: number): number {
  const idx = Math.min(sorted.length - 1, Math.max(0, Math.floor(p * sorted.length)));
  return sorted[idx];
}

export function riskBand(minBedP50: number): RiskBand {
  if (minBedP50 >= 16) return 'green';
  if (minBedP50 >= 13) return 'amber';
  return 'red';
}

export function ensembleNight(
  room: RoomProfile,
  weather: NightWeather,
  opts: RoomModifiers & { runs?: number; seed?: number; samples?: EnsembleSample[] } = {},
): EnsembleResult {
  const samples = opts.samples ?? drawSamples(opts.runs ?? 120, opts.seed ?? 42);
  const results = samples.map((s) =>
    simulateNight(room, weather, {
      uaScale: s.uaScale * (opts.uaScale ?? 1),
      draughtScale: s.draughtScale * (opts.draughtScale ?? 1),
      outdoorOffsetC: s.outdoorOffsetC,
      initialOffsetC: s.initialOffsetC,
      bedBonusC: opts.bedBonusC,
      bedBonusDecayHours: opts.bedBonusDecayHours,
    }),
  );
  const band = results[0].points.map((_, i) => {
    const beds = results.map((r) => r.points[i].bedC).sort((a, b) => a - b);
    return {
      label: results[0].points[i].label,
      hour: results[0].points[i].hour,
      p10: round1(percentile(beds, 0.1)),
      p50: round1(percentile(beds, 0.5)),
      p90: round1(percentile(beds, 0.9)),
      // The forecast itself, not one perturbed ensemble member's version of it.
      outdoorC: round1(weather.hourlyOutdoorC[i]),
    };
  });
  const mins = results.map((r) => r.minBedC).sort((a, b) => a - b);
  const minBed = {
    p10: round1(percentile(mins, 0.1)),
    p50: round1(percentile(mins, 0.5)),
    p90: round1(percentile(mins, 0.9)),
  };
  return {
    runs: samples.length,
    band,
    minBed,
    risk: riskBand(minBed.p50),
    probabilityBelow13: round2(mins.filter((m) => m < 13).length / mins.length),
    probabilityBelow16: round2(mins.filter((m) => m < 16).length / mins.length),
  };
}

export function round1(n: number): number {
  return Math.round(n * 10) / 10;
}
export function round2(n: number): number {
  return Math.round(n * 100) / 100;
}
