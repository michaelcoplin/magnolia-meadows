import copy
import math

import pytest

import minutes
import pdf
from common import ValidationError

NOW = "2027-12-04T15:00:00Z"
TODAY = "2027-12-04"


def clean(form, existing=None):
    return minutes.clean_meeting(form, existing, "me@example.com", TODAY, NOW)


def sample(date="2026-12-05"):
    return clean(minutes.default_form(date))


def text_of(model):
    out = []
    for _, title, blocks in model["sections"]:
        out.append(title)
        for b in blocks:
            out.extend(str(x) for x in b[1:3] if isinstance(x, str))
            if b[0] == "table":
                out.extend(c for row in b[2] for c in row)
    return "\n".join(out)


def test_defaults_reproduce_the_2026_minutes_wording():
    m = sample()
    model = minutes.render_model(m)
    assert model["subtitle"] == "MINUTES OF THE 2026 ANNUAL MEETING"
    assert dict(model["info"])["QUORUM:"] == "3 of 3 Lots Present (100%)"
    assert dict(model["info"])["TIME:"] == "2:00 PM (14:00)"
    assert dict(model["info"])["DATE:"] == "December 5, 2026"
    body = text_of(model)
    assert "Representatives from all three member properties" in body
    assert "collected from each of the three member properties (817, 821, and 825 Austin Dr.), totaling $1,500.00." in body
    assert "keep the annual assessment at $500.00 per lot for the upcoming 2027 calendar year." in body
    assert [s[1] for s in model["sections"]] == [
        "CALL TO ORDER", "ROLL CALL & QUORUM", "FINANCIAL REPORT & ANNUAL ASSESSMENTS",
        "MAINTENANCE & INSURANCE", "BOARD OF DIRECTORS", "COVENANTS AND RESTRICTIONS", "ADJOURNMENT"]
    assert [s[0] for s in model["sections"]][-1] == "VII"
    assert [(s["name"], s["title"]) for s in model["signers"]] == [("Michael Coplin", "Secretary"), ("Charles Varon", "President")]


def test_partial_attendance_does_not_claim_a_quorum():
    form = minutes.default_form("2027-12-04")
    form["lots"][1]["members"] = ""
    form["lots"][1]["paid"] = False
    model = minutes.render_model(clean(form))
    body = text_of(model)
    assert dict(model["info"])["QUORUM:"] == "2 of 3 Lots Present (67%)"
    assert "constituting a quorum" not in body
    assert "two of the three member properties" in body
    assert "Not represented" in body
    assert "remains outstanding for 821 Austin Dr." in body
    assert "totaling $1,000.00" in body


def test_changed_assessment_and_other_business_add_sections():
    form = minutes.default_form("2027-12-04")
    form["amount_next"] = "550"
    form["texts"]["other_business"] = "First item.\n\nSecond item."
    form["board_unchanged"] = False
    model = minutes.render_model(clean(form))
    body = text_of(model)
    assert "set the annual assessment at $550.00 per lot for the upcoming 2028 calendar year, changed from $500.00." in body
    assert "elected the following Board" in body
    titles = [s[1] for s in model["sections"]]
    assert titles.index("OTHER BUSINESS") == titles.index("ADJOURNMENT") - 1
    assert [s[0] for s in model["sections"]][-1] == "VIII"


def test_new_meeting_starts_from_the_latest_one():
    last = sample()
    last["amount_next"] = "525.00"
    last["lots"][0]["members"] = "Someone Else"
    form = minutes.default_form("2027-12-04", last)
    assert form["amount_current"] == "525.00" and form["amount_next"] == "525.00"
    assert form["lots"][0]["members"] == "Someone Else"
    assert form["meeting_date"] == "2027-12-04"
    assert form["signatures"]["secretary"]["kind"] == ""


@pytest.mark.parametrize("change", [
    {"meeting_date": "12/05/2026"}, {"meeting_time": "2pm"}, {"amount_current": "abc"}, {"amount_next": "-1"},
    {"lots": []}, {"board": []}, {"adjourn_time": "late"}, {"lots": [{"address": "", "members": "x"}]},
    {"board": [{"office": "President", "name": ""}]}, {"lots": [{"address": "1 A St", "votes": 99}]},
])
def test_rejects_bad_input(change):
    form = minutes.default_form("2026-12-05")
    form.update(change)
    with pytest.raises(ValidationError):
        clean(form)


