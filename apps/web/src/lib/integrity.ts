import { GENESIS_HASH, sealEntry, type LogEntry, type LogEntryBody, type WitnessReceipt } from '@lekhak/contracts';
import { ApiError } from './api';

export interface LogItem {
  entry: LogEntry;
  /** Set once the witness server has accepted and timestamped the entry. */
  receipt: WitnessReceipt | null;
  error: string | null;
}

export type NewEntry = Omit<LogEntryBody, 'sessionId' | 'seq' | 'prevHash' | 'clientTime'>;

/**
 * The local integrity log. Every entry is chained to the one before and sent to the
 * witness server at once, in order; if the network drops, entries queue and retry.
 * The local copy is only a convenience: verification reads the server's copy.
 */
export class IntegrityLog {
  private chainTail: Promise<unknown> = Promise.resolve();
  private sending = false;
  private retryTimer?: ReturnType<typeof setTimeout>;
  private stopped = false;
  /** The seq last reported to `onRefused`, so one refusal is reported once, not on every retry. */
  private reportedSeq: number | null = null;

  constructor(
    readonly sessionId: string,
    private readonly send: (entry: LogEntry) => Promise<WitnessReceipt>,
    private readonly onChange: () => void,
    public items: LogItem[] = [],
    /**
     * The server refused an entry for good (a 4xx: another device wrote, signed out, time over…). Nothing after
     * it can be saved until this is resolved, so the exam page must tell the student, out loud.
     */
    private readonly onRefused: (err: ApiError, entry: LogEntry) => void = () => {},
  ) {}

  get entries(): LogEntry[] {
    return this.items.map((i) => i.entry);
  }

  get pending(): number {
    return this.items.filter((i) => !i.receipt).length;
  }

  append(entry: NewEntry): Promise<LogEntry> {
    const run = this.chainTail.then(async () => {
      const sealed = await sealEntry({
        ...entry,
        sessionId: this.sessionId,
        seq: this.items.length,
        prevHash: this.items.at(-1)?.entry.entryHash ?? GENESIS_HASH,
        clientTime: new Date().toISOString(),
      });
      this.items.push({ entry: sealed, receipt: null, error: null });
      this.onChange();
      void this.flush();
      return sealed;
    });
    this.chainTail = run.catch(() => undefined);
    return run;
  }

  settled(): Promise<unknown> {
    return this.chainTail;
  }

  /** Resolves once every entry has a receipt (or the timeout passes). */
  async drain(timeoutMs = 10_000): Promise<boolean> {
    await this.chainTail;
    const until = Date.now() + timeoutMs;
    while (this.pending > 0 && Date.now() < until) {
      await this.flush();
      if (this.pending > 0) await new Promise((r) => setTimeout(r, 500));
    }
    return this.pending === 0;
  }

  stop(): void {
    this.stopped = true;
    if (this.retryTimer) clearTimeout(this.retryTimer);
  }

  async flush(): Promise<void> {
    if (this.sending || this.stopped) return;
    this.sending = true;
    try {
      for (const item of this.items) {
        if (item.receipt) continue;
        try {
          item.receipt = await this.send(item.entry);
          item.error = null;
          this.onChange();
        } catch (err) {
          item.error = (err as Error).message;
          this.onChange();
          if (!(err instanceof ApiError) || err.retryable) this.scheduleRetry();
          else if (this.reportedSeq !== item.entry.seq) {
            this.reportedSeq = item.entry.seq;
            this.onRefused(err, item.entry);
          }
          return; // keep order: nothing later is sent before this one
        }
      }
    } finally {
      this.sending = false;
    }
  }

  private scheduleRetry(): void {
    if (this.retryTimer || this.stopped) return;
    this.retryTimer = setTimeout(() => {
      this.retryTimer = undefined;
      void this.flush();
    }, 3_000);
  }
}
