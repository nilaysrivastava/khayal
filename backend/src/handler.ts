import { createHash } from 'node:crypto';
import {
  buildOpenMeteoUrl, mapOpenMeteoToNightWeather, nightDateIST, planContact,
  profileWarnings, type ContractInput, type NightWeather, type RoomProfile,
} from '../../engine/src/index.js';
import {
  AWS_REGION, BEDROCK_MODEL_ID, MockLlm, POLLY_VOICE, runNightWatch, type LlmClient,
} from './agent.js';
import type { RunStore, VoiceResult } from './aws-clients.js';
import {
  extractSub, historyEntryId, historyFromItem, historyKey, isFeedbackHistoryItem,
  isValidId, logEvent, profileBundle, profileKey, roomFromItem, roomKey, runKeyFor,
  subLogTag, userPk, validateHistoryEntry, validateProfilePatch,
  type HistoryEntry, type ProfilePatch, type UserItem, type UserStore,
} from './user-data.js';
import { ammaLinkKey, isValidId as validRoomId } from './user-data.js';
import {
  ammaReply, ammaView, createAmmaLink, revokeAmmaLink, scheduledEvening, type AmmaDeps,
} from './amma.js';

/**
 * Lambda handler (API Gateway HTTP API, ap-southeast-2):
 *   GET  /health          public -> service/region/model/voice status
 *   POST /simulate        public demo, unchanged behaviour
 *   POST /me/simulate     auth -> simulate + persist run/history for user
 *   GET  /me              auth -> {profile, rooms, history, contract,
 *                                 family, preferences, runs}
 *   PUT  /me/profile      auth -> merge validated profile patch
 *   GET  /me/rooms        auth -> {rooms}
 *   POST /me/rooms        auth -> upsert {room}
 *   PUT  /me/rooms/{id}   auth -> upsert {room} at id
 *   DELETE /me/rooms/{id} auth -> delete room (idempotent)
 *   POST /me/history      auth -> upsert {entry} morning feedback
 *   GET  /me/export       auth -> all of the user's data as JSON
 *   DELETE /me            auth -> delete all user items + Cognito user
 *   POST|DELETE /me/rooms/{id}/amma-link  auth -> create / revoke Amma's link
 *   GET  /amma/{token}    public, token-scoped -> tonight's message for Amma
 *   POST /amma/{token}/reply  public, token-scoped -> Amma's one tap
 *
 * /me routes sit behind an API Gateway JWT authorizer (Cognito). The
 * user id is derived ONLY from JWT claims `sub`
 * (requestContext.authorizer.jwt.claims.sub); a client-supplied userId
 * is never trusted. DynamoDB: pk=USER#<sub>, sk=PROFILE | ROOM#<id> |
 * HISTORY#<date>#<id> | RUN#<roomId>#<date>.
 *
 * Also accepts EventBridge scheduled events and Step Functions
 * escalation-notify payloads (honest no-op, as before).
 *
 * Public demo idempotency: in-memory locally; DynamoDB conditional put
 * (pk=ROOM#<id>, sk=RUN#<date>) when TABLE_NAME is set.
 */
const runs = new Map<string, Record<string, unknown>>();

export interface LambdaEvent {
  body?: string | null;
  isBase64Encoded?: boolean;
  rawPath?: string;
  httpMethod?: string;
  pathParameters?: Record<string, string | undefined> | null;
  requestContext?: {
    http?: { method?: string; path?: string };
    authorizer?: { jwt?: { claims?: Record<string, string | undefined> } };
  };
  source?: string;
  'detail-type'?: string;
  kind?: string;
  slot?: string;
  step?: string;
}
export interface LambdaResult { statusCode: number; headers: Record<string, string>; body: string }

const CORS = {
  'access-control-allow-origin': '*',
  'access-control-allow-methods': 'GET,POST,PUT,DELETE,OPTIONS',
  'access-control-allow-headers': 'content-type,authorization',
};