def test_server_fields_cannot_be_set_by_the_browser():
    form = minutes.default_form("2026-12-05")
    form.update({"id": "evil", "emails": [{"to": ["x"]}], "pdf_key": "documents/secret.pdf", "created_by": "x"})
    m = clean(form)
    assert m["id"] != "evil" and m["emails"] == [] and m["pdf_key"] == "" and m["created_by"] == "me@example.com"


def test_signature_records_who_signed_and_keeps_it_when_unchanged():
    form = minutes.default_form("2026-12-05")
    form["signatures"]["secretary"] = {"kind": "typed", "typed": "Michael Coplin", "date": "2026-12-06"}
    first = minutes.clean_meeting(form, None, "michael@example.com", TODAY, NOW)
    sig = first["signatures"]["secretary"]
    assert (sig["signed_by"], sig["signed_at"], sig["date"]) == ("michael@example.com", NOW, "2026-12-06")
    again = minutes.clean_meeting(copy.deepcopy(form), first, "other@example.com", TODAY, "2027-01-01T00:00:00Z")
    assert again["signatures"]["secretary"]["signed_by"] == "michael@example.com"
    form["signatures"]["secretary"]["typed"] = "M. Coplin"
    changed = minutes.clean_meeting(form, first, "other@example.com", TODAY, "2027-01-01T00:00:00Z")
    assert changed["signatures"]["secretary"]["signed_by"] == "other@example.com"
    assert not minutes.is_signed(changed)
    form["signatures"]["president"] = {"kind": "typed", "typed": "Charles Varon"}
    both = clean(form)
    assert minutes.is_signed(both) and both["signatures"]["president"]["date"] == TODAY


def test_signature_clearing_and_stroke_validation():
    form = minutes.default_form("2026-12-05")
    form["signatures"]["secretary"] = {"kind": "drawn", "strokes": []}
    assert clean(form)["signatures"]["secretary"]["kind"] == ""
    for bad in ([[[2, 0.5]]], [[["a", 1]]], [["x"]], "no", [[[0, 0]]] * 61):
        form["signatures"]["secretary"] = {"kind": "drawn", "strokes": bad}
        with pytest.raises(ValidationError):
            clean(form)


def test_pdf_is_a_valid_two_page_document_with_the_minutes_text():
    m = sample()
    m["adjourn_time"] = "15:15"
    data = pdf.render_pdf(m)
    assert data.startswith(b"%PDF")
    fitz = pytest.importorskip("fitz")
    doc = fitz.open(stream=data, filetype="pdf")
    text = "".join(p.get_text() for p in doc)
    assert len(doc) == 2
    for needle in ("MINUTES OF THE 2026 ANNUAL MEETING", "Sue Varon, Martin Varon", "$1,500.00",
                   "Atlanta Professional Landscaping", "3:15 PM", "Michael Coplin", "Secretary", "Page 2 of 2"):
        assert needle in text


def test_pdf_with_signatures_and_hostile_text_still_renders():
    form = minutes.default_form("2026-12-05")
    form["texts"]["other_business"] = "**bold** __it__ --u-- ~~s~~ \u2603 emoji \U0001F600 and \u2019 quotes"
    form["lots"][0]["members"] = "Zo\u00eb O'Neil"
    wave = [[i / 50, 0.5 + 0.4 * math.sin(i / 5)] for i in range(51)]
    form["signatures"]["secretary"] = {"kind": "typed", "typed": "Michael Coplin", "date": "2026-12-06"}
    form["signatures"]["president"] = {"kind": "drawn", "strokes": [wave, [[0.5, 0.5]]], "date": "2026-12-06"}
    data = pdf.render_pdf(clean(form))
    assert data.startswith(b"%PDF")
    fitz = pytest.importorskip("fitz")
    text = "".join(p.get_text() for p in fitz.open(stream=data, filetype="pdf"))
    assert "12/06/2026" in text and "Michael Coplin" in text and "Zo\u00eb" in text


def test_long_content_flows_onto_more_pages_without_error():
    form = minutes.default_form("2026-12-05")
    form["texts"]["other_business"] = "\n\n".join(["A long paragraph of discussion. " * 30] * 8)
    form["lots"] = [{"address": f"{800 + i} Austin Dr., Smyrna, GA 30082", "members": "A B, C D", "votes": 1, "paid": True}
                    for i in range(25)]
    fitz = pytest.importorskip("fitz")
    doc = fitz.open(stream=pdf.render_pdf(clean(form)), filetype="pdf")
    assert len(doc) >= 4


# --- templates ---------------------------------------------------------------
def _custom(form, edit):
    layout = copy.deepcopy(form["template"])
    edit(layout)
    form = copy.deepcopy(form)
    form["template"] = {**layout, "id": "t1", "name": "Short"}
    return form


