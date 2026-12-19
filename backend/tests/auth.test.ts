import { describe, expect, it } from 'vitest';
import demo from '../../contracts/demo-room.json';
import { simulateHandler, type LambdaEvent } from '../src/handler.js';
import {
  createMemoryUserStore, extractSub, historyKey, profileKey, roomKey,
  runKeyFor, userPk, validateHistoryEntry, validateProfilePatch,
} from '../src/user-data.js';
import type { NightWeather, RoomProfile } from '../../engine/src/index.js';

const room = demo.room as RoomProfile;
const weather = demo.weather as NightWeather;
const SUB_A = '11111111-2222-3333-4444-555555555555';
const SUB_B = 'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee';

const authEvent = (
  method: string, path: string, sub: string | null, body?: unknown,
): LambdaEvent => ({
  rawPath: path,
  body: body === undefined ? undefined : JSON.stringify(body),
  requestContext: {
    http: { method, path },
    ...(sub ? { authorizer: { jwt: { claims: { sub } } } } : {}),
  },
});

describe('user-scoping keys + claim extraction', () => {
  it('builds pk=USER#<sub> keys for profile/room/history/run', () => {
    expect(userPk(SUB_A)).toBe(`USER#${SUB_A}`);
    expect(profileKey(SUB_A)).toEqual({ pk: `USER#${SUB_A}`, sk: 'PROFILE' });
    expect(roomKey(SUB_A, 'r1')).toEqual({ pk: `USER#${SUB_A}`, sk: 'ROOM#r1' });
    expect(historyKey(SUB_A, '2026-12-18', 'checkin'))
      .toEqual({ pk: `USER#${SUB_A}`, sk: 'HISTORY#2026-12-18#checkin' });
    expect(runKeyFor(SUB_A, 'r1', '2026-12-18'))
      .toEqual({ pk: `USER#${SUB_A}`, sk: 'RUN#r1#2026-12-18' });
    expect(roomKey(SUB_A, 'r1').pk).not.toBe(roomKey(SUB_B, 'r1').pk);
  });

  it('extractSub only trusts JWT claims sub', () => {
    expect(extractSub({ sub: SUB_A })).toBe(SUB_A);
    expect(extractSub(undefined)).toBeNull();
    expect(extractSub({})).toBeNull();
    expect(extractSub({ sub: '  ' })).toBeNull();
    expect(extractSub({ sub: 'a#b' })).toBeNull();
  });

  it('401 on /me routes when claims are missing', async () => {
    const store = createMemoryUserStore();
    for (const [method, path] of [
      ['GET', '/me'], ['PUT', '/me/profile'], ['GET', '/me/rooms'],
      ['POST', '/me/simulate'], ['DELETE', '/me'], ['GET', '/me/export'],
    ] as const) {
      const res = await simulateHandler(authEvent(method, path, null, {}), null, { userStore: store });
      expect(res.statusCode, `${method} ${path}`).toBe(401);
    }
  });
});

describe('profile + history validation', () => {
  it('accepts a valid profile patch, rejects userId and junk', () => {
    expect(validateProfilePatch({
      displayName: 'Priya', language: 'hinglish',
      contract: { optedIn: true, approvals: 2, quietNights: 5 },
      family: [{ name: 'Bhaiya', role: 'backup' }],
      preferences: { quietHours: '22-07' },
    })).toEqual([]);
    expect(validateProfilePatch({ userId: SUB_B, displayName: 'X' }).join(' ')).toMatch(/unknown field: userId/);
    expect(validateProfilePatch({}).length).toBeGreaterThan(0);
    expect(validateProfilePatch({ language: 'fr' }).length).toBeGreaterThan(0);
    expect(validateProfilePatch({ displayName: 'x'.repeat(81) }).length).toBeGreaterThan(0);
    expect(validateProfilePatch({ preferences: { blob: 'x'.repeat(9000) } }).join(' ')).toMatch(/too large/);
    expect(validateProfilePatch({ contract: { optedIn: 'yes' } }).length).toBeGreaterThan(0);
  });

  it('validates history entries (date, predictedMinC, feedback, simulated)', () => {
    const ok = { date: '2026-12-18', predictedMinC: 13.4, feedback: 'thand-lagi', simulated: false };
    expect(validateHistoryEntry(ok)).toEqual([]);
    expect(validateHistoryEntry({ ...ok, date: '18-12-2026' }).length).toBeGreaterThan(0);
    expect(validateHistoryEntry({ ...ok, predictedMinC: 'cold' }).length).toBeGreaterThan(0);
    expect(validateHistoryEntry({ ...ok, feedback: 'fine' }).length).toBeGreaterThan(0);
    expect(validateHistoryEntry({ ...ok, simulated: 'no' }).length).toBeGreaterThan(0);
  });
});

