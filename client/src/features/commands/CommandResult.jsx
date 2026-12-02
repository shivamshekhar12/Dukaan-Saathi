import React from 'react';
import { QueryResultCard } from '../queries/QueryResultCard.jsx';
import { AgentActionCard } from './AgentActionCard.jsx';
import { TransactionModal } from './TransactionModal.jsx';

export function CommandResult({
  result,
  rawText,
  customers,
  user,
  store,
  speechStatus,
  voiceReplyMeta,
  onVoiceReplyState,
  onFollowUpResult,
  onConfirmed,
  onClear,
  onError,
  onNavigate,
  onOpenCustomer,
  onOpenManualModal,
  onWorkspaceChanged,
  onSpeechSettingsChanged,
  onRunCommand,
}) {
  if (!result) return null;

  if (result.intent === 'agent_action' || result.intent === 'insight') {
    return (
      <AgentActionCard
        result={result}
        user={user}
        store={store}
        speechStatus={speechStatus}
        voiceReplyMeta={voiceReplyMeta}
        onVoiceReplyState={onVoiceReplyState}
        onClose={onClear}
        onNavigate={onNavigate}
        onOpenCustomer={onOpenCustomer}
        onOpenManualModal={onOpenManualModal}
        onWorkspaceChanged={onWorkspaceChanged}
        onSpeechSettingsChanged={onSpeechSettingsChanged}
        onRunCommand={onRunCommand}
      />
    );
  }

  if (result.intent === 'query' && result.status === 'ready') {
    return (
      <QueryResultCard
        query={result.query}
        speechStatus={speechStatus}
        voiceReplyMeta={voiceReplyMeta}
        onVoiceReplyState={onVoiceReplyState}
        onOpenCustomer={onOpenCustomer}
        onClose={onClear}
      />
    );
  }

  return (
    <TransactionModal
      result={result}
      rawText={rawText}
      customers={customers}
      speechStatus={speechStatus}
      voiceReplyMeta={voiceReplyMeta}
      onVoiceReplyState={onVoiceReplyState}
      onFollowUpResult={onFollowUpResult}
      onConfirmed={onConfirmed}
      onClose={onClear}
      onError={onError}
    />
  );
}