function json(statusCode: number, payload: unknown): LambdaResult {
  return { statusCode, headers: { 'content-type': 'application/json', ...CORS }, body: JSON.stringify(payload) };
}

export interface HandlerDeps {
  /** Voice synthesizer; default: Polly when USE_POLLY=1 + VOICE_BUCKET, else labelled fallback. */
  voice?: ((text: string, runKey: string) => Promise<VoiceResult>) | null;
  /** Public-demo run store; default: DynamoDB when TABLE_NAME is set, else in-memory only. */
  store?: RunStore | null;
  /** Per-user store; default: DynamoDB when TABLE_NAME is set, else none (503 on /me). */
  userStore?: UserStore | null;
  /** Cognito user deleter; default: AdminDeleteUser when USER_POOL_ID is set, else none. */
  deleteCognitoUser?: ((username: string) => Promise<void>) | null;
  /** Live weather for a room's coordinates (scheduled runs, Amma's page). Default: Open-Meteo over fetch. */
  fetchWeather?: (latitude: number, longitude: number, now: Date) => Promise<NightWeather>;
  /** Clock, injectable for tests. */
  now?: () => Date;
}

/** Server-side live weather: the same pure mapping the browser uses, fetched from Lambda. */
async function defaultFetchWeather(latitude: number, longitude: number, now: Date): Promise<NightWeather> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 6000);
  try {
    const res = await fetch(buildOpenMeteoUrl(latitude, longitude), { signal: ctrl.signal });
    if (!res.ok) throw new Error(`Open-Meteo returned HTTP ${res.status}`);
    return mapOpenMeteoToNightWeather(await res.json(), now);
  } finally { clearTimeout(timer); }
}

/** Stable hash of everything that changes the answer, so a cached run is never stale. */
export function inputHash(...parts: unknown[]): string {
  return createHash('sha256').update(JSON.stringify(parts)).digest('hex').slice(0, 16);
}

function validateContractInput(raw: unknown): { contract: ContractInput } | { errors: string[] } {
  if (raw === undefined) return { contract: { ammaOptedIn: false } };
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return { errors: ['contract must be an object'] };
  const c = raw as Record<string, unknown>;
  const errors: string[] = [];
  if (c.ammaOptedIn !== undefined && typeof c.ammaOptedIn !== 'boolean') errors.push('contract.ammaOptedIn must be a boolean');
  const by = c.approvalsByFix;
  if (by !== undefined && (!by || typeof by !== 'object' || Array.isArray(by)
    || Object.entries(by as Record<string, unknown>).some(([k, v]) => k.length > 64 || !Number.isInteger(v) || (v as number) < 0 || (v as number) > 10_000))) {
    errors.push('contract.approvalsByFix must map fix ids to non-negative integers');
  }
  if (errors.length) return { errors };
  return { contract: { ammaOptedIn: c.ammaOptedIn === true, approvalsByFix: by as Record<string, number> | undefined } };
}

/** Stored family contract (PUT /me/profile) -> engine ContractInput. */
function contractFromProfile(profile: UserItem | null): ContractInput {
  const c = (profile?.contract ?? {}) as Record<string, unknown>;
  const by = c.approvalsByFix && typeof c.approvalsByFix === 'object' ? c.approvalsByFix as Record<string, number> : undefined;
  return { ammaOptedIn: c.optedIn === true, approvalsByFix: by };
}

