"""Fingerprinting, byte-for-byte identical to packages/contracts/src/hash.ts.

The browser seals log entries and the server re-checks them, so these functions must give
the same output as the TypeScript ones for every input. tests/test_vectors.py enforces it.
"""

import hashlib
import json
import re
import unicodedata
from collections.abc import Iterable
from typing import Any

GENESIS_HASH = "0" * 64

# Exactly JavaScript's \s: ASCII whitespace plus the Unicode space separators, line/paragraph
# separators and the BOM. Python's own \s differs (it includes \x1c-\x1f, excludes ﻿).
_JS_WHITESPACE = re.compile("[\t\n\v\f\r    -     　﻿]+")

#: The body fields of a log entry, in the order computeEntryHash lists them.
ENTRY_FIELDS = (
    "sessionId",
    "seq",
    "op",
    "sentenceId",
    "textHash",
    "audioHash",
    "source",
    "detail",
    "clientTime",
    "prevHash",
)

#: Fingerprinted only when present (added in later phases; older chains don't have them).
OPTIONAL_FIELDS = ("transcriptId", "layoutHash")


def normalize_text(text: str) -> str:
    """NFC, every whitespace run → one space, trimmed (JS: normalize('NFC').replace(/\\s+/g,' ').trim())."""
    return _JS_WHITESPACE.sub(" ", unicodedata.normalize("NFC", text)).strip(" ")


def _js_string(value: str) -> str:
    # json.dumps(ensure_ascii=False) escapes exactly what JSON.stringify escapes: quote, backslash,
    # \b \f \n \r \t, and other C0 controls as lowercase \u00xx. Non-ASCII, DEL, U+2028/9 stay literal.
    return json.dumps(value, ensure_ascii=False)


def canonical_json(value: Any) -> str:
    """JSON with object keys sorted at every level (JS canonicalJson)."""
    if value is None:
        return "null"
    if isinstance(value, bool):
        return "true" if value else "false"
    if isinstance(value, str):
        return _js_string(value)
    if isinstance(value, int):
        return str(value)
    if isinstance(value, float):
        if value.is_integer():
            return str(int(value))
        return json.dumps(value)
    if isinstance(value, (list, tuple)):
        return "[" + ",".join(canonical_json(v) for v in value) + "]"
    if isinstance(value, dict):
        items = sorted(value.items(), key=lambda kv: kv[0])
        return "{" + ",".join(f"{_js_string(k)}:{canonical_json(v)}" for k, v in items) + "}"
    raise TypeError(f"cannot fingerprint {type(value).__name__}")


def sha256_hex(data: str | bytes) -> str:
    return hashlib.sha256(data.encode("utf-8") if isinstance(data, str) else data).hexdigest()


def hash_text(text: str) -> str:
    return sha256_hex(normalize_text(text))


def compute_entry_hash(entry: dict[str, Any]) -> str:
    """Hash of a log entry's body fields only (camelCase keys, as sent over the wire).

    transcriptId and layoutHash are included only when present, so entries written before
    Phase 2 (transcripts) and Phase 4 (order) still verify.
    """
    body = {field: entry.get(field) for field in ENTRY_FIELDS}
    for optional in OPTIONAL_FIELDS:
        if entry.get(optional) is not None:
            body[optional] = entry[optional]
    return sha256_hex(canonical_json(body))


def layout_of(document: dict[str, Any]) -> dict[str, list[list[str]]]:
    """The answer's structure without text (JS layoutOf): per answered question, its non-empty
    paragraphs in order, each the ids of its sentences in order. Takes the camelCase document."""
    layout: dict[str, list[list[str]]] = {}
    for answer in document.get("answers", []):
        paragraphs = [[s["id"] for s in p["sentences"]] for p in answer["paragraphs"]]
        paragraphs = [ids for ids in paragraphs if ids]
        if paragraphs:
            layout[str(answer["number"])] = paragraphs
    return layout


def hash_layout(document: dict[str, Any]) -> str:
    return sha256_hex(canonical_json(layout_of(document)))


#: Ops that change the answer, so they must say what its structure is afterwards (Phase 4).
STRUCTURAL_OPS = ("insert", "replace", "delete", "move")


def latest_layout_hash(entries: Iterable[dict[str, Any]]) -> tuple[str | None, bool]:
    """(the last layoutHash in the chain, whether any entry changed the answer at all)."""
    latest: str | None = None
    changed = False
    for entry in entries:
        if entry.get("op") in STRUCTURAL_OPS:
            changed = True
            if entry.get("layoutHash"):
                latest = entry["layoutHash"]
    return latest, changed


def check_chain(entries: Iterable[dict[str, Any]]) -> tuple[bool, int | None]:
    """Seq order, prevHash links and every entryHash. Returns (intact, first broken seq)."""
    prev = GENESIS_HASH
    for index, entry in enumerate(entries):
        if (
            entry.get("seq") != index
            or entry.get("prevHash") != prev
            or entry.get("entryHash") != compute_entry_hash(entry)
        ):
            return False, index
        prev = entry["entryHash"]
    return True, None


def replay_text_hashes(records: Iterable[Any], entry_of=lambda r: r["entry"]) -> dict[str, tuple[str, Any]]:
    """Latest text fingerprint of every live sentence, with the record that set it."""
    state: dict[str, tuple[str, Any]] = {}
    for record in records:
        entry = entry_of(record)
        sentence_id, op, text_hash = entry.get("sentenceId"), entry.get("op"), entry.get("textHash")
        if not sentence_id:
            continue
        if op in ("insert", "replace") and text_hash:
            state[sentence_id] = (text_hash, record)
        elif op == "delete":
            state.pop(sentence_id, None)
    return state
