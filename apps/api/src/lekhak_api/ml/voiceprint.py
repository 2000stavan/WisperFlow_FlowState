"""Speaker voiceprints with SpeechBrain ECAPA-TDNN (speechbrain/spkrec-ecapa-voxceleb), TASKS 3.5.

A voiceprint is a 192-number summary of how someone sounds. Two clips from the same person give
voiceprints with a high cosine similarity; different people give low ones.
"""

from pathlib import Path

import numpy as np

SOURCE = "speechbrain/spkrec-ecapa-voxceleb"


class EcapaVoiceprint:
    def __init__(self, models_dir: Path):
        from speechbrain.inference.speaker import EncoderClassifier
        from speechbrain.utils.fetching import LocalStrategy

        # Copy the weights into models_dir rather than symlinking them from the Hugging Face cache:
        # Windows refuses symlinks without Developer Mode (WinError 1314), and a copy works everywhere.
        self.model = EncoderClassifier.from_hparams(
            source=SOURCE, savedir=str(models_dir), run_opts={"device": "cpu"}, local_strategy=LocalStrategy.COPY
        )

    def embed(self, audio: np.ndarray) -> np.ndarray:
        import torch

        with torch.inference_mode():
            vector = self.model.encode_batch(torch.from_numpy(audio).unsqueeze(0)).squeeze().numpy()
        return (vector / (np.linalg.norm(vector) + 1e-9)).astype(np.float32)


def similarity(a: np.ndarray, b: np.ndarray) -> float:
    return float(np.dot(a, b) / ((np.linalg.norm(a) * np.linalg.norm(b)) + 1e-9))
