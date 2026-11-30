import React, { useState } from 'react';
import { Button } from '../../components/Button.jsx';
import { FormField } from '../../components/FormField.jsx';
import { StateBanner } from '../../components/StateBanner.jsx';
import { authService } from '../../services/authService.js';

export function LoginForm({ googleEnabled, onLoggedIn }) {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  async function handleSubmit(e) {
    e.preventDefault();
    setError('');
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
        >
          {submitting ? 'Signing in...' : 'Sign in'}
        </Button>
      </form>

      {googleEnabled && (
        <a
          href={authService.getGoogleAuthUrl()}
          className="ds-btn ds-btn--secondary ds-btn--lg ds-btn--full"
        >
          Continue with Google
        </a>
      )}
    </section>
  );
}
