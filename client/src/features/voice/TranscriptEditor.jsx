import React, { useState } from 'react';
import { Badge } from '../../components/Badge.jsx';
import { Button } from '../../components/Button.jsx';
import { Card } from '../../components/Card.jsx';
import { FormField } from '../../components/FormField.jsx';
import { commandService } from '../../services/commandService.js';

export function TranscriptEditor({
  transcript,
  detectedLanguage,
  onChangeTranscript,
  onParsed,
  onClear,
  onError,
}) {
  const [parsing, setParsing] = useState(false);

  if (transcript === null) return null;

  async function handleParseTranscript(e) {
    e.preventDefault();
    const trimmed = transcript.trim();
    if (!trimmed || parsing) return;
    setParsing(true);
    try {
      const result = await commandService.parseCommand(trimmed);
      onParsed(result, trimmed);
    } catch (err) {
      onError(err);
    } finally {
      setParsing(false);
    }
  }

  return (
    <Card
      as="form"
      tone="subtle"
      onSubmit={handleParseTranscript}
      aria-label="Transcript Editor"
      title="Edit Transcript Before Parsing"
      actions={detectedLanguage ? <Badge tone="info">Language: {detectedLanguage}</Badge> : null}
    >
      <div className="ds-stack ds-stack--sm">
        <FormField id="voice-transcript-input" label="Transcript">
          <textarea
            id="voice-transcript-input"
            className="ds-textarea"
            value={transcript}
            onChange={(e) => onChangeTranscript(e.target.value)}
            placeholder="Review or edit transcript before sending to parser..."
            disabled={parsing}
          />
        </FormField>

        <div className="ds-actions">
          <Button
            type="submit"
            variant="primary"
            loading={parsing}
            disabled={!transcript.trim()}
          >
            {parsing ? 'Parsing...' : 'Parse Transcript'}
          </Button>
          <Button
            variant="secondary"
            onClick={onClear}
            disabled={parsing}
          >
            Clear
          </Button>
        </div>
      </div>
    </Card>
  );
}
