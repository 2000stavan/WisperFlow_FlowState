"""Score a live-microphone test (TASKS 9.5) from a student's data export (TASKS 8.6).

    python -m lekhak_api.livetest lekhak-student-12.zip reference.txt

reference.txt: what the tester actually said, one dictated clip per line, in order (blank lines and lines
starting with # are skipped). The export's transcripts.json holds what the server heard for each clip.
Prints the word error rate per clip and overall (the same measure Phases 3 and 5 used), and how many clips
were flagged "check voice" or "possible recording" at the server's thresholds.
"""

import argparse
import json
import sys
import unicodedata
import zipfile
from dataclasses import dataclass

from .services.attest import words


def edit_distance(a: list[str], b: list[str]) -> int:
    row = list(range(len(b) + 1))
    for i in range(1, len(a) + 1):
        prev, row[0] = row[0], i
        for j in range(1, len(b) + 1):
            prev, row[j] = row[j], min(row[j] + 1, row[j - 1] + 1, prev + (a[i - 1] != b[j - 1]))
    return row[len(b)]


def wer(reference: str, heard: str) -> tuple[int, int]:
    """(word errors, reference words), ignoring case and punctuation (Unicode-aware, so Hindi works)."""
    ref, hyp = words(unicodedata.normalize("NFC", reference)), words(unicodedata.normalize("NFC", heard))
    return edit_distance(ref, hyp), len(ref)


@dataclass
class ClipScore:
    reference: str
    heard: str
    errors: int
    total: int
    similarity: float | None
    spoof: float | None


def score(export: zipfile.ZipFile, reference_lines: list[str], match_threshold: float, spoof_threshold: float) -> dict:
    heard = []
    for name in sorted(n for n in export.namelist() if n.endswith("transcripts.json")):
        heard += [t for t in json.loads(export.read(name)) if t["kind"] == "dictation"]
    heard.sort(key=lambda t: t["at"])
    clips = [
        ClipScore(ref, t["heard"], *wer(ref, t["heard"]), t.get("voiceSimilarity"), t.get("spoofScore"))
        for ref, t in zip(reference_lines, heard, strict=False)
    ]
    errors, total = sum(c.errors for c in clips), sum(c.total for c in clips)
    checked = [c for c in clips if c.similarity is not None]
    scored = [c for c in clips if c.spoof is not None]
    return {
        "clips": clips,
        "unmatched": {"references": len(reference_lines) - len(clips), "transcripts": len(heard) - len(clips)},
        "wer": errors / total if total else 0.0,
        "check_voice": sum(1 for c in checked if c.similarity < match_threshold),
        "voice_checked": len(checked),
        "possible_recording": sum(1 for c in scored if c.spoof >= spoof_threshold),
        "spoof_checked": len(scored),
    }


def main(argv: list[str] | None = None) -> None:
    parser = argparse.ArgumentParser(prog="python -m lekhak_api.livetest", description=__doc__.split("\n\n")[0])
    parser.add_argument("export", help="the student's data export ZIP (Students page → Export data)")
    parser.add_argument("reference", help="what was said, one clip per line")
    parser.add_argument("--match-threshold", type=float, default=0.30)
    parser.add_argument("--spoof-threshold", type=float, default=0.90)
    args = parser.parse_args(argv)
    with open(args.reference, encoding="utf-8") as f:
        reference = [line.strip() for line in f if line.strip() and not line.lstrip().startswith("#")]
    with zipfile.ZipFile(args.export) as z:
        result = score(z, reference, args.match_threshold, args.spoof_threshold)
    out = sys.stdout
    for i, c in enumerate(result["clips"], 1):
        rate = c.errors / c.total if c.total else 0.0
        voice = "" if c.similarity is None else f"  voice {c.similarity:.2f}"
        spoof = "" if c.spoof is None else f"  spoof {c.spoof:.2f}"
        out.write(f"{i:>3}. WER {rate:6.1%}{voice}{spoof}\n     said:  {c.reference}\n     heard: {c.heard}\n")
    out.write(f"\nOverall WER {result['wer']:.1%} over {len(result['clips'])} clips\n")
    out.write(f"check voice: {result['check_voice']} of {result['voice_checked']} checked clips\n")
    out.write(f"possible recording: {result['possible_recording']} of {result['spoof_checked']} scored clips\n")
    if any(result["unmatched"].values()):
        out.write(f"not paired: {result['unmatched']}\n")


if __name__ == "__main__":
    main()
