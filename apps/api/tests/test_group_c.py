"""Group C features from the audit (improvements.md)."""

# ── C1: a word guide per question ──


async def test_a_question_keeps_its_word_guide(new_client):
    from tests.test_exam_flow import signup

    async with new_client() as teacher:
        await signup(teacher)
        paper = {
            "title": "History",
            "generateTerms": False,
            "questions": [{"text": "Why did the Mughal empire decline?", "marks": 5, "lang": "en-IN", "words": 150}],
        }
        saved = (await teacher.post("/api/teacher/papers", json=paper)).json()
        assert saved["questions"][0]["words"] == 150
        bad = {**paper, "questions": [{**paper["questions"][0], "words": 0}]}
        assert (await teacher.post("/api/teacher/papers", json=bad)).status_code == 400


# ── C7: a parent's or guardian's consent for students under 18 ──

CONSENT = {
    "name": "Sunita Desai",
    "relationship": "parent",
    "method": "signed_form",
    "givenOn": "2026-11-20",
    "covers": ["answer_audio", "voiceprint"],
    "reference": "Form 14",
}


async def test_guardian_consent_is_recorded_and_kept_through_edits(new_client):
    from tests.test_exam_flow import open_exam, signup

    async with new_client() as teacher:
        await signup(teacher)
        await open_exam(teacher)
        sid = (await teacher.get("/api/teacher/students")).json()[0]["id"]
        base = {"name": "Aarti", "rollNumber": "12", "language": "en-IN"}
        minor = (await teacher.put(f"/api/teacher/students/{sid}", json={**base, "minor": True})).json()
        assert minor["minor"] is True and minor["guardian"] is None
        saved = (await teacher.put(f"/api/teacher/students/{sid}", json={**base, "guardian": CONSENT})).json()
        assert saved["minor"] is True  # absent: kept
        assert saved["guardian"]["name"] == "Sunita Desai" and saved["guardian"]["recordedAt"]
        # Editing without the fields (as a roster import does) keeps both.
        kept = (await teacher.put(f"/api/teacher/students/{sid}", json=base)).json()
        assert kept["minor"] is True and kept["guardian"]["reference"] == "Form 14"
        bad = {**base, "guardian": {**CONSENT, "covers": []}}
        assert (await teacher.put(f"/api/teacher/students/{sid}", json=bad)).status_code == 400
        removed = (await teacher.put(f"/api/teacher/students/{sid}", json={**base, "removeGuardian": True})).json()
        assert removed["guardian"] is None


async def test_no_voiceprint_for_a_minor_until_a_guardian_agrees(new_client):
    from lekhak_api.models import StudentRow
    from lekhak_api.services.voice import guardian_allows_voiceprint

    assert guardian_allows_voiceprint(StudentRow(minor=False))
    assert not guardian_allows_voiceprint(StudentRow(minor=True))
    assert not guardian_allows_voiceprint(
        StudentRow(minor=True, guardian_consent={**CONSENT, "covers": ["answer_audio"]})
    )
    assert guardian_allows_voiceprint(StudentRow(minor=True, guardian_consent=CONSENT))

    from tests.test_exam_flow import join, open_exam, signup

    async with new_client() as teacher, new_client() as student:
        await signup(teacher)
        exam = await open_exam(teacher)
        sid = (await teacher.get("/api/teacher/students")).json()[0]["id"]
        base = {"name": "Aarti", "rollNumber": "12", "language": "en-IN", "minor": True}
        await teacher.put(f"/api/teacher/students/{sid}", json=base)
        await join(student, exam["joinCode"])
        voice = (await student.get("/api/candidate/session")).json()["voice"]
        assert voice["guardianNeeded"] is True and voice["available"] is False
        refused = await student.post(
            "/api/candidate/voice/consent", json={"accepted": True, "version": voice["consentVersion"]}
        )
        assert refused.status_code == 403 and "guardian" in refused.json()["error"]
        # Saying no is always allowed.
        no = await student.post(
            "/api/candidate/voice/consent", json={"accepted": False, "version": voice["consentVersion"]}
        )
        assert no.status_code == 200
        await teacher.put(f"/api/teacher/students/{sid}", json={**base, "guardian": CONSENT})
        assert (await student.get("/api/candidate/session")).json()["voice"]["guardianNeeded"] is False


