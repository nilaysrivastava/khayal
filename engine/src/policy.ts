import type { Decision, NightWeather, RiskBand } from './types.js';

/**
 * Contact policy and evidence thresholds. Deterministic, tested, never the
 * model's call. Patterns: Vayu ("says when not to trust itself"), JunkSnap
 * (withhold below evidence), Beacon (the second time, you are not woken).
 */

/** A live forecast older than this gives no advice (Vayu's six-hour rule, relaxed for a nightly run). */
export const MAX_FORECAST_AGE_HOURS = 12;
/** If the ensemble cannot agree within this spread (p90 - p10 of the night's minimum), Khayal withholds. */
export const MAX_BAND_WIDTH_C = 6;
/** Family approvals of the same fix after which Khayal may remind Amma directly (Khayal Contract). */
export const CONTRACT_APPROVALS_NEEDED = 2;

export interface EvidenceCheck { ok: boolean; reasons: string[] }

/**
 * Is there enough evidence to advise tonight? Simulated and recorded nights
 * are labelled and reproducible, so age does not apply to them; a live
 * forecast must be fresh and the ensemble must roughly agree.
 */
export function checkEvidence(
  weather: NightWeather,
  minBed: { p10: number; p90: number },
  now: Date = new Date(),
): EvidenceCheck {
  const reasons: string[] = [];
  if (!weather.simulated && !weather.recorded) {
    const fetched = Date.parse(weather.fetchedAt);
    if (!Number.isFinite(fetched)) {
      reasons.push('The forecast has no valid fetch time, so its age is unknown.');
    } else {
      const ageH = (now.getTime() - fetched) / 3_600_000;
      if (ageH > MAX_FORECAST_AGE_HOURS) {
        reasons.push(`The forecast is ${Math.round(ageH)} hours old (limit ${MAX_FORECAST_AGE_HOURS}h).`);
      }
    }
  }
  if (weather.hourlyOutdoorC.length !== 15 || weather.hourlyOutdoorC.some((t) => !Number.isFinite(t))) {
    reasons.push('The night window is incomplete.');
  }
  const spread = minBed.p90 - minBed.p10;
  if (spread > MAX_BAND_WIDTH_C) {
    reasons.push(`The simulated nights disagree by ${spread.toFixed(1)}°C — too wide to advise.`);
  }
  return { ok: reasons.length === 0, reasons };
}

export interface ContractInput {
  /** Amma has said yes to voice messages. Without it, Amma is never contacted. */
  ammaOptedIn: boolean;
  /** How many times the family has approved each fix, by intervention id. */
  approvalsByFix?: Record<string, number>;
}

export type Channel = 'silent' | 'app-only' | 'family-first' | 'amma-direct' | 'family-only';

export interface ContactPlan {
  channel: Channel;
  /** Will anyone's phone make a sound tonight because of this decision? */
  disturbs: Array<'amma' | 'family'>;
  /** Plain-language reason, shown in the UI and logged. */
  reason: string;
  viaContract: boolean;
}

/**
 * Who hears about tonight, and how. One decision a night, quiet unless red.
 *   green  -> silent: nobody is messaged.
 *   amber  -> app-only: the tip waits in the family app; nobody is messaged.
 *   red    -> Amma not opted in: family only (Amma is never contacted without consent).
 *             same fix approved >= 2 times: Amma directly, family not woken (Khayal Contract).
 *             otherwise: family approves first, then Amma hears it.
 *   withheld (not enough evidence) -> app-only, with the reason.
 */
export function planContact(
  decision: Pick<Decision, 'risk' | 'chosen'> & { withheld?: string[] | null },
  contract: ContractInput,
): ContactPlan {
  if (decision.withheld?.length) {
    return { channel: 'app-only', disturbs: [], viaContract: false,
      reason: 'Not enough fresh evidence tonight — Khayal shows its reasons in the app and messages nobody.' };
  }
  const risk: RiskBand = decision.risk;
  if (risk === 'green' || !decision.chosen) {
    return { channel: 'silent', disturbs: [], viaContract: false, reason: 'Green night: Khayal stays quiet. That is the point.' };
  }
  if (risk === 'amber') {
    return { channel: 'app-only', disturbs: [], viaContract: false,
      reason: 'Amber night: the tip waits in the family app. Nobody is messaged unless it turns red.' };
  }
  if (!contract.ammaOptedIn) {
    return { channel: 'family-only', disturbs: ['family'], viaContract: false,
      reason: 'Red night, but Amma has not opted in to voice messages — only the family is told.' };
  }
  const approvals = contract.approvalsByFix?.[decision.chosen.id] ?? 0;
  if (approvals >= CONTRACT_APPROVALS_NEEDED) {
    return { channel: 'amma-direct', disturbs: ['amma'], viaContract: true,
      reason: `Red night. The family has approved "${decision.chosen.titleEn.toLowerCase()}" ${approvals} times, so under the Khayal Contract Amma hears it directly — the family is not woken.` };
  }
  return { channel: 'family-first', disturbs: ['family', 'amma'], viaContract: false,
    reason: `Red night. The family approves first (${approvals}/${CONTRACT_APPROVALS_NEEDED} approvals of this fix so far), then Amma hears one voice message.` };
}
