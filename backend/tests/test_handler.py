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

    def add(self, email, name, status="CONFIRMED", address="", profile=""):
        self.users[email] = {"Username": email, "UserStatus": status, "Enabled": True,
                             "UserCreateDate": datetime(2026, 12, 1, tzinfo=timezone.utc),
                             "Attributes": [{"Name": "email", "Value": email}, {"Name": "name", "Value": name},
                                        {"Name": "address", "Value": address},
                                        {"Name": "profile", "Value": profile}]}

    def list_users(self, **_):
        return {"Users": list(self.users.values())}

    def admin_create_user(self, **kw):
        attrs = {a["Name"]: a["Value"] for a in kw["UserAttributes"]}
        self.add(attrs["email"], attrs["name"], "FORCE_CHANGE_PASSWORD", attrs.get("address", ""), attrs.get("profile", ""))
        self.calls.append(("create", kw))

    def admin_update_user_attributes(self, **kw):
        attrs = {a["Name"]: a["Value"] for a in kw["UserAttributes"]}
        old = self.users.pop(kw["Username"])
        self.add(attrs["email"], attrs["name"], old["UserStatus"], attrs.get("address", ""), attrs.get("profile", ""))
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
    c.add("michael@example.com", "Michael Coplin", address="825 Austin Dr", profile="Secretary")
    c.add("sue@example.com", "Sue Varon", address="817 Austin Dr", profile="HOA Member")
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

    status, data, _ = call("POST", {"action": "create", "email": "new@example.com", "name": "New Member", "role": "HOA Member", "property": "821"}, path="/api/users")
    assert status == 200 and any(u["email"] == "new@example.com" for u in data["users"])
    assert call("POST", {"action": "create", "email": "NEW@example.com", "name": "Dup", "role": "HOA Member", "property": "821"}, path="/api/users")[0] == 400
    assert call("POST", {"action": "create", "email": "x@example.com", "name": "", "role": "HOA Member", "property": "821"}, path="/api/users")[0] == 400
    assert call("POST", {"action": "create", "email": "bad", "name": "X", "role": "HOA Member", "property": "821"}, path="/api/users")[0] == 400

    status, data, _ = call("POST", {"action": "update", "email": "new@example.com", "new_email": "renamed@example.com",
                                    "name": "Renamed", "role": "HOA Member", "property": "825"}, path="/api/users")
    assert status == 200 and {"email": "renamed@example.com", "name": "Renamed"}.items() <= next(
        u for u in data["users"] if u["email"] == "renamed@example.com").items()
    assert call("POST", {"action": "update", "email": "renamed@example.com", "new_email": "sue@example.com",
                         "name": "X", "property": "817"}, path="/api/users")[0] == 400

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

SIGNED_KEY = "documents/Meeting Minutes/2026 Annual Meeting Minutes (signed).pdf"


def _sign(m, who=("secretary", "president")):
    sigs = {k: {"kind": "typed", "typed": "A Person", "date": "2026-12-06"} for k in who}
    return {**m, "signatures": {"secretary": m["signatures"]["secretary"], "president": m["signatures"]["president"], **sigs}}


def test_fully_signed_minutes_are_filed_in_documents(fakes):
    m = new_saved(meeting_date="2026-12-05")
    assert SIGNED_KEY not in fakes.s3.objects
    one = call("POST", {"action": "save_meeting", "id": m["id"], "meeting": _sign(m, ("secretary",))})[1]
    assert one["filing_failed"] is False and SIGNED_KEY not in fakes.s3.objects and one["meeting"]["filed_key"] == ""
    status, data, _ = call("POST", {"action": "save_meeting", "id": m["id"], "meeting": _sign(m)})
    assert status == 200 and data["filing_failed"] is False
    assert fakes.s3.objects[SIGNED_KEY].startswith(b"%PDF")
    assert data["meeting"]["filed_key"] == SIGNED_KEY and data["meeting"]["filed_at"]
    stored = call("POST", {"action": "get_meeting", "id": m["id"]})[1]["meeting"]
    assert stored["filed_key"] == SIGNED_KEY
    listed = call("POST", {"action": "documents"})
    assert listed[0] == 200
    # an edit while still signed refreshes the filed copy
    fakes.s3.objects[SIGNED_KEY] = b"old"
    call("POST", {"action": "save_meeting", "id": m["id"], "meeting": {**_sign(m), "location": "Clubhouse"}})
    assert fakes.s3.objects[SIGNED_KEY].startswith(b"%PDF")


