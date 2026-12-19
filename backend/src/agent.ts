import {
  INTERVENTIONS, checkAdviceText, decideTonight,
  type Decision, type NightWeather, type RoomProfile,
} from '../../engine/src/index.js';

/**
 * Night Watch agent. Deterministic tools do physics and safety;
 * the LLM only words the explanation. Every explanation is verified
 * against tool outputs before it may be sent (JunkSnap's verifier pattern).
 * Bedrock sits behind LlmClient; locally a mock is used. No silent fallback:
 * the response says which path produced the message.
 */

export interface LlmClient {
  /** 'bedrock' for the real model; 'mock' for the local stand-in (labelled, never passed off as Bedrock). */
  readonly kind?: 'bedrock' | 'mock';
  complete(prompt: string): Promise<string>;
}

/** Local mock: echoes a plausible explanation built from the prompt facts. Labelled 'mock-llm'. */
export class MockLlm implements LlmClient {
  readonly kind = 'mock' as const;
  async complete(prompt: string): Promise<string> {
    const min = prompt.match(/minBedP50=([\d.]+)/)?.[1] ?? '?';
    const action = prompt.match(/action="([^"]+)"/)?.[1] ?? 'ek chhota sa kaam';
    return `Aaj raat bistar ke paas lagbhag ${min}°C ho sakta hai. Bas ek kaam kar dein: ${action}. Isse raat aaram se kategi.`;
  }
}

/**
 * Production client: Amazon Bedrock Nova Lite, in-Region in the project's
 * selected Region ap-southeast-2 (Sydney). Nova Lite is available in-Region
 * there, so the plain model ID is used, no APAC inference profile needed.
 * Polly Kajal (neural, hi-IN) is also supported in Sydney.
 * Real clients live in ./aws-clients.ts behind the LlmClient interface.
 */
export const AWS_REGION = 'ap-southeast-2';
export const BEDROCK_MODEL_ID = 'amazon.nova-lite-v1:0';
export const POLLY_VOICE = { voiceId: 'Kajal', engine: 'neural', languageCode: 'hi-IN', region: AWS_REGION } as const;

export const NIGHT_WATCH_TOOLS = [
  {
    name: 'get_weather',
    description: 'Hourly outdoor forecast for the room city tonight (Open-Meteo in production, fixture locally). Returns source and fetch time.',
    inputSchema: { type: 'object', properties: { city: { type: 'string' } }, required: ['city'] },
  },
  {
    name: 'simulate_night',
    description: 'Ensemble thermal simulation of the room tonight. Returns uncertainty band and minimum bed temperature.',
    inputSchema: { type: 'object', properties: { roomId: { type: 'string' } }, required: ['roomId'] },
  },
  {
    name: 'rank_interventions',
    description: 'Rank allowlisted interventions by warmth-per-rupee and robustness across the ensemble.',
    inputSchema: { type: 'object', properties: { roomId: { type: 'string' } }, required: ['roomId'] },
  },
  {
    name: 'explain_decision',
    description: 'Word the chosen decision for the parent in their language. Numbers must come from tool outputs.',
    inputSchema: { type: 'object', properties: { decisionId: { type: 'string' } }, required: ['decisionId'] },
  },
] as const;

export interface VerifierCheck { name: string; passed: boolean; detail: string }

export interface VerifiedMessage {
  text: string;
  /** Who produced the words that went out. Never silent: the UI shows this. */
  source: 'bedrock' | 'mock-llm' | 'template-fallback';
  verified: boolean;
  problems: string[];
  /** Every check the verifier ran on the model's draft (empty when no model was asked). */
  checks: VerifierCheck[];
  /** The model's rejected draft, kept for the audit panel when it failed verification. */
  rejectedDraft?: string;
}

/**
 * Words that identify each allowlisted action, in Hinglish and English.
 * The model must name the chosen action and must not name another one.
 */
export const ACTION_KEYWORDS: Record<string, string[]> = {
  'seal-window-gap': ['khidki', 'window'],
  'move-bed-from-window': ['khiska', 'move the bed', 'bed away', 'bistar khidki se door'],
  'door-draught-strip': ['darwaz', 'door'],
  'thick-curtain': ['parda', 'curtain'],
  'heater-timer-early-morning': ['timer'],
  'extra-blanket-layer': ['kambal', 'blanket'],
  'hot-water-bottle': ['bottle', 'botal'],
};

/** Numbers the model may use: only those the deterministic tools produced. */
export function allowedFacts(decision: Decision): { temps: number[]; rupees: number[] } {
  const { p10, p50, p90 } = decision.baseline.minBed;
  const temps = [p10, p50, p90];
  const rupees: number[] = [];
  if (decision.chosen) {
    temps.push(decision.chosen.improvementC, decision.chosen.newMinBedP50);
    rupees.push(decision.chosen.oneTimeCostInr, decision.chosen.nightlyCostInr);
  }
  return { temps, rupees };
}

/**
 * Verify an LLM explanation against the deterministic decision. Hard checks:
 *  1. banned advice (angithi, gas heater in a sealed room, heater all night);
 *  2. every °C number must be one the tools produced (±0.1);
 *  3. every ₹ amount must be the chosen fix's cost;
 *  4. it must name the chosen action and no other allowlisted action.
 * Returns problems (empty = pass) and the full check list for the audit panel.
 */
