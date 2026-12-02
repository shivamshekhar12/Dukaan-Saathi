import React, { useState } from 'react';
import { Eye, EyeOff } from 'lucide-react';
import { Button } from '../../components/Button.jsx';
import { FormField } from '../../components/FormField.jsx';
import { StateBanner } from '../../components/StateBanner.jsx';
import { authService } from '../../services/authService.js';

export function LoginForm({ googleEnabled, onLoggedIn }) {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState('');
  const [googleNotice, setGoogleNotice] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [guestSubmitting, setGuestSubmitting] = useState(false);

  const busy = submitting || guestSubmitting;

  async function handleSubmit(e) {
    e.preventDefault();
    setError('');
    setGoogleNotice('');
    setSubmitting(true);
    try {
      const data = await authService.login(email, password);
      onLoggedIn(data);
    } catch (err) {
      setError(err?.message || 'Sign in failed');
    } finally {
      setSubmitting(false);
    }
  }

  async function handleGuestLogin() {
    if (busy) return;
    setError('');
    setGoogleNotice('');
    setGuestSubmitting(true);
    try {
      const data = await authService.loginAsGuest();
      onLoggedIn(data);
    } catch (err) {
      setError(err?.message || 'Guest sign in failed');
    } finally {
      setGuestSubmitting(false);
    }
  }

  return (
    <section className="ds-stack" aria-label="Sign In">
      <div>
        <h2 className="ds-card-title">Welcome back</h2>
        <p className="ds-card-subtitle">Sign in to manage your store khata and daily hisaab.</p>
      </div>

      <form className="ds-stack" onSubmit={handleSubmit}>
        <FormField id="auth-email" label="Email">
          <input
            id="auth-email"
            type="email"
            className="ds-input"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            autoComplete="email"
            placeholder="owner@example.com"
            disabled={busy}
            required
          />
        </FormField>

        <FormField id="auth-password" label="Password">
          <div className="ds-password-wrap">
            <input
              id="auth-password"
              type={showPassword ? 'text' : 'password'}
              className="ds-input ds-input--with-icon"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              autoComplete="current-password"
              disabled={busy}
              required
            />
            <button
              type="button"
              className="ds-password-toggle"
              onClick={() => setShowPassword((prev) => !prev)}
              aria-label={showPassword ? 'Hide password' : 'Show password'}
              aria-pressed={showPassword}
              disabled={busy}
            >
              {showPassword ? <EyeOff size={18} aria-hidden="true" /> : <Eye size={18} aria-hidden="true" />}
            </button>
          </div>
        </FormField>

        {error && <StateBanner kind="error" message={error} />}

        <Button
          type="submit"
          variant="primary"
          size="lg"
          fullWidth
          loading={submitting}
          disabled={guestSubmitting}
        >
          {submitting ? 'Signing in...' : 'Login'}
        </Button>
      </form>

      <div className="ds-stack ds-stack--sm" aria-label="Alternative Sign In Options">
        {googleEnabled ? (
          authService.isFirebaseMode ? (
            <Button
              variant="secondary"
              size="lg"
              fullWidth
              disabled={busy}
              onClick={async () => {
                setError('');
                setGoogleNotice('');
                try {
                  const res = await authService.loginWithGoogle();
                  if (res) onLoggedIn(res);
                } catch (err) {
                  setError(err?.message || 'Google sign-in failed');
                }
              }}
            >
              Continue with Google
            </Button>
          ) : (
            <a
              href={authService.getGoogleAuthUrl()}
              className="ds-btn ds-btn--secondary ds-btn--lg ds-btn--full"
            >
              Continue with Google
            </a>
          )
        ) : (
          <Button
            variant="secondary"
            size="lg"
            fullWidth
            disabled={busy}
            onClick={() =>
              setGoogleNotice(
                'Google sign-in is not configured on this server yet. Please use Email/Password or Continue as Guest below.'
              )
            }
          >
            Continue with Google
          </Button>
        )}

        {googleNotice && <StateBanner kind="warning" message={googleNotice} />}

        <Button
          variant="ghost"
          size="lg"
          fullWidth
          loading={guestSubmitting}
          disabled={submitting}
          onClick={handleGuestLogin}
        >
          {guestSubmitting ? 'Opening guest store...' : 'Continue as Guest (No email needed)'}
        </Button>
      </div>
    </section>
  );
}
