"""The Python server must fingerprint exactly like the browser (TASKS 1.3).

packages/contracts/test-vectors.json is produced by the TypeScript contracts; every value here must match.
"""

import json
from pathlib import Path

import pytest

from lekhak_api.services.braille import to_braille, to_brf
from lekhak_api.services.hashing import (
    canonical_json,
    check_chain,
    compute_entry_hash,
    hash_layout,
    hash_text,
    layout_of,
    normalize_text,
    sha256_hex,
)

VECTORS = json.loads((Path(__file__).resolve().parents[3] / "packages/contracts/test-vectors.json").read_text("utf-8"))


@pytest.mark.parametrize("case", VECTORS["texts"], ids=lambda c: repr(c["text"])[:30])
def test_text_normalisation_and_hash(case):
    assert normalize_text(case["text"]) == case["normalized"]
    assert hash_text(case["text"]) == case["hash"]


@pytest.mark.parametrize("case", VECTORS["canonical"], ids=lambda c: c["canonical"][:30])
def test_canonical_json(case):
    assert canonical_json(case["value"]) == case["canonical"]
    assert sha256_hex(case["canonical"]) == case["sha256"]


def test_log_chain_and_entry_hashes():
    chain = VECTORS["chain"]
    assert check_chain(chain) == (True, None)
    assert [compute_entry_hash(e) for e in chain] == VECTORS["bodyHashes"]


def test_tampered_chain_is_detected():
    chain = [dict(e) for e in VECTORS["chain"]]
    chain[2]["textHash"] = "f" * 64
    assert check_chain(chain) == (False, 2)


@pytest.mark.parametrize("case", VECTORS["braille"], ids=lambda c: c["text"][:20])
def test_braille(case):
    assert to_braille(case["text"]) == case["braille"]
    assert to_brf(case["braille"]) == case["brf"]


@pytest.mark.parametrize("case", VECTORS["layouts"], ids=lambda c: c["canonical"][:30])
def test_answer_layout(case):
    """Phase 4: the answer's structure (order witnessing) fingerprints identically in both languages."""
    assert canonical_json(layout_of(case["document"])) == case["canonical"]
    assert hash_layout(case["document"]) == case["hash"]


def test_signatures_match_the_browser():
    """Phase 6: the same seed gives the same key, key id and (deterministic) Ed25519 signatures."""
    from lekhak_api.services.signing import Signer, parse_payload, receipt_message, verify

    v = VECTORS["signing"]
    signer = Signer.from_seed(bytes.fromhex(v["seed"]))
    assert signer.public_key == v["publicKey"] and signer.key_id == v["keyId"]
    r = v["receipt"]
    assert signer.receipt_signature(r["sessionId"], r["seq"], r["entryHash"], r["receivedAt"]) == r["signature"]
    fields = {k: x for k, x in v["seal"].items() if k not in ("type", "v", "keyId")}
    seal, signature, payload = signer.seal(fields)
    assert seal == v["seal"] and signature == v["sealSignature"] and payload == v["payload"]
    parsed, message, sig = parse_payload(v["payload"])
    assert parsed == v["seal"] and verify(signer.public_raw, message, sig)
    assert not verify(
        signer.public_raw,
        receipt_message(v["keyId"], r["sessionId"], 4, r["entryHash"], r["receivedAt"]),
        r["signature"],
    )
