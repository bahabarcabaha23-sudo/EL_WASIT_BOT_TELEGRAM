import type { FinancialOperation } from '../domain/types';
import type { BotMessageEvent } from '../transport/BotTransport';
import type { ParsedBotReply } from './types';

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
 * Matches incoming verified bot messages to active operations using strict 8-level priority:
 * 1. Original outgoing messageId <-> replyToMessageId
 * 2. Linked bot reply chain (replyToMessageId in op.botReplyMessageIds)
 * 3. Trusted BOT_ID check (enforced before calling matchBotMessageToOperation)
 * 4. Bot order ID (#{رقم}) across multi-message & delayed admin review sequences
 * 5. Phone number
 * 6. Amount / cardType
 * 7. Service type
 * 8. Timestamp ordering fallback (safe ambiguity guard -> marks all candidates uncertain)
 */
export function matchBotMessageToOperation(
  event: BotMessageEvent,
  parsed: ParsedBotReply,
  operations: readonly FinancialOperation[],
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

  // Level 1: Exact Reply to user's outgoingMessageId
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

  // Levels 5-8: Attribute + Timestamp filtering when Reply/OrderId wasn't already linked
  const inferredServiceType =
    parsed.extractedCardType || parsed.sensitiveCardCode
      ? 'internet_card'
      : parsed.extractedPhone
        ? 'recharge'
        : undefined;

  const narrowed = activeCandidates.filter((op) => {
    const sentAt = op.sendAttemptedAt ?? op.createdAt;
    if (event.timestamp < sentAt - 1000) {
      return false;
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
