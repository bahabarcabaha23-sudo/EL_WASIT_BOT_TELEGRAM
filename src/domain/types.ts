import type { InlineButton } from '../transport/BotTransport';

export type InternetCardType = 'ADSL' | 'Fibre' | '4G';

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
  readonly source: BotChatMessageSource;
}

export type ChatSyncReason =
  | 'initial'
  | 'chat_opened'
  | 'reconnect'
  | 'gap'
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
