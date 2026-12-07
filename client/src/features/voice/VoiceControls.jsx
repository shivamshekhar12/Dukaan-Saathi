import React, { useEffect, useRef, useState } from 'react';
import { Globe, Mic, Square } from 'lucide-react';
import { Badge } from '../../components/Badge.jsx';
import { Button } from '../../components/Button.jsx';
import { Card } from '../../components/Card.jsx';
import { IS_FIREBASE_MODE } from '../../services/firebaseClient.js';
import { isBrowserGeminiConfigured } from '../../services/geminiKeyStorage.js';
import {
  SPEECH_LANGUAGES,
  getPreferredSpeechLocale,
  setPreferredSpeechLocale,
} from '../../services/languageCatalog.js';
import {
  getVoiceStatus,
  isBrowserVoiceSupported,
  isLiveSpeechPreviewSupported,
  isMobileBrowser,
  isSecureContextForVoice,
  startHoldToTalkRecording,
  startLiveSpeechPreview,
  transcribeAudioBlob,
} from '../../services/voiceService.js';
import {
  detectResponseLocale,
  stopVoiceReply,
} from '../../services/voiceResponder.js';
import { RecordingState } from './RecordingState.jsx';
import { TranscriptEditor } from './TranscriptEditor.jsx';

const BAR_WEIGHTS = [0.45, 0.8, 1, 0.75, 0.5];

const ASSISTANT_STATE_META = {
  idle: { label: 'Idle', tone: 'neutral', text: 'Ready to listen — tap the mic button and speak.' },
  listening: { label: 'Listening', tone: 'error', text: 'Listening to your voice...' },
  processing: { label: 'Processing', tone: 'info', text: 'Understanding your command...' },
  clarification: { label: 'Clarification', tone: 'warning', text: 'Asking for missing details...' },
  confirmation: { label: 'Confirmation', tone: 'info', text: 'Review transaction details before saving.' },
  success: { label: 'Success', tone: 'success', text: 'Transaction saved successfully.' },
  error: { label: 'Error', tone: 'error', text: 'Something went wrong — you can retry or type below.' },
};

function formatElapsed(seconds) {
  const mins = Math.floor(seconds / 60);
  const secs = seconds % 60;
  return `${mins}:${String(secs).padStart(2, '0')}`;
}

