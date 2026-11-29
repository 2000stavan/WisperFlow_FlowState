import { useEffect, useRef, useState, type FormEvent } from 'react';
import type { Feedback, Language, SttResult } from '@lekhak/contracts';
import { feedbackLang, type FeedbackLang } from '../exam/messages';
import { api, errorMessage } from '../lib/api';
import { splitSpokenFeedback } from '../lib/feedback';
import { SAMPLE_RATE, recordClip } from '../lib/audio/capture';
import { encodeWav } from '../lib/audio/wav';
import { earcon, speak, stopSpeaking } from '../lib/speech';

const TEXT: Record<FeedbackLang, { ask: string; thanks: (n: number | null) => string; heading: string; speak: string; listening: string; comment: string; send: string }> = {
  en: {
    heading: 'How did it go?',
    ask: 'Submitted. How was writing your exam with Lekhak? Press a number from 1, very bad, to 5, very good. To tell your teacher about a problem, press Tab to the speak button, or type it.',
    thanks: (n) => `Thank you.${n ? ` You gave ${n} out of 5.` : ''} Your teacher will see this.`,
    speak: 'Speak a comment',
    listening: 'Listening for 20 seconds…',
    comment: 'Anything that went wrong, or a complaint (optional)',
    send: 'Send to my teacher',
  },
  hi: {
    heading: 'कैसा रहा?',
    ask: 'जमा हो गया। लेखक के साथ परीक्षा लिखना कैसा रहा? 1, बहुत बुरा, से 5, बहुत अच्छा, तक कोई अंक दबाइए। कोई समस्या बतानी हो तो बोलने वाले बटन तक टैब दबाइए, या लिखिए।',
    thanks: (n) => `धन्यवाद।${n ? ` आपने 5 में से ${n} दिए।` : ''} आपके शिक्षक इसे देखेंगे।`,
    speak: 'टिप्पणी बोलिए',
    listening: '20 सेकंड तक सुन रहा हूँ…',
    comment: 'कोई समस्या या शिकायत (वैकल्पिक)',
    send: 'शिक्षक को भेजिए',
  },
  mr: {
    heading: 'कसे झाले?',
    ask: 'सबमिट झाले. लेखकसोबत परीक्षा लिहिणे कसे वाटले? 1, खूप वाईट, ते 5, खूप चांगले, यापैकी एक अंक दाबा. काही अडचण सांगायची असल्यास बोलण्याच्या बटणापर्यंत टॅब दाबा, किंवा लिहा.',
    thanks: (n) => `धन्यवाद.${n ? ` तुम्ही 5 पैकी ${n} दिले.` : ''} तुमचे शिक्षक हे पाहतील.`,
    speak: 'टिप्पणी बोला',
    listening: '20 सेकंद ऐकत आहे…',
    comment: 'काही अडचण किंवा तक्रार (ऐच्छिक)',
    send: 'शिक्षकांना पाठवा',
  },
};

const SPEECH: Record<FeedbackLang, Language> = { en: 'en-IN', hi: 'hi-IN', mr: 'mr-IN' };
/** After "Submitted": a 1-5 rating and an optional spoken or typed complaint for the teacher (survey S10). */
export function FeedbackPanel({ questionLang }: { questionLang: string }) {
  const lang = feedbackLang(questionLang);
  const t = TEXT[lang];
  const [rating, setRating] = useState<number | null>(null);
  const [comment, setComment] = useState('');
  const [state, setState] = useState<'asking' | 'listening' | 'sending' | 'sent'>('asking');
  const [error, setError] = useState<string | null>(null);
  const first = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    first.current?.focus();
    // After the exam page has said "Submitted", so the two don't talk over each other.
    const id = window.setTimeout(() => void speak(t.ask, SPEECH[lang]), 3500);
    return () => {
      window.clearTimeout(id);
      stopSpeaking();
    };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const send = async (r: number | null, c: string) => {
    if (r === null && !c.trim()) return;
    setState('sending');
    setError(null);
    try {
      const saved = await api.post<Feedback>('/api/candidate/feedback', { rating: r, comment: c.trim() });
      setState('sent');
      earcon('saved');
      void speak(t.thanks(saved.rating), SPEECH[lang]);
    } catch (err) {
      setState('asking');
      setError(errorMessage(err));
      earcon('error');
      void speak(errorMessage(err), SPEECH[lang]);
    }
  };

  useEffect(() => {
    // Keys 1-5 rate at once, so a student who can't see the buttons only needs one key press.
    const onKey = (e: KeyboardEvent) => {
      if (state !== 'asking' || (e.target instanceof HTMLElement && e.target.closest('textarea,input'))) return;
      if (/^[1-5]$/.test(e.key)) {
        e.preventDefault();
        const n = Number(e.key);
        setRating(n);
        void send(n, comment);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  const listen = async () => {
    stopSpeaking();
    setError(null);
    setState('listening');
    earcon('start');
    try {
      const pcm = await recordClip(20, () => undefined);
      earcon('command-off');
      const heard = await api.upload<SttResult>(`/api/study/stt?lang=${SPEECH[lang]}`, encodeWav(pcm, SAMPLE_RATE), 'audio/wav');
      const spoken = splitSpokenFeedback(heard.text);
      const r = spoken.rating ?? rating;
      const c = [comment, spoken.comment].filter(Boolean).join(' ');
      setRating(r);
      setComment(c);
      await send(r, c);
    } catch (err) {
      setState('asking');
      setError(errorMessage(err));
      earcon('error');
    }
  };

  const submit = (e: FormEvent) => {
    e.preventDefault();
    void send(rating, comment);
  };

  if (state === 'sent') {
    return (
      <section className="card stack-sm" aria-labelledby="feedback-heading">
        <h2 id="feedback-heading">{t.heading}</h2>
        <p role="status">{t.thanks(rating)}</p>
      </section>
    );
  }
  return (
    <section className="card stack-sm" aria-labelledby="feedback-heading">
      <h2 id="feedback-heading">{t.heading}</h2>
      <form className="stack-sm" onSubmit={submit}>
        <div className="row" role="group" aria-label="Rating, 1 very bad to 5 very good">
          {[1, 2, 3, 4, 5].map((n) => (
            <button
              key={n}
              ref={n === 1 ? first : undefined}
              type="button"
              className={`btn ${rating === n ? 'btn-primary' : ''}`}
              aria-pressed={rating === n}
              aria-label={`${n} out of 5${n === 1 ? ', very bad' : n === 5 ? ', very good' : ''}`}
              onClick={() => setRating(n)}
            >
              {n}
            </button>
          ))}
        </div>
        <label className="field">
          <span>{t.comment}</span>
          <textarea className="textarea" value={comment} maxLength={2000} onChange={(e) => setComment(e.target.value)} />
        </label>
        {error && (
          <p className="banner banner-bad" role="alert">
            {error}
          </p>
        )}
        <div className="row">
          <button type="button" className="btn" disabled={state !== 'asking'} onClick={() => void listen()}>
            {state === 'listening' ? t.listening : t.speak}
          </button>
          <button className="btn btn-primary" disabled={state !== 'asking' || (rating === null && !comment.trim())}>
            {t.send}
          </button>
        </div>
      </form>
    </section>
  );
}
