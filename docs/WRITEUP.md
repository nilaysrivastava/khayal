# Khayal: submission write-up

## The problem
Families who live away from an elderly parent worry about the same thing every
winter: will her room be warm enough tonight? A weather app gives the city's
temperature. It doesn't say it will be 12°C at her bed, next to a draughty north
window, or that ₹150 of foam tape would fix most of it. The WHO recommends at
least 18°C indoors in cold seasons, and more for older people. In India, moderate
cold causes more temperature-related deaths than cold waves do, and NCRB records
about 800 cold-exposure deaths a year.

## Who it's for
The son or daughter sets it up and uses the app. Their parent never has to: she
gets one link, one Hindi voice message and three large buttons.

## What it does
Every evening at 6pm Khayal estimates the temperature at the bed for each saved
room, using that city's forecast and 120 runs of a room model. If the bed will
fall below 13°C, it picks the cheapest fix from a fixed list that helps in at
least 80% of the runs. The family approves it, and Amma hears the message in
Hindi and taps *kar diya*, *nahi ho paya* or *thand lag rahi hai*. In the morning
the family says how the night felt, or enters a thermometer reading, and the model
for that room adjusts.

The demo replays the real night of 19 December 2025 in Lucknow (Open-Meteo
archive) on a sample room: red, 12.2°C at the bed, seal the window gap, ₹150,
about 1.2°C warmer.

## Safety
- Fixes come only from a fixed list. Khayal never suggests an angithi, a gas
  heater in a closed room, or a heater left on all night.
- With a stale forecast or uncertain runs, it gives no advice and says why.
- Amma is only messaged if she has opted in. Green nights send nothing.
- Messages use fixed Hindi phrasing. If Amazon Bedrock rewords one, a checker
  compares every number, price and action with the model before it is sent.

## Where AWS fits
API Gateway serves the app over HTTPS, the API and Amma's links. Lambda runs the
nightly job and the API. EventBridge starts the 6pm run. DynamoDB stores each
family's rooms, results and replies. Cognito handles accounts. Polly speaks the
Hindi message. Bedrock can reword it. S3 holds the app and voice files. The stack
is defined in CDK and runs in ap-southeast-2 for under $1 a month.

## AI tools used
Muse (Bubu) and Claude Code helped with research, design, code, tests and
documentation. At runtime, Amazon Bedrock (Nova Lite) can reword messages behind
the checker.
