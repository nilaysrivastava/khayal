# One room, one night, one ₹150 fix: building Khayal on AWS

*Draft for AWS Builder Center (Winter Hacks blog track).*

My mother's room in Lucknow has a north window that never quite closes. Every
December I check the city forecast from Bengaluru, and it never tells me what I
actually want to know: **how cold will it be at her bed tonight, and is there
one small thing that would fix it?**

That question became Khayal (ख़याल, "care"). It is a winter simulation of one
room that works out the night ahead and speaks only when it matters.

## A real night, not a made-up one
My first demo used a made-up night. Then I noticed that the strongest past
winners never did that: Vayu replayed real recorded days. So Khayal's demo now
replays **19 December 2025 in Lucknow**, exactly one year before the hackathon,
using hourly temperatures from the Open-Meteo archive. That night the model
gives Amma's simulated room 12.2°C at the bed. It is RED, and sealing the window
gap with ₹150 of foam tape adds about 1.2°C. Every night of that recorded week
picks the same fix, which was the reassuring part.

## Physics first, AI in a cage
The engine is plain TypeScript with no cloud imports. It models the room's
heat loss, sun gain by window direction, draughts and the gap between the bed
and the room, and runs 120 versions of the night. It picks a fix only if the
fix helps in at least 80% of them. Bedrock only *words* the message, and a
verifier rejects any draft that invents a temperature, a price, or a second
action. My AWS project is too new for Bedrock right now, so the labelled template
goes out, and the UI says so.

## Amma never opens an app
Amma gets one link, which is a revocable random token. It shows one message in
Amazon Polly's Hindi voice and three huge buttons. Her tap goes into DynamoDB and
shows up in the family app. Without her opt-in, her page shows nothing.

## When CloudFront said no
CloudFront was denied on my new account. Instead of shipping a "Not secure" HTTP
site, a 60-line Lambda serves the built app through API Gateway, which already
has HTTPS.

## What I'd do next
WhatsApp delivery (DLT registration), escalation through Step Functions when
Amma doesn't reply, and a few rooms with real thermometers to validate the
model.

*Door rehkar bhi, Amma ka khayal.*
