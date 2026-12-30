"""Meeting minutes: the form's fields, validation, and the wording of the minutes.

``default_form`` builds a new meeting (from the latest one when there is one),
``clean_meeting`` validates what the browser sends, and ``render_model`` turns a stored
meeting into the exact text, tables and signature blocks that ``pdf.py`` draws. All of
the wording lives here so the PDF code only does layout.
"""
import re
import uuid
from datetime import date, datetime
from decimal import Decimal, InvalidOperation

from common import ValidationError, clean_str

ASSOCIATION = "Magnolia Meadows Home Owners Association, LLC"
CONTROL_LINE = "Georgia Secretary of State Control No. 23195047  \u2022  Cobb County, Georgia"
DEFAULT_LOCATION = "825 Austin Dr., Smyrna, GA 30082"
DECLARATION = "Declaration of Protective Covenants and Restrictions Running with the Land and Reservations of Easements"

DEFAULT_LANDSCAPING = (
    "Pursuant to Article 5, Section 4 of the Declaration, the members agreed to retain Atlanta Professional "
    "Landscaping for ongoing maintenance of the HOA property where the detention pond and common landscaping are located."
)
DEFAULT_INSURANCE = "The members agreed to retain the Association's existing liability insurance policy."
DEFAULT_COVENANTS = (
    f"The {DECLARATION}, recorded June 28, 2024, in Cobb County, Georgia (Deed Book 16215, Page 4224), "
    "remains unchanged. No amendments were proposed or adopted."
)
DEFAULT_LOTS = [
    {"address": "817 Austin Dr., Smyrna, GA 30082", "members": "Sue Varon, Martin Varon", "votes": 1, "paid": True},
    {"address": "821 Austin Dr., Smyrna, GA 30082", "members": "Charles Varon, Natanyah Siegel", "votes": 1, "paid": True},
    {"address": "825 Austin Dr., Smyrna, GA 30082", "members": "Michael Coplin, Jennifer Coplin", "votes": 1, "paid": True},
]
DEFAULT_BOARD = [
    {"office": "President", "name": "Charles Varon"},
    {"office": "Secretary", "name": "Michael Coplin"},
    {"office": "Treasurer", "name": "Martin Varon"},
]
# Who signs the certification. The names follow the board list; these apply only when
# the board has no one in the office.
SIGNERS = (("secretary", "Secretary", "Michael Coplin"), ("president", "President", "Charles Varon"))

MAX_LOTS = 30
MAX_BOARD = 20
MAX_STROKES = 60
MAX_POINTS = 3000
SHORT = 200
LONG = 10000

_WORDS = ["zero", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten", "eleven", "twelve",
          "thirteen", "fourteen", "fifteen", "sixteen", "seventeen", "eighteen", "nineteen", "twenty"]
_ROMAN = ["I", "II", "III", "IV", "V", "VI", "VII", "VIII", "IX", "X", "XI", "XII"]


def words(n: int) -> str:
    return _WORDS[n] if 0 <= n < len(_WORDS) else str(n)


def money(value) -> str:
    return f"${Decimal(str(value)):,.2f}"


def long_date(iso: str) -> str:
    d = date.fromisoformat(iso)
    return f"{d.strftime('%B')} {d.day}, {d.year}"


def clock(hhmm: str) -> str:
    """'14:00' -> '2:00 PM'."""
    t = datetime.strptime(hhmm, "%H:%M")
    return f"{t.hour % 12 or 12}:{t.minute:02d} {'AM' if t.hour < 12 else 'PM'}"


def join_list(items: list[str]) -> str:
    if len(items) <= 1:
        return "".join(items)
    if len(items) == 2:
        return f"{items[0]} and {items[1]}"
    return ", ".join(items[:-1]) + f", and {items[-1]}"


