# Demo video script (under 3:00)

Rules: 3 minutes or less, on YouTube (public or unlisted), must open in a
signed-out browser, and AWS must be visible in the video. Record the HTTPS app:
https://ekayw9aiuj.execute-api.ap-southeast-2.amazonaws.com/

Set up two windows side by side: the demo (`/#/demo`, laptop width, English) and
Amma's phone view (`/#/amma/demo`, about 420 px wide). Sign in to the AWS console
(Sydney, ap-southeast-2) in a third tab before you start.

Before recording: on the demo page, open the **Room** card and press **Reset demo
room** so Amma's reply and the history start clean. Do one full practice run.

| Time | Screen | Narration |
|---|---|---|
| 0:00–0:15 | Landing page hero | "Every winter, families who live away from an elderly parent ask one question: will Amma's room be warm enough tonight? A weather app gives you the city. Nobody tells you the temperature at her bed." |
| 0:15–0:40 | `/#/demo`: the top card, then the chips under it | "This is a real night, Lucknow on 19 December 2025, from the Open-Meteo archive, in a sample room. Khayal ran the night 120 times. Red: 12.2 degrees at the bed. Tonight's fix: seal the window gap. 150 rupees, about 1.2 degrees warmer." |
| 0:40–0:55 | Press **Preview the fix**, then open **Why not the others?** in the card below | "Here's the night with the fix. It helps in every run and gives the most warmth per rupee. A heater timer helps more, but it costs money every night." |
| 0:55–1:25 | Press **Amma's phone**. In her window press **Suniye**, then **Thand lag rahi hai**. Cut back to **Family circle** updating. | "Amma doesn't use the app. She gets one link, one message in Hindi in Amazon Polly's voice, and three big buttons. She taps 'I feel cold', and the family sees it straight away." |
| 1:25–1:45 | Scroll to **Voice message for Amma**, open **How this message was written** | "The fix and the numbers come from the room model. Amazon Bedrock rewording is blocked on our new AWS account, so the labelled template goes out. If Bedrock is switched on, this checker rejects any number, price or fix the model didn't produce." |
| 1:45–2:05 | The line under the fix ("Red night. Amma hasn't opted in...") and the **Contract** card | "Green nights send nothing. Amber stays in the app. Red asks the family first. Amma is only messaged if she has said yes, and after the family approves the same fix twice, it goes straight to her." |
| 2:05–2:20 | **Morning** card: type 11.4 in the thermometer box, press **Thand lagi** | "In the morning, one tap, or a 200-rupee thermometer reading, tunes the model for this room." |
| 2:20–2:52 | AWS console, about 5 s each: **Lambda** (`SimulateFn`, `SiteFn`); **EventBridge** rule `NightlySimulation`, `cron(30 12 * * ? *)` = 6pm IST; **DynamoDB** table, query `pk = ROOM#demo-amma-lucknow` to show the `RUN#2025-12-19#...` items; **S3** voice bucket `voice/` folder with the Polly MP3s; **API Gateway** routes (`/simulate`, `/me/*`, `/amma/{token}`, `/{proxy+}`); then `/health` in the browser showing `"invoke": "blocked: NOT_AUTHORIZED"` | "It all runs on AWS in Sydney. EventBridge starts the 6pm run for every saved room. Lambda fetches the forecast and runs the model. DynamoDB stores each night's result. Polly makes the voice file. API Gateway serves the app over HTTPS. And the health check says plainly that Bedrock is blocked on this account." |
| 2:52–3:00 | Back to the landing page | "Khayal. Door rehkar bhi, Amma ka khayal." |

Narration is about 300 words, roughly 2 minutes at a calm pace, which
leaves time for clicks and screen changes.

Things to avoid saying: that Bedrock is live, that a real family or room has
used Khayal, or that the nightly job has produced results for saved rooms (no
family has saved one yet).
