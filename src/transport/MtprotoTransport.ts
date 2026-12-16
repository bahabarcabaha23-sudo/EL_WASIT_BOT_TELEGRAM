import {
  TelegramClient,
  tl,
  type ConnectionState as MtcuteConnectionState,
  type Message as MtcuteMessage,
  type ParsedReplyMarkup,
} from '@mtcute/web';
import {
  isTelegramSessionExpiredError,
  mapMtcuteErrorToArabic,
} from '../utils/authErrors';
import {
  DEFAULT_MINOAMIN_BOT_ID,
  MTPROTO_SESSION_DB_NAME,
} from '../utils/config';
import type {
  AuthState,
  BotIdentityConfig,
  BotMessageEvent,
  BotOutgoingMessage,
  BotTransport,
  ConnectionStatus,
  InlineButton,
  LogoutResult,
  SendMessageResult,
  UserProfile,
} from './BotTransport';

const utf8Decoder = new TextDecoder();
const utf8Encoder = new TextEncoder();

export interface MtprotoClientUserLike {
  readonly id: number;
  readonly displayName: string;
  readonly username?: string | null;
}

export interface MtprotoClientPeerLike {
  readonly type: 'user' | 'chat';
  readonly id: number;
  readonly isBot?: boolean;
  readonly username?: string | null;
}

export interface MtprotoClientMessageLike {
  readonly id: number;
  readonly chat: { readonly id: number };
  readonly sender: { readonly id: number };
  readonly isOutgoing: boolean;
  readonly text: string;
  readonly date: Date;
  readonly editDate: Date | null;
  readonly replyToMessage?: { readonly id: number | null } | null;
  readonly markup: ParsedReplyMarkup | null;
}

export interface MtprotoSignInQrParams {
  readonly onUrlUpdated: (url: string, expires: Date) => void;
  readonly onQrScanned?: () => void;
  readonly password?: () => Promise<string>;
  readonly invalidPasswordCallback?: () => Promise<void> | void;
  readonly abortSignal?: AbortSignal;
}

export interface MtprotoClientAdapter {
  prepare(): Promise<void>;
  connect(): Promise<void>;
  disconnect(): Promise<void>;
  destroy(): Promise<void>;
  startUpdatesLoop(): Promise<void>;
  getStoredSelf(): Promise<{ readonly userId: number } | null>;
  getMe(): Promise<MtprotoClientUserLike>;
  getPeer(peer: string | number): Promise<MtprotoClientPeerLike>;
  signInQr(params: MtprotoSignInQrParams): Promise<MtprotoClientUserLike>;
  sendCode(phone: string): Promise<{ readonly phoneCodeHash: string } | MtprotoClientUserLike>;
  signIn(params: {
    readonly phone: string;
    readonly phoneCodeHash: string;
    readonly phoneCode: string;
  }): Promise<MtprotoClientUserLike>;
  checkPassword(password: string): Promise<MtprotoClientUserLike>;
  getPasswordHint(): Promise<string | null>;
  sendText(chatId: number, text: string, replyTo?: number): Promise<MtprotoClientMessageLike>;
  getCallbackAnswer(
    chatId: number,
    messageId: number,
    data: Uint8Array,
  ): Promise<void>;
  getHistory(chatId: number, limit: number): Promise<readonly MtprotoClientMessageLike[]>;
  logOut(): Promise<void>;
  onNewMessage(listener: (msg: MtprotoClientMessageLike) => void): () => void;
  onEditMessage(listener: (msg: MtprotoClientMessageLike) => void): () => void;
  onConnectionState(listener: (state: MtcuteConnectionState) => void): () => void;
  onError(listener: (error: Error) => void): () => void;
}

