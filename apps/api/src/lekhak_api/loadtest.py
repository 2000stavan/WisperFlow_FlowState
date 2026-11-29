"""Load test (TASKS 10.2): N candidates join one exam at once and write, sync and submit, like a real hall.

    python -m lekhak_api.loadtest http://127.0.0.1:8799 --candidates 100 --sentences 20

Point it at a server with a **fresh data folder** (it creates a teacher, a class and an exam) and, to
measure the witness rather than speech recognition, run that server with `ML_MODELS=` and no Sarvam key:
candidates type (keyboard entries), so no audio is sent. With `--clips DIR` (audit B11) each sentence is
a .wav clip from DIR sent through /api/candidate/stt instead (start the server with a Sarvam key:
`node e2e/server.mjs --with-sarvam --port 8798`), so recognition latency is measured too. Each candidate:

  join → session → session_start → for every sentence: an insert entry (hash-chained, with its layout),
  and an autosave every 5 sentences → submit with its chain.

Prints latency (median, 95th, 99th percentile, worst) per request type, errors, and throughput, and
whether every submission verified. One teacher watches the live feed (SSE) the whole time.
"""

import argparse
import asyncio
import hashlib
import random
import statistics
import sys
import time
from collections import defaultdict
from pathlib import Path

import httpx

from .services.hashing import GENESIS_HASH, compute_entry_hash, hash_layout, hash_text

RULES = {
    "durationMinutes": 60,
    "extraTimeMinutes": 0,
    "strictMode": False,
    "allowKeyboard": True,
    "allowFormulas": True,
    "lockScreen": False,
    "practice": False,
}


class Recorder:
    def __init__(self) -> None:
        self.times: dict[str, list[float]] = defaultdict(list)
        self.errors: dict[str, list[str]] = defaultdict(list)

    async def call(self, name: str, request) -> httpx.Response:
        start = time.perf_counter()
        try:
            response = await request
        except httpx.HTTPError as err:
            self.errors[name].append(type(err).__name__)
            raise
        self.times[name].append(time.perf_counter() - start)
        if response.status_code >= 400:
            self.errors[name].append(str(response.status_code))
        return response


def browser(base: str) -> httpx.AsyncClient:
    """A client that, like the web app, repeats the CSRF cookie in a header on changes (TASKS 8.5)."""
    client = httpx.AsyncClient(base_url=base, timeout=60)

    async def csrf(request: httpx.Request) -> None:
        token = client.cookies.get("lekhak_csrf")
        if token and request.method != "GET":
            request.headers["x-csrf-token"] = token

    client.event_hooks["request"] = [csrf]
    return client


def document(session_id: str, paper_id: str, sentences: dict[str, str]) -> dict:
    return {
        "sessionId": session_id,
        "paperId": paper_id,
        "currentQuestion": 1,
        "submitted": False,
        "answers": [
            {
                "questionId": "q1",
                "number": 1,
                "paragraphs": [
                    {
                        "id": "q1-p1",
                        "sentences": [
                            {"id": i, "text": t, "kind": "text", "source": "keyboard", "audioId": None}
                            for i, t in sentences.items()
                        ],
                    }
                ],
            }
        ],
    }


async def candidate(
    base: str,
    code: str,
    roll: str,
    paper_id: str,
    n: int,
    rec: Recorder,
    pause: float = 0.0,
    clips: list[bytes] | None = None,
) -> bool:
    async with browser(base) as c:
        await c.get("/api/health")
        joined = await rec.call("join", c.post("/api/candidate/join", json={"joinCode": code, "rollNumber": roll}))
        if joined.status_code != 200:
            return False
        session_id = joined.json()["sessionId"]
        await rec.call("session", c.get("/api/candidate/session"))
        chain: list[dict] = []
        sentences: dict[str, str] = {}

        async def log(**fields) -> None:
            entry = {
                "sentenceId": None,
                "textHash": None,
                "audioHash": None,
                "detail": None,
                **fields,
                "sessionId": session_id,
                "seq": len(chain),
                "prevHash": chain[-1]["entryHash"] if chain else GENESIS_HASH,
                "clientTime": "2026-11-29T10:00:00.000Z",
            }
            entry["entryHash"] = compute_entry_hash(entry)
            await rec.call("log", c.post("/api/candidate/log", json=entry))
            chain.append(entry)

        await log(op="session_start", source="system")
        for i in range(1, n + 1):
            if pause:  # a student speaking: a sentence every few seconds, not all at once
                await asyncio.sleep(random.uniform(0.5 * pause, 1.5 * pause))
            sid = f"q1-s{i}"
            if clips:  # speech (B11): the clip goes through recognition; the sentence is what the server heard
                clip = clips[(i - 1) % len(clips)]
                heard = await rec.call(
                    "stt",
                    c.post("/api/candidate/stt?mode=dictation", content=clip, headers={"content-type": "audio/wav"}),
                )
                text = heard.json().get("text", "").strip() if heard.status_code == 200 else ""
                if not text:
                    continue
                sentences[sid] = text
                doc = document(session_id, paper_id, sentences)
                await log(
                    op="insert",
                    sentenceId=sid,
                    textHash=hash_text(text),
                    audioHash=hashlib.sha256(clip).hexdigest(),
                    source="voice",
                    transcriptId=heard.json()["transcriptId"],
                    layoutHash=hash_layout(doc),
                )
            else:
                sentences[sid] = f"Candidate {roll} wrote sentence number {i} about the Mughal empire."
                doc = document(session_id, paper_id, sentences)
                await log(
                    op="insert",
                    sentenceId=sid,
                    textHash=hash_text(sentences[sid]),
                    source="keyboard",
                    layoutHash=hash_layout(doc),
                )
            if i % 5 == 0:
                await rec.call("snapshot", c.post("/api/candidate/snapshot", json={"document": doc}))
        submitted = await rec.call(
            "submit",
            c.post(
                "/api/candidate/submit", json={"document": document(session_id, paper_id, sentences), "chain": chain}
            ),
        )
        return submitted.status_code == 200


