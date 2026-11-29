import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Brand, useTitle } from '../components/ui';
import { DisplayControls } from '../lib/prefs';
import { requestLetter, type LetterFields, type LetterLang, type Need } from '../lib/rights-letter';

/**
 * "Your rights" (survey S5): what a student can ask for in a written exam, from the Government of India guidelines
 * we have read in the original, with links. Each claim names its document; nothing is stated as law that isn't in one.
 * Checked on 29 Nov 2026.
 */

const SOURCES = {
  om2022: {
    label: 'DEPwD Office Memorandum F. No. 29-6/2019-DD-III, 10 Aug 2022 (as circulated by AICTE)',
    url: 'https://aicte.gov.in/sites/default/files/Guidelines%20for%20conducting%20written%20examination%20for%20persons%20with%20specified%20disabilities%20covered%20under%20the%20definition%20of%20section.pdf',
  },
  om2025: {
    label: 'DEPwD Office Memorandum F. No. P-13013/75/2023-Policy-DD-III, 1 Aug 2025',
    url: 'https://cdnbbsr.s3waas.gov.in/s3e58aea67b01fa747687f038dfde066f6/uploads/2025/08/20250804901462826.pdf',
  },
  abeyance: {
    label: 'DEPwD Office Memorandum, 30 Dec 2025 (the 2025 guidelines put on hold until 31 Mar 2026)',
    url: 'https://cdnbbsr.s3waas.gov.in/s3e58aea67b01fa747687f038dfde066f6/uploads/2025/12/202512301867638131.pdf',
  },
  depwd: { label: 'DEPwD guidelines page (all versions, including the 2018 guidelines)', url: 'https://depwd.gov.in/guidelines-2/' },
} as const;

function Source({ id }: { id: keyof typeof SOURCES }) {
  return (
    <a href={SOURCES[id].url} target="_blank" rel="noreferrer">
      {SOURCES[id].label}
    </a>
  );
}

const NEED_LABELS: Record<Need, string> = {
  time: 'Extra (compensatory) time',
  scribe: 'A scribe from the exam body',
  own_scribe: 'My own scribe',
  computer: 'A computer with assistive software (screen reader, Lekhak)',
  ground_floor: 'A ground-floor or accessible room',
};
const LANGS: Record<LetterLang, string> = { en: 'English', hi: 'हिन्दी (Hindi)', mr: 'मराठी (Marathi)' };

