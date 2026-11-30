import React, { useState } from 'react';
import { Button } from '../../components/Button.jsx';
import { StateBanner } from '../../components/StateBanner.jsx';
import { transactionService } from '../../services/transactionService.js';

export function ExportTransactionsButton() {
  const [exporting, setExporting] = useState(false);
  const [error, setError] = useState('');

  async function handleExport() {
    setExporting(true);
    setError('');
    try {
      await transactionService.exportTransactionsCsv();
    } catch (err) {
      setError(err?.message || 'Failed to export CSV');
    } finally {
      setExporting(false);
    }
  }

  return (
    <div className="ds-stack ds-stack--sm">
      <Button
        variant="secondary"
        onClick={handleExport}
        loading={exporting}
      >
        {exporting ? 'Exporting...' : 'Export Store CSV'}
      </Button>
      {error && <StateBanner kind="error" message={error} />}
    </div>
  );
}