async def watch_live(base: str, cookies, exam_id: str, stop: asyncio.Event, counter: list[int]) -> None:
    async with httpx.AsyncClient(base_url=base, cookies=cookies, timeout=None) as c:
        async with c.stream("GET", f"/api/teacher/exams/{exam_id}/live") as response:
            async for line in response.aiter_lines():
                if line.startswith("data:"):
                    counter[0] += 1
                if stop.is_set():
                    break


def pct(values: list[float], p: float) -> float:
    ordered = sorted(values)
    return ordered[min(len(ordered) - 1, int(round(p / 100 * (len(ordered) - 1))))]


async def main(
    base: str, n_candidates: int, n_sentences: int, pause: float = 0.0, clips: list[bytes] | None = None
) -> int:
    rec = Recorder()
    teacher = browser(base)
    await teacher.get("/api/health")
    stamp = int(time.time())
    r = await teacher.post(
        "/api/auth/signup",
        json={"name": "Load Test", "email": f"load.{stamp}@lekhak.test", "password": f"load-pass-{stamp}"},
    )
    r.raise_for_status()
    csv = "name,roll number,language\n" + "\n".join(f"Student {i},{i},en-IN" for i in range(1, n_candidates + 1))
    imported = (await teacher.post("/api/teacher/students/import", json={"csv": csv, "commit": True})).json()
    assert imported["created"] == n_candidates, imported
    paper = (
        await teacher.post(
            "/api/teacher/papers",
            json={
                "title": "Load",
                "subject": "History",
                "generateTerms": False,
                "questions": [{"text": "Write about the Mughal empire.", "marks": 10, "lang": "en-IN"}],
            },
        )
    ).json()
    exam = (
        await teacher.post("/api/teacher/exams", json={"title": "Load test", "paperId": paper["id"], "rules": RULES})
    ).json()
    await teacher.post(f"/api/teacher/exams/{exam['id']}/status", json={"status": "open"})

    stop, live_messages = asyncio.Event(), [0]
    watcher = asyncio.create_task(watch_live(base, teacher.cookies, exam["id"], stop, live_messages))
    start = time.perf_counter()
    results = await asyncio.gather(
        *(
            candidate(base, exam["joinCode"], str(i), paper["id"], n_sentences, rec, pause, clips)
            for i in range(1, n_candidates + 1)
        ),
        return_exceptions=True,
    )
    elapsed = time.perf_counter() - start
    stop.set()
    watcher.cancel()

    listing = (await teacher.get(f"/api/teacher/exams/{exam['id']}/candidates")).json()
    await teacher.aclose()
    ok = sum(1 for r in results if r is True)
    requests = sum(len(v) for v in rec.times.values())
    out = sys.stdout
    pace = f", a sentence every ~{pause:g} s each" if pause else ", as fast as possible"
    out.write(f"\n{n_candidates} candidates × {n_sentences} sentences{pace}, against {base}\n")
    out.write(f"finished in {elapsed:.1f} s · {requests} requests · {requests / elapsed:.0f} requests/s\n\n")
    out.write(f"{'request':10} {'count':>6} {'median':>9} {'p95':>9} {'p99':>9} {'worst':>9}  errors\n")
    for name in ("join", "session", "stt", "log", "snapshot", "submit"):
        t = rec.times.get(name, [])
        if not t:
            continue
        ms = lambda v: f"{v * 1000:7.0f}ms"  # noqa: E731
        errors = rec.errors.get(name, [])
        summary = ", ".join(f"{e}×{errors.count(e)}" for e in sorted(set(errors))) or "none"
        out.write(
            f"{name:10} {len(t):>6} {ms(statistics.median(t))} {ms(pct(t, 95))} {ms(pct(t, 99))} {ms(max(t))}  {summary}\n"
        )
    verified = sum(1 for c in listing if c.get("verified") is True)
    out.write(f"\nsubmitted: {ok} of {n_candidates} · verified: {verified} of {len(listing)}\n")
    out.write(f"live feed messages to the invigilator: {live_messages[0]}\n")
    crashed = [r for r in results if isinstance(r, BaseException)]
    if crashed:
        out.write(f"candidates that crashed: {len(crashed)} (first: {crashed[0]!r})\n")
    return 0 if ok == n_candidates and verified == n_candidates else 1


if __name__ == "__main__":
    parser = argparse.ArgumentParser(prog="python -m lekhak_api.loadtest", description=__doc__.split("\n\n")[0])
    parser.add_argument("url", nargs="?", default="http://127.0.0.1:8799")
    parser.add_argument("--candidates", type=int, default=100)
    parser.add_argument("--sentences", type=int, default=20)
    parser.add_argument("--pause", type=float, default=0.0, help="seconds between a candidate's sentences (0: burst)")
    parser.add_argument("--clips", help="a folder of .wav clips to dictate through speech recognition (B11)")
    args = parser.parse_args()
    clips = [p.read_bytes() for p in sorted(Path(args.clips).glob("*.wav"))] if args.clips else None
    sys.exit(asyncio.run(main(args.url, args.candidates, args.sentences, args.pause, clips)))