export function verifyExplanationDetailed(text: string, decision: Decision): { problems: string[]; checks: VerifierCheck[] } {
  const checks: VerifierCheck[] = [];
  const guard = checkAdviceText(text);
  checks.push({ name: 'No unsafe advice', passed: guard.allowed,
    detail: guard.allowed ? 'No angithi, sealed-room gas heater or all-night heater advice.' : guard.violations.join(' ') });

  const { temps, rupees } = allowedFacts(decision);
  const numbers = [...text.matchAll(/(-?\d+(?:\.\d+)?)\s*(?:°\s*C|degree|डिग्री)/gi)].map((m) => parseFloat(m[1]));
  const strayTemps = numbers.filter((n) => !temps.some((f) => Math.abs(f - n) <= 0.1));
  checks.push({ name: 'Every temperature matches the model', passed: strayTemps.length === 0,
    detail: strayTemps.length === 0
      ? `Used ${numbers.length ? numbers.map((n) => `${n}°C`).join(', ') : 'no temperatures'}; allowed: ${temps.join(', ')}.`
      : `Invented ${strayTemps.map((n) => `${n}°C`).join(', ')}, not in the tool outputs (${temps.join(', ')}).` });

  const amounts = [...text.matchAll(/(?:₹|rs\.?\s?|rupay?e?\s?)(\d+)/gi)].map((m) => parseFloat(m[1]));
  const strayRupees = amounts.filter((n) => !rupees.includes(n));
  checks.push({ name: 'Every price matches the cost of the fix', passed: strayRupees.length === 0,
    detail: strayRupees.length === 0 ? `Amounts used: ${amounts.length ? amounts.map((n) => `₹${n}`).join(', ') : 'none'}.`
      : `Invented ${strayRupees.map((n) => `₹${n}`).join(', ')}; allowed: ${rupees.map((n) => `₹${n}`).join(', ') || 'none'}.` });

  const lower = text.toLowerCase();
  if (decision.chosen) {
    const own = ACTION_KEYWORDS[decision.chosen.id] ?? [];
    const named = own.some((k) => lower.includes(k));
    checks.push({ name: "Names tonight's fix", passed: named,
      detail: named ? `Mentions "${decision.chosen.titleEn}".` : `Does not mention "${decision.chosen.titleEn}".` });
    const others = INTERVENTIONS.filter((i) => i.id !== decision.chosen!.id
      && (ACTION_KEYWORDS[i.id] ?? []).some((k) => lower.includes(k) && !own.includes(k)));
    checks.push({ name: 'Suggests no other fix', passed: others.length === 0,
      detail: others.length === 0 ? 'One action only.' : `Also suggests: ${others.map((o) => o.titleEn).join(', ')}.` });
  }
  const problems = checks.filter((c) => !c.passed).map((c) => `${c.name}: ${c.detail}`);
  return { problems, checks };
}

/** Back-compat: problems only. */
export function verifyExplanation(text: string, decision: Decision): string[] {
  return verifyExplanationDetailed(text, decision).problems;
}

export function templateMessage(room: RoomProfile, decision: Decision): string {
  if (decision.withheld?.length) {
    return `${room.parentName}, aaj raat Khayal ke paas pakki jaankari nahi hai, isliye koi salah nahi. Thand lage to family ko batayein. Khayal ki taraf se.`;
  }
  if (!decision.chosen) {
    return `${room.parentName}, aaj raat kamra theek rehna chahiye, bistar ke paas lagbhag ${decision.baseline.minBed.p50}°C. Aaram se soiye. Khayal ki taraf se.`;
  }
  return `${room.parentName}, aaj raat bistar ke paas lagbhag ${decision.baseline.minBed.p50}°C ho sakta hai. Bas ek kaam: ${decision.chosen.titleHi}. Isse lagbhag ${decision.chosen.improvementC}°C zyada garam rahega. Khayal ki taraf se.`;
}

export function buildPrompt(room: RoomProfile, decision: Decision): string {
  const { temps, rupees } = allowedFacts(decision);
  return [
    `Word one calm Hinglish voice message (2 short sentences, under 40 words) for ${room.parentName}, an elderly parent.`,
    `Facts from tools (use only these numbers): minBedP50=${decision.baseline.minBed.p50} action="${decision.chosen?.titleHi ?? 'koi kaam nahi'}" improvement=${decision.chosen?.improvementC ?? 0}`,
    `Allowed temperatures: ${temps.join(', ')}. Allowed rupee amounts: ${rupees.join(', ') || 'none'}.`,
    'Name exactly this one action and no other. No medical claims. No heater-all-night, angithi or gas-heater advice.',
  ].join('\n');
}

export async function runNightWatch(
  room: RoomProfile,
  weather: NightWeather,
  llm: LlmClient | null,
  opts: { now?: Date } = {},
): Promise<{ decision: Decision; message: VerifiedMessage }> {
  const decision = decideTonight(room, weather, opts);
  const fallback = (problems: string[], checks: VerifierCheck[] = [], rejectedDraft?: string) => ({
    decision,
    message: {
      text: templateMessage(room, decision), source: 'template-fallback' as const, verified: true,
      problems, checks, ...(rejectedDraft ? { rejectedDraft } : {}),
    },
  });
  // Nothing for the model to word when Khayal withholds or stays quiet.
  if (decision.withheld?.length) return fallback(['Advice withheld (weak evidence); fixed wording used, no model call.']);
  if (!llm) return fallback(['LLM unavailable; template used and labelled.']);
  try {
    const text = (await llm.complete(buildPrompt(room, decision))).trim();
    const { problems, checks } = verifyExplanationDetailed(text, decision);
    if (problems.length === 0) {
      return { decision, message: { text, source: llm.kind === 'mock' ? 'mock-llm' : 'bedrock', verified: true, problems: [], checks } };
    }
    return fallback(problems, checks, text);
  } catch (err) {
    return fallback([`LLM error: ${err instanceof Error ? err.message : String(err)}; template used and labelled.`]);
  }
}
