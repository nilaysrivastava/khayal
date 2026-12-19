# Decision log — 18 Dec 2026

- **Name:** Khayal (ख़याल). Tagline: *door rehkar bhi, Amma ka khayal.*
  Chosen over Razai / Maa Ki Razai / Raat Bhar / Bunai: one word for care itself.
- **Stack:** TypeScript everywhere (solo builder, one language): pure engine,
  Vite+React frontend, Node Lambda handlers, CDK infra skeleton.
- **Engine first:** pure module, zero cloud imports, golden-value tests —
  copied from WristHeat's repo structure.
- **Agents:** Night Watch only for today (Profiler = guided controls in the
  demo; Saathi = voice message + tap buttons). LLM words explanations;
  deterministic tools do physics; verifier checks numbers; template fallback
  is labelled, never silent.
- **Guardrail in code, not Cedar** (cut for today, same idea, honestly labelled).
- **Bedrock:** Nova Lite via APAC inference profile `apac.amazon.nova-lite-v1:0`
  (no in-region endpoint in ap-south-1). **Polly:** Kajal neural hi-IN.
- **Demo data:** simulated Lucknow room/night, labelled SIMULATED everywhere.
  Production weather: Open-Meteo hourly with source + fetch time.
- **Cut today:** Cognito, SNS SMS (DLT), live Transcribe, whole-house model,
  real sensors, medical claims.

## Update — live weather wired (18 Dec, later)

- **Open-Meteo live weather in the frontend** (`frontend/src/weather.ts`):
  hourly `temperature_2m`, Asia/Kolkata, Lucknow (26.85, 80.95), cut to the
  fixture's 18:00→08:00 / 15-value window. Labelled `source='Open-Meteo'`,
  `simulated=false`, real `fetchedAt`. Engine untouched and still pure;
  `NightWeather` has no wind field, so wind is not fetched.
- **Default stays the simulated demo night** so the RED story is reproducible
  for judges/video; "Live tonight" is a toggle. (Checked 18 Dec morning:
  tonight's real Lucknow forecast is also RED, min bed p50 12.5°C, same
  chosen fix — but that will not always hold, hence the default.)
- **Fallback is loud, never silent:** any fetch/parse failure shows the
  simulated night with an on-screen warning, the reason, and a retry button.
- **Still simulated:** the room profile (both modes). Live fetch is
  frontend-only for the demo city; Lambda still receives weather from caller.
- Mapping unit-tested with a canned Open-Meteo payload, no network in tests
  (`frontend/tests/weather.test.ts`, 13 tests; 29 total).

## 18 Dec 2026 — platform upgrade + Sydney deploy
- UI rebuilt (Motion + Lucide, Senior-Care design system from UI UX Pro Max
  skill data; installer not run — execution-risk check — data read only).
- Platform features: 7-night outlook, profiler, sandbox, history/calibration,
  Khayal Contract, family escalation, Hindi toggle, share card, API wiring.
- Deployed KhayalStack to ap-southeast-2 via CDK. CloudFront denied (account
  verification) → S3 website hosting fallback. Polly Kajal live-verified.
  Bedrock invoke blocked account-level (NOT_AUTHORIZED) → labelled template
  fallback until access granted; real Converse client wired.

## 18 Dec 2026 — production accounts (WristHeat pattern)
Landing + public labelled demo + method + authenticated console.
Cognito SRP in-page (no hosted UI; S3 HTTP origin), JWT authorizer,
USER#<sub> DynamoDB scoping, hash routing for S3 refresh-safety.
Rejected: hosted-UI OAuth (redirect/HTTPS friction), client-supplied
userId (isolation must be server-derived), localStorage as source of
truth for signed-in users (cache only). Live smoke: signup path,
SRP login x2, room/profile/simulate/history persistence, isolation,
export, delete-account; test users cleaned up (pool empty after).

## 19 Dec 2026 — audit against past winners, trust fixes
Studied Suraksha, Beacon Night Shift, The Vayu Project, WristHeat and JunkSnap
(READMEs and live-site patterns). Changes, each with tests:
- **Recorded night replaces the invented fixture** (Vayu): Lucknow 19 Dec 2025
  from the Open-Meteo archive, plus the real week 19–25 Dec for the outlook.
  Same story on real data: RED, 12.2°C, seal the window gap, ₹150, +1.2°C.
- **Bug: stale replays.** `/simulate` cached by room id + date, so tweaking the
  room or switching to live weather on the deployed demo returned the old answer.
  Run keys now include a hash of every input that changes the answer.
- **Bug: verifier gaps.** It never checked the action, allowed invented
  temperatures within ±2.5°C, and labelled the local mock as "bedrock". Now
  every °C and ₹ must come from tool outputs, the chosen action must be named
  and no second action may be; the mock is labelled `mock-llm`.
- **Bug: outdoor temperature in the chart** came from one perturbed ensemble
  member instead of the forecast.
- **Withhold below evidence** (Vayu, JunkSnap): stale forecast, incomplete night,
  or ensemble spread > 6°C means no advice, with reasons.
- **Contact policy in code** (Suraksha, Beacon): green silent, amber app-only,
  red family-first; no opt-in means Amma is never contacted; after 2 approvals of
  the same fix Amma hears it directly and nobody is woken (Beacon's "second time,
  you are not woken").
- **Amma's link** (Suraksha, WristHeat: beneficiary ≠ operator): revocable
  token, no login, Polly voice, one-tap reply stored for the family.
- **Nightly 18:00 IST run is real**: it was a no-op before; now it covers every
  stored room with weather fetched server-side, idempotent per night.
- **HTTPS via API Gateway + site Lambda** (WristHeat's CloudFront workaround);
  the S3 HTTP URL broke clipboard/share and showed "Not secure".
- **Measured calibration**: optional thermometer reading at dawn (Vayu's
  Live / Estimate / Measured).
- **Polly audio is actually played**: the API returned the MP3 URL and the UI
  ignored it. **AI-in-a-cage panel** shows the source and every verifier check.
- Rejected: SMS delivery today (DLT), Cedar (plain policy module is simpler and
  tested), a single exact temperature (the band is the honest answer).
