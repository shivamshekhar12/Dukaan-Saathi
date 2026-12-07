import React, { useEffect, useState } from 'react';
import { Eye, EyeOff, Smartphone } from 'lucide-react';
import { Button } from '../../components/Button.jsx';
import { FormField } from '../../components/FormField.jsx';
import { StateBanner } from '../../components/StateBanner.jsx';
import { authService } from '../../services/authService.js';

function GoogleLogoIcon() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" aria-hidden="true" focusable="false">
      <path
        fill="#4285F4"
        d="M23.745 12.27c0-.7-.06-1.4-.19-2.07H12v4.51h6.6c-.29 1.52-1.14 2.82-2.4 3.68v3.05h3.88c2.27-2.09 3.665-5.17 3.665-9.17Z"
      />
      <path
        fill="#34A853"
        d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.88-3.05c-1.08.72-2.45 1.16-4.05 1.16-3.12 0-5.77-2.11-6.72-4.96H1.29v3.14C3.26 21.3 7.31 24 12 24Z"
      />
      <path
        fill="#FBBC05"
        d="M5.28 14.24c-.24-.72-.38-1.49-.38-2.24s.14-1.52.38-2.24V6.62H1.29C.47 8.24 0 10.06 0 12s.47 3.76 1.29 5.38l3.99-3.14Z"
      />
      <path
        fill="#EA4335"
        d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.31 0 3.26 2.7 1.29 6.62l3.99 3.14c.95-2.85 3.6-4.96 6.72-4.96Z"
      />
    </svg>
  );
}

