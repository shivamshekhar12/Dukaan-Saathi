import React, { useEffect, useRef, useState } from 'react';
import { Badge } from '../../components/Badge.jsx';
import { Card } from '../../components/Card.jsx';
import {
  getVoiceStatus,
  isBrowserVoiceSupported,
  isLiveSpeechPreviewSupported,
  startHoldToTalkRecording,
  startLiveSpeechPreview,
  transcribeAudioBlob,
} from '../../services/voiceService.js';
import { MicrophoneButton } from './MicrophoneButton.jsx';
import { RecordingState } from './RecordingState.jsx';
import { TranscriptEditor } from './TranscriptEditor.jsx';

const BAR_WEIGHTS = [0.45, 0.8, 1, 0.75, 0.5];

function formatElapsed(seconds) {
  const mins = Math.floor(seconds / 60);
  const secs = seconds % 60;
  return `${mins}:${String(secs).padStart(2, '0')}`;
}

export function VoiceControls({ language = 'hi', onParsed, onError }) {
  const browserSupported = isBrowserVoiceSupported();
  const livePreviewSupported = isLiveSpeechPreviewSupported();

  const [voiceStatus, setVoiceStatus] = useState(null);
  const [permissionState, setPermissionState] = useState('prompt');
  const [recordingState, setRecordingState] = useState('idle');
  const [voiceError, setVoiceError] = useState('');
  const [transcript, setTranscript] = useState(null);
  const [detectedLanguage, setDetectedLanguage] = useState(null);

  const [liveFinal, setLiveFinal] = useState('');
  const [liveInterim, setLiveInterim] = useState('');
  const [audioLevel, setAudioLevel] = useState(0);
  const [elapsedSec, setElapsedSec] = useState(0);

  const recorderRef = useRef(null);
  const livePreviewRef = useRef(null);
  const liveCombinedRef = useRef('');
  const timerRef = useRef(null);

  useEffect(() => {
    let active = true;
    getVoiceStatus()
      .then((status) => {
        if (active) setVoiceStatus(status);
      })
      .catch(() => {
        if (active) {
          setVoiceStatus({
            configured: false,
            message: 'Speech recognition is not configured.',
          });
        }
      });
    return () => {
      active = false;
      if (timerRef.current) clearInterval(timerRef.current);
      if (livePreviewRef.current) {
        livePreviewRef.current.abort();
        livePreviewRef.current = null;
      }
      if (recorderRef.current) {
        recorderRef.current.cancel().catch(() => {});
        recorderRef.current = null;
      }
    };
  }, []);

  function stopTimer() {
    if (timerRef.current) {
      clearInterval(timerRef.current);
      timerRef.current = null;
    }
  }

  async function handleStartHold() {
    if (!browserSupported || !voiceStatus?.configured || recordingState !== 'idle') {
      return;
    }

    setVoiceError('');
    setLiveFinal('');
    setLiveInterim('');
    liveCombinedRef.current = '';
    setAudioLevel(0);
    setElapsedSec(0);
    setRecordingState('requesting');

    try {
      const rec = await startHoldToTalkRecording({
        onLevel: (lvl) => setAudioLevel(lvl),
      });
      recorderRef.current = rec;
      setPermissionState('granted');
      setRecordingState('recording');

      const startMs = Date.now();
      timerRef.current = setInterval(() => {
        setElapsedSec(Math.floor((Date.now() - startMs) / 1000));
      }, 250);

      if (livePreviewSupported) {
        const speechLang = language === 'en' ? 'en-IN' : 'hi-IN';
        livePreviewRef.current = startLiveSpeechPreview({
          lang: speechLang,
          onUpdate: ({ finalText, interimText, combined }) => {
            setLiveFinal(finalText);
            setLiveInterim(interimText);
            liveCombinedRef.current = combined;
          },
        });
      }
    } catch (err) {
      stopTimer();
      if (err?.code === 'permission_denied') {
        setPermissionState('denied');
      }
      setVoiceError(err?.message || 'Could not start recording');
      setRecordingState('idle');
    }
  }

  async function handleStopHold() {
    const rec = recorderRef.current;
    if (!rec) return;
    recorderRef.current = null;
    stopTimer();
    setAudioLevel(0);

    if (livePreviewRef.current) {
      livePreviewRef.current.stop();
      livePreviewRef.current = null;
    }

    const capturedLiveText = liveCombinedRef.current.trim();
    setRecordingState('transcribing');
    setVoiceError('');

    try {
      const wavBlob = await rec.stop();
      const res = await transcribeAudioBlob(wavBlob);
      const finalTranscript = (res.transcript || '').trim() || capturedLiveText;
      setTranscript(finalTranscript);
      setDetectedLanguage(res.language || (language === 'en' ? 'en' : 'hi'));
      setLiveFinal('');
      setLiveInterim('');
      liveCombinedRef.current = '';
    } catch (err) {
      if (capturedLiveText) {
        setTranscript(capturedLiveText);
        setDetectedLanguage(language === 'en' ? 'en' : 'hi');
        setVoiceError(
          `${err?.message || 'Server transcription failed'} — using live browser transcript below.`
        );
      } else {
        setVoiceError(err?.message || 'Speech transcription failed');
      }
    } finally {
      setRecordingState('idle');
    }
  }

  async function handleCancelRecording() {
    stopTimer();
    setAudioLevel(0);
    setLiveFinal('');
    setLiveInterim('');
    liveCombinedRef.current = '';

    if (livePreviewRef.current) {
      livePreviewRef.current.abort();
      livePreviewRef.current = null;
    }

    const rec = recorderRef.current;
    recorderRef.current = null;
    if (rec) {
      await rec.cancel().catch(() => {});
    }
    setRecordingState('idle');
    setVoiceError('');
  }

  const micDisabled =
    !browserSupported ||
    !voiceStatus?.configured ||
    recordingState === 'requesting' ||
    recordingState === 'transcribing';

  const showLiveBox = recordingState === 'recording' || recordingState === 'transcribing';
  const hasLiveWords = Boolean(liveFinal || liveInterim);

  return (
    <Card
      aria-label="Voice Input"
      title="Hold-to-Talk Voice Input"
      subtitle="Press and hold to speak — words appear live as you talk, then refine before parsing."
      actions={
        voiceStatus ? (
          <Badge tone={voiceStatus.configured ? 'success' : 'warning'}>
            {voiceStatus.configured ? 'Voice Ready' : 'Voice Offline'}
          </Badge>
        ) : null
      }
    >
      <div className="ds-stack ds-stack--sm">
        <MicrophoneButton
          recording={recordingState === 'recording'}
          disabled={micDisabled}
          onStartHold={handleStartHold}
          onStopHold={handleStopHold}
        />

        {showLiveBox && (
          <div
            className={`ds-live-transcript ${recordingState === 'recording' ? 'ds-live-transcript--active' : ''}`}
            aria-live="polite"
            aria-label="Live Speech Transcript"
          >
            <div className="ds-live-header">
              <span>
                {recordingState === 'recording'
                  ? `Listening live (${formatElapsed(elapsedSec)})`
                  : 'Refining transcript with server...'}
              </span>

              {recordingState === 'recording' && (
                <div className="ds-voice-meter" aria-hidden="true">
                  {BAR_WEIGHTS.map((weight, idx) => {
                    const heightPx = Math.max(4, Math.round(4 + audioLevel * 14 * weight));
                    return (
                      <span
                        key={idx}
                        className="ds-voice-bar"
                        style={{ height: `${heightPx}px` }}
                      />
                    );
                  })}
                </div>
              )}
            </div>

            <div className="ds-live-text">
              {hasLiveWords ? (
                <>
                  {liveFinal && <span>{liveFinal} </span>}
                  {liveInterim && <span className="ds-live-interim">{liveInterim}</span>}
                </>
              ) : (
                <span className="ds-live-interim">
                  {recordingState === 'recording'
                    ? 'Speak now... words will write here in real time'
                    : 'Finishing transcription...'}
                </span>
              )}
              <span className="ds-live-cursor" aria-hidden="true" />
            </div>
          </div>
        )}

        <RecordingState
          voiceStatus={voiceStatus}
          browserSupported={browserSupported}
          permissionState={permissionState}
          recordingState={recordingState}
          error={voiceError}
          onCancelRecording={handleCancelRecording}
        />

        <TranscriptEditor
          transcript={transcript}
          detectedLanguage={detectedLanguage}
          onChangeTranscript={setTranscript}
          onParsed={(result, approvedText) => {
            setTranscript(null);
            setDetectedLanguage(null);
            onParsed(result, approvedText);
          }}
          onClear={() => {
            setTranscript(null);
            setDetectedLanguage(null);
          }}
          onError={onError}
        />
      </div>
    </Card>
  );
}