describe('/me routes (in-memory store, two users)', () => {
  it('profile, rooms, history are scoped per user', async () => {
    const store = createMemoryUserStore();
    const deps = { userStore: store, voice: null };

    let res = await simulateHandler(authEvent('PUT', '/me/profile', SUB_A, {
      displayName: 'Priya', language: 'hi',
      contract: { optedIn: true, approvals: 1, quietNights: 3 },
      family: [{ name: 'Bhaiya' }], preferences: { voice: true },
    }), null, deps);
    expect(res.statusCode).toBe(200);

    res = await simulateHandler(authEvent('POST', '/me/rooms', SUB_A, { room }), null, deps);
    expect(res.statusCode).toBe(201);
    res = await simulateHandler(authEvent('POST', '/me/history', SUB_A, {
      entry: { date: '2026-12-17', predictedMinC: 13.4, feedback: 'thand-lagi', simulated: false },
    }), null, deps);
    expect(res.statusCode).toBe(201);

    const meA = JSON.parse((await simulateHandler(authEvent('GET', '/me', SUB_A), null, deps)).body);
    expect(meA.profile).toMatchObject({ displayName: 'Priya', language: 'hi' });
    expect(meA.contract.optedIn).toBe(true);
    expect(meA.rooms).toHaveLength(1);
    expect(meA.rooms[0].id).toBe(room.id);
    expect(meA.history).toHaveLength(1);
    expect(meA.history[0].feedback).toBe('thand-lagi');

    // User B sees none of A's data, even asking for the same room id.
    const meB = JSON.parse((await simulateHandler(authEvent('GET', '/me', SUB_B), null, deps)).body);
    expect(meB.profile.displayName).toBeNull();
    expect(meB.rooms).toEqual([]);
    expect(meB.history).toEqual([]);
    const delB = await simulateHandler(
      authEvent('DELETE', `/me/rooms/${room.id}`, SUB_B), null, deps,
    );
    expect(JSON.parse(delB.body).existed).toBe(false);
    const meAAfter = JSON.parse((await simulateHandler(authEvent('GET', '/me', SUB_A), null, deps)).body);
    expect(meAAfter.rooms).toHaveLength(1);
  });

  it('room PUT/DELETE + validation errors', async () => {
    const store = createMemoryUserStore();
    const deps = { userStore: store, voice: null };
    const bad = await simulateHandler(authEvent('POST', '/me/rooms', SUB_A, {
      room: { ...room, roomLengthM: 99 },
    }), null, deps);
    expect(bad.statusCode).toBe(422);
    const put = await simulateHandler(
      authEvent('PUT', `/me/rooms/${room.id}`, SUB_A, { room: { ...room, city: 'Kanpur' } }),
      null, deps,
    );
    expect(put.statusCode).toBe(201);
    const mismatch = await simulateHandler(
      authEvent('PUT', '/me/rooms/other-id', SUB_A, { room }), null, deps,
    );
    expect(mismatch.statusCode).toBe(422);
    const rooms = JSON.parse(
      (await simulateHandler(authEvent('GET', '/me/rooms', SUB_A), null, deps)).body,
    );
    expect(rooms.rooms[0].city).toBe('Kanpur');
    const del = await simulateHandler(
      authEvent('DELETE', `/me/rooms/${room.id}`, SUB_A), null, deps,
    );
    expect(JSON.parse(del.body)).toMatchObject({ ok: true, existed: true });
  });

  it('POST /me/simulate persists RUN + run-history scoped to user, idempotent', async () => {
    const store = createMemoryUserStore();
    const deps = { userStore: store, voice: null };
    const body = { room, weather, date: '2026-12-18' };
    const first = await simulateHandler(authEvent('POST', '/me/simulate', SUB_A, body), null, deps);
    expect(first.statusCode).toBe(200);
    const payload = JSON.parse(first.body);
    expect(payload.decision.chosen.id).toBe('seal-window-gap');
    expect(payload.persistence).toBe('dynamodb');

    const items = await store.query(userPk(SUB_A));
    const sks = items.map((i) => i.sk).sort();
    expect(sks[0]).toBe(`HISTORY#2026-12-18#run-${room.id}`);
    // Run key carries an input hash, so a changed room/forecast is never a stale replay.
    expect(sks[1]).toMatch(new RegExp(`^RUN#${room.id}#2026-12-18#[0-9a-f]{16}$`));
    expect(sks).toHaveLength(2);
    expect(await store.query(userPk(SUB_B))).toEqual([]);

    const second = await simulateHandler(authEvent('POST', '/me/simulate', SUB_A, body), null, deps);
    expect(JSON.parse(second.body).idempotentReplay).toBe(true);

    // Run-history does not pollute feedback history; runs summary shows it.
    const me = JSON.parse((await simulateHandler(authEvent('GET', '/me', SUB_A), null, deps)).body);
    expect(me.history).toEqual([]);
    expect(me.runs).toHaveLength(1);
    expect(me.runs[0]).toMatchObject({ roomId: room.id, date: '2026-12-18' });
    expect(typeof me.runs[0].predictedMinC).toBe('number');
  });

  it('export returns all user data; DELETE /me wipes items + Cognito user', async () => {
    const store = createMemoryUserStore();
    const deletedUsers: string[] = [];
    const deps = {
      userStore: store, voice: null,
      deleteCognitoUser: async (u: string) => { deletedUsers.push(u); },
    };
    await simulateHandler(authEvent('PUT', '/me/profile', SUB_A, { displayName: 'Priya' }), null, deps);
    await simulateHandler(authEvent('POST', '/me/rooms', SUB_A, { room }), null, deps);
    await simulateHandler(authEvent('PUT', '/me/profile', SUB_B, { displayName: 'Other' }), null, deps);

    const exported = JSON.parse(
      (await simulateHandler(authEvent('GET', '/me/export', SUB_A), null, deps)).body,
    );
    expect(exported.profile.displayName).toBe('Priya');
    expect(exported.rooms).toHaveLength(1);
    expect(exported.items).toHaveLength(2);
    expect(exported.items.every((i: { pk: string }) => i.pk === userPk(SUB_A))).toBe(true);

    const del = await simulateHandler(authEvent('DELETE', '/me', SUB_A), null, deps);
    expect(del.statusCode).toBe(200);
    expect(JSON.parse(del.body)).toMatchObject({ ok: true, deletedItems: 2 });
    expect(deletedUsers).toEqual([SUB_A]);
    expect(await store.query(userPk(SUB_A))).toEqual([]);
    expect(await store.query(userPk(SUB_B))).toHaveLength(1);
  });

  it('public /simulate and /health stay public', async () => {
    const health = await simulateHandler(authEvent('GET', '/health', null), null);
    expect(health.statusCode).toBe(200);
    const sim = await simulateHandler(
      authEvent('POST', '/simulate', null, { room: { ...room, id: 'public-demo-room' }, weather, date: '2026-12-20' }),
      null, { voice: null, store: null },
    );
    expect(sim.statusCode).toBe(200);
    expect(JSON.parse(sim.body).decision.chosen.id).toBe('seal-window-gap');
  });
});
