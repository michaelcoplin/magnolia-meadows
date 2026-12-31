"""Magnolia Meadows HOA API: one Lambda behind API Gateway (Cognito authorizer).

  GET  /api/hoa    meetings (summaries), the members, who I am
  POST /api/hoa    {"action": ...}  new_meeting, get_meeting, save_meeting, delete_meeting,
                   preview_pdf, email_minutes, documents, document_link,
                   upload_document, delete_document, list_templates, save_template, delete_template
  GET  /api/users  members
  POST /api/users  {"action": create | update | delete | reset_password, ...}

Actions go in the body, never the URL, so no id ever needs URL-encoding.
"""
import json
import logging
from datetime import datetime, timezone

import common
import documents
import mail
import minutes
import templates
import users
from common import ValidationError

logger = logging.getLogger()
logger.setLevel(logging.INFO)

PK = "MEETING"
PREFIX = "M#"


# --- helpers -----------------------------------------------------------------
def _now() -> str:
    return datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


def _today() -> str:
    try:
        from zoneinfo import ZoneInfo

        return datetime.now(timezone.utc).astimezone(ZoneInfo("America/New_York")).strftime("%Y-%m-%d")
    except Exception:  # no time zone data: fall back to UTC
        return datetime.now(timezone.utc).strftime("%Y-%m-%d")


def _json_body(event: dict) -> dict:
    try:
        body = json.loads(event.get("body") or "{}")
    except (TypeError, ValueError):
        raise ValidationError("The request was not valid JSON")
    if not isinstance(body, dict):
        raise ValidationError("The request was not valid JSON")
    return body


def _all_meetings() -> list[dict]:
    t = common.table()
    items, start = [], None
    while True:
        kwargs = {
            "KeyConditionExpression": "pk = :p AND begins_with(sk, :r)",
            "ExpressionAttributeValues": {":p": PK, ":r": PREFIX},
        }
        if start:
            kwargs["ExclusiveStartKey"] = start
        page = t.query(**kwargs)
        items.extend(minutes.normalize(json.loads(i["data"])) for i in page.get("Items", []))
        start = page.get("LastEvaluatedKey")
        if not start:
            break
    return sorted(items, key=lambda m: (m["meeting_date"], m.get("created_at", "")), reverse=True)


def _get_meeting(meeting_id) -> dict:
    if not isinstance(meeting_id, str) or not meeting_id or len(meeting_id) > 40:
        raise ValidationError("Unknown meeting")
    item = common.table().get_item(Key={"pk": PK, "sk": PREFIX + meeting_id}).get("Item")
    if not item:
        raise ValidationError("Unknown meeting")
    return minutes.normalize(json.loads(item["data"]))


def _put_meeting(meeting: dict) -> None:
    common.table().put_item(Item={
        "pk": PK, "sk": PREFIX + meeting["id"], "meeting_date": meeting["meeting_date"],
        "data": json.dumps(meeting),
    })


def _members() -> list[dict]:
    return [{"email": m["email"], "name": m["name"], "property": m["property"], "role": m["role"]} for m in users.list_users()]


def _display_name(email: str) -> str:
    for m in users.list_users():
        if m["email"].lower() == email.lower():
            return m["name"] or email
    return email


def _make_pdf(meeting: dict) -> tuple[bytes, str]:
    import pdf  # imported here so listing and saving never load the PDF library

    data = pdf.render_pdf(meeting)
    key = documents.save_minutes_pdf(meeting["id"], data)
    return data, key


