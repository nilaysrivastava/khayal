import { INTERVENTIONS } from './interventions.js';
import type { RoomProfile } from './types.js';

/**
 * Deterministic guardrail. Policy lives in code, never in the model.
 * (Suraksha's rule: "The model never invents policy; code does.")
 * Cedar was cut for today; this module is the same idea, honestly labelled.
 */

export const BANNED_ADVICE: { pattern: RegExp; reason: string }[] = [
  { pattern: /angithi|angeethi|charcoal|coal fire|sigri/i, reason: 'Open combustion indoors risks carbon-monoxide poisoning.' },
  { pattern: /gas heater.*(sealed|closed room|band kamra)/i, reason: 'Gas heaters in sealed rooms risk carbon-monoxide poisoning.' },
  { pattern: /heater.*(all night|poori raat|unattended)/i, reason: 'Heaters must not run unattended all night (fire risk). Use a timer for the coldest hours.' },
  { pattern: /kerosene|mitti ka tel/i, reason: 'Kerosene heaters indoors risk fumes and fire.' },
];

export interface GuardrailResult {
  allowed: boolean;
  violations: string[];
  warnings: string[];
}

export function checkAdviceText(text: string): GuardrailResult {
  const violations = BANNED_ADVICE.filter((b) => b.pattern.test(text)).map((b) => b.reason);
  return { allowed: violations.length === 0, violations, warnings: [] };
}

export function checkInterventionId(id: string): GuardrailResult {
  const allowed = INTERVENTIONS.some((i) => i.id === id);
  return {
    allowed,
    violations: allowed ? [] : [`"${id}" is not on the allowlist of interventions.`],
    warnings: [],
  };
}

export function profileWarnings(room: RoomProfile): string[] {
  const warnings: string[] = [];
  if (room.heaterType === 'combustion' || room.heaterType === 'gas') {
    warnings.push(
      'This room uses a combustion/gas heater. Never sleep with it on in a closed room — carbon monoxide is colourless and odourless. Ventilate, and consider an electric alternative.',
    );
  }
  if (room.heaterPowerW > 2000) {
    warnings.push('Heater above 2000W: check wiring and keep it well away from bedding and curtains.');
  }
  return warnings;
}

export interface ContactPolicy {
  quietHoursStart: number; // e.g. 22
  quietHoursEnd: number; // e.g. 7
  decisionsSentTonight: number;
  parentConsentToFamilyAlerts: boolean;
}

/** One decision a night maximum; quiet unless red. */
export function canSendDecision(
  policy: ContactPolicy,
  risk: 'green' | 'amber' | 'red',
  hour: number,
): GuardrailResult {
  const violations: string[] = [];
  if (policy.decisionsSentTonight >= 1 && risk !== 'red') {
    violations.push('Already sent one decision tonight; Khayal stays quiet unless risk turns red.');
  }
  const inQuiet =
    policy.quietHoursStart > policy.quietHoursEnd
      ? hour >= policy.quietHoursStart || hour < policy.quietHoursEnd
      : hour >= policy.quietHoursStart && hour < policy.quietHoursEnd;
  if (inQuiet && risk !== 'red') {
    violations.push('Quiet hours: only a red-risk night may disturb the family.');
  }
  if (!policy.parentConsentToFamilyAlerts) {
    violations.push('Parent has not consented to family alerts; message the parent only.');
  }
  return { allowed: violations.length === 0, violations, warnings: [] };
}
