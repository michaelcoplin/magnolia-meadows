# Save the 2026 annual meeting as a draft in the app (unsigned, nothing emailed), by calling the
# deployed Lambda directly. Skips if a 2026 meeting already exists. Prints the new meeting id.
$ErrorActionPreference = 'Stop'
$env:AWS_PROFILE = 'coplin'
$region = 'us-east-2'
$out = aws cloudformation describe-stacks --stack-name HoaMagnoliaMeadows --region $region --query 'Stacks[0].Outputs' | ConvertFrom-Json
$fn = ($out | Where-Object { $_.OutputKey -eq 'FunctionName' }).OutputValue
$tmp = Join-Path $env:TEMP 'hoa-event.json'
$resp = Join-Path $env:TEMP 'hoa-resp.json'

function Invoke-Hoa($method, $body) {
  $event = @{
    httpMethod = $method; resource = '/api/hoa'; headers = @{}
    body = ($body | ConvertTo-Json -Depth 20 -Compress)
    requestContext = @{ authorizer = @{ claims = @{ sub = 'seed-script'; email = 'michael.coplin@gmail.com' } } }
  } | ConvertTo-Json -Depth 20 -Compress
  [System.IO.File]::WriteAllText($tmp, $event)
  aws lambda invoke --function-name $fn --cli-binary-format raw-in-base64-out --payload "fileb://$tmp" --region $region $resp | Out-Null
  $r = Get-Content $resp -Raw | ConvertFrom-Json
  if ($r.statusCode -ne 200) { throw "Lambda returned $($r.statusCode): $($r.body)" }
  $r.body | ConvertFrom-Json
}

$list = Invoke-Hoa 'GET' @{}
if ($list.meetings | Where-Object { $_.year -eq 2026 }) { Write-Host 'A 2026 meeting already exists'; return }
$meeting = (Invoke-Hoa 'POST' @{ action = 'new_meeting' }).meeting
$meeting.meeting_date = '2026-12-05'
$saved = (Invoke-Hoa 'POST' @{ action = 'save_meeting'; meeting = $meeting }).meeting
Write-Host "saved 2026 draft: $($saved.id)"
