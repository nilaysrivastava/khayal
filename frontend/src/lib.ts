import type { Decision, MorningFeedback, NightWeather, RoomProfile } from '../../engine/src/index.js';
import { API_BASE, SIMULATE_URL } from './config.js';

/* ---------- language ---------- */
export type Lang = 'hi' | 'en';
export const STR = {
  hi: {
    tagline: 'Door rehkar bhi, Amma ka khayal.',
    sub: 'Will Amma\'s room be warm enough tonight? Khayal simulates her one room every evening and gives the family one clear action — before the cold arrives. Most nights, it says almost nothing.',
    demoNight: 'Recorded night · 19 Dec 2025',
    liveTonight: 'Live tonight',
    loadingWeather: 'Live forecast la rahe hain…',
    tonight: 'Aaj raat',
    oneThing: 'Aaj raat ka ek kaam',
    noThing: 'Aaj raat koi kaam nahi',
    quiet: 'Khayal chup rahega — yahi iska kaam hai.',
    dryRun: 'Dry-run: fix lagakar dekho',
    dryRunOff: 'Dry-run band karo',
    approve: 'Family approve kare — Amma ko bhejo',
    approved: 'Approve ho gaya (demo — kuch bheja nahi gaya)',
    voiceTitle: 'Amma ke liye awaaz wala sandesh',
    listen: 'Suno (browser voice fallback)',
    morning: 'Subah ka check-in',
    morningSub: 'Raat kaisi kati? Ek tap — Khayal is kamre ko aur achhe se samjhega.',
    outlook: 'Agli 7 raatein',
    profiler: 'Kamra profile karo',
    sandbox: 'What-if sandbox',
    history: 'History & calibration',
    contract: 'Khayal Contract',
    family: 'Family circle',
    share: 'Aaj raat share karo',
    copied: 'Copy ho gaya',
    play: 'Raat chalao',
    pause: 'Ruko',
    bedNear: 'bistar ke paas',
    outside: 'bahar',
    minTonight: 'aaj raat sabse kam, bistar par',
    cost: 'Kharcha',
    gain: 'Expected gain',
    robust: 'simulated raaton mein kaam karega',
    whyNot: 'Baaki options kyun nahi? (warmth per rupee)',
    method: 'Method & Honesty',
    resetDemo: 'Demo room reset karo',
    saved: 'Save ho gaya',
  },
  en: {
    tagline: 'Even from far away, care for Amma.',
    sub: "Will Amma's room be warm enough tonight? Khayal simulates her one room every evening and gives the family one clear action — before the cold arrives. Most nights, it says almost nothing.",
    demoNight: 'Recorded night · 19 Dec 2025',
    liveTonight: 'Live tonight',
    loadingWeather: 'Fetching live forecast…',
    tonight: 'Tonight',
    oneThing: "Tonight's one thing",
    noThing: 'Nothing to do tonight',
    quiet: 'Khayal will stay quiet — that is the point.',
    dryRun: 'Dry-run: preview the fix',
    dryRunOff: 'Stop dry-run',
    approve: 'Family approves — send to Amma',
    approved: 'Approved (demo — nothing was sent)',
    voiceTitle: 'Voice message for Amma',
    listen: 'Listen (browser voice fallback)',
    morning: 'Morning check-in',
    morningSub: 'How was the night? One tap — Khayal learns this room better.',
    outlook: 'Next 7 nights',
    profiler: 'Profile the room',
    sandbox: 'What-if sandbox',
    history: 'History & calibration',
    contract: 'Khayal Contract',
    family: 'Family circle',
    share: 'Share tonight',
    copied: 'Copied',
    play: 'Play the night',
    pause: 'Pause',
    bedNear: 'at the bed',
    outside: 'outside',
    minTonight: 'coldest tonight, at the bed',
    cost: 'Cost',
    gain: 'Expected gain',
    robust: 'of simulated nights it helps',
    whyNot: 'Why not the others? (warmth per rupee)',
    method: 'Method & Honesty',
    resetDemo: 'Reset demo room',
    saved: 'Saved',
  },
} as const;
export type Strings = (typeof STR)['hi'];

