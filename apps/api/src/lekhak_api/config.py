"""Settings from the environment and apps/api/.env, with safe defaults."""

import getpass
import os
import secrets
import subprocess
from functools import lru_cache
from pathlib import Path

from pydantic import Field
from pydantic_settings import BaseSettings, SettingsConfigDict

API_ROOT = Path(__file__).resolve().parents[2]
REPO_ROOT = API_ROOT.parents[1]


def write_private(path: Path, data: str | bytes) -> None:
    """Writes a secret file readable only by the current user.

    POSIX: mode 600. Windows has no file modes (chmod only toggles read-only), so the
    inherited ACL is replaced by one that grants the current user alone full control.
    """
    if isinstance(data, bytes):
        path.write_bytes(data)
    else:
        path.write_text(data)
    if os.name == "nt":
        subprocess.run(
            ["icacls", str(path), "/inheritance:r", "/grant:r", f"{getpass.getuser()}:F"],
            check=False,
            capture_output=True,
        )
    else:
        path.chmod(0o600)


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=API_ROOT / ".env", env_file_encoding="utf-8", extra="ignore")

    host: str = "127.0.0.1"
    port: int = 8787
    data_dir: Path = Field(default=API_ROOT / "data")
    #: SQLite by default; set a Postgres URL in production.
    database_url: str | None = None
    #: 64 hex characters. If unset, a key is generated once and kept in data/secret.key.
    app_secret: str | None = None
    secure_cookies: bool = False
    web_dist: Path = Field(default=REPO_ROOT / "apps" / "web" / "dist")

    sarvam_api_key: str | None = None
    sarvam_llm_model: str = "sarvam-105b"
    sarvam_tts_model: str = "bulbul:v3"
    sarvam_tts_speaker: str = "shubh"
    sarvam_dictation_mode: str = "verbatim"

    # ── Pretrained models (Phase 3) ──
    #: Which models to load at start-up, comma-separated: vad, voiceprint, spoof (and denoise, see below). Empty = none.
    ml_models: str = "vad,voiceprint,spoof"
    #: Where model weights are kept. Defaults to data/models.
    models_dir: Path | None = None
    #: DeepFilterNet before speech-to-text. Off by default: in our A/B test it made Sarvam's results worse.
    noise_removal: bool = False
    #: Below this cosine similarity to the student's voiceprint, a clip is marked "check voice" (only a flag).
    voice_match_threshold: float = 0.30
    #: At or above this AASIST score, a clip is marked "possible recording" (only a flag).
    spoof_threshold: float = 0.90
    #: Speech needed in the enrolment recording.
    enrol_min_speech_seconds: float = 15.0
    #: Clips shorter than this are too short to compare with a voiceprint.
    voice_check_min_seconds: float = 1.0

    @property
    def enabled_models(self) -> set[str]:
        names = {m.strip() for m in self.ml_models.split(",") if m.strip()}
        return names | {"denoise"} if self.noise_removal and names else names

    @property
    def resolved_models_dir(self) -> Path:
        return self.models_dir or self.data_dir / "models"

    @property
    def sarvam_configured(self) -> bool:
        return bool(self.sarvam_api_key)

    @property
    def resolved_database_url(self) -> str:
        return self.database_url or f"sqlite:///{self.data_dir / 'lekhak.db'}"

    def ensure_dirs(self) -> None:
        self.data_dir.mkdir(parents=True, exist_ok=True)

    @property
    def secret_key(self) -> bytes:
        """32-byte key that encrypts answers and audio. APP_SECRET if valid, else data/secret.key (made once)."""
        if self.app_secret and len(self.app_secret) == 64:
            try:
                return bytes.fromhex(self.app_secret)
            except ValueError:
                pass
        self.ensure_dirs()
        path = self.data_dir / "secret.key"
        if not path.exists():
            write_private(path, secrets.token_hex(32))
        return bytes.fromhex(path.read_text().strip())

    @property
    def web_dist_ready(self) -> bool:
        return (self.web_dist / "index.html").exists()


@lru_cache
def get_settings() -> Settings:
    settings = Settings()
    settings.ensure_dirs()
    return settings
