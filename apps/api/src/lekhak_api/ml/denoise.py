"""Noise removal with DeepFilterNet 3 before speech-to-text (TASKS 3.3), behind NOISE_REMOVAL=true.

DeepFilterNet 0.5.6 (the latest release) imports `torchaudio.backend.common.AudioMetaData`, which
newer torchaudio removed. It only uses the name as a type, so a stand-in module is installed first.
"""

import sys
import types
from pathlib import Path

import numpy as np

from .audio import SAMPLE_RATE


def _shim_torchaudio_backend() -> None:
    if "torchaudio.backend.common" in sys.modules:
        return
    try:
        import torchaudio.backend.common  # noqa: F401  (older torchaudio still has it)
    except ImportError:
        backend, common = types.ModuleType("torchaudio.backend"), types.ModuleType("torchaudio.backend.common")
        common.AudioMetaData = type("AudioMetaData", (), {})  # type: ignore[attr-defined]
        backend.common = common  # type: ignore[attr-defined]
        sys.modules["torchaudio.backend"], sys.modules["torchaudio.backend.common"] = backend, common


class DeepFilterDenoiser:
    def __init__(self, models_dir: Path):
        _shim_torchaudio_backend()
        from df.enhance import init_df

        # Downloads the DeepFilterNet3 weights (about 8 MB) into DeepFilterNet's own cache on first use.
        self.model, self.state, _ = init_df(log_level="ERROR")
        self.rate = self.state.sr()

    def clean(self, audio: np.ndarray) -> np.ndarray:
        import torch
        import torchaudio.functional as F
        from df.enhance import enhance

        x = F.resample(torch.from_numpy(audio).unsqueeze(0), SAMPLE_RATE, self.rate)
        y = enhance(self.model, self.state, x)
        out = F.resample(y, self.rate, SAMPLE_RATE).squeeze(0).numpy()
        return np.clip(out, -1.0, 1.0).astype(np.float32)