def test_removing_a_subsection_and_renaming_a_section():
    def edit(layout):
        maint = next(s for s in layout["sections"] if s["id"] == "maintenance")
        maint["title"] = "Maintenance"
        maint["items"] = [i for i in maint["items"] if i["id"] != "insurance"]
    m = clean(_custom(minutes.default_form("2027-12-04"), edit))
    model = minutes.render_model(m)
    titles = [s[1] for s in model["sections"]]
    assert "MAINTENANCE" in titles and "MAINTENANCE & INSURANCE" not in titles
    body = text_of(model)
    assert "Atlanta Professional Landscaping" in body and "Liability Insurance" not in body
    assert "existing liability insurance policy" not in body
    assert m["template"]["name"] == "Short" and "insurance" not in m["texts"]


def test_new_section_reordering_and_removing_a_section():
    def edit(layout):
        layout["sections"] = [s for s in layout["sections"] if s["id"] != "covenants"]
        layout["sections"].insert(3, {"id": "safety", "type": "text", "title": "Safety",
                                      "items": [{"id": "pool", "heading": "Pool fence", "text": ""}]})
    form = _custom(minutes.default_form("2027-12-04"), edit)
    form["texts"]["pool"] = "The fence was inspected."
    model = minutes.render_model(clean(form))
    titles = [s[1] for s in model["sections"]]
    assert titles == ["CALL TO ORDER", "ROLL CALL & QUORUM", "FINANCIAL REPORT & ANNUAL ASSESSMENTS", "SAFETY",
                      "MAINTENANCE & INSURANCE", "BOARD OF DIRECTORS", "ADJOURNMENT"]
    assert ("bullet", "Pool fence.", "The fence was inspected.") in model["sections"][3][2]
    assert [s[0] for s in model["sections"]][3] == "IV"
    # Text of a sub section with no wording leaves the whole section out.
    form["texts"]["pool"] = ""
    assert "SAFETY" not in [s[1] for s in minutes.render_model(clean(form))["sections"]]


def test_texts_for_removed_subsections_are_dropped_and_extras_ignored():
    form = minutes.default_form("2027-12-04")
    form["texts"]["not_in_template"] = "stray"
    m = clean(form)
    assert "not_in_template" not in m["texts"]


def test_older_meetings_get_the_default_template_with_their_wording():
    legacy = {k: v for k, v in sample().items() if k not in ("template", "texts")}
    legacy.update({"landscaping_text": "Old landscaping.", "insurance_text": "Old insurance.",
                   "covenants_text": "Old covenants.", "other_business": "Old other."})
    norm = minutes.normalize(legacy)
    assert norm["template"] == minutes.default_template() and "landscaping_text" not in norm
    assert norm["texts"] == {"landscaping": "Old landscaping.", "insurance": "Old insurance.",
                             "covenants": "Old covenants.", "other_business": "Old other."}
    body = text_of(minutes.render_model(legacy))
    assert "Old landscaping." in body and "Old other." in body
    assert minutes.normalize(norm) == norm  # already current: unchanged


def test_new_meeting_keeps_the_layout_of_the_latest_one():
    last = _custom(minutes.default_form("2026-12-05"), lambda l: l["sections"].pop())
    form = minutes.default_form("2027-12-04", clean(last))
    assert form["template"]["name"] == "Short" and form["template"]["sections"][-1]["id"] == "other"


@pytest.mark.parametrize("edit", [
    lambda l: l.update(sections=[]),
    lambda l: l["sections"][0].update(type="nonsense"),
    lambda l: l["sections"][0].update(title=""),
    lambda l: l["sections"][0].update(title="x" * 101),
    lambda l: l["sections"].append(copy.deepcopy(l["sections"][1])),  # built-in used twice
    lambda l: l["sections"].append({**copy.deepcopy(l["sections"][3]), "id": "dup"}),  # sub section ids repeat
    lambda l: l["sections"][3]["items"][0].update(id="bad id!"),
    lambda l: l["sections"][3]["items"].extend({"id": f"i{n}", "heading": "", "text": ""} for n in range(25)),
    lambda l: l.update(sections=[{"id": f"s{n}", "type": "text", "title": "T", "items": []} for n in range(21)]),
    lambda l: l.update(name=""),
])
def test_bad_templates_are_rejected(edit):
    form = minutes.default_form("2026-12-05")
    edit(form["template"])
    with pytest.raises(ValidationError):
        clean(form)
