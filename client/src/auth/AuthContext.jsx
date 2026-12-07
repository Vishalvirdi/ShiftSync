import { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { api } from '../lib/api.js';

const AuthContext = createContext(null);

export function AuthProvider({ children }) {
  // undefined = still checking, null = logged out
  const [user, setUser] = useState(undefined);

  const refresh = useCallback(async () => {
    try {
      const { user } = await api('/auth/me');
      setUser(user);
    } catch {
      setUser(null);
    }
  }, []);

  useEffect(() => {
    refresh();
  }, [refresh]);

  const login = async (email, password) => {
    await api('/auth/login', { method: 'POST', body: { email, password } });
    await refresh();
  };
  // Returns { emailSent }: whether the sign-up code went out.
  const register = async (body) => {
    const res = await api('/auth/register', { method: 'POST', body });
    await refresh();
    return res;
  };
  // Full reload to /login: drops every bit of the old user's data held in memory.
  const logout = async () => {
    await api('/auth/logout', { method: 'POST' });
    window.location.assign('/login');
  };

  return <AuthContext.Provider value={{ user, refresh, login, register, logout }}>{children}</AuthContext.Provider>;
}

export const useAuth = () => useContext(AuthContext);