export function createMtcuteWebAdapter(options: {
  readonly apiId: number;
  readonly apiHash: string;
  readonly storageDbName: string;
}): MtprotoClientAdapter {
  const client = new TelegramClient({
    apiId: options.apiId,
    apiHash: options.apiHash,
    storage: options.storageDbName,
  });

  return {
    prepare: () => client.prepare(),
    connect: () => client.connect(),
    disconnect: () => client.disconnect(),
    destroy: () => client.destroy(),
    startUpdatesLoop: () => client.startUpdatesLoop(),
    getStoredSelf: async () => {
      const self = await client.storage.self.fetch();
      return self ? { userId: self.userId } : null;
    },
    getMe: async () => {
      const me = await client.getMe();
      return {
        id: me.id,
        displayName: me.displayName,
        username: me.username,
      };
    },
    getPeer: async (peer) => {
      const resolved = await client.getPeer(peer);
      if (resolved.type === 'user') {
        return {
          type: 'user',
          id: resolved.id,
          isBot: resolved.isBot,
          username: resolved.username,
        };
      }
      return {
        type: 'chat',
        id: resolved.id,
        username: resolved.username,
      };
    },
    signInQr: async (params) => {
      const user = await client.signInQr({
        onUrlUpdated: params.onUrlUpdated,
        onQrScanned: params.onQrScanned,
        password: params.password,
        invalidPasswordCallback: params.invalidPasswordCallback,
        abortSignal: params.abortSignal,
      });
      return {
        id: user.id,
        displayName: user.displayName,
        username: user.username,
      };
    },
    sendCode: async (phone) => {
      const res = await client.sendCode({ phone });
      if ('phoneCodeHash' in res) {
        return { phoneCodeHash: res.phoneCodeHash };
      }
      return {
        id: res.id,
        displayName: res.displayName,
        username: res.username,
      };
    },
    signIn: async (params) => {
      const user = await client.signIn({
        phone: params.phone,
        phoneCodeHash: params.phoneCodeHash,
        phoneCode: params.phoneCode,
      });
      return {
        id: user.id,
        displayName: user.displayName,
        username: user.username,
      };
    },
    checkPassword: async (password) => {
      const user = await client.checkPassword(password);
      return {
        id: user.id,
        displayName: user.displayName,
        username: user.username,
      };
    },
    getPasswordHint: () => client.getPasswordHint(),
    sendText: async (chatId, text, replyTo) => {
      const sent: MtcuteMessage = await client.sendText(
        chatId,
        text,
        replyTo !== undefined ? { replyTo } : undefined,
      );
      return sent;
    },
    getCallbackAnswer: async (chatId, messageId, data) => {
      await client.getCallbackAnswer({
        chatId,
        message: messageId,
        data,
        timeout: 10_000,
        fireAndForget: false,
      });
    },
    getHistory: async (chatId, limit) => {
      return client.getHistory(chatId, { limit });
    },
    logOut: async () => {
      await client.logOut();
    },
    onNewMessage: (listener) => {
      const handler = (msg: MtcuteMessage) => listener(msg);
      client.onNewMessage.add(handler);
      return () => client.onNewMessage.remove(handler);
    },
    onEditMessage: (listener) => {
      const handler = (msg: MtcuteMessage) => listener(msg);
      client.onEditMessage.add(handler);
      return () => client.onEditMessage.remove(handler);
    },
    onConnectionState: (listener) => {
      client.onConnectionState.add(listener);
      return () => client.onConnectionState.remove(listener);
    },
    onError: (listener) => {
      client.onError.add(listener);
      return () => client.onError.remove(listener);
    },
  };
}

export function extractInlineButtonsFromMarkup(
  markup: ParsedReplyMarkup | null | undefined,
): {
  readonly rows: InlineButton[][];
  readonly rawCallbackBytes: Map<string, Uint8Array>;
} | null {
  if (!markup) {
    return null;
  }

  const rawCallbackBytes = new Map<string, Uint8Array>();

  if (markup.type === 'inline') {
    const rows: InlineButton[][] = [];
    for (const row of markup.buttons) {
      const mappedRow: InlineButton[] = [];
      for (const btn of row) {
        if (btn.type._ === 'inlineButtonTypeCallback') {
          const callbackStr = utf8Decoder.decode(btn.type.data);
          rawCallbackBytes.set(callbackStr, btn.type.data);
          mappedRow.push({
            text: btn.text,
            callbackData: callbackStr,
          });
        } else {
          mappedRow.push({
            text: btn.text,
          });
        }
      }
      if (mappedRow.length > 0) {
        rows.push(mappedRow);
      }
    }
    return rows.length > 0 ? { rows, rawCallbackBytes } : null;
  }

  if (markup.type === 'reply') {
    const rows: InlineButton[][] = [];
    for (const row of markup.buttons) {
      const mappedRow: InlineButton[] = [];
      for (const btn of row) {
        if (btn.text) {
          mappedRow.push({ text: btn.text });
        }
      }
      if (mappedRow.length > 0) {
        rows.push(mappedRow);
      }
    }
    return rows.length > 0 ? { rows, rawCallbackBytes } : null;
  }

  return null;
}