export function RightsPage() {
  useTitle('Your rights in exams');
  const [lang, setLang] = useState<LetterLang>('en');
  const [fields, setFields] = useState<LetterFields>({
    name: '',
    roll: '',
    exam: '',
    to: '',
    disability: '',
    needs: ['time', 'computer'],
    date: new Date().toLocaleDateString('en-IN'),
  });
  const set = (patch: Partial<LetterFields>) => setFields({ ...fields, ...patch });
  const letter = requestLetter(lang, fields);

  return (
    <div className="public">
      <header className="public-top no-print">
        <Brand />
        <DisplayControls />
      </header>
      <main className="public-main stack" style={{ maxWidth: 820, margin: '0 auto' }}>
        <div className="no-print stack">
          <h1>Your rights in written exams</h1>
          <p>
            If a disability makes writing hard, you can ask for help in exams: extra time, a scribe, or a computer with software such as a
            screen reader or Lekhak. This page sums up the Government of India guidelines and how to ask.{' '}
            <strong>Your exam&rsquo;s own notice and your board&rsquo;s current circular decide the details: always check them.</strong>
          </p>

          <section className="card stack-sm" aria-labelledby="school-heading">
            <h2 id="school-heading">School, college and university exams</h2>
            <ul>
              <li>
                The 2025 guidelines for competitive exams say they do <em>not</em> apply to regular school (board), college or university exams; the
                guidelines of 29 Aug 2018 stay valid for those (<Source id="om2025" />, para 2).
              </li>
              <li>
                If your disability is under 40% and you have difficulty writing, the 2022 guidelines give you a scribe and/or compensatory time,
                with a certificate. They apply to exams by central recruitment agencies and academic institutions; states may adopt them or issue
                similar ones (<Source id="om2022" />, paras (b) and (k)).
              </li>
              <li>
                If your disability is 40% or more, the 2018 guidelines apply. Read them on the <Source id="depwd" />.
              </li>
              <li>State boards (for example Maharashtra) and CBSE issue their own circulars. Check your board&rsquo;s current one.</li>
            </ul>
          </section>

          <section className="card stack-sm" aria-labelledby="competitive-heading">
            <h2 id="competitive-heading">Competitive and entrance exams</h2>
            <ul>
              <li>
                New guidelines of 1 Aug 2025 cover competitive exams for jobs and for admission to professional or technical courses (
                <Source id="om2025" />, para 2).
              </li>
              <li>
                They ask exam bodies to encourage writing independently with technology, such as software-enabled laptops, screen readers like
                NVDA or JAWS, and voice recognition, and to provide those computers (para 5.A and its note).
              </li>
              <li>Compensatory time is per hour of the exam, whether or not you use a scribe, and pro rata for a shorter exam (para 6).</li>
              <li>
                <strong>But they were put on hold:</strong> competitive exams notified up to 31 Mar 2026 follow the 2018 and 2022 guidelines instead (
                <Source id="abeyance" />, para 3). We couldn&rsquo;t confirm what applies after that date: check the exam notification.
              </li>
            </ul>
          </section>

          <section className="card stack-sm" aria-labelledby="what-heading">
            <h2 id="what-heading">What you can ask for (2022 guidelines)</h2>
            <p className="small muted">
              From <Source id="om2022" />. These are for disability under 40% with difficulty writing; other guidelines may differ.
            </p>
            <ul>
              <li>
                <strong>Extra time:</strong> not less than 20 minutes per hour of the exam if you are eligible for a scribe; pro rata for an exam
                under an hour; at least 5 minutes, in multiples of 5 (para (h)).
              </li>
              <li>
                <strong>A scribe:</strong> your own, or one from the exam body. Your own scribe must be one step below your qualification; a scribe
                from the exam body is matriculate or above, and you may meet them two days before (paras (d), (e)).
              </li>
              <li>
                <strong>Different scribes for different papers</strong>, especially languages, but one per subject; a change in an emergency (para
                (f)).
              </li>
              <li>
                <strong>Aids and assistive devices</strong> named in your certificate (para (g)), and a ground-floor, accessible exam room where
                possible (para (j)).
              </li>
            </ul>
          </section>

          <section className="card stack-sm" aria-labelledby="how-heading">
            <h2 id="how-heading">How to ask</h2>
            <ol>
              <li>
                Get a certificate that you have difficulty writing, from the medical board of a government health institution, on the form in the
                guidelines. Under the 2022 guidelines it is valid for up to six months (para (b), (c) and Appendix I).
              </li>
              <li>Tick your needs on the exam&rsquo;s application form. Exam bodies are asked to have a place for them (para (i)).</li>
              <li>Write to the exam body or your school head early, with the letter below and your certificate. Keep a copy.</li>
              <li>If the answer is no, ask for it in writing, and ask your teacher or a disability organisation for help.</li>
            </ol>
          </section>
        </div>

        <section className="card stack" aria-labelledby="letter-heading">
          <h2 id="letter-heading" className="no-print">
            Request letter
          </h2>
          <div className="no-print stack-sm">
            <div className="form-grid">
              <label className="field">
                <span>Language</span>
                <select className="select" value={lang} onChange={(e) => setLang(e.target.value as LetterLang)}>
                  {Object.entries(LANGS).map(([v, label]) => (
                    <option key={v} value={v}>
                      {label}
                    </option>
                  ))}
                </select>
              </label>
              <label className="field">
                <span>Your name</span>
                <input className="input" value={fields.name} onChange={(e) => set({ name: e.target.value })} />
              </label>
              <label className="field">
                <span>Roll or application number</span>
                <input className="input" value={fields.roll} onChange={(e) => set({ roll: e.target.value })} />
              </label>
              <label className="field">
                <span>Exam</span>
                <input className="input" value={fields.exam} onChange={(e) => set({ exam: e.target.value })} placeholder="e.g. SSC Board, March 2027" />
              </label>
              <label className="field">
                <span>To (school head or exam body)</span>
                <input className="input" value={fields.to} onChange={(e) => set({ to: e.target.value })} />
              </label>
              <label className="field">
                <span>Your disability or condition</span>
                <input className="input" value={fields.disability} onChange={(e) => set({ disability: e.target.value })} placeholder="e.g. blindness" />
              </label>
            </div>
            <fieldset className="stack-sm" style={{ border: 0, padding: 0 }}>
              <legend>What you need</legend>
              {(Object.keys(NEED_LABELS) as Need[]).map((n) => (
                <label key={n} className="row" style={{ gap: 8 }}>
                  <input
                    type="checkbox"
                    checked={fields.needs.includes(n)}
                    onChange={(e) => set({ needs: e.target.checked ? [...fields.needs, n] : fields.needs.filter((x) => x !== n) })}
                  />
                  <span>{NEED_LABELS[n]}</span>
                </label>
              ))}
            </fieldset>
            <div className="row">
              <button type="button" className="btn btn-primary" onClick={() => window.print()}>
                Print the letter
              </button>
            </div>
          </div>
          <article className="letter" lang={lang === 'en' ? 'en-IN' : `${lang}-IN`} aria-label="Letter preview" style={{ whiteSpace: 'pre-line' }}>
            {letter.map((p, i) => (
              <p key={i}>{p}</p>
            ))}
          </article>
        </section>

        <section className="no-print small muted stack-sm" aria-labelledby="sources-heading">
          <h2 id="sources-heading">Sources</h2>
          <ul>
            {(Object.keys(SOURCES) as (keyof typeof SOURCES)[]).map((id) => (
              <li key={id}>
                <Source id={id} />
              </li>
            ))}
          </ul>
          <p>
            Checked on 29 Nov 2026. This is a summary to help you ask, not legal advice. <Link to="/">Back to Lekhak</Link>
          </p>
        </section>
      </main>
    </div>
  );
}