/* ---------- localStorage (never throws) ---------- */
const PREFIX = 'khayal:v1:';
export function loadJSON<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(PREFIX + key);
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch { return fallback; }
}
export function saveJSON(key: string, value: unknown): void {
  try { localStorage.setItem(PREFIX + key, JSON.stringify(value)); } catch { /* private mode */ }
}

/* ---------- history & calibration log ---------- */
export interface HistoryEntry {
  date: string;            // YYYY-MM-DD (IST-ish label)
  predictedMinC: number;
  feedback: MorningFeedback;
  simulated: boolean;      // seeded demo past vs real check-in on this device
  /** Optional dawn thermometer reading near the bed: the "Measured" path. */
  measuredMinC?: number;
  note?: string;
}
export const SEED_HISTORY: HistoryEntry[] = [
  { date: '2026-12-11', predictedMinC: 14.8, feedback: 'theek-tha', simulated: true, measuredMinC: 15.1 },
  { date: '2026-12-12', predictedMinC: 13.9, feedback: 'thand-lagi', simulated: true },
  { date: '2026-12-13', predictedMinC: 15.6, feedback: 'theek-tha', simulated: true },
  { date: '2026-12-14', predictedMinC: 12.7, feedback: 'thand-lagi', simulated: true, measuredMinC: 11.9 },
  { date: '2026-12-15', predictedMinC: 16.4, feedback: 'zyada-garam', simulated: true },
  { date: '2026-12-16', predictedMinC: 14.1, feedback: 'theek-tha', simulated: true },
  { date: '2026-12-17', predictedMinC: 13.4, feedback: 'thand-lagi', simulated: true },
];
/** Measured-vs-predicted: mean absolute error over check-ins that included a thermometer reading. */
export function measuredError(entries: HistoryEntry[]): { n: number; maeC: number | null } {
  const m = entries.filter((e) => typeof e.measuredMinC === 'number');
  if (!m.length) return { n: 0, maeC: null };
  const mae = m.reduce((a, e) => a + Math.abs((e.measuredMinC as number) - e.predictedMinC), 0) / m.length;
  return { n: m.length, maeC: Math.round(mae * 10) / 10 };
}
/** Felt-vs-predicted agreement: did the feeling match the risk band we predicted? */
export function historyAccuracy(entries: HistoryEntry[]): { matched: number; total: number } {
  let matched = 0;
  for (const e of entries) {
    const ok =
      (e.feedback === 'theek-tha' && e.predictedMinC >= 13.5 && e.predictedMinC < 17.5) ||
      (e.feedback === 'thand-lagi' && e.predictedMinC < 14.5) ||
      (e.feedback === 'zyada-garam' && e.predictedMinC >= 15.5);
    if (ok) matched++;
  }
  return { matched, total: entries.length };
}

/* ---------- Khayal Contract ---------- */
export interface ContractState {
  optedIn: boolean;
  approvals: number;
  quietNights: number;
  /** Approvals per fix id: after 2 of the same fix, Amma may hear it directly (engine planContact). */
  approvalsByFix?: Record<string, number>;
}
export const DEFAULT_CONTRACT: ContractState = { optedIn: false, approvals: 0, quietNights: 0, approvalsByFix: {} };

/* ---------- family circle & preferences ---------- */
export interface FamilyMember { id?: string; name: string; role: string }
export const DEFAULT_FAMILY: FamilyMember[] = [
  { name: 'Family (beti/beta)', role: 'sirf jab Amma ko zaroorat ho' },
  { name: 'Backup (padosi / bhai)', role: 'aakhri sahara, paas wala' },
];
export type Preferences = Record<string, unknown> & { quietHours?: string; shareTonight?: boolean };

