"""Replay / synthetic-speech detection with AASIST, pretrained on ASVspoof 2019 LA (TASKS 3.7).

Gives each clip a score from 0 (sounds like a live human) to 1 (sounds recorded or machine-made).
It only flags for the teacher; it never blocks the student.
"""

import hashlib
from pathlib import Path

import numpy as np

WEIGHTS_URL = "https://raw.githubusercontent.com/clovaai/aasist/main/models/weights/AASIST.pth"
WEIGHTS_SHA256 = "51d2d9cf0738172f61e2a384ec50a54a55363240f67c971ed55a92435bc1a1c0"
#: The network's input: 64,600 samples, about 4 seconds at 16 kHz.
WINDOW = 64_600
CONFIG = {
    "architecture": "AASIST",
    "nb_samp": WINDOW,
    "first_conv": 128,
    "filts": [70, [1, 32], [32, 32], [32, 64], [64, 64]],
    "gat_dims": [64, 32],
    "pool_ratios": [0.5, 0.7, 0.5, 0.5],
    "temperatures": [2.0, 2.0, 100.0, 100.0],
}


def _weights(models_dir: Path) -> Path:
    path = models_dir / "AASIST.pth"
    if not path.exists():
        import httpx

        data = httpx.get(WEIGHTS_URL, follow_redirects=True, timeout=120).content
        path.write_bytes(data)
    if hashlib.sha256(path.read_bytes()).hexdigest() != WEIGHTS_SHA256:
        path.unlink()
        raise ValueError("AASIST weights failed their checksum; deleted, will download again next start")
    return path


class AasistSpoof:
    def __init__(self, models_dir: Path):
        import torch

        from .aasist_net import Model

        self.model = Model(CONFIG)
        self.model.load_state_dict(torch.load(_weights(models_dir), map_location="cpu", weights_only=True))
        self.model.eval()

    def score(self, audio: np.ndarray) -> float:
        """Probability the clip is spoofed, averaged over up to three 4-second windows."""
        import torch

        if audio.size == 0:
            return 0.0
        if audio.size < WINDOW:  # the authors pad short clips by repeating them
            audio = np.tile(audio, int(np.ceil(WINDOW / audio.size)))[:WINDOW]
        starts = np.linspace(0, audio.size - WINDOW, num=min(3, max(1, audio.size // WINDOW)), dtype=int)
        batch = torch.from_numpy(np.stack([audio[s : s + WINDOW] for s in starts]).astype(np.float32))
        with torch.inference_mode():
            _, logits = self.model(batch)
        bona_fide = torch.softmax(logits, dim=1)[:, 1].mean().item()
        return float(1.0 - bona_fide)
