import { useMemo, useRef, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { LANGUAGE_NAMES, type Sentence, type SentenceOrigin, type SentenceVerdict, type SessionReview } from '@lekhak/contracts';
import { MarkingPanel } from '../../components/MarkingPanel';
import { Qr } from '../../components/Qr';
import { AnswerView } from '../../components/ui';
import { verifyLink } from '../Verify';
import { answerTime, minutesText } from '../../lib/answer-time';
import { useLoad } from './Layout';

const STATUS_TEXT: Record<SentenceVerdict['status'], string> = {
  ok: 'Matches the server copy',
  modified: 'CHANGED after it was spoken',
  not_witnessed: 'Never received by the server',
  missing: 'Removed from the submitted answer',
  unattested: 'Words NOT heard by the server',
};

/** Where each sentence came from, as the server recorded it (not as the device claims). */
const ORIGIN_TEXT: Record<SentenceOrigin, string> = {
  spoken: 'Spoken',
  voice_edit: 'Edited by voice command',
  typed: 'Typed',
  scribe: 'Written by the scribe, confirmed by the student',
};

/** Only the less common origins get a visible tag; spoken is the default. */
const ORIGIN_TAG: Partial<Record<SentenceOrigin, string>> = {
  voice_edit: 'voice edit',
  typed: 'typed',
  scribe: 'scribe',
};

const EVENT_TEXT: Record<string, string> = {
  focus_lost: 'Left the exam window',
  tab_hidden: 'Switched away from the exam',
  fullscreen_exit: 'Left full screen',
  time_up: 'Time ran out (auto-submitted)',
  formula: 'Formula',
};

/** Verification page: every sentence checked against the witness, with the student's own voice. */
export function Review() {
  const { id } = useParams();
  const { data: review, error, reload } = useLoad<SessionReview>(`/api/teacher/sessions/${id}`);
  const [playing, setPlaying] = useState<string | null>(null);
  const audio = useRef<HTMLAudioElement | null>(null);

  const verdicts = useMemo(() => new Map((review?.verify?.sentences ?? []).map((v) => [v.sentenceId, v])), [review]);

  if (error) return <main className="page"><p className="banner banner-bad">{error}</p></main>;
  if (!review) return <main className="page"><p className="muted">Loading…</p></main>;

  const play = (hash: string | null, sentenceId: string) => {
    audio.current?.pause();
    if (!hash || playing === sentenceId) {
      setPlaying(null);
      return;
    }
    const el = new Audio(`/api/teacher/sessions/${review.sessionId}/audio/${hash}`);
    el.onended = () => setPlaying(null);
    audio.current = el;
    setPlaying(sentenceId);
    void el.play().catch(() => setPlaying(null));
  };

  const decorate = (s: Sentence) => {
    const v = verdicts.get(s.id);
    const clip = v?.audioHash ? review.audio.find((a) => a.audioHash === v.audioHash) : undefined;
    const hasAudio = Boolean(clip && !clip.deletedAt);
    const tag = v?.origin ? ORIGIN_TAG[v.origin] : undefined;
    const voiceTags = [
      v?.voice?.speaker === 'check' ? 'check voice' : null,
      v?.voice?.recording === 'suspected' ? 'possible recording' : null,
      v?.voice?.secondVoice === 'suspected' ? 'second voice' : null,
    ].filter((t): t is string => Boolean(t));
    return {
      className: v?.status === 'ok' ? 'sentence-ok' : v ? 'sentence-bad' : '',
      title: [
        v ? STATUS_TEXT[v.status] : 'Not checked',
        v?.origin ? ORIGIN_TEXT[v.origin] : null,
        v?.witnessedAt ? `witnessed ${new Date(v.witnessedAt).toLocaleTimeString()}` : null,
        v?.voice?.similarity != null ? `voice similarity ${v.voice.similarity.toFixed(2)} (flag below ${review.voiceProfile.matchThreshold})` : null,
        v?.voice?.spoofScore != null ? `recording score ${v.voice.spoofScore.toFixed(2)} (flag at ${review.voiceProfile.spoofThreshold})` : null,
        v?.voice?.secondVoiceSeconds ? `another person spoke for ${v.voice.secondVoiceSeconds.toFixed(1)} s (flag at ${review.voiceProfile.secondVoiceThreshold} s)` : null,
        hasAudio ? 'click to hear the student' : null,
      ]
        .filter(Boolean)
        .join(' · '),
      onClick: hasAudio ? () => play(v!.audioHash, s.id) : undefined,
      after: (
        <>
          {tag && <span className="origin-tag">{tag}</span>}
          {voiceTags.map((t) => (
            <span key={t} className="origin-tag origin-tag-warn">
              {t}
            </span>
          ))}
          {playing === s.id && <span className="pill pill-accent">▶ playing</span>}
        </>
      ),
    };
  };

  const verify = review.verify;
  const problems = verify?.sentences.filter((s) => s.status !== 'ok') ?? [];
  const changed = problems.filter((p) => p.status !== 'unattested');
  const unheard = problems.filter((p) => p.status === 'unattested');
  const reordered = verify?.layout === 'modified';
  const voiceFlagged = verify?.sentences.filter((s) => s.voice?.speaker === 'check' || s.voice?.recording === 'suspected' || s.voice?.secondVoice === 'suspected') ?? [];
  const vp = review.voiceProfile;
  const voiceLine =
    vp.consent === 'declined'
      ? 'The student chose not to have voice checks.'
      : vp.enrolledAt
        ? `Voiceprint made ${new Date(vp.enrolledAt).toLocaleString()} from ${vp.enrolSeconds ?? '?'} s of speech${vp.enrolSpoofScore != null && vp.enrolSpoofScore >= vp.spoofThreshold ? ' (the enrolment itself sounded like a recording)' : ''}.`
        : 'No voiceprint: voice checks were not set up for this student, so only recordings are checked.';
  const origins = (['spoken', 'voice_edit', 'typed'] as const)
    .map((o) => [o, verify?.sentences.filter((s) => s.origin === o && s.status !== 'missing').length ?? 0] as const)
    .filter(([, n]) => n > 0);
  const events = review.records.filter((r) => r.entry.op === 'event');

  return (
    <main className="page stack">
      <header className="page-header no-print">
        <div>
          <p className="small">
            <Link to={`/teacher/exams/${review.exam.id}`}>← {review.exam.title}</Link>
          </p>
          <h1>
            {review.student.name} <span className="muted">· Roll {review.student.rollNumber}</span>
          </h1>
          <p>
            Started {new Date(review.startedAt).toLocaleString()} ·{' '}
            {review.submittedAt ? `submitted ${new Date(review.submittedAt).toLocaleString()}` : 'not submitted yet'}
          </p>
        </div>
        <div className="row">
          <button className="btn" onClick={() => void reload()}>
            Re-check
          </button>
          <button className="btn" onClick={() => window.print()} disabled={!review.document}>
            Answer sheet (PDF)
          </button>
          {review.document && (
            <a className="btn" href={`/api/teacher/sessions/${review.sessionId}/braille`} download>
              Braille (BRF)
            </a>
          )}
        </div>
      </header>

      {!review.document ? (
        <p className="banner">Nothing saved yet.</p>
      ) : verify?.ok ? (
        <div className="banner banner-ok" role="status">
          <strong>Verified.</strong> All {verify.sentences.length} sentences match what the server witnessed, and every spoken word is in a transcript the
          server made itself.
          {review.audio.some((a) => !a.deletedAt) && ' Click any spoken sentence to hear it.'}
        </div>
      ) : (
        <div className="banner banner-bad" role="alert">
          <strong>
            {changed.length || reordered ? 'Does not match the server copy.' : 'Has words the server never heard.'}
          </strong>{' '}
          {reordered &&
            'The order of sentences or paragraphs is not the order the server witnessed: sentences were moved after they were written, outside the exam. '}
          {changed.length > 0 &&
            `${changed.length} ${changed.length === 1 ? 'sentence differs' : 'sentences differ'} from what was witnessed${verify?.chainDivergesAt != null ? `; the device’s log differs from entry ${verify.chainDivergesAt}` : ''}. `}
          {unheard.length > 0 &&
            `${unheard.length} ${unheard.length === 1 ? 'sentence has' : 'sentences have'} words that are not in anything the server transcribed from the student's audio${unheard.some((u) => u.origin === 'typed') ? ' (or were typed where typing is not allowed)' : ''}. `}
          {problems.length > 0 && 'Highlighted in red below.'}
          {!verify?.serverChainIntact && ' The server log itself failed its check.'}
        </div>
      )}
      {review.document && verify?.layout === 'unchecked' && (
        <p className="small muted no-print">
          Sentence order was not witnessed for this answer (it was written before order checks existed), so only each sentence's words are checked.
        </p>
      )}

      {voiceFlagged.length > 0 && (
        <div className="banner banner-warn no-print" role="status">
          <strong>Voice warnings on {voiceFlagged.length} {voiceFlagged.length === 1 ? 'sentence' : 'sentences'}.</strong> Listen to them before
          deciding anything: a warning is a reason to check, not proof. It never changes the verification above.
        </div>
      )}
      <p className="small muted no-print">Voice checks: {voiceLine}</p>
      {review.audio.some((a) => a.deletedAt) && (
        <p className="small muted no-print">
          Recordings deleted {new Date(review.audio.find((a) => a.deletedAt)!.deletedAt!).toLocaleDateString()} under this exam's audio
          retention setting. Verification doesn't need them: it uses the witness log and the server's transcripts.
        </p>
      )}
      {(review.submittedBy === 'server' || review.timerLog.length > 0) && (
        <p className="small muted no-print">
          {review.submittedBy === 'server' && 'Submitted by the server when time ran out (the last saved answer). '}
          {review.timerLog.length > 0 &&
            `Invigilator: ${review.timerLog
              .map((e) => `${e.action === 'extend' ? `+${e.minutes} min` : e.action === 'pause' ? 'paused' : 'resumed'} at ${new Date(e.at).toLocaleTimeString()}`)
              .join(', ')}.`}
        </p>
      )}
      {review.sealed && (
        <p className="small no-print">
          Signed answer sheet: the printed copy carries a QR code anyone can check.{' '}
          <a href={verifyLink(review.sealed.payload)} target="_blank" rel="noreferrer">
            Check it now
          </a>
        </p>
      )}

      {origins.length > 0 && (
        <p className="small muted no-print" aria-label="Where the sentences came from">
          {origins.map(([o, n]) => `${n} ${ORIGIN_TEXT[o].toLowerCase()}`).join(' · ')}
        </p>
      )}

      {review.document &&
        review.paper.questions.map((q) => {
          const answer = review.document!.answers.find((a) => a.number === q.number);
          return (
            <section className="card stack-sm" key={q.id}>
              <div className="spread">
                <span className="pill pill-accent">
                  Question {q.number} · {q.marks} {q.marks === 1 ? 'mark' : 'marks'} · {LANGUAGE_NAMES[q.lang]}
                </span>
              </div>
              <h2 lang={q.lang}>{q.text}</h2>
              <div className="answer" style={{ fontSize: '1.15rem' }}>
                {answer ? <AnswerView answer={answer} lang={q.lang} decorate={decorate} /> : <p className="muted">No answer.</p>}
              </div>
            </section>
          );
        })}

      {problems.some((p) => p.status === 'missing') && (
        <section className="card">
          <h2>Removed sentences</h2>
          <p className="muted">These were witnessed during the exam but are not in the submitted answer: {problems.filter((p) => p.status === 'missing').map((p) => p.sentenceId).join(', ')}.</p>
        </section>
      )}

      <TimePanel review={review} />

      {review.feedback && (
        <section className="card stack-sm no-print" aria-labelledby="feedback-heading">
          <h2 id="feedback-heading">Student&rsquo;s feedback</h2>
          <p>
            {review.feedback.rating ? (
              <span className={`pill ${review.feedback.rating <= 2 ? 'pill-bad' : review.feedback.rating === 3 ? 'pill-warn' : 'pill-ok'}`}>
                Rated {review.feedback.rating} out of 5
              </span>
            ) : (
              <span className="muted">No rating</span>
            )}{' '}
            <span className="small muted">sent {new Date(review.feedback.at).toLocaleString()}, after submitting</span>
          </p>
          {review.feedback.comment && <blockquote className="banner">{review.feedback.comment}</blockquote>}
        </section>
      )}

      <MarkingPanel review={review} onSaved={() => void reload()} />

      <section className="card stack no-print">
        <div className="spread">
          <h2>Integrity log</h2>
          <span className="muted small">
            {review.records.length} entries, each timestamped by the server · {events.length} screen events
          </span>
        </div>
        <div className="table-wrap" style={{ maxHeight: 420, overflowY: 'auto' }}>
          <table className="table">
            <thead>
              <tr>
                <th scope="col">#</th>
                <th scope="col">Received</th>
                <th scope="col">Change</th>
                <th scope="col">Sentence</th>
                <th scope="col">Source</th>
                <th scope="col">Fingerprint</th>
              </tr>
            </thead>
            <tbody>
              {review.records.map((r) => (
                <tr key={r.entry.seq}>
                  <td className="mono">{r.entry.seq}</td>
                  <td className="small">{new Date(r.receipt.receivedAt).toLocaleTimeString()}</td>
                  <td>
                    {r.entry.op === 'event' ? (
                      <span className="pill pill-warn">{EVENT_TEXT[r.entry.detail ?? ''] ?? r.entry.detail}</span>
                    ) : (
                      r.entry.op.replace('_', ' ')
                    )}
                  </td>
                  <td className="mono small">{r.entry.sentenceId ?? ''}</td>
                  <td className="small">
                    {r.entry.source}
                    {r.entry.transcriptId && <span className="muted" title="Backed by the server's own transcript of the audio"> · heard</span>}
                  </td>
                  <td className="mono small muted">{r.entry.entryHash.slice(0, 12)}…</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {review.document && (
        <article className="print-only sheet">
          <h1>{review.exam.title}</h1>
          <p>
            {review.student.name} · Roll {review.student.rollNumber}
            <br />
            Submitted {review.submittedAt ? new Date(review.submittedAt).toLocaleString() : '—'}
          </p>
          {review.paper.questions.map((q) => {
            const answer = review.document!.answers.find((a) => a.number === q.number);
            return (
              <section key={q.id}>
                <h2 lang={q.lang}>
                  Q{q.number}. {q.text} ({q.marks})
                </h2>
                {answer && <AnswerView answer={answer} lang={q.lang} />}
              </section>
            );
          })}
          {review.sealed && (
            <div className="sheet-seal">
              <Qr text={verifyLink(review.sealed.payload)} size={180} label="Signed answer-sheet code" />
              <p className="small">
                Signed by the Lekhak server (key {review.sealed.seal.keyId}). Scan to check this sheet: exam, roll number, time and word counts,
                {' '}{review.sealed.seal.words.reduce((a, b) => a + b, 0)} words in all.
              </p>
            </div>
          )}
          <footer>
            Session {review.sessionId} · {review.records.length} entries witnessed by the server · verification:{' '}
            {verify?.ok ? 'all sentences match' : 'MISMATCH'} (checked {verify ? new Date(verify.checkedAt).toLocaleString() : '—'}).
          </footer>
        </article>
      )}
    </main>
  );
}

/** Time and edits per question from the witness log (audit C3): was the extra time enough? */
function TimePanel({ review }: { review: SessionReview }) {
  const time = useMemo(
    () =>
      answerTime(
        review.records.map((r) => ({ seq: r.entry.seq, op: r.entry.op, sentenceId: r.entry.sentenceId, receivedAt: r.receipt.receivedAt })),
        review.paper.questions.map((q) => q.number),
      ),
    [review],
  );
  if (!time.startedAt || !time.lastAt) return null;
  const { durationMinutes, extraTimeMinutes } = review.exam.rules;
  const extended = review.timerLog.filter((e) => e.action === 'extend').reduce((n, e) => n + (e.minutes ?? 0), 0);
  const allowed = durationMinutes + extraTimeMinutes + extended;
  const used = Math.round(time.usedMs / 60_000);
  return (
    <section className="card stack-sm no-print" aria-labelledby="time-heading">
      <h2 id="time-heading">Time per question</h2>
      <p className="small">
        Worked for {used >= 1 ? `about ${used}` : 'under 1'} of {allowed} minutes
        {extraTimeMinutes + extended > 0 && ` (${durationMinutes} + ${extraTimeMinutes + extended} extra)`}
        {used >= allowed - 2 ? ': used nearly all the time, so more extra time may be needed.' : '.'}
      </p>
      <table className="table">
        <caption className="small muted">
          From the server&rsquo;s timestamps on each change. Pauses longer than 3 minutes count as 3, so these are estimates.
        </caption>
        <thead>
          <tr>
            <th scope="col">Question</th>
            <th scope="col">Changes</th>
            <th scope="col">Time spent</th>
            <th scope="col">First and last change</th>
          </tr>
        </thead>
        <tbody>
          {time.questions.map((q) => (
            <tr key={q.number}>
              <th scope="row">{q.number}</th>
              <td>{q.edits}</td>
              <td>{minutesText(q.ms)}</td>
              <td className="small">
                {q.firstAt ? `${new Date(q.firstAt).toLocaleTimeString()} – ${new Date(q.lastAt!).toLocaleTimeString()}` : 'Not answered'}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  );
}
