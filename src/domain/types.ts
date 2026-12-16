import type { InlineButton } from '../transport/BotTransport';

export type OperatorId = 'ooredoo' | 'mobilis' | 'djezzy';

export type ServiceType = 'recharge' | 'internet_card';

export type InternetCardType = 'ADSL' | 'Fibre' | '4G';

export type OperationStatus =
  | 'draft'
  | 'confirming'
  | 'sending'
  | 'awaiting'
  | 'send_attempted_unknown'
  | 'success'
  | 'failed'
  | 'uncertain'
  | 'cancelled_before_send';

export interface AmountBounds {
  readonly min?: number;
  readonly max?: number;
  readonly source: 'documented' | 'bot';
}

export interface BotInteractivePrompt {
  readonly kind: 'confirm_order' | 'duplicate_3min' | 'ooredoo_debt' | 'card_step';
  readonly messageId: number;
  readonly promptText: string;
  readonly buttons: readonly InlineButton[];
}

export interface FinancialOperation {
  readonly id: string;
  readonly clientRequestId: string;
  readonly serviceType: ServiceType;
  readonly operator: OperatorId;
  readonly phoneNumber?: string;
  readonly amount?: number;
  readonly cardType?: InternetCardType;
  readonly offerId?: string;
  readonly offerLabel?: string;
  readonly status: OperationStatus;
  readonly createdAt: number;
  readonly updatedAt: number;
  readonly sendAttemptedAt?: number;
  readonly outgoingMessageId?: number;
  readonly botOrderId?: number;
  readonly botReplyMessageIds: readonly number[];
  readonly rawBotReplies: readonly string[];
  readonly sensitiveCardCode?: string;
  readonly pendingBotPrompt?: BotInteractivePrompt;
  readonly statusSummaryAr: string;
  readonly uncertaintyReasonAr?: string;
  readonly duplicateWarningAcknowledged: boolean;
}

export interface OperationDraftInput {
  readonly serviceType: ServiceType;
  readonly operator: OperatorId;
  readonly phoneNumber?: string;
  readonly amount?: number;
  readonly cardType?: InternetCardType;
  readonly offerId?: string;
  readonly offerLabel?: string;
  readonly amountBounds?: AmountBounds;
}
