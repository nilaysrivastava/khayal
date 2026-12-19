import { drawSamples, ensembleNight, simulateNight, type RoomModifiers } from './thermal.js';
import type {
  Decision, Intervention, NightWeather, RankedIntervention, RoomProfile,
} from './types.js';
import { checkEvidence } from './policy.js';

/**
 * The allowlist. Khayal may only ever recommend one of these.
 * Anything not in this catalogue cannot be suggested, however the agent phrases it.
 */
export const INTERVENTIONS: Intervention[] = [
  {
    id: 'seal-window-gap',
    titleEn: 'Seal the window gap tonight',
    titleHi: 'Aaj raat khidki ka gap band kar dein',
    detail: 'Foam tape or a rolled towel along the window frame where cold air slips in.',
    oneTimeCostInr: 150, nightlyCostInr: 0, effort: 'amma-alone',
  },
  {
    id: 'move-bed-from-window',
    titleEn: 'Move the bed away from the window',
    titleHi: 'Bistar khidki se door kar dein',
    detail: 'The coldest air pools beside the glass. Even a metre helps.',
    oneTimeCostInr: 0, nightlyCostInr: 0, effort: 'family-help',
  },
  {
    id: 'door-draught-strip',
    titleEn: 'Block the gap under the door',
    titleHi: 'Darwaze ke neeche ka gap band kar dein',
    detail: 'A draught strip or rolled blanket along the door bottom.',
    oneTimeCostInr: 100, nightlyCostInr: 0, effort: 'amma-alone',
  },
  {
    id: 'thick-curtain',
    titleEn: 'Hang a thick curtain over the window',
    titleHi: 'Khidki par mota parda laga dein',
    detail: 'A heavy curtain is a second skin against single glazing.',
    oneTimeCostInr: 400, nightlyCostInr: 0, effort: 'buy-something',
  },
  {
    id: 'heater-timer-early-morning',
    titleEn: 'Heater on a timer for the coldest hours',
    titleHi: 'Heater timer par, sabse thande samay ke liye',
    detail: 'Timer switch so the heater runs 2am-5am only. Never unattended all night; keep it away from bedding.',
    oneTimeCostInr: 350, nightlyCostInr: 45, effort: 'buy-something',
  },
  {
    id: 'extra-blanket-layer',
    titleEn: 'One more blanket layer on the bed',
    titleHi: 'Bistar par ek aur kambal ki parat',
    detail: 'Layers trap warm air better than one heavy razai alone.',
    oneTimeCostInr: 600, nightlyCostInr: 0, effort: 'buy-something',
  },
  {
    id: 'hot-water-bottle',
    titleEn: 'Hot-water bottle at the foot of the bed',
    titleHi: 'Pairon ke paas garam paani ki bottle',
    detail: 'Covered bottle, warm not boiling. Skip if sensation in feet is reduced (e.g. diabetic neuropathy).',
    oneTimeCostInr: 250, nightlyCostInr: 0, effort: 'amma-alone',
  },
];

export function applyIntervention(
  room: RoomProfile,
  id: string,
): { room: RoomProfile; modifiers: RoomModifiers } {
  switch (id) {
    case 'seal-window-gap':
      return { room, modifiers: { draughtScale: 0.42 } };
    case 'door-draught-strip':
      return { room, modifiers: { draughtScale: 0.72 } };
    case 'thick-curtain':
      return { room, modifiers: { draughtScale: 0.85, uaScale: 0.9 } };
    case 'move-bed-from-window':
      return { room: { ...room, bedPosition: 'far-from-window' }, modifiers: {} };
    case 'heater-timer-early-morning':
      return {
        room: {
          ...room,
          heaterType: room.heaterType === 'none' ? 'electric' : room.heaterType,
          heaterPowerW: room.heaterPowerW || 1000,
          heaterOnHours: [...new Set([...room.heaterOnHours, 2, 3, 4])],
        },
        modifiers: {},
      };
    case 'extra-blanket-layer':
      return { room, modifiers: { bedBonusC: 1.2 } };
    case 'hot-water-bottle':
      return { room, modifiers: { bedBonusC: 0.9, bedBonusDecayHours: 3.5 } };
    default:
      throw new Error(`Intervention not on allowlist: ${id}`);
  }
}

/** Cost attributed to tonight: one-time items spread over a 30-night winter. */
export function effectiveCostTonightInr(i: Intervention): number {
  return i.oneTimeCostInr / 30 + i.nightlyCostInr;
}

