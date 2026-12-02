import React from 'react';
import { Mic, Square } from 'lucide-react';

export function MicrophoneButton({
  recording,
  disabled,
  onToggle,
}) {
  return (
    <div className="ds-mic-dock">
      <button
        type="button"
        className={`ds-mic-fab ${recording ? 'ds-mic-fab--listening' : ''}`}
        disabled={disabled}
        onClick={() => {
          if (!disabled) onToggle?.();
        }}
        aria-pressed={recording}
      >
        {recording ? (
          <>
            <Square size={18} aria-hidden="true" />
            <span>Listening... Tap to Stop</span>
          </>
        ) : (
          <>
            <Mic size={20} aria-hidden="true" />
            <span>Tap to Speak</span>
          </>
        )}
      </button>
    </div>
  );
}
