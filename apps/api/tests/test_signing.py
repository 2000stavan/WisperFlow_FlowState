"""Phase 6: signed receipts, the signed answer sheet and its public check."""

import json

from lekhak_api.services.hashing import canonical_json, sha256_hex
from lekhak_api.services.signing import Signer, b64u, receipt_message, unb64u, verify
from tests.conftest import FakeSarvam
from tests.test_attestation import dictate, sitting

TEXT = "The rulers after Aurangzeb were weak."


async def written(new_client, sarvam: FakeSarvam):
    teacher, student, w = await sitting(new_client)
    tid, audio = await dictate(student, sarvam, TEXT, b"clip-sign")
    r = await w.write("insert", "q1-s1", TEXT, source="voice", audioHash=audio, transcriptId=tid)
    assert r.status_code == 201, r.text
    return teacher, student, w, r.json()


async def public_raw(client) -> tuple[bytes, str]:
    key = (await client.get("/api/public-key")).json()
    assert key["algorithm"] == "Ed25519"
    return unb64u(key["publicKey"]), key["keyId"]


async def test_receipts_are_signed_by_the_published_key(new_client, sarvam: FakeSarvam):
    teacher, student, w, receipt = await written(new_client, sarvam)
    raw, key_id = await public_raw(student)
    assert receipt["keyId"] == key_id
    message = receipt_message(key_id, receipt["sessionId"], receipt["seq"], receipt["entryHash"], receipt["receivedAt"])
    assert verify(raw, message, receipt["signature"])
    # A receipt for another entry doesn't carry over.
    assert not verify(
        raw,
        receipt_message(key_id, receipt["sessionId"], 99, receipt["entryHash"], receipt["receivedAt"]),
        receipt["signature"],
    )
    # The teacher's review shows the same signed receipts.
    await w.submit()
    records = (await teacher.get(f"/api/teacher/sessions/{w.session_id}")).json()["records"]
    assert all(
        verify(
            raw,
            receipt_message(
                key_id,
                **{
                    "session_id": r["receipt"]["sessionId"],
                    "seq": r["receipt"]["seq"],
                    "entry_hash": r["receipt"]["entryHash"],
                    "received_at": r["receipt"]["receivedAt"],
                },
            ),
            r["receipt"]["signature"],
        )
        for r in records
    )


async def test_submission_is_sealed_without_answer_text(new_client, sarvam: FakeSarvam):
    teacher, student, w, _ = await written(new_client, sarvam)
    sealed = (await w.submit()).json()["sealed"]
    seal = sealed["seal"]
    assert seal["type"] == "lekhak.submission" and seal["sessionId"] == w.session_id
    assert seal["words"][0] == len(TEXT.split())
    assert seal["entries"] == len(w.chain) and seal["chainHead"] == w.chain[-1]["entryHash"]
    assert "Aurangzeb" not in sealed["payload"] and "Aurangzeb" not in json.dumps(seal)
    raw, _ = await public_raw(student)
    body, signature = sealed["payload"].split(".")
    assert json.loads(unb64u(body)) == seal and signature == sealed["signature"]
    assert verify(raw, canonical_json(seal).encode(), signature)
    review = (await teacher.get(f"/api/teacher/sessions/{w.session_id}")).json()
    assert review["sealed"] == sealed
    assert seal["documentHash"] == sha256_hex(canonical_json(review["document"]))
    # Submitting again returns the same seal, not a new one.
    again = await student.post("/api/candidate/submit", json={"document": w.document(), "chain": w.chain})
    assert again.json()["sealed"] == sealed


async def test_the_public_check(new_client, sarvam: FakeSarvam):
    _, student, w, _ = await written(new_client, sarvam)
    sealed = (await w.submit()).json()["sealed"]
    anyone = new_client()

    async def check(payload: str) -> dict:
        r = await anyone.post("/api/verify-seal", json={"payload": payload})
        assert r.status_code == 200, r.text
        return r.json()

    good = await check(sealed["payload"])
    assert good["valid"] is True and good["onRecord"] == "match" and good["seal"] == sealed["seal"]
    assert (await check(f"https://school.example/verify#{sealed['payload']}"))["valid"] is True

    # Change the roll number on the code: the signature no longer matches.
    forged = dict(sealed["seal"], rollNumber="99")
    tampered = await check(f"{b64u(canonical_json(forged).encode())}.{sealed['signature']}")
    assert tampered["valid"] is False and "changed" in tampered["reason"]

    # Signed properly, but by a key this server doesn't use.
    other = Signer.from_seed(bytes(32))
    _, _, foreign = other.seal({k: v for k, v in sealed["seal"].items() if k not in ("type", "v", "keyId")})
    assert (await check(foreign))["valid"] is False

    for junk in ("hello", "a.b", "x" * 50):
        result = await check(junk)
        assert result["valid"] is False and result["seal"] is None


def test_key_is_kept_across_restarts(tmp_path):
    a = Signer.load_or_create(tmp_path / "signing.key")
    b = Signer.load_or_create(tmp_path / "signing.key")
    assert a.public_key == b.public_key and a.key_id == b.key_id
    assert len(unb64u(a.public_key)) == 32
