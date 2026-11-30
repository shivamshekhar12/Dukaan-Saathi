import React, { useEffect, useRef, useState } from 'react';
import { Button } from '../../components/Button.jsx';
import { StateBanner } from '../../components/StateBanner.jsx';
import { playAudioBlob, synthesizeSpeechBlob } from '../../services/speechService.js';

export function AudioPlaybackControls({
  text,
  speechStatus,
  label = 'Speak Aloud',
}) {
  const [loading, setLoading] = useState(false);
  const [playing, setPlaying] = useState(false);
  const [error, setError] = useState('');
  const playerRef = useRef(null);

  useEffect(() => {
    return () => {
      if (playerRef.current) {
        playerRef.current.stop();
        playerRef.current = null;
      }
    };
  }, []);

  if (!text) return null;

  const canSpeak = Boolean(speechStatus?.configured && speechStatus?.voiceEnabled);

  async function handleTogglePlay() {
    if (playing && playerRef.current) {
      playerRef.current.stop();
      playerRef.current = null;
      setPlaying(false);
      return;
    }

    if (!canSpeak || loading) return;
    setLoading(true);
    setError('');
    try {
      const blob = await synthesizeSpeechBlob({
        text,
        language: speechStatus.language || 'en',
      });
      setPlaying(true);
      playerRef.current = playAudioBlob(blob, {
        onEnded: () => {
          playerRef.current = null;
          setPlaying(false);
        },
        onError: (err) => {
          playerRef.current = null;
          setPlaying(false);
          setError(err?.message || 'Audio playback failed');
        },
      });
    } catch (err) {
      setPlaying(false);
      setError(err?.message || 'Unable to generate speech');
    } finally {
      setLoading(false);
    }
  }

  const title = !speechStatus?.configured
    ? 'Gemini TTS is not configured'
    : !speechStatus?.voiceEnabled
      ? 'Voice output is muted in Settings'
      : label;

  return (
    <div className="ds-stack ds-stack--sm">
      <Button
        variant="secondary"
        size="sm"
        onClick={handleTogglePlay}
        disabled={!canSpeak || loading}
        loading={loading}
        title={title}
      >
        {loading ? 'Generating audio...' : playing ? 'Stop Audio' : label}
      </Button>
      {error && <StateBanner kind="error" message={error} />}
    </div>
  );
}
