import type { TelegramAuthErrorCode } from '../utils/authErrors';

export type ConnectionStatus =
  | 'disconnected'
  | 'connecting'
  | 'connected'
  | 'reconnecting'
  | 'offline'
  | 'session_expired'
  | 'error';

export type AuthMethod = 'qr' | 'phone';

export interface BotIdentityMismatchInfo {
  readonly botUsername: string;
  readonly expectedBotId: number;
  readonly resolvedBotId: number;
  readonly peerType: 'user' | 'chat';
  readonly isBot?: boolean;
  readonly resolvedUsername?: string | null;
}

export interface BotDialogCandidate {
  readonly id: number;
  readonly displayName: string;
  readonly username?: string;
  readonly isBot: boolean;
  readonly isTelegramVerified?: boolean;
  readonly source: 'dialog' | 'search' | 'manual';
}

export interface BotSelectionTarget {
  readonly id?: number;
  readonly username?: string;
  readonly expectedBotId?: number;
  readonly displayName?: string;
  readonly source?: 'dialog' | 'search' | 'manual' | 'configured';
}

export type BotSelectionErrorCode =
  | 'NOT_AUTHENTICATED'
  | 'BOT_NOT_FOUND'
  | 'NOT_A_BOT'
  | 'BOT_IDENTITY_MISMATCH'
  | 'INVALID_USERNAME'
  | 'NETWORK_ERROR'
  | 'UPDATES_START_FAILED';

export type BotSelectionResult =
  | {
      readonly ok: true;
      readonly bot: {
        readonly id: number;
        readonly displayName: string;
        readonly username?: string;
        readonly isTelegramVerified?: boolean;
        readonly source: 'dialog' | 'search' | 'manual' | 'configured';
        readonly verifiedAt: number;
      };
    }
  | {
      readonly ok: false;
      readonly errorCode: BotSelectionErrorCode;
      readonly errorMessageAr: string;
      readonly botMismatch?: BotIdentityMismatchInfo;
    };

export interface BotSearchResult {
  readonly ok: boolean;
  readonly bots: readonly BotDialogCandidate[];
  readonly unavailable?: boolean;
  readonly errorMessageAr?: string;
}

export type BotVerificationState = 'none' | 'verified' | 'mismatch' | 'error';

export type AuthState =
  | { readonly kind: 'awaiting_consent' }
  | { readonly kind: 'unauthenticated' }
  | { readonly kind: 'qr_loading' }
  | { readonly kind: 'qr_ready'; readonly qrUrl: string; readonly expiresAt: number }
  | { readonly kind: 'qr_scanned' }
  | { readonly kind: 'sending_phone_code'; readonly phoneNumber: string }
  | {
      readonly kind: 'awaiting_phone_code';
      readonly phoneNumber: string;
      readonly errorMessageAr?: string;
    }
  | { readonly kind: 'verifying_code' }
  | {
      readonly kind: 'awaiting_2fa_password';
      readonly hint?: string;
      readonly errorMessageAr?: string;
    }
  | { readonly kind: 'authenticated'; readonly user: UserProfile }
  | {
      readonly kind: 'error';
      readonly code: TelegramAuthErrorCode;
      readonly messageAr: string;
      readonly botMismatch?: BotIdentityMismatchInfo;
    };

export interface BotIdentityConfig {
  readonly expectedBotId: number | null;
  readonly botUsername: string | null;
  readonly displayName?: string | null;
}

export interface UserProfile {
  readonly id: number;
  readonly displayName: string;
  readonly username?: string;
}

export type BotButtonKind = 'callback' | 'reply_text' | 'url' | 'copy' | 'unsupported';

export interface InlineButton {
  readonly text: string;
  readonly kind?: BotButtonKind;
  readonly callbackData?: string;
  readonly url?: string;
  readonly copyText?: string;
  readonly requiresPassword?: boolean;
  readonly unsupportedReasonAr?: string;
}

export type UpdatesReadiness = 'idle' | 'starting' | 'active' | 'error';

