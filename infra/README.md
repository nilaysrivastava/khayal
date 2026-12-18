# Khayal infra (CDK)

Status: **deploy-ready and synth-verified, not yet deployed.** Do not claim
otherwise until the coordinator runs the deploy below and the smoke test passes.

Region: **`ap-southeast-2` (Sydney)** — the project's selected Region under the
new AWS experience. All Regional resources are created there and nowhere else;
CloudFront is global and allowed. Sydney needs no compromises: Bedrock Nova
Lite `amazon.nova-lite-v1:0` is in-Region there (no APAC inference profile),
and Polly Kajal (neural, hi-IN) is supported there.

## Architecture

| Piece | What |
|---|---|
| API Gateway HTTP API | `POST /simulate`, `GET /health`, CORS `*`, throttled 10 rps / burst 20 |
| Lambda `SimulateFn` (Node 22, 512 MB, 30 s) | esbuild-bundled from `backend/src/handler.ts` (engine + AWS SDK v3 clients bundled in) |
| Bedrock Nova Lite (Sydney, in-Region) | Words the message only (Converse); verifier + labelled template fallback in `backend/src/agent.ts` |
| Polly Kajal neural hi-IN (Sydney) | Hindi voice MP3 → voice bucket, 12 h presigned URL; labelled text fallback on any failure |
| DynamoDB single table (pay-per-request, PITR, RETAIN) | Idempotent nightly runs `pk=ROOM#<id> sk=RUN#<date>` (conditional put); room facts/consent/audit later |
| S3 voice bucket | Private, SSL-only, 30-day expiry |
| S3 site bucket + CloudFront (OAC) | Frontend hosting; SPA error fallback to `index.html`; PriceClass 200 (Asia/Oceania edges) |
| Step Functions | Escalation Amma → wait 20 m → family → wait 20 m → backup (Lambda notify steps) |
| EventBridge | 18:00 IST (`cron(30 12 * * ? *)` UTC) + 08:00 IST (`cron(30 2 * * ? *)` UTC) |
| SNS topic | Family alerts (Lambda may publish; no subscriptions yet) |
| IAM | Least privilege: Bedrock invoke on the Sydney Nova Lite foundation-model ARN only; Polly synthesize; DynamoDB Get/Put on this table; S3 Put/Get on voice objects; SNS publish on this topic; SFN start on this machine |

Frontend hosting choice: S3 + CloudFront in the same CDK stack instead of
Amplify — one deploy, no repo connection or console steps, and CloudFront is
explicitly allowed under the new-experience guardrails. `amplify.yml` is kept
as a fallback. The site bucket is synced after deploy (not a CDK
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
npm run build                      # frontend/dist
scripts/deploy-frontend.sh         # s3 sync + CloudFront invalidation
scripts/deploy-smoke.sh <ApiUrl output>
```

Expected stack outputs: `ApiUrl`, `SimulateUrl`, `HealthUrl`, `SiteUrl`,
`SiteBucketName`, `DistributionId`, `TableName`, `VoiceBucketName`,
`EscalationStateMachineArn`, `FamilyAlertsTopicArn`.

If Bedrock returns access-denied on first smoke: enable Nova Lite model
access in the Bedrock console (Sydney), then re-run the smoke test — the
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

Cut for today, honestly: Cognito (public demo + family code), SNS SMS to
Indian numbers (DLT friction), live Transcribe streaming (tap buttons first),
Cedar (deterministic guardrail module in `engine/src/guardrail.ts`).
