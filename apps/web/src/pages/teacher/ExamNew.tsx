import { useEffect, useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import type { Exam, ExamRules, Paper, RulesProfile } from '@lekhak/contracts';
import { api, errorMessage } from '../../lib/api';
import { BUILT_IN_PRESETS } from '../../exam/presets';
import { useLoad } from './Layout';

const DEFAULT_RULES: ExamRules = {
  durationMinutes: 60,
  extraTimeMinutes: 20,
  strictMode: false,
  allowKeyboard: true,
  allowFormulas: true,
  lockScreen: true,
  // On by default: a student meets the commands once before the real paper. The teacher can untick it.
  practice: true,
};

const TOGGLES: Array<[keyof ExamRules, string, string]> = [
  ['lockScreen', 'Locked screen', 'Full screen; leaving it or switching away is recorded in the integrity log.'],
  ['strictMode', 'Strict mode (language papers)', 'Punctuation is only written when spoken, e.g. “comma”, “full stop”.'],
  ['allowKeyboard', 'Keyboard fallback', 'Students may type if speech fails. Typed text is marked in the log.'],
  ['allowFormulas', 'Spoken formulas', 'Students can dictate maths; AI writes it as a formula and reads it back to confirm.'],
  ['practice', 'Practice run', 'Starts with a spoken tutorial of the commands.'],
  ['scribeAssist', 'Scribe-assist mode', 'A human scribe types; each sentence is read back and joins the answer only when the student says yes. Marked in the log.'],
];

export function ExamNew() {
  const navigate = useNavigate();
  const papers = useLoad<Paper[]>('/api/teacher/papers');
  const profiles = useLoad<RulesProfile[]>('/api/teacher/profiles');
  const [title, setTitle] = useState('');
  const [paperId, setPaperId] = useState('');
  const [rules, setRules] = useState<ExamRules>(DEFAULT_RULES);
  const [presetName, setPresetName] = useState('');
  /** The rules preset is required: the teacher decides which rules apply instead of taking defaults unseen. */
  const [presetId, setPresetId] = useState('');
  const [presetNote, setPresetNote] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!paperId && papers.data?.[0]) setPaperId(papers.data[0].id);
  }, [papers.data, paperId]);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!presetId) {
      setError('Choose a preset for the rules first.');
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const exam = await api.post<Exam>('/api/teacher/exams', { title, paperId, rules });
      navigate(`/teacher/exams/${exam.id}`);
    } catch (err) {
      setError(errorMessage(err));
      setBusy(false);
    }
  };

  const savePreset = async () => {
    if (!presetName.trim()) return;
    try {
      await api.post('/api/teacher/profiles', { name: presetName, rules });
      setPresetName('');
      await profiles.reload();
    } catch (err) {
      setError(errorMessage(err));
    }
  };

  if (papers.data && papers.data.length === 0) {
    return (
      <main className="page">
        <div className="card empty">
          <h1>New exam</h1>
          <p>Create a question paper first.</p>
          <Link className="btn btn-primary" to="/teacher/papers/new" style={{ marginTop: 16 }}>
            New paper
          </Link>
        </div>
      </main>
    );
  }

  return (
    <main className="page stack">
      <header className="page-header">
        <div>
          <h1>New exam</h1>
          <p>The exam keeps its own copy of the paper, so later edits to the paper don’t change it.</p>
        </div>
      </header>
      <form className="stack" onSubmit={submit}>
        <section className="card stack">
          <div className="form-grid">
            <label className="field">
              <span>Exam title</span>
              <input className="input" value={title} onChange={(e) => setTitle(e.target.value)} required placeholder="Unit test, 12 December" />
            </label>
            <label className="field">
              <span>Question paper</span>
              <select className="select" value={paperId} onChange={(e) => setPaperId(e.target.value)} required>
                {papers.data?.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.title} ({p.questions.length} questions)
                  </option>
                ))}
              </select>
            </label>
          </div>
        </section>

        <section className="card stack">
          <div className="spread">
            <h2>Rules</h2>
            <label className="field" style={{ minWidth: 220 }}>
              <span>Rules preset (required)</span>
              <select className="select" value={presetId} required aria-describedby="preset-hint" onChange={(e) => {
                setPresetId(e.target.value);
                const builtIn = BUILT_IN_PRESETS.find((p) => p.id === e.target.value);
                if (builtIn) {
                  setRules(builtIn.apply(rules));
                  setPresetNote(builtIn.note);
                  return;
                }
                const preset = profiles.data?.find((p) => p.id === e.target.value);
                if (preset) {
                  setRules(preset.rules);
                  setPresetNote(null);
                }
              }}>
                <option value="" disabled>
                  Choose…
                </option>
                <optgroup label="Built in">
                  {BUILT_IN_PRESETS.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name}
                    </option>
                  ))}
                </optgroup>
                {profiles.data && profiles.data.length > 0 && (
                  <optgroup label="Saved by you">
                    {profiles.data.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name}
                      </option>
                    ))}
                  </optgroup>
                )}
              </select>
              <span id="preset-hint" className="hint">Choose the rules this exam follows; you can still change each one below.</span>
              {presetNote && <span className="hint">{presetNote}</span>}
            </label>
          </div>
          <div className="form-grid">
            <label className="field">
              <span>Duration (minutes)</span>
              <input className="input" type="number" min={1} max={600} value={rules.durationMinutes} onChange={(e) => setRules({ ...rules, durationMinutes: Number(e.target.value) })} required />
            </label>
            <label className="field">
              <span>Extra time (minutes)</span>
              <input className="input" type="number" min={0} max={300} value={rules.extraTimeMinutes} onChange={(e) => setRules({ ...rules, extraTimeMinutes: Number(e.target.value) })} />
              <span className="hint">Compensatory time for candidates with disabilities.</span>
            </label>
          </div>
          <div className="stack-sm">
            {TOGGLES.map(([key, label, hint]) => (
              <label className="check" key={key}>
                <input type="checkbox" checked={rules[key] as boolean} onChange={(e) => setRules({ ...rules, [key]: e.target.checked })} />
                <span>
                  <strong>{label}</strong>
                  <br />
                  <span className="hint">{hint}</span>
                </span>
              </label>
            ))}
          </div>
          <div className="row">
            <input className="input" style={{ maxWidth: 280 }} value={presetName} onChange={(e) => setPresetName(e.target.value)} placeholder="Preset name, e.g. Board pattern" aria-label="Preset name" />
            <button type="button" className="btn" onClick={() => void savePreset()} disabled={!presetName.trim()}>
              Save these rules as a preset
            </button>
          </div>
        </section>

        {(error || papers.error) && (
          <p className="error-text" role="alert">
            {error ?? papers.error}
          </p>
        )}
        <div>
          <button className="btn btn-primary btn-lg" disabled={busy || !paperId}>
            {busy ? 'Creating…' : 'Create exam'}
          </button>
        </div>
      </form>
    </main>
  );
}
