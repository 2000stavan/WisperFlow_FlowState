"""Second-voice detection with pyannote speaker diarization 3.1 (TASKS 3.6).

Splits a clip into "who spoke when"; if a second speaker talks for long enough, the clip is flagged
"second voice" for the teacher (whispered help, someone dictating for the student). A flag only.

pyannote.audio 3.4 predates the libraries this app runs on, so three small, contained adaptations:
- torchaudio 2.9+ removed `AudioMetaData` and `list_audio_backends`; pyannote only names the first as a
  type and calls the second when built. Audio is always passed in memory here, so its file loaders never run.
- huggingface_hub 1.x renamed `use_auth_token` to `token`; a wrapper translates it for pyannote's downloads.
- PyTorch 2.6+ loads checkpoints with `weights_only=True`; instead of turning that off, the four plain
  classes pyannote's checkpoints contain are allowed by name.
The models are gated: HF_TOKEN must be set, with the terms of pyannote/speaker-diarization-3.1 and
pyannote/segmentation-3.0 accepted on huggingface.co.
"""

import functools
from pathlib import Path

import numpy as np

from .audio import SAMPLE_RATE

SOURCE = "pyannote/speaker-diarization-3.1"


def _adapt_libraries() -> None:
    import huggingface_hub
    import torch
    import torchaudio

    if not hasattr(torchaudio, "AudioMetaData"):
        torchaudio.AudioMetaData = type("AudioMetaData", (), {})  # type: ignore[attr-defined]
    if not hasattr(torchaudio, "list_audio_backends"):
        torchaudio.list_audio_backends = lambda: ["soundfile"]  # type: ignore[attr-defined]

    import pyannote.audio.core.model as pa_model
    import pyannote.audio.core.pipeline as pa_pipeline
    from pyannote.audio.core.task import Problem, Resolution, Specifications

    download = huggingface_hub.hf_hub_download

    @functools.wraps(download)
    def compat_download(*args, use_auth_token=None, **kwargs):
        if use_auth_token is not None and "token" not in kwargs:
            kwargs["token"] = use_auth_token
        return download(*args, **kwargs)

    pa_model.hf_hub_download = compat_download
    pa_pipeline.hf_hub_download = compat_download
    torch.serialization.add_safe_globals([torch.torch_version.TorchVersion, Specifications, Problem, Resolution])


class PyannoteSecondVoice:
    def __init__(self, models_dir: Path, token: str | None):
        if not token:
            raise RuntimeError("needs HF_TOKEN (a Hugging Face token with the pyannote terms accepted)")
        _adapt_libraries()
        from pyannote.audio import Pipeline

        self.pipeline = Pipeline.from_pretrained(SOURCE, use_auth_token=token, cache_dir=str(models_dir))

    def second_voice_seconds(self, audio: np.ndarray) -> float:
        """Seconds spoken by anyone other than the clip's main speaker (0 if only one person spoke)."""
        import torch

        result = self.pipeline({"waveform": torch.from_numpy(audio).unsqueeze(0), "sample_rate": SAMPLE_RATE})
        per_speaker: dict[str, float] = {}
        for segment, _, speaker in result.itertracks(yield_label=True):
            per_speaker[speaker] = per_speaker.get(speaker, 0.0) + segment.duration
        durations = sorted(per_speaker.values(), reverse=True)
        return round(sum(durations[1:]), 2)
