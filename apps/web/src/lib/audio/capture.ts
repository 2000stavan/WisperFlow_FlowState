import type { InputMode } from '@lekhak/contracts';
import { SpeechSegmenter } from './segmenter';
import { Downsampler, concatFloat32 } from './wav';

export const SAMPLE_RATE = 16_000;

export interface CapturedSegment {
  pcm: Float32Array;
  mode: InputMode;
}

/** The silence filter: Silero VAD when it loads, else the energy detector. */
interface Segmenter {
  readonly level: number;
  readonly isSpeaking: boolean;
  push(samples: Float32Array): void;
  flush(): void;
  reset(): void;
}

/**
 * Microphone → 16 kHz → either the silence filter (dictation) or, while the
 * command key is held, one push-to-talk command clip.
 */
/** Audit B4: a preview every 2 seconds of speech, at most 6 per sentence (a 12-second sentence). */
const PREVIEW_EVERY = SAMPLE_RATE * 2;
const MAX_PREVIEWS = 6;

/** Starts loading the speech detector (about 17 MB) in the background, so pressing Start doesn't wait for it. */
export function preloadVoiceModel(): void {
  void import('./silero')
    .then((m) => m.loadSession())
    .catch(() => undefined); // tried again when the microphone starts
}

export class VoiceCapture {
  private context?: AudioContext;
  private stream?: MediaStream;
  private node?: AudioWorkletNode;
  private downsampler?: Downsampler;
  private segmenter: Segmenter;
  /** Silero, once loaded, waiting for a pause in speech to take over from the volume filter. */
  private nextSegmenter?: Segmenter;
  /** Which silence filter is in use, for the status line and tests. */
  filter: 'silero' | 'energy' = 'energy';
  private commandHeld = false;
  private commandChunks: Float32Array[] = [];
  private releaseTimer?: ReturnType<typeof setTimeout>;
  private muted = false;
  /** Audit B4: the sentence being spoken, for live previews. */
  private live: Float32Array[] = [];
  private liveSamples = 0;
  private nextPreviewAt = PREVIEW_EVERY;
  private previews = 0;

  constructor(
    private readonly onSegment: (segment: CapturedSegment) => void,
    private readonly onLevel: (db: number, speaking: boolean) => void = () => {},
    /** Audit B4: called with the sentence so far, every 2 seconds while the student is speaking. */
    private readonly onPreview: (pcm: Float32Array) => void = () => {},
  ) {
    this.segmenter = new SpeechSegmenter(this.emitDictation);
  }

  private readonly emitDictation = (pcm: Float32Array) => this.onSegment({ pcm, mode: 'dictation' });

  get running(): boolean {
    return Boolean(this.context);
  }