export function mapMtcuteMessageToBotEvent(
  msg: MtprotoClientMessageLike,
  isBotVerified: boolean,
  isEditedOverride?: boolean,
): {
  readonly event: BotMessageEvent;
  readonly rawCallbackBytes: Map<string, Uint8Array>;
} {
  const isEdited = isEditedOverride ?? msg.editDate !== null;
  const timestamp = msg.editDate?.getTime() ?? msg.date.getTime();
  const extracted = extractInlineButtonsFromMarkup(msg.markup);

  const event: BotMessageEvent = {
    updateId: `mt-${msg.chat.id}-${msg.id}-${msg.editDate ? msg.editDate.getTime() : 0}`,
    messageId: msg.id,
    chatId: msg.chat.id,
    senderId: msg.sender.id,
    isBotVerified,
    text: msg.text ?? '',
    replyToMessageId: msg.replyToMessage?.id ?? undefined,
    inlineButtons: extracted?.rows,
    timestamp,
    isEdited,
  };

  return {
    event,
    rawCallbackBytes: extracted?.rawCallbackBytes ?? new Map<string, Uint8Array>(),
  };
}

export async function deleteIndexedDbDatabase(dbName: string): Promise<void> {
  if (typeof indexedDB === 'undefined') {
    return;
  }
  await new Promise<void>((resolve) => {
    try {
      const req = indexedDB.deleteDatabase(dbName);
      req.onsuccess = () => resolve();
      req.onerror = () => resolve();
      req.onblocked = () => resolve();
    } catch {
      resolve();
    }
  });
}

interface Deferred<T> {
  readonly promise: Promise<T>;
  resolve: (value: T) => void;
  reject: (reason?: unknown) => void;
}

