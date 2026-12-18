# Khayal

**Door rehkar bhi, Amma ka khayal.**
*Even from far away, care for Amma.*

Khayal is a winter twin of one room. A family member sets up an ageing
parent's room once; every evening Khayal simulates tonight — sun, draughts,
heater, temperature at the bed — and gives **one clear action** before the
cold arrives. Amma hears it as a calm voice message in her language and
replies with one tap. Most nights, Khayal says almost nothing. That is the point.

| | |
|---|---|
| **Code** | https://github.com/nilaysrivastava/khayal |
| **Demo video** | _TODO: record tonight (under 3 minutes)_ |
| **Live site** | http://khayalstack-sitebucket397a1860-wk96yeidnkzj.s3-website-ap-southeast-2.amazonaws.com (S3 website hosting, Sydney — see Honesty #8) |
| **Live API** | https://ekayw9aiuj.execute-api.ap-southeast-2.amazonaws.com (`GET /health`, `POST /simulate` public demo; `/me/*` behind Cognito JWT authorizer) |
| **Public demo** | Live site `/#/demo` — no sign-in, SIMULATED banner, 60-second judge guide. Landing `/#/`, method `/#/method`, sign up `/#/signup`, your console `/#/app` (hash routing, refresh-safe on S3 website hosting) |
| **Built for** | WeMakeDevs Winter Hacks (Bharat Builds Tour), 17–20 Dec 2026, winter/festive theme, on AWS |

## Why

Every winter, adult children in another city worry about the same quiet
thing: *is Amma's room warm enough tonight?* A weather app gives the city's
temperature. Nobody tells you the temperature at her bed, in her room, with
her draughty north window — or the one ₹150 thing that would fix tonight.

Khayal is built for somebody who is not the user. The daughter operates it;
Amma benefits and never touches an app. No camera, no location tracking:
family sees room warmth, not Amma's life.

## Before / during / after

**Evening (before).** At 6pm Khayal runs an ensemble of simulated nights for
that one room — weather error and room uncertainty included — and picks one
action that helps in at least 80% of scenarios, ranked by warmth per rupee.
Family sees green/amber/red and the curve with its uncertainty band.

**Night (during).** Amma hears one voice message (Amazon Polly, Kajal,
Hindi) and taps *kar diya / nahi ho paya / thand lag rahi hai*. Escalation —
Amma first, then family, then backup — runs only when a deterministic
guardrail says so. One decision a night maximum; quiet unless red.

**Morning (after).** One tap — *theek tha / thand lagi / zyada garam* — and
Khayal calibrates that room's model against how the night actually felt.
Har raat, ye apni galti se seekhta hai. (Every night, it learns from its mistake.)

## How it works

```mermaid
flowchart LR
  FAM["Family web app<br/>(S3 website, Sydney)"] --> API["API Gateway<br/>HTTP API"]
  API --> SIM["Lambda<br/>Night Watch tools"]
  SIM --> ENG["Pure thermal engine<br/>ensemble + ranking"]
  SIM --> BR["Bedrock Nova Lite<br/>Sydney in-Region, wording only"]
  SIM --> VER["Verifier<br/>numbers + banned advice"]
  VER --> POLLY["Polly Kajal hi-IN<br/>Amma's voice message"]
  SIM --> DDB[("DynamoDB<br/>facts, consent, runs, audit")]
  EB["EventBridge<br/>18:00 + 08:00 IST"] --> SIM
  SIM --> SFN["Step Functions<br/>escalation, wait-for-ack"]
  SFN --> SNS["SNS family alerts"]
```

The engine (`engine/`) is pure TypeScript with zero cloud imports: a
lumped-capacitance room model, solar gain by window direction, draught loss,
bed-zone gradient, Monte Carlo ensemble with uncertainty band, intervention
ranking by warmth-per-rupee with paired-ensemble robustness, morning-feedback
calibration, and a deterministic guardrail (allowlist + banned advice).
Golden-value tests lock its behaviour.

Agents: the **Night Watch** agent calls deterministic tools
(`get_weather → simulate_night → rank_interventions → explain_decision`).
The LLM only words the explanation; a verifier checks every number in it
against tool outputs and rejects banned advice, falling back to a labelled
template. Policy lives in code, never in the model.

### AWS services and the job each one does

