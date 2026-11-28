import type { InputMode, SttResult } from '@lekhak/contracts';
import type { z } from 'zod';

const BASE = 'https://api.sarvam.ai';

export class SarvamError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly code = 'sarvam_error',
  ) {
    super(message);
  }
}

export interface SarvamOptions {
  apiKey: string | undefined;
  llmModel: string;
  ttsModel: string;
  ttsSpeaker: string;
  /** Sarvam STT mode for dictation: verbatim keeps every spoken word. */
  dictationMode: string;
}

export interface SttOptions {
  mode: InputMode;
  languageCode: string;
  keyterms: string[];
  strict?: boolean;
}

export type ChatMessage = { role: 'system' | 'user' | 'assistant'; content: string };

export interface Sarvam {
  readonly configured: boolean;
  stt(audio: Uint8Array, opts: SttOptions): Promise<SttResult>;
  tts(text: string, languageCode: string): Promise<Buffer>;
  chatJson<T>(name: string, schema: object, messages: ChatMessage[], validate: z.ZodType<T>, maxTokens?: number): Promise<T>;
  parseDocument(file: Uint8Array, contentType: string, fileName: string, language?: string): Promise<string>;
}

type FetchLike = typeof fetch;

/** Sarvam AI: speech-to-text (saaras:v4), text-to-speech (bulbul), chat (sarvam-105b), Document AI. */
export function createSarvam(options: SarvamOptions, fetchImpl: FetchLike = fetch): Sarvam {
  const key = options.apiKey;

  async function call(path: string, init: RequestInit & { timeoutMs?: number }): Promise<Response> {
    if (!key) throw new SarvamError('Sarvam is not configured: set SARVAM_API_KEY in apps/server/.env', 503, 'not_configured');
    let response: Response;
    try {
      response = await fetchImpl(path.startsWith('http') ? path : `${BASE}${path}`, {
        ...init,
        headers: { 'api-subscription-key': key, ...(init.headers ?? {}) },
        signal: AbortSignal.timeout(init.timeoutMs ?? 30_000),
      });
    } catch (err) {
      throw new SarvamError(`Could not reach Sarvam: ${(err as Error).message}`, 502, 'unreachable');
    }
    if (!response.ok) {
      const body = (await response.json().catch(() => ({}))) as { error?: { message?: string; code?: string } };
      throw new SarvamError(
        body.error?.message ?? `Sarvam returned HTTP ${response.status}`,
        response.status === 429 ? 429 : response.status === 402 ? 402 : 502,
        body.error?.code ?? 'failed',
      );
    }
    return response;
  }

  return {
    configured: Boolean(key),

    async stt(audio, opts) {
      const form = new FormData();
      form.append('file', new Blob([new Uint8Array(audio)], { type: 'audio/wav' }), 'segment.wav');
      form.append('model', 'saaras:v4');
      const mode = opts.mode === 'command' ? 'transcribe' : opts.strict ? 'verbatim' : options.dictationMode;
      form.append('mode', mode);
      form.append('language_code', opts.languageCode || 'unknown');
      form.append('timestamp_granularity', 'word');
      const keyterms = [...new Set(opts.keyterms.map((t) => t.trim()).filter(Boolean))].slice(0, 50).map((t) => t.slice(0, 64));
      if (keyterms.length) form.append('keyterms', JSON.stringify(keyterms));

      const response = await call('/speech-to-text', { method: 'POST', body: form, timeoutMs: 25_000 });
      const data = (await response.json()) as {
        transcript?: string;
        language_code?: string | null;
        words?: Array<{ text: string; start: number | null; end: number | null }>;
      };
      return {
        text: data.transcript ?? '',
        words: (data.words ?? []).map((w) => ({ w: w.text, conf: null, start: w.start, end: w.end })),
        languageCode: data.language_code ?? null,
        provider: 'sarvam:saaras:v4',
      };
    },

    async tts(text, languageCode) {
      const response = await call('/text-to-speech', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          text,
          language_code: languageCode,
          model: options.ttsModel,
          speaker: options.ttsSpeaker,
          output_audio_codec: 'mp3',
          pace: 1.0,
        }),
      });
      const data = (await response.json()) as { audios?: string[] };
      if (!data.audios?.length) throw new SarvamError('Sarvam returned no audio', 502);
      return Buffer.concat(data.audios.map((a) => Buffer.from(a, 'base64')));
    },

    async chatJson<T>(name: string, schema: object, messages: ChatMessage[], validate: z.ZodType<T>, maxTokens = 800) {
      let lastError: unknown;
      for (let attempt = 0; attempt < 2; attempt++) {
        const response = await call('/v2/chat/completions', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({
            model: options.llmModel,
            temperature: 0,
            max_tokens: maxTokens,
            reasoning_effort: 'low',
            response_format: { type: 'json_schema', json_schema: { name, strict: true, schema } },
            messages,
          }),
          timeoutMs: 45_000,
        });
        const data = (await response.json()) as { choices?: Array<{ message?: { content?: string | null } }> };
        const content = (data.choices?.[0]?.message?.content ?? '')
          .replace(/<think>[\s\S]*?<\/think>/g, '')
          .replace(/^```(?:json)?\s*|\s*```$/g, '')
          .trim();
        try {
          return validate.parse(JSON.parse(content));
        } catch (err) {
          lastError = err;
        }
      }
      throw new SarvamError(`The AI returned an unusable answer: ${(lastError as Error)?.message ?? 'unknown'}`, 502, 'bad_ai_output');
    },

    async parseDocument(file, contentType, fileName, language) {
      const form = new FormData();
      form.append('file', new Blob([new Uint8Array(file)], { type: contentType }), fileName);
      form.append('output_format', 'md');
      form.append('content_type', 'mixed');
      if (language) form.append('language', language);
      const created = (await (await call('/doc-ai/v1/job/parse', { method: 'POST', body: form, timeoutMs: 60_000 })).json()) as {
        job_id?: string;
      };
      if (!created.job_id) throw new SarvamError('Sarvam Vision did not start a job', 502);

      const started = Date.now();
      for (;;) {
        await new Promise((r) => setTimeout(r, 2_000));
        const status = (await (await call(`/doc-ai/v1/job/${created.job_id}/status`, { method: 'GET' })).json()) as {
          status?: string;
          job_state?: string;
          error_message?: string;
        };
        const state = (status.status ?? status.job_state ?? '').toLowerCase();
        if (state === 'completed' || state === 'partially_completed') break;
        if (state === 'failed' || state === 'rejected') {
          throw new SarvamError(`Sarvam Vision could not read the file: ${status.error_message ?? state}`, 422, 'unreadable');
        }
        if (Date.now() - started > 180_000) throw new SarvamError('Sarvam Vision took too long', 504, 'timeout');
      }

      const results = await (await call(`/doc-ai/v1/job/${created.job_id}/results`, { method: 'GET' })).json();
      const text = collectText(results).join('\n').trim();
      if (!text) throw new SarvamError('No text was found in the file', 422, 'empty');
      return text;
    },
  };
}

/** Pulls every text block out of a Document AI result, in reading order. */
export function collectText(value: unknown): string[] {
  if (typeof value === 'string') return [];
  if (Array.isArray(value)) return value.flatMap(collectText);
  if (value && typeof value === 'object') {
    const record = value as Record<string, unknown>;
    for (const key of ['markdown', 'md', 'content']) {
      if (typeof record[key] === 'string' && (record[key] as string).trim()) return [record[key] as string];
    }
    const own = typeof record.text === 'string' && record.text.trim() ? [record.text] : [];
    const children = Object.entries(record)
      .filter(([k]) => k !== 'text')
      .flatMap(([, v]) => collectText(v));
    return [...own, ...children];
  }
  return [];
}
