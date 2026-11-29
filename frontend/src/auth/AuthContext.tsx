import { useEffect, useState, type ReactNode } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { api, clearTokens, saveTokens } from '../api/client';
import type { User } from '../types';
import { AuthContext } from './authContextValue';

export function AuthProvider({ children }: { children: ReactNode }) {
  const cache = useQueryClient();
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState(() => Boolean(localStorage.getItem('grace_access') || localStorage.getItem('grace_refresh')));

  useEffect(() => {
    if (!localStorage.getItem('grace_access') && !localStorage.getItem('grace_refresh')) return;
    let active = true;
    api.get<User>('/auth/me/')
      .then(({ data }) => { if (active) setUser(data); })
      .catch(() => { if (active) setUser(null); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, []);

  async function login(username: string, password: string) {
    clearTokens();
    const { data } = await api.post('/auth/login/', { username, password });
    saveTokens(data);
    try {
      const response = await api.get<User>('/auth/me/');
      cache.clear();
      setUser(response.data);
    } catch (error) {
      clearTokens();
      throw error;
    }
  }

  async function logout() {
    const refresh = localStorage.getItem('grace_refresh');
    const request = refresh ? api.post('/auth/logout/', { refresh }) : undefined;
    if (request) await request.catch(() => undefined);
    clearTokens();
    cache.clear();
    setUser(null);
  }

  return <AuthContext.Provider value={{ user, loading, login, logout }}>{children}</AuthContext.Provider>;
}