| Service | Job |
|---|---|
| S3 website hosting (Sydney) | Hosts the family web app + public demo (CloudFront denied on this new project — account verification; see Honesty) |
| API Gateway (HTTP API) | Front door for the simulate endpoint |
| Lambda | Simulation API + Night Watch agent tools |
| Bedrock (Nova Lite, `amazon.nova-lite-v1:0`, Sydney in-Region) | Words the decision behind the verifier. Wired and IAM-scoped, but invocation is currently blocked at account level (`NOT_AUTHORIZED` / "Operation not allowed" on this brand-new project) — labelled template fallback carries the message until access is granted |
| Polly (Kajal, neural, hi-IN, Sydney) | Amma's voice message — **live and verified**: smoke runs produced real Kajal MP3s in the voice bucket with presigned URLs |
| DynamoDB | Room facts, consent, idempotent nightly runs, calibration, audit log |
| Step Functions | Escalation chain: Amma → family → backup, wait-for-ack, failsafe |
| EventBridge | Nightly 18:00 IST simulation, 08:00 IST morning check-in |
| SNS / S3 | Family alerts / voice files (30-day expiry) |
| CDK | Whole stack as code (`infra/`), **deployed 18 Dec 2026 to ap-southeast-2** (KhayalStack) |

## Run it locally (no AWS credentials needed)

```bash
npm install
npm test          # engine golden + backend/agent + weather-mapping tests (63 tests)
npm run dev       # family view; simulated demo night by default, "Live tonight" for real weather
npm run smoke     # tests + typecheck + production build
```

## Accounts, isolation, saved state (WristHeat-style)

Real sign-up/login with **Amazon Cognito** (user pool `khayal-users`,
Sydney): email + password, email verification code, forgot-password,
in-page SRP auth (`amazon-cognito-identity-js`, no hosted-UI redirect —
works from the S3 site origin). The public demo needs no account and is
labelled SIMULATED; signed-in users get their own console at `/#/app`.

Isolation is enforced server-side, never by the client: API Gateway's JWT
authorizer validates the Cognito ID token on every `/me/*` route, the
Lambda derives `userId` only from the token's `sub` claim, and every
DynamoDB item is keyed `pk=USER#<sub>` (profile, rooms, history, runs).
A client-supplied userId is rejected. Verified live 18 Dec 2026: two test
users, user B saw zero of user A's rooms/history and could not delete A's
room; unauthenticated `/me` returns 401; test users were deleted after.

Saved per user: profile + language, multiple rooms, tonight decisions,
morning-check-in history + calibration, Khayal Contract approvals, family
circle. Settings offers JSON export and account deletion (data + Cognito
user). Frontend build needs `VITE_API_BASE`, `VITE_COGNITO_USER_POOL_ID`,
`VITE_COGNITO_CLIENT_ID`, `VITE_AWS_REGION=ap-southeast-2` (see
`frontend/.env.example`); `scripts/deploy-frontend.sh` publishes to S3.

## Live weather (and why the demo night is the default)

The family view has two weather modes, switched by a toggle at the top:

- **Demo night (simulated) — the default.** A fixed Lucknow December-night
  fixture. This is deliberate: judges and the demo video need the same RED
  night and the same one fix every time, whatever the real weather does.
- **Live tonight.** Fetches tonight's real hourly forecast from
  [Open-Meteo](https://open-meteo.com) (no API key) for Lucknow
  (26.85, 80.95), cuts out the 18:00 → 08:00 window in Asia/Kolkata time,
  and re-runs the same engine on it. The UI shows the source, coordinates,
  window and fetch time. The room profile is still the simulated demo room —
  only the weather becomes real.

If the live fetch fails for any reason (offline, HTTP error, malformed
data), Khayal falls back to the simulated demo night **and says so on
screen**, with the reason and a retry button. No silent fallback, ever.
The fetch/mapping code lives in `frontend/src/weather.ts`; the engine stays
pure and network-free. Mapping is unit-tested against a canned Open-Meteo
response (`frontend/tests/weather.test.ts`) — tests never touch the network.

## Platform features (18 Dec upgrade)

- **7-night outlook**: per-night green/amber/red chips + min bed temp
  (live Open-Meteo in live mode; labelled simulated extension in demo mode).
- **Room profiler**: guided 5-step setup (size, window, draught, heater,
  bedding), persisted on-device, demo-room reset.
- **What-if sandbox**: sliders for outside temp, draught, heater hours with
  live re-simulation, labelled as not changing tonight.
- **History & calibration log**: morning check-ins persisted, predicted-vs-felt
  accuracy; seeded past nights labelled simulated.
- **Khayal Contract**: consent copy, Amma opt-in, approvals counter —
  after family approves the same fix twice, Khayal may ask to remind Amma
  directly without waking family.
- **Family circle escalation**: Amma → family → backup timeline with
  quiet-hours rule, reacting to Amma's reply.
- **Hindi/Hinglish ↔ English toggle**, **share-tonight card** (Web Share /
  clipboard), toasts, skeletons, labelled error states.
- UI: Framer Motion (`motion`) + Lucide icons, 21st.dev-style components
  implemented in-code, Senior-Care design system (Accessible & Ethical +
  Soft UI Evolution, large type/touch, reduced-motion respected).
- The deployed site calls the live Lambda (`VITE_API_URL` baked at build)
  and badges the engine source; any API failure falls back to the local
  engine with the reason shown.

## Winner-pattern alignment (18 Dec)

Studied WristHeat, JunkSnap, The Vayu Project, Suraksha and Beacon Night
Shift frontends/write-ups and aligned Khayal's framing (patterns only, no
copied code/assets/text): plain question as hero claim, "Needs action
tonight" verdict above the fold, public no-sign-in demo with a 60-second
judge path (Tonight → Amma hears it → Morning learns → Live vs demo →
Method), provenance/freshness labels beside numbers, and an explicit
live-now / demo-here / next-in-production section in the app. Winners do
not call themselves prototypes; they claim a deployed product and earn it
with method, limits, blockers and test evidence — Khayal now does the same.

