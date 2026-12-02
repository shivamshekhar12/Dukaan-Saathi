import React, { useState } from 'react';
import { Sparkles } from 'lucide-react';
import { Button } from '../../components/Button.jsx';
import { Card } from '../../components/Card.jsx';
import { FormField } from '../../components/FormField.jsx';
import { commandService } from '../../services/commandService.js';

const SMART_QUICK_COMMANDS = [
  'Add customer Ramesh 9876543210',
  'Kis kis ka udhaar baaki hai?',
  'Aaj ka hisaab batao',
  'Undo last transaction',
  'What can you do?',
];

export function CommandInput({ onParsed, onError }) {
  const [text, setText] = useState('');
  const [parsing, setParsing] = useState(false);

  async function runCommandText(raw) {
    const trimmed = raw.trim();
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

  async function handleSubmit(e) {
    e.preventDefault();
    await runCommandText(text);
  }

  return (
    <Card
      aria-label="Typed Command Input"
      tone="primary"
      title="Intelligent Assistant (Typed or Voice)"
      subtitle="Add customers, record udhaar/sales, check who owes you, undo entries, change settings, or navigate by voice or text."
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
            placeholder="e.g. Add customer Suresh 9876543210, or Ramesh ko 500 udhaar"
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
          {parsing ? 'Understanding...' : 'Run Assistant Command'}
        </Button>

        <div className="ds-stack ds-stack--sm">
          <span className="ds-field-label">Try smart commands:</span>
          <div className="ds-chip-group" role="group" aria-label="Smart Assistant Shortcuts">
            {SMART_QUICK_COMMANDS.map((cmd) => (
              <button
                key={cmd}
                type="button"
                className="ds-chip"
                disabled={parsing}
                onClick={() => {
                  setText(cmd);
                  runCommandText(cmd);
                }}
              >
                <Sparkles size={13} aria-hidden="true" />
                <span>{cmd}</span>
              </button>
            ))}
          </div>
        </div>
      </form>
    </Card>
  );
}
