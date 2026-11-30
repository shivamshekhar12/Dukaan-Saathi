import React, { useEffect, useRef, useState } from 'react';
import { Badge } from '../../components/Badge.jsx';
import { Card } from '../../components/Card.jsx';
import {
  getVoiceStatus,
  isBrowserVoiceSupported,
  startHoldToTalkRecording,
  transcribeAudioBlob,
} from '../../services/voiceService.js';
import { MicrophoneButton } from './MicrophoneButton.jsx';
import { RecordingState } from './RecordingState.jsx';
import { TranscriptEditor } from './TranscriptEditor.jsx';

export function VoiceControls({ onParsed, onError }) {
  const browserSupported = isBrowserVoiceSupported();
  const [voiceStatus, setVoiceStatus] = useState(null);
  const [permissionState, setPermissionState] = useState('prompt');
  const [recordingState, setRecordingState] = useState('idle');
  const [voiceError, setVoiceError] = useState('');
  const [transcript, setTranscript] = useState(null);
  const [detectedLanguage, setDetectedLanguage] = useState(null);

  const recorderRef = useRef(null);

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
      if (recorderRef.current) {
        recorderRef.current.cancel().catch(() => {});
        recorderRef.current = null;
      }
    };
  }, []);

  async function handleStartHold() {
    if (!browserSupported || !voiceStatus?.configured || recordingState !== 'idle') {
      return;
    }

    setVoiceError('');
    setRecordingState('requesting');
    try {
      const rec = await startHoldToTalkRecording();
      recorderRef.current = rec;
      setPermissionState('granted');
      setRecordingState('recording');
    } catch (err) {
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
    setRecordingState('transcribing');
    setVoiceError('');

    try {
      const wavBlob = await rec.stop();
      const res = await transcribeAudioBlob(wavBlob);
      setTranscript(res.transcript || '');
      setDetectedLanguage(res.language || null);
    } catch (err) {
      setVoiceError(err?.message || 'Speech transcription failed');
    } finally {
      setRecordingState('idle');
    }
  }

  async function handleCancelRecording() {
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

  return (
    <Card
      aria-label="Voice Input"
      title="Hold-to-Talk Voice Input"
      subtitle="Press and hold to record, release to transcribe, then review before parsing."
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
