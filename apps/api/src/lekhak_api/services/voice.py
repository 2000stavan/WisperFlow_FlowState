"""Voice checks (TASKS 3.4, 3.5, 3.7, 3.8): consent, voiceprint enrolment, and per-clip scores.

Every result here is a flag for the teacher. Nothing blocks or slows the student: if a model
isn't ready, the check is simply recorded as not done.
"""

from dataclasses import dataclass

import numpy as np

from ..config import Settings
from ..ml.manager import ModelManager
from ..models import StudentRow, TranscriptRow
from ..schemas import SentenceVoice, VoiceProfile, VoiceSetup
from ..security import decrypt, encrypt, now_iso
from .attest import Transcript
from .keys import DataKey

#: Bump when the consent wording in the web app changes, so old answers can be told apart.
#: 2026-11-29: the screen now also says that every spoken answer is recorded and kept for the teacher (A2).
CONSENT_VERSION = "2026-11-29"


@dataclass
class Policy:
    match_threshold: float
    spoof_threshold: float
    second_voice_seconds: float = 0.5

    @classmethod
    def of(cls, settings: Settings) -> "Policy":
        return cls(settings.voice_match_threshold, settings.spoof_threshold, settings.second_voice_seconds)

    def is_warning(self, similarity: float | None, spoof: float | None, second_voice: float | None = None) -> bool:
        return (
            (similarity is not None and similarity < self.match_threshold)
            or (spoof is not None and spoof >= self.spoof_threshold)
            or (second_voice is not None and second_voice >= self.second_voice_seconds)
        )


@dataclass
class ClipAnalysis:
    seconds: float | None = None
    similarity: float | None = None
    spoof: float | None = None
    #: Seconds spoken by a second person (pyannote).
    second_voice: float | None = None
    #: Noise-removed audio to transcribe instead, when noise removal is on.
    cleaned_wav: bytes | None = None


def voiceprint_of(key: "bytes | DataKey", student: StudentRow) -> np.ndarray | None:
    if student.voice_consent != "accepted" or not student.voiceprint_enc:
        return None
    return np.frombuffer(decrypt(key, student.voiceprint_enc), dtype=np.float32)


def guardian_allows_voiceprint(student: StudentRow) -> bool:
    """Under 18: a voiceprint needs a parent's or guardian's recorded consent first (audit C7)."""
    if not student.minor:
        return True
    return "voiceprint" in ((student.guardian_consent or {}).get("covers") or [])


def setup_for(ml: ModelManager, student: StudentRow) -> VoiceSetup:
    allowed = guardian_allows_voiceprint(student)
    return VoiceSetup(
        available=ml.get("voiceprint") is not None and allowed,
        guardian_needed=not allowed,
        consent=student.voice_consent,  # type: ignore[arg-type]
        enrolled=bool(student.voiceprint_enc) and student.voice_consent == "accepted",
        consent_version=CONSENT_VERSION,
    )


def analyse_clip(ml: ModelManager, settings: Settings, voiceprint: np.ndarray | None, wav: bytes) -> ClipAnalysis:
    """Runs in the model thread pool. Each model is optional."""
    from ..ml.audio import SAMPLE_RATE, decode_wav, encode_wav
    from ..ml.voiceprint import similarity

    try:
        audio = decode_wav(wav)
    except Exception:  # not a WAV we can read: transcription still goes ahead, the checks don't
        return ClipAnalysis()
    out = ClipAnalysis(seconds=round(audio.size / SAMPLE_RATE, 2))
    if (spoof := ml.get("spoof")) is not None:
        out.spoof = round(spoof.score(audio), 4)
    if (model := ml.get("voiceprint")) is not None and voiceprint is not None:
        if out.seconds >= settings.voice_check_min_seconds:
            out.similarity = round(similarity(model.embed(audio), voiceprint), 4)
    if (diarizer := ml.get("diarize")) is not None and out.seconds >= settings.voice_check_min_seconds:
        out.second_voice = diarizer.second_voice_seconds(audio)
    if (denoiser := ml.get("denoise")) is not None:
        out.cleaned_wav = encode_wav(denoiser.clean(audio))
    return out


