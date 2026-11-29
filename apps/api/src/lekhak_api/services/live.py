"""In-process pub/sub for the invigilator feed, and rate limiting for paid endpoints."""

import asyncio
import time
from collections import defaultdict


class LiveHub:
    def __init__(self) -> None:
        self._queues: defaultdict[str, set[asyncio.Queue[dict]]] = defaultdict(set)

    def subscribe(self, exam_id: str) -> asyncio.Queue[dict]:
        queue: asyncio.Queue[dict] = asyncio.Queue(maxsize=1000)
        self._queues[exam_id].add(queue)
        return queue

    def unsubscribe(self, exam_id: str, queue: asyncio.Queue[dict]) -> None:
        self._queues[exam_id].discard(queue)
        if not self._queues[exam_id]:
            self._queues.pop(exam_id, None)

    def publish(self, exam_id: str, message: dict) -> None:
        for queue in list(self._queues.get(exam_id, ())):
            try:
                queue.put_nowait(message)
            except asyncio.QueueFull:  # a stalled viewer: drop it rather than grow without bound
                self.unsubscribe(exam_id, queue)


class RateLimiter:
    """Fixed window per key. In memory; swap for Redis when running several servers."""

    def __init__(self, limit: int, window_seconds: float):
        self.limit = limit
        self.window = window_seconds
        self._windows: dict[str, tuple[float, int]] = {}

    def allow(self, key: str) -> bool:
        now = time.monotonic()
        start, count = self._windows.get(key, (now, 0))
        if now - start > self.window:
            start, count = now, 0
        count += 1
        self._windows[key] = (start, count)
        if len(self._windows) > 10_000:
            # Forget only finished windows. Clearing everything would let a flood of keys reset every limit.
            self._windows = {k: w for k, w in self._windows.items() if now - w[0] <= self.window}
        return count <= self.limit
