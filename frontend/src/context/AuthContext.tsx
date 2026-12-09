import React, { createContext, useContext, useEffect, useState } from 'react';
import { authApi, apiClient, formatApiErrorMessage } from '../api/client';
import type { User } from '../api/types';

interface AuthContextType {
  user: User | null;
  isAuthenticated: boolean;
  isLoading: boolean;
  error: string | null;
  login: (username: string, password: string) => Promise<void>;
  register: (payload: {
    username: string;
    email?: string;
    password: string;
    password_confirm: string;
    first_name?: string;
    last_name?: string;
    role: 'STUDENT' | 'FACULTY';
    institutional_id?: string;
  }) => Promise<void>;
  logout: () => void;
  clearError: () => void;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [user, setUser] = useState<User | null>(() => {
    const saved = localStorage.getItem('smart_lab_user');
    if (saved) {
      try {
        return JSON.parse(saved) as User;
      } catch {
        return null;
      }
    }
    return null;
  });
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const initAuth = async () => {
      const token = localStorage.getItem('smart_lab_access_token');
      if (token) {
        try {
          const profile = await authApi.getProfile();
          setUser(profile);
          localStorage.setItem('smart_lab_user', JSON.stringify(profile));
        } catch {
          // Token invalid or expired
          apiClient.clearTokens();
          setUser(null);
        }
      }
      setIsLoading(false);
    };

    initAuth();

    const handleUnauthorized = () => {
      setUser(null);
      setError('Your session has expired. Please sign in again.');
    };

    window.addEventListener('auth:unauthorized', handleUnauthorized);
    return () => window.removeEventListener('auth:unauthorized', handleUnauthorized);
  }, []);

  const login = async (username: string, password: string) => {
    setIsLoading(true);
    setError(null);
    try {
      const response = await authApi.login({ username, password });
      apiClient.setTokens(response.access, response.refresh);
      setUser(response.user);
      localStorage.setItem('smart_lab_user', JSON.stringify(response.user));
    } catch (err) {
      const msg = formatApiErrorMessage(err);
      setError(msg);
      throw err;
    } finally {
      setIsLoading(false);
    }
  };

  const register = async (payload: {
    username: string;
    email?: string;
    password: string;
    password_confirm: string;
    first_name?: string;
    last_name?: string;
    role: 'STUDENT' | 'FACULTY';
    institutional_id?: string;
  }) => {
    setIsLoading(true);
    setError(null);
    try {
      await authApi.register(payload);
      // Auto-login upon successful registration
      await login(payload.username, payload.password);
    } catch (err) {
      const msg = formatApiErrorMessage(err);
      setError(msg);
      throw err;
    } finally {
      setIsLoading(false);
    }
  };

  const logout = () => {
    apiClient.clearTokens();
    setUser(null);
    setError(null);
  };

  const clearError = () => setError(null);

  return (
    <AuthContext.Provider
      value={{
        user,
        isAuthenticated: !!user,
        isLoading,
        error,
        login,
        register,
        logout,
        clearError,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
};

export const useAuth = (): AuthContextType => {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return context;
};
