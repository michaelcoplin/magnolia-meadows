"""Draws the meeting minutes PDF with fpdf2 (core Times font, no images, no Pillow).

All wording comes from ``minutes.render_model``; this file is only layout. Drawn
signatures are vector lines (the browser sends normalized stroke points), so no image
library is needed. Text is limited to what the core fonts can print (Windows-1252).
"""
import re
from datetime import datetime, timezone

from fpdf import FPDF

import minutes

INK = (31, 41, 38)
GREEN = (47, 74, 63)
GRAY = (107, 114, 110)
RULE = (214, 220, 217)
TINT = (238, 242, 240)
PANEL = (245, 247, 246)
SIGN_INK = (20, 33, 94)

MARGIN = 22.0
BODY_SIZE = 10.5
LINE_H = 5.4
SIG_W, SIG_H, SIG_GAP = 78.0, 14.0, 10.0


def safe(text: str) -> str:
    """Text the core font can print, with fpdf2's markdown markers neutralized."""
    text = str(text).replace("\u2011", "-").replace("\u00a0", " ")
    text = text.encode("cp1252", "replace").decode("cp1252")
    for marker, plain in (("**", "*"), ("__", "_"), ("--", "-"), ("~~", "~")):
        while marker in text:
            text = text.replace(marker, plain)
    return text


def _italicize_declaration(text: str) -> str:
    return text.replace(minutes.DECLARATION, f"__{minutes.DECLARATION}__")


class _Doc(FPDF):
    footer_text = ""

    def footer(self):
        self.set_draw_color(*RULE)
        self.set_line_width(0.2)
        self.line(MARGIN, 273, self.w - MARGIN, 273)
        self.set_font("Times", "", 8.5)
        self.set_text_color(*GRAY)
        self.set_xy(MARGIN, 275.5)
        self.cell(120, 4, self.footer_text)
        self.set_xy(self.w - MARGIN - 40, 275.5)
        self.cell(40, 4, f"Page {self.page_no()} of {{nb}}", align="R")


def _ensure(pdf: FPDF, height: float) -> None:
    if pdf.get_y() + height > pdf.page_break_trigger:
        pdf.add_page()


def _heading(pdf: FPDF, numeral: str, title: str, keep_with: float) -> None:
    _ensure(pdf, 14 + keep_with)
    pdf.ln(3.5)
    pdf.set_font("Times", "B", 10.5)
    pdf.set_text_color(*GREEN)
    pdf.set_char_spacing(0.5)
    pdf.set_x(MARGIN)
    pdf.cell(0, 6, safe(f"{numeral}. {title}"), new_x="LMARGIN", new_y="NEXT")
    pdf.set_char_spacing(0)
    pdf.set_draw_color(*RULE)
    pdf.set_line_width(0.25)
    y = pdf.get_y()
    pdf.line(MARGIN, y, pdf.w - MARGIN, y)
    pdf.ln(2.5)


def _lines(pdf: FPDF, width: float, text: str, markdown: bool = False) -> int:
    return len(pdf.multi_cell(width, LINE_H, text, dry_run=True, output="LINES", markdown=markdown))


def _para(pdf: FPDF, text: str, indent: float = 0.0, markdown: bool = True) -> None:
    pdf.set_font("Times", "", BODY_SIZE)
    pdf.set_text_color(*INK)
    pdf.set_x(MARGIN + indent)
    pdf.multi_cell(pdf.w - 2 * MARGIN - indent, LINE_H, text, align="J", markdown=markdown,
                   new_x="LMARGIN", new_y="NEXT")
    pdf.ln(1.8)


def _bullet(pdf: FPDF, lead: str, text: str) -> None:
    width = pdf.w - 2 * MARGIN - 6
    body = f"**{safe(lead)}** {safe(text)}"
    pdf.set_font("Times", "", BODY_SIZE)
    _ensure(pdf, LINE_H * 2)
    y = pdf.get_y()
    pdf.set_fill_color(*GREEN)
    pdf.ellipse(MARGIN + 1.6, y + 2.1, 1.1, 1.1, style="F")
    pdf.set_text_color(*INK)
    pdf.set_x(MARGIN + 6)
    pdf.multi_cell(width, LINE_H, body, align="J", markdown=True, new_x="LMARGIN", new_y="NEXT")
    pdf.ln(1.8)


def _table_height(pdf: FPDF, headers, rows, fractions) -> float:
    total = pdf.w - 2 * MARGIN
    pdf.set_font("Times", "", 10)
    height = 8.0
    for row in rows:
        n = max(_lines(pdf, total * f - 6, safe(cell)) for cell, f in zip(row, fractions))
        height += n * 5 + 3.6
    return height


