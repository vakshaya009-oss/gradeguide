import React, { useEffect, useState } from 'react';
import { Navigate } from 'react-router-dom';
import { useAuth } from '../contexts/AuthContext';
import { AuthPage } from '../pages/AuthPage';
import { LearningIntro } from './LearningIntro';
import { GradeGuideBranding } from './GradeGuideBranding';

const SESSION_KEY = 'gradeguide_welcome_seen';

type Stage = 'intro' | 'branding' | 'auth';

export const AuthenticationPage: React.FC = () => {
  const { user, loading } = useAuth();

  const [stage, setStage] = useState<Stage>(() => {
    if (typeof window === 'undefined') return 'auth';
    const prefersReduced = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    if (prefersReduced) return 'auth';
    return sessionStorage.getItem(SESSION_KEY) === '1' ? 'auth' : 'intro';
  });

  useEffect(() => {
    // Never interrupt an already authenticated session
    if (user || stage === 'auth') return;

    if (stage === 'intro') {
      const t1 = window.setTimeout(() => setStage('branding'), 5000);
      return () => window.clearTimeout(t1);
    }

    if (stage === 'branding') {
      const t2 = window.setTimeout(() => {
        sessionStorage.setItem(SESSION_KEY, '1');
        setStage('auth');
      }, 3000);
      return () => window.clearTimeout(t2);
    }
  }, [stage, user]);

  // If user is already logged in, skip intro & go straight to dashboard
  if (!loading && user) {
    return <Navigate to="/" replace />;
  }

  const handleSkip = () => {
    sessionStorage.setItem(SESSION_KEY, '1');
    setStage('auth');
  };

  if (stage === 'intro') {
    return <LearningIntro onSkip={handleSkip} />;
  }

  if (stage === 'branding') {
    return <GradeGuideBranding />;
  }

  return <AuthPage />;
};
