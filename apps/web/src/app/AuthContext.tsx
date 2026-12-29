import React, { createContext, useCallback, useContext, useEffect, useRef, useState, ReactNode } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import type { SignInManager } from './oidc';
import { isSafeAddress } from './permissions';
import { sessionApi, setSessionExpiredHandler } from './http';
import { setAccessToken } from './session';

interface User {
  id: string;
  username: string;
  email: string;
  first_name: string;
  last_name: string;
  role: string;
}

interface AuthContextType {
  user: User | null;
  login: (returnTo?: string, ...oldFormFields: string[]) => Promise<void>;
  completeSignIn: () => Promise<string | null>;
  logout: () => Promise<void>;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

export const useAuth = () => {
  const context = useContext(AuthContext);
  if (context === undefined) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return context;
};

interface AuthProviderProps {
  manager: SignInManager;
  children: ReactNode;
}

const text = (value: unknown) => (typeof value === 'string' ? value : '');

export const AuthProvider: React.FC<AuthProviderProps> = ({ manager, children }) => {
  const queryClient = useQueryClient();
  const [user, setUser] = useState<User | null>(null);
  const pending = useRef<Promise<string | null> | null>(null);

  const forget = useCallback(() => {
    setAccessToken(null);
    queryClient.clear();
    setUser(null);
  }, [queryClient]);

  useEffect(() => {
    setSessionExpiredHandler(forget);
  }, [forget]);

  const login = (returnTo?: string) => manager.signinRedirect({ state: returnTo });

  const completeSignIn = useCallback(() => {
    pending.current ??= (async () => {
      const result = await manager.signinRedirectCallback();
      setAccessToken(result.access_token);
      const session = await sessionApi.current();
      const profile = result.profile as Record<string, unknown>;
      setUser({
        id: session.person_id,
        role: session.role,
        username: text(profile.preferred_username),
        email: text(profile.email),
        first_name: text(profile.given_name),
        last_name: text(profile.family_name),
      });
      return isSafeAddress(result.state) ? result.state : null;
    })();
    return pending.current;
  }, [manager]);

  const logout = async () => {
    forget();
    await manager.removeUser();
    await manager.signoutRedirect();
  };

  return <AuthContext.Provider value={{ user, login, completeSignIn, logout }}>{children}</AuthContext.Provider>;
};
