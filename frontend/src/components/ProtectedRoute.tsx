import React from 'react';
import { Navigate } from 'react-router-dom';
import { useAuth } from '../contexts/AuthContext';

export const ProtectedRoute: React.FC<{
  children: React.ReactNode;
  requireAdmin?: boolean;
}> = ({ children, requireAdmin = false }) => {
  const { user, profile, loading, configured } = useAuth();

  if (!configured) {
    // Require authentication even if environment variables are missing on deployment
    return <Navigate to="/auth" replace />;
  }

  if (loading) {
    return (
      <div className="flex min-h-[50vh] items-center justify-center text-sm text-ink-500">
        Loading session...
      </div>
    );
  }

  if (!user) {
    return <Navigate to="/auth" replace />;
  }

  if (requireAdmin && profile?.role !== 'admin') {
    return (
      <div className="card mx-auto mt-12 max-w-md p-6 text-center">
        <h2 className="text-lg font-semibold text-ink-900">Admin Access Required</h2>
        <p className="mt-2 text-sm text-ink-600">
          Your account role is <span className="font-semibold">{profile?.role ?? 'student'}</span>.
          Only administrators can manage textbooks, rubrics, and manual reviews.
        </p>
      </div>
    );
  }

  return <>{children}</>;
};
