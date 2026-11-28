/** 16-bit PCM mono WAV, the format Sarvam handles best at 16 kHz. */
export function encodeWav(samples: Float32Array, sampleRate: number): ArrayBuffer {
  const buffer = new ArrayBuffer(44 + samples.length * 2);
  const view = new DataView(buffer);
  const writeString = (offset: number, text: string) => {
    for (let i = 0; i < text.length; i++) view.setUint8(offset + i, text.charCodeAt(i));
  };

  writeString(0, 'RIFF');
  view.setUint32(4, 36 + samples.length * 2, true);
  writeString(8, 'WAVE');
  writeString(12, 'fmt ');
  view.setUint32(16, 16, true); // fmt chunk size
  view.setUint16(20, 1, true); // PCM
  view.setUint16(22, 1, true); // mono
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true); // byte rate
  view.setUint16(32, 2, true); // block align
  view.setUint16(34, 16, true); // bits per sample
  writeString(36, 'data');
  view.setUint32(40, samples.length * 2, true);

  for (let i = 0; i < samples.length; i++) {
    const s = Math.max(-1, Math.min(1, samples[i]!));
    view.setInt16(44 + i * 2, s < 0 ? s * 0x8000 : s * 0x7fff, true);
  }
  return buffer;
}

export function concatFloat32(chunks: Float32Array[]): Float32Array {
  const out = new Float32Array(chunks.reduce((n, c) => n + c.length, 0));
  let offset = 0;
  for (const chunk of chunks) {
    out.set(chunk, offset);
    offset += chunk.length;
  }
  return out;
}

/** Box-filter downsampler from the device rate (often 48 kHz) to 16 kHz, streaming. */
export class Downsampler {
  private rest = new Float32Array(0);
  private position = 0;

  constructor(
    private readonly inputRate: number,
    private readonly outputRate = 16_000,
  ) {}

  process(input: Float32Array): Float32Array {
    const ratio = this.inputRate / this.outputRate;
    const data = concatFloat32([this.rest, input]);
    const out: number[] = [];
    let pos = this.position;
    while (pos + ratio <= data.length) {
      const start = Math.floor(pos);
      const end = Math.max(start + 1, Math.floor(pos + ratio));
      let sum = 0;
      for (let i = start; i < end; i++) sum += data[i]!;
      out.push(sum / (end - start));
      pos += ratio;
    }
    const keepFrom = Math.floor(pos);
    this.rest = data.slice(keepFrom);
    this.position = pos - keepFrom;
    return Float32Array.from(out);
  }
}
