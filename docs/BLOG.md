# One room, one night, one ₹150 fix

My mother's room in Lucknow has a north window that never quite shuts. Every
December I check the forecast from Bengaluru, and it never answers what I want
to know: how cold will it be at her bed tonight, and is there one small thing
that would help?

That question became Khayal (ख़याल, "care").

## Starting from a real night
The demo replays 19 December 2025 in Lucknow, using the hourly temperatures
recorded that night. In a top-floor room with a draughty north window, the
model puts the bed at 12.2°C at the coldest hour. Sealing the window gap with
₹150 of foam tape brings it up by about 1.2°C. I ran every cold night of that
winter through the model and it picked the same fix each time, which I found
reassuring.

## The model makes the decision
The room model is plain TypeScript. It adds up heat lost through the walls,
window and leaks, and heat gained from the heater and the sun, then runs the
night 120 times with slightly different weather. A fix is only suggested if it
helps in at least 80% of those runs. Messages use fixed Hindi phrasing. Amazon
Bedrock rewording is blocked on my new AWS account (NOT_AUTHORIZED), so the
labelled template goes out. The checker that would compare a reworded message's
numbers and action with the model is already in place and tested.

## Amma doesn't use an app
She gets one link. It shows tonight's message, plays it in Amazon Polly's Hindi
voice, and has three large buttons. Her tap is saved to DynamoDB and shows up in
the family app. If she hasn't opted in, the page shows nothing.

## Serving it over HTTPS
CloudFront wasn't available on my AWS account yet, so a small Lambda serves the
built app through API Gateway, which already has HTTPS. It's about sixty lines.

## Next
WhatsApp delivery so Amma doesn't need to open a link, and a few rooms with
thermometers to compare the model against.

*Door rehkar bhi, Amma ka khayal.*
