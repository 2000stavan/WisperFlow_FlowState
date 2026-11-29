"""Server-attested transcription (TASKS Phase 2).

The server records every transcript it produces (which words, from which audio). Verification then
asks, for each sentence: did these words come from something the server itself heard?

- A sentence dictated in one go must be a contiguous run of words from that dictation's transcript.
- A sentence later changed by voice commands (replace, spell, undo) may only use words from the
  transcripts in its own history: the dictation plus the commands that changed it.
- A formula must be exactly the LaTeX the server produced from the spoken command.
- Typed edits are labelled "typed", and only count as attested where the exam allows the keyboard.

Words are compared case-insensitively, ignoring punctuation, so the browser's sentence splitting,
capitalisation and strict-mode punctuation ("comma" → ",") don't matter.
"""

import unicodedata
from collections import Counter
from collections.abc import Iterable
from dataclasses import dataclass, field

from ..models import TranscriptRow
from ..security import decrypt
from .diagram import parse as parse_diagram
from .hashing import hash_text
from .keys import DataKey

#: Punctuation the student can speak in strict mode; the browser replaces these words with symbols.
_SPOKEN_PUNCTUATION = (
    "full stop", "period", "comma", "question mark", "exclamation mark", "exclamation point", "colon",
    "semicolon", "semi colon", "पूर्ण विराम", "पूर्णविराम", "अल्पविराम", "अल्प विराम", "प्रश्नवाचक चिह्न",
)  # fmt: skip


def words(text: str) -> list[str]:
    """Lower-cased words (letters, digits and combining marks), punctuation dropped."""
    out: list[str] = []
    current: list[str] = []
    for ch in unicodedata.normalize("NFC", text).casefold():
        if unicodedata.category(ch)[0] in "LNM":
            current.append(ch)
        elif current:
            out.append("".join(current))
            current = []
    if current:
        out.append("".join(current))
    return out


_PUNCTUATION_WORDS = sorted((words(p) for p in _SPOKEN_PUNCTUATION), key=len, reverse=True)


def without_spoken_punctuation(tokens: list[str]) -> list[str]:
    out: list[str] = []
    i = 0
    while i < len(tokens):
        phrase = next((p for p in _PUNCTUATION_WORDS if tokens[i : i + len(p)] == p), None)
        if phrase:
            i += len(phrase)
        else:
            out.append(tokens[i])
            i += 1
    return out


def spelled_words(tokens: list[str]) -> list[str]:
    """Words spelled letter by letter ("A K B A R" → "akbar"): every run of two or more single letters."""
    out: list[str] = []
    run: list[str] = []
    for token in [*tokens, ""]:
        if len(token) == 1:
            run.append(token)
            continue
        if len(run) >= 2:
            out.append("".join(run))
        run = []
    return out


def is_contiguous(needle: list[str], haystack: list[str]) -> bool:
    if not needle:
        return True
    n = len(needle)
    return any(haystack[i : i + n] == needle for i in range(len(haystack) - n + 1))


def uses_only(needle: list[str], pool: Iterable[str]) -> bool:
    """Every word of needle is in pool, at most as many times as pool has it."""
    return not (Counter(needle) - Counter(pool))


def from_dictation(sentence: str, transcript: str) -> bool:
    s, t = words(sentence), words(transcript)
    return is_contiguous(s, t) or is_contiguous(s, without_spoken_punctuation(t))


def from_speech(sentence: str, transcripts: Iterable[str]) -> bool:
    pool: list[str] = []
    for text in transcripts:
        tokens = words(text)
        pool += tokens + spelled_words(tokens)
    return uses_only(words(sentence), pool)


def overused(dictated: Iterable[tuple[str, str, str]], transcripts: dict) -> set[str]:
    """Sentences dictated in one go whose transcript was used for more words than it holds (B5).

    dictated: (sentence id, transcript id, text). Returns the sentence ids sharing an over-used transcript.
    """
    groups: dict[str, list[tuple[str, str]]] = {}
    for sentence_id, transcript_id, text in dictated:
        groups.setdefault(transcript_id, []).append((sentence_id, text))
    bad: set[str] = set()
    for transcript_id, items in groups.items():
        t = transcripts.get(transcript_id)
        if t is None or len(items) < 2:
            continue
        used = Counter(w for _, text in items for w in words(text))
        if used - Counter(words(t.text)):
            bad.update(sentence_id for sentence_id, _ in items)
    return bad


@dataclass
class Transcript:
    id: str
    kind: str
    audio_hash: str | None
    text: str
    source_transcript_id: str | None
    voice_similarity: float | None = None
    spoof_score: float | None = None
    second_voice_seconds: float | None = None


def load(key: "bytes | DataKey", rows: Iterable[TranscriptRow]) -> dict[str, Transcript]:
    return {
        r.id: Transcript(
            r.id,
            r.kind,
            r.audio_hash,
            decrypt(key, r.text_enc).decode("utf-8"),
            r.source_transcript_id,
            r.voice_similarity,
            r.spoof_score,
            r.second_voice_seconds,
        )
        for r in rows
    }


@dataclass
class Origin:
    """Where a witnessed sentence came from, and whether its words are backed by what the server heard."""

    origin: str  # spoken | voice_edit | typed
    attested: bool
    reasons: list[str] = field(default_factory=list)


def entry_kind(entry: dict, transcripts: dict[str, Transcript]) -> str:
    """voice: backed by a server transcript; typed: keyboard (or a typed command); unattested: claims audio, no transcript."""
    transcript_id = entry.get("transcriptId")
    if transcript_id:
        t = transcripts.get(transcript_id)
        return (
            "voice"
            if t and t.kind in ("dictation", "command") and t.audio_hash == entry.get("audioHash")
            else "unattested"
        )
    if entry.get("source") == "keyboard" or (entry.get("source") == "command" and not entry.get("audioHash")):
        return "typed"
    return "unattested"