export function LoginForm({ googleEnabled, onLoggedIn }) {
  const [loginMode, setLoginMode] = useState('email'); // 'email' | 'phone'
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);

  const [phoneInput, setPhoneInput] = useState('');
  const [otpInput, setOtpInput] = useState('');
  const [otpSent, setOtpSent] = useState(false);
  const [otpName, setOtpName] = useState('');
  const [otpShopName, setOtpShopName] = useState('');
  const [cooldownSec, setCooldownSec] = useState(0);
  const [otpNotice, setOtpNotice] = useState('');

  const [error, setError] = useState('');
  const [googleNotice, setGoogleNotice] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [guestSubmitting, setGuestSubmitting] = useState(false);
  const [googleSubmitting, setGoogleSubmitting] = useState(false);

  useEffect(() => {
    if (cooldownSec <= 0) return undefined;
    const timer = setInterval(() => {
      setCooldownSec((prev) => (prev > 1 ? prev - 1 : 0));
    }, 1000);
    return () => clearInterval(timer);
  }, [cooldownSec]);

  const busy = submitting || guestSubmitting || googleSubmitting;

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

  async function handleRequestOtp(e) {
    e?.preventDefault?.();
    if (busy || cooldownSec > 0) return;
    setError('');
    setOtpNotice('');
    setSubmitting(true);
    try {
      const res = await authService.requestPhoneOtp({ phone: phoneInput });
      setOtpSent(true);
      setCooldownSec(Number(res?.cooldownSeconds || 60));
      setOtpNotice(
        `6-digit OTP sent to ${res?.phone || phoneInput}. Valid for ${Math.ceil(
          (res?.expiresInSeconds || 300) / 60
        )} min.`
      );
    } catch (err) {
      setError(err?.message || 'Unable to send OTP');
    } finally {
      setSubmitting(false);
    }
  }

  async function handleVerifyOtp(e) {
    e.preventDefault();
    if (busy) return;
    setError('');
    setSubmitting(true);
    try {
      const data = await authService.verifyPhoneOtp({
        phone: phoneInput,
        otp: otpInput,
        name: otpName,
        shopName: otpShopName,
      });
      onLoggedIn(data);
    } catch (err) {
      setError(err?.message || 'OTP verification failed');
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

      <div className="ds-actions" role="tablist" aria-label="Login Method">
        <Button
          type="button"
          size="sm"
          variant={loginMode === 'email' ? 'primary' : 'secondary'}
          onClick={() => {
            setLoginMode('email');
            setError('');
          }}
        >
          Email Login
        </Button>
        <Button
          type="button"
          size="sm"
          variant={loginMode === 'phone' ? 'primary' : 'secondary'}
          onClick={() => {
            setLoginMode('phone');
            setError('');
          }}
        >
          <Smartphone size={14} aria-hidden="true" />
          <span>Phone OTP (+91)</span>
        </Button>
      </div>

      {loginMode === 'email' ? (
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
      ) : (
        <form className="ds-stack" onSubmit={otpSent ? handleVerifyOtp : handleRequestOtp}>
          <FormField id="auth-phone" label="Indian Mobile Number (+91)">
            <input
              id="auth-phone"
              type="tel"
              className="ds-input"
              placeholder="e.g. 9876543210 or +919876543210"
              value={phoneInput}
              onChange={(e) => setPhoneInput(e.target.value)}
              disabled={busy || otpSent}
              required
            />
          </FormField>

          {otpSent && (
            <>
              <FormField id="auth-otp" label="6-Digit OTP">
                <input
                  id="auth-otp"
                  type="text"
                  inputMode="numeric"
                  maxLength={6}
                  className="ds-input"
                  placeholder="Enter 6-digit OTP"
                  value={otpInput}
                  onChange={(e) => setOtpInput(e.target.value.replace(/\D/g, '').slice(0, 6))}
                  disabled={busy}
                  required
                />
              </FormField>

              <div className="ds-grid-2">
                <FormField id="auth-otp-name" label="Your Name (Naye user ke liye)">
                  <input
                    id="auth-otp-name"
                    type="text"
                    className="ds-input"
                    placeholder="e.g. Rajesh Gupta"
                    value={otpName}
                    onChange={(e) => setOtpName(e.target.value)}
                    disabled={busy}
                  />
                </FormField>
                <FormField id="auth-otp-shop" label="Dukaan Name (Optional)">
                  <input
                    id="auth-otp-shop"
                    type="text"
                    className="ds-input"
                    placeholder="e.g. Gupta Kirana"
                    value={otpShopName}
                    onChange={(e) => setOtpShopName(e.target.value)}
                    disabled={busy}
                  />
                </FormField>
              </div>
            </>
          )}

          {otpNotice && <StateBanner kind="success" message={otpNotice} />}
          {error && <StateBanner kind="error" message={error} />}

          <Button
            type="submit"
            variant="primary"
            size="lg"
            fullWidth
            loading={submitting}
            disabled={guestSubmitting}
          >
            {submitting
              ? otpSent
                ? 'Verifying OTP...'
                : 'Sending OTP...'
              : otpSent
              ? 'Verify OTP & Login'
              : 'Send OTP'}
          </Button>

          {otpSent && (
            <div className="ds-row">
              <Button
                type="button"
                variant="ghost"
                size="sm"
                disabled={busy || cooldownSec > 0}
                onClick={handleRequestOtp}
              >
                {cooldownSec > 0 ? `Resend OTP in ${cooldownSec}s` : 'Resend OTP'}
              </Button>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                disabled={busy}
                onClick={() => {
                  setOtpSent(false);
                  setOtpInput('');
                  setOtpNotice('');
                  setError('');
                }}
              >
                Change Number
              </Button>
            </div>
          )}
        </form>
      )}

      <div className="ds-stack ds-stack--sm" aria-label="Alternative Sign In Options">
        {googleEnabled ? (
          authService.isFirebaseMode ? (
            <Button
              variant="secondary"
              size="lg"
              fullWidth
              loading={googleSubmitting}
              disabled={busy}
              onClick={async () => {
                if (busy) return;
                setError('');
                setGoogleNotice('');
                setGoogleSubmitting(true);
                try {
                  const res = await authService.loginWithGoogle();
                  if (res) onLoggedIn(res);
                } catch (err) {
                  setError(err?.message || 'Google sign-in failed');
                } finally {
                  setGoogleSubmitting(false);
                }
              }}
            >
              <GoogleLogoIcon />
              <span>{googleSubmitting ? 'Signing in with Google...' : 'Continue with Google'}</span>
            </Button>
          ) : (
            <a
              href={authService.getGoogleAuthUrl()}
              className="ds-btn ds-btn--secondary ds-btn--lg ds-btn--full"
            >
              <GoogleLogoIcon />
              <span>Continue with Google</span>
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
                'Google sign-in is not configured on this server yet. Please use Email/Password, Phone OTP, or Continue as Guest below.'
              )
            }
          >
            <GoogleLogoIcon />
            <span>Continue with Google</span>
          </Button>
        )}

        {googleNotice && <StateBanner kind="warning" message={googleNotice} />}

        <Button
          variant="ghost"
          size="lg"
          fullWidth
          loading={guestSubmitting}
          disabled={submitting || googleSubmitting}
          onClick={handleGuestLogin}
        >
          {guestSubmitting ? 'Opening guest store...' : 'Continue as Guest (No email needed)'}
        </Button>
      </div>
    </section>
  );
}
