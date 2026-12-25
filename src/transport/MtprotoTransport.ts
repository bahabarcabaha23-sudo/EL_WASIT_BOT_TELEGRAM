import {
  BaseTelegramClient,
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
  MTPROTO_SESSION_DB_NAME,
} from '../utils/config';
import type {
  AuthState,
  BotDialogCandidate,
  BotIdentityConfig,
  BotIdentityMismatchInfo,
  BotMessageEvent,
  BotOutgoingMessage,
  BotSearchResult,
  BotSelectionResult,
  BotSelectionTarget,
  BotTransport,
  BotVerificationState,
  ChatHistoryMessage,
  ConnectionStatus,
  InlineButton,
  LogoutResult,
  SendMessageResult,
  TransportHealthInfo,
  UpdatesReadiness,
  UserProfile,
} from './BotTransport';

const utf8Decoder = new TextDecoder();
const utf8Encoder = new TextEncoder();

export function isSafeExternalUrl(rawUrl: string | undefined | null): boolean {
  if (!rawUrl || typeof rawUrl !== 'string') return false;
  const trimmed = rawUrl.trim();
  if (!trimmed) return false;
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

export interface MtprotoClientUserLike {
  readonly id: number;
  readonly displayName: string;
  readonly username?: string | null;
}

export interface MtprotoClientPeerLike {
  readonly type: 'user' | 'chat';
  readonly id: number;
  readonly isBot?: boolean;
  readonly isVerified?: boolean;
  readonly displayName?: string | null;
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

export interface MtprotoCallbackAnswerLike {
  readonly message?: string;
  readonly alert?: boolean;
  readonly url?: string;
}

export interface MtprotoClientAdapter {
  prepare(): Promise<void>;
  connect(): Promise<void>;
  disconnect(): Promise<void>;
  destroy(): Promise<void>;
  startUpdatesLoop(): Promise<void>;
  isUpdatesLoopActive?(): boolean;
  catchUpUpdates?(): void;
  getStoredSelf(): Promise<{ readonly userId: number } | null>;
  getMe(): Promise<MtprotoClientUserLike>;
  getPeer(peer: string | number): Promise<MtprotoClientPeerLike>;
  listDialogs?(limit: number): Promise<readonly MtprotoClientPeerLike[]>;
  searchBots?(query: string, limit: number): Promise<readonly MtprotoClientPeerLike[]>;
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
  ): Promise<MtprotoCallbackAnswerLike | void>;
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
  const baseClient = new BaseTelegramClient({
    apiId: options.apiId,
    apiHash: options.apiHash,
    storage: options.storageDbName,
  });
  const client = new TelegramClient({
    client: baseClient,
  });

  return {
    prepare: () => client.prepare(),
    connect: () => client.connect(),
    disconnect: () => client.disconnect(),
    destroy: () => client.destroy(),
    startUpdatesLoop: () => client.startUpdatesLoop(),
    isUpdatesLoopActive: () => Boolean(baseClient.updates?.updatesLoopActive),
    catchUpUpdates: () => {
      baseClient.updates?.catchUp();
    },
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
          isVerified: resolved.isVerified,
          displayName: resolved.displayName,
          username: resolved.username,
        };
      }
      return {
        type: 'chat',
        id: resolved.id,
        displayName: resolved.displayName,
        username: resolved.username,
      };
    },
    listDialogs: async (limit) => {
      const peers: MtprotoClientPeerLike[] = [];
      for await (const dialog of client.iterDialogs({ limit })) {
        const peer = dialog.peer;
        if (peer.type === 'user') {
          peers.push({
            type: 'user',
            id: peer.id,
            isBot: peer.isBot,
            isVerified: peer.isVerified,
            displayName: peer.displayName,
            username: peer.username,
          });
        }
      }
      return peers;
    },
    searchBots: async (query, limit) => {
      const res = await client.call({
        _: 'contacts.search',
        q: query,
        limit,
      });
      const peers: MtprotoClientPeerLike[] = [];
      for (const user of res.users) {
        if (user._ !== 'user' || !user.bot) continue;
        const firstName = user.firstName ?? '';
        const lastName = user.lastName ?? '';
        const fullName = `${firstName} ${lastName}`.trim() || user.username || `Bot ${user.id}`;
        const activeUsername =
          user.username ??
          user.usernames?.find((u) => u.active)?.username ??
          null;
        peers.push({
          type: 'user',
          id: user.id,
          isBot: true,
          isVerified: Boolean(user.verified),
          displayName: fullName,
          username: activeUsername,
        });
      }
      return peers;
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
      const answer = await client.getCallbackAnswer({
        chatId,
        message: messageId,
        data,
        timeout: 10_000,
        fireAndForget: false,
      });
      return {
        message: answer.message ?? undefined,
        alert: answer.alert,
        url: answer.url ?? undefined,
      };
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

export interface ExtractedMarkupButtons {
  readonly inlineRows: InlineButton[][];
  readonly replyRows: InlineButton[][];
  readonly hideReplyKeyboard: boolean;
  readonly singleUse: boolean;
  readonly placeholder?: string;
  readonly rawCallbackBytes: Map<string, Uint8Array>;
}

export function extractMarkupButtons(
  markup: ParsedReplyMarkup | null | undefined,
): ExtractedMarkupButtons | null {
  if (!markup) {
    return null;
  }

  const rawCallbackBytes = new Map<string, Uint8Array>();

  if (markup.type === 'inline') {
    const inlineRows: InlineButton[][] = [];
    for (const row of markup.buttons) {
      const mappedRow: InlineButton[] = [];
      for (const btn of row) {
        switch (btn.type._) {
          case 'inlineButtonTypeCallback': {
            const callbackStr = utf8Decoder.decode(btn.type.data);
            rawCallbackBytes.set(callbackStr, btn.type.data);
            mappedRow.push({
              text: btn.text,
              kind: 'callback',
              callbackData: callbackStr,
              requiresPassword: btn.type.requiresPassword || undefined,
            });
            break;
          }
          case 'inlineButtonTypeUrl':
          case 'inlineButtonTypeWebView':
          case 'inlineButtonTypeUrlAuth':
          case 'inputInlineButtonTypeUrlAuth': {
            if (isSafeExternalUrl(btn.type.url)) {
              mappedRow.push({
                text: btn.text,
                kind: 'url',
                url: btn.type.url.trim(),
              });
            }
            break;
          }
          case 'inlineButtonTypeCopy': {
            const copyText = btn.type.copyText || btn.text;
            if (copyText.length > 0) {
              mappedRow.push({
                text: btn.text,
                kind: 'copy',
                copyText,
              });
            }
            break;
          }
          // Non-executable / cosmetic types (disabled, game, buy, switch_inline, user_profile) are omitted
          default:
            break;
        }
      }
      if (mappedRow.length > 0) {
        inlineRows.push(mappedRow);
      }
    }

    return inlineRows.length > 0
      ? {
          inlineRows,
          replyRows: [],
          hideReplyKeyboard: false,
          singleUse: false,
          rawCallbackBytes,
        }
      : null;
  }

  if (markup.type === 'reply') {
    const replyRows: InlineButton[][] = [];
    for (const row of markup.buttons) {
      const mappedRow: InlineButton[] = [];
      for (const btn of row) {
        if (btn.type._ === 'buttonTypeDefault') {
          if (btn.text.trim().length > 0) {
            mappedRow.push({
              text: btn.text,
              kind: 'reply_text',
            });
          }
        } else if (btn.type._ === 'buttonTypeSimpleWebView') {
          if (isSafeExternalUrl(btn.type.url)) {
            mappedRow.push({
              text: btn.text,
              kind: 'url',
              url: btn.type.url.trim(),
            });
          }
        }
      }
      if (mappedRow.length > 0) {
        replyRows.push(mappedRow);
      }
    }

    return replyRows.length > 0
      ? {
          inlineRows: [],
          replyRows,
          hideReplyKeyboard: false,
          singleUse: Boolean(markup.singleUse),
          placeholder: markup.placeholder,
          rawCallbackBytes,
        }
      : null;
  }

  if (markup.type === 'reply_hide') {
    return {
      inlineRows: [],
      replyRows: [],
      hideReplyKeyboard: true,
      singleUse: false,
      rawCallbackBytes,
    };
  }

  return null;
}

export function extractInlineButtonsFromMarkup(
  markup: ParsedReplyMarkup | null | undefined,
): {
  readonly rows: InlineButton[][];
  readonly rawCallbackBytes: Map<string, Uint8Array>;
} | null {
  const extracted = extractMarkupButtons(markup);
  if (!extracted) return null;
  const rows = extracted.inlineRows.length > 0 ? extracted.inlineRows : extracted.replyRows;
  if (rows.length === 0) return null;
  return {
    rows,
    rawCallbackBytes: extracted.rawCallbackBytes,
  };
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
  const extracted = extractMarkupButtons(msg.markup);
  const editVersion = isEdited ? (msg.editDate?.getTime() ?? msg.date.getTime()) : 0;

  const event: BotMessageEvent = {
    updateId: `mt-${msg.chat.id}-${msg.id}-${editVersion}`,
    messageId: msg.id,
    chatId: msg.chat.id,
    senderId: msg.sender.id,
    isBotVerified,
    text: msg.text ?? '',
    replyToMessageId: msg.replyToMessage?.id ?? undefined,
    inlineButtons:
      extracted && extracted.inlineRows.length > 0 ? extracted.inlineRows : undefined,
    replyKeyboard:
      extracted && extracted.replyRows.length > 0 ? extracted.replyRows : undefined,
    replyKeyboardHide: extracted?.hideReplyKeyboard || undefined,
    replyKeyboardOneTime: extracted?.singleUse || undefined,
    replyKeyboardPlaceholder: extracted?.placeholder,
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
  readonly expectedBotId?: number | null;
  readonly botUsername?: string | null;
  readonly botDisplayName?: string | null;
  readonly storageDbName?: string;
  readonly qrInitialTimeoutMs?: number;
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
  private readonly qrInitialTimeoutMs: number;
  private botIdentity: BotIdentityConfig;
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
  private botVerificationState: BotVerificationState = 'none';
  private updatesReadiness: UpdatesReadiness = 'idle';
  private lastUpdatesErrorAr: string | undefined;
  private lastReceiveErrorAr: string | undefined;
  private lastReconnectErrorAr: string | undefined;
  private lastSyncAt: number | undefined;
  private hadConnectionDrop = false;
  private updatesStartPromise: Promise<boolean> | null = null;
  private reconnectPromise: Promise<boolean> | null = null;

  private pendingPhoneNumber = '';
  private pendingPhoneCodeHash = '';
  private qrAbortController: AbortController | null = null;
  private pendingQr2fa: Deferred<string> | null = null;
  private disposed = false;

  private readonly rawCallbacksByMsg = new Map<number, Map<string, Uint8Array>>();
  private readonly messageListeners = new Set<(event: BotMessageEvent) => void>();
  private readonly outgoingMessageListeners = new Set<(event: ChatHistoryMessage) => void>();
  private readonly connectionListeners = new Set<(status: ConnectionStatus) => void>();
  private readonly healthListeners = new Set<(info: TransportHealthInfo) => void>();
  private readonly authListeners = new Set<(state: AuthState) => void>();

  constructor(options: MtprotoTransportOptions) {
    this.apiId = options.apiId;
    this.apiHash = options.apiHash;
    this.storageDbName = options.storageDbName ?? MTPROTO_SESSION_DB_NAME;
    this.qrInitialTimeoutMs = options.qrInitialTimeoutMs ?? 20_000;
    this.botIdentity = {
      expectedBotId: options.expectedBotId ?? null,
      botUsername: options.botUsername ? options.botUsername.trim().replace(/^@+/, '') || null : null,
      displayName: options.botDisplayName ?? null,
    };
    this.clientFactory = options.clientFactory ?? createMtcuteWebAdapter;
  }

  async initialize(): Promise<void> {
    if (this.disposed) return;

    // Register all client listeners BEFORE prepare / connect / startUpdatesLoop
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
      this.lastReconnectErrorAr = mapped.messageAr;
      if (mapped.code === 'NETWORK_ERROR') {
        this.hadConnectionDrop = true;
        this.setConnectionStatus('reconnecting');
      } else {
        this.lastReceiveErrorAr = mapped.messageAr;
        this.setConnectionStatus('error');
      }
      this.emitHealth();
    }
  }

  getConnectionStatus(): ConnectionStatus {
    return this.connectionStatus;
  }

  getHealthInfo(): TransportHealthInfo {
    return {
      connectionStatus: this.connectionStatus,
      updatesReadiness: this.updatesReadiness,
      isUpdatesActive: this.isUpdatesLoopCurrentlyActive(),
      isBotVerified: this.botIdentityVerified,
      botVerificationState: this.botVerificationState,
      lastUpdatesErrorAr: this.lastUpdatesErrorAr,
      lastReceiveErrorAr: this.lastReceiveErrorAr,
      lastReconnectErrorAr: this.lastReconnectErrorAr,
      lastSyncAt: this.lastSyncAt,
    };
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

  setExpectedBotId(botId: number): void {
    if (!Number.isSafeInteger(botId) || botId <= 0) return;
    if (this.botIdentity.expectedBotId === botId) return;
    this.botIdentity = {
      ...this.botIdentity,
      expectedBotId: botId,
    };
    this.botIdentityVerified = false;
    this.botVerificationState = 'none';
    this.emitHealth();
  }

  clearSelectedBot(): void {
    this.botIdentity = {
      expectedBotId: null,
      botUsername: null,
      displayName: null,
    };
    this.botIdentityVerified = false;
    this.botVerificationState = 'none';
    this.rawCallbacksByMsg.clear();
    this.lastReceiveErrorAr = undefined;
    if (this.connectionStatus !== 'session_expired') {
      this.setConnectionStatus('disconnected');
    }
    if (this.currentUser && this.authState.kind === 'error' && this.authState.code === 'BOT_IDENTITY_MISMATCH') {
      this.setAuthState({ kind: 'authenticated', user: this.currentUser });
    }
    this.emitHealth();
  }

  async listDialogBots(): Promise<BotSearchResult> {
    if (this.disposed || !this.currentUser) {
      return {
        ok: false,
        bots: [],
        errorMessageAr: 'يجب تسجيل الدخول إلى حساب Telegram أولاً لعرض البوتات الموجودة في محادثاتك.',
      };
    }
    const client = this.ensureClient();
    if (!client.listDialogs) {
      return {
        ok: false,
        bots: [],
        unavailable: true,
        errorMessageAr: 'جلب قائمة المحادثات غير متاح في هذه البيئة. يمكنك إدخال @username يدوياً.',
      };
    }
    try {
      const peers = await client.listDialogs(150);
      const seen = new Set<number>();
      const bots: BotDialogCandidate[] = [];
      for (const peer of peers) {
        if (peer.type !== 'user' || peer.isBot !== true) continue;
        if (seen.has(peer.id)) continue;
        seen.add(peer.id);
        bots.push({
          id: peer.id,
          displayName: peer.displayName?.trim() || peer.username || `Bot ${peer.id}`,
          username: peer.username ?? undefined,
          isBot: true,
          isTelegramVerified: peer.isVerified,
          source: 'dialog',
        });
      }
      return { ok: true, bots };
    } catch (err) {
      if (isTelegramSessionExpiredError(err)) {
        this.handleSessionExpired();
      }
      const mapped = mapMtcuteErrorToArabic(err);
      return {
        ok: false,
        bots: [],
        errorMessageAr: `تعذر جلب قائمة البوتات من محادثاتك: ${mapped.messageAr}`,
      };
    }
  }

  async searchTelegramBots(query: string): Promise<BotSearchResult> {
    if (this.disposed || !this.currentUser) {
      return {
        ok: false,
        bots: [],
        errorMessageAr: 'يجب تسجيل الدخول إلى حساب Telegram أولاً قبل البحث عن البوتات.',
      };
    }
    const cleaned = query.trim().replace(/^@+/, '');
    if (cleaned.length < 2) {
      return {
        ok: false,
        bots: [],
        errorMessageAr: 'أدخل حرفين على الأقل للبحث عن بوت في Telegram.',
      };
    }
    const client = this.ensureClient();
    if (!client.searchBots) {
      return {
        ok: false,
        bots: [],
        unavailable: true,
        errorMessageAr:
          'البحث العام في Telegram غير متاح في هذه البيئة. يمكنك إدخال @username يدوياً أو اختيار البوت من محادثاتك.',
      };
    }
    try {
      const peers = await client.searchBots(cleaned, 20);
      const seen = new Set<number>();
      const bots: BotDialogCandidate[] = [];
      for (const peer of peers) {
        if (peer.type !== 'user' || peer.isBot !== true) continue;
        if (seen.has(peer.id)) continue;
        seen.add(peer.id);
        bots.push({
          id: peer.id,
          displayName: peer.displayName?.trim() || peer.username || `Bot ${peer.id}`,
          username: peer.username ?? undefined,
          isBot: true,
          isTelegramVerified: peer.isVerified,
          source: 'search',
        });
      }
      return { ok: true, bots };
    } catch (err) {
      if (isTelegramSessionExpiredError(err)) {
        this.handleSessionExpired();
      }
      const mapped = mapMtcuteErrorToArabic(err);
      return {
        ok: false,
        bots: [],
        unavailable: mapped.code === 'UNKNOWN_ERROR',
        errorMessageAr:
          mapped.code === 'FLOOD_WAIT'
            ? mapped.messageAr
            : 'تعذر إتمام البحث العام في Telegram حالياً. يمكنك إدخال اسم المستخدم @username يدوياً.',
      };
    }
  }

  async resolveBotByUsername(username: string): Promise<BotSelectionResult> {
    if (this.disposed || !this.currentUser) {
      return {
        ok: false,
        errorCode: 'NOT_AUTHENTICATED',
        errorMessageAr: 'يجب تسجيل الدخول إلى حساب Telegram أولاً.',
      };
    }
    const cleaned = username.trim().replace(/^@+/, '');
    if (!/^[a-zA-Z0-9_]{3,64}$/.test(cleaned)) {
      return {
        ok: false,
        errorCode: 'INVALID_USERNAME',
        errorMessageAr:
          'اسم المستخدم غير صالح. استخدم حروفاً إنجليزية أو أرقاماً أو (_) مثل example_bot.',
      };
    }
    const client = this.ensureClient();
    try {
      const peer = await client.getPeer(cleaned);
      if (peer.type !== 'user' || peer.isBot !== true) {
        return {
          ok: false,
          errorCode: 'NOT_A_BOT',
          errorMessageAr: `الحساب @${cleaned} ليس بوت Telegram (النوع: ${peer.type}). لا يُسمح بإرسال الأوامر إلى حسابات شخصية أو مجموعات.`,
        };
      }
      return {
        ok: true,
        bot: {
          id: peer.id,
          displayName: peer.displayName?.trim() || peer.username || `@${cleaned}`,
          username: peer.username ?? cleaned,
          isTelegramVerified: peer.isVerified,
          source: 'manual',
          verifiedAt: Date.now(),
        },
      };
    } catch (err) {
      if (isTelegramSessionExpiredError(err)) {
        this.handleSessionExpired();
      }
      const mapped = mapMtcuteErrorToArabic(err);
      const isNotFound =
        err instanceof Error &&
        /USERNAME_NOT_OCCUPIED|USERNAME_INVALID|PEER_ID_INVALID|NOT_FOUND|not found/i.test(
          err.message,
        );
      const rawText =
        err && typeof err === 'object' && 'text' in err && typeof err.text === 'string'
          ? err.text
          : '';
      if (isNotFound || /USERNAME_NOT_OCCUPIED|USERNAME_INVALID|PEER_ID_INVALID/i.test(rawText)) {
        return {
          ok: false,
          errorCode: 'BOT_NOT_FOUND',
          errorMessageAr: `لم يُعثر على البوت @${cleaned} في Telegram. تأكد من كتابة الاسم أو افتح البوت في تطبيق Telegram واضغط Start أولاً.`,
        };
      }
      return {
        ok: false,
        errorCode: 'NETWORK_ERROR',
        errorMessageAr: `تعذر التحقق من @${cleaned} عبر Telegram: ${mapped.messageAr}`,
      };
    }
  }

  async selectBot(target: BotSelectionTarget): Promise<BotSelectionResult> {
    if (this.disposed || !this.currentUser) {
      return {
        ok: false,
        errorCode: 'NOT_AUTHENTICATED',
        errorMessageAr: 'يجب تسجيل الدخول إلى حساب Telegram أولاً قبل اختيار البوت.',
      };
    }

    const cleanedUsername = target.username?.trim().replace(/^@+/, '') || undefined;
    const lookupKey =
      target.id !== undefined && Number.isSafeInteger(target.id) && target.id > 0
        ? target.id
        : cleanedUsername;

    if (!lookupKey) {
      return {
        ok: false,
        errorCode: 'INVALID_USERNAME',
        errorMessageAr: 'يرجى تحديد معرف البوت الرقمي أو اسم المستخدم @username.',
      };
    }

    const client = this.ensureClient();
    try {
      const peer = await client.getPeer(lookupKey);
      if (peer.type !== 'user' || peer.isBot !== true) {
        this.botIdentityVerified = false;
        this.botVerificationState = 'mismatch';
        this.emitHealth();
        return {
          ok: false,
          errorCode: 'NOT_A_BOT',
          errorMessageAr: `المحادثة المحددة (${peer.id}) ليست بوت Telegram (isBot = ${String(peer.isBot ?? false)}). لا يُسمح بإرسال الأوامر إليها.`,
        };
      }

      if (
        target.expectedBotId !== undefined &&
        Number.isSafeInteger(target.expectedBotId) &&
        target.expectedBotId > 0 &&
        peer.id !== target.expectedBotId
      ) {
        this.botIdentityVerified = false;
        this.botVerificationState = 'mismatch';
        this.emitHealth();
        const botLabel = peer.username ?? cleanedUsername ?? String(peer.id);
        return {
          ok: false,
          errorCode: 'BOT_IDENTITY_MISMATCH',
          errorMessageAr: `عدم تطابق الهوية الرقمية للبوت @${botLabel}: المعرف المتوقع (${target.expectedBotId}) يختلف عن المعرف الفعلي من Telegram (${peer.id}). تم رفض الاعتماد حمايةً لحسابك.`,
          botMismatch: {
            botUsername: botLabel,
            expectedBotId: target.expectedBotId,
            resolvedBotId: peer.id,
            peerType: peer.type,
            isBot: peer.isBot,
            resolvedUsername: peer.username,
          },
        };
      }

      const resolvedUsername = peer.username ?? cleanedUsername;
      const resolvedDisplayName =
        peer.displayName?.trim() ||
        target.displayName?.trim() ||
        (resolvedUsername ? `@${resolvedUsername}` : `Bot ${peer.id}`);

      this.rawCallbacksByMsg.clear();
      this.botIdentity = {
        expectedBotId: peer.id,
        botUsername: resolvedUsername ?? null,
        displayName: resolvedDisplayName,
      };
      this.botIdentityVerified = true;
      this.botVerificationState = 'verified';
      this.lastReceiveErrorAr = undefined;

      const updatesOk = await this.ensureUpdatesLoopActive();
      if (!updatesOk) {
        if (this.connectionStatus !== 'session_expired') {
          this.setConnectionStatus('error');
        }
        this.setAuthState({ kind: 'authenticated', user: this.currentUser });
        this.emitHealth();
        return {
          ok: false,
          errorCode: 'UPDATES_START_FAILED',
          errorMessageAr:
            this.lastUpdatesErrorAr ??
            'تم التحقق من البوت لكن تعذر تشغيل استقبال التحديثات الفورية. يرجى إعادة المحاولة.',
        };
      }

      this.setConnectionStatus('connected');
      this.setAuthState({ kind: 'authenticated', user: this.currentUser });
      this.emitHealth();

      return {
        ok: true,
        bot: {
          id: peer.id,
          displayName: resolvedDisplayName,
          username: resolvedUsername,
          isTelegramVerified: peer.isVerified,
          source: target.source ?? 'dialog',
          verifiedAt: Date.now(),
        },
      };
    } catch (err) {
      if (isTelegramSessionExpiredError(err)) {
        this.handleSessionExpired();
      }
      const rawText =
        err && typeof err === 'object' && 'text' in err && typeof err.text === 'string'
          ? err.text
          : '';
      const isNotFound =
        /USERNAME_NOT_OCCUPIED|USERNAME_INVALID|PEER_ID_INVALID/i.test(rawText) ||
        (err instanceof Error &&
          /USERNAME_NOT_OCCUPIED|USERNAME_INVALID|PEER_ID_INVALID|NOT_FOUND|not found/i.test(
            err.message,
          ));
      this.botVerificationState = 'error';
      this.emitHealth();
      if (isNotFound) {
        return {
          ok: false,
          errorCode: 'BOT_NOT_FOUND',
          errorMessageAr:
            'لم يُعثر على البوت في Telegram. تأكد من المعرف أو افتح البوت في تطبيق Telegram واضغط Start أولاً.',
        };
      }
      const mapped = mapMtcuteErrorToArabic(err);
      return {
        ok: false,
        errorCode: 'NETWORK_ERROR',
        errorMessageAr: `تعذر التحقق من هوية البوت عبر Telegram: ${mapped.messageAr}`,
      };
    }
  }

  async trustResolvedBotId(botId: number): Promise<void> {
    if (this.disposed || !this.currentUser) return;
    if (!Number.isSafeInteger(botId) || botId <= 0) return;

    const lookupTarget = this.botIdentity.botUsername ?? botId;
    const label = this.botIdentity.botUsername ?? String(botId);
    const client = this.ensureClient();
    try {
      const peer = await client.getPeer(lookupTarget);
      if (peer.type !== 'user' || peer.isBot !== true || peer.id !== botId) {
        this.botIdentityVerified = false;
        this.botVerificationState = 'mismatch';
        this.setConnectionStatus('error');
        this.setAuthState({
          kind: 'error',
          code: 'BOT_IDENTITY_MISMATCH',
          messageAr: `تعذر اعتماد المعرف (${botId}) لأن @${label} عاد من Telegram بنوع (${peer.type}) ومعرف (${peer.id}).`,
          botMismatch: {
            botUsername: label,
            expectedBotId: this.botIdentity.expectedBotId ?? botId,
            resolvedBotId: peer.id,
            peerType: peer.type,
            isBot: peer.isBot,
            resolvedUsername: peer.username,
          },
        });
        this.emitHealth();
        return;
      }

      this.rawCallbacksByMsg.clear();
      this.botIdentity = {
        expectedBotId: botId,
        botUsername: peer.username ?? this.botIdentity.botUsername,
        displayName: peer.displayName?.trim() || this.botIdentity.displayName || label,
      };
      this.botIdentityVerified = true;
      this.botVerificationState = 'verified';

      const updatesOk = await this.ensureUpdatesLoopActive();
      if (!updatesOk) {
        if (this.connectionStatus !== 'session_expired') {
          this.setConnectionStatus('error');
          this.setAuthState({ kind: 'authenticated', user: this.currentUser });
        }
        return;
      }

      this.setConnectionStatus('connected');
      this.setAuthState({ kind: 'authenticated', user: this.currentUser });
      this.emitHealth();
    } catch (err) {
      if (isTelegramSessionExpiredError(err)) {
        this.handleSessionExpired();
        return;
      }
      this.botVerificationState = 'error';
      this.lastReceiveErrorAr = `تعذر التحقق من هوية البوت @${label} عبر Telegram حالياً.`;
      this.setConnectionStatus('error');
      this.setAuthState({
        kind: 'error',
        code: 'NETWORK_ERROR',
        messageAr: `تعذر التحقق من هوية البوت @${label} عبر Telegram حالياً. يرجى المحاولة لاحقاً.`,
      });
      this.emitHealth();
    }
  }

  verifyBotIdentity(resolvedBotId: number): boolean {
    if (this.botIdentity.expectedBotId === null) {
      return false;
    }
    return resolvedBotId === this.botIdentity.expectedBotId;
  }

  isTrustedBotMessage(event: BotMessageEvent): boolean {
    if (this.botIdentity.expectedBotId === null || !this.botIdentityVerified) {
      return false;
    }
    return (
      event.isBotVerified &&
      event.chatId === this.botIdentity.expectedBotId &&
      event.senderId === this.botIdentity.expectedBotId
    );
  }

  async syncUpdates(): Promise<void> {
    if (this.disposed || !this.currentUser) return;
    const client = this.ensureClient();
    const updatesOk = await this.ensureUpdatesLoopActive();
    if (!updatesOk) {
      if (this.connectionStatus !== 'session_expired') {
        this.setConnectionStatus('error');
      }
      return;
    }
    try {
      client.catchUpUpdates?.();
      this.lastSyncAt = Date.now();
      this.emitHealth();
    } catch (err) {
      const mapped = mapMtcuteErrorToArabic(err);
      this.lastUpdatesErrorAr = `تعذر مزامنة تحديثات Telegram: ${mapped.messageAr}`;
      this.setConnectionStatus('error');
      this.emitHealth();
    }
  }

  async reconnectAndSync(): Promise<boolean> {
    if (this.disposed || !this.currentUser) return false;
    if (this.reconnectPromise) {
      return this.reconnectPromise;
    }

    this.reconnectPromise = (async () => {
      const client = this.ensureClient();
      try {
        if (this.connectionStatus !== 'connected') {
          this.setConnectionStatus('reconnecting');
        }
        await client.connect();

        const botCheck = await this.ensureBotVerified();
        if (!botCheck.ok) {
          if (botCheck.errorCode === 'BOT_IDENTITY_MISMATCH') {
            this.setConnectionStatus('error');
            this.setAuthState({
              kind: 'error',
              code: 'BOT_IDENTITY_MISMATCH',
              messageAr: botCheck.errorMessageAr,
              botMismatch: botCheck.botMismatch,
            });
          } else {
            this.lastReconnectErrorAr = botCheck.errorMessageAr;
            this.setConnectionStatus('error');
          }
          this.emitHealth();
          return false;
        }

        const updatesOk = await this.ensureUpdatesLoopActive();
        if (!updatesOk) {
          if (this.connectionStatus !== 'session_expired') {
            this.setConnectionStatus('error');
          }
          this.emitHealth();
          return false;
        }

        client.catchUpUpdates?.();
        this.hadConnectionDrop = false;
        this.lastReconnectErrorAr = undefined;
        this.lastReceiveErrorAr = undefined;
        this.lastSyncAt = Date.now();
        this.setConnectionStatus('connected');
        this.emitHealth();
        return true;
      } catch (err) {
        if (isTelegramSessionExpiredError(err)) {
          this.handleSessionExpired();
          return false;
        }
        const mapped = mapMtcuteErrorToArabic(err);
        this.lastReconnectErrorAr = mapped.messageAr;
        this.setConnectionStatus(mapped.code === 'NETWORK_ERROR' ? 'reconnecting' : 'error');
        this.emitHealth();
        return false;
      } finally {
        this.reconnectPromise = null;
      }
    })();

    return this.reconnectPromise;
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

    let receivedFirstQrUrl = false;
    let timedOutWaitingForQr = false;
    let rapidLoopDetected = false;
    const recentUrlTimestamps: number[] = [];

    const initialQrTimer = setTimeout(() => {
      if (receivedFirstQrUrl || controller.signal.aborted || this.disposed) return;
      timedOutWaitingForQr = true;
      controller.abort(new Error('QR_TIMEOUT'));
    }, this.qrInitialTimeoutMs);

    const clearInitialTimer = () => {
      clearTimeout(initialQrTimer);
    };

    const raceWithAbort = async <T>(promise: Promise<T>): Promise<T> => {
      if (controller.signal.aborted) {
        throw controller.signal.reason ?? new Error('QR login cancelled');
      }
      return new Promise<T>((resolve, reject) => {
        const onAbort = () => {
          reject(controller.signal.reason ?? new Error('QR login cancelled'));
        };
        controller.signal.addEventListener('abort', onAbort, { once: true });
        promise.then(
          (val) => {
            controller.signal.removeEventListener('abort', onAbort);
            resolve(val);
          },
          (err) => {
            controller.signal.removeEventListener('abort', onAbort);
            reject(err);
          },
        );
      });
    };

    const client = this.ensureClient();
    try {
      await raceWithAbort(client.connect());
      if (controller.signal.aborted || this.disposed) {
        clearInitialTimer();
        if (timedOutWaitingForQr) {
          this.handleQrTimeout(controller);
        }
        return;
      }

      const user = await raceWithAbort(
        client.signInQr({
          abortSignal: controller.signal,
          onUrlUpdated: (url, expires) => {
            if (controller.signal.aborted || this.disposed) return;
            const cleanedUrl = typeof url === 'string' ? url.trim() : '';
            if (!cleanedUrl) {
              return;
            }
            if (!receivedFirstQrUrl) {
              receivedFirstQrUrl = true;
              clearInitialTimer();
            }
            const now = Date.now();
            recentUrlTimestamps.push(now);
            while (recentUrlTimestamps.length > 0 && now - recentUrlTimestamps[0]! > 3_000) {
              recentUrlTimestamps.shift();
            }
            if (recentUrlTimestamps.length > 4) {
              rapidLoopDetected = true;
              controller.abort(new Error('QR_CLOCK_SKEW'));
              return;
            }
            const expiresMs = expires instanceof Date ? expires.getTime() : now + 30_000;
            this.setAuthState({
              kind: 'qr_ready',
              qrUrl: cleanedUrl,
              expiresAt: Number.isFinite(expiresMs) ? expiresMs : now + 30_000,
            });
          },
          onQrScanned: () => {
            if (controller.signal.aborted || this.disposed) return;
            clearInitialTimer();
            this.setAuthState({ kind: 'qr_scanned' });
          },
          password: async () => {
            clearInitialTimer();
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
        }),
      );

      clearInitialTimer();
      if (!controller.signal.aborted && !this.disposed) {
        this.qrAbortController = null;
        this.pendingQr2fa = null;
        await this.completeAuthentication(user);
      }
    } catch (err) {
      clearInitialTimer();
      if (this.disposed) return;

      if (timedOutWaitingForQr) {
        this.handleQrTimeout(controller);
        return;
      }

      if (rapidLoopDetected) {
        if (this.qrAbortController === controller) {
          this.qrAbortController = null;
        }
        this.pendingQr2fa = null;
        const mapped = mapMtcuteErrorToArabic('QR_CLOCK_SKEW');
        this.setAuthState({
          kind: 'error',
          code: mapped.code,
          messageAr: mapped.messageAr,
        });
        return;
      }

      if (controller.signal.aborted) {
        return;
      }

      if (this.qrAbortController === controller) {
        this.qrAbortController = null;
      }
      this.pendingQr2fa = null;

      const rawMessage = err instanceof Error ? err.message : '';
      const shouldResetClient =
        !receivedFirstQrUrl ||
        /destroyed|connection closed|not connected|websocket/i.test(rawMessage);
      if (shouldResetClient) {
        this.resetClientInstance();
      }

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
    if (
      this.connectionStatus !== 'connected' ||
      !this.currentUser ||
      !this.isUpdatesLoopCurrentlyActive()
    ) {
      return {
        sent: false,
        uncertain: false,
        errorCode: 'NOT_CONNECTED',
        errorMessageAr:
          this.lastUpdatesErrorAr ??
          'الاتصال بـ Telegram أو استقبال التحديثات غير جاهز حالياً. لا يمكن إرسال الأمر.',
      };
    }

    const verified = await this.ensureBotVerified();
    if (!verified.ok || this.botIdentity.expectedBotId === null) {
      return {
        sent: false,
        uncertain: false,
        errorCode: verified.ok ? 'BOT_NOT_SELECTED' : verified.errorCode,
        errorMessageAr: verified.ok
          ? 'يرجى اختيار بوت التعبئة والتحقق من هويته أولاً قبل إرسال أي أمر.'
          : verified.errorMessageAr,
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
    if (
      this.connectionStatus !== 'connected' ||
      !this.currentUser ||
      !this.isUpdatesLoopCurrentlyActive()
    ) {
      return {
        sent: false,
        uncertain: false,
        errorCode: 'NOT_CONNECTED',
        errorMessageAr:
          this.lastUpdatesErrorAr ??
          'الاتصال بـ Telegram أو استقبال التحديثات غير جاهز حالياً. لا يمكن تنفيذ زر البوت.',
      };
    }

    const verified = await this.ensureBotVerified();
    if (!verified.ok || this.botIdentity.expectedBotId === null) {
      return {
        sent: false,
        uncertain: false,
        errorCode: verified.ok ? 'BOT_NOT_SELECTED' : verified.errorCode,
        errorMessageAr: verified.ok
          ? 'يرجى اختيار بوت التعبئة والتحقق من هويته أولاً قبل تنفيذ أي زر.'
          : verified.errorMessageAr,
      };
    }

    const inferredKind =
      button.kind ??
      (button.callbackData !== undefined
        ? 'callback'
        : button.url !== undefined
          ? 'url'
          : button.copyText !== undefined
            ? 'copy'
            : 'unsupported');

    if (inferredKind === 'reply_text') {
      return this.sendCommand({
        clientRequestId: `reply-kbd-${messageId}-${Date.now()}`,
        text: button.text,
        createdAt: Date.now(),
      });
    }

    if (inferredKind === 'url') {
      return {
        sent: false,
        uncertain: false,
        errorCode: 'URL_BUTTON_USE_LINK',
        errorMessageAr: 'هذا زر رابط خارجي؛ يرجى فتحه مباشرة عبر الرابط الآمن.',
      };
    }

    if (inferredKind === 'copy') {
      return {
        sent: false,
        uncertain: false,
        errorCode: 'COPY_BUTTON_USE_CLIPBOARD',
        errorMessageAr: 'هذا زر نسخ نص؛ يرجى استخدام إجراء النسخ المباشر.',
      };
    }

    if (inferredKind === 'unsupported') {
      return {
        sent: false,
        uncertain: false,
        errorCode: 'UNSUPPORTED_BUTTON',
        errorMessageAr:
          button.unsupportedReasonAr ?? 'نوع هذا الزر غير مدعوم للتنفيذ من الواجهة.',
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

    if (button.requiresPassword) {
      return {
        sent: false,
        uncertain: false,
        errorCode: 'CALLBACK_REQUIRES_PASSWORD',
        errorMessageAr: 'يتطلب هذا الزر تأكيد كلمة مرور الحساب في تطبيق Telegram الرسمي.',
      };
    }

    const rawBytes =
      this.rawCallbacksByMsg.get(messageId)?.get(button.callbackData) ??
      utf8Encoder.encode(button.callbackData);

    const client = this.ensureClient();
    const botId = this.botIdentity.expectedBotId;
    if (botId === null) {
      return {
        sent: false,
        uncertain: false,
        errorCode: 'BOT_NOT_SELECTED',
        errorMessageAr: 'لم يُحدد بوت بعد.',
      };
    }
    try {
      const answer = await client.getCallbackAnswer(
        botId,
        messageId,
        rawBytes,
      );
      const safeUrl =
        answer && isSafeExternalUrl(answer.url) ? answer.url!.trim() : undefined;
      return {
        sent: true,
        messageId,
        timestamp: Date.now(),
        callbackAnswerText: answer?.message,
        callbackAnswerShowAlert: answer?.alert,
        callbackAnswerUrl: safeUrl,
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
    const history = await this.fetchChatHistory(limit);
    const botOnly: BotMessageEvent[] = [];
    for (const item of history) {
      if (item.isOutgoing) continue;
      if (!this.isTrustedBotMessage(item)) continue;
      botOnly.push(item);
    }
    return botOnly;
  }

  async fetchChatHistory(limit = 50): Promise<readonly ChatHistoryMessage[]> {
    if (!this.currentUser) {
      return [];
    }

    const verified = await this.ensureBotVerified();
    if (!verified.ok || this.botIdentity.expectedBotId === null) {
      return [];
    }

    const botId = this.botIdentity.expectedBotId;
    const client = this.ensureClient();
    const messages = await client.getHistory(botId, limit);
    const events: ChatHistoryMessage[] = [];

    for (const msg of messages) {
      // Strict chat isolation: ignore any message outside the selected bot private chat
      if (msg.chat.id !== botId) {
        continue;
      }

      if (msg.isOutgoing) {
        if (msg.sender.id !== this.currentUser.id) {
          continue;
        }
        const mapped = mapMtcuteMessageToBotEvent(msg, this.botIdentityVerified);
        events.push({
          ...mapped.event,
          isOutgoing: true,
        });
        continue;
      }

      if (msg.sender.id !== this.botIdentity.expectedBotId) {
        continue;
      }

      const mapped = mapMtcuteMessageToBotEvent(msg, this.botIdentityVerified);
      if (mapped.rawCallbackBytes.size > 0) {
        this.rawCallbacksByMsg.set(mapped.event.messageId, mapped.rawCallbackBytes);
      }
      if (this.isTrustedBotMessage(mapped.event)) {
        events.push({
          ...mapped.event,
          isOutgoing: false,
        });
      }
    }

    this.lastSyncAt = Date.now();
    this.emitHealth();
    return events.sort((a, b) => a.messageId - b.messageId);
  }

  subscribeMessages(listener: (event: BotMessageEvent) => void): () => void {
    this.messageListeners.add(listener);
    return () => {
      this.messageListeners.delete(listener);
    };
  }

  subscribeOutgoingMessages(listener: (event: ChatHistoryMessage) => void): () => void {
    this.outgoingMessageListeners.add(listener);
    return () => {
      this.outgoingMessageListeners.delete(listener);
    };
  }

  subscribeConnection(listener: (status: ConnectionStatus) => void): () => void {
    this.connectionListeners.add(listener);
    return () => {
      this.connectionListeners.delete(listener);
    };
  }

  subscribeHealth(listener: (info: TransportHealthInfo) => void): () => void {
    this.healthListeners.add(listener);
    return () => {
      this.healthListeners.delete(listener);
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
    this.botVerificationState = 'none';
    this.updatesReadiness = 'idle';
    this.updatesStartPromise = null;
    this.reconnectPromise = null;
    this.lastUpdatesErrorAr = undefined;
    this.lastReceiveErrorAr = undefined;
    this.lastReconnectErrorAr = undefined;
    this.hadConnectionDrop = false;
    this.setConnectionStatus('disconnected');
    this.setAuthState({ kind: 'unauthenticated' });
    this.emitHealth();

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
    this.outgoingMessageListeners.clear();
    this.connectionListeners.clear();
    this.healthListeners.clear();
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

    // Listeners are registered BEFORE prepare(), connect(), login, or startUpdatesLoop()
    this.clientUnsubscribers.push(
      client.onNewMessage((msg) => this.handleIncomingMtcuteMessage(msg, false)),
      client.onEditMessage((msg) => this.handleIncomingMtcuteMessage(msg, true)),
      client.onConnectionState((state) => this.handleClientConnectionState(state)),
      client.onError((err) => this.handleClientError(err)),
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

  private isUpdatesLoopCurrentlyActive(): boolean {
    if (this.updatesReadiness !== 'active') return false;
    if (this.client?.isUpdatesLoopActive) {
      return this.client.isUpdatesLoopActive();
    }
    return true;
  }

  private handleClientConnectionState(state: MtcuteConnectionState): void {
    if (this.connectionStatus === 'session_expired') return;
    if (this.authState.kind === 'error' && this.authState.code === 'BOT_IDENTITY_MISMATCH') {
      return;
    }

    if (state === 'connecting') {
      if (this.currentUser) {
        this.hadConnectionDrop = true;
        this.setConnectionStatus('reconnecting');
      } else {
        this.setConnectionStatus('connecting');
      }
      this.emitHealth();
      return;
    }

    if (state === 'offline') {
      this.hadConnectionDrop = true;
      this.lastReconnectErrorAr = 'انقطع الاتصال بخوادم Telegram. جارٍ انتظار استعادة الشبكة...';
      this.setConnectionStatus('offline');
      this.emitHealth();
      return;
    }

    if (state === 'connected' || state === 'updating') {
      if (!this.currentUser) {
        this.setConnectionStatus('disconnected');
        this.emitHealth();
        return;
      }

      // Never report "connected" unless a bot is selected, verified, AND updates reception is active
      if (this.botIdentity.expectedBotId === null && !this.botIdentity.botUsername) {
        this.setConnectionStatus('disconnected');
        this.emitHealth();
        return;
      }
      if (!this.botIdentityVerified || !this.isUpdatesLoopCurrentlyActive()) {
        void this.reconnectAndSync();
        return;
      }

      this.lastReconnectErrorAr = undefined;
      this.lastSyncAt = Date.now();
      this.setConnectionStatus('connected');
      if (this.hadConnectionDrop) {
        this.hadConnectionDrop = false;
        this.client?.catchUpUpdates?.();
      }
      this.emitHealth();
    }
  }

  private handleClientError(err: Error): void {
    if (isTelegramSessionExpiredError(err)) {
      this.handleSessionExpired();
      return;
    }

    const mapped = mapMtcuteErrorToArabic(err);
    const rawMsg = err?.message ?? '';
    const isUpdatesError = /update|getstate|getdifference|loop|pts|seq|qts/i.test(rawMsg);
    const loopStopped = Boolean(this.client?.isUpdatesLoopActive && !this.client.isUpdatesLoopActive());

    if (isUpdatesError || (this.currentUser && loopStopped && this.updatesReadiness === 'active')) {
      this.updatesReadiness = 'error';
      this.lastUpdatesErrorAr = `خطأ في حلقة استقبال تحديثات Telegram: ${mapped.messageAr}`;
      if (this.currentUser) {
        this.setConnectionStatus('error');
      }
    } else if (mapped.code === 'NETWORK_ERROR') {
      this.hadConnectionDrop = true;
      this.lastReconnectErrorAr = mapped.messageAr;
      if (this.currentUser) {
        this.setConnectionStatus('reconnecting');
      }
    } else {
      this.lastReceiveErrorAr = `خطأ في اتصال Telegram: ${mapped.messageAr}`;
      if (this.currentUser && this.connectionStatus !== 'connected') {
        this.setConnectionStatus('error');
      }
    }

    this.emitHealth();
  }

  private handleIncomingMtcuteMessage(
    msg: MtprotoClientMessageLike,
    isEdited: boolean,
  ): void {
    // Strict chat isolation
    if (
      this.botIdentity.expectedBotId === null ||
      msg.chat.id !== this.botIdentity.expectedBotId
    ) {
      return;
    }

    if (!this.botIdentityVerified) {
      return;
    }

    if (msg.isOutgoing) {
      if (this.currentUser && msg.sender.id === this.currentUser.id) {
        const { event } = mapMtcuteMessageToBotEvent(msg, this.botIdentityVerified, isEdited);
        const outgoingEvent: ChatHistoryMessage = {
          ...event,
          isOutgoing: true,
        };
        for (const listener of this.outgoingMessageListeners) {
          listener(outgoingEvent);
        }
      }
      return;
    }

    if (msg.sender.id !== this.botIdentity.expectedBotId) {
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

    this.lastSyncAt = Date.now();
    this.lastReceiveErrorAr = undefined;
    for (const listener of this.messageListeners) {
      listener(event);
    }
    this.emitHealth();
  }

  private async ensureUpdatesLoopActive(): Promise<boolean> {
    if (this.disposed) return false;
    if (this.updatesStartPromise) {
      return this.updatesStartPromise;
    }

    const client = this.ensureClient();
    this.updatesStartPromise = (async () => {
      this.updatesReadiness = 'starting';
      this.emitHealth();

      try {
        await client.startUpdatesLoop();
        const isActive = client.isUpdatesLoopActive ? client.isUpdatesLoopActive() : true;
        if (!isActive) {
          this.updatesReadiness = 'error';
          this.lastUpdatesErrorAr =
            'فشل تفعيل حلقة استقبال تحديثات Telegram الفورية. يرجى إعادة المحاولة.';
          this.emitHealth();
          return false;
        }

        this.updatesReadiness = 'active';
        this.lastUpdatesErrorAr = undefined;
        this.lastReceiveErrorAr = undefined;
        this.lastSyncAt = Date.now();
        this.emitHealth();
        return true;
      } catch (err) {
        if (isTelegramSessionExpiredError(err)) {
          this.handleSessionExpired();
          return false;
        }
        const mapped = mapMtcuteErrorToArabic(err);
        this.updatesReadiness = 'error';
        this.lastUpdatesErrorAr =
          mapped.code !== 'UNKNOWN_ERROR'
            ? `تعذر بدء استقبال تحديثات Telegram: ${mapped.messageAr}`
            : 'تعذر بدء استقبال تحديثات Telegram الفورية. تحقق من الاتصال وأعد المحاولة.';
        this.emitHealth();
        return false;
      } finally {
        this.updatesStartPromise = null;
      }
    })();

    return this.updatesStartPromise;
  }

  private async completeAuthentication(user: MtprotoClientUserLike): Promise<void> {
    const profile: UserProfile = {
      id: user.id,
      displayName: user.displayName,
      username: user.username ?? undefined,
    };
    this.currentUser = profile;

    // 0. If no bot is configured yet, allow authenticated session so user can select their bot
    if (this.botIdentity.expectedBotId === null && !this.botIdentity.botUsername) {
      this.botIdentityVerified = false;
      this.botVerificationState = 'none';
      this.setConnectionStatus('disconnected');
      this.setAuthState({ kind: 'authenticated', user: profile });
      this.emitHealth();
      return;
    }

    // 1. Verify bot identity BEFORE dispatching/accepting updates so no verified message is dropped
    const botCheck = await this.ensureBotVerified();
    if (!botCheck.ok) {
      if (botCheck.errorCode === 'BOT_IDENTITY_MISMATCH') {
        this.botVerificationState = 'mismatch';
        this.setConnectionStatus('error');
        this.setAuthState({
          kind: 'error',
          code: 'BOT_IDENTITY_MISMATCH',
          messageAr: botCheck.errorMessageAr,
          botMismatch: botCheck.botMismatch,
        });
        this.emitHealth();
        return;
      }

      this.botVerificationState = 'error';
      this.lastReceiveErrorAr = botCheck.errorMessageAr;
      this.setConnectionStatus('error');
      this.setAuthState({ kind: 'authenticated', user: profile });
      this.emitHealth();
      return;
    }

    // 2. Start & verify Telegram updates loop (never swallow errors)
    const updatesOk = await this.ensureUpdatesLoopActive();
    if (!updatesOk) {
      if (this.connectionStatus !== 'session_expired') {
        this.setConnectionStatus('error');
        this.setAuthState({ kind: 'authenticated', user: profile });
      }
      this.emitHealth();
      return;
    }

    // 3. Only mark fully connected when BOTH sending (bot verified) AND receiving (updates active) are ready
    this.hadConnectionDrop = false;
    this.lastReconnectErrorAr = undefined;
    this.setConnectionStatus('connected');
    this.setAuthState({ kind: 'authenticated', user: profile });
    this.emitHealth();
  }

  private async ensureBotVerified(): Promise<
    | { readonly ok: true }
    | {
        readonly ok: false;
        readonly errorCode: string;
        readonly errorMessageAr: string;
        readonly botMismatch?: BotIdentityMismatchInfo;
      }
  > {
    if (this.botIdentityVerified && this.botIdentity.expectedBotId !== null) {
      return { ok: true };
    }

    if (this.botIdentity.expectedBotId === null && !this.botIdentity.botUsername) {
      this.botVerificationState = 'none';
      return {
        ok: false,
        errorCode: 'BOT_NOT_SELECTED',
        errorMessageAr: 'يرجى اختيار بوت التعبئة من محادثاتك أو عبر البحث قبل إرسال أي أمر.',
      };
    }

    const client = this.ensureClient();
    const lookupTarget = this.botIdentity.botUsername ?? this.botIdentity.expectedBotId!;
    const label = this.botIdentity.botUsername ?? String(this.botIdentity.expectedBotId);
    try {
      const peer = await client.getPeer(lookupTarget);
      const hasPinnedExpectedId = this.botIdentity.expectedBotId !== null;
      const idMatches = hasPinnedExpectedId
        ? this.verifyBotIdentity(peer.id)
        : peer.id > 0;
      if (peer.type !== 'user' || peer.isBot !== true || !idMatches) {
        this.botIdentityVerified = false;
        this.botVerificationState = 'mismatch';
        const expectedBotId = this.botIdentity.expectedBotId ?? peer.id;
        let reasonAr = `فشل التحقق الصارم من المعرف الرقمي للبوت @${label} (المتوقع: ${expectedBotId}، الفعلي من Telegram: ${peer.id}). تم إيقاف المراسلة حمايةً لحسابك.`;
        if (peer.type !== 'user') {
          reasonAr = `فشل التحقق الصارم من هوية @${label}: الحساب المعاد من Telegram نوعه (${peer.type}) وليس حساب بوت، والمعرف العائد هو (${peer.id}). تم إيقاف المراسلة حمايةً لحسابك.`;
        } else if (peer.isBot !== true) {
          reasonAr = `فشل التحقق الصارم من هوية @${label}: الحساب المعاد (${peer.id}) ليس بوت Telegram (isBot = ${String(peer.isBot ?? false)}). تم إيقاف المراسلة حمايةً لحسابك.`;
        }
        return {
          ok: false,
          errorCode: 'BOT_IDENTITY_MISMATCH',
          errorMessageAr: reasonAr,
          botMismatch: {
            botUsername: label,
            expectedBotId,
            resolvedBotId: peer.id,
            peerType: peer.type,
            isBot: peer.isBot,
            resolvedUsername: peer.username,
          },
        };
      }

      this.botIdentity = {
        expectedBotId: peer.id,
        botUsername: peer.username ?? this.botIdentity.botUsername,
        displayName: peer.displayName?.trim() || this.botIdentity.displayName || label,
      };
      this.botIdentityVerified = true;
      this.botVerificationState = 'verified';
      return { ok: true };
    } catch (err) {
      if (isTelegramSessionExpiredError(err)) {
        this.handleSessionExpired();
      }
      this.botVerificationState = 'error';
      const mapped = mapMtcuteErrorToArabic(err);
      return {
        ok: false,
        errorCode: mapped.code,
        errorMessageAr: `تعذر التحقق من هوية البوت @${label} عبر Telegram حالياً. يرجى المحاولة لاحقاً.`,
      };
    }
  }

  private handleSessionExpired(): void {
    this.botIdentityVerified = false;
    this.botVerificationState = 'none';
    this.updatesReadiness = 'idle';
    this.setConnectionStatus('session_expired');
    if (this.authState.kind !== 'authenticated') {
      const mapped = mapMtcuteErrorToArabic('AUTH_KEY_UNREGISTERED');
      this.setAuthState({
        kind: 'error',
        code: mapped.code,
        messageAr: mapped.messageAr,
      });
    }
    this.emitHealth();
  }

  private handleQrTimeout(controller: AbortController): void {
    if (this.qrAbortController === controller) {
      this.qrAbortController = null;
    }
    this.pendingQr2fa = null;
    this.resetClientInstance();
    const mapped = mapMtcuteErrorToArabic('QR_TIMEOUT');
    this.setAuthState({
      kind: 'error',
      code: mapped.code,
      messageAr: mapped.messageAr,
    });
  }

  private resetClientInstance(): void {
    this.detachClientListeners();
    if (this.client) {
      const oldClient = this.client;
      this.client = null;
      void oldClient.destroy().catch(() => undefined);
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
    this.emitHealth();
  }

  private emitHealth(): void {
    const info = this.getHealthInfo();
    for (const listener of this.healthListeners) {
      listener(info);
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
