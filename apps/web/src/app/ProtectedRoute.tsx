import React from 'react';
import { Navigate, useLocation } from 'react-router-dom';
import { useAuth } from './AuthContext';

interface ProtectedRouteProps {
  children: React.ReactNode;
}

export const ProtectedRoute: React.FC<ProtectedRouteProps> = ({ children }) => {
  const { user } = useAuth();
  const { pathname, search } = useLocation();

  if (!user) {
    return <Navigate to="/login" replace state={{ returnTo: `${pathname}${search}` }} />;
  }

  return <>{children}</>;
};
export default ProtectedRoute;
