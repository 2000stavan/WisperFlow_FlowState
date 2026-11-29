"""Results export (TASKS 7.4): one ZIP with every answer sheet and a summary CSV."""

import csv
import html
import io
import zipfile

from ..models import ExamRow, ExamSessionRow, StudentRow
from ..schemas import AnswerDocument, QuestionPaper
from .braille import to_braille, to_brf
from .diagram import describe as describe_diagram
from .nemeth import to_nemeth


def readable(sentence, braille: bool = False) -> str:
    """A sentence as plain text: diagrams (TASKS 9.2) as their spoken description, not Mermaid source; a
    multiple-choice answer as "Answer: B" (survey S1); in braille, formulas in Nemeth Code (survey S7)."""
    if sentence.kind == "diagram":
        return describe_diagram(sentence.text)
    if sentence.kind == "choice":
        return f"Answer: {sentence.text}"
    if braille and sentence.kind == "formula":
        return to_nemeth(sentence.text) or sentence.text
    return sentence.text


def answer_lines(
    title: str, student: StudentRow, paper: QuestionPaper, document: AnswerDocument | None, *, braille: bool = False
) -> list[str]:
    lines = [title, f"{student.name} ({student.roll_number})", ""]
    for q in paper.questions:
        answer = next((a for a in document.answers if a.number == q.number), None) if document else None
        lines.append(f"Q{q.number}. {q.text}")
        lines.extend(f"({chr(65 + i)}) {o}" for i, o in enumerate(q.options or []))
        for p in answer.paragraphs if answer else []:
            if p.sentences:
                lines.append(" ".join(readable(s, braille) for s in p.sentences))
        lines.append("")
    return lines


def sheet_html(
    exam: ExamRow, student: StudentRow, paper: QuestionPaper, session: ExamSessionRow, document: AnswerDocument | None,
    verify_link: str | None,
) -> str:  # fmt: skip
    """A printable answer sheet (open and print to PDF). Hindi and other scripts render in any browser."""
    e = html.escape
    parts = [
        "<!doctype html><meta charset='utf-8'>",
        f"<title>{e(exam.title)} · {e(student.roll_number)}</title>",
        "<style>body{font:16px/1.6 system-ui,sans-serif;max-width:46rem;margin:2rem auto;padding:0 1rem}"
        "h2{font-size:1.05rem;margin-top:1.5rem}footer{margin-top:2rem;font-size:.85rem;color:#444}</style>",
        f"<h1>{e(exam.title)}</h1>",
        f"<p>{e(student.name)} · Roll {e(student.roll_number)}<br>Submitted {e(session.submitted_at or '—')}"
        f"{' (by the server at the deadline)' if session.submitted_by == 'server' else ''}</p>",
    ]
    for q in paper.questions:
        parts.append(f"<h2 lang='{e(q.lang)}'>Q{q.number}. {e(q.text)} ({q.marks:g})</h2>")
        answer = next((a for a in document.answers if a.number == q.number), None) if document else None
        for p in answer.paragraphs if answer else []:
            if p.sentences:
                parts.append(f"<p lang='{e(q.lang)}'>{e(' '.join(readable(s) for s in p.sentences))}</p>")
    verified = (session.verify or {}).get("ok")
    parts.append(
        f"<footer>Session {e(session.id)} · verification: {'all sentences match' if verified else 'see the review page'}"
        + (f"<br>Check this sheet: <a href='{e(verify_link)}'>{e(verify_link[:60])}…</a>" if verify_link else "")
        + "</footer>"
    )
    return "".join(parts)


def summary_csv(rows: list[dict]) -> str:
    out = io.StringIO()
    fields = ["roll_number", "name", "state", "submitted_at", "submitted_by", "questions_answered", "words",
              "verified", "voice_warnings", "marks", "out_of"]  # fmt: skip
    writer = csv.DictWriter(out, fieldnames=fields)
    writer.writeheader()
    for row in rows:
        writer.writerow({k: row.get(k, "") for k in fields})
    return "﻿" + out.getvalue()  # BOM so spreadsheet apps read Hindi names correctly


def build_zip(summary: list[dict], sheets: list[tuple[str, str, str]]) -> bytes:
    """sheets: (roll number, sheet HTML, Braille lines)."""
    buffer = io.BytesIO()
    with zipfile.ZipFile(buffer, "w", zipfile.ZIP_DEFLATED) as z:
        z.writestr("summary.csv", summary_csv(summary))
        for roll, page, text in sheets:
            safe = "".join(c if c.isalnum() or c in "-_" else "_" for c in roll)
            z.writestr(f"sheets/{safe}.html", page)
            z.writestr(f"braille/{safe}.brf", to_brf(to_braille(text)))
    return buffer.getvalue()
