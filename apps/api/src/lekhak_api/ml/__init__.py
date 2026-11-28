"""Pretrained ML models: VAD, voiceprints, anti-spoofing, noise removal (TASKS Phase 3)."""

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


def default_manager(models_dir: Path, enabled: set[str]) -> ModelManager:
    manager = ModelManager(models_dir, enabled)
    manager.register("vad", "Silero VAD: how much of a clip is speech", _vad)
    manager.register("voiceprint", "SpeechBrain ECAPA-TDNN speaker voiceprints", _voiceprint)
    manager.register("spoof", "AASIST replay and synthetic-speech detection", _spoof)
    manager.register("denoise", "DeepFilterNet 3 noise removal", _denoise)
    return manager