def short_properties(addresses: list[str]) -> str:
    """'817 Austin Dr., Smyrna, GA 30082' x3 -> '817, 821, and 825 Austin Dr.'"""
    shorts = [a.split(",")[0].strip() for a in addresses]
    parsed = [re.match(r"^(\d+)\s+(.+)$", s) for s in shorts]
    if parsed and all(parsed) and len({m.group(2) for m in parsed}) == 1:
        return f"{join_list([m.group(1) for m in parsed])} {parsed[0].group(2)}"
    return join_list(shorts)


# --- defaults ----------------------------------------------------------------
def default_form(today: str, basis: dict | None = None) -> dict:
    """A new, unsaved meeting. Starts from the latest meeting so each year only needs edits."""
    form = {
        "meeting_date": today,
        "meeting_time": "14:00",
        "location": DEFAULT_LOCATION,
        "lots": [dict(lot) for lot in DEFAULT_LOTS],
        "amount_current": "500.00",
        "amount_next": "500.00",
        "landscaping_text": DEFAULT_LANDSCAPING,
        "insurance_text": DEFAULT_INSURANCE,
        "board_unchanged": True,
        "board": [dict(b) for b in DEFAULT_BOARD],
        "covenants_text": DEFAULT_COVENANTS,
        "other_business": "",
        "adjourn_time": "",
        "signatures": {k: empty_signature() for k, _, _ in SIGNERS},
    }
    if basis:
        for key in ("meeting_time", "location", "landscaping_text", "insurance_text", "covenants_text"):
            form[key] = basis.get(key, form[key])
        form["lots"] = [{**lot, "paid": True} for lot in basis.get("lots", form["lots"])]
        form["board"] = [dict(b) for b in basis.get("board", form["board"])]
        form["amount_current"] = basis.get("amount_next", form["amount_current"])
        form["amount_next"] = form["amount_current"]
    return form


def empty_signature() -> dict:
    return {"kind": "", "typed": "", "strokes": [], "date": "", "signed_by": "", "signed_at": ""}


# --- validation --------------------------------------------------------------
def _text(value, field: str, max_len: int = SHORT) -> str:
    return clean_str(value, field=field, max_len=max_len)


def _date(value, field: str, required: bool = True) -> str:
    s = _text(value, field, 10)
    if not s and not required:
        return ""
    try:
        return datetime.strptime(s, "%Y-%m-%d").date().isoformat()
    except ValueError:
        raise ValidationError(f"'{field}' must be a date")


def _time(value, field: str, required: bool = True) -> str:
    s = _text(value, field, 5)
    if not s and not required:
        return ""
    try:
        datetime.strptime(s, "%H:%M")
    except ValueError:
        raise ValidationError(f"'{field}' must be a time")
    return s


def _amount(value, field: str) -> str:
    try:
        d = Decimal(str(value).replace("$", "").replace(",", "").strip())
    except (InvalidOperation, ValueError):
        raise ValidationError(f"'{field}' must be a dollar amount")
    if not d.is_finite() or d < 0 or d > Decimal("1000000"):
        raise ValidationError(f"'{field}' must be a dollar amount")
    return f"{d.quantize(Decimal('0.01')):.2f}"


def _bool(value) -> bool:
    return value is True or (isinstance(value, str) and value.lower() == "true")


def _clean_strokes(raw) -> list:
    if raw in (None, ""):
        return []
    if not isinstance(raw, list) or len(raw) > MAX_STROKES:
        raise ValidationError("That signature drawing is too large")
    total, out = 0, []
    for stroke in raw:
        if not isinstance(stroke, list):
            raise ValidationError("That signature drawing is not valid")
        pts = []
        for p in stroke:
            if not (isinstance(p, list) and len(p) == 2):
                raise ValidationError("That signature drawing is not valid")
            try:
                x, y = float(p[0]), float(p[1])
            except (TypeError, ValueError):
                raise ValidationError("That signature drawing is not valid")
            if not (0 <= x <= 1 and 0 <= y <= 1):
                raise ValidationError("That signature drawing is not valid")
            pts.append([round(x, 4), round(y, 4)])
        total += len(pts)
        if total > MAX_POINTS:
            raise ValidationError("That signature drawing is too large")
        if pts:
            out.append(pts)
    return out