export function validateRoom(room: Partial<RoomProfile>): string[] {
  const errors: string[] = [];
  if (!room || typeof room !== 'object') return ['room must be an object'];
  if (!room.id || typeof room.id !== 'string' || room.id.length > 128) errors.push('room.id required (string, <=128 chars)');
  if (!room.city || typeof room.city !== 'string') errors.push('room.city required');
  if (!room.parentName || typeof room.parentName !== 'string') errors.push('room.parentName required');
  const range = (v: unknown, lo: number, hi: number, name: string) => {
    if (typeof v !== 'number' || !Number.isFinite(v) || v < lo || v > hi) errors.push(`${name} must be a number in [${lo}, ${hi}]`);
  };
  range(room.roomLengthM, 2, 12, 'roomLengthM');
  range(room.roomWidthM, 2, 12, 'roomWidthM');
  range(room.ceilingHeightM, 2, 5, 'ceilingHeightM');
  range(room.windowAreaM2, 0, 12, 'windowAreaM2');
  range(room.initialIndoorC, -10, 45, 'initialIndoorC');
  range(room.heaterPowerW, 0, 5000, 'heaterPowerW');
  if (room.latitude !== undefined) range(room.latitude, -90, 90, 'latitude');
  if (room.longitude !== undefined) range(room.longitude, -180, 180, 'longitude');
  if (!['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'].includes(room.windowDirection ?? '')) errors.push('windowDirection invalid');
  if (!['low', 'medium', 'high'].includes(room.draught ?? '')) errors.push('draught invalid');
  if (!['poor', 'medium', 'average', 'good'].includes(room.insulation ?? '')) errors.push('insulation invalid');
  if (!Array.isArray(room.heaterOnHours) || room.heaterOnHours.some((h) => !Number.isInteger(h) || h < 0 || h > 23)) {
    errors.push('heaterOnHours must be an array of hours 0-23');
  }
  return errors;
}

export function validateWeather(weather: Partial<NightWeather>): string[] {
  const errors: string[] = [];
  if (!weather || typeof weather !== 'object') return ['weather must be an object'];
  const hourly = weather.hourlyOutdoorC;
  if (!Array.isArray(hourly) || hourly.length !== 15) {
    errors.push('weather.hourlyOutdoorC must have 15 hourly values (18:00-08:00)');
  } else if (hourly.some((t) => typeof t !== 'number' || !Number.isFinite(t) || t < -40 || t > 55)) {
    errors.push('weather.hourlyOutdoorC values must be numbers in [-40, 55]');
  }
  if (!weather.source || typeof weather.source !== 'string') errors.push('weather.source required (provenance, never silent)');
  return errors;
}

async function defaultVoice(text: string, runKey: string): Promise<VoiceResult> {
  if (process.env.USE_POLLY === '1' && process.env.VOICE_BUCKET) {
    const { synthesizeVoice } = await import('./aws-clients.js');
    return synthesizeVoice(text, runKey);
  }
  return {
    audioUrl: null, source: 'fallback',
    problems: ['Polly not enabled in this environment (USE_POLLY/VOICE_BUCKET unset); labelled fallback (text message only).'],
  };
}

async function ammaDeps(store: UserStore, llm: LlmClient | null, deps: HandlerDeps): Promise<AmmaDeps> {
  return {
    store, llm,
    voice: deps.voice === null ? null : (deps.voice ?? defaultVoice),
    fetchWeather: deps.fetchWeather ?? defaultFetchWeather,
    now: deps.now ?? (() => new Date()),
  };
}

async function defaultStore(): Promise<RunStore | null> {
  if (!process.env.TABLE_NAME) return null;
  const { dynamoRunStore } = await import('./aws-clients.js');
  return dynamoRunStore();
}

async function resolveUserStore(deps: HandlerDeps): Promise<UserStore | null> {
  if (deps.userStore !== undefined) return deps.userStore;
  if (!process.env.TABLE_NAME) return null;
  const { dynamoUserStore } = await import('./aws-clients.js');
  return dynamoUserStore();
}

async function resolveCognitoDeleter(
  deps: HandlerDeps,
): Promise<((username: string) => Promise<void>) | null> {
  if (deps.deleteCognitoUser !== undefined) return deps.deleteCognitoUser;
  if (!process.env.USER_POOL_ID) return null;
  const { deleteCognitoUser } = await import('./aws-clients.js');
  return deleteCognitoUser;
}

type ParseResult = { ok: true; value: Record<string, unknown> } | { ok: false; result: LambdaResult };

