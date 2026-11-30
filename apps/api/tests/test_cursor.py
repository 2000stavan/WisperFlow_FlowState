"""Phase 4 on the server: voice settings saved per student (4.5), and the AI fallback for cursor commands."""

import pytest

from lekhak_api.services.ai import Ai
from tests.conftest import FakeSarvam
from tests.test_exam_flow import REQUEST, _reply, join, open_exam, signup


async def test_voice_settings_are_saved_on_the_student(new_client):
    """ "Speak faster", "change voice", "be brief": remembered for the student's next exam too."""
    async with new_client() as teacher, new_client() as student, new_client() as later:
        await signup(teacher)
        first = await open_exam(teacher)
        session = await join(student, first["joinCode"])
        assert session["speech"] == {"pace": 1.0, "speaker": None, "verbosity": "normal"}

        saved = await student.post(
            "/api/candidate/voice/settings", json={"pace": 1.25, "speaker": "priya", "verbosity": "brief"}
        )
        assert saved.status_code == 200 and saved.json() == {"pace": 1.25, "speaker": "priya", "verbosity": "brief"}
        assert (await student.get("/api/candidate/session")).json()["speech"]["speaker"] == "priya"

        # A later exam for the same student starts with the same voice.
        e = await teacher.post(
            "/api/teacher/exams", json={"title": "Second", "paperId": first["paperId"], "rules": first["rules"]}
        )
        await teacher.post(f"/api/teacher/exams/{e.json()['id']}/status", json={"status": "open"})
        again = await join(later, e.json()["joinCode"])
        assert again["speech"] == {"pace": 1.25, "speaker": "priya", "verbosity": "brief"}

        for bad in (
            {"pace": 2.5, "speaker": None, "verbosity": "normal"},
            {"pace": 1, "speaker": "anushka", "verbosity": "normal"},
        ):
            assert (await student.post("/api/candidate/voice/settings", json=bad)).status_code == 400
        assert (await new_client().post("/api/candidate/voice/settings", json={"pace": 1})).status_code == 401


@pytest.mark.parametrize(
    ("reply", "expected"),
    [
        (
            _reply(action="go_to_sentence", number=2, paragraph=None),
            {"type": "action", "action": "go_to_sentence", "number": 2, "paragraph": None},
        ),
        (
            _reply(action="go_to_sentence", number=3, paragraph=2),
            {"type": "action", "action": "go_to_sentence", "number": 3, "paragraph": 2},
        ),
        (_reply(action="go_to_paragraph", number=1), {"type": "action", "action": "go_to_paragraph", "number": 1}),
        (_reply(action="go_to", place="start"), {"type": "action", "action": "go_to", "place": "start"}),
        (
            _reply(action="move_sentence", direction="down"),
            {"type": "action", "action": "move_sentence", "direction": "down"},
        ),
        (_reply(action="set_voice", change="slower"), {"type": "action", "action": "set_voice", "change": "slower"}),
        (_reply(action="read_from_here"), {"type": "action", "action": "read_from_here"}),
        (_reply(action="insert_after_this"), {"type": "action", "action": "insert_after_this"}),
        # Survey S7: "take me through the equation" understood by the AI.
        (_reply(action="explore_formula"), {"type": "action", "action": "explore_formula"}),
        (
            _reply(action="delete", target="sentence", number=3),
            {"type": "action", "action": "delete", "target": {"kind": "sentence", "ref": "3"}},
        ),
        (
            _reply(action="delete", target="sentence", number=None),
            {"type": "action", "action": "delete", "target": {"kind": "sentence", "ref": "this"}},
        ),
        (
            _reply(action="read", target="paragraph", number=2),
            {"type": "action", "action": "read", "target": {"kind": "paragraph", "ref": "2"}},
        ),
        # Missing details are asked for, never guessed.
        (_reply(action="go_to_sentence", number=None), None),
        (_reply(action="move_sentence", direction=None), None),
        (_reply(action="set_voice", change=None), None),
        (_reply(action="go_to", place=None), None),
    ],
)
async def test_ai_fallback_for_cursor_commands(reply, expected):
    outcome = await Ai(FakeSarvam(chat_reply=reply)).interpret_command(REQUEST)
    if expected is None:
        assert outcome.action is None and outcome.say
    else:
        assert outcome.action is not None
        assert outcome.action.wire() == expected
