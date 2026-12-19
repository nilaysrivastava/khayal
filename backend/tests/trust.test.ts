import { describe, expect, it } from 'vitest';
import demo from '../../contracts/demo-room.json';
import { runNightWatch, verifyExplanationDetailed, type LlmClient } from '../src/agent.js';
import { simulateHandler } from '../src/handler.js';
import { createMemoryUserStore, userPk } from '../src/user-data.js';
import type { NightWeather, RoomProfile } from '../../engine/src/index.js';

const room = demo.room as RoomProfile;
const weather = demo.weather as NightWeather;
const say = (text: string): LlmClient => ({ kind: 'bedrock', complete: async () => text });

describe('AI in a cage: the verifier', () => {
  it('a faithful Bedrock draft goes out, labelled bedrock, with every check passed', async () => {
    const { decision } = await runNightWatch(room, weather, null);
    const good = `Amma, aaj raat bistar ke paas lagbhag ${decision.baseline.minBed.p50}°C ho sakta hai. Bas khidki ka gap band kar dein — ₹150 ka kaam.`;
    const { message } = await runNightWatch(room, weather, say(good));
    expect(message.source).toBe('bedrock');
    expect(message.text).toBe(good);
    expect(message.checks.length).toBeGreaterThanOrEqual(5);
  });

  it('a draft that recommends a different action is rejected (the old verifier let this through)', async () => {
    const { message } = await runNightWatch(room, weather, say('Amma, aaj raat ek aur kambal odh lijiye.'));
    expect(message.source).toBe('template-fallback');
    expect(message.rejectedDraft).toMatch(/kambal/);
    expect(message.problems.join(' ')).toMatch(/chosen action|second action/);
  });

  it('a draft that invents a plausible temperature is rejected (the old range check allowed ±2.5°C)', async () => {
    const { decision } = await runNightWatch(room, weather, null);
    const invented = decision.baseline.minBed.p50 + 0.8;
    const { message } = await runNightWatch(room, weather, say(`Amma, aaj ${invented.toFixed(1)}°C hoga, khidki ka gap band kar dein.`));
    expect(message.source).toBe('template-fallback');
    expect(message.problems.join(' ')).toMatch(/Invented/);
  });

  it('a draft that invents a price is rejected', async () => {
    const { decision } = await runNightWatch(room, weather, null);
    const r = verifyExplanationDetailed('Khidki ka gap band karein, sirf ₹20 lagenge.', decision);
    expect(r.problems.join(' ')).toMatch(/₹20/);
  });
});

describe('public /simulate never replays a stale answer', () => {
  it('same room id + date but a different room or forecast gives a fresh run', async () => {
    const date = '2026-12-19';
    const id = 'stale-check-room';
    const base = await simulateHandler({ body: JSON.stringify({ room: { ...room, id }, weather, date }) }, null, { voice: null, store: null });
    const tweaked = await simulateHandler({ body: JSON.stringify({ room: { ...room, id, draught: 'low' }, weather, date }) }, null, { voice: null, store: null });
    const warmer = await simulateHandler({ body: JSON.stringify({ room: { ...room, id }, weather: { ...weather, hourlyOutdoorC: weather.hourlyOutdoorC.map((t) => t + 6) }, date }) }, null, { voice: null, store: null });
    const a = JSON.parse(base.body); const b = JSON.parse(tweaked.body); const c = JSON.parse(warmer.body);
    expect(b.idempotentReplay).toBeUndefined();
    expect(c.idempotentReplay).toBeUndefined();
    expect(b.decision.baseline.minBed.p50).toBeGreaterThan(a.decision.baseline.minBed.p50);
    expect(c.decision.baseline.minBed.p50).toBeGreaterThan(a.decision.baseline.minBed.p50);
    const again = JSON.parse((await simulateHandler({ body: JSON.stringify({ room: { ...room, id }, weather, date }) }, null, { voice: null, store: null })).body);
    expect(again.idempotentReplay).toBe(true);
  });

  it('returns the contact plan: red + no opt-in means Amma is not contacted', async () => {
    const res = JSON.parse((await simulateHandler({ body: JSON.stringify({ room, weather, date: '2026-12-20' }) }, null, { voice: null, store: null })).body);
    expect(res.recorded).toBe(true);
    expect(res.contact.channel).toBe('family-only');
    const optIn = JSON.parse((await simulateHandler({ body: JSON.stringify({ room, weather, date: '2026-12-20', contract: { ammaOptedIn: true } }) }, null, { voice: null, store: null })).body);
    expect(optIn.contact.channel).toBe('family-first');
    const bad = await simulateHandler({ body: JSON.stringify({ room, weather, contract: { ammaOptedIn: 'yes' } }) }, null, { voice: null, store: null });
    expect(bad.statusCode).toBe(422);
  });
});

/* ---------------- Amma's link, replies, scheduled nightly run ---------------- */
const SUB = 'aaaaaaaa-1111-2222-3333-444444444444';
const auth = (method: string, path: string, body?: unknown) => ({
  rawPath: path, body: body === undefined ? undefined : JSON.stringify(body),
  requestContext: { http: { method, path }, authorizer: { jwt: { claims: { sub: SUB } } } },
});
const pub = (method: string, path: string, body?: unknown) => ({
  rawPath: path, body: body === undefined ? undefined : JSON.stringify(body), requestContext: { http: { method, path } },
});
const myRoom: RoomProfile = { ...room, id: 'amma-room', simulated: false, label: 'Amma ka kamra' };
const now = () => new Date('2026-12-19T13:30:00Z'); // 19:00 IST
let weatherCalls = 0;
const fetchWeather = async (): Promise<NightWeather> => {
  weatherCalls++;
  return { source: 'Open-Meteo', fetchedAt: now().toISOString(), simulated: false, hourlyOutdoorC: weather.hourlyOutdoorC };
};

