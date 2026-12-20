# Khayal: submission write-up

*Door rehkar bhi, Amma ka khayal.* (Even from far away, look after Amma.)

| | |
|---|---|
| App (HTTPS) | https://ekayw9aiuj.execute-api.ap-southeast-2.amazonaws.com/ |
| Demo, no sign-in | https://ekayw9aiuj.execute-api.ap-southeast-2.amazonaws.com/#/demo |
| Amma's phone view | https://ekayw9aiuj.execute-api.ap-southeast-2.amazonaws.com/#/amma/demo |
| Method and "What is real here" | https://ekayw9aiuj.execute-api.ap-southeast-2.amazonaws.com/#/method |
| Health (live status) | https://ekayw9aiuj.execute-api.ap-southeast-2.amazonaws.com/health |
| Repository | https://github.com/nilaysrivastava/khayal |
| Video | https://www.youtube.com/watch?v=Dld0lm6Kw9I |

This write-up follows the same order as the video.

## 1. The problem

Families who live away from an elderly parent worry about the same thing every
winter: will her room be warm enough tonight? A weather app gives the city's
temperature. It doesn't say it will be 12°C at her bed, next to a north window
that doesn't quite shut, or that ₹150 of foam tape would fix most of the gap.

- The WHO recommends at least 18°C indoors in cold seasons and says older people
  may need more ([WHO Housing and Health Guidelines, 2018](https://www.ncbi.nlm.nih.gov/books/NBK535294/)).
- India records about 800 deaths a year from exposure to cold (NCRB average,
  2013 to 2022), and researchers think the true number is higher
  ([The Wire](https://thewire.in/environment/over-800-died-every-year-average-exposure-to-the-cold)).
- Moderate cold causes more temperature-related deaths in India than cold waves
  do ([Mongabay India](https://india.mongabay.com/2019/02/mildly-cold-weather-more-devastating-than-extreme-temperatures-finds-study/)).
  An 11 to 13°C night at the bed never triggers a weather alert.

**Who it's for.** The son or daughter sets it up and uses the app. The parent
never has to: she gets one link, one Hindi voice message and three large buttons.

## 2. Tonight's answer (demo)

The demo replays a real night, Lucknow on 19 December 2025, using the hourly
temperatures recorded that night (Open-Meteo archive), in a sample room: a
top-floor bedroom with a draughty north window.

- **Red: 12.2°C at the bed** at the coldest hour (likely range 10.7 to 13.7°C
  across 120 runs of the night).
- **Tonight's fix: seal the window gap.** It costs ₹150 once, makes the bed about
  **1.2°C warmer**, and helps in 100% of the runs.
- **Preview the fix** redraws the night with the fix applied. "Why not the
  others?" lists every fix with its warmth gain and how often it works.

## 3. Amma's phone

Amma opens one link that the family sends her once. It shows tonight's message,
plays it in Amazon Polly's Hindi voice (Kajal), and has three buttons: *kar diya*
(done), *nahi ho paya* (couldn't do it), *thand lag rahi hai* (I feel cold). In
the demo, Amma's view opens in a second window and her tap updates the family
timeline in the first. In a signed-in account her tap is saved to DynamoDB and
the family app shows it.

## 4. How the message is written

The fix and every number come from the room model. The wording is fixed Hindi
template phrasing, labelled as such in the app. Amazon Bedrock rewording is
blocked on this new AWS account (NOT_AUTHORIZED), so messages use labelled
template phrasing. The checker that guards any rewording is in place and tested:
before a reworded message could be sent, it must use only the model's
temperatures and the fix's real price, name tonight's fix and no other, and
contain no unsafe advice. If any check fails, the template goes out.

## 5. Who gets told, and when

- Green night (16°C or warmer at the bed): nobody is messaged.
- Amber night (13 to 16°C): the tip shows in the family app only.
- Red night (below 13°C): the family approves the fix, then Amma gets one message.
- Amma is only contacted if she has opted in.
- After the family has approved the same fix twice, it goes straight to Amma and
  the family isn't disturbed.
- If the forecast is more than 12 hours old, or the 120 runs disagree by more
  than 6°C, Khayal gives no advice that night and says why.

## 6. Morning

The family says how the night felt, or types in a reading from a thermometer by
the bed. Khayal adjusts how fast it thinks that room loses heat, by a small,
capped amount each time.

## 7. Safety rules

- Fixes come only from a fixed list: seal the window gap, block the gap under the
  door, move the bed, a thick curtain, a heater timer for the coldest hours, an
  extra blanket, a hot-water bottle.
- Khayal never suggests an angithi or coal fire, a gas heater in a closed room, or
  a heater left on all night.
- No camera, microphone or location. The family sees room warmth and nothing else.

## 8. Where AWS fits

| Service | What it does in Khayal |
|---|---|
| API Gateway (HTTP API) | Serves the app over HTTPS, the demo API, the signed-in `/me` API and Amma's links. Throttled to 10 requests a second. |
| Lambda (Node 22) | Nightly job, API, Amma's page, and serving the web app. |
| EventBridge | 6pm IST rule (`cron(30 12 * * ? *)` UTC) that starts the nightly job. |
| DynamoDB | Rooms, nightly results, check-ins, consent, Amma's links and replies, keyed by user. |
| Cognito | Family sign-up, sign-in and account deletion; JWT authorizer on `/me`. |
| Polly (Kajal, neural, hi-IN) | Amma's Hindi voice message, stored in S3 for 30 days. |
| Bedrock (Nova Lite) | Client wired behind the checker; invoke blocked on this account. |
| S3 | Web app files and voice files. |
| CDK | The whole stack, deployed to ap-southeast-2 (Sydney). |

Estimated running cost at the current scale is under $1 a month: everything is
pay-per-request, and a red night costs about $0.003 in Polly.

## 9. Claims and evidence

| Claim | Evidence |
|---|---|
| 90 automated tests pass | `npm test`: engine 25, backend 12, accounts and isolation 10, checker and Amma links 9, web serving 3, frontend 18, weather parsing 13 |
| The checker rejects a wrong fix, an invented temperature or price, and unsafe advice | `backend/tests/trust.test.ts`, `backend/tests/backend.test.ts` |
| Each family only sees its own data | User id comes only from the Cognito token; tested with two users in `backend/tests/auth.test.ts`; unauthenticated `GET /me` returns 401 live |
| Khayal withholds advice on weak evidence | `engine/src/policy.ts`, tests in `engine/tests/engine.test.ts` |
| A changed room or forecast is never answered from cache | Run keys include a hash of the inputs; checked by `scripts/deploy-smoke.sh` on the live API |
| The nightly 6pm job runs over stored rooms | EventBridge rule enabled; job tested in `backend/tests/trust.test.ts`; live invocation on 19 Dec 2026 returned `rooms: 0` because no family has saved a room yet |
| Bedrock status is reported truthfully | `GET /health` returns `bedrock.invoke: "blocked: NOT_AUTHORIZED on this AWS account"` |
| The app is served over HTTPS with security headers | `GET /` returns 200 with HSTS, checked by the deploy smoke script |

## 10. What is real here

- The demo weather is real: hourly temperatures recorded in Lucknow on the night
  of 19 December 2025 (Open-Meteo historical archive).
- The demo room is a sample. It is not a real person's room.
- "Live tonight" uses the real Open-Meteo forecast for the room's city.
- Amma's voice message is real Amazon Polly audio, generated on AWS.
- Amazon Bedrock rewording is blocked on this new AWS account (NOT_AUTHORIZED),
  so messages use labelled template phrasing. The checker is in place and tested.
- The nightly rule is deployed and enabled, but no family has saved a room yet,
  so it has not produced a nightly result for a real room.
- There has been no pilot in a real room yet.
- Khayal is a planning aid, not a medical device.

## 11. Limitations and next steps

- The room model uses typical building values and has not been checked against
  rooms with thermometers. Next: a few volunteer rooms with ₹200 thermometers.
- Amma has to open her link. Next: WhatsApp or SMS delivery, which needs DLT
  registration for Indian numbers.
- When Amma taps *thand lag rahi hai*, the family sees it in the app. The Step
  Functions escalation chain is deployed but not yet started by her reply.
- Bedrock rewording turns on once the account is authorized; the checker is ready.
- CloudFront was not available on this account, so HTTPS comes from API Gateway.
- Live weather covers 25 cities in north and central India.

## 12. AI tools used

Muse (Bubu) and Claude Code helped with research, design, code, tests and
documentation. At runtime, Amazon Bedrock (Nova Lite) is wired to reword
messages behind the checker, but its invoke is blocked on this account.
