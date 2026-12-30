# Build the frontend and publish it to the HOA site bucket, then refresh CloudFront.
# Run from anywhere: .\scripts\publish.ps1
# Needs AWS access (aws login --profile coplin) and the HoaMagnoliaMeadows stack deployed.
# This publishes the FRONTEND only. After any backend/function change, run
# `cdk deploy HoaMagnoliaMeadows` first (see docs/architecture.md).
$ErrorActionPreference = 'Stop'
$env:AWS_PROFILE = 'coplin'
$region = 'us-east-2'
$root = Split-Path -Parent $PSScriptRoot
$distributionId = 'EHNSSNX7XCXM6'   # the Ledger Acuity TEST distribution that serves /hoa
$out = aws cloudformation describe-stacks --stack-name HoaMagnoliaMeadows --region $region --query 'Stacks[0].Outputs' | ConvertFrom-Json
function Get-Output($key) { ($out | Where-Object { $_.OutputKey -eq $key }).OutputValue }
$bucket = Get-Output 'SiteBucketName'
Set-Content (Join-Path $root 'frontend\.env.local') -Encoding ascii -Value @(
  "VITE_API_BASE_URL=$(Get-Output 'ApiUrl')",
  "VITE_COGNITO_CLIENT_ID=$(Get-Output 'ClientId')",
  "VITE_COGNITO_REGION=$region")
Push-Location (Join-Path $root 'frontend')
try {
  npm run lint; if ($LASTEXITCODE) { throw 'lint failed' }
  npm test;     if ($LASTEXITCODE) { throw 'tests failed' }
  npm run build; if ($LASTEXITCODE) { throw 'build failed' }
  $dest = "s3://$bucket/hoa/"
  aws s3 sync dist/ $dest --delete --region $region --cache-control 'public,max-age=31536000,immutable' --exclude 'index.html' --exclude 'manifest.webmanifest' --exclude 'icon.svg'
  aws s3 cp dist/index.html "${dest}index.html" --region $region --cache-control 'no-cache' --content-type 'text/html'
  aws s3 cp dist/manifest.webmanifest "${dest}manifest.webmanifest" --region $region --cache-control 'no-cache' --content-type 'application/manifest+json'
  aws s3 cp dist/icon.svg "${dest}icon.svg" --region $region --cache-control 'no-cache' --content-type 'image/svg+xml'
  aws cloudfront create-invalidation --distribution-id $distributionId --paths '/hoa' '/hoa/*' | Out-Null
  Write-Host "Published to https://test.ledgeracuity.com/hoa/"
} finally { Pop-Location }
