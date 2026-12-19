# Demo video , one clean arc, under 3:00

Rules (Winter Hacks): ≤ 3 minutes, YouTube public or unlisted and openable signed-out,
**AWS must be visible in the video**. Record the deployed HTTPS app, not localhost.
Two windows side by side: the demo console (laptop) and Amma's phone (`/#/amma/demo`, ~420 px wide).

| Time | Screen | Say (roughly) |
|---|---|---|
| 0:00–0:15 | Landing hero | "Every winter, families in another city ask one quiet question: will Amma's room be warm enough tonight? A weather app gives the city. Nobody gives you the bed." |
| 0:15–0:40 | `/#/demo` verdict strip + badges | "This is a real night: Lucknow, 19 December 2025, one year ago tonight, from the Open-Meteo archive. The room is simulated, and it's labelled. Khayal ran 120 versions of the night. Red: 12.2°C at the bed. One fix: seal the window gap. ₹150. Plus 1.2 degrees." |
| 0:40–0:55 | Press **Preview the fix**, open "Why not the others?" | "This is the night with the fix. It was picked because it helps in every simulated night and gives the most warmth per rupee. The heater helps more, but it costs more every night." |
| 0:55–1:25 | Click **Amma's phone**; phone window; tap **Suniye**, then **Thand lag rahi hai**; cut back to the family timeline updating | "Amma doesn't use the app. She gets one link, one message in Hindi, in Amazon Polly's Kajal voice, and three big buttons. She taps 'I feel cold', and the family sees it right away." |
| 1:25–1:50 | Open **How this message was written** | "Rules and physics choose the fix. Amazon Bedrock may only word it. A verifier rejects any number, price or second action the tools didn't produce. Bedrock is blocked on our new AWS account, so the labelled template goes out. It is never silent." |
| 1:50–2:10 | Contact plan line + Khayal Contract | "Green nights are silent. Amber waits in the app. Red asks the family first. Without Amma's opt-in, she is never messaged. After the family approves the same fix twice, Amma hears it directly and nobody is woken." |
| 2:10–2:25 | Morning check-in, type 11.4 in the thermometer box, tap **Thand lagi** | "In the morning, one tap, or a ₹200 thermometer reading, calibrates this room. Every night, it learns from its mistake." |
| 2:25–2:50 | AWS console: Lambda (`SimulateFn`, `SiteFn`), EventBridge rule at 18:00 IST, DynamoDB items `RUN#…#night`, Polly MP3 in the voice bucket, API Gateway routes | "It runs on AWS in Sydney. EventBridge starts the 6pm run for every stored room. Lambda fetches the forecast and runs the engine. DynamoDB keeps each family's rooms and Amma's replies. Polly speaks the message. API Gateway serves the app over HTTPS, because CloudFront was denied on our new account." |
| 2:50–3:00 | Back to the landing hero | "Khayal. Door rehkar bhi, Amma ka khayal." |

Before recording: reset the demo (Profile card → *Demo room reset karo*), so the
reply and history start clean. Do one dry run of the whole arc first. Keep the
cursor slow.