function parseBody(event: LambdaEvent): ParseResult {
  try {
    const raw = event.isBase64Encoded && event.body
      ? Buffer.from(event.body, 'base64').toString('utf8')
      : event.body ?? '{}';
    if (raw.length > 64_000) return { ok: false, result: json(413, { error: 'body too large' }) };
    const value = JSON.parse(raw) as unknown;
    if (!value || typeof value !== 'object' || Array.isArray(value)) {
      return { ok: false, result: json(400, { error: 'body must be a JSON object' }) };
    }
    return { ok: true, value: value as Record<string, unknown> };
  } catch {
    return { ok: false, result: json(400, { error: 'invalid JSON body' }) };
  }
}

interface SimulateInput { room: RoomProfile; weather: NightWeather; date: string; contract: ContractInput }

function validateSimulateInput(body: Record<string, unknown>): SimulateInput | LambdaResult {
  const room = body.room as RoomProfile | undefined;
  const weather = body.weather as NightWeather | undefined;
  const date = body.date as string | undefined;
  if (!room || !weather) return json(400, { error: 'room and weather are required' });
  const errors = [...validateRoom(room), ...validateWeather(weather)];
  if (date !== undefined && !/^\d{4}-\d{2}-\d{2}$/.test(date)) errors.push('date must be YYYY-MM-DD');
  const contract = validateContractInput(body.contract);
  if ('errors' in contract) errors.push(...contract.errors);
  if (errors.length) return json(422, { errors });
  return { room, weather, date: date ?? nightDateIST(), contract: 'contract' in contract ? contract.contract : { ammaOptedIn: false } };
}

async function computeSimulation(
  input: SimulateInput,
  llm: LlmClient | null,
  deps: HandlerDeps,
  voiceRunKey: string,
  persistence: string,
): Promise<Record<string, unknown>> {
  const { room, weather, date } = input;
  const { decision, message } = await runNightWatch(room, weather, llm, { now: deps.now?.() });
  const contact = planContact(decision, input.contract);
  const voice = deps.voice === null
    ? { audioUrl: null, source: 'fallback' as const, problems: ['Voice disabled by caller; labelled fallback.'] }
    : await (deps.voice ?? defaultVoice)(message.text, voiceRunKey);
  return {
    runKey: `${room.id}#${date}`,
    simulated: Boolean(room.simulated || weather.simulated),
    recorded: Boolean(weather.recorded),
    weatherSource: weather.source,
    weatherFetchedAt: weather.fetchedAt,
    warnings: profileWarnings(room),
    decision,
    message,
    contact,
    voice,
    persistence,
  };
}

/** Public demo POST /simulate, behaviour unchanged from before auth. */
async function publicSimulate(
  event: LambdaEvent, llm: LlmClient | null, deps: HandlerDeps,
): Promise<LambdaResult> {
  const parsed = parseBody(event);
  if (!parsed.ok) return parsed.result;
  const input = validateSimulateInput(parsed.value);
  if ('statusCode' in input) return input;
  // Keyed by every input that changes the answer: a tweaked room or a new
  // forecast is a new run, never a stale replay of an older one.
  const runKey = `${input.room.id}#${input.date}#${inputHash(input.room, input.weather, input.contract)}`;
  if (runs.has(runKey)) {
    return json(200, { ...runs.get(runKey), idempotentReplay: true });
  }
  const store = deps.store !== undefined ? deps.store : await defaultStore();
  if (store) {
    try {
      const existing = await store.get(runKey);
      if (existing) {
        rememberRun(runKey, existing);
        return json(200, { ...existing, idempotentReplay: true });
      }
    } catch (err) {
      console.error('DynamoDB get failed; continuing with in-memory idempotency', err);
    }
  }
  const payload = await computeSimulation(
    input, llm, deps, runKey, store ? 'dynamodb' : 'memory (local mode)',
  );
  if (store) {
    try {
      const stored = await store.putIfAbsent(runKey, payload);
      if (!stored) {
        const existing = await store.get(runKey);
        if (existing) return json(200, { ...existing, idempotentReplay: true });
      }
    } catch (err) {
      console.error('DynamoDB put failed; run kept in memory only', err);
      payload.persistence = 'memory (DynamoDB write failed; labelled)';
    }
  }
  rememberRun(runKey, payload);
  return json(200, payload);
}

