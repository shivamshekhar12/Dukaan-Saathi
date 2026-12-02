import React, { useEffect, useState } from 'react';
import { Lock, ShieldCheck } from 'lucide-react';
import { Button } from '../../components/Button.jsx';
import { Card } from '../../components/Card.jsx';
import { FormField } from '../../components/FormField.jsx';
import { StateBanner } from '../../components/StateBanner.jsx';
import { loadBusinessData, verifyAppLockPinDetailed } from '../../services/businessStore.js';

export function AppLockGate({ user, store, children }) {
  const [checking, setChecking] = useState(true);
  const [locked, setLocked] = useState(false);
  const [pin, setPin] = useState('');
  const [error, setError] = useState('');
  const [verifying, setVerifying] = useState(false);

  useEffect(() => {
    let active = true;
    setChecking(true);
    loadBusinessData(user?.id, store?.id)
      .then((b) => {
        if (!active) return;
        setLocked(Boolean(b?.appLock?.enabled && b?.appLock?.pinHash));
      })
      .catch(() => {
        if (active) setLocked(false);
      })
      .finally(() => {
        if (active) setChecking(false);
      });
    return () => {
      active = false;
    };
  }, [user?.id, store?.id]);

  async function handleUnlock(e) {
    e.preventDefault();
    if (!pin.trim() || verifying) return;
    setVerifying(true);
    setError('');
    try {
      const res = await verifyAppLockPinDetailed(user?.id, store?.id, pin);
      if (res.ok) {
        setLocked(false);
        setPin('');
      } else if (res.lockedUntil > Date.now()) {
        const secs = Math.max(1, Math.ceil((res.lockedUntil - Date.now()) / 1000));
        setError(`Too many incorrect attempts. Try again in ${secs}s.`);
      } else {
        setError(
          `Incorrect PIN.${typeof res.remainingAttempts === 'number' ? ` ${res.remainingAttempts} attempt(s) left before cooldown.` : ''}`
        );
      }
    } catch {
      setError('Could not verify PIN.');
    } finally {
      setVerifying(false);
    }
  }

  if (checking) return children;
  if (!locked) return children;

  return (
    <div className="ds-modal-backdrop" role="dialog" aria-modal="true" aria-label="App Lock Verification">
      <div className="ds-modal">
        <Card
          title={
            <span className="ds-actions">
              <Lock size={18} color="var(--ds-primary)" aria-hidden="true" />
              <span>Dukaan Saathi Locked</span>
            </span>
          }
          subtitle={`Enter your security PIN to access ${store?.name || 'your store'}`}
        >
          <form className="ds-stack ds-stack--sm" onSubmit={handleUnlock}>
            <FormField id="app-lock-pin-input" label="4–6 Digit PIN">
              <input
                id="app-lock-pin-input"
                type="password"
                inputMode="numeric"
                maxLength={6}
                className="ds-input"
                value={pin}
                onChange={(e) => setPin(e.target.value)}
                placeholder="Enter PIN"
                autoFocus
                required
              />
            </FormField>
            {error && <StateBanner kind="error" message={error} />}
            <Button type="submit" variant="primary" loading={verifying}>
              <ShieldCheck size={16} aria-hidden="true" />
              <span>Unlock App</span>
            </Button>
          </form>
        </Card>
      </div>
    </div>
  );
}