/* ---------- AWS API (VITE_API_BASE, back-compat VITE_API_URL) ---------- */
/** Back-compat alias: the demo simulate URL derived from the env config. */
export const API_URL: string | undefined = SIMULATE_URL;
export { API_BASE };

export interface VerifierCheck { name: string; passed: boolean; detail: string }
export interface ApiMessage {
  text?: string;
  source?: 'bedrock' | 'mock-llm' | 'template-fallback' | string;
  problems?: string[];
  checks?: VerifierCheck[];
  rejectedDraft?: string;
}
export interface ApiVoice { audioUrl: string | null; source: 'polly' | 'fallback' | string; voiceId?: string; problems?: string[] }
export interface ApiResult {
  decision: Decision;
  messageText?: string;
  messageSource?: string;
  message?: ApiMessage;
  voice?: ApiVoice;
}
function looksLikeDecision(d: unknown): d is Decision {
  const x = d as Decision | null;
  return !!x && typeof x === 'object' && !!x.baseline && typeof x.baseline.minBed?.p50 === 'number'
    && Array.isArray(x.baseline.band) && Array.isArray(x.ranked);
}
/** POST {room, weather, date} to the Lambda simulate endpoint. Throws on any problem. */
export async function fetchApiDecision(
  room: RoomProfile, weather: NightWeather,
  opts: { idToken?: string; contract?: { ammaOptedIn: boolean; approvalsByFix?: Record<string, number> }; date?: string } = {},
): Promise<ApiResult> {
  if (!API_BASE) throw new Error('VITE_API_BASE not set');
  // Signed-in app uses the authorized endpoint; public demo uses /simulate.
  const url = opts.idToken ? `${API_BASE}/me/simulate` : `${API_BASE}/simulate`;
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 8000);
  try {
    const res = await fetch(url, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        ...(opts.idToken ? { authorization: `Bearer ${opts.idToken}` } : {}),
      },
      body: JSON.stringify({
        room, weather, date: opts.date ?? new Date(Date.now() + 5.5 * 3600_000).toISOString().slice(0, 10),
        ...(opts.contract && !opts.idToken ? { contract: opts.contract } : {}),
      }),
      signal: ctrl.signal,
    });
    if (!res.ok) { const e = new Error(`API returned HTTP ${res.status}`) as Error & { status?: number }; e.status = res.status; throw e; }
    const payload = (await res.json()) as { decision?: unknown; message?: ApiMessage; voice?: ApiVoice };
    if (!looksLikeDecision(payload.decision)) throw new Error('API response did not contain a decision');
    const decision = { ...payload.decision, withheld: payload.decision.withheld ?? null };
    return {
      decision, messageText: payload.message?.text, messageSource: payload.message?.source,
      message: payload.message, voice: payload.voice,
    };
  } finally { clearTimeout(timer); }
}

/* ---------- share ---------- */
export function shareText(room: RoomProfile, decision: Decision, sourceLabel: string): string {
  const d = decision;
  const lines = [
    `Khayal — ${room.label}`,
    `Aaj raat bistar ke paas sabse kam lagbhag ${d.baseline.minBed.p50}°C (${d.baseline.minBed.p10}–${d.baseline.minBed.p90}°C, ${d.risk.toUpperCase()}).`,
  ];
  if (d.chosen) {
    lines.push(`Ek kaam: ${d.chosen.titleHi} — +${d.chosen.improvementC}°C expected, kharcha ${d.chosen.oneTimeCostInr ? `₹${d.chosen.oneTimeCostInr} one-time` : '₹0'}${d.chosen.nightlyCostInr ? ` + ₹${d.chosen.nightlyCostInr}/night` : ''}.`);
  } else {
    lines.push('Aaj raat kuch karne ki zaroorat nahi. Khayal chup rahega.');
  }
  lines.push(`Source: ${sourceLabel}. Estimate hai, thermometer nahi.`);
  if (typeof window !== 'undefined') lines.push(window.location.href.split('#')[0] + '#/demo');
  return lines.join('\n');
}
