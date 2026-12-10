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
    <div className="min-h-screen flex items-center justify-center p-4 bg-[var(--bg-deep)]">
      <div className="w-full max-w-md glass-panel-elevated rounded-2xl overflow-hidden shadow-2xl">
        <div className="px-7 py-6 border-b border-[var(--border-subtle)] bg-[var(--bg-glass-hover)]">
          <div className="flex items-center gap-3.5">
            <div className="w-11 h-11 rounded-xl bg-[var(--accent-soft)] border border-[var(--border-accent)] flex items-center justify-center shrink-0">
              <Sprout className="w-5 h-5 text-[var(--accent-emerald)]" />
            </div>
            <div>
              <h1 className="text-lg font-bold tracking-tight text-[var(--text-primary)]">
                Sri Murugan Agro Agencies
              </h1>
              <p className="text-xs text-[var(--text-secondary)]">
                Pesticide, Insecticide &amp; Fertilizer Shop Admin
              </p>
            </div>
          </div>
        </div>

        <form onSubmit={handleSubmit} className="p-7 space-y-4">
          <div>
            <h2 className="text-base font-semibold text-[var(--text-primary)] flex items-center gap-2">
              {needsSetup && <ShieldCheck className="w-5 h-5 text-[var(--accent-emerald)]" />}
              {needsSetup ? 'First-Time Admin Setup' : 'Admin Sign In'}
            </h2>
            <p className="text-xs text-[var(--text-secondary)] mt-1">
              {needsSetup
                ? 'Create your local shop administrator account to protect inventory and customer records.'
                : 'Sign in to manage inventory, billing, and customer credit accounts.'}
            </p>
          </div>

          {error && (
            <div
              className="flex items-start gap-2.5 px-3.5 py-2.5 rounded-xl text-xs font-medium border"
              style={{
                backgroundColor: 'var(--status-danger-bg)',
                borderColor: 'var(--status-danger-border)',
                color: 'var(--status-danger-text)',
              }}
            >
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{error}</span>
            </div>
          )}

          <div>
            <label
              htmlFor="login-username"
              className="block text-xs font-semibold text-[var(--text-secondary)] mb-1.5"
            >
              Username
            </label>
            <div className="relative">
              <User className="w-4 h-4 text-[var(--text-muted)] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                id="login-username"
                type="text"
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                required
                minLength={3}
                className="w-full pl-10 pr-3.5 py-2.5 rounded-xl glass-input text-sm"
                placeholder="admin"
              />
            </div>
          </div>

          {needsSetup && (
            <div>
              <label
                htmlFor="setup-display-name"
                className="block text-xs font-semibold text-[var(--text-secondary)] mb-1.5"
              >
                Display Name
              </label>
              <input
                id="setup-display-name"
                type="text"
                value={displayName}
                onChange={(e) => setDisplayName(e.target.value)}
                required
                className="w-full px-3.5 py-2.5 rounded-xl glass-input text-sm"
                placeholder="Shop Owner"
              />
            </div>
          )}

          <div>
            <label
              htmlFor="login-password"
              className="block text-xs font-semibold text-[var(--text-secondary)] mb-1.5"
            >
              Password
            </label>
            <div className="relative">
              <Lock className="w-4 h-4 text-[var(--text-muted)] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                id="login-password"
                type="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                required
                minLength={needsSetup ? 6 : 1}
                className="w-full pl-10 pr-3.5 py-2.5 rounded-xl glass-input text-sm"
                placeholder={needsSetup ? 'At least 6 characters' : 'Enter admin password'}
              />
            </div>
          </div>

          {needsSetup && (
            <div>
              <label
                htmlFor="setup-confirm-password"
                className="block text-xs font-semibold text-[var(--text-secondary)] mb-1.5"
              >
                Confirm Password
              </label>
              <div className="relative">
                <Lock className="w-4 h-4 text-[var(--text-muted)] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  id="setup-confirm-password"
                  type="password"
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  required
                  minLength={6}
                  className="w-full pl-10 pr-3.5 py-2.5 rounded-xl glass-input text-sm"
                  placeholder="Re-enter password"
                />
              </div>
            </div>
          )}

          <button
            type="submit"
            disabled={loading}
            className="w-full py-2.5 px-4 bg-[var(--accent-forest)] hover:bg-[var(--accent-emerald)] hover:text-black disabled:opacity-60 text-white font-semibold rounded-xl transition cursor-pointer shadow-sm text-sm"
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
