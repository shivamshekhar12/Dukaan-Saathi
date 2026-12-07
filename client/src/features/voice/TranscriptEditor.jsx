import React, { useState } from 'react';
import { Sparkles } from 'lucide-react';
import { Badge } from '../../components/Badge.jsx';
import { Button } from '../../components/Button.jsx';
import { Card } from '../../components/Card.jsx';
import { FormField } from '../../components/FormField.jsx';
import { StateBanner } from '../../components/StateBanner.jsx';
import { commandService } from '../../services/commandService.js';

const SMART_QUICK_COMMANDS = [
  'Add customer Ramesh 9876543210',
  'Kis kis ka udhaar baaki hai?',
  'Aaj ka hisaab batao',
  'Undo last transaction',
  'What can you do?',
];

export function TranscriptEditor({
  transcript = '',
  currentView = 'commands',
  inputSource = 'typed',
  detectedLanguage,
  onChangeTranscript,
  onParsed,
  onClear,
  onError,
}) {
  const [parsing, setParsing] = useState(false);
  const [localError, setLocalError] = useState('');

  const safeValue = transcript ?? '';

  async function runParse(textToParse, sourceOverride) {
    const trimmed = String(textToParse || '').trim();
    if (!trimmed || parsing) return;
    const effectiveSource = sourceOverride || inputSource || 'typed';
    setParsing(true);
    setLocalError('');
    try {
      const result = await commandService.parseCommand(trimmed, { currentView });
      onParsed(result, trimmed, { source: effectiveSource });
    } catch (err) {
      const msg = err?.message || 'Failed to parse command';
      setLocalError(msg);
      onError(err);
    } finally {
      setParsing(false);
    }
  }

  async function handleParseTranscript(e) {
    e.preventDefault();
    await runParse(safeValue);
  }

  return (
    <Card
      as="form"
      tone="primary"
      onSubmit={handleParseTranscript}
      aria-label="Transcript Editor"
      title="Command Box (Speak or Type)"
      subtitle="Speak using Hold to Speak above, or type/edit your command here and press Enter."
      actions={detectedLanguage ? <Badge tone="info">Language: {detectedLanguage}</Badge> : null}
    >
      <div className="ds-stack ds-stack--sm">
        <FormField id="voice-transcript-input" label="Command / Transcript">
          <textarea
            id="voice-transcript-input"
            className="ds-textarea"
            value={safeValue}
            onChange={(e) => {
              const nextVal = e.target.value;
              onChangeTranscript(nextVal, safeValue === '' ? 'typed' : undefined);
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault();
                runParse(safeValue);
              }
            }}
            placeholder="Type or speak e.g. Ramesh ko 500 udhaar, Add customer Suresh 9876543210, or press Enter to run..."
            disabled={parsing}
          />
        </FormField>

        {localError && <StateBanner kind="error" message={localError} />}

        <div className="ds-actions">
          <Button
            type="submit"
            variant="primary"
            loading={parsing}
            disabled={!safeValue.trim()}
          >
            {parsing ? 'Understanding...' : 'Run Command'}
          </Button>
          <Button
            variant="secondary"
            onClick={onClear}
            disabled={parsing || !safeValue}
          >
            Clear
          </Button>
        </div>

        <div className="ds-stack ds-stack--sm">
          <span className="ds-field-label">Suggested commands:</span>
          <div className="ds-chip-group" role="group" aria-label="Suggested Commands">
            {SMART_QUICK_COMMANDS.map((cmd) => (
              <button
                key={cmd}
                type="button"
                className="ds-chip"
                disabled={parsing}
                onClick={() => {
                  onChangeTranscript(cmd, 'typed');
                  runParse(cmd, 'typed');
                }}
              >
                <Sparkles size={13} aria-hidden="true" />
                <span>{cmd}</span>
              </button>
            ))}
          </div>
        </div>
      </div>
    </Card>
  );
}
