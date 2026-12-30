# Project: Magnolia Meadows HOA site

A small private web app for the Magnolia Meadows Home Owners Association, LLC (Georgia SoS
control no. 23195047, Cobb County; principal office 825 Austin Dr., Smyrna, GA 30082). Members
sign in, fill in and sign the annual meeting minutes, email the PDF to the six members, and open
the Association's documents. Live at `https://test.ledgeracuity.com/hoa/` (not linked from that
site, `noindex`).

Detail: `docs/specification.md` (screens, form fields, API, data model) and
`docs/architecture.md` (stack, deploy commands, link to Ledger Acuity). Keep both in sync with
behavior changes; this file is the short version.

## Separate from Ledger Acuity and Pool Care

Own repo (`C:\Users\micha\.kiro\hoa-magnolia-meadows`), own Cognito pool, table, API, code.
Never commit HOA changes to `book-keeping-business` or `pool-care`, or theirs here. The only
coupling is two fixed strings: bucket `hoa-site-<account>-us-east-2` and the Ledger Acuity TEST
distribution `EHNSSNX7XCXM6`. The `/hoa` CloudFront behaviors live in the Ledger Acuity repo
(`infrastructure/stacks/frontend.py`, parameter `hoa_bucket_name`, test only). That change must
be on Ledger Acuity `main`, or a later deploy from `main` silently removes `/hoa`.

Do not load Ledger Acuity steering (brand/CPA rules, prod safety) for work here.

## Stack

React + Vite + TypeScript (base `/hoa/`), private S3 behind the TEST CloudFront distribution,
Cognito (password only, **no MFA** by request), API Gateway + one Python 3.12 Lambda with a PDF
layer (fpdf2, copied from Ledger Acuity), DynamoDB (single table, RETAIN), private documents
bucket, SES from `no-reply@ledgeracuity.com`, CDK stack `HoaMagnoliaMeadows` (us-east-2).

## Rules worth remembering

- The minutes wording lives in `backend/function/minutes.py` (`render_model`); `pdf.py` is layout
  only. Field defaults come from `default_form` (the browser asks the server for a new meeting).
- The PDF uses core fonts (Windows-1252 only). Do not add Pillow or image signatures; drawn
  signatures are stored as normalized stroke points and drawn as vector lines.
- Meetings are stored as one JSON string (`data`) per row, not as DynamoDB maps.
- `publish.ps1` ships the frontend only. After a `backend/` change run `cdk deploy HoaMagnoliaMeadows`.
- Token key in localStorage is `hoa.tokens` (same origin as Pool Care, which uses `pool.tokens`).
- `aws-cdk-lib` is pinned `<2.280` to match the installed CDK CLI.
- The members were seeded without any email (`scripts/seed_members.ps1`). Emails go out only when
  someone uses Members > Reset password, or Add a member, or Email the minutes.
- AWS: profile `coplin`, region `us-east-2`. Commit only when asked; own local repo, no remote yet.

## Commands

```powershell
$env:AWS_PROFILE = 'coplin'; $env:CDK_DEPLOY_REGION = 'us-east-2'
cd infrastructure; cdk deploy HoaMagnoliaMeadows --require-approval never
cd ..; .\scripts\publish.ps1
cd backend; python -m pytest -q
cd ..\frontend; npm run lint; npm test
```
