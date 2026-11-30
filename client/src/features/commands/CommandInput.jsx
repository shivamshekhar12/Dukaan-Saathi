import React, { useState } from 'react';
import { Button } from '../../components/Button.jsx';
import { Card } from '../../components/Card.jsx';
import { FormField } from '../../components/FormField.jsx';
import { commandService } from '../../services/commandService.js';

export function CommandInput({ onParsed, onError }) {
  const [text, setText] = useState('');
  const [parsing, setParsing] = useState(false);

  async function handleSubmit(e) {
    e.preventDefault();
    const trimmed = text.trim();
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
      aria-label="Typed Command Input"
      tone="primary"
      title="Typed Command"
      subtitle="Record udhaar, repayment, sale, expense, or ask a question in Hindi, Hinglish, or English."
    >
      <form className="ds-stack ds-stack--sm" onSubmit={handleSubmit}>
        <FormField
          id="command-text"
          label="Enter a command (Hindi, Hinglish, or English)"
        >
          <input
            id="command-text"
            type="text"
            className="ds-input"
            value={text}
            onChange={(e) => setText(e.target.value)}
            placeholder="e.g. Ramesh ko 500 rupaye ka udhaar diya"
            disabled={parsing}
            required
          />
        </FormField>

        <Button
          type="submit"
          variant="primary"
          size="lg"
          fullWidth
          loading={parsing}
          disabled={!text.trim()}
        >
          {parsing ? 'Parsing...' : 'Parse Command'}
        </Button>
      </form>
    </Card>
  );
}
