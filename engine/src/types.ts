export type Direction = 'N' | 'NE' | 'E' | 'SE' | 'S' | 'SW' | 'W' | 'NW';
export type DraughtLevel = 'low' | 'medium' | 'high';
export type BedPosition = 'near-window' | 'middle' | 'far-from-window';
export type HeaterType = 'none' | 'electric' | 'oil-radiator' | 'gas' | 'combustion';
export type RiskBand = 'green' | 'amber' | 'red';
export type MorningFeedback = 'theek-tha' | 'thand-lagi' | 'zyada-garam';

export interface RoomProfile {
  id: string;
  label: string;
  simulated?: boolean;
  city: string;
  parentName: string;
  language: 'hi' | 'en' | 'hinglish';
  roomLengthM: number;
  roomWidthM: number;
  ceilingHeightM: number;
  topFloor: boolean;
  insulation: 'poor' | 'average' | 'good';
  windowDirection: Direction;
  windowAreaM2: number;
  draught: DraughtLevel;
  bedPosition: BedPosition;
  heaterType: HeaterType;
  heaterPowerW: number;
  /** Hours (24h) the heater is on, e.g. [21,22] means 21:00-23:00. */
  heaterOnHours: number[];
  initialIndoorC: number;
  /** Learned correction to heat loss, 1 = uncalibrated. Updated by morning feedback. */
  calibrationFactor: number;
  calibrationNights: number;
  /** Optional coordinates for live weather (server-side nightly run and live mode). */
  latitude?: number;
  longitude?: number;
}

export interface NightWeather {
  source: string;
  fetchedAt: string;
  simulated?: boolean;
  /** A real past night replayed from the Open-Meteo archive (labelled RECORDED, reproducible). */
  recorded?: boolean;
  /** Outdoor temperature (°C) at each hour starting 18:00, 15 values to 08:00. */
  hourlyOutdoorC: number[];
}

export interface HourPoint {
  hour: number; // 18..23, 0..8
  label: string;
  outdoorC: number;
  roomC: number;
  bedC: number;
}

export interface SimulationResult {
  points: HourPoint[];
  minBedC: number;
  minBedHourLabel: string;
  hoursBelow16: number;
  hoursBelow13: number;
}

export interface EnsembleResult {
  runs: number;
  band: { label: string; hour: number; p10: number; p50: number; p90: number; outdoorC: number }[];
  minBed: { p10: number; p50: number; p90: number };
  risk: RiskBand;
  probabilityBelow13: number;
  probabilityBelow16: number;
}

export interface Intervention {
  id: string;
  titleEn: string;
  titleHi: string;
  detail: string;
  oneTimeCostInr: number;
  nightlyCostInr: number;
  effort: 'amma-alone' | 'family-help' | 'buy-something';
}

export interface RankedIntervention extends Intervention {
  improvementC: number;
  robustness: number; // fraction of paired ensemble runs improving min bed temp by >0.3C
  warmthPerRupee: number;
  score: number;
  newMinBedP50: number;
}

export interface Decision {
  risk: RiskBand;
  baseline: EnsembleResult;
  ranked: RankedIntervention[];
  chosen: RankedIntervention | null;
  chosenEnsemble: EnsembleResult | null;
  headlineEn: string;
  headlineHi: string;
  /** Non-empty when Khayal refuses to advise (stale forecast, wide disagreement). */
  withheld: string[] | null;
}
