"""Loads the pretrained models once, in the background, and runs inference off the event loop (TASKS 3.1).

Each model is a slot with a status the health endpoint reports:
  disabled     not in ML_MODELS
  unavailable  its Python package isn't installed
  loading      downloading or loading weights
  ready        usable
  failed       loading raised; `error` says why

Nothing ever waits for a model: features that need one skip their check until it is ready, and say so.
"""

import asyncio
import logging
from collections.abc import Callable
from concurrent.futures import ThreadPoolExecutor
from dataclasses import dataclass
from pathlib import Path
from typing import Any, Literal, TypeVar

log = logging.getLogger("lekhak.ml")
T = TypeVar("T")
Status = Literal["disabled", "unavailable", "loading", "ready", "failed"]


@dataclass
class Slot:
    name: str
    description: str
    loader: Callable[[Path], Any]
    status: Status = "disabled"
    error: str | None = None
    model: Any = None


class ModelManager:
    def __init__(self, models_dir: Path, enabled: set[str], workers: int = 2):
        self.models_dir = models_dir
        self.enabled = enabled
        self.slots: dict[str, Slot] = {}
        # One small pool for all inference, so heavy models never block request handling.
        self.executor = ThreadPoolExecutor(max_workers=workers, thread_name_prefix="lekhak-ml")
        self._loading: asyncio.Task | None = None

    def register(self, name: str, description: str, loader: Callable[[Path], Any]) -> None:
        self.slots[name] = Slot(name, description, loader)

    def provide(self, name: str, model: Any) -> None:
        """Use a ready-made model (tests, or a model loaded elsewhere)."""
        slot = self.slots.setdefault(name, Slot(name, name, lambda _: model))
        slot.model, slot.status, slot.error = model, "ready", None

    def start(self) -> None:
        """Starts loading every enabled model in the background; returns at once."""
        for slot in self.slots.values():
            if slot.status != "ready":
                slot.status = "loading" if slot.name in self.enabled else "disabled"
        self._loading = asyncio.create_task(self._load_all())

    async def _load_all(self) -> None:
        for slot in [s for s in self.slots.values() if s.status == "loading"]:
            try:
                (self.models_dir / slot.name).mkdir(parents=True, exist_ok=True)
                slot.model = await self.run(slot.loader, self.models_dir / slot.name)
                slot.status = "ready"
                log.info("model %s ready", slot.name)
            except ImportError as err:
                slot.status, slot.error = "unavailable", f"not installed: {err.name or err}"
                log.warning("model %s unavailable: %s", slot.name, slot.error)
            except Exception as err:  # a bad download or an incompatible library must not stop the app
                slot.status, slot.error = "failed", f"{type(err).__name__}: {err}"[:300]
                log.exception("model %s failed to load", slot.name)

    async def wait_ready(self) -> None:
        """For scripts and tests: wait until every enabled model has finished loading (or failed)."""
        if self._loading:
            await self._loading

    def get(self, name: str) -> Any | None:
        slot = self.slots.get(name)
        return slot.model if slot and slot.status == "ready" else None

    async def run(self, fn: Callable[..., T], *args: Any) -> T:
        return await asyncio.get_running_loop().run_in_executor(self.executor, fn, *args)

    def status(self) -> dict[str, dict[str, str | None]]:
        return {
            s.name: {"status": s.status, "error": s.error, "description": s.description} for s in self.slots.values()
        }

    def shutdown(self) -> None:
        if self._loading:
            self._loading.cancel()
        self.executor.shutdown(wait=False, cancel_futures=True)
