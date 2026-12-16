import React from 'react';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ColorModeProvider } from '@/core/hooks/useColorMode';
import { ToastProvider } from '@/core/components/ToastProvider';
import { TenantProvider, useTenant } from '@/core/tenant/TenantProvider';
import { LazyThemeLandingPage } from '@/core/tenant/ThemeRegistry';
import { AuthProvider } from '@/core/security/AuthProvider';
import { ProtectedRoute } from '@/core/security/ProtectedRoute';

import { LoginPage } from '@/modules/auth/LoginPage';
import { RegisterPage } from '@/modules/auth/RegisterPage';
import { PublicCoursePreviewPage } from '@/modules/courses/PublicCoursePreviewPage';
import { ExamRunnerPage } from '@/modules/assessments/ExamRunnerPage';

import { StudentLayout } from '@/modules/student/StudentLayout';
import { StudentDashboardPage } from '@/modules/student/StudentDashboardPage';
import { CourseViewerPage } from '@/modules/student/CourseViewerPage';
import { StudentResultsPage } from '@/modules/student/StudentResultsPage';

import { TeacherLayout } from '@/modules/teacher/TeacherLayout';
import { TeacherOverviewPage } from '@/modules/teacher/TeacherOverviewPage';
import { TeacherCoursesPage } from '@/modules/teacher/TeacherCoursesPage';
import { TeacherAssessmentsPage } from '@/modules/teacher/TeacherAssessmentsPage';
import { TeacherAccessCodesPage } from '@/modules/teacher/TeacherAccessCodesPage';
import { TeacherStudentsPage } from '@/modules/teacher/TeacherStudentsPage';
import { TeacherSettingsPage } from '@/modules/teacher/TeacherSettingsPage';
import { ProfilePage } from '@/modules/profile/ProfilePage';

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 30_000,
      refetchOnWindowFocus: false,
      retry: 1,
    },
  },
});

const AppRoutes: React.FC = () => {
  const { tenant } = useTenant();

  return (
    <Routes>
      {/* Public Lazy-Loaded Tenant Theme Landing Page */}
      <Route path="/" element={<LazyThemeLandingPage themeKey={tenant.theme_key} />} />

      {/* Public SEO-Indexable Course Syllabus Preview (Metadata only — ZERO video_id/pdf_url) */}
      <Route path="/course/:courseId" element={<PublicCoursePreviewPage />} />

      {/* Phone + Password Authentication */}
      <Route path="/login" element={<LoginPage />} />
      <Route path="/register" element={<RegisterPage />} />

      {/* Student Portal (/student) */}
      <Route
        path="/student"
        element={
          <ProtectedRoute allowedRoles={['student', 'teacher', 'assistant', 'super_admin']}>
            <StudentLayout />
          </ProtectedRoute>
        }
      >
        <Route index element={<StudentDashboardPage />} />
        <Route path="courses/:courseId" element={<CourseViewerPage />} />
        <Route path="results" element={<StudentResultsPage />} />
        <Route path="profile" element={<ProfilePage />} />
      </Route>

      {/* Focused Fullscreen-Friendly Assessment Runner */}
      <Route
        path="/student/assessments/:assessmentId"
        element={
          <ProtectedRoute allowedRoles={['student', 'teacher', 'assistant', 'super_admin']}>
            <ExamRunnerPage />
          </ProtectedRoute>
        }
      />

      {/* Teacher Dashboard (/teacher) */}
      <Route
        path="/teacher"
        element={
          <ProtectedRoute allowedRoles={['teacher', 'assistant', 'super_admin']}>
            <TeacherLayout />
          </ProtectedRoute>
        }
      >
        <Route index element={<TeacherOverviewPage />} />
        <Route path="courses" element={<TeacherCoursesPage />} />
        <Route path="assessments" element={<TeacherAssessmentsPage />} />
        <Route path="codes" element={<TeacherAccessCodesPage />} />
        <Route path="students" element={<TeacherStudentsPage />} />
        <Route path="settings" element={<TeacherSettingsPage />} />
        <Route path="profile" element={<ProfilePage />} />
      </Route>

      {/* Catch-all Redirect */}
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
};

export const App: React.FC = () => {
  return (
    <QueryClientProvider client={queryClient}>
      <ColorModeProvider>
        <ToastProvider>
          <BrowserRouter>
            <TenantProvider>
              <AuthProvider>
                <AppRoutes />
              </AuthProvider>
            </TenantProvider>
          </BrowserRouter>
        </ToastProvider>
      </ColorModeProvider>
    </QueryClientProvider>
  );
};

export default App;