def _clean_signature(raw, old: dict, who: str, today: str, now: str) -> dict:
    raw = raw if isinstance(raw, dict) else {}
    kind = _text(raw.get("kind"), "signature", 10)
    typed = _text(raw.get("typed"), "signature", 100)
    strokes = _clean_strokes(raw.get("strokes"))
    if kind == "typed" and typed:
        strokes = []
    elif kind == "drawn" and strokes:
        typed = ""
    else:
        return empty_signature()
    signed_on = _date(raw.get("date"), "signature date", required=False) or today
    sig = {"kind": kind, "typed": typed, "strokes": strokes, "date": signed_on, "signed_by": "", "signed_at": ""}
    same = all(old.get(k) == sig[k] for k in ("kind", "typed", "strokes", "date"))
    if same and old.get("signed_by"):
        sig["signed_by"], sig["signed_at"] = old["signed_by"], old.get("signed_at", "")
    else:
        sig["signed_by"], sig["signed_at"] = who, now
    return sig


def clean_meeting(raw, existing: dict | None, caller_email: str, today: str, now: str) -> dict:
    """Validated meeting fields (a new dict). Server-owned fields come from ``existing``."""
    if not isinstance(raw, dict):
        raise ValidationError("Missing meeting details")
    old = existing or {}

    lots_raw = raw.get("lots")
    if not isinstance(lots_raw, list) or not lots_raw:
        raise ValidationError("List at least one property")
    if len(lots_raw) > MAX_LOTS:
        raise ValidationError(f"At most {MAX_LOTS} properties")
    lots = []
    for item in lots_raw:
        item = item if isinstance(item, dict) else {}
        address = _text(item.get("address"), "address", 120)
        if not address:
            raise ValidationError("Every property needs an address")
        try:
            votes = int(item.get("votes", 1))
        except (TypeError, ValueError):
            raise ValidationError("Votes must be a whole number")
        if not 0 <= votes <= 10:
            raise ValidationError("Votes must be between 0 and 10")
        lots.append({"address": address, "members": _text(item.get("members"), "members present", 200),
                     "votes": votes, "paid": _bool(item.get("paid"))})

    board_raw = raw.get("board")
    if not isinstance(board_raw, list):
        raise ValidationError("The board list is missing")
    board = []
    for item in board_raw[:MAX_BOARD + 1]:
        item = item if isinstance(item, dict) else {}
        office, name = _text(item.get("office"), "office", 60), _text(item.get("name"), "board member", 100)
        if not office and not name:
            continue
        if not office or not name:
            raise ValidationError("Each board row needs both an office and a name")
        board.append({"office": office, "name": name})
    if not board or len(board) > MAX_BOARD:
        raise ValidationError(f"List between 1 and {MAX_BOARD} board members")

    sigs_raw = raw.get("signatures") if isinstance(raw.get("signatures"), dict) else {}
    old_sigs = old.get("signatures", {})
    signatures = {k: _clean_signature(sigs_raw.get(k), old_sigs.get(k, {}), caller_email, today, now)
                  for k, _, _ in SIGNERS}

    meeting = {
        "meeting_date": _date(raw.get("meeting_date"), "meeting date"),
        "meeting_time": _time(raw.get("meeting_time"), "meeting time"),
        "location": _text(raw.get("location"), "location", 150) or DEFAULT_LOCATION,
        "lots": lots,
        "amount_current": _amount(raw.get("amount_current"), "assessment"),
        "amount_next": _amount(raw.get("amount_next"), "next year's assessment"),
        "landscaping_text": _text(raw.get("landscaping_text"), "landscaping", LONG),
        "insurance_text": _text(raw.get("insurance_text"), "insurance", LONG),
        "board_unchanged": _bool(raw.get("board_unchanged")),
        "board": board,
        "covenants_text": _text(raw.get("covenants_text"), "covenants", LONG),
        "other_business": _text(raw.get("other_business"), "other business", LONG),
        "adjourn_time": _time(raw.get("adjourn_time"), "adjournment time", required=False),
        "signatures": signatures,
    }
    # Server-owned fields: never taken from the browser.
    meeting["id"] = old.get("id") or uuid.uuid4().hex[:12]
    meeting["emails"] = old.get("emails", [])
    meeting["pdf_key"] = old.get("pdf_key", "")
    meeting["filed_key"] = old.get("filed_key", "")
    meeting["filed_at"] = old.get("filed_at", "")
    meeting["created_at"] = old.get("created_at") or now
    meeting["created_by"] = old.get("created_by") or caller_email
    meeting["updated_at"] = now
    meeting["updated_by"] = caller_email
    return meeting


