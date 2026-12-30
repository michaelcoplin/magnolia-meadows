# Properties: 817, 821 and 825 follow the 2026 minutes (Sue/Martin 817, Charles/Natanyah 821, Michael/Jennifer 825).
# Roles follow the board in the 2026 minutes: President Charles, Treasurer Martin, Secretary Michael; everyone else HOA Member.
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
  @{ email = 'michael.coplin@gmail.com';   name = 'Michael Coplin';   property = '825'; role = 'Secretary' },
  @{ email = 'jennifertvaron@gmail.com';   name = 'Jennifer Coplin';   property = '825'; role = 'HOA Member' },
  @{ email = 'suekvaron@gmail.com';        name = 'Sue Varon';        property = '817'; role = 'HOA Member' },
  @{ email = 'mv553@aol.com';              name = 'Martin Varon';      property = '817'; role = 'Treasurer' },
  @{ email = 'charlesmvaron@gmail.com';    name = 'Charles Varon';    property = '821'; role = 'President' },
  @{ email = 'natsiegel@gmail.com';        name = 'Natanyah Siegel';  property = '821'; role = 'HOA Member' }
)
$existing = (aws cognito-idp list-users --user-pool-id $poolId --region $region --query 'Users[].Attributes[?Name==`email`].Value[]' --output json | ConvertFrom-Json)
foreach ($m in $members) {
  if ($existing -contains $m.email) {
    # Already there: just make sure the property is set (817, 821 or 825 Austin Dr).
    aws cognito-idp admin-update-user-attributes --user-pool-id $poolId --region $region --username $m.email `
      --user-attributes "Name=address,Value=$($m.property) Austin Dr" "Name=profile,Value=$($m.role)" | Out-Null
    Write-Host "exists   $($m.email) ($($m.property) Austin Dr, $($m.role))"; continue
  }
  aws cognito-idp admin-create-user --user-pool-id $poolId --region $region --username $m.email `
    --user-attributes "Name=email,Value=$($m.email)" 'Name=email_verified,Value=true' "Name=name,Value=$($m.name)" "Name=address,Value=$($m.property) Austin Dr" "Name=profile,Value=$($m.role)" `
    --message-action SUPPRESS | Out-Null
  if ($LASTEXITCODE) { throw "could not add $($m.email)" }
  Write-Host "added    $($m.email)"
}
