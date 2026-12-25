import React from 'react';
import { useAuth } from '../contexts/AuthContext';

interface RoleOnlyProps {
  allowed: (role: string) => boolean;
  children: React.ReactNode;
}

export const RoleOnly: React.FC<RoleOnlyProps> = ({ allowed, children }) => {
  const { user } = useAuth();

  if (!allowed(user?.role ?? '')) {
    return (
      <div className="card">
        <h1 className="text-xl font-bold text-gray-900">Your role can't open this page</h1>
        <p className="mt-2 text-gray-600">If you need it for your work, ask an administrator.</p>
      </div>
    );
  }

  return <>{children}</>;
};
