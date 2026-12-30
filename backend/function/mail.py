"""Email: sending through SES, the temporary-password message, and the minutes with the PDF attached.

Static text is plain ASCII and everything typed by a person (notes, names) is HTML-escaped.
Mail is sent from an address on the verified ledgeracuity.com SES identity.
"""
import html
import os
from email import encoders
from email.mime.base import MIMEBase
from email.mime.multipart import MIMEMultipart
from email.mime.text import MIMEText
from email.utils import formataddr

import users
from common import ValidationError, clean_email

MAX_RECIPIENTS = 20
SENDER_NAME = "Magnolia Meadows HOA"

_ses = None


def from_email() -> str:
    return os.environ.get("HOA_FROM_EMAIL", "")


def site_url() -> str:
    return os.environ.get("SITE_URL", "")


def is_configured() -> bool:
    return bool(from_email())


def ses():
    global _ses
    if _ses is None:
        import boto3

        _ses = boto3.client("sesv2")
    return _ses


def deliver(to_addresses: list[str], message: dict) -> None:
    ses().send_email(
        FromEmailAddress=formataddr((SENDER_NAME, from_email())),
        Destination={"ToAddresses": list(to_addresses)},
        Content={
            "Simple": {
                "Subject": {"Data": message["subject"], "Charset": "UTF-8"},
                "Body": {
                    "Html": {"Data": message["html"], "Charset": "UTF-8"},
                    "Text": {"Data": message["text"], "Charset": "UTF-8"},
                },
            }
        },
    )


def deliver_with_attachment(to_addresses: list[str], message: dict, filename: str, data: bytes,
                            reply_to: str = "") -> None:
    """Send an HTML + text message with one PDF attached (SES raw message)."""
    root = MIMEMultipart("mixed")
    root["Subject"] = message["subject"]
    root["From"] = formataddr((SENDER_NAME, from_email()))
    root["To"] = ", ".join(to_addresses)
    if reply_to:
        root["Reply-To"] = reply_to
    body = MIMEMultipart("alternative")
    body.attach(MIMEText(message["text"], "plain", "utf-8"))
    body.attach(MIMEText(message["html"], "html", "utf-8"))
    root.attach(body)
    part = MIMEBase("application", "pdf")
    part.set_payload(data)
    encoders.encode_base64(part)
    part.add_header("Content-Disposition", "attachment", filename=filename)
    root.attach(part)
    ses().send_email(
        FromEmailAddress=from_email(),
        Destination={"ToAddresses": list(to_addresses)},
        Content={"Raw": {"Data": root.as_bytes()}},
    )


# --- recipients -------------------------------------------------------------
def clean_recipients(raw) -> list[str]:
    """One to MAX_RECIPIENTS emails, each belonging to a current member (spelled as the account spells it)."""
    if not isinstance(raw, list) or not raw:
        raise ValidationError("Choose at least one person to email")
    if len(raw) > MAX_RECIPIENTS:
        raise ValidationError(f"Choose at most {MAX_RECIPIENTS} people")
    wanted = [clean_email(e, field="recipients") for e in raw]
    have = {m["email"].lower(): m["email"] for m in users.list_users()}
    found: list[str] = []
    for email in wanted:
        match = have.get(email.lower())
        if not match:
            raise ValidationError("You can only send to members who have an account")
        if match not in found:
            found.append(match)
    return found


# --- messages ---------------------------------------------------------------
def _link_text() -> str:
    return f"\nOpen the HOA site: {site_url()}\n" if site_url() else ""


def _link_html() -> str:
    url = html.escape(site_url(), quote=True)
    return f"<p><a href='{url}'>Open the HOA site</a></p>" if site_url() else ""


def render_password(password: str, name: str = "") -> dict:
    hello = f"Hello {name}," if name else "Hello,"
    text = (
        f"{hello}\n\nA temporary password was set for your Magnolia Meadows HOA site account.\n\n"
        f"Temporary password: {password}\n\n"
        "Sign in with your email and this password. You will be asked to choose a new one.\n"
        "If you did not expect this, tell the person who manages the site.\n" + _link_text()
    )
    page = (
        "<html><body style='font-family:Arial,sans-serif;color:#1f2926'>"
        f"<p>{html.escape(hello)}</p>"
        "<p>A temporary password was set for your Magnolia Meadows HOA site account.</p>"
        f"<p>Temporary password: <strong style='font-family:monospace'>{html.escape(password)}</strong></p>"
        "<p>Sign in with your email and this password. You will be asked to choose a new one.</p>"
        "<p>If you did not expect this, tell the person who manages the site.</p>"
        + _link_html() + "</body></html>"
    )
    return {"subject": "Your Magnolia Meadows HOA temporary password", "text": text, "html": page}


def render_minutes(year: int, long_date: str, sender_name: str, note: str, signed: bool) -> dict:
    status = "signed" if signed else "not yet fully signed"
    lead = f"Attached are the minutes of the {year} Annual Meeting of the Magnolia Meadows Home Owners Association, held {long_date}."
    status_line = f"The minutes are {status}."
    text = f"{lead}\n{status_line}\n"
    page = ("<html><body style='font-family:Arial,sans-serif;color:#1f2926;max-width:620px'>"
            f"<p>{html.escape(lead)}</p><p>{html.escape(status_line)}</p>")
    if note.strip():
        text += f"\nNote from {sender_name}:\n{note.strip()}\n"
        page += (f"<p style='margin-bottom:2px'><strong>Note from {html.escape(sender_name)}:</strong></p>"
                 f"<p style='white-space:pre-wrap;margin-top:0'>{html.escape(note.strip())}</p>")
    text += f"\nSent by {sender_name} from the HOA site.\n" + _link_text()
    page += f"<p style='color:#6b726e;font-size:13px'>Sent by {html.escape(sender_name)} from the HOA site.</p>" + _link_html() + "</body></html>"
    subject = f"{'' if signed else 'DRAFT - '}Magnolia Meadows HOA - {year} Annual Meeting Minutes"
    return {"subject": subject, "text": text, "html": page}
