import { describe, expect, it } from 'vitest';
import demo from '../../contracts/demo-room.json';
import {
  calibrateFromFeedback, checkAdviceText, checkInterventionId, decideTonight,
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
    // Golden values for the demo fixture (regression lock).
    expect(r.minBedC).toBe(12.1);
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