function createDeferred<T>(): Deferred<T> {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

export interface MtprotoTransportOptions {
  readonly apiId: number;
  readonly apiHash: string;
  readonly expectedBotId?: number;
  readonly botUsername?: string;
  readonly storageDbName?: string;
  readonly clientFactory?: (opts: {
    readonly apiId: number;
    readonly apiHash: string;
    readonly storageDbName: string;
  }) => MtprotoClientAdapter;
}

export class MtprotoTransport implements BotTransport {
  readonly isSimulated = false;

  private readonly apiId: number;
  private readonly apiHash: string;
  private readonly storageDbName: string;
  private readonly botIdentity: BotIdentityConfig;
  private readonly clientFactory: (opts: {
    readonly apiId: number;
    readonly apiHash: string;
    readonly storageDbName: string;
  }) => MtprotoClientAdapter;

  private client: MtprotoClientAdapter | null = null;
  private clientUnsubscribers: Array<() => void> = [];
  private connectionStatus: ConnectionStatus = 'disconnected';
  private authState: AuthState = { kind: 'awaiting_consent' };
  private currentUser: UserProfile | null = null;
  private botIdentityVerified = false;

  private pendingPhoneNumber = '';
  private pendingPhoneCodeHash = '';
  private qrAbortController: AbortController | null = null;
  private pendingQr2fa: Deferred<string> | null = null;
  private disposed = false;

  private readonly rawCallbacksByMsg = new Map<number, Map<string, Uint8Array>>();
  private readonly messageListeners = new Set<(event: BotMessageEvent) => void>();
  private readonly connectionListeners = new Set<(status: ConnectionStatus) => void>();
  private readonly authListeners = new Set<(state: AuthState) => void>();

  constructor(options: MtprotoTransportOptions) {
    this.apiId = options.apiId;
    this.apiHash = options.apiHash;
    this.storageDbName = options.storageDbName ?? MTPROTO_SESSION_DB_NAME;
    this.botIdentity = {
      expectedBotId: options.expectedBotId ?? DEFAULT_MINOAMIN_BOT_ID,
      botUsername: options.botUsername ?? 'MinoAmin_bot',
    };
    this.clientFactory = options.clientFactory ?? createMtcuteWebAdapter;
  }

  async initialize(): Promise<void> {
    if (this.disposed) return;

    const client = this.ensureClient();
    try {
      await client.prepare();
      const storedSelf = await client.getStoredSelf();
      if (!storedSelf) {
        return;
      }

      this.setConnectionStatus('connecting');
      await client.connect();
      const me = await client.getMe();
      await this.completeAuthentication(me);
    } catch (err) {
      if (isTelegramSessionExpiredError(err)) {
        this.handleSessionExpired();
        return;
      }
      const mapped = mapMtcuteErrorToArabic(err);
      if (mapped.code === 'NETWORK_ERROR') {
        this.setConnectionStatus('reconnecting');
      } else {
        this.setConnectionStatus('disconnected');
      }
    }
  }

  getConnectionStatus(): ConnectionStatus {
    return this.connectionStatus;
  }

  getAuthState(): AuthState {
    return this.authState;
  }

  getCurrentUser(): UserProfile | null {
    return this.currentUser;
  }

  getBotIdentity(): BotIdentityConfig {
    return this.botIdentity;
  }

  verifyBotIdentity(resolvedBotId: number): boolean {
    return resolvedBotId === this.botIdentity.expectedBotId;
  }

  isTrustedBotMessage(event: BotMessageEvent): boolean {
    return (
      event.isBotVerified &&
      event.chatId === this.botIdentity.expectedBotId &&
      event.senderId === this.botIdentity.expectedBotId
    );
  }

  acceptConsent(): void {
    if (this.authState.kind === 'awaiting_consent') {
      this.setAuthState({ kind: 'unauthenticated' });
    }
  }

  async startQrLogin(): Promise<void> {
    if (this.disposed) return;

    this.cancelPendingQrFlow();
    const controller = new AbortController();
    this.qrAbortController = controller;
    this.setAuthState({ kind: 'qr_loading' });

    const client = this.ensureClient();
    try {
      await client.connect();
      const user = await client.signInQr({
        abortSignal: controller.signal,
        onUrlUpdated: (url, expires) => {
          if (controller.signal.aborted || this.disposed) return;
          this.setAuthState({
            kind: 'qr_ready',
            qrUrl: url,
            expiresAt: expires.getTime(),
          });
        },
        onQrScanned: () => {
          if (controller.signal.aborted || this.disposed) return;
          this.setAuthState({ kind: 'qr_scanned' });
        },
        password: async () => {
          const hint = await client.getPasswordHint().catch(() => null);
          const deferred = createDeferred<string>();
          this.pendingQr2fa = deferred;
          this.setAuthState({
            kind: 'awaiting_2fa_password',
            hint: hint ?? undefined,
          });
          return deferred.promise;
        },
        invalidPasswordCallback: () => {
          if (controller.signal.aborted || this.disposed) return;
          this.setAuthState({
            kind: 'awaiting_2fa_password',
            errorMessageAr:
              'كلمة مرور التحقق بخطوتين (2FA) غير صحيحة. يرجى المحاولة مجدداً.',
          });
        },
      });

      if (!controller.signal.aborted && !this.disposed) {
        this.qrAbortController = null;
        this.pendingQr2fa = null;
        await this.completeAuthentication(user);
      }
    } catch (err) {
      if (controller.signal.aborted || this.disposed) {
        return;
      }
      this.qrAbortController = null;
      this.pendingQr2fa = null;
      const mapped = mapMtcuteErrorToArabic(err);
      this.setAuthState({
        kind: 'error',
        code: mapped.code,
        messageAr: mapped.messageAr,
      });
    }
  }

  cancelQrLogin(): void {
    this.cancelPendingQrFlow();
    if (this.authState.kind !== 'authenticated') {
      this.setAuthState({ kind: 'unauthenticated' });
    }
  }

  async sendPhoneCode(phoneNumber: string): Promise<void> {
    if (this.disposed) return;
    this.cancelPendingQrFlow();

    const clean = phoneNumber.trim();
    if (!/^\+\d{8,15}$/.test(clean)) {
      const mapped = mapMtcuteErrorToArabic('PHONE_NUMBER_INVALID');
      this.setAuthState({
        kind: 'error',
        code: mapped.code,
        messageAr: mapped.messageAr,
      });
      return;
    }

    this.pendingPhoneNumber = clean;
    this.pendingPhoneCodeHash = '';
    this.setAuthState({ kind: 'sending_phone_code', phoneNumber: clean });

    const client = this.ensureClient();
    try {
      await client.connect();
      const res = await client.sendCode(clean);
      if ('phoneCodeHash' in res) {
        this.pendingPhoneCodeHash = res.phoneCodeHash;
        this.setAuthState({
          kind: 'awaiting_phone_code',
          phoneNumber: clean,
        });
      } else {
        await this.completeAuthentication(res);
      }
    } catch (err) {
      const mapped = mapMtcuteErrorToArabic(err);
      this.setAuthState({
        kind: 'error',
        code: mapped.code,
        messageAr: mapped.messageAr,
      });
    }
  }

  async submitPhoneCode(code: string): Promise<void> {
    if (this.disposed) return;
    const cleanCode = code.trim();
    if (!this.pendingPhoneNumber || !this.pendingPhoneCodeHash) {
      const mapped = mapMtcuteErrorToArabic('PHONE_CODE_EXPIRED');
      this.setAuthState({
        kind: 'error',
        code: mapped.code,
        messageAr: mapped.messageAr,
      });
      return;
    }
    if (cleanCode.length === 0) {
      this.setAuthState({
        kind: 'awaiting_phone_code',
        phoneNumber: this.pendingPhoneNumber,
        errorMessageAr: 'يرجى إدخال رمز التحقق المرسل عبر Telegram.',
      });
      return;
    }

    this.setAuthState({ kind: 'verifying_code' });
    const client = this.ensureClient();
    try {
      const user = await client.signIn({
        phone: this.pendingPhoneNumber,
        phoneCodeHash: this.pendingPhoneCodeHash,
        phoneCode: cleanCode,
      });
      this.pendingPhoneCodeHash = '';
      await this.completeAuthentication(user);
    } catch (err) {
      const mapped = mapMtcuteErrorToArabic(err);
      if (mapped.code === 'SESSION_PASSWORD_NEEDED') {
        const hint = await client.getPasswordHint().catch(() => null);
        this.setAuthState({
          kind: 'awaiting_2fa_password',
          hint: hint ?? undefined,
        });
        return;
      }
      if (mapped.code === 'PHONE_CODE_INVALID') {
        this.setAuthState({
          kind: 'awaiting_phone_code',
          phoneNumber: this.pendingPhoneNumber,
          errorMessageAr: mapped.messageAr,
        });
        return;
      }
      this.setAuthState({
        kind: 'error',
        code: mapped.code,
        messageAr: mapped.messageAr,
      });
    }
  }

  async submitTwoFactorPassword(password: string): Promise<void> {
    if (this.disposed) return;
    if (password.trim().length === 0) {
      this.setAuthState({
        kind: 'awaiting_2fa_password',
        errorMessageAr: 'يرجى إدخال كلمة مرور التحقق بخطوتين.',
      });
      return;
    }

    if (this.pendingQr2fa) {
      const deferred = this.pendingQr2fa;
      this.pendingQr2fa = null;
      deferred.resolve(password);
      return;
    }

    const client = this.ensureClient();
    try {
      const user = await client.checkPassword(password);
      await this.completeAuthentication(user);
    } catch (err) {
      const mapped = mapMtcuteErrorToArabic(err);
      if (mapped.code === 'PASSWORD_HASH_INVALID') {
        const hint = await client.getPasswordHint().catch(() => null);
        this.setAuthState({
          kind: 'awaiting_2fa_password',
          hint: hint ?? undefined,
          errorMessageAr: mapped.messageAr,
        });
        return;
      }
      this.setAuthState({
        kind: 'error',
        code: mapped.code,
        messageAr: mapped.messageAr,
      });
    }
  }

  resetAuthToMethodSelection(): void {
    this.cancelPendingQrFlow();
    this.pendingPhoneCodeHash = '';
    if (this.authState.kind !== 'authenticated') {
      this.setAuthState({ kind: 'unauthenticated' });
    }
  }

  async sendCommand(message: BotOutgoingMessage): Promise<SendMessageResult> {
    if (this.connectionStatus !== 'connected' || !this.currentUser) {
      return {
        sent: false,
        uncertain: false,
        errorCode: 'NOT_CONNECTED',
        errorMessageAr: 'الاتصال بـ Telegram غير متاح حالياً. لا يمكن إرسال الأمر.',
      };
    }

    const verified = await this.ensureBotVerified();
    if (!verified.ok) {
      return {
        sent: false,
        uncertain: false,
        errorCode: verified.errorCode,
        errorMessageAr: verified.errorMessageAr,
      };
    }

    const client = this.ensureClient();
    try {
      const sentMsg = await client.sendText(
        this.botIdentity.expectedBotId,
        message.text,
        message.replyToMessageId,
      );
      return {
        sent: true,
        messageId: sentMsg.id,
        timestamp: sentMsg.date.getTime(),
      };
    } catch (err) {
      if (isTelegramSessionExpiredError(err)) {
        this.handleSessionExpired();
      }
      const mapped = mapMtcuteErrorToArabic(err);
      return {
        sent: false,
        uncertain: true,
        errorCode: mapped.code,
        errorMessageAr:
          'انقطع الاتصال أو تعذر تأكيد إرسال الطلب إلى البوت. صُنفت العملية كغير مؤكدة؛ يرجى التحقق من سجل البوت وعدم إعادة الإرسال تلقائياً.',
      };
    }
  }

  async clickInlineButton(
    messageId: number,
    button: InlineButton,
  ): Promise<SendMessageResult> {
    if (this.connectionStatus !== 'connected' || !this.currentUser) {
      return {
        sent: false,
        uncertain: false,
        errorCode: 'NOT_CONNECTED',
        errorMessageAr: 'الاتصال بـ Telegram غير متاح حالياً. لا يمكن تنفيذ زر البوت.',
      };
    }

    const verified = await this.ensureBotVerified();
    if (!verified.ok) {
      return {
        sent: false,
        uncertain: false,
        errorCode: verified.errorCode,
        errorMessageAr: verified.errorMessageAr,
      };
    }

    if (button.callbackData === undefined) {
      return {
        sent: false,
        uncertain: false,
        errorCode: 'MISSING_CALLBACK_DATA',
        errorMessageAr: 'الزر لا يحتوي على بيانات رد تفاعلي (callback_data).',
      };
    }

    const rawBytes =
      this.rawCallbacksByMsg.get(messageId)?.get(button.callbackData) ??
      utf8Encoder.encode(button.callbackData);

    const client = this.ensureClient();
    try {
      await client.getCallbackAnswer(this.botIdentity.expectedBotId, messageId, rawBytes);
      return {
        sent: true,
        messageId,
        timestamp: Date.now(),
      };
    } catch (err) {
      if (isTelegramSessionExpiredError(err)) {
        this.handleSessionExpired();
      }
      const mapped = mapMtcuteErrorToArabic(err);
      return {
        sent: false,
        uncertain: true,
        errorCode: mapped.code,
        errorMessageAr:
          'تعذر تأكيد استجابة البوت للزر التفاعلي. صُنفت العملية كغير مؤكدة؛ يرجى مراجعة محادثة البوت.',
      };
    }
  }

  async fetchRecentBotMessages(limit = 20): Promise<readonly BotMessageEvent[]> {
    if (!this.currentUser || this.connectionStatus !== 'connected') {
      return [];
    }

    const verified = await this.ensureBotVerified();
    if (!verified.ok) {
      return [];
    }

    const client = this.ensureClient();
    const messages = await client.getHistory(this.botIdentity.expectedBotId, limit);
    const events: BotMessageEvent[] = [];

    for (const msg of messages) {
      if (msg.isOutgoing) continue;
      if (
        msg.chat.id !== this.botIdentity.expectedBotId ||
        msg.sender.id !== this.botIdentity.expectedBotId
      ) {
        continue;
      }
      const mapped = mapMtcuteMessageToBotEvent(msg, this.botIdentityVerified);
      if (mapped.rawCallbackBytes.size > 0) {
        this.rawCallbacksByMsg.set(mapped.event.messageId, mapped.rawCallbackBytes);
      }
      if (this.isTrustedBotMessage(mapped.event)) {
        events.push(mapped.event);
      }
    }

    return events.sort((a, b) => a.messageId - b.messageId);
  }

  subscribeMessages(listener: (event: BotMessageEvent) => void): () => void {
    this.messageListeners.add(listener);
    return () => {
      this.messageListeners.delete(listener);
    };
  }

  subscribeConnection(listener: (status: ConnectionStatus) => void): () => void {
    this.connectionListeners.add(listener);
    return () => {
      this.connectionListeners.delete(listener);
    };
  }

  subscribeAuthState(listener: (state: AuthState) => void): () => void {
    this.authListeners.add(listener);
    return () => {
      this.authListeners.delete(listener);
    };
  }

  async logout(): Promise<LogoutResult> {
    this.cancelPendingQrFlow();
    this.pendingPhoneCodeHash = '';
    this.rawCallbacksByMsg.clear();

    let remoteRevoked = false;
    const activeClient = this.client;
    if (activeClient) {
      try {
        await activeClient.logOut();
        remoteRevoked = true;
      } catch {
        remoteRevoked = false;
      }
      this.detachClientListeners();
      this.client = null;
      await activeClient.destroy().catch(() => undefined);
    }

    await deleteIndexedDbDatabase(this.storageDbName);

    this.currentUser = null;
    this.botIdentityVerified = false;
    this.setConnectionStatus('disconnected');
    this.setAuthState({ kind: 'unauthenticated' });

    if (!remoteRevoked) {
      return {
        localCleared: true,
        remoteRevoked: false,
        requiresManualRevoke: true,
        messageAr:
          'تمت إزالة الجلسة محلياً فقط بسبب تعذر الاتصال بخوادم Telegram. لا يعني ذلك إلغاء التفويض من خوادم Telegram؛ يرجى إنهاؤها يدوياً من الإعدادات ثم الأجهزة (Active Sessions).',
      };
    }

    return {
      localCleared: true,
      remoteRevoked: true,
      requiresManualRevoke: false,
      messageAr: 'تم إلغاء التفويض من Telegram وحذف الجلسة المحلية بنجاح.',
    };
  }

  dispose(): void {
    this.disposed = true;
    this.cancelPendingQrFlow();
    this.detachClientListeners();
    if (this.client) {
      void this.client.destroy().catch(() => undefined);
      this.client = null;
    }
    this.rawCallbacksByMsg.clear();
    this.messageListeners.clear();
    this.connectionListeners.clear();
    this.authListeners.clear();
  }

  private ensureClient(): MtprotoClientAdapter {
    if (this.client) {
      return this.client;
    }

    const client = this.clientFactory({
      apiId: this.apiId,
      apiHash: this.apiHash,
      storageDbName: this.storageDbName,
    });

    this.clientUnsubscribers.push(
      client.onNewMessage((msg) => this.handleIncomingMtcuteMessage(msg, false)),
      client.onEditMessage((msg) => this.handleIncomingMtcuteMessage(msg, true)),
      client.onConnectionState((state) => {
        if (this.connectionStatus === 'session_expired') return;
        if (state === 'connected' || state === 'updating') {
          this.setConnectionStatus(this.currentUser ? 'connected' : 'disconnected');
        } else if (state === 'connecting') {
          this.setConnectionStatus(this.currentUser ? 'reconnecting' : 'connecting');
        } else if (state === 'offline') {
          this.setConnectionStatus('offline');
        }
      }),
      client.onError((err) => {
        if (isTelegramSessionExpiredError(err)) {
          this.handleSessionExpired();
        }
      }),
    );

    this.client = client;
    return client;
  }

  private detachClientListeners(): void {
    for (const unsub of this.clientUnsubscribers) {
      unsub();
    }
    this.clientUnsubscribers = [];
  }

  private handleIncomingMtcuteMessage(
    msg: MtprotoClientMessageLike,
    isEdited: boolean,
  ): void {
    if (msg.isOutgoing) {
      return;
    }
    if (
      msg.chat.id !== this.botIdentity.expectedBotId ||
      msg.sender.id !== this.botIdentity.expectedBotId ||
      !this.botIdentityVerified
    ) {
      return;
    }

    const { event, rawCallbackBytes } = mapMtcuteMessageToBotEvent(
      msg,
      this.botIdentityVerified,
      isEdited,
    );
    if (rawCallbackBytes.size > 0) {
      this.rawCallbacksByMsg.set(event.messageId, rawCallbackBytes);
    }

    if (!this.isTrustedBotMessage(event)) {
      return;
    }

    for (const listener of this.messageListeners) {
      listener(event);
    }
  }

  private async completeAuthentication(user: MtprotoClientUserLike): Promise<void> {
    const profile: UserProfile = {
      id: user.id,
      displayName: user.displayName,
      username: user.username ?? undefined,
    };
    this.currentUser = profile;

    const client = this.ensureClient();
    await client.startUpdatesLoop().catch(() => undefined);

    const botCheck = await this.ensureBotVerified();
    if (!botCheck.ok && botCheck.errorCode === 'BOT_IDENTITY_MISMATCH') {
      this.setConnectionStatus('error');
      this.setAuthState({
        kind: 'error',
        code: 'BOT_IDENTITY_MISMATCH',
        messageAr: botCheck.errorMessageAr,
      });
      return;
    }

    this.setConnectionStatus('connected');
    this.setAuthState({ kind: 'authenticated', user: profile });
  }

  private async ensureBotVerified(): Promise<
    | { readonly ok: true }
    | { readonly ok: false; readonly errorCode: string; readonly errorMessageAr: string }
  > {
    if (this.botIdentityVerified) {
      return { ok: true };
    }

    const client = this.ensureClient();
    try {
      const peer = await client.getPeer(this.botIdentity.botUsername);
      if (
        peer.type !== 'user' ||
        peer.isBot === false ||
        !this.verifyBotIdentity(peer.id)
      ) {
        this.botIdentityVerified = false;
        return {
          ok: false,
          errorCode: 'BOT_IDENTITY_MISMATCH',
          errorMessageAr:
            'فشل التحقق الصارم من المعرف الرقمي للبوت @MinoAmin_bot (7549376493). تم إيقاف المراسلة حمايةً لحسابك.',
        };
      }
      this.botIdentityVerified = true;
      return { ok: true };
    } catch (err) {
      const mapped = mapMtcuteErrorToArabic(err);
      return {
        ok: false,
        errorCode: mapped.code,
        errorMessageAr:
          'تعذر التحقق من هوية البوت @MinoAmin_bot عبر Telegram حالياً. يرجى المحاولة لاحقاً.',
      };
    }
  }

  private handleSessionExpired(): void {
    this.botIdentityVerified = false;
    this.setConnectionStatus('session_expired');
    if (this.authState.kind !== 'authenticated') {
      const mapped = mapMtcuteErrorToArabic('AUTH_KEY_UNREGISTERED');
      this.setAuthState({
        kind: 'error',
        code: mapped.code,
        messageAr: mapped.messageAr,
      });
    }
  }

  private cancelPendingQrFlow(): void {
    if (this.pendingQr2fa) {
      this.pendingQr2fa.reject(new Error('QR login cancelled'));
      this.pendingQr2fa = null;
    }
    if (this.qrAbortController) {
      this.qrAbortController.abort(new Error('QR login cancelled'));
      this.qrAbortController = null;
    }
  }

  private setConnectionStatus(status: ConnectionStatus): void {
    if (this.connectionStatus === status) return;
    this.connectionStatus = status;
    for (const listener of this.connectionListeners) {
      listener(status);
    }
  }

  private setAuthState(state: AuthState): void {
    this.authState = state;
    for (const listener of this.authListeners) {
      listener(state);
    }
  }
}

// Type guard helper for @mtcute/core TL usage
export type MtprotoCallbackButtonType = tl.RawInlineButtonTypeCallback;
