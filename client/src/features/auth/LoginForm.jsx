import React, { useState } from 'react';
import { Button } from '../../components/Button.jsx';
import { FormField } from '../../components/FormField.jsx';
import { StateBanner } from '../../components/StateBanner.jsx';
import { authService } from '../../services/authService.js';

export function LoginForm({ googleEnabled, onLoggedIn }) {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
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
          <input
            id="auth-password"
            type="password"
            className="ds-input"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            autoComplete="current-password"
            disabled={busy}
            required
          />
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
          {submitting ? 'Signing in...' : 'Sign in'}
        </Button>
      </form>

      <div className="ds-stack ds-stack--sm" aria-label="Alternative Sign In Options">
        {googleEnabled ? (
          <a
            href={authService.getGoogleAuthUrl()}
            className="ds-btn ds-btn--secondary ds-btn--lg ds-btn--full"
          >
            Continue with Google
          </a>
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
          variant="secondary"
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
