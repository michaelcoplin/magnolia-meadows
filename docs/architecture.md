# Magnolia Meadows HOA site: architecture and operations

## Stack

| Layer | Technology |
|---|---|
| Frontend | React + Vite + TypeScript, base path `/hoa/` |
| Hosting | Private S3 site bucket, served through Ledger Acuity's TEST CloudFront distribution (no distribution of its own) |
| Auth | Amazon Cognito, own user pool, password only, no MFA |
| API | API Gateway (REST, regional) + Cognito authorizer, routes `/api/hoa` and `/api/users` |
| Backend | One AWS Lambda (Python 3.12) plus a PDF layer (fpdf2 + fontTools + defusedxml, copied from the Ledger Acuity project) |
| Database | DynamoDB, on-demand, single table, point-in-time recovery, deletion-protected, RETAIN |
| Documents | Private versioned S3 bucket `hoa-documents-<account>-us-east-2` (RETAIN), signed links only |
| Email | Amazon SES from `no-reply@ledgeracuity.com` (identity already verified in the account) |
| IaC | AWS CDK (Python), one stack `HoaMagnoliaMeadows` in us-east-2 |

## Link to the Ledger Acuity project

Separate repo and stack. The only coupling, as with Pool Care, is two fixed strings:

- The site bucket name `hoa-site-<account>-us-east-2` (here and in `BookkeepingFrontend-test`).
- The test distribution id `EHNSSNX7XCXM6`, used in this stack's bucket policy and in
  `scripts/publish.ps1` (invalidation).

On the Ledger Acuity side, `infrastructure/stacks/frontend.py` adds `/hoa` and `/hoa/*`
behaviors (parameter `hoa_bucket_name`, set only when `is_test`) with their own CSP, the
`noindex` header and a CloudFront Function that maps `/hoa` to `/hoa/` to `/hoa/index.html`.
That change must be merged to Ledger Acuity `main`: a later deploy from a `main` without it
removes the `/hoa` routes from the live distribution.

## Deploy

```powershell
$env:AWS_PROFILE = 'coplin'; $env:CDK_DEPLOY_REGION = 'us-east-2'
cd infrastructure; cdk deploy HoaMagnoliaMeadows --require-approval never   # backend + infra
cd ..; .\scripts\publish.ps1            # lint, test, build, sync to S3, invalidate
.\scripts\seed_members.ps1              # one time: the six members (no email sent)
.\scripts\upload_documents.ps1          # post docs/*.pdf to the documents bucket
cd backend; python -m pytest -q         # backend tests (boto3 not needed)
cd ..\frontend; npm run lint; npm test
```

`publish.ps1` publishes the **frontend only**. After any change under `backend/`, run the
`cdk deploy` first or the live API keeps the old handler. `aws-cdk-lib` is pinned below 2.280
to match the installed CDK CLI (a newer library needs a newer CLI).

## Documents bucket

Objects under `documents/<Group>/<Title>.pdf` appear on the Documents page, grouped by the
first folder. The posted documents are listed in scripts/upload_documents.ps1 (the 2026 property tax bill is docs/2026 HOA Property Tax Bill.png, converted to a PDF for the site). Generated minutes are saved to `minutes/<meeting id>.pdf`. Both prefixes are
the only keys the API will sign.

## Notes

- The PDF layer is committed (`backend/layers/pdf/python`, ~13 MB) because the Lambda layer is
  built from the repo. Keep it free of `__pycache__`.
- The S3 client in `documents.py` pins the bucket Region, SigV4 and virtual addressing, or
  presigned links fail with a region error.
- Cognito's invitation email uses Cognito's default sender (low daily limit). Reset password
  and the minutes go through SES.
- SES: the minutes email is a raw message with an attachment, so the Lambda needs ses:SendRawEmail as well as ses:SendEmail (both pinned to the From address). Without it the send fails with AccessDenied.
- API Gateway account-wide logging role is not touched (other projects own it).

## Association facts from the documents

- Property tax: the Association owns one parcel, **17038400830** (Austin Dr SE, 0.48 acres, Smyrna tax district 6, fair market value $100, assessed $40, no homestead exemption). The 2026 Cobb County bill is **$1.09** (school $0.75, county general $0.34), due **10/15/2026**, with late fees after that date. The bill is addressed to Magnolia Meadows Home Owners Association LLC at 821 Austin Dr, Smyrna GA 30082. The online copy (printed 12/29/2026) shows $0.00 paid and $0.00 outstanding, so confirm payment status with the Cobb County Tax Commissioner (www.cobbtax.gov, 866-535-2622) before relying on it.
- State registration: Georgia SoS control no. 23195047, annual registration for 2025 to 2027 filed 1/15/2025 (receipt $155.00); principal office 825 Austin Dr, registered agent Perrie & Associates, LLC.