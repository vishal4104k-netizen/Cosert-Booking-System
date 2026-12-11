import React, { createContext, useContext, useEffect, useState, useCallback } from 'react';
import api from '../api/client';

const AuthContext = createContext(null);

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [platformConfig, setPlatformConfig] = useState({
    seatHoldDurationSeconds: 300,
    maxSeatsPerBooking: 6,
    cancellationCutoffHours: 24,
    serviceFeePercent: 5
  });
  const [loading, setLoading] = useState(true);

  const loadProfile = useCallback(async () => {
    const token = localStorage.getItem('sonicpass_token');
    if (!token) {
      setUser(null);
      setLoading(false);
      return;
    }
    try {
      const { data } = await api.get('/auth/me');
      setUser(data.data.user);
      if (data.data.platformConfig) {
        setPlatformConfig(data.data.platformConfig);
      }
    } catch (_err) {
      localStorage.removeItem('sonicpass_token');
      setUser(null);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadProfile();
  }, [loadProfile]);

  const login = async (email, password) => {
    const { data } = await api.post('/auth/login', { email, password });
    localStorage.setItem('sonicpass_token', data.data.token);
    setUser(data.data.user);
    return data.data.user;
  };

  const register = async (payload) => {
    const { data } = await api.post('/auth/register', payload);
    localStorage.setItem('sonicpass_token', data.data.token);
    setUser(data.data.user);
    return data.data.user;
  };

  const logout = () => {
    localStorage.removeItem('sonicpass_token');
    setUser(null);
  };

  return (
    <AuthContext.Provider
      value={{
        user,
        platformConfig,
        loading,
        login,
        register,
        logout,
        refreshProfile: loadProfile
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}