def _table(pdf: FPDF, headers, rows, fractions) -> None:
    total = pdf.w - 2 * MARGIN
    widths = [total * f for f in fractions]
    x0 = MARGIN
    # Header row
    pdf.set_fill_color(*TINT)
    pdf.set_draw_color(*GREEN)
    pdf.set_line_width(0.4)
    y = pdf.get_y()
    pdf.rect(x0, y, total, 8, style="F")
    pdf.line(x0, y, x0 + total, y)
    pdf.set_font("Times", "B", 8.5)
    pdf.set_text_color(*INK)
    pdf.set_char_spacing(0.5)
    x = x0
    for text, w in zip(headers, widths):
        pdf.set_xy(x + 3, y + 1.6)
        pdf.cell(w - 6, 5, text)
        x += w
    pdf.set_char_spacing(0)
    pdf.set_draw_color(*GREEN)
    pdf.line(x0, y + 8, x0 + total, y + 8)
    y += 8
    for i, row in enumerate(rows):
        pdf.set_font("Times", "", 10)
        cells = [safe(c) for c in row]
        n = max(_lines(pdf, w - 6, c) for c, w in zip(cells, widths))
        h = n * 5 + 3.6
        if y + h > pdf.page_break_trigger:
            pdf.add_page()
            y = pdf.get_y()
        x = x0
        pdf.set_text_color(*INK)
        for c, w in zip(cells, widths):
            pdf.set_xy(x + 3, y + 1.8)
            pdf.multi_cell(w - 6, 5, c, new_x="LEFT", new_y="TOP")
            x += w
        y += h
        last = i == len(rows) - 1
        pdf.set_draw_color(*(GREEN if last else RULE))
        pdf.set_line_width(0.4 if last else 0.2)
        pdf.line(x0, y, x0 + total, y)
    pdf.set_xy(MARGIN, y + 3)


def _adjourn(pdf: FPDF, when: str | None) -> None:
    pdf.set_font("Times", "", BODY_SIZE)
    pdf.set_text_color(*INK)
    pdf.set_x(MARGIN)
    pdf.multi_cell(pdf.w - 2 * MARGIN, LINE_H,
                   "There being no further business to come before the members, the meeting was adjourned at "
                   + (f"--{safe(when)}--" if when else "______________") + ".",
                   align="J", markdown=True, new_x="LMARGIN", new_y="NEXT")
    pdf.ln(1.8)


def _signature(pdf: FPDF, x: float, y: float, signer: dict) -> None:
    sig = signer["signature"]
    pdf.set_draw_color(*GREEN)
    pdf.set_line_width(0.4)
    pdf.line(x, y + SIG_H, x + SIG_W, y + SIG_H)
    if sig.get("kind") == "typed" and sig.get("typed"):
        pdf.set_font("Times", "I", 20)
        pdf.set_text_color(*SIGN_INK)
        pdf.set_xy(x + 1, y + SIG_H - 9.5)
        pdf.cell(SIG_W - 2, 9, safe(sig["typed"]))
    elif sig.get("kind") == "drawn":
        pdf.set_draw_color(*SIGN_INK)
        pdf.set_line_width(0.45)
        for stroke in sig.get("strokes", []):
            pts = [(x + px * SIG_W, y + py * SIG_H) for px, py in stroke]
            if len(pts) == 1:
                pts.append((pts[0][0] + 0.1, pts[0][1]))
            pdf.polyline(pts)
    # Printed name and office
    pdf.set_text_color(*INK)
    pdf.set_xy(x, y + SIG_H + 1.5)
    pdf.set_font("Times", "B", BODY_SIZE)
    name = safe(signer["name"])
    pdf.cell(pdf.get_string_width(name) + 0.5, 5.5, name)
    pdf.set_font("Times", "", BODY_SIZE)
    pdf.cell(0, 5.5, safe(f", {signer['title']}"))
    # Date line
    ly = y + SIG_H + 15
    pdf.set_draw_color(*GREEN)
    pdf.set_line_width(0.3)
    pdf.line(x, ly, x + 40, ly)
    if signer["date_text"]:
        pdf.set_font("Times", "", BODY_SIZE)
        pdf.set_xy(x, ly - 5.6)
        pdf.cell(40, 5, signer["date_text"])
    pdf.set_font("Times", "", 8.5)
    pdf.set_text_color(*GRAY)
    pdf.set_xy(x, ly + 0.8)
    pdf.cell(40, 4, "Date")