/** Bounded in-memory replay cache (a warm Lambda must not grow without limit). */
function rememberRun(key: string, payload: Record<string, unknown>): void {
  runs.set(key, payload);
  while (runs.size > 300) runs.delete(runs.keys().next().value as string);
}

/* ---------------- authenticated /me routes ---------------- */

function runSummary(item: UserItem): Record<string, unknown> {
  const payload = (item.payload ?? {}) as Record<string, unknown>;
  const decision = (payload.decision ?? {}) as Record<string, unknown>;
  const baseline = (decision.baseline ?? {}) as Record<string, unknown>;
  const minBed = (baseline.minBed ?? {}) as Record<string, unknown>;
  return {
    roomId: item.roomId ?? null,
    date: item.date ?? null,
    predictedMinC: typeof minBed.p50 === 'number' ? minBed.p50 : null,
    risk: decision.risk ?? null,
    simulated: payload.simulated ?? null,
    createdAt: item.createdAt ?? null,
  };
}

async function meBundle(store: UserStore, sub: string): Promise<Record<string, unknown>> {
  const items = await store.query(userPk(sub));
  const profileItem = items.find((i) => i.sk === 'PROFILE') ?? null;
  return {
    ...profileBundle(profileItem),
    rooms: items.filter((i) => i.sk.startsWith('ROOM#')).map(roomFromItem),
    history: items.filter(isFeedbackHistoryItem).map(historyFromItem),
    runs: items.filter((i) => i.sk.startsWith('RUN#')).map(runSummary),
    replies: items.filter((i) => i.sk.startsWith('REPLY#'))
      .map((i) => ({ roomId: i.roomId, date: i.date, at: i.at, reply: i.reply, family: i.family }))
      .sort((a, b) => String(b.at).localeCompare(String(a.at))).slice(0, 30),
    ammaLinks: Object.fromEntries(items.filter((i) => i.sk.startsWith('AMMALINK#'))
      .map((i) => [i.sk.slice('AMMALINK#'.length), i.token])),
  };
}

async function authSimulate(
  event: LambdaEvent, sub: string, store: UserStore,
  llm: LlmClient | null, deps: HandlerDeps,
): Promise<LambdaResult> {
  const parsed = parseBody(event);
  if (!parsed.ok) return parsed.result;
  const input = validateSimulateInput(parsed.value);
  if ('statusCode' in input) return input;
  if (!isValidId(input.room.id)) {
    return json(422, { errors: ['room.id must match [A-Za-z0-9][A-Za-z0-9._-]* (<=128 chars)'] });
  }
  // Contract comes from the stored profile, never from the client.
  const profile = await store.get(userPk(sub), 'PROFILE');
  input.contract = contractFromProfile(profile);
  const hash = inputHash(input.room, input.weather, input.contract);
  const key = runKeyFor(sub, input.room.id, input.date, hash);
  const existing = await store.get(key.pk, key.sk);
  if (existing?.payload) {
    return json(200, { ...(existing.payload as Record<string, unknown>), idempotentReplay: true });
  }
  const payload = await computeSimulation(
    input, llm, deps, `${subLogTag(sub)}#${input.room.id}#${input.date}`, 'dynamodb',
  );
  const now = new Date().toISOString();
  await store.put({
    ...key, roomId: input.room.id, date: input.date, payload, createdAt: now, origin: 'app',
  });
  // Run-history entry (kind:'run', no morning feedback yet). GET /me
  // `history` returns feedback entries only; this surfaces via `runs`
  // and the export, so the feedback history shape never breaks.
  const decision = payload.decision as { baseline: { minBed: { p50: number } }; risk: string };
  const historyEntry = {
    id: `run-${input.room.id}`,
    date: input.date,
    predictedMinC: decision.baseline.minBed.p50,
    simulated: payload.simulated as boolean,
    kind: 'run',
    risk: decision.risk,
    roomId: input.room.id,
  };
  const hKey = historyKey(sub, input.date, historyEntry.id);
  await store.put({ ...hKey, entry: historyEntry, createdAt: now });
  return json(200, { ...payload, historyEntry });
}

