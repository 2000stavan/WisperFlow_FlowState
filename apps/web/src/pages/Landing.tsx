import { Link } from 'react-router-dom';
import { Brand, useTitle } from '../components/ui';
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
          <h1>Every word, yours.</h1>
          <p>
            Lekhak lets students who can’t use a pen write their own exam answers by voice, without a human scribe, and proves every
            word is theirs.
          </p>
        </section>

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
          <Link to="/study" className="choice">
            <span className="kicker">Anyone</span>
            <h2>Study mode</h2>
            <p>Dictate notes and homework, tidy them with AI, and save them on this device. Not for exams.</p>
          </Link>
        </div>
      </main>
    </div>
  );
}
