import { useCallback, useEffect, useState } from 'react';
import { NavLink, Navigate, Outlet, useNavigate, useOutletContext } from 'react-router-dom';
import type { Teacher } from '@lekhak/contracts';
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

export function TeacherLayout() {
  const navigate = useNavigate();
  const [teacher, setTeacher] = useState<Teacher | null>(null);
  const [signedOut, setSignedOut] = useState(false);

  useEffect(() => {
    api
      .get<Teacher>('/api/auth/me')
      .then(setTeacher)
      .catch((err) => {
        if (err instanceof ApiError && err.status === 401) setSignedOut(true);
      });
  }, []);

  if (signedOut) return <Navigate to="/teacher/sign-in" replace />;
  if (!teacher) return <p className="banner" style={{ margin: 24 }}>Loading…</p>;

  const signOut = async () => {
    await api.post('/api/auth/logout').catch(() => undefined);
    navigate('/teacher/sign-in');
  };

  return (
    <div className="shell">
      <aside className="sidebar">
        <Brand to="/teacher" />
        <nav className="nav" aria-label="Teacher">
          <NavLink to="/teacher" end>
            Overview
          </NavLink>
          <NavLink to="/teacher/exams">Exams</NavLink>
          <NavLink to="/teacher/papers">Question papers</NavLink>
          <NavLink to="/teacher/students">Students</NavLink>
        </nav>
        <div className="sidebar-foot stack-sm">
          <span>
            <strong>{teacher.name}</strong>
            {teacher.school && <br />}
            {teacher.school}
          </span>
          <button className="btn btn-sm" onClick={() => void signOut()}>
            Sign out
          </button>
        </div>
      </aside>
      <div>
        <div className="spread no-print" style={{ padding: '16px 40px 0', justifyContent: 'flex-end' }}>
          <DisplayControls />
        </div>
        <Outlet context={teacher} />
      </div>
    </div>
  );
}