@dataclass
class Enrolment:
    vector: np.ndarray
    speech_seconds: float
    spoof: float | None


class EnrolmentError(Exception):
    pass


def enrol(ml: ModelManager, settings: Settings, wav: bytes) -> Enrolment:
    """Runs in the model thread pool: checks there is enough speech, then makes the voiceprint."""
    from ..ml.audio import decode_wav

    model, vad = ml.get("voiceprint"), ml.get("vad")
    if model is None or vad is None:
        raise EnrolmentError("Voice checks are still starting up. Please try again in a minute.")
    try:
        audio = decode_wav(wav)
    except Exception as err:
        raise EnrolmentError("That recording could not be read. Please try again.") from err
    speech = vad.speech_seconds(audio)
    if speech < settings.enrol_min_speech_seconds:
        raise EnrolmentError(
            f"I heard about {round(speech)} seconds of speech; I need at least "
            f"{round(settings.enrol_min_speech_seconds)}. Please try again and keep talking until the end."
        )
    spoof = ml.get("spoof")
    return Enrolment(model.embed(audio), round(speech, 1), round(spoof.score(audio), 4) if spoof else None)


def save_enrolment(key: "bytes | DataKey", student: StudentRow, result: Enrolment) -> None:
    student.voiceprint_enc = encrypt(key, result.vector.astype(np.float32).tobytes())
    student.voiceprint_at = now_iso()
    student.voiceprint_seconds = result.speech_seconds
    student.voiceprint_spoof = result.spoof


def set_consent(student: StudentRow, accepted: bool, version: str) -> None:
    student.voice_consent = "accepted" if accepted else "declined"
    student.voice_consent_at = now_iso()
    student.voice_consent_version = version
    if not accepted:  # declining removes any voiceprint made earlier
        student.voiceprint_enc = student.voiceprint_at = None
        student.voiceprint_seconds = student.voiceprint_spoof = None


def sentence_voice(used: list[Transcript], policy: Policy) -> SentenceVoice | None:
    """The weakest voice result among the clips behind a sentence (its dictation and the commands that changed it)."""
    if not used:
        return None
    similarities = [t.voice_similarity for t in used if t.voice_similarity is not None]
    spoofs = [t.spoof_score for t in used if t.spoof_score is not None]
    seconds = [t.second_voice_seconds for t in used if t.second_voice_seconds is not None]
    low = min(similarities) if similarities else None
    high = max(spoofs) if spoofs else None
    other = max(seconds) if seconds else None
    return SentenceVoice(
        speaker="unchecked" if low is None else ("check" if low < policy.match_threshold else "match"),
        similarity=low,
        recording="unchecked" if high is None else ("suspected" if high >= policy.spoof_threshold else "ok"),
        spoof_score=high,
        second_voice="unchecked"
        if other is None
        else ("suspected" if other >= policy.second_voice_seconds else "none"),
        second_voice_seconds=other,
    )


def count_warnings(rows: list[TranscriptRow], policy: Policy) -> int:
    return sum(
        1
        for r in rows
        if r.kind in ("dictation", "command")
        and policy.is_warning(r.voice_similarity, r.spoof_score, r.second_voice_seconds)
    )


def profile_of(student: StudentRow, rows: list[TranscriptRow], policy: Policy) -> VoiceProfile:
    return VoiceProfile(
        consent=student.voice_consent,  # type: ignore[arg-type]
        consent_at=student.voice_consent_at,
        enrolled_at=student.voiceprint_at if student.voiceprint_enc else None,
        enrol_seconds=student.voiceprint_seconds if student.voiceprint_enc else None,
        enrol_spoof_score=student.voiceprint_spoof if student.voiceprint_enc else None,
        warnings=count_warnings(rows, policy),
        match_threshold=policy.match_threshold,
        spoof_threshold=policy.spoof_threshold,
        second_voice_threshold=policy.second_voice_seconds,
    )
