"""Meeting minutes templates: the list of sections (and sub sections) a set of minutes is built from.

A template is a name plus an ordered list of sections. A section has an ``id``, a ``type``, an
editable ``title`` and, for the ``text`` type only, a list of sub sections (``items``). The other
types are built in: their wording is worked out from the meeting's own data (roll call, amounts,
board, times), so only their title and place in the order can change.

The default template is built into the code (``minutes.default_template``) and is never stored.
Saved templates are rows in the HOA table (``pk=TEMPLATE``). Each meeting keeps its own copy of
the layout it was written with, so changing or deleting a template never alters existing minutes.
"""
import json
import re
import uuid

import common
from common import ValidationError, clean_str

PK = "TEMPLATE"
PREFIX = "T#"
DEFAULT_ID = "default"
DEFAULT_NAME = "Default"

TEXT = "text"
# Built-in section types. Each may appear once per template.
BUILT_IN = ("call_to_order", "roll_call", "assessments", "board", "adjournment")
TYPES = (*BUILT_IN, TEXT)

MAX_SECTIONS = 20
MAX_ITEMS = 20
MAX_TEMPLATES = 50
TITLE = 100
NAME = 60
LONG = 10000

_ID = re.compile(r"^[A-Za-z0-9_-]{1,40}$")


def _new_id() -> str:
    return uuid.uuid4().hex[:10]


def _id(value, seen: set, what: str) -> str:
    value = value if isinstance(value, str) and value else _new_id()
    if not _ID.match(value):
        raise ValidationError(f"That {what} id is not valid")
    if value in seen:
        raise ValidationError(f"A {what} appears twice")
    seen.add(value)
    return value


def clean_name(value) -> str:
    name = re.sub(r"\s+", " ", clean_str(value, field="template name", max_len=NAME * 2))
    if not name or len(name) > NAME:
        raise ValidationError(f"Enter a template name of up to {NAME} characters")
    return name


def clean_sections(raw) -> list[dict]:
    """Validated sections (a new list). Raises ValidationError for anything unexpected."""
    if not isinstance(raw, list) or not raw:
        raise ValidationError("A template needs at least one section")
    if len(raw) > MAX_SECTIONS:
        raise ValidationError(f"A template can have at most {MAX_SECTIONS} sections")
    section_ids, item_ids, types, out = set(), set(), set(), []
    for sec in raw:
        sec = sec if isinstance(sec, dict) else {}
        kind = sec.get("type")
        if kind not in TYPES:
            raise ValidationError("Unknown section type")
        if kind != TEXT:
            if kind in types:
                raise ValidationError("Each built-in section can be used once")
            types.add(kind)
        title = re.sub(r"\s+", " ", clean_str(sec.get("title"), field="section title", max_len=TITLE * 2))
        if not title or len(title) > TITLE:
            raise ValidationError(f"Every section needs a title of up to {TITLE} characters")
        items = []
        if kind == TEXT:
            raw_items = sec.get("items") if isinstance(sec.get("items"), list) else []
            if len(raw_items) > MAX_ITEMS:
                raise ValidationError(f"A section can have at most {MAX_ITEMS} sub sections")
            for it in raw_items:
                it = it if isinstance(it, dict) else {}
                heading = re.sub(r"\s+", " ", clean_str(it.get("heading"), field="sub section title", max_len=TITLE * 2))
                if len(heading) > TITLE:
                    raise ValidationError(f"A sub section title can have up to {TITLE} characters")
                items.append({"id": _id(it.get("id"), item_ids, "sub section"), "heading": heading,
                              "text": clean_str(it.get("text"), field="text", max_len=LONG)})
        out.append({"id": _id(sec.get("id"), section_ids, "section"), "type": kind, "title": title, "items": items})
    return out


def clean_ref(raw) -> dict:
    """The layout a meeting was written with: {id, name, sections}."""
    if not isinstance(raw, dict):
        raise ValidationError("The minutes layout is missing")
    ident = raw.get("id")
    if ident != DEFAULT_ID and not (isinstance(ident, str) and _ID.match(ident)):
        raise ValidationError("That template is not valid")
    return {"id": ident, "name": clean_name(raw.get("name")), "sections": clean_sections(raw.get("sections"))}


# --- storage -----------------------------------------------------------------
def list_templates() -> list[dict]:
    t, items, start = common.table(), [], None
    while True:
        kwargs = {"KeyConditionExpression": "pk = :p AND begins_with(sk, :r)",
                  "ExpressionAttributeValues": {":p": PK, ":r": PREFIX}}
        if start:
            kwargs["ExclusiveStartKey"] = start
        page = t.query(**kwargs)
        items.extend(json.loads(i["data"]) for i in page.get("Items", []))
        start = page.get("LastEvaluatedKey")
        if not start:
            break
    return sorted(items, key=lambda x: x["name"].lower())


def get_template(template_id) -> dict:
    if not isinstance(template_id, str) or not _ID.match(template_id):
        raise ValidationError("Unknown template")
    item = common.table().get_item(Key={"pk": PK, "sk": PREFIX + template_id}).get("Item")
    if not item:
        raise ValidationError("Unknown template")
    return json.loads(item["data"])


def _check_name_free(name: str, own_id: str | None) -> None:
    if name.lower() == DEFAULT_NAME.lower():
        raise ValidationError("The name Default is reserved for the built-in template")
    for other in list_templates():
        if other["name"].lower() == name.lower() and other["id"] != own_id:
            raise ValidationError("A template with that name already exists")


def save_template(template_id, name, sections, now: str, user: str) -> dict:
    """Create (no id) or update a saved template. The built-in Default can never be changed."""
    name = clean_name(name)
    sections = clean_sections(sections)
    if template_id in (None, ""):
        if len(list_templates()) >= MAX_TEMPLATES:
            raise ValidationError(f"At most {MAX_TEMPLATES} templates can be saved")
        record = {"id": _new_id(), "created_at": now, "created_by": user}
    else:
        if template_id == DEFAULT_ID:
            raise ValidationError("The Default template cannot be changed")
        record = get_template(template_id)
    _check_name_free(name, record["id"])
    record.update({"name": name, "sections": sections, "updated_at": now, "updated_by": user})
    common.table().put_item(Item={"pk": PK, "sk": PREFIX + record["id"], "data": json.dumps(record)})
    return record


def delete_template(template_id) -> None:
    record = get_template(template_id)
    common.table().delete_item(Key={"pk": PK, "sk": PREFIX + record["id"]})
