#!/usr/bin/env bash
# Publish frontend/dist to the SiteBucket (Sydney) and invalidate CloudFront.
# Run AFTER `cdk deploy` and `npm run build`. Reads bucket/distribution from
# the KhayalStack outputs unless overridden:
#   SITE_BUCKET=... DISTRIBUTION_ID=... scripts/deploy-frontend.sh
# AWS profile/Region default to the project: khayal / ap-southeast-2.
set -euo pipefail
cd "$(dirname "$0")/.."
export AWS_PROFILE="${AWS_PROFILE:-khayal}"
export AWS_REGION="${AWS_REGION:-ap-southeast-2}"
AWS="${AWS_CLI:-$HOME/.local/bin/aws}"
command -v "$AWS" >/dev/null 2>&1 || AWS=aws

if [ ! -f frontend/dist/index.html ]; then
  echo "frontend/dist/index.html missing — run: npm run build" >&2
  exit 1
fi

stack_output() {
  "$AWS" cloudformation describe-stacks --stack-name KhayalStack \
    --query "Stacks[0].Outputs[?OutputKey=='$1'].OutputValue" --output text
}
SITE_BUCKET="${SITE_BUCKET:-$(stack_output SiteBucketName)}"
DISTRIBUTION_ID="${DISTRIBUTION_ID:-$(stack_output DistributionId || true)}"
SITE_URL="$(stack_output SiteUrl || true)"

echo "Syncing frontend/dist -> s3://$SITE_BUCKET"
"$AWS" s3 sync frontend/dist "s3://$SITE_BUCKET" --delete
if [ -n "${DISTRIBUTION_ID:-}" ] && [ "$DISTRIBUTION_ID" != "None" ]; then
  echo "Invalidating CloudFront $DISTRIBUTION_ID"
  "$AWS" cloudfront create-invalidation --distribution-id "$DISTRIBUTION_ID" --paths '/*' \
    --query 'Invalidation.Id' --output text
fi
echo "Site: ${SITE_URL:-https://<distribution-domain>}"