async function meRoutes(
  event: LambdaEvent, method: string, path: string,
  llm: LlmClient | null, deps: HandlerDeps,
): Promise<LambdaResult> {
  const claims = event.requestContext?.authorizer?.jwt?.claims;
  const sub = extractSub(claims);
  if (!sub) {
    logEvent('me.unauthorized', { method, path });
    return json(401, { error: 'unauthorized' });
  }
  const store = await resolveUserStore(deps);
  if (!store) return json(503, { error: 'persistence not configured (TABLE_NAME unset)' });
  const started = Date.now();
  const done = (result: LambdaResult): LambdaResult => {
    logEvent('me.request', {
      method, path, status: result.statusCode, user: subLogTag(sub),
      durationMs: Date.now() - started,
    });
    return result;
  };

  if (method === 'GET' && path === '/me') return done(json(200, await meBundle(store, sub)));

  if (method === 'GET' && path === '/me/export') {
    const items = await store.query(userPk(sub));
    return done(json(200, {
      exportedAt: new Date().toISOString(),
      ...(await meBundle(store, sub)),
      runs: items.filter((i) => i.sk.startsWith('RUN#'))
        .map((i) => ({ roomId: i.roomId, date: i.date, createdAt: i.createdAt, payload: i.payload })),
      items,
    }));
  }

  if (method === 'DELETE' && path === '/me') {
    const deleter = await resolveCognitoDeleter(deps);
    if (!deleter) return done(json(503, { error: 'account deletion not configured (USER_POOL_ID unset)' }));
    const items = await store.query(userPk(sub));
    for (const item of items) {
      // Amma links live under their own pk; revoke them with the account.
      if (item.sk.startsWith('AMMALINK#') && typeof item.token === 'string') {
        await store.delete(ammaLinkKey(item.token).pk, 'LINK');
      }
      await store.delete(item.pk, item.sk);
    }
    // Email sign-in pool: Username is the generated UUID (= sub);
    // prefer the cognito:username claim when the authorizer passes it.
    const username = claims?.['cognito:username'] ?? sub;
    await deleter(username);
    return done(json(200, { ok: true, deletedItems: items.length }));
  }

  if (method === 'PUT' && path === '/me/profile') {
    const parsed = parseBody(event);
    if (!parsed.ok) return done(parsed.result);
    const errors = validateProfilePatch(parsed.value);
    if (errors.length) return done(json(422, { errors }));
    const patch = parsed.value as ProfilePatch;
    const key = profileKey(sub);
    const existing = await store.get(key.pk, key.sk);
    const item: UserItem = {
      ...(existing ?? {}), ...key,
      ...(patch.displayName !== undefined ? { displayName: patch.displayName.trim() } : {}),
      ...(patch.language !== undefined ? { language: patch.language } : {}),
      ...(patch.contract !== undefined ? { contract: patch.contract } : {}),
      ...(patch.family !== undefined ? { family: patch.family } : {}),
      ...(patch.preferences !== undefined ? { preferences: patch.preferences } : {}),
      updatedAt: new Date().toISOString(),
    };
    await store.put(item);
    return done(json(200, { ok: true, ...profileBundle(item) }));
  }

  if (method === 'GET' && path === '/me/rooms') {
    const items = await store.query(userPk(sub), 'ROOM#');
    return done(json(200, { rooms: items.map(roomFromItem) }));
  }

  if (method === 'POST' && path === '/me/rooms') {
    const parsed = parseBody(event);
    if (!parsed.ok) return done(parsed.result);
    const room = parsed.value.room as RoomProfile | undefined;
    if (!room) return done(json(400, { error: 'room is required' }));
    const errors = validateRoom(room);
    if (!isValidId(room.id)) errors.push('room.id must match [A-Za-z0-9][A-Za-z0-9._-]* (<=128 chars)');
    if (errors.length) return done(json(422, { errors }));
    const key = roomKey(sub, room.id);
    const existed = (await store.get(key.pk, key.sk)) !== null;
    await store.put({ ...key, room, updatedAt: new Date().toISOString() });
    return done(json(existed ? 200 : 201, { ok: true, room }));
  }

  const roomMatch = /^\/me\/rooms\/([^/]+)$/.exec(path);
  if (roomMatch && (method === 'PUT' || method === 'DELETE')) {
    const id = decodeURIComponent(roomMatch[1]);
    if (!isValidId(id)) return done(json(422, { errors: ['room id invalid'] }));
    const key = roomKey(sub, id);
    if (method === 'DELETE') {
      const existed = (await store.get(key.pk, key.sk)) !== null;
      await revokeAmmaLink(store, sub, id);
      await store.delete(key.pk, key.sk);
      return done(json(200, { ok: true, deleted: id, existed }));
    }
    const parsed = parseBody(event);
    if (!parsed.ok) return done(parsed.result);
    const room = parsed.value.room as RoomProfile | undefined;
    if (!room) return done(json(400, { error: 'room is required' }));
    if (room.id !== undefined && room.id !== id) {
      return done(json(422, { errors: ['room.id must match the path id'] }));
    }
    const withId = { ...room, id };
    const errors = validateRoom(withId);
    if (errors.length) return done(json(422, { errors }));
    const existed = (await store.get(key.pk, key.sk)) !== null;
    await store.put({ ...key, room: withId, updatedAt: new Date().toISOString() });
    return done(json(existed ? 200 : 201, { ok: true, room: withId }));
  }

  const linkMatch = /^\/me\/rooms\/([^/]+)\/amma-link$/.exec(path);
  if (linkMatch && (method === 'POST' || method === 'DELETE')) {
    const id = decodeURIComponent(linkMatch[1]);
    if (!validRoomId(id)) return done(json(422, { errors: ['room id invalid'] }));
    if (method === 'DELETE') return done(json(200, { ok: true, revoked: await revokeAmmaLink(store, sub, id) }));
    const link = await createAmmaLink(store, sub, id);
    if (!link) return done(json(404, { error: 'room not found' }));
    return done(json(link.created ? 201 : 200, { ok: true, ...link }));
  }

  if (method === 'POST' && path === '/me/history') {
    const parsed = parseBody(event);
    if (!parsed.ok) return done(parsed.result);
    const entry = parsed.value.entry as HistoryEntry | undefined;
    if (!entry) return done(json(400, { error: 'entry is required' }));
    const errors = validateHistoryEntry(entry);
    if (errors.length) return done(json(422, { errors }));
    const stored: HistoryEntry = { ...entry, id: historyEntryId(entry) };
    const key = historyKey(sub, stored.date, stored.id as string);
    const existed = (await store.get(key.pk, key.sk)) !== null;
    await store.put({ ...key, entry: stored, updatedAt: new Date().toISOString() });
    return done(json(existed ? 200 : 201, { ok: true, entry: stored }));
  }

  if (method === 'POST' && path === '/me/simulate') {
    return done(await authSimulate(event, sub, store, llm, deps));
  }

  return done(json(404, { error: 'not found' }));
}

