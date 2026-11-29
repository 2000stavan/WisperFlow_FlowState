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
  return (
    <div className="row display-controls" role="group" aria-label="Display settings">
      <button className="btn btn-sm" aria-pressed={prefs.large} onClick={() => setPrefs({ ...prefs, large: !prefs.large })}>
        A<span aria-hidden="true">+</span>
        <span className="sr-only">Larger text</span>
      </button>
      <button className="btn btn-sm" aria-pressed={prefs.contrast} onClick={() => setPrefs({ ...prefs, contrast: !prefs.contrast })}>
        High contrast
      </button>
      <button className="btn btn-sm" onClick={() => setPrefs({ ...prefs, theme: nextTheme[prefs.theme] })}>
        Theme: {prefs.theme}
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
