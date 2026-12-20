# Khayal ख़याल

*Door rehkar bhi, Amma ka khayal.* (Even from far away, look after Amma.)

Khayal tells families whether an elderly parent's bedroom will be warm enough
tonight. Every evening at 6pm it estimates the temperature at the bed for the
whole night. If it will be too cold, the family gets one cheap fix to do before
bedtime, and the parent gets a short Hindi voice message she can answer with a
tap.

| | |
|---|---|
| App | https://ekayw9aiuj.execute-api.ap-southeast-2.amazonaws.com/ |
| Demo (no sign-in) | https://ekayw9aiuj.execute-api.ap-southeast-2.amazonaws.com/#/demo |
| Amma's phone view (demo) | https://ekayw9aiuj.execute-api.ap-southeast-2.amazonaws.com/#/amma/demo |
| Video | https://www.youtube.com/watch?v=Dld0lm6Kw9I |

![Landing page](docs/images/landing.jpg)

## Try the demo

The demo replays a real night: Lucknow, 19 December 2025, using the hourly
temperatures recorded that night (Open-Meteo archive) and a sample bedroom on
a top floor with a draughty north window.

1. Open `/#/demo`. The top card shows the answer. It's a red night, 12.2°C at
   the bed at the coldest hour, and the fix is to seal the window gap. That
   costs ₹150 and makes the bed about 1.2°C warmer.
2. Press **Preview the fix** to see the night again with the fix applied, as a
   dotted line on the chart.
3. Press **Amma's phone** to open her view in a second window. Tap
   "Thand lag rahi hai" there and the family timeline in the first window
   updates.
4. Switch **Recorded** to **Live tonight** to run the same room on tonight's
   forecast.

![Demo: the answer is the first thing on the page](docs/images/demo-tonight.jpg)

## What is real here

- The demo weather is real: hourly temperatures recorded in Lucknow on the
  night of 19 December 2025 (Open-Meteo historical archive).
- The demo room is a sample, a top-floor bedroom with a draughty north window.
  It is not a real person's room.
- "Live tonight" uses the real Open-Meteo forecast for the room's city.
- Amma's voice message is real Amazon Polly audio (Kajal, Hindi), generated on
  AWS for each run.
- Amazon Bedrock rewording is blocked on this new AWS account (NOT_AUTHORIZED),
  so messages use labelled template phrasing. The checker that guards any
  rewording is in place and tested. `GET /health` reports this status.
- The 6pm IST EventBridge rule is deployed and enabled, and the nightly job
  works when invoked. No family has saved a room yet, so it has not produced a
  nightly result for a real room.
- There has been no pilot in a real room yet. The room model uses typical
  building values and adjusts from morning feedback.
- Khayal is a planning aid, not a medical device.

## Why one room

A city forecast says 9°C outside. It can't tell you it will be 12°C at the
bed next to a north window that doesn't quite shut, or that ₹150 of foam tape
fixes most of the gap.

