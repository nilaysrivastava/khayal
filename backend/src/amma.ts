import { randomBytes } from 'node:crypto';
import {
  coordsForRoom, nightDateIST, planContact,
  type ContractInput, type NightWeather, type RoomProfile,
} from '../../engine/src/index.js';
import { runNightWatch, type LlmClient } from './agent.js';
import type { VoiceResult } from './aws-clients.js';
import {
  AMMA_REPLIES, TOKEN_PATTERN, ammaLinkKey, logEvent, replyKey, roomAmmaLinkKey, roomKey,
  runKeyFor, subLogTag, userPk, type AmmaReply, type UserItem, type UserStore,
} from './user-data.js';

/**
 * Amma's side of Khayal, the beneficiary who never operates the app
 * (Suraksha / WristHeat pattern). The family creates one link per room and
 * sends it to Amma once (WhatsApp, or saved to her home screen). Opening it
 * shows tonight's one message, plays it in Polly's Hindi voice, and offers
 * three big buttons. No account, no app, no password: the link is a 128-bit
 * random token the family can revoke at any time.
 *
 * Also the scheduled 6pm IST run: every stored room, live Open-Meteo weather
 * fetched server-side, Night Watch, contact policy, persisted once per night.
 */

export interface AmmaDeps {
  store: UserStore;
  llm: LlmClient | null;
  voice: ((text: string, key: string) => Promise<VoiceResult>) | null;
  fetchWeather: (latitude: number, longitude: number, now: Date) => Promise<NightWeather>;
  now: () => Date;
}

export const newAmmaToken = (): string => randomBytes(16).toString('base64url');

function contractOf(profile: UserItem | null): ContractInput {
  const c = (profile?.contract ?? {}) as Record<string, unknown>;
  const by = c.approvalsByFix && typeof c.approvalsByFix === 'object' ? c.approvalsByFix as Record<string, number> : undefined;
  return { ammaOptedIn: c.optedIn === true, approvalsByFix: by };
}

/** Latest stored run for this room tonight, if any (scheduled, app or Amma-open). */
async function latestRun(store: UserStore, sub: string, roomId: string, date: string): Promise<UserItem | null> {
  const items = await store.query(userPk(sub), `RUN#${roomId}#${date}`);
  return items.sort((a, b) => String(b.createdAt ?? '').localeCompare(String(a.createdAt ?? '')))[0] ?? null;
}

/**
 * Run tonight for one stored room with live weather and persist it once
 * (sk RUN#<room>#<date>#night). Idempotent: a second call returns the first.
 */
export async function runRoomTonight(
  deps: AmmaDeps, sub: string, room: RoomProfile, origin: 'scheduled' | 'amma-open',
): Promise<{ item: UserItem; replay: boolean }> {
  const now = deps.now();
  const date = nightDateIST(now);
  const key = runKeyFor(sub, room.id, date, 'night');
  const existing = await deps.store.get(key.pk, key.sk);
  if (existing) return { item: existing, replay: true };
  const coords = coordsForRoom(room);
  if (!coords) throw new Error(`No coordinates for city "${room.city}" so Khayal can't look up the weather.`);
  const weather = await deps.fetchWeather(coords.latitude, coords.longitude, now);
  const profile = await deps.store.get(userPk(sub), 'PROFILE');
  const contract = contractOf(profile);
  const { decision, message } = await runNightWatch(room, weather, deps.llm, { now });
  const contact = planContact(decision, contract);
  // Voice is generated only when Amma will actually hear it tonight.
  const voice: VoiceResult = contact.disturbs.includes('amma') && deps.voice
    ? await deps.voice(message.text, `${subLogTag(sub)}#${room.id}#${date}`)
    : { audioUrl: null, source: 'fallback', problems: [contact.disturbs.includes('amma') ? 'Voice disabled here.' : 'No voice tonight: Amma is not being messaged.'] };
  const payload = {
    runKey: `${room.id}#${date}`, simulated: Boolean(room.simulated), recorded: false,
    weatherSource: `${weather.source} (${coords.name}, ${coords.latitude}, ${coords.longitude})`,
    weatherFetchedAt: weather.fetchedAt, decision, message, contact, voice,
    persistence: 'dynamodb', origin,
  };
  const item: UserItem = { ...key, roomId: room.id, date, payload, createdAt: now.toISOString(), origin };
  await deps.store.put(item);
  return { item, replay: false };
}

