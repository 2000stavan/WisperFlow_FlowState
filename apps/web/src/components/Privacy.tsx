import { useState } from 'react';
import type { DeletionRecord, Exam } from '@lekhak/contracts';
import { api, errorMessage } from '../lib/api';

const CHOICES: { label: string; days: number | null }[] = [
  { label: 'Keep until I delete the exam', days: null },
  { label: 'Delete when the exam is closed', days: 0 },
  { label: '7 days after closing', days: 7 },
  { label: '30 days after closing', days: 30 },
  { label: '90 days after closing', days: 90 },
  { label: '1 year after closing', days: 365 },
];

/** Audio retention for one exam (TASKS 8.1). Verification never needs the audio, so deleting it is safe. */
export function RetentionSetting({ exam, onChange }: { exam: Exam; onChange: (exam: Exam) => void }) {
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const known = CHOICES.some((c) => c.days === exam.audioRetentionDays);
  const choices = known ? CHOICES : [...CHOICES, { label: `${exam.audioRetentionDays} days after closing`, days: exam.audioRetentionDays }];

  const save = async (value: string) => {
    setSaving(true);
    setError(null);
    try {
      const days = value === 'keep' ? null : Number(value);
      onChange(await api.put<Exam>(`/api/teacher/exams/${exam.id}/retention`, { audioRetentionDays: days }));
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setSaving(false);
    }
  };

  const due =
    exam.audioRetentionDays !== null && exam.closedAt
      ? new Date(Date.parse(exam.closedAt) + exam.audioRetentionDays * 86_400_000)
      : null;

  return (
    <section className="card stack-sm">
      <h2>Recordings</h2>
      <label className="field">
        <span>Keep the students' audio</span>
        <select
          className="input"
          value={exam.audioRetentionDays === null ? 'keep' : String(exam.audioRetentionDays)}
          disabled={saving}
          onChange={(e) => void save(e.target.value)}
        >
          {choices.map((c) => (
            <option key={c.label} value={c.days === null ? 'keep' : String(c.days)}>
              {c.label}
            </option>
          ))}
        </select>
      </label>
      <p className="hint">
        {exam.audioRetentionDays === null
          ? 'Recordings are kept so you can listen to any sentence on the review page.'
          : due
            ? `Recordings will be deleted on or after ${due.toLocaleString()}. Answers, transcripts and verification stay.`
            : 'The countdown starts when you close the exam. Answers, transcripts and verification stay.'}
      </p>
      {error && (
        <p className="error-text" role="alert">
          {error}
        </p>
      )}
    </section>
  );
}

function size(bytes: number): string {
  return bytes >= 1_048_576 ? `${(bytes / 1_048_576).toFixed(1)} MB` : `${Math.max(1, Math.round(bytes / 1024))} KB`;
}

/** Every deletion of student data, for the teacher (TASKS 8.1, 8.6). */
export function DeletionLog({ records }: { records: DeletionRecord[] }) {
  if (!records.length) return null;
  return (
    <section className="card stack">
      <h2>Deleted data</h2>
      <div className="table-wrap">
        <table className="table">
          <thead>
            <tr>
              <th scope="col">When</th>
              <th scope="col">What</th>
              <th scope="col">Why</th>
            </tr>
          </thead>
          <tbody>
            {records.map((r) => (
              <tr key={r.id}>
                <td className="small">{new Date(r.at).toLocaleString()}</td>
                <td>
                  {r.what === 'audio'
                    ? `${r.items} recording${r.items === 1 ? '' : 's'} (${size(r.bytes)}) from “${r.examTitle ?? 'an exam'}”`
                    : r.what === 'exam'
                      ? `The exam “${r.examTitle ?? 'untitled'}” with ${r.items} candidate record${r.items === 1 ? '' : 's'} (${size(r.bytes)} of audio)`
                      : `${r.student ?? 'A student'} and their ${r.items} exam record${r.items === 1 ? '' : 's'}`}
                </td>
                <td className="small">{r.reason === 'retention' ? 'Audio retention setting' : 'Deleted on request'}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}
