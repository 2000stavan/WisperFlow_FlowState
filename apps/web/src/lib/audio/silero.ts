import * as ort from 'onnxruntime-web/wasm';
import wasmUrl from 'onnxruntime-web/ort-wasm-simd-threaded.wasm?url';
import modelUrl from '@ricky0123/vad-web/dist/silero_vad_v5.onnx?url';
import { concatFloat32 } from './wav';

/**
 * Silero VAD (v5, ONNX, run in the browser) as the silence filter (TASKS 3.2). It replaces the
 * energy detector in segmenter.ts behind the same push / flush / reset interface. Unlike volume,
 * it tells speech from fans, keyboards and chairs, so those never reach speech-to-text.
 *
 * The model and the ONNX runtime are bundled with the app (no CDN), so it works in an offline hall.
 */

ort.env.wasm.numThreads = 1; // no SharedArrayBuffer needed
ort.env.wasm.wasmPaths = { wasm: wasmUrl };

const SAMPLE_RATE = 16_000;
const FRAME = 512; // 32 ms: what Silero v5 expects at 16 kHz
const CONTEXT = 64; // the tail of the previous frame, as silero-vad's own wrapper sends
const FRAME_MS = (FRAME / SAMPLE_RATE) * 1000;

export interface SileroOptions {
  /** A frame at or above this probability is speech. */
  positive: number;
  /** Below this, a frame counts towards the end of speech. */
  negative: number;
  /** Silence that ends a segment. */
  endSilenceMs: number;
  /** Segments with less speech than this (a cough, a click) are dropped. */
  minSpeechMs: number;
  maxSegmentMs: number;
  preRollMs: number;
}

const DEFAULTS: SileroOptions = { positive: 0.5, negative: 0.35, endSilenceMs: 800, minSpeechMs: 300, maxSegmentMs: 25_000, preRollMs: 300 };

let sessionPromise: Promise<ort.InferenceSession> | null = null;

/**
 * The model session, loaded once and shared (the session holds no per-recording state: that lives in each
 * segmenter). The runtime and model are about 17 MB, so the exam page starts loading them early (preloadVoiceModel)
 * instead of when the student presses Start: seen live, Start took 20 to 30 seconds over the internet.
 */
export function loadSession(): Promise<ort.InferenceSession> {
  sessionPromise ??= ort.InferenceSession.create(modelUrl, { executionProviders: ['wasm'] }).catch((err) => {
    sessionPromise = null; // a failed download can be tried again later
    throw err;
  });
  return sessionPromise;
}

export class SileroSegmenter {
  private readonly o: SileroOptions;
  private state: ort.Tensor;
  private context = new Float32Array(CONTEXT);
  private readonly sr = new ort.Tensor('int64', BigInt64Array.from([BigInt(SAMPLE_RATE)]), []);
  private pending = new Float32Array(0);
  private queue: Float32Array[] = [];
  private running = false;
  private generation = 0;
  private speaking = false;
  private frames: Float32Array[] = [];
  private preRoll: Float32Array[] = [];
  private speechFrames = 0;
  private silentFrames = 0;
  private flushWanted = false;
  private lastDb = -100;
  /** The latest speech probability, for tests and the level meter. */
  probability = 0;

  private constructor(
    private readonly session: ort.InferenceSession,
    private readonly onSegment: (pcm: Float32Array) => void,
    options: Partial<SileroOptions>,
  ) {
    this.o = { ...DEFAULTS, ...options };
    this.state = SileroSegmenter.zeroState();
  }

  static async create(onSegment: (pcm: Float32Array) => void, options: Partial<SileroOptions> = {}): Promise<SileroSegmenter> {
    return new SileroSegmenter(await loadSession(), onSegment, options);
  }

  private static zeroState(): ort.Tensor {
    return new ort.Tensor('float32', new Float32Array(2 * 128), [2, 1, 128]);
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
    for (; offset + FRAME <= data.length; offset += FRAME) this.queue.push(data.slice(offset, offset + FRAME));
    this.pending = data.slice(offset);
    void this.drain();
  }

  /** Ends speech in progress once the frames already pushed have been classified. */
  flush(): void {
    this.flushWanted = true;
    void this.drain();
  }

  reset(): void {
    this.generation++;
    this.queue = [];
    this.pending = new Float32Array(0);
    this.speaking = false;
    this.frames = [];
    this.preRoll = [];
    this.speechFrames = 0;
    this.silentFrames = 0;
    this.flushWanted = false;
    this.state = SileroSegmenter.zeroState();
    this.context = new Float32Array(CONTEXT);
  }

  /** Resolves when every queued frame has been classified (used by tests). */
  async idle(): Promise<void> {
    while (this.running || this.queue.length) await new Promise((r) => setTimeout(r, 5));
  }

  private async drain(): Promise<void> {
    if (this.running) return;
    this.running = true;
    try {
      while (this.queue.length) {
        const generation = this.generation;
        const frame = this.queue.shift()!;
        const probability = await this.classify(frame);
        if (generation !== this.generation) continue; // reset() while the model was running
        this.handle(frame, probability);
      }
      if (this.flushWanted) {
        this.flushWanted = false;
        if (this.speaking) this.finish();
      }
    } finally {
      this.running = false;
    }
  }

  private async classify(frame: Float32Array): Promise<number> {
    const input = new Float32Array(CONTEXT + FRAME);
    input.set(this.context, 0);
    input.set(frame, CONTEXT);
    this.context = frame.slice(-CONTEXT);
    const out = await this.session.run({ input: new ort.Tensor('float32', input, [1, input.length]), state: this.state, sr: this.sr });
    this.state = out.stateN as ort.Tensor;
    return (out.output as ort.Tensor).data[0] as number;
  }

  private handle(frame: Float32Array, probability: number): void {
    this.probability = probability;
    let energy = 0;
    for (let i = 0; i < frame.length; i++) energy += frame[i]! * frame[i]!;
    this.lastDb = 10 * Math.log10(energy / frame.length + 1e-12);

    if (!this.speaking) {
      this.preRoll.push(frame);
      if (this.preRoll.length > Math.ceil(this.o.preRollMs / FRAME_MS)) this.preRoll.shift();
      if (probability >= this.o.positive) {
        this.speaking = true;
        this.frames = [...this.preRoll];
        this.preRoll = [];
        this.speechFrames = 1;
        this.silentFrames = 0;
      }
      return;
    }
    this.frames.push(frame);
    if (probability >= this.o.positive) {
      this.speechFrames++;
      this.silentFrames = 0;
    } else if (probability < this.o.negative) {
      this.silentFrames++;
    }
    if (this.silentFrames * FRAME_MS >= this.o.endSilenceMs || this.frames.length * FRAME_MS >= this.o.maxSegmentMs) this.finish();
  }

  private finish(): void {
    const keepTrailing = Math.ceil(200 / FRAME_MS);
    const frames = this.frames.slice(0, this.frames.length - this.silentFrames + Math.min(this.silentFrames, keepTrailing));
    const enough = this.speechFrames * FRAME_MS >= this.o.minSpeechMs;
    this.speaking = false;
    this.frames = [];
    this.speechFrames = 0;
    this.silentFrames = 0;
    if (enough) this.onSegment(concatFloat32(frames));
  }
}
