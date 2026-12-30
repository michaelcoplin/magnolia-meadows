import json
from datetime import datetime, timezone

import pytest

import common
import documents
import handler
import mail
import users


class FakeTable:
    def __init__(self):
        self.rows = {}

    def put_item(self, Item):
        self.rows[(Item["pk"], Item["sk"])] = dict(Item)

    def get_item(self, Key):
        row = self.rows.get((Key["pk"], Key["sk"]))
        return {"Item": dict(row)} if row else {}

    def delete_item(self, Key):
        self.rows.pop((Key["pk"], Key["sk"]), None)

    def query(self, KeyConditionExpression, ExpressionAttributeValues, **_):
        pk, prefix = ExpressionAttributeValues[":p"], ExpressionAttributeValues[":r"]
        return {"Items": [dict(v) for (p, s), v in self.rows.items() if p == pk and s.startswith(prefix)]}


class FakeCognito:
    def __init__(self):
        self.users = {}
        self.calls = []

    def add(self, email, name, status="CONFIRMED"):
        self.users[email] = {"Username": email, "UserStatus": status, "Enabled": True,
                             "UserCreateDate": datetime(2026, 12, 1, tzinfo=timezone.utc),
                             "Attributes": [{"Name": "email", "Value": email}, {"Name": "name", "Value": name}]}

    def list_users(self, **_):
        return {"Users": list(self.users.values())}

    def admin_create_user(self, **kw):
        attrs = {a["Name"]: a["Value"] for a in kw["UserAttributes"]}
        self.add(attrs["email"], attrs["name"], "FORCE_CHANGE_PASSWORD")
        self.calls.append(("create", kw))

    def admin_update_user_attributes(self, **kw):
        attrs = {a["Name"]: a["Value"] for a in kw["UserAttributes"]}
        old = self.users.pop(kw["Username"])
        self.add(attrs["email"], attrs["name"], old["UserStatus"])
        self.calls.append(("update", kw))

    def admin_delete_user(self, **kw):
        self.users.pop(kw["Username"])

    def admin_set_user_password(self, **kw):
        self.calls.append(("password", kw))


class FakeSes:
    def __init__(self):
        self.sent = []

    def send_email(self, **kw):
        self.sent.append(kw)


class FakeS3:
    def __init__(self):
        self.objects = {}

    def put_object(self, Bucket, Key, Body, ContentType):
        self.objects[Key] = Body

    def generate_presigned_url(self, op, Params, ExpiresIn):
        return f"https://signed.example/{Params['Key']}?exp={ExpiresIn}"

    def list_objects_v2(self, Bucket, Prefix, **_):
        return {"Contents": [{"Key": "documents/Governing Documents/Covenants.pdf", "Size": 10,
                              "LastModified": datetime(2026, 1, 1, tzinfo=timezone.utc)},
                             {"Key": "documents/", "Size": 0, "LastModified": datetime(2026, 1, 1, tzinfo=timezone.utc)}]}


@pytest.fixture(autouse=True)
def fakes(monkeypatch):
    t, c, s, s3 = FakeTable(), FakeCognito(), FakeSes(), FakeS3()
    monkeypatch.setitem(common._tables, "HOA_TABLE", t)
    monkeypatch.setattr(users, "_client", c)
    monkeypatch.setattr(mail, "_ses", s)
    monkeypatch.setattr(documents, "_s3", s3)
    monkeypatch.setenv("ALLOWED_ORIGINS", "https://test.ledgeracuity.com")
    monkeypatch.setenv("USER_POOL_ID", "pool")
    monkeypatch.setenv("HOA_FROM_EMAIL", "no-reply@example.com")
    monkeypatch.setenv("SITE_URL", "https://test.ledgeracuity.com/hoa/")
    monkeypatch.setenv("DOCS_BUCKET", "docs")
    c.add("michael@example.com", "Michael Coplin")
    c.add("sue@example.com", "Sue Varon")
    return type("F", (), {"table": t, "cognito": c, "ses": s, "s3": s3})


