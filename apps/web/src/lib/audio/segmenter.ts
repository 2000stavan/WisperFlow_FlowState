import { concatFloat32 } from './wav';

export interface SegmenterOptions {
  sampleRate: number;
  frameMs: number;
  /** Frames above the threshold in a row before speech counts as started. */
  startFrames: number;
  /** Silence that ends a segment. */
  endSilenceMs: number;
  /** Shorter bursts (a cough, a click) are dropped, so nothing gets invented from them. */
  minSpeechMs: number;
  /** Sarvam's REST limit is 30 s; cut well before. */
  maxSegmentMs: number;
  /** Audio kept from just before speech started, so first syllables aren't clipped. */
  preRollMs: number;
  /** How far above the background noise speech must be. */
  marginDb: number;
  minThresholdDb: number;
}

const DEFAULTS: SegmenterOptions = {
  sampleRate: 16_000,
  frameMs: 20,
  startFrames: 3,
  endSilenceMs: 800,
  minSpeechMs: 300,
  maxSegmentMs: 25_000,
  preRollMs: 300,
  marginDb: 12,
  minThresholdDb: -50,
};

/**
 * The silence filter: an energy detector with an adaptive noise floor. It only passes
 * stretches of speech to speech-to-text, because recognisers invent words in silence.
 * Swap in Silero VAD later behind the same push/flush/reset interface.
 */
export class SpeechSegmenter {
  private readonly o: SegmenterOptions;
  private readonly frameSize: number;
  private pending = new Float32Array(0);
  private noiseFloor = -60;
  private above = 0;
  private silentFrames = 0;
  private speaking = false;
  private preRoll: Float32Array[] = [];
  private frames: Float32Array[] = [];
  private lastDb = -100;

  constructor(
    private readonly onSegment: (pcm: Float32Array) => void,
    options: Partial<SegmenterOptions> = {},
  ) {
    this.o = { ...DEFAULTS, ...options };
    this.frameSize = Math.round((this.o.sampleRate * this.o.frameMs) / 1000);
  }

  get level(): number {
    return this.lastDb;
  }

  get isSpeaking(): boolean {
    return this.speaking;
  }

  push(samples: Float32Array): void {
    const data = concatFloat32([this.pending, samples]);
    let offset = 0;
    while (offset + this.frameSize <= data.length) {
      this.handleFrame(data.slice(offset, offset + this.frameSize));
      offset += this.frameSize;
    }
    this.pending = data.slice(offset);
  }

  /** Ends any speech in progress now (e.g. the command key went down). */
  flush(): void {
    if (this.speaking) this.finish();
  }

  /** Drops everything, e.g. while the app itself is speaking. */
  reset(): void {
    this.pending = new Float32Array(0);
    this.speaking = false;
    this.frames = [];
    this.preRoll = [];
    this.above = 0;
    this.silentFrames = 0;
  }

  private handleFrame(frame: Float32Array): void {
    let energy = 0;
    for (let i = 0; i < frame.length; i++) energy += frame[i]! * frame[i]!;
    const db = 10 * Math.log10(energy / frame.length + 1e-12);
    this.lastDb = db;
    const threshold = Math.max(this.noiseFloor + this.o.marginDb, this.o.minThresholdDb);
    const loud = db > threshold;

    if (!this.speaking) {
      // The floor drops quickly to quiet rooms and rises slowly with steady noise.
      this.noiseFloor = db < this.noiseFloor ? 0.9 * this.noiseFloor + 0.1 * db : 0.995 * this.noiseFloor + 0.005 * db;
      this.preRoll.push(frame);
      const keep = Math.ceil(this.o.preRollMs / this.o.frameMs);
      if (this.preRoll.length > keep) this.preRoll.shift();
      this.above = loud ? this.above + 1 : 0;
      if (this.above >= this.o.startFrames) {
        this.speaking = true;
        this.frames = [...this.preRoll];
        this.preRoll = [];
        this.silentFrames = 0;
      }
      return;
    }

    this.frames.push(frame);
    this.silentFrames = loud ? 0 : this.silentFrames + 1;
    const silentMs = this.silentFrames * this.o.frameMs;
    const totalMs = this.frames.length * this.o.frameMs;
    if (silentMs >= this.o.endSilenceMs || totalMs >= this.o.maxSegmentMs) this.finish();
  }

  private finish(): void {
    const keepTrailing = Math.ceil(200 / this.o.frameMs);
    const speechFrames = this.frames.length - this.silentFrames;
    const frames = this.frames.slice(0, speechFrames + Math.min(this.silentFrames, keepTrailing));
    this.speaking = false;
    this.frames = [];
    this.silentFrames = 0;
    this.above = 0;
    if (speechFrames * this.o.frameMs >= this.o.minSpeechMs) this.onSegment(concatFloat32(frames));
  }
}