describe('Amma link (beneficiary who never operates the app)', () => {
  it('family creates a link; Amma sees nothing until she has opted in; then tonight\'s message and one-tap reply', async () => {
    const store = createMemoryUserStore();
    const deps = { userStore: store, voice: null, fetchWeather, now };
    await simulateHandler(auth('POST', '/me/rooms', { room: myRoom }), null, deps);
    const created = JSON.parse((await simulateHandler(auth('POST', '/me/rooms/amma-room/amma-link'), null, deps)).body);
    expect(created.token).toMatch(/^[A-Za-z0-9_-]{20,}$/);
    // Idempotent: same link the second time.
    const again = JSON.parse((await simulateHandler(auth('POST', '/me/rooms/amma-room/amma-link'), null, deps)).body);
    expect(again.token).toBe(created.token);

    const before = JSON.parse((await simulateHandler(pub('GET', `/amma/${created.token}`), null, deps)).body);
    expect(before.optedIn).toBe(false);
    expect(before.messageText).toBeUndefined();

    await simulateHandler(auth('PUT', '/me/profile', { contract: { optedIn: true, approvals: 0, quietNights: 0 } }), null, deps);
    const view = JSON.parse((await simulateHandler(pub('GET', `/amma/${created.token}`), null, deps)).body);
    expect(view.optedIn).toBe(true);
    expect(view.risk).toBe('red');
    expect(view.messageText).toMatch(/khidki/);
    expect(view.weatherSource).toMatch(/Open-Meteo/);
    expect(JSON.stringify(view)).not.toMatch(/roomLengthM|email/);

    const reply = await simulateHandler(pub('POST', `/amma/${created.token}/reply`, { reply: 'thand-lag-rahi-hai' }), null, deps);
    expect(JSON.parse(reply.body).family).toBe('alerted');
    const me = JSON.parse((await simulateHandler(auth('GET', '/me'), null, deps)).body);
    expect(me.replies[0]).toMatchObject({ roomId: 'amma-room', reply: 'thand-lag-rahi-hai', family: 'alerted' });
    expect(me.ammaLinks['amma-room']).toBe(created.token);

    expect((await simulateHandler(pub('POST', `/amma/${created.token}/reply`, { reply: 'whatever' }), null, deps)).statusCode).toBe(422);
  });

  it('bad or revoked tokens get 404; deleting the room or account revokes the link', async () => {
    const store = createMemoryUserStore();
    const deps = { userStore: store, voice: null, fetchWeather, now, deleteCognitoUser: async () => undefined };
    expect((await simulateHandler(pub('GET', '/amma/not-a-real-token-aaaaaaaa'), null, deps)).statusCode).toBe(404);
    await simulateHandler(auth('POST', '/me/rooms', { room: myRoom }), null, deps);
    const { token } = JSON.parse((await simulateHandler(auth('POST', '/me/rooms/amma-room/amma-link'), null, deps)).body);
    await simulateHandler(auth('DELETE', '/me/rooms/amma-room/amma-link'), null, deps);
    expect((await simulateHandler(pub('GET', `/amma/${token}`), null, deps)).statusCode).toBe(404);
    const t2 = JSON.parse((await simulateHandler(auth('POST', '/me/rooms/amma-room/amma-link'), null, deps)).body).token;
    await simulateHandler(auth('DELETE', '/me'), null, deps);
    expect((await simulateHandler(pub('GET', `/amma/${t2}`), null, deps)).statusCode).toBe(404);
    expect(await store.query(`AMMA#${t2}`)).toEqual([]);
  });
});

describe('scheduled 6pm IST run over stored rooms (server-side live weather)', () => {
  it('runs every stored room once a night and is idempotent', async () => {
    const store = createMemoryUserStore();
    const deps = { userStore: store, voice: null, fetchWeather, now };
    await simulateHandler(auth('POST', '/me/rooms', { room: myRoom }), null, deps);
    await simulateHandler(auth('POST', '/me/rooms', { room: { ...myRoom, id: 'nowhere', city: 'Atlantis', latitude: undefined, longitude: undefined } }), null, deps);
    weatherCalls = 0;
    const first = JSON.parse((await simulateHandler({ source: 'aws.events', kind: 'scheduled', slot: 'evening' }, null, deps)).body);
    expect(first).toMatchObject({ ok: true, rooms: 2, red: 1, failed: 1, replayed: 0, date: '2026-12-19' });
    expect(weatherCalls).toBe(1); // Atlantis has no coordinates: refused, not guessed
    const second = JSON.parse((await simulateHandler({ kind: 'scheduled', slot: 'evening' }, null, deps)).body);
    expect(second.replayed).toBe(1);
    const runs = await store.query(userPk(SUB), 'RUN#amma-room#2026-12-19');
    expect(runs).toHaveLength(1);
    expect((runs[0].payload as { origin: string }).origin).toBe('scheduled');
  });
});