export function VoiceControls({
  language = 'hi',
  currentView = 'commands',
  assistantState = 'idle',
  externalMicSignal = 0,
  onListeningStateChange,
  onParsed,
  onError,
}) {
  const browserSupported = isBrowserVoiceSupported();
  const livePreviewSupported = isLiveSpeechPreviewSupported();
  const secureContext = isSecureContextForVoice();

  const [voiceStatus, setVoiceStatus] = useState(null);
  const [permissionState, setPermissionState] = useState('prompt');
  const [recordingState, setRecordingState] = useState('idle');
  const [voiceError, setVoiceError] = useState('');
  const [transcript, setTranscript] = useState('');
  const [inputSource, setInputSource] = useState('typed');
  const [detectedLanguage, setDetectedLanguage] = useState(null);
  const [speechLocale, setSpeechLocale] = useState(() => getPreferredSpeechLocale(language));

  const [liveFinal, setLiveFinal] = useState('');
  const [liveInterim, setLiveInterim] = useState('');
  const [audioLevel, setAudioLevel] = useState(0);
  const [elapsedSec, setElapsedSec] = useState(0);

  const recorderRef = useRef(null);
  const livePreviewRef = useRef(null);
  const liveCombinedRef = useRef('');
  const timerRef = useRef(null);
  const prevSignalRef = useRef(externalMicSignal);

  useEffect(() => {
    onListeningStateChange?.(recordingState === 'recording' || recordingState === 'requesting');
  }, [recordingState, onListeningStateChange]);

  useEffect(() => {
    if (externalMicSignal > 0 && externalMicSignal !== prevSignalRef.current) {
      prevSignalRef.current = externalMicSignal;
      if (recordingState === 'recording') {
        handleStopListening();
      } else if (recordingState === 'idle') {
        handleStartListening();
      }
    }
  }, [externalMicSignal]);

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

  function finalizeSpeechTranscript(text) {
    const clean = String(text || '').trim();
    if (clean) {
      setTranscript(clean);
      setInputSource('voice');
      setDetectedLanguage(speechLocale);
    }
    setLiveFinal('');
    setLiveInterim('');
    liveCombinedRef.current = '';
  }

  async function handleStartListening() {
    const useDirectSpeechOnly = IS_FIREBASE_MODE || voiceStatus?.provider === 'browser_speech';
    const canListen = useDirectSpeechOnly ? livePreviewSupported : browserSupported;
    if (!secureContext || !canListen || !voiceStatus?.configured || recordingState !== 'idle') {
      return;
    }

    stopVoiceReply();
    setVoiceError('');
    setLiveFinal('');
    setLiveInterim('');
    liveCombinedRef.current = '';
    setAudioLevel(0);
    setElapsedSec(0);

    const startElapsedTimer = () => {
      const startMs = Date.now();
      timerRef.current = setInterval(() => {
        setElapsedSec(Math.floor((Date.now() - startMs) / 1000));
      }, 1000);
    };

    // On Firebase Spark (or browser-only speech mode), start SpeechRecognition synchronously
    // inside the user gesture without opening getUserMedia/AudioContext — this avoids
    // Android/iOS exclusive microphone locks and satisfies iOS Safari gesture rules.
    if (useDirectSpeechOnly) {
      let hadError = false;
      const preview = startLiveSpeechPreview({
        lang: speechLocale,
        onUpdate: ({ finalText, interimText, combined }) => {
          setLiveFinal(finalText);
          setLiveInterim(interimText);
          liveCombinedRef.current = combined;
        },
        onError: (err) => {
          hadError = true;
          stopTimer();
          livePreviewRef.current = null;
          setRecordingState('idle');
          if (err?.code === 'not-allowed' || err?.code === 'service-not-allowed') {
            setPermissionState('denied');
          }
          setVoiceError(err?.message || 'Speech recognition failed');
        },
        onEnd: (finalCombined) => {
          stopTimer();
          livePreviewRef.current = null;
          setRecordingState('idle');
          if (!hadError) {
            finalizeSpeechTranscript(finalCombined || liveCombinedRef.current);
          }
        },
      });

      if (preview) {
        livePreviewRef.current = preview;
        setPermissionState('granted');
        setRecordingState('recording');
        startElapsedTimer();
      }
      return;
    }

    setRecordingState('requesting');
    try {
      const rec = await startHoldToTalkRecording({
        onLevel: (lvl) => setAudioLevel(lvl),
      });
      recorderRef.current = rec;
      setPermissionState('granted');
      setRecordingState('recording');
      startElapsedTimer();

      // Only run concurrent browser preview on desktop; mobile OSes lock mic exclusively.
      if (livePreviewSupported && !isMobileBrowser()) {
        livePreviewRef.current = startLiveSpeechPreview({
          lang: speechLocale,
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

  async function handleStopListening() {
    stopTimer();
    setAudioLevel(0);

    const rec = recorderRef.current;
    recorderRef.current = null;

    if (!rec && livePreviewRef.current) {
      const preview = livePreviewRef.current;
      livePreviewRef.current = null;
      setRecordingState('transcribing');
      const finalText = await preview.stop();
      finalizeSpeechTranscript(finalText || liveCombinedRef.current);
      setRecordingState('idle');
      return;
    }

    if (!rec) return;

    let capturedLiveText = liveCombinedRef.current.trim();
    if (livePreviewRef.current) {
      const preview = livePreviewRef.current;
      livePreviewRef.current = null;
      const stoppedText = await preview.stop();
      capturedLiveText = (stoppedText || capturedLiveText).trim();
    }

    setRecordingState('transcribing');
    setVoiceError('');

    try {
      const wavBlob = await rec.stop();
      const res = await transcribeAudioBlob(wavBlob);
      const finalTranscript = (res.transcript || '').trim() || capturedLiveText;
      setTranscript(finalTranscript);
      setInputSource(finalTranscript ? 'voice' : 'typed');
      setDetectedLanguage(res.language || speechLocale);
      setLiveFinal('');
      setLiveInterim('');
      liveCombinedRef.current = '';
    } catch (err) {
      if (capturedLiveText) {
        setTranscript(capturedLiveText);
        setInputSource('voice');
        setDetectedLanguage(speechLocale);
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

  function handleToggleListening() {
    if (recordingState === 'recording') {
      handleStopListening();
    } else if (recordingState === 'idle') {
      handleStartListening();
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

  const effectiveVoiceSupported =
    IS_FIREBASE_MODE || voiceStatus?.provider === 'browser_speech'
      ? livePreviewSupported
      : browserSupported;

  const micDisabled =
    !secureContext ||
    !effectiveVoiceSupported ||
    !voiceStatus?.configured ||
    recordingState === 'requesting' ||
    recordingState === 'transcribing';

  const effectiveState =
    recordingState === 'recording'
      ? 'listening'
      : recordingState === 'transcribing' || recordingState === 'requesting'
        ? 'processing'
        : voiceError
          ? 'error'
          : assistantState;

  const stateMeta = ASSISTANT_STATE_META[effectiveState] || ASSISTANT_STATE_META.idle;
  const showLiveBox = recordingState === 'recording' || recordingState === 'transcribing';
  const hasLiveWords = Boolean(liveFinal || liveInterim);

  return (
    <>
      <Card
        aria-label="Voice Input"
        title="Voice Assistant"
        subtitle={stateMeta.text}
        actions={
          <div className="ds-actions">
            <Badge tone={stateMeta.tone}>{stateMeta.label}</Badge>
            {voiceStatus && (
              <Badge tone={voiceStatus.configured ? 'success' : 'warning'}>
                {voiceStatus.configured ? 'Voice Ready' : 'Voice Offline'}
              </Badge>
            )}
            {isBrowserGeminiConfigured() && <Badge tone="info">Gemini Multilingual</Badge>}
            <Button
              type="button"
              size="sm"
              variant={recordingState === 'recording' ? 'danger' : 'primary'}
              disabled={micDisabled}
              onClick={handleToggleListening}
            >
              {recordingState === 'recording' ? (
                <>
                  <Square size={14} aria-hidden="true" />
                  <span>Stop Mic</span>
                </>
              ) : (
                <>
                  <Mic size={14} aria-hidden="true" />
                  <span>Speak</span>
                </>
              )}
            </Button>
          </div>
        }
      >
        <div className="ds-stack ds-stack--sm">
          <div className="ds-row">
            <label htmlFor="voice-locale-select" className="ds-actions ds-muted">
              <Globe size={15} aria-hidden="true" />
              <span>Voice Language:</span>
            </label>
            <select
              id="voice-locale-select"
              className="ds-select ds-select--filter"
              value={speechLocale}
              disabled={recordingState !== 'idle'}
              onChange={(e) => {
                const next = e.target.value;
                setSpeechLocale(next);
                setPreferredSpeechLocale(next);
              }}
            >
              <optgroup label="Indian Languages">
                {SPEECH_LANGUAGES.filter((l) => l.group === 'indian').map((l) => (
                  <option key={l.code} value={l.code}>
                    {l.label}
                  </option>
                ))}
              </optgroup>
              <optgroup label="Global Languages">
                {SPEECH_LANGUAGES.filter((l) => l.group === 'international').map((l) => (
                  <option key={l.code} value={l.code}>
                    {l.label}
                  </option>
                ))}
              </optgroup>
            </select>
          </div>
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
            browserSupported={effectiveVoiceSupported}
            secureContext={secureContext}
            permissionState={permissionState}
            recordingState={recordingState}
            error={voiceError}
            onCancelRecording={handleCancelRecording}
            onRetry={() => {
              setPermissionState('prompt');
              setVoiceError('');
              handleStartListening();
            }}
            onClearError={() => {
              setPermissionState('prompt');
              setVoiceError('');
            }}
          />
        </div>
      </Card>

      <TranscriptEditor
        transcript={transcript}
        currentView={currentView}
        inputSource={inputSource}
        detectedLanguage={detectedLanguage}
        onChangeTranscript={(nextText, nextSource) => {
          setTranscript(nextText);
          if (nextSource) {
            setInputSource(nextSource);
          } else if (!nextText.trim()) {
            setInputSource('typed');
          }
        }}
        onParsed={(result, approvedText, meta) => {
          const resolvedLocale = detectResponseLocale(approvedText, speechLocale);
          setTranscript('');
          setInputSource('typed');
          setDetectedLanguage(null);
          onParsed(result, approvedText, {
            source: meta?.source || 'typed',
            locale: resolvedLocale,
          });
        }}
        onClear={() => {
          setTranscript('');
          setInputSource('typed');
          setDetectedLanguage(null);
        }}
        onError={onError}
      />
    </>
  );
}
