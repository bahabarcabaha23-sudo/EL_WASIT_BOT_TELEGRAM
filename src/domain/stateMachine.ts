import type { BotInteractivePrompt, FinancialOperation, OperationStatus } from './types';

const ALLOWED_TRANSITIONS: Record<OperationStatus, readonly OperationStatus[]> = {
  draft: ['confirming', 'cancelled_before_send'],
  confirming: ['sending', 'draft', 'cancelled_before_send'],
  sending: ['awaiting', 'send_attempted_unknown', 'uncertain'],
  send_attempted_unknown: ['awaiting', 'uncertain', 'success', 'failed'],
  awaiting: ['success', 'failed', 'uncertain'],
  uncertain: ['success', 'failed'],
  success: [],
  failed: [],
  cancelled_before_send: [],
};

export class InvalidStateTransitionError extends Error {
  readonly fromStatus: OperationStatus;
  readonly toStatus: OperationStatus;

  constructor(fromStatus: OperationStatus, toStatus: OperationStatus) {
    super(`Invalid operation state transition from "${fromStatus}" to "${toStatus}"`);
    this.name = 'InvalidStateTransitionError';
    this.fromStatus = fromStatus;
    this.toStatus = toStatus;
  }
}

export function canTransitionOperation(
  from: OperationStatus,
  to: OperationStatus,
): boolean {
  return ALLOWED_TRANSITIONS[from].includes(to);
}

export function isUnresolvedOperationStatus(status: OperationStatus): boolean {
  return (
    status === 'sending' ||
    status === 'awaiting' ||
    status === 'send_attempted_unknown' ||
    status === 'uncertain'
  );
}

export function isTerminalOperationStatus(status: OperationStatus): boolean {
  return (
    status === 'success' ||
    status === 'failed' ||
    status === 'cancelled_before_send'
  );
}

export interface OperationTransitionPatch {
  readonly updatedAt?: number;
  readonly sendAttemptedAt?: number;
  readonly outgoingMessageId?: number;
  readonly botOrderId?: number;
  readonly botReplyMessageIds?: readonly number[];
  readonly rawBotReplies?: readonly string[];
  readonly sensitiveCardCode?: string;
  readonly pendingBotPrompt?: BotInteractivePrompt | null;
  readonly statusSummaryAr?: string;
  readonly uncertaintyReasonAr?: string;
  readonly duplicateWarningAcknowledged?: boolean;
}

export function transitionOperation(
  operation: FinancialOperation,
  nextStatus: OperationStatus,
  patch: OperationTransitionPatch = {},
): FinancialOperation {
  if (!canTransitionOperation(operation.status, nextStatus)) {
    throw new InvalidStateTransitionError(operation.status, nextStatus);
  }

  return {
    ...operation,
    status: nextStatus,
    updatedAt: patch.updatedAt ?? Date.now(),
    sendAttemptedAt: patch.sendAttemptedAt ?? operation.sendAttemptedAt,
    outgoingMessageId: patch.outgoingMessageId ?? operation.outgoingMessageId,
    botOrderId: patch.botOrderId ?? operation.botOrderId,
    botReplyMessageIds: patch.botReplyMessageIds ?? operation.botReplyMessageIds,
    rawBotReplies: patch.rawBotReplies ?? operation.rawBotReplies,
    sensitiveCardCode: patch.sensitiveCardCode ?? operation.sensitiveCardCode,
    pendingBotPrompt:
      patch.pendingBotPrompt === null
        ? undefined
        : (patch.pendingBotPrompt ?? operation.pendingBotPrompt),
    statusSummaryAr: patch.statusSummaryAr ?? operation.statusSummaryAr,
    uncertaintyReasonAr:
      patch.uncertaintyReasonAr !== undefined
        ? patch.uncertaintyReasonAr
        : operation.uncertaintyReasonAr,
    duplicateWarningAcknowledged:
      patch.duplicateWarningAcknowledged ?? operation.duplicateWarningAcknowledged,
  };
}
