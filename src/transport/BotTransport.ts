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
  | { readonly kind: 'error'; readonly code: TelegramAuthErrorCode; readonly messageAr: string };

export interface BotIdentityConfig {
  readonly expectedBotId: number;
  readonly botUsername: string;
}

export interface UserProfile {
  readonly id: number;
  readonly displayName: string;
  readonly username?: string;
}

export interface InlineButton {
  readonly text: string;
  readonly callbackData?: string;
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
  readonly timestamp: number;
  readonly isEdited: boolean;
}

export type SendMessageResult =
  | {
      readonly sent: true;
      readonly messageId: number;
      readonly timestamp: number;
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
  getAuthState(): AuthState;
  getCurrentUser(): UserProfile | null;
  getBotIdentity(): BotIdentityConfig;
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
  subscribeMessages(listener: (event: BotMessageEvent) => void): () => void;
  subscribeConnection(listener: (status: ConnectionStatus) => void): () => void;
  subscribeAuthState(listener: (state: AuthState) => void): () => void;
  logout(): Promise<LogoutResult>;
  dispose(): void;
}
