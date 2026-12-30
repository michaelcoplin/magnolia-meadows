"""Manage the members who can sign in (Cognito user pool): list, add, edit, remove, reset password.

Every signed-in member is equal, so any of them may manage the others. Guards: you
cannot remove yourself, the last member cannot be removed, and you cannot reset your
own password from here (use Account, so a reset never locks you out).
"""
import os
import secrets
import string

from common import ValidationError, clean_email, clean_str

_client = None


def _pool_id() -> str:
    return os.environ.get("USER_POOL_ID", "")


def cognito():
    global _client
    if _client is None:
        import boto3

        _client = boto3.client("cognito-idp")
    return _client


def _attr(user: dict, name: str) -> str:
    for attr in user.get("Attributes", []):
        if attr["Name"] == name:
            return attr["Value"]
    return ""


def list_users() -> list[dict]:
    members, token = [], None
    while True:
        kwargs = {"UserPoolId": _pool_id(), "Limit": 60}
        if token:
            kwargs["PaginationToken"] = token
        resp = cognito().list_users(**kwargs)
        for u in resp.get("Users", []):
            members.append({
                "email": _attr(u, "email") or u.get("Username", ""),
                "name": _attr(u, "name"),
                "status": u.get("UserStatus", ""),
                "enabled": u.get("Enabled", True),
                "created": u["UserCreateDate"].isoformat() if u.get("UserCreateDate") else "",
            })
        token = resp.get("PaginationToken")
        if not token:
            break
    return sorted(members, key=lambda m: (m["name"] or m["email"]).lower())


def _find(email: str, members: list[dict] | None = None) -> dict | None:
    for m in members if members is not None else list_users():
        if m["email"].lower() == email.lower():
            return m
    return None


def clean_name(value) -> str:
    name = clean_str(value, field="name", max_len=100)
    if not name:
        raise ValidationError("Enter the member's name")
    return name


def create_user(email: str, name: str) -> None:
    """Add a member; Cognito emails them a temporary password."""
    email = clean_email(email)
    name = clean_name(name)
    if _find(email):
        raise ValidationError("That email already has an account")
    cognito().admin_create_user(
        UserPoolId=_pool_id(),
        Username=email,
        UserAttributes=[
            {"Name": "email", "Value": email},
            {"Name": "email_verified", "Value": "true"},
            {"Name": "name", "Value": name},
        ],
        DesiredDeliveryMediums=["EMAIL"],
    )


def update_user(email: str, new_email: str, name: str) -> None:
    """Change a member's name and/or email address (the email is also their sign-in)."""
    email = clean_email(email)
    new_email = clean_email(new_email)
    name = clean_name(name)
    members = list_users()
    if not _find(email, members):
        raise ValidationError("No such member")
    if new_email.lower() != email.lower() and _find(new_email, members):
        raise ValidationError("That email already belongs to another member")
    cognito().admin_update_user_attributes(
        UserPoolId=_pool_id(),
        Username=email,
        UserAttributes=[
            {"Name": "email", "Value": new_email},
            {"Name": "email_verified", "Value": "true"},
            {"Name": "name", "Value": name},
        ],
    )


def delete_user(email: str, caller_email: str) -> None:
    email = clean_email(email)
    if email.lower() == (caller_email or "").lower():
        raise ValidationError("You cannot remove your own account")
    members = list_users()
    if not _find(email, members):
        raise ValidationError("No such member")
    if len(members) <= 1:
        raise ValidationError("The last member cannot be removed")
    cognito().admin_delete_user(UserPoolId=_pool_id(), Username=email)


def temporary_password() -> str:
    """A random 16-character password that meets the pool policy."""
    groups = [string.ascii_lowercase, string.ascii_uppercase, string.digits, "!@#$%^&*-_=+"]
    chars = [secrets.choice(g) for g in groups]
    pool = "".join(groups)
    chars += [secrets.choice(pool) for _ in range(12)]
    secrets.SystemRandom().shuffle(chars)
    return "".join(chars)


def reset_password(email: str, caller_email: str) -> tuple[str, str]:
    """Set a new temporary password (they must change it at next sign-in).
    Returns (password, the member's email as the account spells it)."""
    email = clean_email(email)
    if email.lower() == (caller_email or "").lower():
        raise ValidationError("Change your own password from Account instead")
    member = _find(email)
    if not member:
        raise ValidationError("No such member")
    password = temporary_password()
    cognito().admin_set_user_password(UserPoolId=_pool_id(), Username=member["email"], Password=password, Permanent=False)
    return password, member["email"]
