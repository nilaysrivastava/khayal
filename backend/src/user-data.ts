import { createHash } from 'node:crypto';
import type { MorningFeedback, RoomProfile } from '../../engine/src/index.js';

/**
 * Per-user data model for production auth (Cognito + API Gateway JWT
 * authorizer). The Lambda derives the user id ONLY from the JWT `sub`
 * claim (requestContext.authorizer.jwt.claims.sub) — a client-supplied
 * userId is never trusted and is rejected in profile patches.
 *
 * Single-table keys (same table as demo runs):
 *   pk = USER#<sub>
 *   sk = PROFILE | ROOM#<id> | HISTORY#<date>#<id> | RUN#<roomId>#<date>
 * Every query is scoped to pk=USER#<sub>, so one user can never read or
 * write another user's items through this API.
 */

export interface UserItem {
  pk: string;
  sk: string;
  [key: string]: unknown;
}

/** Minimal item store; DynamoDB implementation in aws-clients.ts. */
export interface UserStore {
  get(pk: string, sk: string): Promise<UserItem | null>;
  put(item: UserItem): Promise<void>;
  /** All items for pk, optionally filtered by sort-key prefix. */
  query(pk: string, skPrefix?: string): Promise<UserItem[]>;
  delete(pk: string, sk: string): Promise<void>;
  /** All stored rooms across users, for the scheduled nightly run. Optional: memory/Dynamo implement it. */
  scanRooms?(): Promise<UserItem[]>;
}

/** In-memory store for tests / local runs (never used when TABLE_NAME set). */
export function createMemoryUserStore(): UserStore {
  const items = new Map<string, UserItem>();
  const key = (pk: string, sk: string) => `${pk}\n${sk}`;
  return {
    async get(pk, sk) { return items.get(key(pk, sk)) ?? null; },
    async put(item) { items.set(key(item.pk, item.sk), { ...item }); },
    async query(pk, skPrefix) {
      return [...items.values()]
        .filter((i) => i.pk === pk && (skPrefix === undefined || i.sk.startsWith(skPrefix)))
        .sort((a, b) => a.sk.localeCompare(b.sk));
    },
    async delete(pk, sk) { items.delete(key(pk, sk)); },
    async scanRooms() {
      return [...items.values()].filter((i) => i.pk.startsWith('USER#') && i.sk.startsWith('ROOM#'));
    },
  };
}

/* ---------------- keys ---------------- */

export const userPk = (sub: string): string => `USER#${sub}`;
export const profileKey = (sub: string) => ({ pk: userPk(sub), sk: 'PROFILE' });
export const roomKey = (sub: string, roomId: string) => ({ pk: userPk(sub), sk: `ROOM#${roomId}` });
export const historyKey = (sub: string, date: string, id: string) => ({
  pk: userPk(sub), sk: `HISTORY#${date}#${id}`,
});
export const runKeyFor = (sub: string, roomId: string, date: string, hash?: string) => ({
  pk: userPk(sub), sk: `RUN#${roomId}#${date}${hash ? `#${hash}` : ''}`,
});
export const ammaLinkKey = (token: string) => ({ pk: `AMMA#${token}`, sk: 'LINK' });
export const roomAmmaLinkKey = (sub: string, roomId: string) => ({ pk: userPk(sub), sk: `AMMALINK#${roomId}` });
export const replyKey = (sub: string, roomId: string, date: string, at: string) => ({
  pk: userPk(sub), sk: `REPLY#${roomId}#${date}#${at}`,
});
/** Amma-link tokens: 128-bit random, base64url. Unguessable; revocable by the family. */
export const TOKEN_PATTERN = /^[A-Za-z0-9_-]{20,64}$/;
export const AMMA_REPLIES = ['kar-diya', 'nahi-ho-paya', 'thand-lag-rahi-hai'] as const;
export type AmmaReply = (typeof AMMA_REPLIES)[number];

/** Room/history ids become sort-key segments: no '#', '/', whitespace. */
export const ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/;
export const isValidId = (id: unknown): id is string =>
  typeof id === 'string' && ID_PATTERN.test(id);

