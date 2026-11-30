import React from 'react';
import { Button } from '../../components/Button.jsx';
import { StateBanner } from '../../components/StateBanner.jsx';

export function RecordingState({
  voiceStatus,
  browserSupported,
  permissionState,
  recordingState,
  error,
  onCancelRecording,
}) {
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
        message="Microphone permission denied. Enable mic permission or use typed input below."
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
        message="Listening... Release the mic button to transcribe."
        action={
          <Button variant="secondary" size="sm" onClick={onCancelRecording}>
            Cancel Recording
          </Button>
        }
      />
    );
  }

  if (recordingState === 'transcribing') {
    return <StateBanner kind="loading" message="Transcribing audio on server..." />;
  }

  if (error) {
    return <StateBanner kind="error" message={error} />;
  }

  return null;
}
