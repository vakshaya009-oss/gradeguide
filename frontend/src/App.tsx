import React from 'react';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { AuthProvider } from './contexts/AuthContext';
import { Layout } from './components/Layout';
import { ProtectedRoute } from './components/ProtectedRoute';
import { AuthenticationPage } from './components/AuthenticationPage';
import { DashboardPage } from './pages/DashboardPage';
import { SubjectInsightsPage } from './pages/SubjectInsightsPage';
import { SubmitAnswerPage } from './pages/SubmitAnswerPage';
import { EvaluationHistoryPage } from './pages/EvaluationHistoryPage';
import { ResultPage } from './pages/ResultPage';
import { QuizPage } from './pages/QuizPage';
import { ProfilePage } from './pages/ProfilePage';
import { AdminLayout } from './pages/admin/AdminLayout';
import { AdminDashboardPage } from './pages/admin/AdminDashboardPage';
import { AdminStudentsPage } from './pages/admin/AdminStudentsPage';
import { AdminTextbooksPage } from './pages/admin/AdminTextbooksPage';
import { AdminExamsPage } from './pages/admin/AdminExamsPage';
import { AdminRubricsPage } from './pages/admin/AdminRubricsPage';
import { AdminReviewQueuePage } from './pages/admin/AdminReviewQueuePage';

export const App: React.FC = () => {
  return (
    <AuthProvider>
      <BrowserRouter>
        <Routes>
          <Route path="/auth" element={<AuthenticationPage />} />

          <Route
            element={
              <ProtectedRoute>
                <Layout />
              </ProtectedRoute>
            }
          >
            <Route path="/" element={<DashboardPage />} />
            <Route path="/insights" element={<SubjectInsightsPage />} />
            <Route path="/submit" element={<SubmitAnswerPage />} />
            <Route path="/history" element={<EvaluationHistoryPage />} />
            <Route path="/results/:submissionId" element={<ResultPage />} />
            <Route path="/quiz" element={<QuizPage />} />
            <Route path="/profile" element={<ProfilePage />} />

            <Route
              path="/admin"
              element={
                <ProtectedRoute requireAdmin>
                  <AdminLayout />
                </ProtectedRoute>
              }
            >
              <Route index element={<AdminDashboardPage />} />
              <Route path="students" element={<AdminStudentsPage />} />
              <Route path="textbooks" element={<AdminTextbooksPage />} />
              <Route path="exams" element={<AdminExamsPage />} />
              <Route path="rubrics" element={<AdminRubricsPage />} />
              <Route path="review" element={<AdminReviewQueuePage />} />
            </Route>
          </Route>

          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </BrowserRouter>
    </AuthProvider>
  );
};

export default App;
