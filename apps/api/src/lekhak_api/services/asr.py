"""Two speech engines, one answer (TASKS 5.3, 5.4).

Sarvam is the main engine. The local Whisper model hears the same clip at the same time:
- where the two disagree, Sarvam's words are marked "unsure", so the student is told without asking;
- when Sarvam can't be reached, Whisper's words are used on their own (offline recognition).
"""

import difflib
import re
import unicodedata

from ..schemas import SttResult, TranscriptWord
from .hashing import normalize_text

_EDGE = re.compile(r"^[\W_]+|[\W_]+$")
_SPLIT = re.compile(r"[ \-‐-—]+")  # spaces, hyphens and dashes


_NUMBER_WORDS = set(
    "zero one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen "
    "eighteen nineteen twenty thirty forty fifty sixty seventy eighty ninety hundred thousand million billion lakh "
    "lakhs crore crores and point oh".split()
)


def _numeric(keys: list[str]) -> bool:
    return bool(keys) and all(k.replace(",", "").replace(".", "").isdigit() or k in _NUMBER_WORDS for k in keys)


def _same_sounding(a: list[str], b: list[str]) -> bool:
    """Spelling and hyphen variants of the same words: "civilisation"/"civilization", "well-planned"/"well planned".

    Only for longer words: in short ones one letter is a different word ("rebuilt"/"rebuild", "bring"/"being").
    """
    x, y = "".join(a), "".join(b)
    return min(len(x), len(y)) >= 8 and difflib.SequenceMatcher(None, x, y).ratio() >= 0.85


#: Written forms that are the same spoken word.
_SAME_WORD = {"mrs": "missus", "mr": "mister", "dr": "doctor", "st": "saint", "&": "and", "ok": "okay"}


def word_key(word: str) -> str:
    """A word as compared between engines: case, accents' form, surrounding punctuation and common
    abbreviations ("Mrs" / "missus") ignored."""
    key = _EDGE.sub("", unicodedata.normalize("NFC", normalize_text(word)).casefold())
    return _SAME_WORD.get(key, key)


def words_of(text: str) -> list[str]:
    """Words, with hyphenated words split ("well-planned" and "well planned" compare equal)."""
    return [w for w in _SPLIT.split(normalize_text(text)) if word_key(w)]


def disagreements(primary: str, other: str) -> list[str]:
    """Words of `primary` that `other` heard differently (or not at all), in order, once each.

    Not counted as disagreement: the same number written differently ("1789" / "seventeen eighty
    nine"; numbers are read back with emphasis anyway, 5.6) and spelling variants.
    """
    a, b = words_of(primary), words_of(other)
    keys_a, keys_b = [word_key(w) for w in a], [word_key(w) for w in b]
    out: list[str] = []
    for tag, i1, i2, j1, j2 in difflib.SequenceMatcher(None, keys_a, keys_b, autojunk=False).get_opcodes():
        if tag == "replace" and (
            (_numeric(keys_a[i1:i2]) and _numeric(keys_b[j1:j2])) or _same_sounding(keys_a[i1:i2], keys_b[j1:j2])
        ):
            continue
        if tag in ("replace", "delete"):
            for w in a[i1:i2]:
                if (clean := _EDGE.sub("", w)) and clean not in out:
                    out.append(clean)
    return out


def word_error_rate(reference: str, hypothesis: str) -> tuple[int, int]:
    """(errors, reference words): word-level edit distance, for measurements."""
    ref, hyp = [word_key(w) for w in words_of(reference)], [word_key(w) for w in words_of(hypothesis)]
    row = list(range(len(hyp) + 1))
    for i, r in enumerate(ref, 1):
        prev, row[0] = row[0], i
        for j, h in enumerate(hyp, 1):
            prev, row[j] = row[j], min(row[j] + 1, row[j - 1] + 1, prev + (r != h))
    return row[len(hyp)], len(ref)


# ── Server side: running the engines ─────────────────────────


_COMMON = set(
    "the a an and or but of to in on at for with from by is are was were be been this that these those it its "
    "as which who what when where why how not no yes so than then there their they them he she his her we our "
    "you your i my me have has had do does did will would can could should may might must also very more most "
    "into over under after before because about between such each other some any all only just".split()
)


def answer_hints(texts: list[str], limit: int = 30) -> list[str]:
    """Distinctive words the student has already said in this exam, newest first (TASKS 5.7).

    Given to speech recognition as hints for a command clip, so "replace Akbar with..." hears "Akbar"
    the way it was heard in the answer. Taken from the server's own transcripts, never from the browser.
    """
    out: list[str] = []
    seen: set[str] = set()
    for text in reversed(texts):
        for w in words_of(text):
            key, clean = word_key(w), _EDGE.sub("", w)
            if len(key) < 3 or key in _COMMON or key.isdigit() or key in seen:
                continue
            seen.add(key)
            out.append(clean)
            if len(out) >= limit:
                return out
    return out


def local_engine(ml, language: str | None):
    """The local engine for a language: IndicConformer for Indian languages (Whisper is weak there: 61% word
    errors in Hindi against 0% in our test), Whisper for English and when the language is unknown (commands)."""
    from ..ml.indic import indic_language

    if indic_language(language) and ml.get("indic") is not None:
        return ml.get("indic")
    # English, an unknown language, or an Indian language without IndicConformer (Whisper as a last resort).
    return ml.get("whisper")


def has_strong_local_engine(ml, language: str | None) -> bool:
    """True when the local engine for this language is good enough to compare with Sarvam (TASKS 5.3)."""
    from ..ml.indic import indic_language

    if indic_language(language):
        return ml.get("indic") is not None
    return ml.get("whisper") is not None


def local_transcribe(ml, wav: bytes, language: str | None, hints: list[str]):
    """Runs in the model thread pool. None when no local model is ready or the audio isn't a WAV.
    The transcript's `provider` says which engine heard it."""
    from ..ml.audio import decode_wav

    model = local_engine(ml, language)
    if model is None:
        return None
    try:
        audio = decode_wav(wav)
    except Exception:
        return None
    heard = model.transcribe(audio, language, hints)
    heard.provider = model.provider
    return heard


def base_language(code: str | None) -> str:
    return (code or "").split("-")[0].lower()


def as_stt_result(heard, provider: str) -> SttResult:
    """The local engine's transcript in the same shape as Sarvam's, with its word probabilities."""
    return SttResult(
        text=heard.text,
        words=[
            TranscriptWord(w=w.w, conf=round(min(1.0, max(0.0, w.probability)), 3), start=w.start, end=w.end)
            for w in heard.words
        ],
        language_code=heard.language,
        provider=provider,
    )
