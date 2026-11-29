"""Survey S7: formulas in the braille (BRF) download, in Nemeth Code."""

import pytest

from lekhak_api.services.braille import to_brf
from lekhak_api.services.nemeth import CLOSE_NEMETH, OPEN_NEMETH, to_nemeth


@pytest.mark.parametrize(
    ("latex", "cells"),
    [
        ("x^2 + 2x + 1 = 0", "⠭⠘⠆⠐⠬⠆⠭⠬⠂ ⠨⠅ ⠼⠴"),  # level back to the baseline before +; no numeric indicator after +
        (r"\frac{1}{2}", "⠹⠂⠌⠆⠼"),  # simple fraction; no numeric indicator inside it
        (r"\frac12", "⠹⠂⠌⠆⠼"),
        (r"\sqrt{b^2-4ac}", "⠜⠃⠘⠆⠐⠤⠲⠁⠉⠻"),
        ("3.14", "⠼⠒⠨⠂⠲"),  # numeric indicator at the start; decimal point
        (r"\pi r^2", "⠨⠏⠗⠘⠆"),
    ],
)
def test_school_formulas_in_nemeth(latex, cells):
    assert to_nemeth(latex) == f"{OPEN_NEMETH} {cells} {CLOSE_NEMETH}"


def test_unknown_latex_is_left_for_the_caller():
    assert to_nemeth(r"\unknowncommand{x}") is None
    assert to_nemeth(r"\frac{1}{2") is None
    # Every cell maps to North American ASCII braille (no Unicode braille left over).
    brf = to_brf(to_nemeth(r"x = \frac{-b \pm \sqrt{b^2 - 4ac}}{2a}"))
    assert all(ord(c) < 128 for c in brf)


async def test_the_brf_download_writes_formulas_in_nemeth(new_client, sarvam):
    from lekhak_api.services.hashing import sha256_hex
    from tests.test_attestation import sitting

    teacher, student, w = await sitting(new_client)
    sarvam.stt_text = "formula one half"
    said = (
        await student.post("/api/candidate/stt?mode=command", content=b"cmd", headers={"content-type": "audio/wav"})
    ).json()
    sarvam.chat_reply = {"latex": r"\frac{1}{2}", "readBack": "one half"}
    formula = await student.post(
        "/api/candidate/ai/formula", json={"spoken": "one half", "transcriptId": said["transcriptId"]}
    )
    assert formula.status_code == 200, formula.text
    await w.write(
        "insert", "q1-s1", r"\frac{1}{2}", kind="formula", source="command", audioHash=sha256_hex(b"cmd"),
        transcriptId=said["transcriptId"], detail="formula",
    )  # fmt: skip
    await w.submit()
    brf = (await teacher.get(f"/api/teacher/sessions/{w.session_id}/braille")).text
    assert to_brf(OPEN_NEMETH + " ⠹⠂⠌⠆⠼ " + CLOSE_NEMETH).strip() in brf
    assert "\\frac" not in brf
