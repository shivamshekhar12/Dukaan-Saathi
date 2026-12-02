import React from 'react';
import { Button } from '../../components/Button.jsx';
import { StateBanner } from '../../components/StateBanner.jsx';

export function RecordingState({
  voiceStatus,
  browserSupported,
  secureContext = true,
  permissionState,
  recordingState,
  error,
  onCancelRecording,
  onRetry,
  onClearError,
}) {
  if (!secureContext) {
    return (
      <StateBanner
        kind="error"
        title="HTTPS Required for Microphone"
        message="Mobile browsers require HTTPS (or localhost) for microphone access. Typed input below remains ready."
      />
    );
  }

  if (!browserSupported) {
    return (
      <StateBanner
        kind="warning"
        message="Microphone capture is unsupported in this browser. Use typed input below."
      />
    );
  }

  if (voiceStatus && !voiceStatus.configured) {
    return (
      <StateBanner
        kind="warning"
        message={`${voiceStatus.message || 'Speech recognition is not configured.'} Typed input below remains ready.`}
      />
    );
  }

  if (permissionState === 'denied') {
    return (
      <StateBanner
        kind="error"
        message="Microphone permission denied. Enable mic permission in browser settings or use typed input below."
        action={
          <div className="ds-actions">
            {onRetry && (
              <Button variant="secondary" size="sm" onClick={onRetry}>
                Retry
              </Button>
            )}
            {onClearError && (
              <Button variant="ghost" size="sm" onClick={onClearError}>
                Cancel
              </Button>
            )}
          </div>
        }
      />
    );
  }

  if (recordingState === 'requesting') {
    return <StateBanner kind="loading" message="Requesting microphone permission..." />;
  }

  if (recordingState === 'recording') {
    return (
      <StateBanner
        kind="warning"
        message="Listening... Tap the mic button again when done speaking."
        action={
          <Button variant="secondary" size="sm" onClick={onCancelRecording}>
            Cancel
          </Button>
        }
      />
    );
  }

  if (recordingState === 'transcribing') {
    return <StateBanner kind="loading" message="Processing your speech..." />;
  }

  if (error) {
    return (
      <StateBanner
        kind="error"
        message={error}
        action={
          <div className="ds-actions">
            {onRetry && (
              <Button variant="secondary" size="sm" onClick={onRetry}>
                Retry
              </Button>
            )}
            {onClearError && (
              <Button variant="ghost" size="sm" onClick={onClearError}>
                Cancel
              </Button>
            )}
          </div>
        }
      />
    );
  }

  return null;
}