export interface TransportHealthInfo {
  readonly connectionStatus: ConnectionStatus;
  readonly updatesReadiness: UpdatesReadiness;
  readonly isUpdatesActive: boolean;
  readonly isBotVerified: boolean;
  readonly botVerificationState?: BotVerificationState;
  readonly lastUpdatesErrorAr?: string;
  readonly lastReceiveErrorAr?: string;
  readonly lastReconnectErrorAr?: string;
  readonly lastSyncAt?: number;
}

export interface BotOutgoingMessage {
  readonly clientRequestId: string;
  readonly text: string;
  readonly createdAt: number;
  readonly replyToMessageId?: number;
}

export interface BotMessageEvent {
  readonly updateId: string;
  readonly messageId: number;
  readonly chatId: number;
  readonly senderId: number;
  readonly isBotVerified: boolean;
  readonly text: string;
  readonly replyToMessageId?: number;
  readonly inlineButtons?: ReadonlyArray<readonly InlineButton[]>;
  readonly replyKeyboard?: ReadonlyArray<readonly InlineButton[]>;
  readonly replyKeyboardHide?: boolean;
  readonly replyKeyboardOneTime?: boolean;
  readonly replyKeyboardPlaceholder?: string;
  readonly timestamp: number;
  readonly isEdited: boolean;
}

export interface ChatHistoryMessage extends BotMessageEvent {
  readonly isOutgoing: boolean;
}

export type SendMessageResult =
  | {
      readonly sent: true;
      readonly messageId: number;
      readonly timestamp: number;
      readonly callbackAnswerText?: string;
      readonly callbackAnswerShowAlert?: boolean;
      readonly callbackAnswerUrl?: string;
    }
  | {
      readonly sent: false;
      readonly uncertain: boolean;
      readonly errorCode: string;
      readonly errorMessageAr: string;
    };

export interface LogoutResult {
  readonly localCleared: boolean;
  readonly remoteRevoked: boolean;
  readonly requiresManualRevoke: boolean;
  readonly messageAr: string;
}

export interface BotTransport {
  readonly isSimulated?: boolean;
  initialize?(): Promise<void>;
  getConnectionStatus(): ConnectionStatus;
  getHealthInfo?(): TransportHealthInfo;
  subscribeHealth?(listener: (info: TransportHealthInfo) => void): () => void;
  syncUpdates?(): Promise<void>;
  reconnectAndSync?(): Promise<boolean>;
  getAuthState(): AuthState;
  getCurrentUser(): UserProfile | null;
  getBotIdentity(): BotIdentityConfig;
  setExpectedBotId?(botId: number): void;
  trustResolvedBotId?(botId: number): Promise<void>;
  listDialogBots?(): Promise<BotSearchResult>;
  searchTelegramBots?(query: string): Promise<BotSearchResult>;
  resolveBotByUsername?(username: string): Promise<BotSelectionResult>;
  selectBot?(target: BotSelectionTarget): Promise<BotSelectionResult>;
  clearSelectedBot?(): void;
  verifyBotIdentity(resolvedBotId: number): boolean;
  isTrustedBotMessage(event: BotMessageEvent): boolean;
  acceptConsent(): void;
  startQrLogin(): Promise<void>;
  cancelQrLogin(): void;
  sendPhoneCode(phoneNumber: string): Promise<void>;
  submitPhoneCode(code: string): Promise<void>;
  submitTwoFactorPassword(password: string): Promise<void>;
  resetAuthToMethodSelection(): void;
  sendCommand(message: BotOutgoingMessage): Promise<SendMessageResult>;
  clickInlineButton(messageId: number, button: InlineButton): Promise<SendMessageResult>;
  fetchRecentBotMessages(limit?: number): Promise<readonly BotMessageEvent[]>;
  fetchChatHistory?(limit?: number): Promise<readonly ChatHistoryMessage[]>;
  subscribeMessages(listener: (event: BotMessageEvent) => void): () => void;
  subscribeOutgoingMessages?(listener: (event: ChatHistoryMessage) => void): () => void;
  subscribeConnection(listener: (status: ConnectionStatus) => void): () => void;
  subscribeAuthState(listener: (state: AuthState) => void): () => void;
  logout(): Promise<LogoutResult>;
  dispose(): void;
}