/** EventBridge 18:00 IST: every stored room, once per night. Returns counts only (no PII). */
export async function scheduledEvening(deps: AmmaDeps): Promise<Record<string, unknown>> {
  if (!deps.store.scanRooms) return { ok: false, note: 'Store cannot list rooms.' };
  const rooms = await deps.store.scanRooms();
  const counts: Record<string, number> = { rooms: rooms.length, green: 0, amber: 0, red: 0, withheld: 0, replayed: 0, failed: 0, ammaMessaged: 0 };
  for (const item of rooms.slice(0, 500)) {
    const sub = item.pk.slice('USER#'.length);
    try {
      const { item: run, replay } = await runRoomTonight(deps, sub, item.room as RoomProfile, 'scheduled');
      const p = run.payload as { decision: { risk: string; withheld: unknown }; contact: { disturbs: string[] } };
      if (replay) counts.replayed++;
      if (p.decision.withheld) counts.withheld++; else counts[p.decision.risk]++;
      if (p.contact.disturbs.includes('amma')) counts.ammaMessaged++;
    } catch (err) {
      counts.failed++;
      logEvent('scheduled.room_failed', { user: subLogTag(sub), error: err instanceof Error ? err.message : String(err) });
    }
  }
  logEvent('scheduled.evening', counts);
  return { ok: true, kind: 'scheduled', slot: 'evening', date: nightDateIST(deps.now()), ...counts };
}

/* ---------------- family side: create / revoke the link ---------------- */

export async function createAmmaLink(store: UserStore, sub: string, roomId: string): Promise<{ token: string; created: boolean } | null> {
  const room = await store.get(roomKey(sub, roomId).pk, roomKey(sub, roomId).sk);
  if (!room) return null;
  const existing = await store.get(roomAmmaLinkKey(sub, roomId).pk, roomAmmaLinkKey(sub, roomId).sk);
  if (existing && typeof existing.token === 'string') return { token: existing.token, created: false };
  const token = newAmmaToken();
  const now = new Date().toISOString();
  await store.put({ ...ammaLinkKey(token), sub, roomId, createdAt: now });
  await store.put({ ...roomAmmaLinkKey(sub, roomId), token, createdAt: now });
  return { token, created: true };
}

export async function revokeAmmaLink(store: UserStore, sub: string, roomId: string): Promise<boolean> {
  const k = roomAmmaLinkKey(sub, roomId);
  const existing = await store.get(k.pk, k.sk);
  if (!existing) return false;
  if (typeof existing.token === 'string') await store.delete(ammaLinkKey(existing.token).pk, 'LINK');
  await store.delete(k.pk, k.sk);
  return true;
}

/* ---------------- Amma side: public, token-scoped ---------------- */

async function resolveLink(store: UserStore, token: string): Promise<{ sub: string; room: RoomProfile } | null> {
  if (!TOKEN_PATTERN.test(token)) return null;
  const link = await store.get(ammaLinkKey(token).pk, 'LINK');
  if (!link || typeof link.sub !== 'string' || typeof link.roomId !== 'string') return null;
  const roomItem = await store.get(roomKey(link.sub, link.roomId).pk, roomKey(link.sub, link.roomId).sk);
  if (!roomItem) return null;
  return { sub: link.sub, room: roomItem.room as RoomProfile };
}

