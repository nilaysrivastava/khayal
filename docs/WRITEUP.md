# Khayal — submission write-up

*Follows the same order as the demo video.*

## The problem
Adult children living in another city worry about one quiet thing every winter:
**will Amma's room be warm enough tonight?** A city forecast says 9°C outside.
Nobody tells you it will be 12°C at her bed, beside a draughty north window, or
that ₹150 of foam tape fixes most of it. WHO's healthy-home guideline is 18°C,
warmer for older people. In India moderate cold, not cold waves, drives most
temperature-linked deaths, and NCRB records about 800 cold-exposure deaths a
year (an undercount).

## Who it is for
The **daughter or son** operates it. **Amma** benefits and never touches the
app: she gets one link, one Hindi voice message and three big buttons.

## What it does: one night, three moments
1. **Evening.** At 18:00 IST, for each family's room: tonight's real
   forecast, 120 simulated versions of the night, and at most **one**
   allowlisted fix. The fix must help in at least 80% of those nights and is
   ranked by warmth per rupee. Green: silence. Amber: a tip in the app.
   Red: the family approves first.
2. **Night.** Amma opens her link, hears the message (Amazon Polly, Kajal,
   Hindi) and taps *kar diya / nahi ho paya / thand lag rahi hai*. The family
   app shows her reply.
3. **Morning.** One tap, or a thermometer reading at the bed, calibrates the
   room's model.

**Demo night:** a **real recorded night**, Lucknow 19 Dec 2025, one year ago
tonight (Open-Meteo archive). The room is a labelled simulation.
Result: **RED, 12.2°C at the bed, seal the window gap, ₹150, +1.2°C.**

## How we kept the AI honest
- Code decides; **Bedrock only words** the message. A verifier rejects any
  draft with a temperature or ₹ amount the tools didn't produce, a different or
  second action, or banned advice (angithi, a gas heater in a closed room, a
  heater left on all night). When a check fails, the labelled template goes out.
- **Khayal withholds advice** when the forecast is stale or the simulated nights
  disagree.
- **Consent first:** without Amma's opt-in she is never messaged. Under the
  **Khayal Contract**, once the family has approved the same fix twice, Amma
  hears it directly and nobody is woken.
- Every number is labelled **RECORDED / LIVE / SIMULATED / MEASURED**.

## Where AWS fits
- **API Gateway** (HTTP API): HTTPS for the app, the demo API, Cognito-protected
  `/me/*`, and Amma's token-scoped routes.
- **Lambda**: the Night Watch agent, the nightly run, and serving the app.
- **EventBridge**: the 18:00 IST run.
- **DynamoDB**: per-family data.
- **Cognito**: family accounts.
- **Polly** (Kajal, hi-IN): Amma's voice.
- **Bedrock** (Nova Lite): wording, behind the verifier.
- **S3**: the app files and voice files.
- **CDK**: the whole stack in ap-southeast-2. Estimated cost: under $1/month at
  demo scale.

## Honest limits
Bedrock and CloudFront are blocked on our brand-new AWS project, so messages use
the labelled template and HTTPS comes from API Gateway. Amma has to open her
link because WhatsApp/SMS delivery needs DLT registration. The thermal model
uses typical values from the literature, calibrated per room, and has not been
validated against instrumented rooms. We claim no prevented illness.

## AI tools used
Muse (Bubu) and Claude Code (Claude Opus) for research, design, code, tests and
docs. Amazon Bedrock (Nova Lite) at runtime, for wording only.