export async function simulateHandler(
  event: LambdaEvent,
  llm: LlmClient | null = new MockLlm(),
  deps: HandlerDeps = {},
): Promise<LambdaResult> {
  const method = event.requestContext?.http?.method ?? event.httpMethod;
  const rawPath = event.rawPath ?? event.requestContext?.http?.path;
  const path = rawPath && rawPath.length > 1 ? rawPath.replace(/\/+$/, '') : rawPath;

  if (method === 'OPTIONS') return { statusCode: 204, headers: CORS, body: '' };
  if (method === 'GET' && (path === '/health' || path === undefined)) {
    return json(200, {
      ok: true, service: 'khayal', region: process.env.KHAYAL_REGION ?? AWS_REGION,
      bedrockModelId: process.env.BEDROCK_MODEL_ID ?? BEDROCK_MODEL_ID,
      // Truthful status: the client is wired, but this AWS account cannot invoke
      // Bedrock yet (NOT_AUTHORIZED), so every message uses the labelled template.
      bedrock: {
        modelId: process.env.BEDROCK_MODEL_ID ?? BEDROCK_MODEL_ID,
        clientConfigured: process.env.USE_BEDROCK === '1',
        invoke: process.env.BEDROCK_INVOKE_STATUS ?? 'unverified',
        messages: 'template-fallback (labelled) unless a Bedrock draft passes the checker',
      },
      polly: { ...POLLY_VOICE, enabled: process.env.USE_POLLY === '1' },
      persistence: process.env.TABLE_NAME ? 'dynamodb' : 'memory (local mode)',
      auth: process.env.USER_POOL_ID ? 'cognito' : 'not configured',
    });
  }
  // EventBridge 18:00 IST: run every stored room with live weather, once a night.
  if ((event.source === 'aws.events' || event.kind === 'scheduled') && event.slot !== 'morning') {
    const store = await resolveUserStore(deps);
    if (!store) return json(200, { ok: false, kind: 'scheduled', note: 'No store configured; nothing ran.' });
    return json(200, await scheduledEvening(await ammaDeps(store, llm, deps)));
  }
  // 08:00 IST: the morning check-in is a tap in the family app; nothing is sent.
  // Step Functions escalation steps are not started by any route yet (see README limits).
  if (event.kind === 'scheduled' || event.kind === 'escalation-notify') {
    return json(200, {
      ok: true, kind: event.kind, slot: event.slot ?? null, step: event.step ?? null,
      note: 'Morning check-in happens in the family app; escalation steps are recorded in-app. Nothing was sent.',
    });
  }
  const ammaMatch = path ? /^\/amma\/([^/]+)(\/reply)?$/.exec(path) : null;
  if (ammaMatch) {
    const store = await resolveUserStore(deps);
    if (!store) return json(503, { error: 'persistence not configured' });
    const ad = await ammaDeps(store, llm, deps);
    const token = decodeURIComponent(ammaMatch[1]);
    if (method === 'GET' && !ammaMatch[2]) {
      const r = await ammaView(ad, token);
      return json(r.status, r.body);
    }
    if (method === 'POST' && ammaMatch[2]) {
      const parsed = parseBody(event);
      if (!parsed.ok) return parsed.result;
      const r = await ammaReply(ad, token, parsed.value);
      return json(r.status, r.body);
    }
    return json(404, { error: 'not found' });
  }
  if (path === '/me' || path?.startsWith('/me/')) {
    return meRoutes(event, method ?? 'GET', path, llm, deps);
  }
  if ((method === 'POST' || method === undefined) && (path === '/simulate' || path === undefined)) {
    return publicSimulate(event, llm, deps);
  }
  return json(404, { error: 'not found' });
}

/**
 * AWS Lambda entry point (API Gateway HTTP API). In the deployed stack
 * USE_BEDROCK=1 wires the real Bedrock Nova Lite client (Sydney); the
 * verifier + labelled template fallback in runNightWatch still apply.
 * Without it, messages come from the labelled template, never silent.
 */
export const handler = async (event: LambdaEvent): Promise<LambdaResult> => {
  try {
    let llm: LlmClient | null = null;
    if (process.env.USE_BEDROCK === '1') {
      const { BedrockLlm } = await import('./aws-clients.js');
      llm = new BedrockLlm();
    }
    return await simulateHandler(event, llm);
  } catch (err) {
    console.error(JSON.stringify({
      level: 'error', event: 'handler.unhandled',
      message: err instanceof Error ? err.message : String(err),
    }));
    return json(500, { error: 'internal error' });
  }
};