# ── C6: subject words said once before the exam ──


def test_a_term_is_heard_as_said_with_spacing_and_case_ignored():
    from lekhak_api.routers.candidate import heard_as_said

    assert heard_as_said("Aurangzeb", "aurangzeb.")
    assert heard_as_said("Aurangzeb", "It was Aurang Zeb")
    assert heard_as_said("Battle of Plassey", "the battle of plassey")
    assert not heard_as_said("Aurangzeb", "Orange Seb")
    assert not heard_as_said("Plassey", "")


async def test_a_misheard_subject_word_joins_the_voice_profile(new_client, sarvam):
    from tests.test_exam_flow import join, signup

    async with new_client() as teacher, new_client() as student:
        await signup(teacher)
        await teacher.post("/api/teacher/students", json={"name": "Aarti", "rollNumber": "12", "language": "en-IN"})
        paper = {
            "title": "History",
            "generateTerms": False,
            "questions": [
                {"text": "Who was Aurangzeb?", "marks": 5, "lang": "en-IN", "terms": ["Aurangzeb", "Plassey"]}
            ],
        }
        p = (await teacher.post("/api/teacher/papers", json=paper)).json()
        rules = {"durationMinutes": 60, "extraTimeMinutes": 0, "strictMode": False, "allowKeyboard": True,
                 "allowFormulas": True, "lockScreen": False, "practice": False}  # fmt: skip
        exam = (
            await teacher.post("/api/teacher/exams", json={"title": "T", "paperId": p["id"], "rules": rules})
        ).json()
        await teacher.post(f"/api/teacher/exams/{exam['id']}/status", json={"status": "open"})
        await join(student, exam["joinCode"])
        wav = {"content": b"RIFF-clip", "headers": {"content-type": "audio/wav"}}

        sarvam.stt_text = "Aurangzeb"
        right = (await student.post("/api/candidate/voice/phrase?term=Aurangzeb", **wav)).json()
        assert right["matched"] is True and right["added"] is False
        sarvam.stt_text = "Pull a sea"
        wrong = (await student.post("/api/candidate/voice/phrase?term=Plassey", **wav)).json()
        assert wrong == {"term": "Plassey", "heard": "Pull a sea", "matched": False, "added": True}
        students = (await teacher.get("/api/teacher/students")).json()
        assert "Plassey" in next(s for s in students if s["rollNumber"] == "12")["keyterms"]
        # Only this paper's words, and no transcript is made (the clip can't become an answer).
        other = await student.post("/api/candidate/voice/phrase?term=Akbar", **wav)
        assert other.status_code == 400
        session = (await student.get("/api/candidate/session")).json()
        review = (await teacher.get(f"/api/teacher/sessions/{session['sessionId']}")).json()
        assert review["audio"] == []


# ── Found while checking C in the browser: starting the clock (B2) was announced as extra time ──


async def test_the_pulse_counts_only_the_invigilators_extra_minutes(new_client, sarvam):
    from tests.test_attestation import sitting

    teacher, student, w = await sitting(new_client)
    before = (await student.get("/api/candidate/pulse")).json()
    await student.post("/api/candidate/start")  # moves the deadline: not extra time
    started = (await student.get("/api/candidate/pulse")).json()
    assert started["extendedMinutes"] == before["extendedMinutes"] == 0
    await teacher.post(f"/api/teacher/sessions/{w.session_id}/timer", json={"action": "extend", "minutes": 5})
    await teacher.post(f"/api/teacher/sessions/{w.session_id}/timer", json={"action": "extend", "minutes": 10})
    assert (await student.get("/api/candidate/pulse")).json()["extendedMinutes"] == 15
