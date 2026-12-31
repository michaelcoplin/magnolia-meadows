# Magnolia Meadows HOA site: specification

A small private web app for the Magnolia Meadows Home Owners Association, LLC (Georgia
Secretary of State control no. 23195047, Cobb County). Members sign in, fill in and sign the
annual meeting minutes, email the PDF to the members, and open the Association's documents.

Live at `https://test.ledgeracuity.com/hoa/`. Not linked from any page of that site and not
indexed (`X-Robots-Tag: noindex, nofollow`).

## Screens

| Page | What it does |
|---|---|
| Home | Opens first, and again when you select the **Magnolia Meadows HOA** title. A welcome with the member's first name, buttons to each section, the latest minutes and their status, step-by-step guidance for the minutes, and short tips. |
| Minutes | List of saved minutes (newest first) with signing and emailing status. **Start new minutes** opens the form, pre-filled from the latest meeting (or the 2026 minutes the first time). |
| Documents | The Association's PDFs grouped by folder. Each opens in a new tab through a 5-minute signed link. |
| Members | Grouped by property (817, 821, 825 Austin Dr). Add a member (name, email, property, role; temporary password emailed), edit any of those, reset password (new temporary password emailed), remove. Role is HOA Member, or one of the board offices President, Treasurer, Secretary, each held by one member at a time. |
| Account | Change your own password, sign out. |

## Minutes form

Sections follow the 2026 minutes exactly: I. Call to Order, II. Roll Call & Quorum,
III. Financial Report & Annual Assessments, IV. Maintenance & Insurance, V. Board of Directors,
VI. Covenants and Restrictions, VII. Adjournment, then the certification and two signature
blocks (Secretary, President). An optional **Other Business** section is inserted before
Adjournment when it has text, and the Roman numerals renumber.

| Field | Notes |
|---|---|
| Date, start time, location | Header panel and the call-to-order sentence. |
| Properties | One row per lot: the property is picked from the three addresses (no repeats), the members present are ticked from the members assigned to that property (with Select all), plus votes and assessment paid. An older hand-typed address or name stays selectable. The header "N of M Lots Present (P%)" is computed from rows with someone present. |
| Assessments | This year's amount per household and next year's amount per lot. Equal amounts read "keep ... at"; different amounts read "set ... at ..., changed from ...". Totals and the list of paid properties ("817, 821, and 825 Austin Dr.") are computed. Unpaid lots are named as outstanding. |
| Maintenance, insurance, covenants | Free text, pre-filled with the 2026 wording. |
| Board | Rows of office (one of President, Secretary, Treasurer, no repeats) + name (picked from the members; choosing an office fills in its current holder); a checkbox picks "continue serving without change" or "elected the following". |
| Other business | Optional; a blank line starts a new paragraph. |
| Adjournment time | Optional; empty prints a blank line to fill in by hand. |
| Signatures | Per signer: typed name (printed in italics) or a drawn signature (vector lines), plus a date. Left empty, the PDF has a blank signature line for signing a printed copy. The app records who signed and when (`signed_by`, `signed_at`) and keeps that unless the signature changes. |

If everyone is present the roll-call text says a quorum of 100%. If not, it says how many lots
were represented and does **not** claim a quorum (the quorum rule is in the covenants and has
not been encoded).

## Sections and templates

Every section of the minutes form starts collapsed and opens when its heading is clicked (Expand all /
Collapse all at the top). The sections that are printed, their titles and their order come from a
**template** (`backend/function/templates.py`, `minutes.default_template`).

- A template is a name plus ordered sections. Built-in section types (call to order, roll call, assessments,
  board, adjournment) are worded from the meeting data and can be renamed, moved, removed and added back,
  once each. `text` sections hold sub sections (a title and typed wording) and can be added freely.
- **Default** is built in (the wording the minutes always had), cannot be changed or deleted, and is the layout
  of every meeting written before templates existed.
- A meeting stores its own copy of the layout (`template`) and the wording (`texts`, by sub section id), so
  editing or deleting a template never changes minutes already written. A new meeting starts from the latest
  meeting's layout. Wording of sub sections that are removed is dropped when the meeting is saved.
- Template panel (first section of the form): Edit layout, Save as new template (the typed wording becomes its
  starting text), Update, Load, Rename, Delete, Revert to Default. Saved templates are `pk=TEMPLATE` rows; the
  API actions are `list_templates`, `save_template {id?, name, sections}` and `delete_template {id}`.
