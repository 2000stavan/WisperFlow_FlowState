"""Unusable AI replies seen in the live run (29 Nov 2026): a placeholder formula, an empty mark, notes echoed back."""

import pytest

from lekhak_api.services.ai import Ai, suggest_mark, usable_formula
from lekhak_api.services.sarvam import SarvamError
from tests.conftest import FakeSarvam


def test_placeholder_and_copied_formulas_are_not_usable():
    assert not usable_formula("...", "x squared")
    assert not usable_formula(" … ", "x squared")
    assert not usable_formula("\\ldots", "x squared")
    assert not usable_formula("half of m v squared", "half of m v squared")
    assert usable_formula("x^2 + 2x = 0", "x squared plus two x equals zero")
    assert usable_formula("x", "x")  # one letter said is one letter written
    assert usable_formula("a + \\ldots + z", "a plus dot dot dot plus z")


async def test_a_placeholder_formula_is_asked_again_then_refused():
    replies = iter([{"latex": "...", "readBack": "..."}, {"latex": "x^2", "readBack": "x squared"}])
    sarvam = FakeSarvam(lambda _: next(replies))
    result = await Ai(sarvam).formula("x squared")
    assert result.latex == "x^2"
    assert sarvam.calls == ["chat:formula", "chat:formula"]

    stuck = FakeSarvam({"latex": "...", "readBack": "..."})
    with pytest.raises(SarvamError, match="say it again"):
        await Ai(stuck).formula("x squared")
    assert stuck.calls == ["chat:formula", "chat:formula"]


async def test_an_empty_mark_tells_the_teacher_to_mark_by_hand():
    sarvam = FakeSarvam({"points": [], "reason": ""})
    marks, reason = await suggest_mark(sarvam, "Why did the Mughal Empire decline?", 4, "", "The rulers were weak.")
    assert marks == 0
    assert reason == "The AI gave no assessment; mark this by hand."
    assert sarvam.calls == ["chat:suggest_mark", "chat:suggest_mark"]


async def test_an_empty_tidy_keeps_the_notes():
    notes = "um plants make food"
    assert await Ai(FakeSarvam({"text": "  "})).cleanup(notes, "en-IN") == notes
    assert await Ai(FakeSarvam({"text": "Plants make food."})).cleanup(notes, "en-IN") == "Plants make food."