def test_filing_problem_does_not_lose_the_save(fakes, monkeypatch):
    m = new_saved(meeting_date="2026-12-05")
    monkeypatch.setattr(documents, "file_signed_minutes", lambda *a: (_ for _ in ()).throw(RuntimeError("boom")))
    status, data, _ = call("POST", {"action": "save_meeting", "id": m["id"], "meeting": _sign(m)})
    assert status == 200 and data["filing_failed"] is True
    assert call("POST", {"action": "get_meeting", "id": m["id"]})[1]["meeting"]["signatures"]["president"]["kind"] == "typed"

def test_members_have_a_property_that_must_be_one_of_the_three(fakes):
    users_list = call("GET", path="/api/users")[1]["users"]
    assert {u["name"]: u["property"] for u in users_list} == {"Michael Coplin": "825", "Sue Varon": "817"}
    assert {m["name"]: m["property"] for m in call("GET")[1]["members"]} == {"Michael Coplin": "825", "Sue Varon": "817"}
    for bad in ("", "999", None, "817 Austin Dr, extra", "82"):
        assert call("POST", {"action": "create", "email": "p@example.com", "name": "P", "role": "HOA Member", "property": bad}, path="/api/users")[0] == 400
        assert call("POST", {"action": "update", "email": "sue@example.com", "new_email": "sue@example.com", "name": "Sue Varon", "role": "HOA Member", "property": bad}, path="/api/users")[0] == 400
    status, data, _ = call("POST", {"action": "create", "email": "p@example.com", "name": "P", "role": "HOA Member", "property": "821"}, path="/api/users")
    assert status == 200 and next(u for u in data["users"] if u["email"] == "p@example.com")["property"] == "821"
    assert {"Name": "address", "Value": "821 Austin Dr"} in fakes.cognito.users["p@example.com"]["Attributes"]
    status, data, _ = call("POST", {"action": "update", "email": "sue@example.com", "new_email": "sue@example.com", "name": "Sue Varon", "role": "HOA Member", "property": "825"}, path="/api/users")
    assert next(u for u in data["users"] if u["email"] == "sue@example.com")["property"] == "825"

def test_members_have_a_role_and_each_office_has_one_holder(fakes):
    listed = {u["name"]: u["role"] for u in call("GET", path="/api/users")[1]["users"]}
    assert listed == {"Michael Coplin": "Secretary", "Sue Varon": "HOA Member"}
    assert {m["name"]: m["role"] for m in call("GET")[1]["members"]} == listed
    base = {"action": "create", "email": "r@example.com", "name": "R", "property": "821"}
    for bad in ("", None, "Chair", "president", "Treasurer, Secretary"):
        assert call("POST", {**base, "role": bad}, path="/api/users")[0] == 400
    # an office already held by someone else is refused, with a reason
    status, data, _ = call("POST", {**base, "role": "Secretary"}, path="/api/users")
    assert status == 400 and "Michael Coplin is already the Secretary" in data["error"]
    assert "r@example.com" not in fakes.cognito.users
    # a free office is fine, and several ordinary members are fine
    assert call("POST", {**base, "role": "Treasurer"}, path="/api/users")[0] == 200
    assert call("POST", {**base, "email": "s@example.com", "role": "HOA Member"}, path="/api/users")[0] == 200
    assert call("POST", {**base, "email": "t@example.com", "role": "HOA Member"}, path="/api/users")[0] == 200
    # keeping your own office when editing is fine; taking another's is not
    edit = {"action": "update", "email": "michael@example.com", "new_email": "michael@example.com", "name": "Michael Coplin", "property": "825"}
    assert call("POST", {**edit, "role": "Secretary"}, path="/api/users")[0] == 200
    status, data, _ = call("POST", {**edit, "role": "Treasurer"}, path="/api/users")
    assert status == 400 and "R is already the Treasurer" in data["error"]
    assert call("POST", {**edit, "role": "HOA Member"}, path="/api/users")[0] == 200
    after = call("GET", path="/api/users")[1]["users"]
    assert next(u for u in after if u["email"] == "michael@example.com")["role"] == "HOA Member"
    assert {"Name": "profile", "Value": "HOA Member"} in fakes.cognito.users["michael@example.com"]["Attributes"]