# --- derived facts -----------------------------------------------------------
def year_of(m: dict) -> int:
    return date.fromisoformat(m["meeting_date"]).year


def attendance(m: dict) -> tuple[int, int, int]:
    """(lots represented, total lots, percent)."""
    lots = m["lots"]
    present = sum(1 for lot in lots if lot["members"].strip())
    return present, len(lots), round(100 * present / len(lots))


def signer_name(m: dict, role: str, fallback: str) -> str:
    for b in m["board"]:
        if b["office"].strip().lower() == role.lower():
            return b["name"]
    return fallback


def is_signed(m: dict) -> bool:
    return all(m["signatures"].get(k, {}).get("kind") for k, _, _ in SIGNERS)


def summary(m: dict) -> dict:
    present, total, pct = attendance(m)
    return {
        "id": m["id"], "meeting_date": m["meeting_date"], "year": year_of(m), "location": m["location"],
        "quorum": f"{present} of {total}", "signed": is_signed(m),
        "signed_count": sum(1 for k, _, _ in SIGNERS if m["signatures"].get(k, {}).get("kind")),
        "last_emailed": m["emails"][-1]["at"] if m.get("emails") else "", "updated_at": m.get("updated_at", ""),
    }


def file_name(m: dict) -> str:
    return f"Magnolia Meadows HOA - {year_of(m)} Annual Meeting Minutes.pdf"