/* ---------------- auth claims ---------------- */

export interface JwtClaims { [key: string]: string | undefined }

/**
 * Extract the authenticated user id from API Gateway JWT authorizer
 * claims. Returns null when absent/blank — caller responds 401. This is
 * the ONLY source of user identity; body/query userId is ignored/rejected.
 */
export function extractSub(claims: JwtClaims | undefined | null): string | null {
  const sub = claims?.sub;
  if (typeof sub !== 'string') return null;
  const trimmed = sub.trim();
  if (!trimmed || trimmed.length > 128 || /[#\s]/.test(trimmed)) return null;
  return trimmed;
}

/** Short non-reversible tag for logs: never log email, never log raw sub. */
export function subLogTag(sub: string): string {
  return createHash('sha256').update(sub).digest('hex').slice(0, 12);
}

/** Structured JSON log line (no PII beyond a hashed sub tag). */
export function logEvent(event: string, fields: Record<string, unknown> = {}): void {
  console.log(JSON.stringify({ level: 'info', event, ...fields }));
}

/* ---------------- profile ---------------- */

export interface ProfilePatch {
  displayName?: string;
  language?: 'hi' | 'en' | 'hinglish';
  contract?: Record<string, unknown>;
  family?: unknown;
  preferences?: Record<string, unknown>;
}

const PROFILE_FIELDS = ['displayName', 'language', 'contract', 'family', 'preferences'] as const;
const MAX_OPAQUE_JSON = 8192;

function opaqueErrors(value: unknown, name: string, errors: string[]): void {
  let json: string | undefined;
  try { json = JSON.stringify(value); } catch { json = undefined; }
  if (json === undefined) { errors.push(`${name} must be JSON-serializable`); return; }
  if (json.length > MAX_OPAQUE_JSON) errors.push(`${name} too large (>${MAX_OPAQUE_JSON} chars)`);
  const walk = (v: unknown, depth: number): void => {
    if (depth > 6) { errors.push(`${name} nested too deeply`); return; }
    if (Array.isArray(v)) { v.forEach((x) => walk(x, depth + 1)); return; }
    if (v && typeof v === 'object') {
      for (const [k, x] of Object.entries(v as Record<string, unknown>)) {
        if (k === '__proto__' || k === 'constructor' || k === 'prototype') {
          errors.push(`${name} contains a forbidden key`);
          return;
        }
        walk(x, depth + 1);
      }
    }
  };
  walk(value, 0);
}

const isPlainObject = (v: unknown): v is Record<string, unknown> =>
  !!v && typeof v === 'object' && !Array.isArray(v);

/** Validate PUT /me/profile body. Returns errors (empty = valid). */
export function validateProfilePatch(body: unknown): string[] {
  if (!isPlainObject(body)) return ['body must be an object'];
  const errors: string[] = [];
  const keys = Object.keys(body);
  for (const k of keys) {
    if (!(PROFILE_FIELDS as readonly string[]).includes(k)) {
      errors.push(`unknown field: ${k}`);
    }
  }
  if (!keys.some((k) => (PROFILE_FIELDS as readonly string[]).includes(k))) {
    errors.push('at least one of displayName, language, contract, family, preferences is required');
  }
  if (body.displayName !== undefined) {
    if (typeof body.displayName !== 'string' || !body.displayName.trim() || body.displayName.length > 80) {
      errors.push('displayName must be a non-empty string (<=80 chars)');
    }
  }
  if (body.language !== undefined && !['hi', 'en', 'hinglish'].includes(body.language as string)) {
    errors.push('language must be one of hi, en, hinglish');
  }
  if (body.contract !== undefined) {
    if (!isPlainObject(body.contract)) errors.push('contract must be an object');
    else {
      const c = body.contract;
      if (c.optedIn !== undefined && typeof c.optedIn !== 'boolean') errors.push('contract.optedIn must be a boolean');
      for (const f of ['approvals', 'quietNights'] as const) {
        if (c[f] !== undefined && (!Number.isInteger(c[f]) || (c[f] as number) < 0 || (c[f] as number) > 100_000)) {
          errors.push(`contract.${f} must be a non-negative integer`);
        }
      }
      opaqueErrors(c, 'contract', errors);
    }
  }
  if (body.family !== undefined) {
    if (!isPlainObject(body.family) && !Array.isArray(body.family)) {
      errors.push('family must be an object or array');
    } else {
      if (Array.isArray(body.family) && body.family.length > 20) errors.push('family must have at most 20 members');
      opaqueErrors(body.family, 'family', errors);
    }
  }
  if (body.preferences !== undefined) {
    if (!isPlainObject(body.preferences)) errors.push('preferences must be an object');
    else opaqueErrors(body.preferences, 'preferences', errors);
  }
  return errors;
}

/* ---------------- history ---------------- */

export interface HistoryEntry {
  id?: string;
  date: string;
  predictedMinC: number;
  feedback: MorningFeedback;
  simulated: boolean;
  note?: string;
  [key: string]: unknown;
}

export const FEEDBACK_VALUES: readonly MorningFeedback[] = ['theek-tha', 'thand-lagi', 'zyada-garam'];
export const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

/** Validate a morning-feedback history entry. Returns errors. */
export function validateHistoryEntry(entry: unknown): string[] {
  if (!isPlainObject(entry)) return ['entry must be an object'];
  const errors: string[] = [];
  if (typeof entry.date !== 'string' || !DATE_PATTERN.test(entry.date)
    || Number.isNaN(Date.parse(`${entry.date}T00:00:00Z`))) {
    errors.push('entry.date must be YYYY-MM-DD');
  }
  if (typeof entry.predictedMinC !== 'number' || !Number.isFinite(entry.predictedMinC)
    || entry.predictedMinC < -40 || entry.predictedMinC > 55) {
    errors.push('entry.predictedMinC must be a number in [-40, 55]');
  }
  if (!FEEDBACK_VALUES.includes(entry.feedback as MorningFeedback)) {
    errors.push(`entry.feedback must be one of ${FEEDBACK_VALUES.join(', ')}`);
  }
  if (typeof entry.simulated !== 'boolean') errors.push('entry.simulated must be a boolean');
  if (entry.id !== undefined && !isValidId(entry.id)) errors.push('entry.id invalid');
  if (entry.measuredMinC !== undefined && (typeof entry.measuredMinC !== 'number'
    || !Number.isFinite(entry.measuredMinC) || entry.measuredMinC < -5 || entry.measuredMinC > 35)) {
    errors.push('entry.measuredMinC must be a number in [-5, 35] (a bedroom thermometer reading)');
  }
  if (entry.note !== undefined && (typeof entry.note !== 'string' || entry.note.length > 500)) {
    errors.push('entry.note must be a string (<=500 chars)');
  }
  opaqueErrors(entry, 'entry', errors);
  return errors;
}

/** History sort-key id: client id if given, else one check-in per date. */
export const historyEntryId = (entry: HistoryEntry): string => entry.id ?? 'checkin';

/* ---------------- shaping stored items for responses ---------------- */

export interface ProfileBundle {
  profile: { displayName: string | null; language: string | null; updatedAt: string | null };
  contract: unknown;
  family: unknown;
  preferences: unknown;
}

export function profileBundle(item: UserItem | null): ProfileBundle {
  return {
    profile: {
      displayName: typeof item?.displayName === 'string' ? item.displayName : null,
      language: typeof item?.language === 'string' ? item.language : null,
      updatedAt: typeof item?.updatedAt === 'string' ? item.updatedAt : null,
    },
    contract: item?.contract ?? null,
    family: item?.family ?? null,
    preferences: item?.preferences ?? null,
  };
}

export const roomFromItem = (item: UserItem): RoomProfile => item.room as RoomProfile;
export const historyFromItem = (item: UserItem): HistoryEntry => item.entry as HistoryEntry;

/** Feedback history only — simulation run-history items are not feedback. */
export const isFeedbackHistoryItem = (item: UserItem): boolean =>
  item.sk.startsWith('HISTORY#') && isPlainObject(item.entry)
  && FEEDBACK_VALUES.includes((item.entry as HistoryEntry).feedback);