def render_pdf(meeting: dict) -> bytes:
    model = minutes.render_model(meeting)
    pdf = _Doc(orientation="P", unit="mm", format="A4")
    pdf.core_fonts_encoding = "cp1252"
    pdf.c_margin = 0
    pdf.footer_text = safe(model["footer"])
    pdf.alias_nb_pages("{nb}")
    pdf.set_margins(MARGIN, 20, MARGIN)
    pdf.set_auto_page_break(auto=True, margin=25)
    pdf.set_title(safe(model["subtitle"].title()))
    pdf.set_author(safe(minutes.ASSOCIATION))
    pdf.set_creation_date(datetime.now(timezone.utc))
    pdf.add_page()

    width = pdf.w - 2 * MARGIN
    # Letterhead
    pdf.set_y(22)
    pdf.set_font("Times", "", 15)
    pdf.set_text_color(*INK)
    pdf.set_char_spacing(1.3)
    pdf.cell(width, 7, safe(model["association"]), align="C", new_x="LMARGIN", new_y="NEXT")
    pdf.set_font("Times", "B", 11)
    pdf.set_text_color(*GREEN)
    pdf.set_char_spacing(0.8)
    pdf.cell(width, 6.5, safe(model["subtitle"]), align="C", new_x="LMARGIN", new_y="NEXT")
    pdf.set_char_spacing(0)
    pdf.set_font("Times", "I", 8.5)
    pdf.set_text_color(*GRAY)
    pdf.cell(width, 5.5, safe(model["control_line"]), align="C", new_x="LMARGIN", new_y="NEXT")
    y = pdf.get_y() + 2.5
    pdf.set_draw_color(*GREEN)
    pdf.set_line_width(0.6)
    pdf.line(MARGIN, y, MARGIN + width, y)
    pdf.set_line_width(0.2)
    pdf.line(MARGIN, y + 1.2, MARGIN + width, y + 1.2)

    # Date / time / location / quorum panel
    py = y + 7
    pdf.set_fill_color(*PANEL)
    pdf.set_draw_color(*RULE)
    pdf.set_line_width(0.25)
    pdf.rect(MARGIN, py, width, 19, style="DF")
    col = [(MARGIN + 4, 22, 54), (MARGIN + 92, 18, 52)]
    for i, (label, value) in enumerate(model["info"]):
        cx, lw, vw = col[i % 2]
        cy = py + 3.2 + (i // 2) * 8.6
        pdf.set_font("Times", "B", 8)
        pdf.set_text_color(*GREEN)
        pdf.set_char_spacing(0.5)
        pdf.set_xy(cx, cy + 0.6)
        pdf.cell(lw, 5, label)
        pdf.set_char_spacing(0)
        pdf.set_font("Times", "", 10.5)
        pdf.set_text_color(*INK)
        pdf.set_xy(cx + lw, cy)
        pdf.cell(vw, 6, safe(value))
    pdf.set_y(py + 19 + 1)

    for numeral, title, blocks in model["sections"]:
        first = blocks[0]
        keep = 16 if first[0] in ("para", "bullet", "adjourn") else 24
        if first[0] == "para" and len(blocks) > 1 and blocks[1][0] == "table":
            keep = _lines(pdf, width, safe(first[1])) * LINE_H + _table_height(pdf, blocks[1][1], blocks[1][2], blocks[1][3])
        _heading(pdf, numeral, title, min(keep, 90))
        for block in blocks:
            kind = block[0]
            if kind == "para":
                _para(pdf, _italicize_declaration(safe(block[1])))
            elif kind == "bullet":
                _bullet(pdf, block[1], block[2])
            elif kind == "table":
                _table(pdf, block[1], [[safe(c) for c in r] for r in block[2]], block[3])
            elif kind == "adjourn":
                _adjourn(pdf, block[1])

    # Certification and signatures kept together on one page.
    _ensure(pdf, 62)
    pdf.ln(3)
    y = pdf.get_y()
    pdf.set_draw_color(*GREEN)
    pdf.set_line_width(0.6)
    pdf.line(MARGIN, y, MARGIN + width, y)
    pdf.ln(5)
    pdf.set_font("Times", "I", 10)
    pdf.set_text_color(*INK)
    pdf.set_x(MARGIN)
    pdf.multi_cell(width, 5, safe(model["certify"]), align="J", new_x="LMARGIN", new_y="NEXT")
    sy = pdf.get_y() + 9
    for i, signer in enumerate(model["signers"]):
        _signature(pdf, MARGIN + i * (SIG_W + SIG_GAP), sy, signer)

    return bytes(pdf.output())
