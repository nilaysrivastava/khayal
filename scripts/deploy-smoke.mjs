#!/usr/bin/env node
/**
 * Post-deploy smoke test for the Khayal API (ap-southeast-2).
 * Usage: API_URL=https://<id>.execute-api.ap-southeast-2.amazonaws.com \
 *          node scripts/deploy-smoke.mjs
 *    or: node scripts/deploy-smoke.mjs https://<id>.execute-api...amazonaws.com
 * Checks GET /health and POST /simulate (demo fixture) response shape,
 * including that message/voice sources are honestly labelled.
 */
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const apiUrl = (process.argv[2] ?? process.env.API_URL ?? '').replace(/\/$/, '');
if (!apiUrl) {
  console.error('Usage: API_URL=<ApiUrl stack output> node scripts/deploy-smoke.mjs');
  process.exit(2);
}
const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const demo = JSON.parse(readFileSync(join(root, 'contracts', 'demo-room.json'), 'utf8'));

function check(name, cond, detail = '') {
  console.log(`${cond ? 'PASS' : 'FAIL'}  ${name}${detail ? `, ${detail}` : ''}`);
  if (!cond) process.exitCode = 1;
}

const healthRes = await fetch(`${apiUrl}/health`);
const health = await healthRes.json().catch(() => ({}));
check('GET /health 200', healthRes.status === 200, `status=${healthRes.status}`);
check('health region is ap-southeast-2', health.region === 'ap-southeast-2', `region=${health.region}`);
check('health model is amazon.nova-lite-v1:0', health.bedrockModelId === 'amazon.nova-lite-v1:0');
check('health reports Bedrock invoke status truthfully', /^blocked/.test(health.bedrock?.invoke ?? ''),
  `invoke=${health.bedrock?.invoke}`);
check('health voice is Kajal neural hi-IN',
  health.polly?.voiceId === 'Kajal' && health.polly?.engine === 'neural' && health.polly?.languageCode === 'hi-IN');

// Unique room id per smoke run so idempotency never masks a fresh compute.
const room = { ...demo.room, id: `smoke-${Date.now()}` };
const simRes = await fetch(`${apiUrl}/simulate`, {
  method: 'POST',
  headers: { 'content-type': 'application/json' },
  body: JSON.stringify({ room, weather: demo.weather, date: new Date().toISOString().slice(0, 10) }),
});
const sim = await simRes.json().catch(() => ({}));
check('POST /simulate 200', simRes.status === 200, `status=${simRes.status} ${JSON.stringify(sim).slice(0, 200)}`);
check('decision present with risk band', Boolean(sim.decision?.risk), `risk=${sim.decision?.risk}`);
check('chosen action is seal-window-gap (demo fixture)', sim.decision?.chosen?.id === 'seal-window-gap',
  `chosen=${sim.decision?.chosen?.id}`);
check('message verified + source labelled',
  sim.message?.verified === true && ['bedrock', 'template-fallback'].includes(sim.message?.source),  // never 'mock-llm' in prod
  `source=${sim.message?.source} problems=${JSON.stringify(sim.message?.problems ?? [])}`);
check('voice source labelled (polly URL or fallback)',
  (sim.voice?.source === 'polly' && typeof sim.voice?.audioUrl === 'string')
    || (sim.voice?.source === 'fallback' && sim.voice?.audioUrl === null),
  `voice=${sim.voice?.source} problems=${JSON.stringify(sim.voice?.problems ?? [])}`);
check('simulated room labelled; recorded night labelled', sim.simulated === true && sim.recorded === true);
check('persistence is dynamodb', sim.persistence === 'dynamodb', `persistence=${sim.persistence}`);
check('contact plan present (no opt-in -> family only)', sim.contact?.channel === 'family-only', `contact=${sim.contact?.channel}`);
check('verifier check list returned', Array.isArray(sim.message?.checks));

// Changing the room must never replay a stale answer (input-hash run keys).
const tweaked = await fetch(`${apiUrl}/simulate`, {
  method: 'POST', headers: { 'content-type': 'application/json' },
  body: JSON.stringify({ room: { ...room, draught: 'low' }, weather: demo.weather, date: new Date().toISOString().slice(0, 10) }),
}).then((r) => r.json()).catch(() => ({}));
check('tweaked room is a fresh run, not a replay', !tweaked.idempotentReplay
  && tweaked.decision?.baseline?.minBed?.p50 > sim.decision?.baseline?.minBed?.p50,
  `p50 ${sim.decision?.baseline?.minBed?.p50} -> ${tweaked.decision?.baseline?.minBed?.p50}`);

// Amma's public page refuses unknown tokens.
const amma = await fetch(`${apiUrl}/amma/not-a-real-token-000000`);
check('GET /amma/<unknown token> is 404', amma.status === 404, `status=${amma.status}`);

// HTTPS web app served by API Gateway + site Lambda.
const app = await fetch(`${apiUrl}/`);
const html = await app.text();
check('GET / serves the HTTPS app shell', app.status === 200 && /<div id="root">/.test(html), `status=${app.status}`);
check('app shell has security headers', Boolean(app.headers.get('strict-transport-security')));

console.log(process.exitCode ? 'DEPLOY SMOKE FAILED' : 'DEPLOY SMOKE OK');
