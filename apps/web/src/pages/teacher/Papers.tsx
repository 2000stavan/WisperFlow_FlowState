import { Link, useLocation, useNavigate } from 'react-router-dom';
import { LANGUAGE_NAMES, type Paper } from '@lekhak/contracts';
import { useLoad } from './Layout';

export function Papers() {
  const { data: papers, error } = useLoad<Paper[]>('/api/teacher/papers');
  const navigate = useNavigate();
  const saved = (useLocation().state as { saved?: string; questions?: number; noVocabulary?: number } | null) ?? null;
  return (
    <main className="page stack">
      <header className="page-header">
        <div>
          <h1>Question papers</h1>
          <p>Type questions in, or scan a printed paper and let AI read it.</p>
        </div>
        <Link className="btn btn-primary" to="/teacher/papers/new">
          New paper
        </Link>
      </header>
      {saved?.saved && (
        <p className="banner banner-ok" role="status">
          Saved “{saved.saved}”{saved.questions ? ` with ${saved.questions} ${saved.questions === 1 ? 'question' : 'questions'}` : ''}.
          {saved.noVocabulary
            ? ` The AI couldn’t add subject vocabulary to ${saved.noVocabulary} ${saved.noVocabulary === 1 ? 'question' : 'questions'}: open the paper and press “Regenerate vocabulary with AI”.`
            : ''}
        </p>
      )}
      <section className="card">
        {error && (
          <p className="error-text" role="alert">
            {error}
          </p>
        )}
        {!papers && !error && (
          <p className="empty" role="status">
            Loading…
          </p>
        )}
        {papers?.length ? (
          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr>
                  <th scope="col">Paper</th>
                  <th scope="col">Questions</th>
                  <th scope="col">Marks</th>
                  <th scope="col">Languages</th>
                  <th scope="col">Updated</th>
                </tr>
              </thead>
              <tbody>
                {papers.map((p) => (
                  <tr key={p.id} className="clickable" onClick={() => navigate(`/teacher/papers/${p.id}`)}>
                    <td>
                      <Link to={`/teacher/papers/${p.id}`} onClick={(e) => e.stopPropagation()}>
                        <strong>{p.title}</strong>
                      </Link>
                      <div className="small muted">{p.subject}</div>
                    </td>
                    <td>{p.questions.length}</td>
                    <td>{p.questions.reduce((n, q) => n + q.marks, 0)}</td>
                    <td className="small">{[...new Set(p.questions.map((q) => LANGUAGE_NAMES[q.lang]))].join(', ')}</td>
                    <td className="small muted">{new Date(p.updatedAt).toLocaleDateString()}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          papers && <p className="empty">No papers yet. Use “New paper” to type one or scan it.</p>
        )}
      </section>
    </main>
  );
}