def call(method, body=None, path="/api/hoa", sub="user-1", email="michael@example.com"):
    event = {
        "httpMethod": method, "resource": path,
        "headers": {"origin": "https://test.ledgeracuity.com"},
        "body": json.dumps(body) if body is not None else None,
        "requestContext": {"authorizer": {"claims": {"sub": sub, "email": email}}} if sub else {},
    }
    res = handler.handler(event, None)
    return res["statusCode"], json.loads(res["body"]), res["headers"]


def new_saved(**changes):
    _, data, _ = call("POST", {"action": "new_meeting"})
    form = {**data["meeting"], **changes}
    status, saved, _ = call("POST", {"action": "save_meeting", "meeting": form})
    assert status == 200, saved
    return saved["meeting"]


def test_requires_sign_in():
    assert call("GET", sub="")[0] == 403
    assert call("GET", path="/api/users", sub="")[0] == 403


def test_cors_only_for_allowed_origin():
    _, _, headers = call("GET")
    assert headers["Access-Control-Allow-Origin"] == "https://test.ledgeracuity.com"


def test_save_list_get_delete_roundtrip():
    m = new_saved(meeting_date="2026-12-05")
    status, data, _ = call("GET")
    assert status == 200 and data["me"] == "michael@example.com"
    assert [x["id"] for x in data["meetings"]] == [m["id"]]
    assert data["meetings"][0]["quorum"] == "3 of 3" and data["meetings"][0]["signed"] is False
    assert {x["name"] for x in data["members"]} == {"Michael Coplin", "Sue Varon"}
    assert call("POST", {"action": "get_meeting", "id": m["id"]})[1]["meeting"]["meeting_date"] == "2026-12-05"
    assert call("POST", {"action": "delete_meeting", "id": m["id"]})[0] == 200
    assert call("GET")[1]["meetings"] == []
    assert call("POST", {"action": "get_meeting", "id": m["id"]})[0] == 400


def test_newest_meeting_first_and_new_meeting_builds_on_latest():
    new_saved(meeting_date="2026-12-05")
    newer = new_saved(meeting_date="2027-12-04", amount_next="525")
    assert call("GET")[1]["meetings"][0]["id"] == newer["id"]
    assert call("POST", {"action": "new_meeting"})[1]["meeting"]["amount_current"] == "525.00"


def test_save_updates_in_place_and_validates():
    m = new_saved()
    status, saved, _ = call("POST", {"action": "save_meeting", "id": m["id"], "meeting": {**m, "location": "Clubhouse"}})
    assert status == 200 and saved["meeting"]["id"] == m["id"] and saved["meeting"]["location"] == "Clubhouse"
    assert len(call("GET")[1]["meetings"]) == 1
    assert call("POST", {"action": "save_meeting", "meeting": {**m, "meeting_date": "nope"}})[0] == 400
    assert call("POST", {"action": "bogus"})[0] == 400


def test_preview_pdf_saves_to_s3_and_returns_a_link(fakes):
    m = new_saved()
    status, data, _ = call("POST", {"action": "preview_pdf", "id": m["id"]})
    assert status == 200 and data["url"].startswith("https://signed.example/minutes/")
    assert fakes.s3.objects[f"minutes/{m['id']}.pdf"].startswith(b"%PDF")


def test_email_minutes_attaches_pdf_and_records_history(fakes):
    m = new_saved()
    status, data, _ = call("POST", {"action": "email_minutes", "id": m["id"],
                                    "recipients": ["SUE@example.com", "michael@example.com"], "note": "Please review <b>"})
    assert status == 200 and data["sent_to"] == ["sue@example.com", "michael@example.com"]
    sent = fakes.ses.sent[0]
    raw = sent["Content"]["Raw"]["Data"]
    assert b"Content-Type: application/pdf" in raw
    assert b"Subject: DRAFT - Magnolia Meadows HOA - 2026 Annual Meeting Minutes" in raw
    assert b"Magnolia Meadows HOA - 2026 Annual Meeting Minutes.pdf" in raw
    assert sent["FromEmailAddress"] == "no-reply@example.com"
    assert sent["Destination"]["ToAddresses"] == ["sue@example.com", "michael@example.com"]
    kept = call("POST", {"action": "get_meeting", "id": m["id"]})[1]["meeting"]
    assert kept["emails"][0]["by"] == "michael@example.com" and kept["emails"][0]["to"] == data["sent_to"]
    assert call("GET")[1]["meetings"][0]["last_emailed"]


