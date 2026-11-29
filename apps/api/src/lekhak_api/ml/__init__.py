"""Pretrained ML models: VAD, voiceprints, anti-spoofing, noise removal (Phase 3); local speech-to-text and
command matching by meaning (Phase 5)."""

from pathlib import Path

from .manager import ModelManager


def _vad(path: Path):
    from .vad import SileroVad

    return SileroVad(path)


def _voiceprint(path: Path):
    from .voiceprint import EcapaVoiceprint

    return EcapaVoiceprint(path)


def _spoof(path: Path):
    from .spoof import AasistSpoof

    return AasistSpoof(path)


def _denoise(path: Path):
    from .denoise import DeepFilterDenoiser

    return DeepFilterDenoiser(path)


def _commands(path: Path):
    from .commands import E5Commands

    return E5Commands(path)


def default_manager(
    models_dir: Path,
    enabled: set[str],
    *,
    whisper_model: str = "small",
    whisper_threads: int = 4,
    hf_token: str | None = None,
) -> ModelManager:
    def diarize(path: Path):
        from .diarize import PyannoteSecondVoice

        return PyannoteSecondVoice(path, hf_token)

    def indic(path: Path):
        from .indic import IndicConformer

        return IndicConformer(path, hf_token, whisper_threads or 4)

    def whisper(path: Path):
        from .whisper import LocalWhisper

        return LocalWhisper(path, whisper_model, whisper_threads)

    manager = ModelManager(models_dir, enabled)
    manager.register("vad", "Silero VAD: how much of a clip is speech", _vad)
    manager.register("voiceprint", "SpeechBrain ECAPA-TDNN speaker voiceprints", _voiceprint)
    manager.register("spoof", "AASIST replay and synthetic-speech detection", _spoof)
    manager.register("denoise", "DeepFilterNet 3 noise removal", _denoise)
    manager.register("whisper", f"faster-whisper {whisper_model}: second engine and offline recognition", whisper)
    manager.register("commands", "multilingual-e5-small: commands matched by meaning", _commands)
    manager.register("diarize", "pyannote speaker diarization: second-voice detection", diarize)
    manager.register("indic", "IndicConformer 600M: offline recognition for Indian languages", indic)
    return manager
