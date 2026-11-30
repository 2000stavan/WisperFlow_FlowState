import { useEffect, useState, useSyncExternalStore } from 'react';

type Theme = 'system' | 'light' | 'dark';
interface Prefs {
  theme: Theme;
  large: boolean;
  contrast: boolean;
  /** Who speaks on the exam page: Lekhak's own voice (default), or the student's screen reader (TASKS 9.4). */
  screenReader: boolean;
}

const KEY = 'lekhak:prefs';

function load(): Prefs {
  try {
    const saved = { theme: 'system', large: false, contrast: false, screenReader: false, ...(JSON.parse(localStorage.getItem(KEY) ?? '{}') as Partial<Prefs>) } as Prefs;
    // High contrast is a light theme of its own; a choice saved with dark mode under the old two buttons becomes it.
    return saved.contrast ? { ...saved, theme: 'light' } : saved;
  } catch {
    return { theme: 'system', large: false, contrast: false, screenReader: false };
  }
}

function apply(p: Prefs): void {
  const root = document.documentElement;
  if (p.theme === 'system') delete root.dataset.theme;
  else root.dataset.theme = p.theme;
  root.dataset.size = p.large ? 'large' : 'normal';
  root.dataset.contrast = p.contrast ? 'high' : 'normal';
}

apply(load());

/** True when the student chose "my screen reader": Lekhak stays quiet and the page's status line is announced instead. */
export function usesScreenReader(): boolean {
  return load().screenReader;
}

const listeners = new Set<() => void>();
/** Re-renders when the speech choice changes (the exam page switches its live regions). */
export function useScreenReader(): boolean {
  return useSyncExternalStore(
    (fn) => {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },
    usesScreenReader,
  );
}

/** Display settings for low-vision users, remembered on this device. */
export function DisplayControls() {
  const [prefs, setPrefs] = useState<Prefs>(load);
  useEffect(() => {
    apply(prefs);
    try {
      localStorage.setItem(KEY, JSON.stringify(prefs));
    } catch {
      // storage blocked: the settings still apply for this visit
    }
    listeners.forEach((fn) => fn());
  }, [prefs]);

  // One Theme button for how the page looks: Auto → Light → Dark → High contrast → Auto. High contrast is its own
  // light, black-ink look, so it is a theme here rather than a second switch.
  type Look = 'auto' | 'light' | 'dark' | 'contrast';
  const look: Look = prefs.contrast ? 'contrast' : prefs.theme === 'system' ? 'auto' : prefs.theme;
  const nextLook: Record<Look, Look> = { auto: 'light', light: 'dark', dark: 'contrast', contrast: 'auto' };
  const lookName: Record<Look, string> = { auto: 'Auto', light: 'Light', dark: 'Dark', contrast: 'High contrast' };
  const setLook = (next: Look) =>
    setPrefs({
      ...prefs,
      contrast: next === 'contrast',
      theme: next === 'auto' ? 'system' : next === 'contrast' ? 'light' : next,
    });
  // Every button reads "Setting: current value", so it's clear what it changes and what it is now.
  return (
    <div className="row display-controls" role="group" aria-label="Display settings">
      <button
        className="btn btn-sm"
        aria-pressed={prefs.large}
        title="Makes all text larger. Press again for normal size."
        onClick={() => setPrefs({ ...prefs, large: !prefs.large })}
      >
        Text size: {prefs.large ? 'Large' : 'Normal'}
      </button>
      <button
        className="btn btn-sm"
        title="Auto (follows this computer), Light, Dark, or High contrast (black text and lines). Press to change."
        onClick={() => setLook(nextLook[look])}
      >
        Theme: {lookName[look]}
      </button>
      <button
        className="btn btn-sm"
        aria-pressed={prefs.screenReader}
        title="Using NVDA or another screen reader? Let it do the talking, so nothing is said twice."
        onClick={() => setPrefs({ ...prefs, screenReader: !prefs.screenReader })}
      >
        {prefs.screenReader ? 'Speech: my screen reader' : 'Speech: Lekhak voice'}
      </button>
    </div>
  );
}