def heard_transcripts(history: list[dict], transcripts: dict[str, Transcript]) -> list[Transcript]:
    """The server transcripts (dictation and commands) behind a sentence's history."""
    return [transcripts[e["transcriptId"]] for e in history if entry_kind(e, transcripts) == "voice"]


#: How a spoken "yes" can be heard (survey S11): English, Hindi, Marathi.
_YES = {"yes", "yeah", "yep", "confirm", "correct", "haan", "han", "हाँ", "हां", "हा", "हो", "होय", "जी"}

#: How each option letter and number can be heard (survey S1): English, and Hindi or Marathi in Devanagari.
_LETTER_FORMS = {
    "A": {"a", "ay", "ए", "ऐ"},
    "B": {"b", "bee", "be", "बी"},
    "C": {"c", "see", "sea", "si", "सी"},
    "D": {"d", "dee", "डी"},
    "E": {"e", "ee", "ई"},
    "F": {"f", "ef", "एफ"},
    "G": {"g", "gee", "जी"},
    "H": {"h", "aitch", "एच"},
}
_NUMBER_FORMS = [
    {"1", "one", "first", "एक", "पहला", "पहिला", "१"},
    {"2", "two", "second", "दो", "दोन", "दूसरा", "दुसरा", "२"},
    {"3", "three", "third", "तीन", "तीसरा", "तिसरा", "३"},
    {"4", "four", "fourth", "चार", "चौथा", "४"},
    {"5", "five", "fifth", "पांच", "पाँच", "पाच", "५"},
    {"6", "six", "sixth", "छह", "सहा", "६"},
    {"7", "seven", "seventh", "सात", "७"},
    {"8", "eight", "eighth", "आठ", "८"},
]


def choice_heard(letter: str, options: list[str], heard: Iterable[str]) -> bool:
    """The option was said: its letter, its number, or its words, in one of the student's own recordings."""
    i = ord(letter) - ord("A")
    forms = _LETTER_FORMS[letter] | _NUMBER_FORMS[i]
    option_words = words(options[i])
    for text in heard:
        said = words(text)
        if forms & set(said) or (option_words and is_contiguous(option_words, said)):
            return True
    return False


def sentence_origin(
    history: list[dict],
    text: str | None,
    transcripts: dict[str, Transcript],
    *,
    allow_keyboard: bool,
    options: list[str] | None = None,
    allow_scribe: bool = False,
) -> Origin:
    """history: this sentence's insert/replace entries in order, ending with the witnessed version.
    text: the sentence as submitted, when it matches the witnessed fingerprint (else None: nothing to check)."""
    kinds = [entry_kind(e, transcripts) for e in history]
    # Each transcript counts once, however many entries point at it: a reused transcript id must not double
    # the pool of words a sentence may use.
    used = list(
        {
            e["transcriptId"]: transcripts[e["transcriptId"]]
            for e, k in zip(history, kinds, strict=True)
            if k == "voice"
        }.values()
    )
    if "typed" in kinds:
        origin = "typed"
    elif any(t.kind == "command" for t in used):
        origin = "voice_edit"
    else:
        origin = "spoken"

    if "unattested" in kinds:
        return Origin(origin, False, ["an edit claims audio the server has no transcript for"])
    scribed = [e for e in history if e.get("detail") == "scribe"]
    if scribed:
        # Survey S11: typed by the scribe; each version must carry the student's own spoken yes.
        if not allow_scribe:
            return Origin("scribe", False, ["written by a scribe, but this exam is not in scribe-assist mode"])
        confirmed = all(
            e.get("transcriptId") in transcripts and _YES & set(words(transcripts[e["transcriptId"]].text))
            for e in scribed
        )
        return Origin("scribe", confirmed, [] if confirmed else ["the student's spoken yes is missing"])
    if origin == "typed":
        return Origin(
            origin, allow_keyboard, [] if allow_keyboard else ["typed, but this exam does not allow the keyboard"]
        )
    if text is None:
        return Origin(origin, True)

    last = history[-1]
    if last.get("detail") == "formula":
        sources = {t.id for t in used}
        produced = {
            hash_text(t.text) for t in transcripts.values() if t.kind == "formula" and t.source_transcript_id in sources
        }
        ok = hash_text(text) in produced
        return Origin(origin, ok, [] if ok else ["the formula is not what the server produced from the spoken command"])
    if last.get("detail") == "choice":
        # Multiple choice (survey S1): one of this question's letters, said in the command that chose it.
        letter = text.strip().upper()
        if not options or len(letter) != 1 or not "A" <= letter < chr(ord("A") + len(options)):
            return Origin(origin, False, ["is not one of this question's options"])
        ok = choice_heard(letter, options, (t.text for t in used))
        return Origin(origin, ok, [] if ok else ["chooses an option the student's recording doesn't name"])
    if last.get("detail") == "diagram":
        # Voice-built diagram (TASKS 9.2): the structure is the editor's, the labels must be the student's words.
        diagram = parse_diagram(text)
        if diagram is None:
            return Origin(origin, False, ["is not a diagram the exam page makes"])
        ok = from_speech(" ".join(diagram.labels()), (t.text for t in used))
        return Origin(origin, ok, [] if ok else ["has diagram labels that are not in any transcript of this sentence"])
    if len(history) == 1 and used and used[0].kind == "dictation":
        ok = from_dictation(text, used[0].text)
    else:
        ok = from_speech(text, (t.text for t in used))
    return Origin(origin, ok, [] if ok else ["has words that are not in any transcript of this sentence"])
