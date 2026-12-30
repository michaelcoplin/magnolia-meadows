# Post the Association's reference documents (docs/*.pdf) to the private documents bucket.
# The folder in each key is the group heading on the Documents page. Safe to run again.
# To post another document, add a row below (or copy a PDF to documents/<Group>/<Title>.pdf
# in the bucket by hand) and it appears on the site.
$ErrorActionPreference = 'Stop'
$env:AWS_PROFILE = 'coplin'
$region = 'us-east-2'
$root = Split-Path -Parent $PSScriptRoot
$out = aws cloudformation describe-stacks --stack-name HoaMagnoliaMeadows --region $region --query 'Stacks[0].Outputs' | ConvertFrom-Json
$bucket = ($out | Where-Object { $_.OutputKey -eq 'DocumentsBucketName' }).OutputValue

$docs = @(
  @{ file = 'Magnolia_Meadows-Covenants_and_Restrictions_06262024.pdf'; key = 'Governing Documents/Declaration of Covenants and Restrictions.pdf' },
  @{ file = 'Magnolia_Meadows-Plat_06272024.pdf';                       key = 'Governing Documents/Subdivision Plat.pdf' },
  @{ file = 'HOA Annual Registration.pdf';                              key = 'State Registration/Georgia Annual Registration (2025).pdf' },
  @{ file = 'HOA Annual Registration Payment.pdf';                      key = 'State Registration/Georgia Annual Registration Receipt (2025).pdf' },
  @{ file = '2025 Annual Meeting Minutes.pdf';                          key = 'Meeting Minutes/2025 Annual Meeting Minutes.pdf' },
  @{ file = 'Magnolia Meadows HOA - 2026 Annual Meeting Minutes.pdf';   key = 'Meeting Minutes/2026 Annual Meeting Minutes (original form).pdf' },
  @{ file = '2026 HOA Property Tax Bill.pdf';                           key = 'Taxes/2026 Cobb County Property Tax Bill.pdf' }
)
foreach ($d in $docs) {
  $path = Join-Path $root "docs\$($d.file)"
  aws s3 cp $path "s3://$bucket/documents/$($d.key)" --region $region --content-type 'application/pdf' | Out-Null
  if ($LASTEXITCODE) { throw "upload failed: $($d.file)" }
  Write-Host "posted   $($d.key)"
}
