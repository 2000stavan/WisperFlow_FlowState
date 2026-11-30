"""Audit B8: an offline exam box's signed results, imported on the school's server with every seal checked."""

import copy

from tests.conftest import FakeSarvam
from tests.test_attestation import dictate, sitting
from tests.test_exam_flow import signup


async def box_bundle(new_client, sarvam: FakeSarvam):
    teacher, student, w = await sitting(new_client)
    tid, audio = await dictate(student, sarvam, "The rulers were weak.", b"clip-1")
    await w.write("insert", "q1-s1", "The rulers were weak.", source="voice", audioHash=audio, transcriptId=tid)
    await w.submit()
    exam_id = (await teacher.get("/api/teacher/exams")).json()[0]["id"]
    r = await teacher.get(f"/api/teacher/exams/{exam_id}/box-export")
    assert r.status_code == 200 and "attachment" in r.headers["content-disposition"]
    return r.json()


async def school(new_client):
    t = new_client()
    await signup(t, "school@example.com")
    return t


async def test_a_bundle_from_the_exam_box_imports_on_the_school_server(new_client, sarvam: FakeSarvam):
    bundle = await box_bundle(new_client, sarvam)
    assert bundle["format"] == "lekhak-exam-box/1" and len(bundle["results"]) == 1
    t = await school(new_client)
    # The teacher types the key ID shown on the exam box (spaces and case don't matter).
    typed = " ".join(bundle["keyId"].upper())
    r = await t.post("/api/teacher/box-imports", json={"bundle": bundle, "expectedKeyId": typed})
    assert r.status_code == 201, r.text
    listed = (await t.get("/api/teacher/box-imports")).json()
    assert [x["results"] for x in listed] == [1]
    detail = (await t.get(f"/api/teacher/box-imports/{listed[0]['id']}")).json()
    sentence = detail["rows"][0]["document"]["answers"][0]["paragraphs"][0]["sentences"][0]
    assert sentence["text"] == "The rulers were weak." and detail["rows"][0]["rollNumber"] == "12"
    # Another teacher can't see it.
    other = new_client()
    await signup(other, "other@example.com")
    assert (await other.get(f"/api/teacher/box-imports/{listed[0]['id']}")).status_code == 404


async def test_a_changed_answer_a_forged_seal_or_the_wrong_key_is_refused(new_client, sarvam: FakeSarvam):
    bundle = await box_bundle(new_client, sarvam)
    t = await school(new_client)
    key = bundle["keyId"]

    changed = copy.deepcopy(bundle)
    changed["results"][0]["document"]["answers"][0]["paragraphs"][0]["sentences"][0]["text"] = "The rulers were strong."
    r = await t.post("/api/teacher/box-imports", json={"bundle": changed, "expectedKeyId": key})
    assert r.status_code == 400 and "not the one the exam box signed" in r.json()["error"]

    forged = copy.deepcopy(bundle)
    head, sig = forged["results"][0]["payload"].rsplit(".", 1)
    forged["results"][0]["payload"] = f"{head}.{'A' * len(sig)}"
    r = await t.post("/api/teacher/box-imports", json={"bundle": forged, "expectedKeyId": key})
    assert r.status_code == 400 and "signature" in r.json()["error"]

    r = await t.post("/api/teacher/box-imports", json={"bundle": bundle, "expectedKeyId": "wrongkey"})
    assert r.status_code == 400 and "doesn't match this bundle" in r.json()["error"]
    assert (await t.get("/api/teacher/box-imports")).json() == []


async def test_nothing_to_export_before_anyone_submits(new_client, sarvam: FakeSarvam):
    teacher, student, w = await sitting(new_client)
    exam_id = (await teacher.get("/api/teacher/exams")).json()[0]["id"]
    assert (await teacher.get(f"/api/teacher/exams/{exam_id}/box-export")).status_code == 409