  async start(): Promise<void> {
    if (this.context) return;
    // The microphone starts at once with the volume-based filter; Silero takes over as soon as it has loaded.
    // Waiting for it here held the exam back 20 to 30 seconds over the internet (seen on the live link).
    if (this.filter === 'energy') void this.upgradeFilter();
    this.stream = await navigator.mediaDevices.getUserMedia({
      audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true, autoGainControl: true },
    });
    this.context = new AudioContext();
    await this.context.audioWorklet.addModule('/recorder-worklet.js');
    this.downsampler = new Downsampler(this.context.sampleRate, SAMPLE_RATE);
    const source = this.context.createMediaStreamSource(this.stream);
    this.node = new AudioWorkletNode(this.context, 'recorder-processor');
    this.node.port.onmessage = (event: MessageEvent<Float32Array>) => this.handleAudio(event.data);
    source.connect(this.node);
  }

  /** Loads Silero (usually already preloaded) and switches to it between sentences, never in the middle of one. */
  private async upgradeFilter(): Promise<void> {
    try {
      const { SileroSegmenter } = await import('./silero');
      this.nextSegmenter = await SileroSegmenter.create(this.emitDictation);
    } catch (err) {
      console.warn('Silero VAD did not load; using the volume-based silence filter.', err);
    }
  }

  stop(): void {
    this.segmenter.flush();
    this.node?.disconnect();
    this.stream?.getTracks().forEach((t) => t.stop());
    void this.context?.close();
    this.context = undefined;
    this.stream = undefined;
    this.node = undefined;
  }

  /** While the app is talking, ignore the microphone so it doesn't transcribe itself. */
  setMuted(muted: boolean): void {
    this.muted = muted;
    if (muted) this.segmenter.reset();
  }

  setCommandKey(down: boolean): void {
    if (down) {
      if (this.releaseTimer) {
        clearTimeout(this.releaseTimer);
        this.releaseTimer = undefined;
        return; // pressed again during the release tail: keep the same clip
      }
      if (this.commandHeld) return;
      this.segmenter.flush(); // whatever was being dictated is sent as dictation
      this.commandHeld = true;
      this.commandChunks = [];
      return;
    }
    if (!this.commandHeld || this.releaseTimer) return;
    // Keep listening briefly so the last word isn't cut off.
    this.releaseTimer = setTimeout(() => {
      this.releaseTimer = undefined;
      this.commandHeld = false;
      const pcm = concatFloat32(this.commandChunks);
      this.commandChunks = [];
      if (pcm.length >= SAMPLE_RATE * 0.3) this.onSegment({ pcm, mode: 'command' });
    }, 300);
  }

  /** Lesson mode: the key was let go too soon to hold a command; drop what was recorded instead of sending it. */
  cancelCommand(): void {
    if (this.releaseTimer) clearTimeout(this.releaseTimer);
    this.releaseTimer = undefined;
    this.commandHeld = false;
    this.commandChunks = [];
  }

  private handleAudio(chunk: Float32Array): void {
    if (!this.downsampler) return;
    const samples = this.downsampler.process(chunk);
    if (this.commandHeld) {
      this.commandChunks.push(samples);
      this.onLevel(levelOf(samples), true);
      return;
    }
    if (this.muted) return;
    if (this.nextSegmenter && !this.segmenter.isSpeaking) {
      this.segmenter = this.nextSegmenter;
      this.nextSegmenter = undefined;
      this.filter = 'silero';
    }
    this.segmenter.push(samples);
    this.onLevel(this.segmenter.level, this.segmenter.isSpeaking);
    this.trackLive(samples);
  }

  /** Audit B4: collects the sentence while it is being spoken, and hands over what there is so far. */
  private trackLive(samples: Float32Array): void {
    if (!this.segmenter.isSpeaking) {
      if (this.liveSamples) this.resetLive();
      return;
    }
    this.live.push(samples);
    this.liveSamples += samples.length;
    if (this.liveSamples >= this.nextPreviewAt && this.previews < MAX_PREVIEWS) {
      this.previews += 1;
      this.nextPreviewAt += PREVIEW_EVERY;
      this.onPreview(concatFloat32(this.live));
    }
  }

  private resetLive(): void {
    this.live = [];
    this.liveSamples = 0;
    this.nextPreviewAt = PREVIEW_EVERY;
    this.previews = 0;
  }
}

function levelOf(samples: Float32Array): number {
  let energy = 0;
  for (let i = 0; i < samples.length; i++) energy += samples[i]! * samples[i]!;
  return 10 * Math.log10(energy / Math.max(1, samples.length) + 1e-12);
}

/**
 * Records one fixed-length clip (the voiceprint enrolment). Same microphone path as the exam,
 * without the silence filter. `onTick` gets the level (dB) and the seconds recorded so far.
 */
export async function recordClip(seconds: number, onTick: (db: number, elapsed: number) => void): Promise<Float32Array> {
  const stream = await navigator.mediaDevices.getUserMedia({
    audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true, autoGainControl: true },
  });
  const context = new AudioContext();
  try {
    await context.audioWorklet.addModule('/recorder-worklet.js');
    const downsampler = new Downsampler(context.sampleRate, SAMPLE_RATE);
    const node = new AudioWorkletNode(context, 'recorder-processor');
    const chunks: Float32Array[] = [];
    let total = 0;
    await new Promise<void>((resolve) => {
      node.port.onmessage = (event: MessageEvent<Float32Array>) => {
        const samples = downsampler.process(event.data);
        chunks.push(samples);
        total += samples.length;
        onTick(levelOf(samples), total / SAMPLE_RATE);
        if (total >= seconds * SAMPLE_RATE) resolve();
      };
      context.createMediaStreamSource(stream).connect(node);
    });
    node.disconnect();
    return concatFloat32(chunks).slice(0, seconds * SAMPLE_RATE);
  } finally {
    stream.getTracks().forEach((t) => t.stop());
    void context.close();
  }
}