- A text sub section with no wording, or a section with nothing to print, is left out and the Roman numerals
  close up.
## Signed copy in Documents

When a save leaves both signatures in place, the server renders the PDF and files it at documents/Meeting Minutes/<year> Annual Meeting Minutes (signed).pdf, so it appears on the Documents page. Saving again while still signed replaces it (the bucket is versioned). The meeting records iled_key and iled_at. If filing fails the save still succeeds and the response has iling_failed: true. Clearing a signature or deleting the meeting does not remove the filed copy.

## PDF

**Make PDF** shows a window while the server generates the PDF (saving unsaved changes first), then an **Open the PDF** button. The same window is used when opening a document. The link is a button the person clicks because a tab opened after a wait is often blocked or blank.

A4, built server-side with fpdf2 (core Times fonts, no images, no Pillow) to match the 2026
layout: letterhead, date/time/location/quorum panel, numbered section headings, tables, page
footer "Page x of y". Text is limited to Windows-1252 characters; anything else prints as `?`.
Typed text is stripped of fpdf2 markdown markers (`**`, `__`, `--`, `~~`).

## Email

Sent from `no-reply@ledgeracuity.com` (display name "Magnolia Meadows HOA", Reply-To the
sender) through SES with the PDF attached as `Magnolia Meadows HOA - <year> Annual Meeting
Minutes.pdf`. Recipients must be current members; everyone is ticked by default; an optional
note is included. If either signature is missing the subject starts with `DRAFT - `. Each send
is recorded on the meeting (`emails`: time, sender, recipients).

## Data model

DynamoDB table `pk`/`sk`: every meeting is `pk = "MEETING"`, `sk = "M#<id>"`, with
`meeting_date` and a `data` attribute holding the meeting as a JSON string (avoids DynamoDB
number/float handling for signature points). Fields: see `backend/function/minutes.py`
(`default_form`, `clean_meeting`). Server-owned fields (`id`, `emails`, `pdf_key`,
`created_*`, `updated_*`, signature `signed_*`) are never taken from the browser.

Members are not in this table. A member's property is stored in the Cognito standard address attribute (for example 817 Austin Dr) and the role in the profile attribute, so no schema change was needed. The member list is Cognito (`ListUsers`, `AdminCreateUser`,
`AdminUpdateUserAttributes`, `AdminDeleteUser`, `AdminSetUserPassword`). The display name is the
Cognito `name` attribute.

## API

Both routes require a valid Cognito token. Actions go in the POST body.

`GET /api/hoa` returns `{meetings: [summary], members: [{email, name}], me}`.

`POST /api/hoa` actions: `new_meeting`, `get_meeting {id}`, `save_meeting {id?, meeting}`,
`delete_meeting {id}`, `preview_pdf {id}` (saves `minutes/<id>.pdf`, returns a signed link),
`email_minutes {id, recipients, note}`, `documents`, `document_link {key}` (only keys under
`documents/` or `minutes/`).
`upload_document {group, title, data}` posts a PDF, Word (`.docx`, `.doc`) or image (`.png`, `.jpg`, `.gif`, `.webp`) file
(base64, max 4 MB) as `documents/<group>/<title>.<ext>`; the type is read from the file signature, never the name
(a `.docx` must be a zip with `word/` parts; SVG, HTML and anything else is refused). A title is unique in its category
whatever the type. Links serve PDFs and images inline and Word files as a download, into an existing category (matched ignoring case) or a new one, and never
replaces an existing document. Each upload is recorded as a `pk=UPLOADED_DOC, sk=<key>` row, and `documents`
marks those with `removable: true`. `delete_document {key}` works only for recorded uploads; the original
documents and the filed signed minutes cannot be removed (the bucket is versioned, so a removal is recoverable).

`GET /api/users` returns `{users, me}`. `POST /api/users` actions: `create {email, name}`,
`update {email, new_email, name}`, `delete {email}`, `reset_password {email}`.

Guards: you cannot remove yourself, the last member cannot be removed, and you cannot reset your
own password from Members (use Account).

## Auth

Own Cognito pool, password only, **no MFA** (requested). Invite-only (no self sign-up), 12+
character passwords, email is the sign-in. The app signs in with direct `cognito-idp` calls
(no hosted page) and keeps tokens in `localStorage` under `hoa.tokens` (a different key from
Pool Care, which shares the origin). Any signed-in member can manage the others.
