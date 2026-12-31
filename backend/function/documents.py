"""The documents bucket: the HOA's reference documents and the generated minutes PDFs.

Objects under ``documents/<Group>/<File name>.pdf`` are the posted documents (the first
folder is the group shown on the site). Generated minutes are saved under ``minutes/``.
Members only ever get short-lived presigned links.
"""
import base64
import binascii
import io
import os
import re
import zipfile

import common
from common import ValidationError

LINK_SECONDS = 300
DOC_PREFIX = "documents/"
MINUTES_PREFIX = "minutes/"
SIGNED_GROUP = "Meeting Minutes"
# Documents added from the site are recorded here, so only those can be removed again.
UPLOAD_PK = "UPLOADED_DOC"
# File types that can be posted: extension -> (content type, how the browser shows it). Each upload is
# checked against the type's file signature, so a renamed file of another kind is refused.
FILE_TYPES = {
    "pdf": ("application/pdf", "inline"),
    "docx": ("application/vnd.openxmlformats-officedocument.wordprocessingml.document", "attachment"),
    "doc": ("application/msword", "attachment"),
    "png": ("image/png", "inline"),
    "jpg": ("image/jpeg", "inline"),
    "jpeg": ("image/jpeg", "inline"),
    "gif": ("image/gif", "inline"),
    "webp": ("image/webp", "inline"),
}
MAX_UPLOAD_BYTES = 4_000_000  # base64 in the request body must stay under the 6 MB Lambda limit

_s3 = None


def bucket() -> str:
    return os.environ.get("DOCS_BUCKET", "")


def s3():
    """S3 client pinned to the bucket's Region with SigV4, or presigned links fail with a region error."""
    global _s3
    if _s3 is None:
        import boto3
        from botocore.config import Config

        _s3 = boto3.client(
            "s3", region_name=os.environ.get("AWS_REGION", "us-east-2"),
            config=Config(signature_version="s3v4", s3={"addressing_style": "virtual"}),
        )
    return _s3


def _uploaded_keys() -> set[str]:
    keys, start = set(), None
    while True:
        kwargs = {"KeyConditionExpression": "pk = :p AND begins_with(sk, :r)",
                  "ExpressionAttributeValues": {":p": UPLOAD_PK, ":r": DOC_PREFIX}}
        if start:
            kwargs["ExclusiveStartKey"] = start
        page = common.table().query(**kwargs)
        keys.update(i["sk"] for i in page.get("Items", []))
        start = page.get("LastEvaluatedKey")
        if not start:
            return keys


def list_documents() -> list[dict]:
    uploaded = _uploaded_keys()
    items, token = [], None
    while True:
        kwargs = {"Bucket": bucket(), "Prefix": DOC_PREFIX}
        if token:
            kwargs["ContinuationToken"] = token
        page = s3().list_objects_v2(**kwargs)
        for obj in page.get("Contents", []):
            rest = obj["Key"][len(DOC_PREFIX):]
            if not rest or rest.endswith("/"):
                continue
            group, _, name = rest.rpartition("/")
            items.append({
                "key": obj["Key"],
                "group": group.split("/")[0] if group else "Other",
                "name": os.path.splitext(name)[0],
                "ext": os.path.splitext(name)[1].lstrip(".").lower(),
                "size": obj["Size"],
                "modified": obj["LastModified"].isoformat(),
                "removable": obj["Key"] in uploaded,
            })
        token = page.get("NextContinuationToken")
        if not token:
            break
    return sorted(items, key=lambda d: (d["group"].lower(), d["name"].lower()))


def _check_key(key) -> str:
    if (not isinstance(key, str) or not key.startswith((DOC_PREFIX, MINUTES_PREFIX)) or ".." in key
            or key.endswith("/") or len(key) > 300):
        raise ValidationError("Unknown document")
    return key


def link(key, filename: str = "") -> str:
    """A 5-minute link. PDFs and images open in the browser; Word files download."""
    key = _check_key(key)
    name = (filename or key.rsplit("/", 1)[-1]).replace('"', "")
    content_type, disposition = FILE_TYPES.get(os.path.splitext(key)[1].lstrip(".").lower(), FILE_TYPES["pdf"])
    return s3().generate_presigned_url(
        "get_object",
        Params={
            "Bucket": bucket(), "Key": key,
            "ResponseContentType": content_type,
            "ResponseContentDisposition": f'{disposition}; filename="{name}"',
        },
        ExpiresIn=LINK_SECONDS,
    )


def save_minutes_pdf(meeting_id: str, data: bytes) -> str:
    key = f"{MINUTES_PREFIX}{meeting_id}.pdf"
    s3().put_object(Bucket=bucket(), Key=key, Body=data, ContentType="application/pdf")
    return key


