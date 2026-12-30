"""Small helpers for the HOA Lambda: validation, responses, table access.

No layer and no dependency on any other project. Only ``boto3`` (provided by
the Lambda runtime) is used, and only inside ``table()``.
"""
import json
import os
from decimal import Decimal, InvalidOperation
from typing import Any

MAX_STR = 2000


class ValidationError(Exception):
    """Bad input from the caller; becomes a 400."""


def clean_str(value: Any, *, field: str, max_len: int = MAX_STR) -> str:
    if value is None:
        return ""
    if not isinstance(value, str):
        value = str(value)
    value = value.strip()
    if len(value) > max_len:
        raise ValidationError(f"'{field}' is longer than {max_len} characters")
    return value


def clean_decimal(value: Any, *, field: str, low: Decimal, high: Decimal) -> Decimal:
    try:
        d = Decimal(str(value).strip())
    except (InvalidOperation, ValueError, TypeError):
        raise ValidationError(f"'{field}' must be a number")
    if not d.is_finite():
        raise ValidationError(f"'{field}' must be a number")
    if d < low or d > high:
        raise ValidationError(f"'{field}' must be between {low} and {high}")
    return d


def clean_email(value: Any, *, field: str = "email") -> str:
    email = clean_str(value, field=field, max_len=254)
    local, _, domain = email.partition("@")
    if not email or not local or "." not in domain or " " in email or domain.startswith(".") or domain.endswith("."):
        raise ValidationError(f"'{field}' must be a valid email address")
    return email


# --- auth -------------------------------------------------------------------
def get_email(event: dict) -> str:
    """The signed-in user's email address from the verified token."""
    try:
        return str(event["requestContext"]["authorizer"]["claims"].get("email", ""))
    except (KeyError, TypeError, AttributeError):
        return ""


def get_sub(event: dict) -> str:
    """The signed-in user's id from the token API Gateway already verified."""
    try:
        return str(event["requestContext"]["authorizer"]["claims"]["sub"])
    except (KeyError, TypeError, AttributeError):
        return ""


# --- responses --------------------------------------------------------------
_request_origin: str | None = None


def set_request_origin(event: dict) -> None:
    global _request_origin
    headers = event.get("headers") or {}
    _request_origin = headers.get("origin") or headers.get("Origin")


def _cors_headers() -> dict:
    allowed = [o.strip() for o in os.environ.get("ALLOWED_ORIGINS", "").split(",") if o.strip()]
    headers = {
        "Content-Type": "application/json",
        "Access-Control-Allow-Headers": "Content-Type,Authorization",
        "Access-Control-Allow-Methods": "GET,POST,OPTIONS",
        "Vary": "Origin",
    }
    if _request_origin and _request_origin in allowed:
        headers["Access-Control-Allow-Origin"] = _request_origin
    return headers


def _default(value):
    if isinstance(value, Decimal):
        return int(value) if value == value.to_integral_value() else float(value)
    raise TypeError(f"Cannot encode {type(value).__name__}")


def _response(status: int, body: Any) -> dict:
    return {"statusCode": status, "headers": _cors_headers(), "body": json.dumps(body, default=_default)}


def ok(body: Any) -> dict:
    return _response(200, body)


def bad_request(message: str) -> dict:
    return _response(400, {"error": message})


def forbidden() -> dict:
    return _response(403, {"error": "Forbidden"})


def not_found() -> dict:
    return _response(404, {"error": "Not found"})


def server_error() -> dict:
    # Generic on purpose: details go to CloudWatch, never to the client.
    return _response(500, {"error": "Something went wrong"})


# --- storage ----------------------------------------------------------------
_tables: dict = {}


def table(env_var: str = "HOA_TABLE"):
    """A DynamoDB table by the environment variable that names it (cached)."""
    if env_var not in _tables:
        import boto3

        _tables[env_var] = boto3.resource("dynamodb").Table(os.environ[env_var])
    return _tables[env_var]
