import { useCallback, useEffect, useRef, useState } from 'react';
import { NavLink, Navigate, Outlet, useLocation, useNavigate, useOutletContext } from 'react-router-dom';
import type { Teacher } from '@lekhak/contracts';
import { BookIcon, BoxIcon, ExamIcon, GuideIcon, HomeIcon, PaperIcon, UsersIcon } from '../../components/icons';
import { Brand } from '../../components/ui';
import { ApiError, api, errorMessage } from '../../lib/api';
import { DisplayControls } from '../../lib/prefs';

export function useTeacher(): Teacher {
  return useOutletContext<Teacher>();
}

/** Loads JSON from the API, with a reload function and error state. */
export function useLoad<T>(path: string | null): { data: T | undefined; error: string | null; reload: () => Promise<void>; setData: (d: T) => void } {
  const [data, setData] = useState<T>();
  const [error, setError] = useState<string | null>(null);
  const reload = useCallback(async () => {
    if (!path) return;
    try {
      setData(await api.get<T>(path));
      setError(null);
    } catch (err) {
      setError(errorMessage(err));
    }
  }, [path]);
  useEffect(() => {
    void reload();
  }, [reload]);
  return { data, error, reload, setData };
}

const PAGE_TITLES: Array<[RegExp, string]> = [
  [/^\/teacher\/?$/, 'Overview'],
  [/^\/teacher\/students/, 'Students'],
  [/^\/teacher\/papers\/new/, 'New question paper'],
  [/^\/teacher\/papers\/./, 'Edit paper'],
  [/^\/teacher\/papers/, 'Question papers'],
  [/^\/teacher\/lessons/, 'Lessons'],
  [/^\/teacher\/exams\/new/, 'New exam'],
  [/^\/teacher\/exams\/./, 'Live view'],
  [/^\/teacher\/exams/, 'Exams'],
  [/^\/teacher\/sessions/, 'Answer review'],
];

export function TeacherLayout() {
  const navigate = useNavigate();
  const [teacher, setTeacher] = useState<Teacher | null>(null);
  const [signedOut, setSignedOut] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const location = useLocation();
  const content = useRef<HTMLDivElement>(null);
  const firstPage = useRef(true);

  useEffect(() => {
    const title = PAGE_TITLES.find(([path]) => path.test(location.pathname))?.[1] ?? 'Teacher';
    document.title = `${title} · Lekhak`;
  }, [location.pathname]);

  useEffect(() => {
    // A screen reader hears nothing when a link changes the page in place (audit C8): move focus to the new
    // page's heading, which also says where you are. Not on the first load, where the browser does it.
    if (firstPage.current) {
      firstPage.current = false;
      return;
    }
    const id = window.setTimeout(() => {
      const heading = content.current?.querySelector<HTMLElement>('h1');
      if (!heading) return;
      heading.tabIndex = -1;
      heading.focus();
    }, 50);
    return () => window.clearTimeout(id);
  }, [location.pathname]);

  useEffect(() => {
    api
      .get<Teacher>('/api/auth/me')
      .then(setTeacher)
      .catch((err) => {
        if (err instanceof ApiError && err.status === 401) setSignedOut(true);
        else setLoadError(errorMessage(err));
      });
  }, []);

  if (signedOut) return <Navigate to="/teacher/sign-in" replace />;
  if (!teacher && loadError) {
    return (
      <main className="page stack">
        <p className="banner banner-bad" role="alert">
          {loadError}
        </p>
        <div>
          <button className="btn btn-primary" onClick={() => window.location.reload()}>
            Try again
          </button>
        </div>
      </main>
    );
  }
  if (!teacher) return <p className="banner" role="status" style={{ margin: 24 }}>Loading…</p>;

  const signOut = async () => {
    await api.post('/api/auth/logout').catch(() => undefined);
    // Back to the home page, not the sign-in form: the teacher is done, and the next person may be a student.
    navigate('/', { replace: true });
  };

  return (
    <div className="shell">
      <a className="skip-link" href="#content">
        Skip to main content
      </a>
      <aside className="sidebar no-print">
        <div className="sidebar-head">
          <Brand to="/teacher" />
          <button className="btn btn-sm btn-ghost mobile-only" onClick={() => void signOut()}>
            Sign out
          </button>
        </div>
        <nav className="nav" aria-label="Teacher">
          <span className="nav-label" aria-hidden="true">
            Teach
          </span>
          <NavLink to="/teacher" end>
            <HomeIcon /> Overview
          </NavLink>
          <NavLink to="/teacher/exams">
            <ExamIcon /> Exams
          </NavLink>
          <NavLink to="/teacher/papers">
            <PaperIcon /> Question papers
          </NavLink>
          <NavLink to="/teacher/lessons">
            <BookIcon /> Lessons
          </NavLink>
          <NavLink to="/teacher/students">
            <UsersIcon /> Students
          </NavLink>
          <span className="nav-label" aria-hidden="true">
            Exam day
          </span>
          <NavLink to="/teacher/guide">
            <GuideIcon /> Invigilator guide
          </NavLink>
          <NavLink to="/teacher/box-imports">
            <BoxIcon /> Exam box imports
          </NavLink>
        </nav>
        <div className="sidebar-foot stack-sm">
          <div className="row" style={{ flexWrap: 'nowrap' }}>
            <span className="avatar" aria-hidden="true">
              {teacher.name.trim().charAt(0).toUpperCase()}
            </span>
            <span style={{ minWidth: 0 }}>
              <strong style={{ color: 'var(--ink)', display: 'block' }}>{teacher.name}</strong>
              {teacher.school}
            </span>
          </div>
          <button className="btn btn-sm" onClick={() => void signOut()}>
            Sign out
          </button>
        </div>
      </aside>
      <div id="content" ref={content} tabIndex={-1}>
        <div className="topbar no-print">
          <DisplayControls />
        </div>
        <Outlet context={teacher} />
      </div>
    </div>
  );
}
