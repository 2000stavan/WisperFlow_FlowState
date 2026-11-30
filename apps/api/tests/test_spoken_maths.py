"""Spoken maths in dictation is written with symbols, on the server's own transcript, and still verifies."""

import pytest

from lekhak_api.services.spoken_maths import applies, to_symbols
from tests.conftest import FakeSarvam
from tests.test_attestation import sitting, verdicts
from tests.test_exam_flow import speak


@pytest.mark.parametrize(
    ("said", "written"),
    [
        # Seen live: these came out as words.
        (
            "The area, uh, the formula for equation of speed is v is equal to u plus a t.",
            "The area, uh, the formula for equation of speed is v = u + at.",
        ),
        ("Speed is equal to distance upon time.", "Speed = distance/time."),
        ("Speed is equal to distance divided by time.", "Speed = distance/time."),
        ("a squared plus b squared equals c squared", "a² + b² = c²"),
        ("x squared plus two x equals zero", "x² + 2x = 0"),
        ("E equals m c squared.", "E = mc²."),
        ("force equals mass times acceleration", "force = mass × acceleration"),
        ("area equals length into breadth", "area = length × breadth"),
        ("x to the power of 3 equals 8", "x^3 = 8"),
        ("x equals 2.", "x = 2."),
        ("y is greater than 5", "y > 5"),
        # Seen live: "a t" heard as the word "at", in both cases.
        ("The formula of speed is v is equal to u plus at", "The formula of speed is v = u + at"),
        ("V is equal to U plus AT", "V = U + AT"),
        ("The answer is that two plus two equals four.", "The answer is that 2 + 2 = 4."),
        ("Work done equals force into distance, so it rises.", "Work done = force × distance, so it rises."),
    ],
)
def test_spoken_equations_become_symbols(said: str, written: str):
    assert to_symbols(said) == written


@pytest.mark.parametrize(
    "prose",
    [
        "The later Mughal rulers were weak.",
        "His height is equal to mine.",
        "I am equal to the task.",
        "The price went up over time and equals nothing.",
        "Newton's first law of motion states that an object at rest stays at rest.",
        "There were two reasons for the decline.",
        "The sun is a star",
        "The price is equal to cost plus an extra fee.",
    ],
)
def test_prose_stays_prose(prose: str):
    assert to_symbols(prose) == prose


def test_only_english_dictation_in_exams_that_allow_formulas():
    assert applies("en-IN", allow_formulas=True, strict=False)
    assert not applies("hi-IN", allow_formulas=True, strict=False)
    assert not applies("en-IN", allow_formulas=False, strict=False)
    assert applies("en-IN", allow_formulas=True, strict=True)  # strict mode doesn't stop maths; no formulas does


async def test_dictated_equation_is_stored_and_verified_in_symbols(new_client, sarvam: FakeSarvam):
    teacher, student, w = await sitting(new_client)
    heard = await speak(student, sarvam, "The formula is v is equal to u plus a t.", b"clip-1")
    assert heard["text"] == "The formula is v = u + at."
    meta = {"source": "voice", "audioHash": None, "transcriptId": heard["transcriptId"]}
    from lekhak_api.services.hashing import sha256_hex

    meta["audioHash"] = sha256_hex(b"clip-1")
    await w.write("insert", "q1-s1", "The formula is v = u + at.", **meta)
    await w.submit()
    assert await verdicts(teacher, w.session_id) == (True, [("ok", "spoken")])


async def test_strict_mode_still_writes_maths_but_no_formulas_keeps_the_words(new_client, sarvam: FakeSarvam):
    """Seen live: an exam in strict mode wrote "v is equal to u plus a t" in words."""
    _, student, _ = await sitting(new_client, strictMode=True)
    heard = await speak(student, sarvam, "v is equal to u plus a t", b"clip-1")
    assert heard["text"] == "v = u + at"
    _, student2, _ = await sitting(new_client, "second@example.com", allowFormulas=False)
    heard = await speak(student2, sarvam, "v is equal to u plus a t", b"clip-2")
    assert heard["text"] == "v is equal to u plus a t"
