# Add the Association's members to the HOA Cognito pool. Safe to run again: members that
# already exist are skipped. Accounts are created WITHOUT sending any email, so nobody is
# contacted until you use Members > Reset password (which emails a temporary password).
# Run after the HoaMagnoliaMeadows stack is deployed: .\scripts\seed_members.ps1
$ErrorActionPreference = 'Stop'
$env:AWS_PROFILE = 'coplin'
$region = 'us-east-2'
$out = aws cloudformation describe-stacks --stack-name HoaMagnoliaMeadows --region $region --query 'Stacks[0].Outputs' | ConvertFrom-Json
$poolId = ($out | Where-Object { $_.OutputKey -eq 'UserPoolId' }).OutputValue

$members = @(
  @{ email = 'michael.coplin@gmail.com';   name = 'Michael Coplin' },
  @{ email = 'jennifertvaron@gmail.com';   name = 'Jennifer Coplin' },
  @{ email = 'suekvaron@gmail.com';        name = 'Sue Varon' },
  @{ email = 'mv553@aol.com';              name = 'Martin Varon' },
  @{ email = 'charlesmvaron@gmail.com';    name = 'Charles Varon' },
  @{ email = 'natsiegel@gmail.com';        name = 'Natanyah Siegel' }
)
$existing = (aws cognito-idp list-users --user-pool-id $poolId --region $region --query 'Users[].Attributes[?Name==`email`].Value[]' --output json | ConvertFrom-Json)
foreach ($m in $members) {
  if ($existing -contains $m.email) { Write-Host "exists   $($m.email)"; continue }
  aws cognito-idp admin-create-user --user-pool-id $poolId --region $region --username $m.email `
    --user-attributes "Name=email,Value=$($m.email)" 'Name=email_verified,Value=true' "Name=name,Value=$($m.name)" `
    --message-action SUPPRESS | Out-Null
  if ($LASTEXITCODE) { throw "could not add $($m.email)" }
  Write-Host "added    $($m.email)"
}