# --- the wording -------------------------------------------------------------
def render_model(m: dict) -> dict:
    year = year_of(m)
    present, total, pct = attendance(m)
    lots = m["lots"]
    when = long_date(m["meeting_date"])
    start = f"{clock(m['meeting_time'])} ({m['meeting_time']})"
    declaration = "the Declaration of Protective Covenants and Restrictions"

    sections = []

    sections.append(("CALL TO ORDER", [("para", (
        f"The {year} Annual Meeting of the Magnolia Meadows Home Owners Association, Limited Liability Company, "
        f"was called to order at {clock(m['meeting_time'])} on {when}, at {m['location']}."))]))

    if present == total:
        intro = (f"Representatives from all {words(total)} member properties within the subdivision were present, "
                 f"constituting a quorum of 100% of the Association's voting lots (one vote per lot pursuant to "
                 f"Article 5, Section 2.B of {declaration}):")
    else:
        intro = (f"Representatives from {words(present)} of the {words(total)} member properties within the "
                 f"subdivision were present, representing {pct}% of the Association's voting lots (one vote per lot "
                 f"pursuant to Article 5, Section 2.B of {declaration}):")
    rows = [[lot["address"], lot["members"].strip() or "Not represented",
             f"{lot['votes']} Vote" + ("" if lot["votes"] == 1 else "s")] for lot in lots]
    sections.append(("ROLL CALL & QUORUM", [
        ("para", intro), ("table", ["PROPERTY ADDRESS", "MEMBERS PRESENT", "VOTE"], rows, [0.40, 0.45, 0.15])]))

    paid = [lot for lot in lots if lot["paid"]]
    unpaid = [lot for lot in lots if not lot["paid"]]
    amount = Decimal(m["amount_current"])
    if len(paid) == len(lots):
        who = (f"each of the {words(len(lots))} member properties" if len(lots) > 1 else "the member property")
        collected = (f"The Treasurer confirmed that the annual assessment of {money(amount)} per household was "
                     f"collected from {who} ({short_properties([l['address'] for l in paid])}), "
                     f"totaling {money(amount * len(paid))}.")
    elif paid:
        collected = (f"The Treasurer confirmed that the annual assessment of {money(amount)} per household was "
                     f"collected from {words(len(paid))} of the {words(len(lots))} member properties "
                     f"({short_properties([l['address'] for l in paid])}), totaling {money(amount * len(paid))}. "
                     f"The assessment remains outstanding for {short_properties([l['address'] for l in unpaid])}.")
    else:
        collected = (f"The Treasurer reported that the {money(amount)} annual assessment had not yet been collected "
                     f"from any of the member properties.")
    nxt = Decimal(m["amount_next"])
    if nxt == amount:
        decision = (f"Following review and discussion, the members agreed to keep the annual assessment at "
                    f"{money(nxt)} per lot for the upcoming {year + 1} calendar year.")
    else:
        decision = (f"Following review and discussion, the members agreed to set the annual assessment at "
                    f"{money(nxt)} per lot for the upcoming {year + 1} calendar year, changed from {money(amount)}.")
    sections.append(("FINANCIAL REPORT & ANNUAL ASSESSMENTS", [
        ("bullet", f"{year} Assessment Collection.", collected),
        ("bullet", f"{year + 1} Annual Assessment.", decision)]))

    maint = []
    if m["landscaping_text"].strip():
        maint.append(("bullet", "Landscaping & Detention Pond.", m["landscaping_text"].strip()))
    if m["insurance_text"].strip():
        maint.append(("bullet", "Liability Insurance.", m["insurance_text"].strip()))
    if maint:
        sections.append(("MAINTENANCE & INSURANCE", maint))

    lead = ("The members agreed that the Board of Directors shall continue serving in their existing offices without change:"
            if m["board_unchanged"] else "The members elected the following Board of Directors:")
    sections.append(("BOARD OF DIRECTORS", [
        ("para", lead), ("table", ["OFFICE", "NAME"], [[b["office"], b["name"]] for b in m["board"]], [0.40, 0.60])]))

    if m["covenants_text"].strip():
        sections.append(("COVENANTS AND RESTRICTIONS", [("para", m["covenants_text"].strip())]))

    if m["other_business"].strip():
        sections.append(("OTHER BUSINESS", [("para", p.strip()) for p in re.split(r"\n\s*\n", m["other_business"].strip()) if p.strip()]))

    adjourn = clock(m["adjourn_time"]) if m["adjourn_time"] else None
    sections.append(("ADJOURNMENT", [("adjourn", adjourn)]))

    signers = []
    for key, role, fallback in SIGNERS:
        signers.append({"key": key, "title": role, "name": signer_name(m, role, fallback),
                        "signature": m["signatures"].get(key, empty_signature()),
                        "date_text": (date.fromisoformat(m["signatures"][key]["date"]).strftime("%m/%d/%Y")
                                      if m["signatures"].get(key, {}).get("date") else "")})
    return {
        "association": ASSOCIATION.upper(),
        "subtitle": f"MINUTES OF THE {year} ANNUAL MEETING",
        "control_line": CONTROL_LINE,
        "info": [("DATE:", when), ("TIME:", start), ("LOCATION:", m["location"]),
                 ("QUORUM:", f"{present} of {total} Lots Present ({pct}%)")],
        "sections": [(_ROMAN[i], title, blocks) for i, (title, blocks) in enumerate(sections)],
        "certify": (f"The undersigned hereby certify that the foregoing minutes accurately reflect the proceedings "
                    f"and actions taken at the {year} Annual Meeting of the {ASSOCIATION}."),
        "signers": signers,
        "footer": f"{ASSOCIATION} \u2014 {year} Annual Meeting Minutes",
    }
