import type { FinancialOperation } from '../domain/types';
import type { BotMessageEvent } from '../transport/BotTransport';
import type { ParsedBotReply } from './types';

/**
 * Tolerates significant device-vs-Telegram clock drift when outgoingMessageId
 * is unavailable (e.g. send_attempted_unknown). When message IDs exist,
 * Telegram's monotonic server messageId ordering is used instead of wall-clock.
 */
export const DEFAULT_CLOCK_SKEW_TOLERANCE_MS = 2 * 60 * 60 * 1000;

/**
 * Normalizes Unix timestamps into milliseconds.
 * - Values in [1e9, 1e11) are treated as Unix seconds (Telegram raw TL date) -> * 1000.
 * - Values >= 1e11 are treated as milliseconds.
 * - Smaller synthetic values (< 1e9, e.g. unit-test fixtures) are treated as milliseconds as-is.
 */
export function normalizeEpochMs(timestamp: number): number {
  if (!Number.isFinite(timestamp) || timestamp <= 0) {
    return 0;
  }
  if (timestamp >= 1_000_000_000 && timestamp < 100_000_000_000) {
    return Math.round(timestamp * 1000);
  }
  return timestamp;
}

export type MessageMatchResult =
  | { readonly kind: 'none'; readonly matchedLevel: 'none' }
  | {
      readonly kind: 'unique';
      readonly operation: FinancialOperation;
      readonly matchedLevel:
        | 'reply_to_outgoing'
        | 'reply_to_bot_chain'
        | 'edited_message_id'
        | 'bot_order_id'
        | 'attributes_and_timestamp';
    }
  | {
      readonly kind: 'ambiguous';
      readonly candidates: readonly FinancialOperation[];
      readonly matchedLevel: 'reply_to_message' | 'bot_order_id' | 'attributes_and_timestamp';
    };

/**
 * Matches incoming verified bot messages to active operations using strict priority:
 * 1. Original outgoing messageId <-> replyToMessageId (clock-independent)
 * 2. Linked bot reply chain (replyToMessageId in op.botReplyMessageIds) (clock-independent)
 * 2b. Edited message updating an already-linked botReplyMessageId (clock-independent)
 * 3. Trusted BOT_ID check (enforced before calling matchBotMessageToOperation)
 * 4. Bot order ID (#{رقم}) across multi-message & delayed admin review sequences (clock-independent)
 * 5-8. Attribute filtering + Telegram server messageId ordering (preferred)
 *      or normalized ms timestamp fallback with clock-skew tolerance.
 */
export function matchBotMessageToOperation(
  event: BotMessageEvent,
  parsed: ParsedBotReply,
  operations: readonly FinancialOperation[],
  clockSkewToleranceMs: number = DEFAULT_CLOCK_SKEW_TOLERANCE_MS,
): MessageMatchResult {
  const activeCandidates = operations.filter(
    (op) =>
      op.status === 'awaiting' ||
      op.status === 'send_attempted_unknown' ||
      op.status === 'uncertain',
  );

  if (activeCandidates.length === 0) {
    return { kind: 'none', matchedLevel: 'none' };
  }

  // Level 1: Exact Reply to user's outgoingMessageId (independent of device clock)
  if (event.replyToMessageId !== undefined) {
    const outgoingMatches = activeCandidates.filter(
      (op) => op.outgoingMessageId === event.replyToMessageId,
    );
    if (outgoingMatches.length === 1 && outgoingMatches[0]) {
      return {
        kind: 'unique',
        operation: outgoingMatches[0],
        matchedLevel: 'reply_to_outgoing',
      };
    }
    if (outgoingMatches.length > 1) {
      return {
        kind: 'ambiguous',
        candidates: outgoingMatches,
        matchedLevel: 'reply_to_message',
      };
    }

    // Level 2: Reply to an earlier bot message in the same operation's chain
    const chainMatches = activeCandidates.filter((op) =>
      op.botReplyMessageIds.includes(event.replyToMessageId as number),
    );
    if (chainMatches.length === 1 && chainMatches[0]) {
      return {
        kind: 'unique',
        operation: chainMatches[0],
        matchedLevel: 'reply_to_bot_chain',
      };
    }
    if (chainMatches.length > 1) {
      return {
        kind: 'ambiguous',
        candidates: chainMatches,
        matchedLevel: 'reply_to_message',
      };
    }
  }

  // Level 2b: Edited message updating an already-linked botReplyMessageId
  if (event.isEdited) {
    const editMatches = activeCandidates.filter((op) =>
      op.botReplyMessageIds.includes(event.messageId),
    );
    if (editMatches.length === 1 && editMatches[0]) {
      return {
        kind: 'unique',
        operation: editMatches[0],
        matchedLevel: 'edited_message_id',
      };
    }
  }

  // Level 4: Authoritative botOrderId (#{رقم})
  if (parsed.botOrderId !== undefined) {
    const orderMatches = activeCandidates.filter(
      (op) => op.botOrderId === parsed.botOrderId,
    );
    if (orderMatches.length === 1 && orderMatches[0]) {
      return {
        kind: 'unique',
        operation: orderMatches[0],
        matchedLevel: 'bot_order_id',
      };
    }
    if (orderMatches.length > 1) {
      return {
        kind: 'ambiguous',
        candidates: orderMatches,
        matchedLevel: 'bot_order_id',
      };
    }
  }

  // Levels 5-8: Attribute + server messageId ordering (preferred) or clock-skew-safe timestamp
  const inferredServiceType =
    parsed.extractedCardType || parsed.sensitiveCardCode
      ? 'internet_card'
      : parsed.extractedPhone
        ? 'recharge'
        : undefined;

  const normalizedEventMs = normalizeEpochMs(event.timestamp);

  const narrowed = activeCandidates.filter((op) => {
    if (op.outgoingMessageId !== undefined && event.messageId > 0) {
      // Server messageId ordering is monotonic and immune to client-server clock skew
      if (event.messageId < op.outgoingMessageId && !op.botReplyMessageIds.includes(event.messageId)) {
        return false;
      }
    } else {
      const sentAtMs = normalizeEpochMs(op.sendAttemptedAt ?? op.createdAt);
      if (normalizedEventMs > 0 && sentAtMs > 0 && normalizedEventMs < sentAtMs - clockSkewToleranceMs) {
        return false;
      }
    }

    if (parsed.extractedPhone && op.phoneNumber && parsed.extractedPhone !== op.phoneNumber) {
      return false;
    }
    if (
      parsed.extractedAmount !== undefined &&
      op.amount !== undefined &&
      parsed.extractedAmount !== op.amount
    ) {
      return false;
    }
    if (parsed.extractedCardType && op.cardType && parsed.extractedCardType !== op.cardType) {
      return false;
    }
    if (inferredServiceType && op.serviceType !== inferredServiceType) {
      return false;
    }
    return true;
  });

  if (narrowed.length === 1 && narrowed[0]) {
    return {
      kind: 'unique',
      operation: narrowed[0],
      matchedLevel: 'attributes_and_timestamp',
    };
  }

  if (narrowed.length > 1) {
    return {
      kind: 'ambiguous',
      candidates: narrowed,
      matchedLevel: 'attributes_and_timestamp',
    };
  }

  return { kind: 'none', matchedLevel: 'none' };
}