## Honesty

1. **Estimate hai, thermometer nahi.** Khayal estimates tonight's bed-zone
   temperature from a thermal model and a forecast. It does not measure the room.
2. The shaded band is the honest answer. Anyone showing you a single exact
   number for a room they have never measured is guessing with confidence.
3. 13°C / 16°C are planning thresholds for an older person's bedroom, not
   medical advice, diagnosis, or a guarantee of safety.
4. The demo **room** is SIMULATED in both modes and labelled so in the UI.
   The default night is a simulated fixture (reproducible demo); "Live
   tonight" uses the real Open-Meteo hourly forecast for Lucknow, with
   source, window and fetch time displayed. If live weather cannot be
   fetched, the UI falls back to the simulated night and says so — the
   fallback is never silent.
5. Khayal only recommends from a fixed allowlist. It will never suggest an
   angithi, a gas heater in a sealed room, or a heater unattended all night.
   That policy is deterministic code with tests, not the model's discretion.
6. If Bedrock is unavailable, messages come from a template and say so.
   No silent fallback.
7. We do not claim any prevented illness or measured impact. Yet.
8. The live site is S3 website hosting over HTTP in Sydney. CloudFront
   (HTTPS) was attempted first and denied — "Your account must be
   verified before you can add new CloudFront resources" — on this
   brand-new project. We kept the honest URL rather than fake HTTPS.

## Known limits

- Deployed to Sydney (ap-southeast-2, the project's selected Region) on
  18 Dec 2026: Lambda + HTTP API + DynamoDB + S3 (site + voice) +
  EventBridge + Step Functions + SNS, all CDK. Deploy smoke passes
  (`scripts/deploy-smoke.sh`): health, RED decision, seal-window-gap,
  DynamoDB persistence, live Polly Kajal voice.
- Bedrock invocation is blocked at account level on this brand-new
  project (`authorizationStatus: NOT_AUTHORIZED`); the real Converse
  client is wired and will take over automatically once access is
  granted. Until then every message is the labelled template — by design,
  never silent.
- Accounts are live (Cognito, below), but scheduled 6pm runs still do not iterate stored user rooms yet — tonight's run happens when you open the app (or via the API). Wiring EventBridge to stored rooms is next.
- No SNS SMS to Indian numbers (DLT/origination friction); in-app + voice
  message carries the demo.
- Amma replies by tap buttons; live Transcribe voice reply is a stretch goal.
- One room per parent, by design. Whole-house modelling is out of scope.
- Thermal parameters are literature-typical defaults, calibrated per room
  from morning feedback — not yet validated against instrumented rooms.
- Live weather is wired in the frontend only, for the demo room's city
  (Lucknow coordinates). The room profile remains simulated, and the Lambda
  handler still receives weather from its caller rather than fetching it
  server-side; per-family city/coordinates are future work.

## Repository

```
engine/     pure thermal model, ensemble, ranking, guardrail, calibration + golden tests
contracts/  JSON schema + labelled SIMULATED demo room fixture
frontend/   Vite + React family view: animated room, ensemble chart, decision card,
            live Open-Meteo weather toggle (src/weather.ts) + mapping tests
backend/    Lambda simulate handler + Night Watch agent, verifier, template fallback
infra/      CDK stack (ap-southeast-2, deployed) + deploy smoke-test notes
docs/       dated decision log
scripts/    smoke.sh — tests + typecheck + build
```

## AI tools used

- **Muse (Bubu)** for research into previous winners' repos, design, and code.
- **Amazon Bedrock (Nova Lite)** at runtime, only to word the decision from
  logged facts, behind a verifier with a labelled template fallback.
