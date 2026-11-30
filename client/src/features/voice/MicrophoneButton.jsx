import React from 'react';

export function MicrophoneButton({
  recording,
  disabled,
  onStartHold,
  onStopHold,
}) {
  return (
    <button
      type="button"
      className={`ds-mic-btn ${recording ? 'ds-mic-btn--recording' : ''}`}
      disabled={disabled}
      onPointerDown={() => {
        if (!disabled && !recording) onStartHold();
      }}
      onPointerUp={() => {
        if (recording) onStopHold();
      }}
      onPointerLeave={() => {
        if (recording) onStopHold();
      }}
      onKeyDown={(e) => {
        if ((e.key === ' ' || e.key === 'Enter') && !e.repeat && !disabled && !recording) {
          e.preventDefault();
          onStartHold();
        }
      }}
      onKeyUp={(e) => {
        if ((e.key === ' ' || e.key === 'Enter') && recording) {
          e.preventDefault();
          onStopHold();
        }
      }}
      aria-pressed={recording}
    >
      {recording ? 'Recording... Release to Stop' : 'Hold to Talk (Mic)'}
    </button>
  );
}
