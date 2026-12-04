import { useState, type FormEvent } from 'react';
import { Sprout, Lock, User, AlertCircle, ShieldCheck } from 'lucide-react';
import { apiFetch } from '../api';
import type { AdminUser } from '../types';

interface LoginPageProps {
  needsSetup: boolean;
  onLoggedIn: (admin: AdminUser) => void;
}

export function LoginPage({ needsSetup, onLoggedIn }: LoginPageProps) {
  const [username, setUsername] = useState('admin');
  const [displayName, setDisplayName] = useState('Shop Admin');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError('');

    const trimmedUsername = username.trim();
    if (!trimmedUsername) {
      setError('Username is required.');
      return;
    }
    if (!password) {
      setError('Password is required.');
      return;
    }

    if (needsSetup) {
      if (trimmedUsername.length < 3) {
        setError('Username must be at least 3 characters.');
        return;
      }
      if (password.length < 6) {
        setError('Password must be at least 6 characters.');
        return;
      }
      if (password !== confirmPassword) {
        setError('Passwords do not match.');
        return;
      }
    }

    setLoading(true);
    try {
      const endpoint = needsSetup ? '/api/auth/setup' : '/api/auth/login';
      const body = needsSetup
        ? { username: trimmedUsername, displayName: displayName.trim(), password }
        : { username: trimmedUsername, password };
      const res = await apiFetch<{ admin: AdminUser }>(endpoint, {
        method: 'POST',
        body: JSON.stringify(body),
      });
      onLoggedIn(res.admin);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Authentication failed');
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="min-h-screen bg-gradient-to-br from-emerald-950 via-emerald-900 to-stone-900 flex items-center justify-center p-4">
      <div className="w-full max-w-md bg-white rounded-2xl shadow-2xl border border-emerald-100 overflow-hidden">
        <div className="bg-emerald-800 text-white px-8 py-7">
          <div className="flex items-center gap-3 mb-2">
            <div className="w-11 h-11 rounded-xl bg-emerald-600/80 flex items-center justify-center border border-emerald-400/40">
              <Sprout className="w-6 h-6 text-emerald-100" />
            </div>
            <div>
              <h1 className="text-xl font-bold tracking-tight">Sri Murugan Agro Agencies</h1>
              <p className="text-xs text-emerald-200">
                Pesticide, Insecticide &amp; Fertilizer Shop Admin
              </p>
            </div>
          </div>
        </div>

        <form onSubmit={handleSubmit} className="p-8 space-y-4">
          <div>
            <h2 className="text-lg font-semibold text-stone-900 flex items-center gap-2">
              {needsSetup && <ShieldCheck className="w-5 h-5 text-emerald-700" />}
              {needsSetup ? 'First-Time Admin Setup' : 'Admin Sign In'}
            </h2>
            <p className="text-sm text-stone-500 mt-0.5">
              {needsSetup
                ? 'Create your local shop administrator account to protect inventory and customer records.'
                : 'Sign in to manage inventory, billing, and customer credit accounts.'}
            </p>
          </div>

          {error && (
            <div className="flex items-start gap-2.5 bg-red-50 border border-red-200 text-red-700 px-3.5 py-2.5 rounded-xl text-sm">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{error}</span>
            </div>
          )}

          <div>
            <label className="block text-sm font-medium text-stone-700 mb-1.5">Username</label>
            <div className="relative">
              <User className="w-4 h-4 text-stone-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                required
                minLength={3}
                className="w-full pl-10 pr-3.5 py-2.5 rounded-xl border border-stone-300 focus:outline-none focus:ring-2 focus:ring-emerald-600 focus:border-emerald-600 text-sm"
                placeholder="admin"
              />
            </div>
          </div>

          {needsSetup && (
            <div>
              <label className="block text-sm font-medium text-stone-700 mb-1.5">
                Display Name
              </label>
              <input
                type="text"
                value={displayName}
                onChange={(e) => setDisplayName(e.target.value)}
                required
                className="w-full px-3.5 py-2.5 rounded-xl border border-stone-300 focus:outline-none focus:ring-2 focus:ring-emerald-600 focus:border-emerald-600 text-sm"
                placeholder="Shop Owner"
              />
            </div>
          )}

          <div>
            <label className="block text-sm font-medium text-stone-700 mb-1.5">Password</label>
            <div className="relative">
              <Lock className="w-4 h-4 text-stone-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
              <input
                type="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                required
                minLength={needsSetup ? 6 : 1}
                className="w-full pl-10 pr-3.5 py-2.5 rounded-xl border border-stone-300 focus:outline-none focus:ring-2 focus:ring-emerald-600 focus:border-emerald-600 text-sm"
                placeholder={needsSetup ? 'At least 6 characters' : 'Enter admin password'}
              />
            </div>
          </div>

          {needsSetup && (
            <div>
              <label className="block text-sm font-medium text-stone-700 mb-1.5">
                Confirm Password
              </label>
              <div className="relative">
                <Lock className="w-4 h-4 text-stone-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                <input
                  type="password"
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  required
                  minLength={6}
                  className="w-full pl-10 pr-3.5 py-2.5 rounded-xl border border-stone-300 focus:outline-none focus:ring-2 focus:ring-emerald-600 focus:border-emerald-600 text-sm"
                  placeholder="Re-enter password"
                />
              </div>
            </div>
          )}

          <button
            type="submit"
            disabled={loading}
            className="w-full py-2.5 px-4 bg-emerald-700 hover:bg-emerald-800 disabled:opacity-60 text-white font-semibold rounded-xl transition cursor-pointer shadow-sm"
          >
            {loading
              ? needsSetup
                ? 'Creating Admin Account...'
                : 'Signing in...'
              : needsSetup
              ? 'Create Admin Account & Enter Shop'
              : 'Sign In to Shop Counter'}
          </button>
        </form>
      </div>
    </div>
  );
}