# --- meetings ----------------------------------------------------------------
def _meetings_post(body: dict, caller: str) -> dict:
    action = body.get("action")

    if action == "new_meeting":
        latest = _all_meetings()
        return common.ok({"meeting": minutes.default_form(_today(), latest[0] if latest else None)})

    if action == "get_meeting":
        return common.ok({"meeting": _get_meeting(body.get("id"))})

    if action == "save_meeting":
        existing = _get_meeting(body["id"]) if body.get("id") else None
        meeting = minutes.clean_meeting(body.get("meeting"), existing, caller, _today(), _now())
        _put_meeting(meeting)
        filing_failed = False
        if minutes.is_signed(meeting):
            # Fully signed: keep a copy of the signed PDF in Documents > Meeting Minutes.
            # The save above already succeeded, so a filing problem is reported, not fatal.
            try:
                data, pdf_key = _make_pdf(meeting)
                meeting["pdf_key"] = pdf_key
                meeting["filed_key"] = documents.file_signed_minutes(minutes.year_of(meeting), data)
                meeting["filed_at"] = _now()
                _put_meeting(meeting)
            except Exception:
                logger.exception("Could not file the signed minutes")
                filing_failed = True
        return common.ok({"meeting": meeting, "filing_failed": filing_failed})

    if action == "delete_meeting":
        meeting = _get_meeting(body.get("id"))
        common.table().delete_item(Key={"pk": PK, "sk": PREFIX + meeting["id"]})
        return common.ok({"deleted": True})

    if action == "preview_pdf":
        meeting = _get_meeting(body.get("id"))
        _, key = _make_pdf(meeting)
        if meeting.get("pdf_key") != key:
            meeting["pdf_key"] = key
            _put_meeting(meeting)
        return common.ok({"url": documents.link(key, minutes.file_name(meeting))})

    if action == "email_minutes":
        if not mail.is_configured():
            raise ValidationError("Email is not set up for this site")
        meeting = _get_meeting(body.get("id"))
        recipients = mail.clean_recipients(body.get("recipients"))
        note = common.clean_str(body.get("note"), field="note", max_len=1000)
        data, key = _make_pdf(meeting)
        sender = _display_name(caller)
        message = mail.render_minutes(minutes.year_of(meeting), minutes.long_date(meeting["meeting_date"]),
                                      sender, note, minutes.is_signed(meeting))
        mail.deliver_with_attachment(recipients, message, minutes.file_name(meeting), data, reply_to=caller)
        meeting["pdf_key"] = key
        meeting["emails"] = meeting.get("emails", []) + [{"at": _now(), "by": caller, "to": recipients}]
        _put_meeting(meeting)
        return common.ok({"sent_to": recipients, "count": len(recipients), "meeting": meeting})

    if action == "documents":
        return common.ok({"documents": documents.list_documents()})

    if action == "document_link":
        return common.ok({"url": documents.link(body.get("key"))})

    if action == "upload_document":
        doc = documents.upload_document(body.get("group"), body.get("title"), body.get("data"), caller, _now())
        return common.ok({"document": doc, "documents": documents.list_documents()})

    if action == "delete_document":
        documents.delete_document(body.get("key"))
        return common.ok({"documents": documents.list_documents()})

    if action == "list_templates":
        return _templates_reply()

    if action == "save_template":
        record = templates.save_template(body.get("id"), body.get("name"), body.get("sections"), _now(), caller)
        return _templates_reply(record)

    if action == "delete_template":
        templates.delete_template(body.get("id"))
        return _templates_reply()

    raise ValidationError("Unknown action")


def _templates_reply(saved: dict | None = None) -> dict:
    reply = {"templates": templates.list_templates(), "default_template": minutes.default_template()}
    if saved:
        reply["saved"] = saved
    return common.ok(reply)


# --- members -----------------------------------------------------------------
def _users_post(body: dict, caller: str) -> dict:
    action = body.get("action")
    email = body.get("email")
    message = ""
    if action == "create":
        users.create_user(email, body.get("name"), body.get("property"), body.get("role"))
    elif action == "update":
        users.update_user(email, body.get("new_email") or email, body.get("name"), body.get("property"), body.get("role"))
    elif action == "delete":
        users.delete_user(email, caller)
    elif action == "reset_password":
        if not mail.is_configured():
            raise ValidationError("Email is not set up for this site")
        password, address = users.reset_password(email, caller)
        name = next((m["name"] for m in users.list_users() if m["email"].lower() == address.lower()), "")
        mail.deliver([address], mail.render_password(password, name))
        message = "sent"
    else:
        raise ValidationError("Unknown action")
    return common.ok({"users": users.list_users(), "me": caller, "message": message})


# --- entry point -------------------------------------------------------------
def handler(event, context):
    common.set_request_origin(event)
    try:
        if not common.get_sub(event):
            return common.forbidden()
        caller = common.get_email(event)
        method = event.get("httpMethod")
        path = (event.get("resource") or event.get("path") or "").rstrip("/")
        if path.endswith("/users"):
            if method == "GET":
                return common.ok({"users": users.list_users(), "me": caller})
            if method == "POST":
                return _users_post(_json_body(event), caller)
        elif method == "GET":
            return common.ok({
                "meetings": [minutes.summary(m) for m in _all_meetings()],
                "members": _members(),
                "me": caller,
            })
        elif method == "POST":
            return _meetings_post(_json_body(event), caller)
        return common.bad_request("Unsupported method")
    except ValidationError as exc:
        return common.bad_request(str(exc))
    except Exception:
        logger.exception("Unhandled error")
        return common.server_error()
