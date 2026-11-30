import React, { useState } from 'react';
import { Badge } from '../../components/Badge.jsx';
import { Button } from '../../components/Button.jsx';
import { Card } from '../../components/Card.jsx';
import { FormField } from '../../components/FormField.jsx';
import { StateBanner } from '../../components/StateBanner.jsx';
import { formatPaiseToRupees } from '../../services/commandService.js';
import { updateSpeechSettings } from '../../services/speechService.js';

export function SettingsView({ user, store, health, speechStatus, onStatusUpdated }) {
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [savedMsg, setSavedMsg] = useState('');

  async function handleUpdate(nextValues) {
    if (saving || !speechStatus) return;
    setSaving(true);
    setError('');
    setSavedMsg('');
    try {
      const res = await updateSpeechSettings(nextValues);
      onStatusUpdated({
        ...speechStatus,
        voiceEnabled: res.settings.voiceEnabled,
        language: res.settings.language,
      });
      setSavedMsg('Language and voice settings saved.');
    } catch (err) {
      setError(err?.message || 'Failed to update settings');
    } finally {
      setSaving(false);
    }
  }

  const thresholdPaise = speechStatus?.largeAmountThresholdPaise ?? 1_000_000;

  return (
    <section className="ds-stack" aria-label="Store and Voice Settings">
      <Card
        title="Language & Voice Settings"
        subtitle="Control preferred language and spoken read-back behavior for confirmations and query answers."
        actions={
          speechStatus ? (
            <Badge tone={speechStatus.configured ? 'success' : 'warning'}>
              {speechStatus.configured ? 'TTS Ready' : 'TTS Not Configured'}
            </Badge>
          ) : null
        }
      >
        {!speechStatus ? (
          <StateBanner kind="loading" message="Loading voice and language settings..." />
        ) : (
          <div className="ds-stack">
            {!speechStatus.configured && (
              <StateBanner
                kind="warning"
                title="Voice output unavailable"
                message="Gemini TTS credentials are not configured. Typed commands, confirmation read-back text, and ledger entries continue normally."
              />
            )}

            <FormField
              id="settings-language"
              label="Preferred Language"
              hint="Used when reading back transaction previews and query answers."
            >
              <select
                id="settings-language"
                className="ds-select"
                value={speechStatus.language}
                disabled={saving}
                onChange={(e) => handleUpdate({ language: e.target.value })}
              >
                <option value="en">English</option>
                <option value="hi">Hindi (हिन्दी)</option>
                <option value="hinglish">Hinglish</option>
              </select>
            </FormField>

            <div className="ds-row">
              <div>
                <div className="ds-field-label">Spoken Read-Back</div>
                <p className="ds-muted" style={{ margin: 0 }}>
                  {speechStatus.voiceEnabled
                    ? 'Voice output is currently active.'
                    : 'Voice output is muted.'}
                </p>
              </div>
              <Button
                variant={speechStatus.voiceEnabled ? 'secondary' : 'primary'}
                loading={saving}
                onClick={() => handleUpdate({ voiceEnabled: !speechStatus.voiceEnabled })}
              >
                {speechStatus.voiceEnabled ? 'Mute Voice' : 'Enable Voice'}
              </Button>
            </div>

            {savedMsg && <StateBanner kind="success" message={savedMsg} />}
            {error && <StateBanner kind="error" message={error} />}
          </div>
        )}
      </Card>

      <Card
        title="Safety & Store Details"
        subtitle="Account context and confirmation safeguards for your active store."
      >
        <dl className="ds-dl">
          <dt>Store Name</dt>
          <dd>{store?.name || '—'}</dd>

          <dt>Role</dt>
          <dd>{store?.role || '—'}</dd>

          <dt>Signed-in User</dt>
          <dd>
            {user?.name || '—'} ({user?.email || '—'})
          </dd>

          <dt>Large Amount Guard</dt>
          <dd className="ds-amount">
            Extra confirmation required at or above {formatPaiseToRupees(thresholdPaise)}
          </dd>

          <dt>API Connection</dt>
          <dd>{health?.message || '—'}</dd>
        </dl>
      </Card>
    </section>
  );
}
