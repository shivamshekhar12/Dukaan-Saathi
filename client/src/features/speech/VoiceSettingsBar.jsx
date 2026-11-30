import React, { useState } from 'react';
import { Badge } from '../../components/Badge.jsx';
import { Button } from '../../components/Button.jsx';
import { Card } from '../../components/Card.jsx';
import { StateBanner } from '../../components/StateBanner.jsx';
import { updateSpeechSettings } from '../../services/speechService.js';

export function VoiceSettingsBar({ speechStatus, onStatusUpdated }) {
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  if (!speechStatus) return null;

  async function handleUpdate(nextValues) {
    if (saving) return;
    setSaving(true);
    setError('');
    try {
      const res = await updateSpeechSettings(nextValues);
      onStatusUpdated({
        ...speechStatus,
        voiceEnabled: res.settings.voiceEnabled,
        language: res.settings.language,
      });
    } catch (err) {
      setError(err?.message || 'Failed to update voice preferences');
    } finally {
      setSaving(false);
    }
  }

  return (
    <Card
      as="section"
      aria-label="Voice Output Settings"
      tone="subtle"
      actions={
        <div className="ds-actions">
          <Badge tone={speechStatus.configured ? 'success' : 'warning'}>
            {speechStatus.configured ? 'TTS Ready' : 'TTS Off'}
          </Badge>
          <select
            className="ds-select"
            aria-label="Voice Output Language"
            value={speechStatus.language}
            disabled={saving}
            onChange={(e) => handleUpdate({ language: e.target.value })}
          >
            <option value="en">English</option>
            <option value="hi">Hindi</option>
            <option value="hinglish">Hinglish</option>
          </select>
          <Button
            variant="secondary"
            size="sm"
            disabled={saving}
            onClick={() => handleUpdate({ voiceEnabled: !speechStatus.voiceEnabled })}
          >
            {speechStatus.voiceEnabled ? 'Mute Voice' : 'Unmute Voice'}
          </Button>
        </div>
      }
      title="Voice Read-Back (TTS)"
      subtitle={
        !speechStatus.configured
          ? 'Gemini TTS is not configured. Typed transactions remain fully usable.'
          : speechStatus.voiceEnabled
            ? 'Voice output enabled.'
            : 'Voice output muted.'
      }
    >
      {error && <StateBanner kind="error" message={error} />}
    </Card>
  );
}
