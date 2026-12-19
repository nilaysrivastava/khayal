# Khayal ख़याल

**Door rehkar bhi, Amma ka khayal.** *Even from far away, care for Amma.*

**Will Amma's room be warm enough tonight?** Khayal is a winter twin of one
room. A daughter in Bengaluru sets up her mother's Lucknow bedroom once. Every
evening at 6pm Khayal simulates the night ahead (sun, draughts, heater,
temperature at the bed) and picks **one action** before the cold arrives. On a
red night Amma hears it as a calm Hindi voice message and replies with one tap.
On most nights Khayal says nothing, and that is by design.

| | |
|---|---|
| **Demo video** | _TODO: YouTube link (under 3 min, opens signed-out)_ |
| **App (HTTPS)** | https://ekayw9aiuj.execute-api.ap-southeast-2.amazonaws.com/ — served by API Gateway + Lambda, see [why](#honesty) |
| **Public demo** | [`/#/demo`](https://ekayw9aiuj.execute-api.ap-southeast-2.amazonaws.com/#/demo): no sign-in, real recorded night, labelled |
| **Amma's phone (demo)** | [`/#/amma/demo`](https://ekayw9aiuj.execute-api.ap-southeast-2.amazonaws.com/#/amma/demo) |
| **API** | `GET /health`, `POST /simulate` (public); `/me/*` behind a Cognito JWT authorizer; `/amma/{token}` (token-scoped) |
| **Code** | https://github.com/nilaysrivastava/khayal · 90+ tests · `npm run smoke` |
| **Built for** | WeMakeDevs Winter Hacks (Bharat Builds Tour), 17–20 Dec 2026, on AWS (Sydney, ap-southeast-2) |

![Khayal landing: the plain question, and the verdict for a real recorded night](docs/images/landing.jpg)

## Judge this in 60 seconds

1. Open **`/#/demo`**. The verdict is above the fold: **RED, 12.2°C at the bed,
   one fix: seal the window gap, ₹150, +1.2°C**. The night is real:
   **Lucknow, 19 Dec 2025, exactly one year ago tonight**, hourly temperatures
   from the Open-Meteo historical archive. The room is a labelled simulation.
2. Press **Dry-run** to see the dashed line re-simulated with the fix. Open
   **"Why not the others?"** for the warmth-per-rupee ranking.
3. In *Amma hears it*, press **Open Amma's phone (demo)**. A phone-sized window
   opens with one message, a **Suniye** button and three big buttons. Tap
   **Thand lag rahi hai**: the family timeline in the first window updates.
4. Open **"AI in a cage"**. Rules and physics chose the fix. The model may only
   word it, and a verifier rejects any invented number, price or second action.
5. Flip **Live tonight** to switch to the real Open-Meteo forecast for the
   room's city. The 7-night strip is the real recorded week. Only some nights
   are red, and Khayal only speaks on those.

![The demo: the answer first — risk, temperature at the bed, one fix, provenance chips, sticky sections](docs/images/demo-tonight.jpg)

## Why

A city forecast says 9°C outside. It does not tell you it will be 12°C at
Amma's bed, beside a draughty north window, or that ₹150 of foam tape fixes
most of it.

- **18°C** is WHO's healthy-home guideline for the cold season, and WHO adds that
  older people may need a warmer home
  ([WHO Housing & Health Guidelines, 2018](https://www.ncbi.nlm.nih.gov/books/NBK535294/)).
  Khayal plans against 16°C and 13°C at the bed.
- **About 800 deaths a year** in India are recorded as "exposure to cold" (NCRB,
  2013–2022 average), which researchers consider an undercount
  ([The Wire](https://thewire.in/environment/over-800-died-every-year-average-exposure-to-the-cold)).
- **Mild cold does more harm than cold waves.** Most temperature-linked deaths in
  India come from moderate cold, not extremes
  ([Mongabay India, on a Lancet Planetary Health study](https://india.mongabay.com/2019/02/mildly-cold-weather-more-devastating-than-extreme-temperatures-finds-study/)).
  An 11–13°C night falls below every cold-wave alert.

Khayal is built for someone who is not its user: the daughter operates it and
Amma benefits. It uses no camera and no location tracking. The family sees how
warm the room is, not what Amma does all day.

## One night, three moments

**Evening (before).** At 18:00 IST EventBridge runs every stored room. The
Lambda fetches tonight's Open-Meteo forecast for the room's city, simulates 120
versions of the night (with weather error and room uncertainty), and picks at
most one allowlisted fix. The fix must help in at least 80% of those paired
nights and is ranked by warmth per rupee. A green night is silent. On an amber
night the tip waits in the family app. On a red night the family approves the
fix first.

**Night (during).** Amma opens the one link the family sent her once. She needs
no account, password or app. She sees one message, hears it in Amazon Polly's
Hindi voice (Kajal), and taps *kar diya*, *nahi ho paya* or *thand lag rahi
hai*. Her tap is recorded and the family app shows it. *Thand lag rahi hai*
flags the family. *Kar diya* means nobody is woken.

![Amma's phone: one message, one voice button, three big replies](docs/images/amma-phone.jpg)

**Morning (after).** One tap (*theek tha / thand lagi / zyada garam*), or better,
a ₹200 thermometer reading at the bed (**MEASURED**), calibrates that room's
heat-loss factor. Each step is bounded, so one odd night cannot wreck the
model. *Har raat, ye apni galti se seekhta hai.* (Every night, it learns from its mistake.)

## The rules it holds (each one is code with a test)

| Rule | Where | Test |
|---|---|---|
| **Code decides, AI only words.** Physics and an allowlist choose the fix. Bedrock may reword it, and a verifier rejects any temperature or ₹ amount the tools did not produce, a different or second action, or banned advice. If a check fails, the template goes out and is labelled. | `backend/src/agent.ts` | `backend/tests/trust.test.ts` (lying drafts) |
| **Never silent about provenance.** Every number is RECORDED, LIVE, SIMULATED or MEASURED, and every message is labelled Bedrock, template or mock. | UI badges, API `message.source` | `backend/tests/backend.test.ts` |
| **Withhold below evidence.** If the forecast is more than 12 h old, the night is incomplete, or the ensemble spread is above 6°C, Khayal gives no advice and says why. | `engine/src/policy.ts` `checkEvidence` | `engine/tests/engine.test.ts` |
| **Quiet unless red.** Green: silent. Amber: shown in the app only. Red: family first. | `planContact` | engine tests |
| **Consent before side effects.** Without Amma's opt-in her link shows nothing and she is never messaged. | `planContact`, `ammaView` | engine and trust tests |
| **Khayal Contract.** After the family approves the same fix twice, Amma hears it directly and nobody is woken. | `planContact` | engine tests |
| **Never dangerous advice.** No angithi, no gas heater in a closed room, no heater left on all night. | `engine/src/guardrail.ts` | engine tests |
| **A changed input is never a stale answer.** Run keys include a hash of every input that changes the result. | `backend/src/handler.ts` | `trust.test.ts`, deploy smoke |
| **Isolation is server-side.** The user id comes only from the JWT `sub`, and every item is keyed `USER#<sub>`. | `backend/src/user-data.ts` | `backend/tests/auth.test.ts` |

![AI in a cage: who wrote the message and every check it passed](docs/images/ai-cage.jpg)

## How it works

```mermaid
flowchart LR
  FAM["Family web app<br/>(HTTPS via API Gateway)"] --> API["API Gateway<br/>HTTP API"]
  AMMA["Amma's link<br/>(no login)"] --> API
  EB["EventBridge<br/>18:00 IST"] --> SIM
  API --> SIM["Lambda<br/>Night Watch"]
  API --> SITE["Lambda<br/>site (HTTPS app)"]
  SITE --> S3S[("S3 site bucket")]
  SIM --> OM["Open-Meteo<br/>forecast, server-side"]
  SIM --> ENG["Pure thermal engine<br/>ensemble · ranking · policy"]
  SIM --> BR["Bedrock Nova Lite<br/>wording only"]
  BR --> VER["Verifier<br/>numbers · ₹ · action · banned"]
  VER --> POLLY["Polly Kajal hi-IN<br/>Amma's voice"]
  SIM --> DDB[("DynamoDB<br/>rooms · runs · replies · consent")]
  API --> COG["Cognito<br/>JWT authorizer"]
```

The engine (`engine/`) is pure TypeScript with no cloud imports. It contains
the room heat model, sun gain by window direction, draught loss, the
bed-to-room temperature gap, a seeded ensemble of 120 nights, intervention
ranking, the contact policy, evidence thresholds, calibration, and the
Open-Meteo mapping that the browser and the Lambda share. Golden-value tests
lock its behaviour on the recorded night.

### AWS services and the job each one does

| Service | Job |
|---|---|
| **API Gateway (HTTP API)** | One HTTPS front door: the app, the public demo API, `/me/*` behind the Cognito JWT authorizer, and Amma's token-scoped routes. Throttled at 10 rps (burst 20) to protect the Bedrock/Polly budget |
| **Lambda** (Node 22) | `SimulateFn`: the Night Watch agent, `/me` API, Amma's page and the nightly run. `SiteFn`: serves the built app over HTTPS |
| **EventBridge** | 18:00 IST nightly run over every stored room, idempotent per room per night |
| **Amazon Bedrock** (Nova Lite, Sydney in-Region) | Words the decision only, behind the verifier |
| **Amazon Polly** (Kajal, neural, hi-IN) | Amma's voice message, generated only on nights she will hear it |
| **DynamoDB** (single table, on-demand, PITR) | Rooms, runs, morning check-ins, contract and consent, Amma's links and replies, all keyed `USER#<sub>` |
| **Cognito** | Family sign-up and sign-in (in-page SRP), JWT for `/me/*`, account deletion |
| **S3** | Built app (site bucket); voice files (private, 30-day expiry, 12 h presigned URLs) |
| **Step Functions, SNS** | Escalation chain and family topic are deployed but not yet triggered (see Known limits) |
| **CDK** | The whole stack as code (`infra/`), deployed to ap-southeast-2 |

### Decisions (and what we rejected)

- **Recorded night instead of an invented one.** The demo replays a real past
  night (Vayu's recorded-days pattern), so the RED story is reproducible and
  every temperature is real. Rejected: a made-up fixture, which was our first
  version.
- **HTTPS via API Gateway + Lambda.** CloudFront was denied on this brand-new
  AWS project. Rejected: keeping the plain-HTTP S3 website as the main URL,
  because browsers mark it "Not secure" and block clipboard and share.
- **A link for Amma, not an app.** Rejected: SMS, which needs DLT registration
  for Indian numbers, and an app install, which Amma would not do. A revocable
  128-bit token works on any phone today.
- **Deterministic contact policy in code.** Rejected: letting the model decide
  whom to wake. Cedar was considered; the plain TypeScript policy is simpler and
  fully tested.
- **Ensemble band over a single number.** A single exact temperature for a room
  nobody has measured would claim more than we know.
- **Cost:** under $1/month at demo scale. Polly runs about $0.003 per red
  night; Bedrock costs less than $0.001 per message.

Full log: [`docs/decisions/2026-12-18-khayal-mvp.md`](docs/decisions/2026-12-18-khayal-mvp.md).

## What is live, what is demo, what is next

| Live on AWS (Sydney) | Demo here, labelled | Next in production |
|---|---|---|
| HTTPS app; Cognito accounts; per-family rooms, history and contract in DynamoDB | RECORDED night and week (Lucknow, 19–25 Dec 2025); SIMULATED room | WhatsApp/SMS delivery to Amma (DLT registration) |
| Nightly 18:00 IST run over stored rooms with server-side Open-Meteo weather | Seeded history marked "simulated seed" | Step Functions escalation triggered by Amma's reply or silence |
| Amma's link with Polly Kajal Hindi voice and one-tap replies | Amma's demo phone, in the same browser, sends nothing | Validation against instrumented rooms, then a consenting-family pilot |
| Verifier and labelled template for every message | Bedrock blocked at account level, so the template is used | CloudFront and Bedrock once the project is verified |

## Honesty

1. **Estimate hai, thermometer nahi.** Khayal estimates the bed-zone temperature
   from a thermal model and a forecast. It does not measure the room, unless
   you add a thermometer reading, which is labelled MEASURED.
2. **The shaded band is the answer.** The line is just its middle.
3. **13°C and 16°C are planning thresholds** below WHO's 18°C guideline. They
   are not medical advice, a diagnosis, or a guarantee of safety.
4. **The demo night is real; the demo room is not.** The night is
   RECORDED (Open-Meteo historical archive, Lucknow, 19 Dec 2025) and the room
   is SIMULATED. If live weather fails, the app falls back to the recorded night
   and says so on screen.
5. **Bedrock is blocked at account level** on this brand-new project
   (`NOT_AUTHORIZED`). The real Converse client and verifier are wired and
   tested with fake drafts. Until access is granted, every message is the
   labelled template.
6. **HTTPS comes from API Gateway, not CloudFront.** CloudFront creation was
   denied ("account must be verified"). The S3 website URL remains as a
   plain-HTTP mirror: http://khayalstack-sitebucket397a1860-wk96yeidnkzj.s3-website-ap-southeast-2.amazonaws.com
7. **No impact claims.** We do not claim any prevented illness or measured impact. Yet.

## Known limits

- Amma has to open her link. Delivery to her phone (WhatsApp or SMS) is next and
  needs DLT registration for Indian numbers.
- When Amma taps *thand lag rahi hai*, the family sees it in the app (the app
  polls every 20 s). The Step Functions escalation and SNS topic are deployed
  but no route starts them yet.
- The nightly run lists rooms with a DynamoDB Scan. That is fine at pilot
  scale; a GSI is the next step.
- Thermal parameters are typical values from the literature, calibrated per room
  from morning feedback. They are not yet validated against instrumented rooms.
- Live weather covers 25 north- and central-Indian cities (city-centre
  coordinates). Khayal refuses a city it has no coordinates for instead of
  guessing.
- One room per parent by design. Whole-house modelling is out of scope.

## Run it locally (no AWS credentials needed)

```bash
npm install && (cd backend && npm install)
npm test          # engine, backend, trust, site, weather tests
npm run dev       # landing, /#/demo, /#/amma/demo; local engine, no API needed
npm run smoke     # tests + production build
```

Deploy (`infra/README.md`): `cdk deploy`, build with `VITE_API_BASE` and the
Cognito ids, `scripts/deploy-frontend.sh`, then `scripts/deploy-smoke.sh <ApiUrl>`.
The smoke script checks health, the RED decision, verifier output, stale-cache
safety, the Amma route, and the HTTPS app shell and its headers.

## Repository

```
engine/     pure model: thermal, ensemble, ranking, guardrail, contact policy, evidence, calibration, Open-Meteo mapping, cities
contracts/  room schema + demo fixture (SIMULATED room, RECORDED night and week)
frontend/   Vite + React: landing, demo console, Amma's page, accounts, settings
backend/    Lambdas: Night Watch + verifier, /me API, Amma links and replies, nightly run, HTTPS site
infra/      CDK stack (ap-southeast-2)
docs/       decision log, write-up, video script, blog draft, screenshots
scripts/    smoke, deploy-frontend, deploy-smoke
```

## AI tools used

- **Muse (Bubu)**: research into previous winners' repos, design and code.
- **Claude Code (Claude Opus)**: audit against past winners, the trust fixes
  (verifier, stale-cache bug), recorded-night data, Amma's link, the nightly
  run, HTTPS serving, tests and docs.
- **Amazon Bedrock (Nova Lite)** at runtime, only to word the decision from
  logged facts, behind the verifier with a labelled template fallback.
