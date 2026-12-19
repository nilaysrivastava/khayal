import { describe, expect, it } from 'vitest';
import demo from '../../contracts/demo-room.json';
import {
  CONTRACT_APPROVALS_NEEDED, calibrateFromFeedback, calibrateFromMeasurement, checkAdviceText,
  checkEvidence, coordsForRoom, planContact, checkInterventionId, decideTonight,
  ensembleNight, rankInterventions, simulateNight, solarGainW,
  type NightWeather, type RoomProfile,
} from '../src/index.js';

const room = demo.room as RoomProfile;
const weather = demo.weather as NightWeather;

describe('thermal model', () => {
  it('golden: demo room cools through the night to a cold minimum', () => {
    const r = simulateNight(room, weather);
    expect(r.points).toHaveLength(15);
    expect(r.points[0].label).toBe('6pm');
    expect(r.points[14].label).toBe('8am');
    // Golden values for the recorded night, Lucknow 19 Dec 2025 (regression lock).
    expect(r.minBedC).toBe(12.2);
    expect(r.points[14].bedC).toBeLessThan(r.points[0].bedC);
  });

  it('heater warms the room versus no heater', () => {
    const heated = simulateNight(room, weather);
    const unheated = simulateNight({ ...room, heaterOnHours: [] }, weather);
    expect(heated.minBedC).toBeGreaterThan(unheated.minBedC);
  });

  it('south window gains more winter sun than north at midday', () => {
    expect(solarGainW('S', 2, 12.5)).toBeGreaterThan(solarGainW('N', 2, 12.5) * 3);
    expect(solarGainW('S', 2, 2)).toBeLessThan(1); // no sun at 2am
  });

  it('bed near window is colder than bed far from window', () => {
    const near = simulateNight({ ...room, bedPosition: 'near-window' }, weather);
    const far = simulateNight({ ...room, bedPosition: 'far-from-window' }, weather);
    expect(far.minBedC).toBeGreaterThan(near.minBedC + 1);
  });
});

describe('ensemble', () => {
  it('band reports the real outdoor forecast, not a perturbed sample', () => {
    const e = ensembleNight(room, weather, { runs: 40 });
    expect(e.band.map((b) => b.outdoorC)).toEqual(weather.hourlyOutdoorC);
  });

  it('band is ordered and reproducible with the same seed', () => {
    const a = ensembleNight(room, weather, { runs: 80, seed: 7 });
    const b = ensembleNight(room, weather, { runs: 80, seed: 7 });
    expect(a).toEqual(b);
    for (const p of a.band) {
      expect(p.p10).toBeLessThanOrEqual(p.p50);
      expect(p.p50).toBeLessThanOrEqual(p.p90);
    }
    expect(['green', 'amber', 'red']).toContain(a.risk);
  });
});

describe('interventions and decision', () => {
  it('sealing the window gap improves the minimum and is robust', () => {
    const ranked = rankInterventions(room, weather);
    const seal = ranked.find((r) => r.id === 'seal-window-gap')!;
    expect(seal.improvementC).toBeGreaterThan(0.3);
    expect(seal.robustness).toBeGreaterThan(0.8);
  });

  it('decideTonight picks one allowlisted action with a dry-run ensemble', () => {
    const d = decideTonight(room, weather);
    expect(d.chosen).not.toBeNull();
    expect(checkInterventionId(d.chosen!.id).allowed).toBe(true);
    expect(d.chosenEnsemble!.minBed.p50).toBeGreaterThan(d.baseline.minBed.p50);
    expect(d.headlineHi).toContain('°C');
  });
});

describe('guardrail', () => {
  it('bans angithi and unattended-heater advice', () => {
    expect(checkAdviceText('Kamre mein angithi jala lo').allowed).toBe(false);
    expect(checkAdviceText('Keep the heater on all night unattended').allowed).toBe(false);
    expect(checkAdviceText('Seal the window gap with foam tape').allowed).toBe(true);
  });
  it('rejects interventions not on the allowlist', () => {
    expect(checkInterventionId('buy-a-bigger-heater').allowed).toBe(false);
  });
});

describe('calibration', () => {
  it('thand-lagi increases heat-loss factor, zyada-garam decreases it, bounded', () => {
    const cold = calibrateFromFeedback(room, 'thand-lagi', 12);
    expect(cold.room.calibrationFactor).toBeGreaterThan(1);
    const warm = calibrateFromFeedback(room, 'zyada-garam', 12);
    expect(warm.room.calibrationFactor).toBeLessThan(1);
    let r = room;
    for (let i = 0; i < 60; i++) r = calibrateFromFeedback(r, 'thand-lagi', 12).room;
    expect(r.calibrationFactor).toBeLessThanOrEqual(1.5);
  });
});

