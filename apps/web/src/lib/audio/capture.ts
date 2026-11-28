import type { InputMode } from '@lekhak/contracts';
import { SpeechSegmenter } from './segmenter';
import { Downsampler, concatFloat32 } from './wav';

export const SAMPLE_RATE = 16_000;

export interface CapturedSegment {
  pcm: Float32Array;
  mode: InputMode;
}

/**
 * Microphone → 16 kHz → either the silence filter (dictation) or, while the
 * command key is held, one push-to-talk command clip.
 */
export class VoiceCapture {
  private context?: AudioContext;
  private stream?: MediaStream;
  private node?: AudioWorkletNode;
  private downsampler?: Downsampler;
  private readonly segmenter: SpeechSegmenter;
  private commandHeld = false;
  private commandChunks: Float32Array[] = [];
  private releaseTimer?: ReturnType<typeof setTimeout>;
  private muted = false;

  constructor(
    private readonly onSegment: (segment: CapturedSegment) => void,
    private readonly onLevel: (db: number, speaking: boolean) => void = () => {},
  ) {
    this.segmenter = new SpeechSegmenter((pcm) => this.onSegment({ pcm, mode: 'dictation' }));
  }

  get running(): boolean {
    return Boolean(this.context);
  }

  async start(): Promise<void> {
    if (this.context) return;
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

  private handleAudio(chunk: Float32Array): void {
    if (!this.downsampler) return;
    const samples = this.downsampler.process(chunk);
    if (this.commandHeld) {
      this.commandChunks.push(samples);
      this.onLevel(levelOf(samples), true);
      return;
    }
    if (this.muted) return;
    this.segmenter.push(samples);
    this.onLevel(this.segmenter.level, this.segmenter.isSpeaking);
  }
}

function levelOf(samples: Float32Array): number {
  let energy = 0;
  for (let i = 0; i < samples.length; i++) energy += samples[i]! * samples[i]!;
  return 10 * Math.log10(energy / Math.max(1, samples.length) + 1e-12);
}
