import { describe, expect, it } from 'vitest';
import demo from '../../contracts/demo-room.json';
import { MockLlm, runNightWatch, verifyExplanation, type LlmClient } from '../src/agent.js';
import { simulateHandler } from '../src/handler.js';
import type { NightWeather, RoomProfile } from '../../engine/src/index.js';

const room = demo.room as RoomProfile;
const weather = demo.weather as NightWeather;

describe('Night Watch agent', () => {
  it('mock LLM explanation passes verification', async () => {
    const { decision, message } = await runNightWatch(room, weather, new MockLlm());
    expect(message.verified).toBe(true);
    // The local mock is labelled as a mock, never passed off as Bedrock.
    expect(message.source).toBe('mock-llm');
    expect(message.checks.every((c) => c.passed)).toBe(true);
    expect(decision.chosen?.id).toBe('seal-window-gap');
  });

  it('lying LLM (invented temperature) is rejected to template fallback', async () => {
    const liar: LlmClient = { complete: async () => 'Aaj raat kamra -5°C ho jayega, angithi jala lo.' };
    const { message } = await runNightWatch(room, weather, liar);
    expect(message.source).toBe('template-fallback');
    expect(message.problems.length).toBeGreaterThan(0);
    expect(message.text).not.toContain('angithi');
  });

  it('no LLM means labelled template fallback, never silent', async () => {
    const { message } = await runNightWatch(room, weather, null);
    expect(message.source).toBe('template-fallback');
    expect(message.problems.join(' ')).toMatch(/labelled/);
  });

  it('verifier flags out-of-range claims', async () => {
    const { decision } = await runNightWatch(room, weather, null);
    expect(verifyExplanation('Kamra 30°C rahega', decision).length).toBeGreaterThan(0);
  });
});

describe('simulate handler', () => {
  it('returns decision and is idempotent per room per night', async () => {
    const body = JSON.stringify({ room, weather, date: '2026-12-18' });
    const first = await simulateHandler({ body });
    const second = await simulateHandler({ body });
    expect(first.statusCode).toBe(200);
    const a = JSON.parse(first.body); const b = JSON.parse(second.body);
    expect(a.decision.chosen.id).toBe('seal-window-gap');
    expect(a.simulated).toBe(true);
    expect(b.idempotentReplay).toBe(true);
  });

  it('rejects malformed input', async () => {
    expect((await simulateHandler({ body: 'not json' })).statusCode).toBe(400);
    expect((await simulateHandler({ body: '{}' })).statusCode).toBe(400);
    const bad = JSON.stringify({ room: { ...room, roomLengthM: 99 }, weather });
    expect((await simulateHandler({ body: bad })).statusCode).toBe(422);
  });
});

import { BedrockLlm, synthesizeVoice } from '../src/aws-clients.js';
import { BEDROCK_MODEL_ID, POLLY_VOICE } from '../src/agent.js';

describe('Sydney retarget + AWS clients (fakes, no network)', () => {
  it('uses in-Region Nova Lite and Kajal neural hi-IN in ap-southeast-2', () => {
    expect(BEDROCK_MODEL_ID).toBe('amazon.nova-lite-v1:0');
    expect(POLLY_VOICE).toEqual({ voiceId: 'Kajal', engine: 'neural', languageCode: 'hi-IN', region: 'ap-southeast-2' });
  });

  it('BedrockLlm parses Converse text and sends the Sydney model id', async () => {
    let sentModel = '';
    const fake = {
      send: async (cmd: { input: { modelId: string } }) => {
        sentModel = cmd.input.modelId;
        return { output: { message: { content: [{ text: 'Amma, bistar ke paas 11.5°C ho sakta hai.' }] } } };
      },
    };
    const llm = new BedrockLlm(fake as never);
    await expect(llm.complete('prompt')).resolves.toContain('11.5°C');
    expect(sentModel).toBe('amazon.nova-lite-v1:0');
  });

  it('Polly without a bucket is a labelled fallback, never a fake URL', async () => {
    const voice = await synthesizeVoice('Namaste Amma', 'room#2026-12-18', { bucket: '' });
    expect(voice.source).toBe('fallback');
    expect(voice.audioUrl).toBeNull();
    expect(voice.problems.join(' ')).toMatch(/labelled fallback/);
  });

  it('GET /health reports region/model/voice', async () => {
    const res = await simulateHandler({ rawPath: '/health', requestContext: { http: { method: 'GET', path: '/health' } } }, null);
    expect(res.statusCode).toBe(200);
    const body = JSON.parse(res.body);
    expect(body).toMatchObject({ ok: true, region: 'ap-southeast-2', bedrockModelId: 'amazon.nova-lite-v1:0' });
    expect(body.polly.voiceId).toBe('Kajal');
    // No "enabled" flag that could be read as "Bedrock is live".
    expect(body.bedrockEnabled).toBeUndefined();
    expect(body.bedrock.messages).toMatch(/template-fallback/);
  });

  it('DynamoDB-style store gives idempotent replay across handler calls', async () => {
    const stored = new Map<string, Record<string, unknown>>();
    const store = {
      get: async (k: string) => stored.get(k) ?? null,
      putIfAbsent: async (k: string, v: Record<string, unknown>) => {
        if (stored.has(k)) return false;
        stored.set(k, v);
        return true;
      },
    };
    const body = JSON.stringify({ room: { ...room, id: 'store-test-room' }, weather, date: '2026-12-19' });
    const first = await simulateHandler({ body }, null, { store, voice: null });
    const second = await simulateHandler({ body }, null, { store, voice: null });
    expect(JSON.parse(first.body).persistence).toBe('dynamodb');
    expect(JSON.parse(first.body).voice.source).toBe('fallback');
    expect(JSON.parse(second.body).idempotentReplay).toBe(true);
  });

  it('rejects weather without provenance or with wrong length', async () => {
    const noSource = JSON.stringify({ room: { ...room, id: 'bad-weather' }, weather: { ...weather, source: '' } });
    expect((await simulateHandler({ body: noSource }, null)).statusCode).toBe(422);
    const short = JSON.stringify({ room: { ...room, id: 'bad-weather-2' }, weather: { ...weather, hourlyOutdoorC: [1, 2] } });
    expect((await simulateHandler({ body: short }, null)).statusCode).toBe(422);
  });
});