describe('recorded demo night (real Open-Meteo archive, Lucknow 19 Dec 2025)', () => {
  it('is labelled RECORDED, not simulated, and gives the RED one-fix story', () => {
    expect(weather.recorded).toBe(true);
    expect(weather.simulated).toBe(false);
    expect(weather.source).toMatch(/RECORDED/);
    const d = decideTonight(room, weather);
    expect(d.risk).toBe('red');
    expect(d.withheld).toBeNull();
    expect(d.chosen?.id).toBe('seal-window-gap');
    expect(d.chosen?.oneTimeCostInr).toBe(150);
    expect(d.baseline.minBed.p50).toBe(12.2);
  });
  it('every night of the recorded week has 15 real hourly values', () => {
    const week = (demo as unknown as { recordedWeek: { nights: { hourlyOutdoorC: number[] }[] } }).recordedWeek;
    expect(week.nights).toHaveLength(7);
    for (const n of week.nights) expect(n.hourlyOutdoorC).toHaveLength(15);
  });
});

describe('evidence thresholds (withhold, never guess)', () => {
  const now = new Date('2026-12-19T13:00:00Z');
  const live = { source: 'Open-Meteo', simulated: false, hourlyOutdoorC: weather.hourlyOutdoorC };
  it('a fresh live forecast is accepted', () => {
    expect(checkEvidence({ ...live, fetchedAt: '2026-12-19T12:00:00Z' }, { p10: 10, p90: 13 }, now).ok).toBe(true);
  });
  it('a stale live forecast is refused, and the decision withholds advice', () => {
    const stale = { ...live, fetchedAt: '2026-12-18T00:00:00Z' };
    expect(checkEvidence(stale, { p10: 10, p90: 13 }, now).ok).toBe(false);
    const d = decideTonight(room, stale, { now });
    expect(d.withheld?.[0]).toMatch(/hours old/);
    expect(d.chosen).toBeNull();
    expect(d.headlineEn).toMatch(/No advice tonight/);
  });
  it('a wide ensemble disagreement is refused', () => {
    expect(checkEvidence(weather, { p10: 6, p90: 14 }, now).reasons[0]).toMatch(/disagree/);
  });
  it('recorded and simulated nights are not age-checked (reproducible, labelled)', () => {
    expect(checkEvidence(weather, { p10: 10, p90: 13 }, now).ok).toBe(true);
  });
});

describe('contact policy: quiet unless red, consent first, Khayal Contract', () => {
  const red = decideTonight(room, weather);
  it('green is silent and amber is app-only, nobody is messaged', () => {
    expect(planContact({ risk: 'green', chosen: null }, { ammaOptedIn: true }).disturbs).toEqual([]);
    const amber = planContact({ risk: 'amber', chosen: red.chosen }, { ammaOptedIn: true });
    expect(amber.channel).toBe('app-only');
    expect(amber.disturbs).toEqual([]);
  });
  it('without Amma\'s opt-in, Amma is never contacted', () => {
    const p = planContact(red, { ammaOptedIn: false });
    expect(p.channel).toBe('family-only');
    expect(p.disturbs).not.toContain('amma');
  });
  it('family approves first; after repeated approvals Amma hears it directly and family is not woken', () => {
    expect(planContact(red, { ammaOptedIn: true }).channel).toBe('family-first');
    const contract = { ammaOptedIn: true, approvalsByFix: { 'seal-window-gap': CONTRACT_APPROVALS_NEEDED } };
    const p = planContact(red, contract);
    expect(p.channel).toBe('amma-direct');
    expect(p.viaContract).toBe(true);
    expect(p.disturbs).toEqual(['amma']);
  });
  it('withheld nights message nobody', () => {
    expect(planContact({ ...red, withheld: ['stale'] }, { ammaOptedIn: true }).disturbs).toEqual([]);
  });
});

describe('measured calibration (thermometer at dawn)', () => {
  it('colder than predicted raises heat loss; warmer lowers it; bounded', () => {
    const cold = calibrateFromMeasurement(room, 10.5, 12.2);
    expect(cold.accepted).toBe(true);
    expect(cold.errorC).toBe(-1.7);
    expect(cold.room.calibrationFactor).toBeGreaterThan(1);
    expect(calibrateFromMeasurement(room, 14, 12.2).room.calibrationFactor).toBeLessThan(1);
    let r = room;
    for (let i = 0; i < 80; i++) r = calibrateFromMeasurement(r, 2, 12).room;
    expect(r.calibrationFactor).toBeLessThanOrEqual(1.5);
  });
  it('implausible readings are refused, not used', () => {
    const bad = calibrateFromMeasurement(room, 80, 12);
    expect(bad.accepted).toBe(false);
    expect(bad.room).toBe(room);
  });
  it('measured calibration pulls the model toward the thermometer', () => {
    const before = decideTonight(room, weather).baseline.minBed.p50;
    const after = decideTonight(calibrateFromMeasurement(room, 10.5, before).room, weather).baseline.minBed.p50;
    expect(after).toBeLessThan(before);
  });
});

describe('cities', () => {
  it('resolves coordinates from the room, else the city table, else null', () => {
    expect(coordsForRoom({ city: 'Patna' })?.latitude).toBeCloseTo(25.59);
    expect(coordsForRoom({ city: 'X', latitude: 1, longitude: 2 })?.longitude).toBe(2);
    expect(coordsForRoom({ city: 'Atlantis' })).toBeNull();
  });
});