- The WHO recommends at least 18°C indoors in cold seasons and says older
  people may need more
  ([Housing and Health Guidelines, 2018](https://www.ncbi.nlm.nih.gov/books/NBK535294/)).
- India records about 800 deaths a year from exposure to cold (NCRB average,
  2013 to 2022), and researchers think the true number is higher
  ([The Wire](https://thewire.in/environment/over-800-died-every-year-average-exposure-to-the-cold)).
- Moderate cold causes more temperature-related deaths in India than cold
  waves do
  ([Mongabay India](https://india.mongabay.com/2019/02/mildly-cold-weather-more-devastating-than-extreme-temperatures-finds-study/)).
  A 12°C night at the bed never triggers a weather alert.

Khayal doesn't use a camera, microphone or location. The family sees how warm
the room is and nothing else about Amma's day.

## How a night works

**6pm.** An EventBridge schedule starts a Lambda that goes through every saved
room. For each one it fetches the Open-Meteo forecast for that city and runs
the night 120 times, with small changes to the weather and to how leaky the
room is. If the bed will drop below 13°C, it tests each fix on a short fixed
list against the same 120 runs and picks the cheapest one that helps in at
least 80% of them.

**Who hears about it.** On a green night nobody is messaged. On an amber night
(13 to 16°C) the tip shows in the family app. On a red night the family
approves the fix, then Amma gets one voice message. Amma is only contacted if
she has opted in. After the family has approved the same fix twice, it goes
straight to Amma and the family isn't disturbed.

**Night.** Amma opens the link the family sent her once. It shows tonight's
message, plays it in Amazon Polly's Hindi voice (Kajal), and has three buttons:
*kar diya* (done), *nahi ho paya* (couldn't do it), *thand lag rahi hai* (I feel
cold). Her answer shows up in the family app.

**Morning.** The family says how the night felt, or types in a reading from a
thermometer by the bed. Khayal adjusts how fast it thinks that room loses heat,
a little at a time.

![Amma's phone: one message, a play button and three replies](docs/images/amma-phone.jpg)

## Safety rules in the code

- Khayal only suggests fixes from a fixed list: seal the window gap, block the
  gap under the door, move the bed, hang a thick curtain, put the heater on a
  timer for the coldest hours, add a blanket, or use a hot-water bottle.
- It never suggests an angithi or coal fire, a gas heater in a closed room, or
  leaving a heater on all night (`engine/src/guardrail.ts`).
- If the forecast is more than 12 hours old, or the 120 runs disagree by more
  than 6°C, it gives no advice that night and says why (`engine/src/policy.ts`).
- Messages are written from fixed Hindi phrasing filled in with the model's
  numbers. Amazon Bedrock rewording is blocked on this new AWS account
  (NOT_AUTHORIZED), so messages use labelled template phrasing. The checker
  that guards any rewording is in place and tested: it compares every
  temperature, price and suggested action with the model's output
  (`backend/src/agent.ts`, `backend/tests/trust.test.ts`).
- Each family's data is stored under their Cognito user id, taken from the
  signed token and never from the request body (`backend/src/user-data.ts`).

![How this message was written: the template label and the checks](docs/images/ai-cage.jpg)

## Architecture

```mermaid
flowchart LR
  FAM["Family app"] --> API["API Gateway"]
  AMMA["Amma's link"] --> API
  EB["EventBridge, 6pm IST"] --> SIM
  API --> SIM["Lambda: nightly run and API"]
  API --> SITE["Lambda: web app"]
  SITE --> S3S[("S3: app files")]
  SIM --> OM["Open-Meteo forecast"]
  SIM --> ENG["Room model and rules"]
  SIM -.-> BR["Bedrock: invoke blocked on this account"]
  SIM --> POLLY["Polly, Hindi voice"]
  SIM --> DDB[("DynamoDB")]
  API --> COG["Cognito"]
```

| Service | What it does |
|---|---|
| API Gateway (HTTP API) | Serves the web app over HTTPS, the public demo API, the signed-in `/me` API and Amma's links. Throttled to 10 requests a second. |
| Lambda (Node 22) | Runs the nightly job, the API and Amma's page, and serves the web app. |
| EventBridge | Starts the 6pm IST run. Each room runs once a night. |
| DynamoDB | Rooms, nightly results, morning check-ins, consent, Amma's links and replies. |
| Cognito | Family sign-up, sign-in and account deletion. |
| Polly (Kajal, hi-IN) | Amma's voice message, made only on nights she'll get one. |
| Bedrock (Nova Lite) | Client wired behind the checker. Invoke is blocked on this account (NOT_AUTHORIZED), so messages use labelled template phrasing. `GET /health` reports this. |
| S3 | Web app files, and voice files that expire after 30 days. |
| CDK | The whole stack, in `infra/`, deployed to ap-southeast-2. |

Running cost at the current scale is under $1 a month. A red night costs about
$0.003 in Polly.

## The room model

`engine/` is plain TypeScript with no cloud dependencies. It models one room
losing heat through walls, window, roof and air leaks, and gaining it from the
heater, the sun through the window and the person asleep. It reports the
temperature at the bed, which is colder near a draughty window. Tests lock the
results for the Lucknow night so a change to the model shows up immediately.

The estimate is a model, not a measurement. The thresholds (13°C and 16°C at
the bed) are planning lines below the WHO's 18°C, not medical advice. Live
weather works for 25 cities in north and central India; Khayal won't guess the
weather for a city it doesn't have coordinates for.

## Run it locally

```bash
npm install && (cd backend && npm install)
npm test          # 90 tests: model, rules, API, checker, web app serving
npm run dev       # landing page, /#/demo and /#/amma/demo, no AWS needed
```

Deploying is covered in `infra/README.md`: `cdk deploy`, build the app with
the API and Cognito settings, run `scripts/deploy-frontend.sh`, then
`scripts/deploy-smoke.sh <ApiUrl>` to check the live stack.

## Repository

```
engine/     room model, fixes, safety rules, contact rules, calibration, Open-Meteo parsing
contracts/  room schema and the demo night
frontend/   React app: landing page, demo, Amma's page, accounts, settings
backend/    Lambdas: nightly run, API, Amma's links, message checker, web app serving
infra/      CDK stack for ap-southeast-2
docs/       write-up, video script, blog post, decision log, screenshots
scripts/    test, deploy and smoke-check scripts
```
