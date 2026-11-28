"""Silero VAD on the server: how much of a clip is actually speech (used to check voiceprint enrolment)."""

from pathlib import Path

import numpy as np

from .audio import SAMPLE_RATE


class SileroVad:
    def __init__(self, models_dir: Path):
        from silero_vad import load_silero_vad

        self.model = load_silero_vad(onnx=False)  # weights ship inside the pip package

    def speech_seconds(self, audio: np.ndarray) -> float:
        import torch
        from silero_vad import get_speech_timestamps

        stamps = get_speech_timestamps(torch.from_numpy(audio), self.model, sampling_rate=SAMPLE_RATE)
        return sum(s["end"] - s["start"] for s in stamps) / SAMPLE_RATE
