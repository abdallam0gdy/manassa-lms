import React, { Suspense } from 'react';
import { BrowserRouter, Navigate, Route, Routes, useParams } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ColorModeProvider } from '@/core/hooks/useColorMode';
import { ToastProvider } from '@/core/components/ToastProvider';
import { LoadingScreen } from '@/core/components/LoadingScreen';
import { TenantProvider, useTenant } from '@/core/tenant/TenantProvider';
import { LazyThemeLandingPage } from '@/core/tenant/ThemeRegistry';
import { AuthProvider, useAuth } from '@/core/security/AuthProvider';
import { ProtectedRoute } from '@/core/security/ProtectedRoute';

// Route-level code splitting keeps the public Landing Page bundle lean on mobile
const LoginPage = React.lazy(() =>
  import('@/modules/auth/LoginPage').then((m) => ({ default: m.LoginPage }))
);
const RegisterPage = React.lazy(() =>
  import('@/modules/auth/RegisterPage').then((m) => ({ default: m.RegisterPage }))
);
const PublicCoursePreviewPage = React.lazy(() =>
  import('@/modules/courses/PublicCoursePreviewPage').then((m) => ({
    default: m.PublicCoursePreviewPage,
  }))
);
const ExamRunnerPage = React.lazy(() =>
  import('@/modules/assessments/ExamRunnerPage').then((m) => ({ default: m.ExamRunnerPage }))
);

const StudentLayout = React.lazy(() =>
  import('@/modules/student/StudentLayout').then((m) => ({ default: m.StudentLayout }))
);
const StudentDashboardPage = React.lazy(() =>
  import('@/modules/student/StudentDashboardPage').then((m) => ({
    default: m.StudentDashboardPage,
  }))
);
const CourseViewerPage = React.lazy(() =>
  import('@/modules/student/CourseViewerPage').then((m) => ({ default: m.CourseViewerPage }))
);
const StudentResultsPage = React.lazy(() =>
  import('@/modules/student/StudentResultsPage').then((m) => ({ default: m.StudentResultsPage }))
);

const TeacherLayout = React.lazy(() =>
  import('@/modules/teacher/TeacherLayout').then((m) => ({ default: m.TeacherLayout }))
);
const TeacherOverviewPage = React.lazy(() =>
  import('@/modules/teacher/TeacherOverviewPage').then((m) => ({
    default: m.TeacherOverviewPage,
  }))
);
const TeacherCoursesPage = React.lazy(() =>
  import('@/modules/teacher/TeacherCoursesPage').then((m) => ({ default: m.TeacherCoursesPage }))
);
const TeacherCourseDetailPage = React.lazy(() =>
  import('@/modules/teacher/TeacherCourseDetailPage').then((m) => ({
    default: m.TeacherCourseDetailPage,
  }))
);
const TeacherAssessmentsPage = React.lazy(() =>
  import('@/modules/teacher/TeacherAssessmentsPage').then((m) => ({
    default: m.TeacherAssessmentsPage,
  }))
);
const TeacherAccessCodesPage = React.lazy(() =>
  import('@/modules/teacher/TeacherAccessCodesPage').then((m) => ({
    default: m.TeacherAccessCodesPage,
  }))
);
const TeacherStudentsPage = React.lazy(() =>
  import('@/modules/teacher/TeacherStudentsPage').then((m) => ({
    default: m.TeacherStudentsPage,
  }))
);
const TeacherSettingsPage = React.lazy(() =>
  import('@/modules/teacher/TeacherSettingsPage').then((m) => ({
    default: m.TeacherSettingsPage,
  }))
);
const ProfilePage = React.lazy(() =>
  import('@/modules/profile/ProfilePage').then((m) => ({ default: m.ProfilePage }))
);

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 30_000,
      refetchOnWindowFocus: false,
      retry: 1,
    },
  },
});

const StaffAwareCourseViewer: React.FC = () => {
  const { isStaff } = useAuth();
  const { courseId } = useParams<{ courseId: string }>();
  if (isStaff && courseId) {
    return <Navigate to={`/teacher/courses/${courseId}/preview`} replace />;
  }
  return <CourseViewerPage />;
};

const AppRoutes: React.FC = () => {
  const { tenant } = useTenant();

  return (
    <Suspense fallback={<LoadingScreen message="جاري تحميل الصفحة..." />}>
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
          <Route path="courses/:courseId" element={<StaffAwareCourseViewer />} />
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
          <Route path="courses/:courseId" element={<TeacherCourseDetailPage />} />
          <Route path="courses/:courseId/preview" element={<CourseViewerPage />} />
          <Route path="assessments" element={<TeacherAssessmentsPage />} />
          <Route path="codes" element={<TeacherAccessCodesPage />} />
          <Route path="students" element={<TeacherStudentsPage />} />
          <Route path="settings" element={<TeacherSettingsPage />} />
          <Route path="profile" element={<ProfilePage />} />
        </Route>

        {/* Catch-all Redirect */}
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </Suspense>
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
