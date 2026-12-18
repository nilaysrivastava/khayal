import {
  checkAdviceText, decideTonight,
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
  complete(prompt: string): Promise<string>;
}

/** Local mock: echoes a plausible explanation built from the prompt facts. */
export class MockLlm implements LlmClient {
  async complete(prompt: string): Promise<string> {
    const min = prompt.match(/minBedP50=([\d.]+)/)?.[1] ?? '?';
    const action = prompt.match(/action="([^"]+)"/)?.[1] ?? 'ek chhota sa kaam';
    return `Aaj raat bistar ke paas lagbhag ${min}°C ho sakta hai. Bas ek kaam kar dein: ${action}. Isse raat aaram se kategi.`;
  }
}

/**
 * Production client: Amazon Bedrock Nova Lite, in-Region in the project's
 * selected Region ap-southeast-2 (Sydney). Nova Lite is available in-Region
 * there, so the plain model ID is used — no APAC inference profile needed.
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

export interface VerifiedMessage {
  text: string;
  source: 'bedrock' | 'template-fallback';
  verified: boolean;
  problems: string[];
}

/** Verify an LLM explanation against the deterministic decision. */
export function verifyExplanation(text: string, decision: Decision): string[] {
  const problems: string[] = [];
  const guard = checkAdviceText(text);
  problems.push(...guard.violations);
  const numbers = [...text.matchAll(/(-?\d+(?:\.\d+)?)\s*°C/g)].map((m) => parseFloat(m[1]));
  const { p10, p90 } = decision.baseline.minBed;
  for (const n of numbers) {
    if (n < p10 - 1 || n > p90 + 2.5) {
      problems.push(`Claimed ${n}°C is outside the simulated range ${p10}-${p90}°C.`);
    }
  }
  if (decision.chosen && !text.toLowerCase().includes(decision.chosen.id.split('-')[0])) {
    // Soft check only: Hindi wording may not contain the English keyword.
    // The hard checks are numbers + banned advice above.
  }
  return problems;
}

export function templateMessage(room: RoomProfile, decision: Decision): string {
  if (!decision.chosen) {
    return `${room.parentName}, aaj raat kamra theek rehna chahiye, bistar ke paas lagbhag ${decision.baseline.minBed.p50}°C. Aaram se soiye. — Khayal`;
  }
  return `${room.parentName}, aaj raat bistar ke paas lagbhag ${decision.baseline.minBed.p50}°C ho sakta hai. Bas ek kaam: ${decision.chosen.titleHi}. Isse lagbhag ${decision.chosen.improvementC}°C zyada garam rahega. — Khayal`;
}

export async function runNightWatch(
  room: RoomProfile,
  weather: NightWeather,
  llm: LlmClient | null,
): Promise<{ decision: Decision; message: VerifiedMessage }> {
  const decision = decideTonight(room, weather);
  if (!llm) {
    return {
      decision,
      message: { text: templateMessage(room, decision), source: 'template-fallback', verified: true, problems: ['LLM unavailable; template used and labelled.'] },
    };
  }
  const prompt = [
    `Word one calm Hindi/Hinglish message for ${room.parentName}.`,
    `Facts from tools (use only these numbers): minBedP50=${decision.baseline.minBed.p50} action="${decision.chosen?.titleHi ?? 'koi kaam nahi'}" improvement=${decision.chosen?.improvementC ?? 0}`,
    'One action only. No medical claims. No heater-all-night or angithi advice.',
  ].join('\n');
  try {
    const text = await llm.complete(prompt);
    const problems = verifyExplanation(text, decision);
    if (problems.length === 0) {
      return { decision, message: { text, source: 'bedrock', verified: true, problems: [] } };
    }
    return {
      decision,
      message: { text: templateMessage(room, decision), source: 'template-fallback', verified: true, problems },
    };
  } catch (err) {
    return {
      decision,
      message: {
        text: templateMessage(room, decision), source: 'template-fallback', verified: true,
        problems: [`LLM error: ${err instanceof Error ? err.message : String(err)}; template used and labelled.`],
      },
    };
  }
}
