import type { LiveMessage } from '@lekhak/contracts';

type Listener = (message: LiveMessage) => void;

/** In-process pub/sub for the invigilator dashboard (server-sent events). */
export class LiveHub {
  private readonly listeners = new Map<string, Set<Listener>>();

  subscribe(examId: string, listener: Listener): () => void {
    const set = this.listeners.get(examId) ?? new Set<Listener>();
    set.add(listener);
    this.listeners.set(examId, set);
    return () => {
      set.delete(listener);
      if (set.size === 0) this.listeners.delete(examId);
    };
  }

  publish(examId: string, message: LiveMessage): void {
    this.listeners.get(examId)?.forEach((listener) => listener(message));
  }
}

/** Fixed-window limiter for the endpoints that cost money (AI, speech). */
export class RateLimiter {
  private readonly windows = new Map<string, { start: number; count: number }>();

  constructor(
    private readonly limit: number,
    private readonly windowMs: number,
  ) {}

  allow(key: string): boolean {
    const nowMs = Date.now();
    const window = this.windows.get(key);
    if (!window || nowMs - window.start > this.windowMs) {
      this.windows.set(key, { start: nowMs, count: 1 });
      if (this.windows.size > 10_000) this.windows.clear();
      return true;
    }
    window.count += 1;
    return window.count <= this.limit;
  }
}