def file_signed_minutes(year: int, data: bytes) -> str:
    """Post the fully signed minutes in the Documents page, under Meeting Minutes."""
    key = f"{DOC_PREFIX}{SIGNED_GROUP}/{year} Annual Meeting Minutes (signed).pdf"
    s3().put_object(Bucket=bucket(), Key=key, Body=data, ContentType="application/pdf")
    return key


def _clean_label(value, field: str, max_len: int) -> str:
    text = re.sub(r"\s+", " ", common.clean_str(value, field=field, max_len=max_len * 2))
    if (not text or len(text) > max_len or re.search(r"[\\/\x00-\x1f\x7f]", text) or text.startswith(".")
            or ".." in text):
        raise ValidationError(f"Enter a {field} of up to {max_len} characters without slashes")
    return text


def _title_taken(group: str, title: str) -> bool:
    """True when the category already has a file with this title, whatever its type."""
    prefix = f"{DOC_PREFIX}{group}/{title}."
    page = s3().list_objects_v2(Bucket=bucket(), Prefix=prefix)
    return any("/" not in o["Key"][len(DOC_PREFIX) + len(group) + 1:] and os.path.splitext(o["Key"])[0] == prefix[:-1]
               for o in page.get("Contents", []))


def _kind_of(data: bytes) -> str:
    """The file type from its first bytes (never from its name), or "" when it is not a type we accept."""
    if data.startswith(b"%PDF-"):
        return "pdf"
    if data.startswith(b"\x89PNG\r\n\x1a\n"):
        return "png"
    if data.startswith(b"\xff\xd8\xff"):
        return "jpg"
    if data[:6] in (b"GIF87a", b"GIF89a"):
        return "gif"
    if data[:4] == b"RIFF" and data[8:12] == b"WEBP":
        return "webp"
    if data.startswith(b"\xd0\xcf\x11\xe0\xa1\xb1\x1a\xe1"):
        return "doc"
    if data.startswith(b"PK\x03\x04"):
        try:
            names = zipfile.ZipFile(io.BytesIO(data)).namelist()
        except zipfile.BadZipFile:
            return ""
        return "docx" if "[Content_Types].xml" in names and any(n.startswith("word/") for n in names) else ""
    return ""


def upload_document(group, title, data_b64, user: str, now: str) -> dict:
    """Post a new PDF, Word or image file under an existing or new category. Never replaces an existing document."""
    group = _clean_label(group, "category", 60)
    title = _clean_label(title, "title", 100)
    stem, dot, ext = title.rpartition(".")
    if dot and ext.lower() in FILE_TYPES and stem.strip():
        title = stem.rstrip()
    if not isinstance(data_b64, str) or not data_b64:
        raise ValidationError("Choose a file to upload")
    if len(data_b64) > MAX_UPLOAD_BYTES * 4 // 3 + 8:
        raise ValidationError(f"The file is too large. The limit is {MAX_UPLOAD_BYTES // 1_000_000} MB.")
    try:
        data = base64.b64decode(data_b64, validate=True)
    except (binascii.Error, ValueError):
        raise ValidationError("The file could not be read")
    if len(data) > MAX_UPLOAD_BYTES:
        raise ValidationError(f"The file is too large. The limit is {MAX_UPLOAD_BYTES // 1_000_000} MB.")
    kind = _kind_of(data)
    if not kind:
        raise ValidationError("Only PDF, Word (.docx, .doc) and image (.png, .jpg, .gif, .webp) files can be uploaded")
    # Reuse the spelling of an existing category so "governing documents" joins "Governing Documents".
    for existing in {d["group"] for d in list_documents()}:
        if existing.lower() == group.lower():
            group = existing
    key = f"{DOC_PREFIX}{group}/{title}.{kind}"
    if _title_taken(group, title):
        raise ValidationError("A document with that title already exists in this category")
    s3().put_object(Bucket=bucket(), Key=key, Body=data, ContentType=FILE_TYPES[kind][0])
    common.table().put_item(Item={"pk": UPLOAD_PK, "sk": key, "uploaded_by": user, "uploaded_at": now})
    return {"key": key, "group": group, "name": title, "ext": kind}


def delete_document(key) -> None:
    """Remove a document that was uploaded from the site. The original documents cannot be removed."""
    key = _check_key(key)
    if key not in _uploaded_keys():
        raise ValidationError("This document was not uploaded from the site, so it cannot be removed")
    s3().delete_object(Bucket=bucket(), Key=key)  # versioned bucket: recoverable from the old version
    common.table().delete_item(Key={"pk": UPLOAD_PK, "sk": key})
