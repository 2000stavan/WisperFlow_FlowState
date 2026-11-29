import type { GuardianConsent, StudentInput } from '@lekhak/contracts';

const RELATION: Record<GuardianConsent['relationship'], string> = {
  parent: 'Parent',
  guardian: 'Legal guardian',
  school_authority: 'School (in place of the parent)',
};
const METHOD: Record<GuardianConsent['method'], string> = {
  signed_form: 'Signed form',
  in_person: 'In person, with the teacher',
  email: 'Email from the parent',
  phone: 'Phone call',
};
const COVERS: Record<GuardianConsent['covers'][number], string> = {
  answer_audio: 'Keeping the answer recordings for the teacher',
  voiceprint: 'Making a voiceprint for voice checks',
};

const today = () => new Date().toISOString().slice(0, 10);
const blank = (): GuardianConsent => ({ name: '', relationship: 'parent', method: 'signed_form', givenOn: today(), covers: ['answer_audio'], reference: '' });

export function guardianSummary(g: GuardianConsent): string {
  const covers = g.covers.map((c) => (c === 'answer_audio' ? 'answer recordings' : 'voiceprint')).join(' and ');
  return `${g.name} (${RELATION[g.relationship].toLowerCase()}), ${METHOD[g.method].toLowerCase()}, ${g.givenOn}: ${covers}`;
}

/**
 * Under 18: the parent's or guardian's consent, recorded by the teacher (audit C7). India's DPDP Act needs
 * verifiable consent of a parent for a child's data; the student's own click on the consent screen isn't enough.
 */
export function GuardianFields({
  input,
  saved,
  set,
}: {
  input: StudentInput;
  saved: GuardianConsent | null;
  set: (patch: Partial<StudentInput>) => void;
}) {
  const minor = input.minor ?? false;
  const draft = input.guardian ?? null;
  const shown = input.removeGuardian ? null : saved;
  const setDraft = (patch: Partial<GuardianConsent>) => set({ guardian: { ...(draft ?? blank()), ...patch }, removeGuardian: false });

  return (
    <fieldset className="stack-sm" style={{ border: '1px solid var(--line)', borderRadius: 8, padding: '12px 16px' }}>
      <legend>Parent or guardian consent</legend>
      <label className="row" style={{ gap: 8 }}>
        <input type="checkbox" checked={minor} onChange={(e) => set({ minor: e.target.checked })} />
        <span>This student is under 18</span>
      </label>
      {minor && shown && !draft && (
        <p className="small" role="status">
          Recorded: {guardianSummary(shown)}.{' '}
          <button type="button" className="btn btn-sm" onClick={() => setDraft({})}>
            Record new consent
          </button>{' '}
          <button type="button" className="btn btn-sm btn-ghost" onClick={() => set({ removeGuardian: true, guardian: null })}>
            Remove record
          </button>
        </p>
      )}
      {minor && !shown && !draft && (
        <p className="small banner banner-warn" role="status">
          No consent recorded. Until a parent or guardian agrees, no voiceprint is made for this student.{' '}
          <button type="button" className="btn btn-sm" onClick={() => setDraft({})}>
            Record consent
          </button>
        </p>
      )}
      {minor && draft && (
        <div className="stack-sm">
          <div className="form-grid">
            <label className="field">
              <span>Name of parent or guardian</span>
              <input className="input" value={draft.name} onChange={(e) => setDraft({ name: e.target.value })} required />
            </label>
            <label className="field">
              <span>Relationship</span>
              <select className="select" value={draft.relationship} onChange={(e) => setDraft({ relationship: e.target.value as GuardianConsent['relationship'] })}>
                {Object.entries(RELATION).map(([v, label]) => (
                  <option key={v} value={v}>
                    {label}
                  </option>
                ))}
              </select>
            </label>
            <label className="field">
              <span>How consent was given</span>
              <select className="select" value={draft.method} onChange={(e) => setDraft({ method: e.target.value as GuardianConsent['method'] })}>
                {Object.entries(METHOD).map(([v, label]) => (
                  <option key={v} value={v}>
                    {label}
                  </option>
                ))}
              </select>
            </label>
            <label className="field">
              <span>Date given</span>
              <input className="input" type="date" value={draft.givenOn} max={today()} onChange={(e) => setDraft({ givenOn: e.target.value })} required />
            </label>
          </div>
          <fieldset className="stack-sm" style={{ border: 0, padding: 0 }}>
            <legend className="small">They agreed to</legend>
            {(Object.keys(COVERS) as GuardianConsent['covers']).map((c) => (
              <label key={c} className="row" style={{ gap: 8 }}>
                <input
                  type="checkbox"
                  checked={draft.covers.includes(c)}
                  onChange={(e) => setDraft({ covers: e.target.checked ? [...new Set([...draft.covers, c])] : draft.covers.filter((x) => x !== c) })}
                />
                <span>{COVERS[c]}</span>
              </label>
            ))}
          </fieldset>
          <label className="field">
            <span>Form number or where the signed copy is kept (optional)</span>
            <input className="input" value={draft.reference} onChange={(e) => setDraft({ reference: e.target.value })} />
          </label>
          <div className="row">
            <button type="button" className="btn btn-sm btn-ghost" onClick={() => set({ guardian: null })}>
              Don&rsquo;t record now
            </button>
          </div>
        </div>
      )}
    </fieldset>
  );
}