export function rankInterventions(
  room: RoomProfile,
  weather: NightWeather,
  runs = 80,
  seed = 42,
): RankedIntervention[] {
  const samples = drawSamples(runs, seed);
  const baselineMins = samples.map(
    (s) =>
      simulateNight(room, weather, {
        uaScale: s.uaScale, draughtScale: s.draughtScale,
        outdoorOffsetC: s.outdoorOffsetC, initialOffsetC: s.initialOffsetC,
      }).minBedC,
  );
  const baselineP50 = [...baselineMins].sort((a, b) => a - b)[Math.floor(runs / 2)];

  return INTERVENTIONS.map((intervention) => {
    const { room: modified, modifiers } = applyIntervention(room, intervention.id);
    const mins = samples.map(
      (s) =>
        simulateNight(modified, weather, {
          uaScale: s.uaScale * (modifiers.uaScale ?? 1),
          draughtScale: s.draughtScale * (modifiers.draughtScale ?? 1),
          outdoorOffsetC: s.outdoorOffsetC,
          initialOffsetC: s.initialOffsetC,
          bedBonusC: modifiers.bedBonusC,
          bedBonusDecayHours: modifiers.bedBonusDecayHours,
        }).minBedC,
    );
    const sorted = [...mins].sort((a, b) => a - b);
    const p50 = sorted[Math.floor(runs / 2)];
    const improvementC = Math.round((p50 - baselineP50) * 10) / 10;
    const robustness =
      mins.filter((m, i) => m - baselineMins[i] > 0.3).length / runs;
    const cost = effectiveCostTonightInr(intervention);
    const warmthPerRupee = improvementC / Math.max(cost, 1);
    // Score rewards real warmth and robustness; cost enters gently so a free
    // trivial gain does not always beat a large cheap one.
    const score = improvementC * robustness / Math.pow(cost + 8, 0.75);
    return {
      ...intervention,
      improvementC,
      robustness: Math.round(robustness * 100) / 100,
      warmthPerRupee: Math.round(warmthPerRupee * 1000) / 1000,
      score: Math.round(score * 1000) / 1000,
      newMinBedP50: Math.round(p50 * 10) / 10,
    };
  }).sort((a, b) => b.score - a.score);
}

export function decideTonight(
  room: RoomProfile,
  weather: NightWeather,
  opts: { now?: Date } = {},
): Decision {
  const baseline = ensembleNight(room, weather, { runs: 120 });
  const ranked = rankInterventions(room, weather);
  // Only a fix that helps in at least 80% of paired simulated nights may be chosen.
  const robust = ranked.filter((r) => r.robustness >= 0.8 && r.improvementC >= 0.4);
  const evidence = checkEvidence(weather, baseline.minBed, opts.now);
  const withheld = evidence.ok ? null : evidence.reasons;
  const chosen = withheld || baseline.risk === 'green' ? null : (robust[0] ?? null);

  let chosenEnsemble = null;
  if (chosen) {
    const { room: modified, modifiers } = applyIntervention(room, chosen.id);
    chosenEnsemble = ensembleNight(modified, weather, { runs: 120, ...modifiers });
  }

  const p50 = baseline.minBed.p50;
  let headlineEn: string;
  let headlineHi: string;
  if (withheld) {
    headlineEn = `Khayal will not guess tonight: ${withheld[0]} No advice is sent on weak evidence.`;
    headlineHi = `Aaj raat Khayal andaaza nahi lagayega — data kaafi taaza ya pakka nahi hai. Kamzor saboot par koi salah nahi.`;
  } else if (chosen) {
    headlineEn = `${room.parentName}'s room may reach ${p50}°C at the bed tonight. One thing helps most: ${chosen.titleEn.toLowerCase()} (+${chosen.improvementC}°C).`;
    headlineHi = `Aaj raat ${room.parentName} ke kamre mein bistar ke paas lagbhag ${p50}°C ho sakta hai. Sabse zyada fayda isse hoga: ${chosen.titleHi} (+${chosen.improvementC}°C).`;
  } else if (baseline.risk === 'green') {
    headlineEn = `${room.parentName}'s room should stay comfortable tonight (around ${p50}°C at the bed). No action needed.`;
    headlineHi = `Aaj raat kamra theek rehna chahiye (bistar ke paas lagbhag ${p50}°C). Kuch karne ki zaroorat nahi.`;
  } else {
    headlineEn = `${room.parentName}'s room may reach ${p50}°C at the bed tonight, and no allowlisted fix helps reliably. Please check on her directly.`;
    headlineHi = `Aaj raat bistar ke paas lagbhag ${p50}°C ho sakta hai, aur koi bhi chhota upaay pakka kaam nahi karta. Seedha haal poochh lijiye.`;
  }

  return { risk: baseline.risk, baseline, ranked, chosen, chosenEnsemble, headlineEn, headlineHi, withheld };
}
