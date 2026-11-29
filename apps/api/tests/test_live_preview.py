"""Audit B4: words appear while the student speaks. The preview is shown only: nothing is stored or witnessed."""

from tests.conftest import FakeSarvam
from tests.test_attestation import sitting

WAV = {"content": b"RIFF-partial", "headers": {"content-type": "audio/wav"}}


async def test_a_preview_shows_words_and_keeps_nothing(new_client, sarvam: FakeSarvam, app):
    teacher, student, w = await sitting(new_client)
    sarvam.stt_text = "The Mughal rulers were"
    r = await student.post("/api/candidate/stt/preview?question=1", **WAV)
    assert r.status_code == 200 and r.json() == {"text": "The Mughal rulers were"}
    assert sarvam.calls[-1].startswith("stt:dictation:en-IN:")
    # No transcript, no audio: the preview can't become part of the answer.
    review = (await teacher.get(f"/api/teacher/sessions/{w.session_id}")).json()
    assert review["audio"] == []
    from lekhak_api.models import TranscriptRow

    async with app.state.lekhak.sessions() as db:
        from sqlalchemy import select

        assert (await db.execute(select(TranscriptRow))).scalars().all() == []


async def test_no_preview_after_submitting_or_when_turned_off(new_client, sarvam: FakeSarvam, app):
    teacher, student, w = await sitting(new_client)
    app.state.lekhak.settings.live_preview = False
    assert (await student.post("/api/candidate/stt/preview", **WAV)).status_code == 404
    app.state.lekhak.settings.live_preview = True
    await w.submit()
    assert (await student.post("/api/candidate/stt/preview", **WAV)).status_code == 409