def test_email_rejects_non_members_and_empty_lists(fakes):
    m = new_saved()
    for recipients in ([], ["stranger@example.com"], "sue@example.com"):
        assert call("POST", {"action": "email_minutes", "id": m["id"], "recipients": recipients})[0] == 400
    assert fakes.ses.sent == []


def test_documents_list_and_links():
    status, data, _ = call("POST", {"action": "documents"})
    assert status == 200 and data["documents"] == [
        {"key": "documents/Governing Documents/Covenants.pdf", "group": "Governing Documents", "name": "Covenants",
         "size": 10, "modified": "2026-01-01T00:00:00+00:00"}]
    ok = call("POST", {"action": "document_link", "key": "documents/Governing Documents/Covenants.pdf"})
    assert ok[0] == 200 and "exp=300" in ok[1]["url"]
    for key in ("../secret", "other/file.pdf", "documents/../x", None, "documents/"):
        assert call("POST", {"action": "document_link", "key": key})[0] == 400


def test_members_add_edit_remove_reset(fakes):
    status, data, _ = call("GET", path="/api/users")
    assert status == 200 and [u["name"] for u in data["users"]] == ["Michael Coplin", "Sue Varon"]

    status, data, _ = call("POST", {"action": "create", "email": "new@example.com", "name": "New Member"}, path="/api/users")
    assert status == 200 and any(u["email"] == "new@example.com" for u in data["users"])
    assert call("POST", {"action": "create", "email": "NEW@example.com", "name": "Dup"}, path="/api/users")[0] == 400
    assert call("POST", {"action": "create", "email": "x@example.com", "name": ""}, path="/api/users")[0] == 400
    assert call("POST", {"action": "create", "email": "bad", "name": "X"}, path="/api/users")[0] == 400

    status, data, _ = call("POST", {"action": "update", "email": "new@example.com", "new_email": "renamed@example.com",
                                    "name": "Renamed"}, path="/api/users")
    assert status == 200 and {"email": "renamed@example.com", "name": "Renamed"}.items() <= next(
        u for u in data["users"] if u["email"] == "renamed@example.com").items()
    assert call("POST", {"action": "update", "email": "renamed@example.com", "new_email": "sue@example.com",
                         "name": "X"}, path="/api/users")[0] == 400

    status, data, _ = call("POST", {"action": "reset_password", "email": "sue@example.com"}, path="/api/users")
    assert status == 200 and data["message"] == "sent"
    password = next(c[1]["Password"] for c in fakes.cognito.calls if c[0] == "password")
    assert fakes.ses.sent[0]["Destination"]["ToAddresses"] == ["sue@example.com"]
    assert password in fakes.ses.sent[0]["Content"]["Simple"]["Body"]["Text"]["Data"]
    assert password not in json.dumps(data)

    assert call("POST", {"action": "reset_password", "email": "michael@example.com"}, path="/api/users")[0] == 400
    assert call("POST", {"action": "delete", "email": "michael@example.com"}, path="/api/users")[0] == 400
    assert call("POST", {"action": "delete", "email": "renamed@example.com"}, path="/api/users")[0] == 200
    assert call("POST", {"action": "delete", "email": "nobody@example.com"}, path="/api/users")[0] == 400


def test_last_member_cannot_be_removed(fakes):
    del fakes.cognito.users["sue@example.com"]
    assert call("POST", {"action": "delete", "email": "michael@example.com"}, path="/api/users", email="other@example.com")[0] == 400
