"""Local speech-to-text with faster-whisper (CTranslate2), TASKS 5.1.

Runs on the CPU in int8. It is the second engine next to Sarvam: its words are compared with Sarvam's
to find words the two heard differently (5.3), and it transcribes on its own when Sarvam can't be
reached (5.4). Unlike Sarvam it reports a probability for every word.
"""

from dataclasses import dataclass
from pathlib import Path

import numpy as np

#: Converted CTranslate2 weights on Hugging Face (all MIT, none gated).
REPOS = {
    "tiny": "Systran/faster-whisper-tiny",
    "base": "Systran/faster-whisper-base",
    "small": "Systran/faster-whisper-small",
    "medium": "Systran/faster-whisper-medium",
    "large-v3": "Systran/faster-whisper-large-v3",
    "large-v3-turbo": "mobiuslabsgmbh/faster-whisper-large-v3-turbo",
}


@dataclass
class LocalWord:
    w: str
    probability: float
    start: float
    end: float


@dataclass
class LocalTranscript:
    text: str
    words: list[LocalWord]
    language: str | None
    seconds: float  # how long transcription took
    #: Which engine heard it (set by services.asr.local_transcribe).
    provider: str | None = None


def whisper_language(code: str | None) -> str | None:
    """'hi-IN' -> 'hi'; None or 'unknown' lets Whisper detect the language."""
    if not code or code == "unknown":
        return None
    return code.split("-")[0].lower()


class LocalWhisper:
    def __init__(self, models_dir: Path, size: str, threads: int = 0):
        from faster_whisper import WhisperModel

        folder = models_dir / size
        if not (folder / "model.bin").exists():
            from huggingface_hub import snapshot_download

            if size not in REPOS:
                raise ValueError(f"Unknown Whisper model {size!r}; choose one of {', '.join(REPOS)}")
            snapshot_download(REPOS[size], local_dir=str(folder))
        self.size = size
        self.model = WhisperModel(str(folder), device="cpu", compute_type="int8", cpu_threads=threads)

    @property
    def provider(self) -> str:
        return f"local:faster-whisper:{self.size}"

    def transcribe(self, audio: np.ndarray, language: str | None, hints: list[str] | None = None) -> LocalTranscript:
        import time

        began = time.perf_counter()
        words = list(dict.fromkeys(h.strip() for h in hints or [] if h.strip()))[:40]
        segments, info = self.model.transcribe(
            audio,
            language=whisper_language(language),
            beam_size=1,
            word_timestamps=True,
            condition_on_previous_text=False,
            vad_filter=False,
            # Subject words nudge recognition towards the exam's vocabulary (like Sarvam's keyterms).
            hotwords=" ".join(words) or None,
        )
        out: list[LocalWord] = []
        texts: list[str] = []
        for segment in segments:
            texts.append(segment.text.strip())
            for w in segment.words or []:
                if w.word.strip():
                    out.append(LocalWord(w.word.strip(), float(w.probability), float(w.start), float(w.end)))
        return LocalTranscript(" ".join(t for t in texts if t), out, info.language, time.perf_counter() - began)
