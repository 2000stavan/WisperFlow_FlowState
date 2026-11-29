import type { Language, SpeechSettings } from '@lekhak/contracts';
import { api } from './api';
import { usesScreenReader } from './prefs';

/**
 * Spoken output: Sarvam's Indian-language voices through the server, falling back to
 * the browser's own voice if the server can't speak. Plus short sound cues.
 */

let current: { audio: HTMLAudioElement; done: () => void } | null = null;

/** The student's pace and voice (TASKS 4.5). Set by the exam from the student's saved settings. */
let studentVoice: Pick<SpeechSettings, 'pace' | 'speaker'> = { pace: 1, speaker: null };

export function setVoice(settings: Pick<SpeechSettings, 'pace' | 'speaker'>): void {
  studentVoice = { pace: settings.pace, speaker: settings.speaker };
}

export function stopSpeaking(): void {
  if (current) {
    current.audio.pause();
    current.done();
    current = null;
  }
  if ('speechSynthesis' in window) window.speechSynthesis.cancel();
}

export async function speak(text: string, language: Language = 'en-IN'): Promise<void> {
  const clean = text.trim();
  if (!clean) return;
  // The student's screen reader reads the status line instead; speaking too would say everything twice (TASKS 9.4).
  if (usesScreenReader()) return;
  stopSpeaking();
  try {
    const response = await api.post<Response>('/api/speech', {
      text: clean.slice(0, 2500),
      language,
      ...(studentVoice.pace !== 1 ? { pace: studentVoice.pace } : {}),
      ...(studentVoice.speaker ? { speaker: studentVoice.speaker } : {}),
    });
    const url = URL.createObjectURL(await response.blob());
    const audio = new Audio(url);
    await new Promise<void>((resolve) => {
      const done = () => {
        URL.revokeObjectURL(url);
        resolve();
      };
      current = { audio, done };
      audio.onended = done;
      audio.onerror = done;
      audio.play().catch(done);
    });
    current = null;
  } catch {
    await browserSpeak(clean, language);
  }
}

function browserSpeak(text: string, language: string): Promise<void> {
  if (!('speechSynthesis' in window)) return Promise.resolve();
  return new Promise((resolve) => {
    const utterance = new SpeechSynthesisUtterance(text);
    utterance.lang = language;
    utterance.rate = studentVoice.pace;
    const voice = window.speechSynthesis.getVoices().find((v) => v.lang === language || v.lang.startsWith(language.slice(0, 2)));
    if (voice) utterance.voice = voice;
    const timer = setTimeout(resolve, 2_000 + (text.length * 90) / studentVoice.pace);
    utterance.onend = utterance.onerror = () => {
      clearTimeout(timer);
      resolve();
    };
    window.speechSynthesis.speak(utterance);
  });
}

let cueContext: AudioContext | null = null;

export type Earcon = 'start' | 'command-on' | 'command-off' | 'saved' | 'error' | 'warning' | 'unsure';

const TONES: Record<Earcon, Array<[frequency: number, ms: number]>> = {
  start: [[523, 90], [784, 140]],
  'command-on': [[660, 70], [880, 90]],
  'command-off': [[880, 70], [660, 90]],
  saved: [[1046, 60]],
  error: [[220, 180], [196, 220]],
  warning: [[880, 120], [880, 120], [880, 120]],
  /** A word to check (A1): a soft falling pair, unlike the error tone. */
  unsure: [[740, 90], [587, 140]],
};

export function earcon(kind: Earcon): void {
  try {
    cueContext ??= new AudioContext();
    let at = cueContext.currentTime;
    for (const [frequency, ms] of TONES[kind]) {
      const osc = cueContext.createOscillator();
      const gain = cueContext.createGain();
      osc.frequency.value = frequency;
      gain.gain.setValueAtTime(0.0001, at);
      gain.gain.exponentialRampToValueAtTime(0.15, at + 0.01);
      gain.gain.exponentialRampToValueAtTime(0.0001, at + ms / 1000);
      osc.connect(gain).connect(cueContext.destination);
      osc.start(at);
      osc.stop(at + ms / 1000 + 0.02);
      at += ms / 1000 + 0.03;
    }
  } catch {
    // No audio output: the visible status still updates.
  }
}
