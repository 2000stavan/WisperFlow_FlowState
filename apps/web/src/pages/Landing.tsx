import { Link } from 'react-router-dom';
import { Brand, useTitle } from '../components/ui';
import { BrailleIcon, LanguagesIcon, ShieldIcon } from '../components/icons';
import { DisplayControls } from '../lib/prefs';

export function Landing() {
  useTitle('Voice scribe for exams');
  return (
    <div className="public">
      <header className="public-top">
        <Brand />
        <DisplayControls />
      </header>
      <main className="public-main">
        <section className="hero">
          <span className="eyebrow">Voice scribe for exams · English, हिन्दी, मराठी</span>
          <h1>
            Every word, <em>yours.</em>
          </h1>
          <p>
            Lekhak lets students who can’t use a pen write their own exam answers by voice, without a human scribe, and proves every word is
            theirs.
          </p>
          <div className="row hero-actions">
            <Link to="/join" className="btn btn-primary btn-lg">
              Join an exam
            </Link>
            <Link to="/teacher" className="btn btn-lg">
              I’m a teacher
            </Link>
          </div>
        </section>

        <ul className="facts" aria-label="Why Lekhak">
          <li>
            <ShieldIcon />
            <span>
              <strong>Every word is witnessed</strong>
              The server records what it heard, so nobody can add words the student didn’t say.
            </span>
          </li>
          <li>
            <LanguagesIcon />
            <span>
              <strong>Speaks the student’s language</strong>
              Answers, commands and feedback in English, Hindi and Marathi.
            </span>
          </li>
          <li>
            <BrailleIcon />
            <span>
              <strong>Made for blind students</strong>
              Everything by voice and keyboard, works with NVDA, answer sheets in Braille.
            </span>
          </li>
        </ul>

        <h2 className="section-title">For exams</h2>
        <div className="choices">
          <Link to="/join" className="choice choice-primary">
            <span className="kicker">Students</span>
            <h2>Join an exam</h2>
            <p>Enter the code from your teacher and your roll number. Everything works by voice.</p>
          </Link>
          <Link to="/teacher" className="choice">
            <span className="kicker">Teachers</span>
            <h2>Run exams</h2>
            <p>Add your class, set papers (or scan them), open exams, watch live and verify every answer.</p>
          </Link>
          <Link to="/rights" className="choice">
            <span className="kicker">Students and parents</span>
            <h2>Your rights in exams</h2>
            <p>Extra time, a scribe or a computer: what the guidelines say, how to ask, and a letter to print.</p>
          </Link>
        </div>

        <h2 className="section-title">For learning, outside exams</h2>
        <p className="section-note">
          Two different things: a lesson is your teacher’s notes, read aloud to you. Study mode is for writing your own
          notes.
        </p>
        <div className="choices">
          <Link to="/lesson" className="choice">
            <span className="kicker">Listen · from your teacher</span>
            <h2>Listen to a lesson</h2>
            <p>
              Your teacher gives you a lesson code. Lekhak reads the lesson to you, in your language, and answers your
              questions about it.
            </p>
          </Link>
          <Link to="/study" className="choice">
            <span className="kicker">Write · your own notes</span>
            <h2>Study mode</h2>
            <p>
              No code needed. Dictate your own notes and homework, tidy them with AI, and keep them on this device.
            </p>
          </Link>
        </div>

        <h2 className="section-title">How an exam works</h2>
        <ol className="steps">
          <li>
            <strong>Join</strong>
            <span>The student enters the exam code and roll number, checks the microphone, and presses Start.</span>
          </li>
          <li>
            <strong>Speak</strong>
            <span>They dictate their answer and edit it by voice: hold Space and say “delete that”, “replace…”, “read my answer”.</span>
          </li>
          <li>
            <strong>Verify</strong>
            <span>The teacher sees each sentence checked against what the server heard, and a signed answer sheet anyone can check.</span>
          </li>
        </ol>

        <footer className="site-foot spread">
          <span>Lekhak · लेखक — a voice scribe for exams.</span>
          <span>
            <Link to="/verify">Check an answer sheet</Link> · <Link to="/rights">Your rights</Link>
          </span>
        </footer>
      </main>
    </div>
  );
}