/** GET /amma/{token}: only what Amma's page needs. No email, no room dimensions, no history. */
export async function ammaView(deps: AmmaDeps, token: string): Promise<{ status: number; body: Record<string, unknown> }> {
  const link = await resolveLink(deps.store, token);
  if (!link) return { status: 404, body: { error: 'This link is not active. Ask your family for a new one.' } };
  const { sub, room } = link;
  const profile = await deps.store.get(userPk(sub), 'PROFILE');
  const contract = contractOf(profile);
  const date = nightDateIST(deps.now());
  const replies = (await deps.store.query(userPk(sub), `REPLY#${room.id}#${date}`))
    .map((r) => ({ reply: r.reply, at: r.at }));
  if (!contract.ammaOptedIn) {
    // Consent first: without Amma's yes, her page says so and shows nothing else.
    return { status: 200, body: { parentName: room.parentName, date, optedIn: false, replies } };
  }
  let run = await latestRun(deps.store, sub, room.id, date);
  if (!run) {
    try {
      run = (await runRoomTonight(deps, sub, room, 'amma-open')).item;
    } catch (err) {
      return { status: 200, body: {
        parentName: room.parentName, date, optedIn: true, replies,
        unavailable: `Khayal could not check tonight: ${err instanceof Error ? err.message : 'unknown error'}`,
      } };
    }
  }
  const p = run.payload as {
    decision: { risk: string; withheld: string[] | null; chosen: { titleHi: string; titleEn: string } | null };
    message: { text: string; source: string };
    voice: { audioUrl: string | null; source: string };
    weatherSource: string; contact: { channel: string };
  };
  return { status: 200, body: {
    parentName: room.parentName, date, optedIn: true, replies,
    risk: p.decision.withheld ? 'withheld' : p.decision.risk,
    action: p.decision.chosen ? { titleHi: p.decision.chosen.titleHi, titleEn: p.decision.chosen.titleEn } : null,
    messageText: p.message.text, messageSource: p.message.source,
    audioUrl: p.voice.audioUrl, voiceSource: p.voice.source,
    weatherSource: p.weatherSource, channel: p.contact?.channel ?? null,
  } };
}

export const ESCALATION: Record<AmmaReply, { family: 'not-woken' | 'in-app' | 'alerted'; textHi: string; textEn: string }> = {
  'kar-diya': { family: 'not-woken', textHi: 'Shukriya! Family ko jagaya nahi jayega. Aaram se soiye.', textEn: 'Thank you. The family will not be woken.' },
  'nahi-ho-paya': { family: 'in-app', textHi: 'Koi baat nahi. Family ko app mein bata diya hai, woh madad karenge.', textEn: 'No problem. The family has been told in the app and will help.' },
  'thand-lag-rahi-hai': { family: 'alerted', textHi: 'Family ko turant khabar di gayi hai. Kambal odh lijiye, woh jaldi sampark karenge.', textEn: 'The family has been alerted in the app right now and will contact you soon.' },
};

/** POST /amma/{token}/reply {reply}: record Amma's one tap; escalation is deterministic. */
export async function ammaReply(deps: AmmaDeps, token: string, raw: unknown): Promise<{ status: number; body: Record<string, unknown> }> {
  const link = await resolveLink(deps.store, token);
  if (!link) return { status: 404, body: { error: 'This link is not active.' } };
  const reply = (raw as { reply?: unknown } | null)?.reply;
  if (!AMMA_REPLIES.includes(reply as AmmaReply)) {
    return { status: 422, body: { errors: [`reply must be one of ${AMMA_REPLIES.join(', ')}`] } };
  }
  const now = deps.now();
  const date = nightDateIST(now);
  const at = now.toISOString();
  const esc = ESCALATION[reply as AmmaReply];
  await deps.store.put({ ...replyKey(link.sub, link.room.id, date, at), roomId: link.room.id, date, at, reply, family: esc.family });
  logEvent('amma.reply', { user: subLogTag(link.sub), reply, family: esc.family });
  return { status: 200, body: { ok: true, reply, at, family: esc.family, textHi: esc.textHi, textEn: esc.textEn } };
}
