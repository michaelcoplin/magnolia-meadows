"""The documents bucket: the HOA's reference documents and the generated minutes PDFs.

Objects under ``documents/<Group>/<File name>.pdf`` are the posted documents (the first
folder is the group shown on the site). Generated minutes are saved under ``minutes/``.
Members only ever get short-lived presigned links.
"""
import os

from common import ValidationError

LINK_SECONDS = 300
DOC_PREFIX = "documents/"
MINUTES_PREFIX = "minutes/"
SIGNED_GROUP = "Meeting Minutes"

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


def list_documents() -> list[dict]:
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
                "size": obj["Size"],
                "modified": obj["LastModified"].isoformat(),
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
    """A 5-minute link that opens the PDF in the browser."""
    key = _check_key(key)
    name = (filename or key.rsplit("/", 1)[-1]).replace('"', "")
    return s3().generate_presigned_url(
        "get_object",
        Params={
            "Bucket": bucket(), "Key": key,
            "ResponseContentType": "application/pdf",
            "ResponseContentDisposition": f'inline; filename="{name}"',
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

