"""Class roster from a CSV file (TASKS 7.3): check every row, preview, then add the good ones."""

import csv
import io
from typing import get_args

from pydantic import ValidationError

from ..schemas import Language, RosterRow, StudentInput

LANGUAGE_CODES = set(get_args(Language))
#: Header names people actually use, mapped to the field they mean.
HEADERS = {
    "name": "name",
    "student": "name",
    "student name": "name",
    "roll": "roll_number",
    "roll no": "roll_number",
    "roll number": "roll_number",
    "rollnumber": "roll_number",
    "roll_number": "roll_number",
    "language": "language",
    "lang": "language",
    "needs": "needs",
    "notes": "needs",
    "keyterms": "keyterms",
    "words": "keyterms",
}
LANGUAGE_NAMES = {
    "english": "en-IN", "hindi": "hi-IN", "marathi": "mr-IN", "bengali": "bn-IN", "gujarati": "gu-IN",
    "kannada": "kn-IN", "malayalam": "ml-IN", "odia": "od-IN", "punjabi": "pa-IN", "tamil": "ta-IN", "telugu": "te-IN",
}  # fmt: skip


def _language(value: str) -> str:
    v = value.strip()
    if not v:
        return "en-IN"
    if v in LANGUAGE_CODES:
        return v
    short = v.lower()
    for code in LANGUAGE_CODES:
        if short == code.split("-")[0]:
            return code
    return LANGUAGE_NAMES.get(short, v)


def parse_roster(text: str) -> tuple[list[RosterRow], list[StudentInput | None]]:
    """Rows as the teacher will see them, and the valid student for each (None for an error row)."""
    sample = text.lstrip("﻿")
    try:
        dialect = csv.Sniffer().sniff(sample[:2000], delimiters=",;\t")
    except csv.Error:
        dialect = csv.excel
    reader = csv.reader(io.StringIO(sample), dialect)
    header = next(reader, None)
    if not header:
        return [], []
    fields = [HEADERS.get(h.strip().lower()) for h in header]
    if "name" not in fields or "roll_number" not in fields:
        row = RosterRow(line=1, name="", roll_number="", language="", needs="", status="error",
                        error="The first line must name the columns, with at least name and roll number.")  # fmt: skip
        return [row], [None]
    rows: list[RosterRow] = []
    students: list[StudentInput | None] = []
    seen: set[str] = set()
    for line, values in enumerate(reader, start=2):
        if not any(v.strip() for v in values):
            continue
        data = {f: v.strip() for f, v in zip(fields, values, strict=False) if f}
        data["language"] = _language(data.get("language", ""))
        keyterms = [k.strip() for k in data.pop("keyterms", "").replace(";", "|").split("|") if k.strip()]
        shown = dict(
            line=line, name=data.get("name", ""), roll_number=data.get("roll_number", ""),
            language=data["language"], needs=data.get("needs", ""),
        )  # fmt: skip
        try:
            student = StudentInput.model_validate({**data, "keyterms": keyterms})
        except ValidationError as err:
            first = err.errors()[0]
            where = ".".join(str(p) for p in first["loc"])
            message = "unknown language" if where == "language" else f"{where.replace('_', ' ')}: {first['msg']}"
            rows.append(RosterRow(**shown, status="error", error=message))
            students.append(None)
            continue
        key = student.roll_number.lower()
        if key in seen:
            rows.append(RosterRow(**shown, status="error", error="roll number repeated in this file"))
            students.append(None)
            continue
        seen.add(key)
        rows.append(RosterRow(**shown, status="new"))
        students.append(student)
    return rows, students
