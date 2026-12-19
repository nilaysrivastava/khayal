# Khayal infra (CDK)

Status: **deployed to ap-southeast-2 on 18 Dec 2026** (KhayalStack). The 19 Dec
changes (HTTPS site Lambda, Amma routes, scheduled run over stored rooms, Scan
permission) are synth-verified and need one more `cdk deploy` + frontend sync;
`scripts/deploy-smoke.sh` checks every one of them.

Region: **`ap-southeast-2` (Sydney)**, the project's selected Region under the
new AWS experience. All Regional resources are created there and nowhere else;
CloudFront is global and allowed. Sydney needs no compromises: Bedrock Nova
Lite `amazon.nova-lite-v1:0` is in-Region there (no APAC inference profile),
and Polly Kajal (neural, hi-IN) is supported there.

## Architecture

| Piece | What |
|---|---|
| API Gateway HTTP API | `POST /simulate`, `GET /health`, `/me/*` (Cognito JWT), `GET /amma/{token}` + `POST /amma/{token}/reply` (public, token-scoped), `GET /` + `/{proxy+}` (HTTPS app); throttled 10 rps / burst 20 |
| Lambda `SiteFn` (Node 22, 256 MB) | Serves the built app from the site bucket over HTTPS (CloudFront is denied on this new project); security headers; hashed assets immutable |
| Lambda `SimulateFn` (Node 22, 512 MB, 30 s) | esbuild-bundled from `backend/src/handler.ts` (engine + AWS SDK v3 clients bundled in) |
| Bedrock Nova Lite (Sydney, in-Region) | Words the message only (Converse); verifier + labelled template fallback in `backend/src/agent.ts` |
| Polly Kajal neural hi-IN (Sydney) | Hindi voice MP3 → voice bucket, 12 h presigned URL; labelled text fallback on any failure |
| DynamoDB single table (pay-per-request, PITR, RETAIN) | Idempotent nightly runs `pk=ROOM#<id> sk=RUN#<date>` (conditional put); room facts/consent/audit later |
| S3 voice bucket | Private, SSL-only, 30-day expiry |
| S3 site bucket | Built app, read by `SiteFn` (HTTPS) . The old S3 website endpoint (HTTP) is legacy; link only the HTTPS `AppUrl` |
| Step Functions | Escalation Amma → wait 20 m → family → wait 20 m → backup. Deployed; not yet started by any route (Amma's reply is recorded in-app) |
| EventBridge | 18:00 IST runs every stored room with live Open-Meteo weather, once a night (`RUN#<room>#<date>#night`); 08:00 IST is a no-op (check-in is a tap in the app) |
| SNS topic | Family alerts (Lambda may publish; no subscriptions yet) |
| IAM | Least privilege: Bedrock invoke on the Sydney Nova Lite foundation-model ARN only; Polly synthesize; DynamoDB item ops + Scan on this table; S3 Put/Get on voice objects; site bucket read for `SiteFn` only; SNS publish on this topic; SFN start on this machine |

Frontend hosting choice: CloudFront was denied ("account must be verified")
on this new project, so the app is served over HTTPS by API Gateway + `SiteFn`
(WristHeat's documented workaround), same origin as the API, real TLS, no
extra service. The site bucket is synced after deploy (not a CDK
BucketDeployment) so synth never depends on a frontend build existing.

## Deploy (coordinator)

Prereqs: AWS CLI profile `khayal`, Node 22+. One-time bootstrap in Sydney if
the project has never been bootstrapped there.

```bash
cd ~/workspace/winter-hacks/khayal
(cd backend && npm install) && (cd infra && npm install)
export AWS_PROFILE=khayal AWS_REGION=ap-southeast-2
cd infra
npx cdk bootstrap aws://<your-account-id>/ap-southeast-2   # once only
npx cdk synth
npx cdk diff
npx cdk deploy --require-approval never
cd ..
# Build the app against the API (same origin as the HTTPS app):
VITE_API_BASE=<ApiUrl> VITE_COGNITO_USER_POOL_ID=<UserPoolId> \
  VITE_COGNITO_CLIENT_ID=<UserPoolClientId> VITE_AWS_REGION=ap-southeast-2 npm run build
scripts/deploy-frontend.sh         # s3 sync; prints the HTTPS AppUrl
scripts/deploy-smoke.sh <ApiUrl output>
```

Expected stack outputs: `AppUrl` (HTTPS app), `ApiUrl`, `SimulateUrl`, `HealthUrl`,
`SiteUrl` (legacy HTTP endpoint, do not share), `SiteBucketName`, `UserPoolId`, `UserPoolClientId`, `TableName`, `VoiceBucketName`,
`EscalationStateMachineArn`, `FamilyAlertsTopicArn`.

If Bedrock returns access-denied on first smoke: enable Nova Lite model
access in the Bedrock console (Sydney), then re-run the smoke test, the
message falls back to the labelled template until then, by design. If
CloudFront creation is blocked for the new project, fall back to S3 website
hosting on `SiteBucketName` in Sydney (public-read website endpoint) or
connect Amplify with the existing `amplify.yml`; the API is unaffected.

## Cost (demo scale, rough)

Essentially free-tier / cents: Lambda + HTTP API + DynamoDB on-demand +
EventBridge + Step Functions + SNS ≈ $0 at demo volume; S3 + CloudFront
≈ $0–1/mo; Bedrock Nova Lite ≈ $0.06/1M input + $0.24/1M output tokens
(a message is ~500 tokens ⇒ well under $0.001/night); Polly neural
≈ $16/1M characters (~200 chars/message ⇒ ~$0.003/night). Realistic total
**< $1/month** at hackathon/demo traffic, dominated by nothing in particular.
Watch: DynamoDB PITR and CloudFront requests if traffic grows.

Not included in this stack: SNS SMS/WhatsApp to Indian numbers (DLT registration),
live Transcribe voice replies (tap buttons first), Cedar (deterministic
guardrail and contact policy in `engine/src/guardrail.ts` + `engine/src/policy.ts`).
