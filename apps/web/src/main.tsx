import { RightsPage } from './pages/Rights';
import { Guide } from './pages/teacher/Guide';
import { BoxImportView, BoxImports } from './pages/teacher/BoxImports';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { ExamPage } from './pages/Exam';
import { JoinPage } from './pages/Join';
import { Landing } from './pages/Landing';
import { StudyPage } from './pages/Study';
import { VerifyPage } from './pages/Verify';
import { ResetPassword, TeacherAuth } from './pages/teacher/Auth';
import { Dashboard } from './pages/teacher/Dashboard';
import { ExamLive } from './pages/teacher/ExamLive';
import { ExamNew } from './pages/teacher/ExamNew';
import { Exams } from './pages/teacher/Exams';
import { TeacherLayout } from './pages/teacher/Layout';
import { PaperEditor } from './pages/teacher/PaperEditor';
import { Papers } from './pages/teacher/Papers';
import { Lessons } from './pages/teacher/Lessons';
import { LessonPage } from './pages/Lesson';
import { Review } from './pages/teacher/Review';
import { Students } from './pages/teacher/Students';
import './styles.css';

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <BrowserRouter>
      <Routes>
        <Route path="/" element={<Landing />} />
        <Route path="/join" element={<JoinPage />} />
        <Route path="/exam" element={<ExamPage />} />
        <Route path="/study" element={<StudyPage />} />
        <Route path="/lesson" element={<LessonPage />} />
        <Route path="/lesson/:code" element={<LessonPage />} />
        <Route path="/verify" element={<VerifyPage />} />
        <Route path="/rights" element={<RightsPage />} />
        <Route path="/teacher/sign-in" element={<TeacherAuth />} />
        <Route path="/teacher/reset" element={<ResetPassword />} />
        <Route path="/teacher" element={<TeacherLayout />}>
          <Route index element={<Dashboard />} />
          <Route path="students" element={<Students />} />
          <Route path="papers" element={<Papers />} />
          <Route path="lessons" element={<Lessons />} />
          <Route path="papers/new" element={<PaperEditor />} />
          <Route path="papers/:id" element={<PaperEditor />} />
          <Route path="exams" element={<Exams />} />
          <Route path="exams/new" element={<ExamNew />} />
          <Route path="exams/:id" element={<ExamLive />} />
          <Route path="sessions/:id" element={<Review />} />
          <Route path="guide" element={<Guide />} />
          <Route path="box-imports" element={<BoxImports />} />
          <Route path="box-imports/:id" element={<BoxImportView />} />
        </Route>
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </BrowserRouter>
  </StrictMode>,
);
