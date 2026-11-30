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
    return { theme: 'system', large: false, contrast: false, screenReader: false, ...(JSON.parse(localStorage.getItem(KEY) ?? '{}') as Partial<Prefs>) };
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

  const nextTheme: Record<Theme, Theme> = { system: 'light', light: 'dark', dark: 'system' };
  const themeName: Record<Theme, string> = { system: 'Auto', light: 'Light', dark: 'Dark' };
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
        aria-pressed={prefs.contrast}
        title="High contrast: black text and lines, no soft colours. Press again for normal."
        onClick={() => setPrefs({ ...prefs, contrast: !prefs.contrast })}
      >
        Contrast: {prefs.contrast ? 'High' : 'Normal'}
      </button>
      <button
        className="btn btn-sm"
        title="Light, dark, or Auto (follows this computer's setting). Press to change."
        onClick={() => setPrefs({ ...prefs, theme: nextTheme[prefs.theme] })}
      >
        Theme: {themeName[prefs.theme]}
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
