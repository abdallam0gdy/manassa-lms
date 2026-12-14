import React from 'react';
import { Navigate, useLocation } from 'react-router-dom';
import { useAuth } from '@/core/security/AuthProvider';
import type { UserRole } from '@/core/types/database';
import { LoadingScreen } from '@/core/components/LoadingScreen';

interface ProtectedRouteProps {
  allowedRoles?: UserRole[];
  children: React.ReactNode;
}

export const ProtectedRoute: React.FC<ProtectedRouteProps> = ({
  allowedRoles,
  children,
}) => {
  const { profile, loading, isStaff } = useAuth();
  const location = useLocation();

  if (loading) {
    return <LoadingScreen message="جاري التحقق من صلاحية الجلسة..." />;
  }

  if (!profile) {
    return <Navigate to="/login" state={{ from: location.pathname }} replace />;
  }

  if (allowedRoles && !allowedRoles.includes(profile.role)) {
    return <Navigate to={isStaff ? '/teacher' : '/student'} replace />;
  }

  return <>{children}</>;
};

