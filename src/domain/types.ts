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

export type BotChatMessageSource = 'live_update' | 'history_sync' | 'local_send';

export interface BotChatMessage {
  readonly key: string;
  readonly messageId?: number;
  readonly clientRequestId?: string;
  readonly chatId: number;
  readonly senderId: number;
  readonly direction: 'outgoing' | 'incoming';
  readonly text: string;
  readonly sensitiveCardCode?: string;
  readonly replyToMessageId?: number;
  readonly inlineButtons?: ReadonlyArray<readonly InlineButton[]>;
  readonly replyKeyboard?: ReadonlyArray<readonly InlineButton[]>;
  readonly replyKeyboardHide?: boolean;
  readonly replyKeyboardOneTime?: boolean;
  readonly replyKeyboardPlaceholder?: string;
  readonly timestamp: number;
  readonly editedAt?: number;
  readonly isEdited: boolean;
  readonly parseOutcome?: string;
  readonly linkedOperationId?: string;
  readonly source: BotChatMessageSource;
}

export type ChatSyncReason =
  | 'initial'
  | 'chat_opened'
  | 'reconnect'
  | 'gap'
  | 'unresolved_operation'
  | 'manual'
  | 'poll';

export interface ChatSyncState {
  readonly isSyncing: boolean;
  readonly lastSyncAt?: number;
  readonly lastSyncReason?: ChatSyncReason;
  readonly lastSyncErrorAr?: string;
  readonly isPollingActive: boolean;
  readonly unreadCount: number;
}
