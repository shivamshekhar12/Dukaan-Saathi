import React, { useState } from 'react';
import { Globe, Info, LogOut, Sparkles, Store, Volume2 } from 'lucide-react';
import { Badge } from '../../components/Badge.jsx';
import { Button } from '../../components/Button.jsx';
import { Card } from '../../components/Card.jsx';
import { FormField } from '../../components/FormField.jsx';
import { StateBanner } from '../../components/StateBanner.jsx';
import { formatPaiseToRupees } from '../../services/commandService.js';
import {
  getSessionGeminiKey,
  isBrowserGeminiConfigured,
  setSessionGeminiKey,
} from '../../services/geminiBrowserClient.js';
import { updateSpeechSettings } from '../../services/speechService.js';

export function SettingsView({
  user,
  store,
  health,
  speechStatus,
  onStatusUpdated,
  onLogout,
}) {
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [savedMsg, setSavedMsg] = useState('');
  const [geminiKeyInput, setGeminiKeyInput] = useState(() => getSessionGeminiKey());
  const [geminiConnected, setGeminiConnected] = useState(() => isBrowserGeminiConfigured());
  const [geminiMsg, setGeminiMsg] = useState('');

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
        title={
          <span className="ds-actions">
            <Globe size={18} aria-hidden="true" />
            <span>Language &amp; Voice Preferences</span>
          </span>
        }
        subtitle="Select your preferred assistant language and spoken read-back behavior."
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
                title="Voice read-back unavailable"
                message="Text-to-speech credentials are not configured. Typed and voice-to-text transactions continue normally."
              />
            )}

            <FormField
              id="settings-language"
              label="Preferred Language"
              hint="Used for voice capture hints and spoken confirmation read-back."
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
              <div className="ds-actions">
                <Volume2 size={18} color="var(--ds-primary)" aria-hidden="true" />
                <div>
                  <div className="ds-field-label">Text-to-Speech Read-Back</div>
                  <p className="ds-muted" style={{ margin: 0 }}>
                    {speechStatus.voiceEnabled
                      ? 'Spoken confirmation and query read-back enabled.'
                      : 'Voice output is muted.'}
                  </p>
                </div>
              </div>
              <Button
                variant={speechStatus.voiceEnabled ? 'secondary' : 'primary'}
                loading={saving}
                onClick={() => handleUpdate({ voiceEnabled: !speechStatus.voiceEnabled })}
              >
                {speechStatus.voiceEnabled ? 'Disable Voice' : 'Enable Voice'}
              </Button>
            </div>

            {savedMsg && <StateBanner kind="success" message={savedMsg} />}
            {error && <StateBanner kind="error" message={error} />}
          </div>
        )}
      </Card>

      <Card
        title={
          <span className="ds-actions">
            <Sparkles size={18} color="var(--ds-primary)" aria-hidden="true" />
            <span>AI Multilingual Engine (Gemini API)</span>
          </span>
        }
        subtitle="Connect your Gemini API key (stored in browser session only) to understand all Indian regional & global languages."
        actions={
          <Badge tone={geminiConnected ? 'success' : 'neutral'}>
            {geminiConnected ? 'Gemini Connected' : 'Offline NLU Mode'}
          </Badge>
        }
      >
        <form
          className="ds-stack ds-stack--sm"
          onSubmit={(e) => {
            e.preventDefault();
            setSessionGeminiKey(geminiKeyInput);
            const active = isBrowserGeminiConfigured();
            setGeminiConnected(active);
            setGeminiMsg(
              active
                ? 'Gemini multilingual intelligence enabled for this browser session.'
                : 'Gemini key cleared. Using offline multilingual NLU.'
            );
          }}
        >
          <FormField
            id="settings-gemini-key"
            label="Gemini API Key (Session Only)"
            hint="Enables Marathi, Gujarati, Tamil, Telugu, Bengali, Kannada, Malayalam, Punjabi, Urdu, Spanish, French, Arabic & more."
          >
            <input
              id="settings-gemini-key"
              type="password"
              className="ds-input"
              value={geminiKeyInput}
              onChange={(e) => setGeminiKeyInput(e.target.value)}
              placeholder="Paste Gemini API key (never saved to disk)"
              autoComplete="off"
            />
          </FormField>
          <div className="ds-actions">
            <Button type="submit" variant="primary" size="sm">
              Save Key
            </Button>
            {geminiConnected && (
              <Button
                variant="secondary"
                size="sm"
                onClick={() => {
                  setGeminiKeyInput('');
                  setSessionGeminiKey('');
                  setGeminiConnected(false);
                  setGeminiMsg('Gemini key cleared from this session.');
                }}
              >
                Clear Key
              </Button>
            )}
          </div>
          {geminiMsg && <StateBanner kind="success" message={geminiMsg} />}
        </form>
      </Card>

      <Card
        title={
          <span className="ds-actions">
            <Store size={18} aria-hidden="true" />
            <span>Account &amp; Store Information</span>
          </span>
        }
        subtitle="Active store context and financial confirmation guards."
        actions={
          onLogout && (
            <Button variant="secondary" size="sm" onClick={onLogout}>
              <LogOut size={15} aria-hidden="true" />
              <span>Logout</span>
            </Button>
          )
        }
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
            Extra verification required at or above {formatPaiseToRupees(thresholdPaise)}
          </dd>
        </dl>
      </Card>

      <Card
        title={
          <span className="ds-actions">
            <Info size={18} aria-hidden="true" />
            <span>Application Information</span>
          </span>
        }
      >
        <dl className="ds-dl">
          <dt>Application</dt>
          <dd>Dukaan Saathi — Digital Bahi-Khata</dd>

          <dt>Ledger Currency</dt>
          <dd>INR (Integer Paise Precision)</dd>

          <dt>Timezone</dt>
          <dd>Asia/Kolkata (IST)</dd>

          <dt>API Status</dt>
          <dd>{health?.message || 'Connected'}</dd>
        </dl>
      </Card>
    </section>
  );
}
