"""Settings from the environment and apps/api/.env, with safe defaults."""

import secrets
from functools import lru_cache
from pathlib import Path

from pydantic import Field
from pydantic_settings import BaseSettings, SettingsConfigDict

API_ROOT = Path(__file__).resolve().parents[2]
REPO_ROOT = API_ROOT.parents[1]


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
            path.write_text(secrets.token_hex(32))
            path.chmod(0o600)
        return bytes.fromhex(path.read_text().strip())

    @property
    def web_dist_ready(self) -> bool:
        return (self.web_dist / "index.html").exists()


@lru_cache
def get_settings() -> Settings:
    settings = Settings()
    settings.ensure_dirs()
    return settings
