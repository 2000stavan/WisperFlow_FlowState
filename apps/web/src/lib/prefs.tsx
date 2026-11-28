import { useEffect, useState } from 'react';

type Theme = 'system' | 'light' | 'dark';
interface Prefs {
  theme: Theme;
  large: boolean;
  contrast: boolean;
}

const KEY = 'lekhak:prefs';

function load(): Prefs {
  try {
    return { theme: 'system', large: false, contrast: false, ...(JSON.parse(localStorage.getItem(KEY) ?? '{}') as Partial<Prefs>) };
  } catch {
    return { theme: 'system', large: false, contrast: false };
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
  }, [prefs]);

  const nextTheme: Record<Theme, Theme> = { system: 'light', light: 'dark', dark: 'system' };
  return (
    <div className="row" role="group" aria-label="Display settings">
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
    </div>
  );
}
