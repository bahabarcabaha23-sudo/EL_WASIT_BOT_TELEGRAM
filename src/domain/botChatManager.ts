import type { BotProtocolAdapter, ParsedBotReply } from '../protocol/types';
import {
  compareChatMessages,
  type OperationStore,
} from '../storage/indexedDb';
import type { SafeLogger } from '../storage/logger';
import type {
  BotMessageEvent,
  BotTransport,
  ChatHistoryMessage,
  ConnectionStatus,
  InlineButton,
  SendMessageResult,
} from '../transport/BotTransport';
import type {
  BotChatMessage,
  ChatSyncReason,
  ChatSyncState,
} from './types';

export interface BotChatManagerConfig {
  readonly transport: BotTransport;
  readonly protocol: BotProtocolAdapter;
  readonly store: OperationStore;
  readonly logger: SafeLogger;
  readonly accountId?: string;
  readonly pollIntervalMs?: number;
  readonly maxConsecutivePolls?: number;
  readonly syncCooldownMs?: number;
}

export interface ActiveReplyKeyboard {
  readonly messageId: number;
  readonly buttons: ReadonlyArray<readonly InlineButton[]>;
  readonly oneTime: boolean;
  readonly placeholder?: string;
}

export type IncomingBotMessageListener = (
  event: BotMessageEvent,
  chatMessage: BotChatMessage,
  parsed: ParsedBotReply,
) => void | Promise<void>;

export type BotChatStateListener = (snapshot: {
  readonly messages: readonly BotChatMessage[];
  readonly activeReplyKeyboard: ActiveReplyKeyboard | null;
  readonly syncState: ChatSyncState;
}) => void;

export type ChatButtonExecutionResult =
  | {
      readonly ok: true;
      readonly kind: 'callback' | 'reply_text' | 'url' | 'copy';
      readonly sendResult?: SendMessageResult;
      readonly url?: string;
      readonly copyText?: string;
      readonly feedbackAr?: string;
      readonly showAlert?: boolean;
    }
  | {
      readonly ok: false;
      readonly kind: 'callback' | 'reply_text' | 'url' | 'copy' | 'unsupported';
      readonly errorCode: string;
      readonly errorMessageAr: string;
      readonly uncertain?: boolean;
    };

function isSafeExternalUrl(url: string | undefined): url is string {
  if (!url) return false;
  const trimmed = url.trim();
  return /^https?:\/\//i.test(trimmed) || /^tg:\/\//i.test(trimmed);
}

function serializeButtons(
  buttons: ReadonlyArray<readonly InlineButton[]> | undefined,
): string {
  if (!buttons || buttons.length === 0) return '';
  return JSON.stringify(buttons);
}

function hasMessageContentChanged(
  existing: BotChatMessage,
  incoming: BotChatMessage,
): boolean {
  return (
    existing.text !== incoming.text ||
    existing.sensitiveCardCode !== incoming.sensitiveCardCode ||
    existing.parseOutcome !== incoming.parseOutcome ||
    serializeButtons(existing.inlineButtons) !== serializeButtons(incoming.inlineButtons) ||
    serializeButtons(existing.replyKeyboard) !== serializeButtons(incoming.replyKeyboard) ||
    Boolean(existing.replyKeyboardHide) !== Boolean(incoming.replyKeyboardHide)
  );
}

export type BalanceInquiryStatus =
  | 'success'
  | 'unrecognized_reply'
  | 'rejected_or_error'
  | 'no_reply_timeout'
  | 'send_failed';

export type BalanceInquiryResult =
  | {
      readonly ok: true;
      readonly status: 'success';
      readonly balance: number;
      readonly rawText: string;
      readonly receivedAt: number;
    }
  | {
      readonly ok: false;
      readonly status: Exclude<BalanceInquiryStatus, 'success'>;
      readonly errorMessageAr: string;
      readonly rawText?: string;
    };

export const DEFAULT_CLOCK_SKEW_TOLERANCE_MS = 2 * 60 * 60 * 1000;

export function normalizeEpochMs(timestamp: number): number {
  if (!Number.isFinite(timestamp) || timestamp <= 0) return 0;
  return timestamp < 10_000_000_000 ? timestamp * 1000 : timestamp;
}

export class BotChatManager {
  private readonly transport: BotTransport;
  private readonly protocol: BotProtocolAdapter;
  private readonly store: OperationStore;
  private readonly logger: SafeLogger;
  private readonly accountId: string;
  private readonly pollIntervalMs: number;
  private readonly maxConsecutivePolls: number;
  private readonly syncCooldownMs: number;

  private messages: BotChatMessage[] = [];
  private activeReplyKeyboard: ActiveReplyKeyboard | null = null;
  private syncState: ChatSyncState = {
    isSyncing: false,
    isPollingActive: false,
    unreadCount: 0,
  };

  private readonly seenLiveUpdateKeys = new Set<string>();
  private readonly unsubscribers: Array<() => void> = [];
  private readonly stateListeners = new Set<BotChatStateListener>();
  private readonly incomingBotMessageListeners = new Set<IncomingBotMessageListener>();

  private chatViewOpenCount = 0;
  private hadDisconnectSinceLastSync = false;
  private pollTimer: ReturnType<typeof setInterval> | null = null;
  private consecutivePollCount = 0;
  private activeSyncPromise: Promise<void> | null = null;
  private lastHistorySyncAt = 0;
  private disposed = false;

  constructor(config: BotChatManagerConfig) {
    this.transport = config.transport;
    this.protocol = config.protocol;
    this.store = config.store;
    this.logger = config.logger;
    this.accountId = config.accountId ?? 'default';
    this.pollIntervalMs = config.pollIntervalMs ?? 4_000;
    this.maxConsecutivePolls = config.maxConsecutivePolls ?? 15;
    this.syncCooldownMs = config.syncCooldownMs ?? 2_500;

    this.unsubscribers.push(
      this.transport.subscribeMessages((event) => {
        void this.handleLiveBotMessage(event);
      }),
    );

    if (this.transport.subscribeOutgoingMessages) {
      this.unsubscribers.push(
        this.transport.subscribeOutgoingMessages((event) => {
          void this.handleOutgoingTransportMessage(event);
        }),
      );
    }

    this.unsubscribers.push(
      this.transport.subscribeConnection((status) => {
        void this.handleConnectionChange(status);
      }),
    );
  }

  async initialize(): Promise<readonly BotChatMessage[]> {
    if (this.store.loadChatMessages) {
      const stored = await this.store.loadChatMessages(this.accountId);
      this.messages = [...stored].sort(compareChatMessages);
      this.recomputeReplyKeyboard();
      this.notifyState();
    }

    if (this.transport.getConnectionStatus() === 'connected') {
      await this.syncHistory({ reason: 'initial', limit: 50, force: true });
    }

    this.evaluatePolling();
    return this.getMessages();
  }

  getMessages(): readonly BotChatMessage[] {
    return [...this.messages];
  }

  getActiveReplyKeyboard(): ActiveReplyKeyboard | null {
    return this.activeReplyKeyboard;
  }

  getSyncState(): ChatSyncState {
    return this.syncState;
  }

  subscribe(listener: BotChatStateListener): () => void {
    this.stateListeners.add(listener);
    return () => {
      this.stateListeners.delete(listener);
    };
  }

  subscribeIncomingBotMessages(listener: IncomingBotMessageListener): () => void {
    this.incomingBotMessageListeners.add(listener);
    return () => {
      this.incomingBotMessageListeners.delete(listener);
    };
  }

  openChatView(): void {
    if (this.disposed) return;
    this.chatViewOpenCount += 1;
    this.consecutivePollCount = 0;
    if (this.syncState.unreadCount !== 0) {
      this.syncState = { ...this.syncState, unreadCount: 0 };
      this.notifyState();
    }
    if (this.transport.getConnectionStatus() === 'connected') {
      void this.syncHistory({ reason: 'chat_opened', limit: 60, force: true });
    }
    this.evaluatePolling();
  }

  closeChatView(): void {
    this.chatViewOpenCount = Math.max(0, this.chatViewOpenCount - 1);
    this.evaluatePolling();
  }

  markAllRead(): void {
    if (this.syncState.unreadCount === 0) return;
    this.syncState = { ...this.syncState, unreadCount: 0 };
    this.notifyState();
  }

  async recordOutgoingSend(params: {
    readonly messageId: number;
    readonly text: string;
    readonly timestamp: number;
    readonly clientRequestId?: string;
    readonly replyToMessageId?: number;
  }): Promise<BotChatMessage> {
    const botId = this.transport.getBotIdentity().expectedBotId;
    if (botId === null) {
      throw new Error('Cannot record outgoing message without a selected bot ID.');
    }
    const userId = this.transport.getCurrentUser()?.id ?? 0;

    if (this.activeReplyKeyboard?.oneTime) {
      this.activeReplyKeyboard = null;
    }

    const msg: BotChatMessage = {
      key: `msg:${params.messageId}`,
      messageId: params.messageId,
      clientRequestId: params.clientRequestId,
      chatId: botId,
      senderId: userId,
      direction: 'outgoing',
      text: params.text,
      replyToMessageId: params.replyToMessageId,
      timestamp: params.timestamp,
      isEdited: false,
      source: 'local_send',
    };

    await this.upsertChatMessage(msg);
    this.notifyState();
    return msg;
  }

  async requestBalance(timeoutMs = 15_000): Promise<BalanceInquiryResult> {
    if (this.disposed) {
      return {
        ok: false,
        status: 'send_failed',
        errorMessageAr: 'تم إغلاق مدير المحادثة.',
      };
    }

    if (this.transport.getBotIdentity().expectedBotId === null) {
      return {
        ok: false,
        status: 'send_failed',
        errorMessageAr: 'يرجى اختيار بوت التعبئة والتحقق من هويته أولاً قبل طلب الرصيد.',
      };
    }

    if (this.transport.getConnectionStatus() !== 'connected') {
      return {
        ok: false,
        status: 'send_failed',
        errorMessageAr: 'الاتصال بالبوت غير نشط حالياً. تعذر إرسال طلب الرصيد.',
      };
    }

    const clientRequestId = `bal-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    const commandText = this.protocol.buildBalanceCommand();
    const sendStartedAt = Date.now();
    let targetOutgoingId: number | undefined;

    const bufferedEvents: Array<{
      readonly event: BotMessageEvent;
      readonly parsed: ParsedBotReply;
    }> = [];
    let resolved = false;
    let resolveBalance!: (res: BalanceInquiryResult) => void;
    let timeoutHandle: ReturnType<typeof setTimeout> | null = null;
    let midPollHandle: ReturnType<typeof setTimeout> | null = null;

    const resultPromise = new Promise<BalanceInquiryResult>((resolve) => {
      resolveBalance = resolve;
    });

    const cleanup = (unsub?: () => void) => {
      if (timeoutHandle) {
        clearTimeout(timeoutHandle);
        timeoutHandle = null;
      }
      if (midPollHandle) {
        clearTimeout(midPollHandle);
        midPollHandle = null;
      }
      unsub?.();
    };

    const tryMatchEvent = (
      event: BotMessageEvent,
      parsed: ParsedBotReply,
    ): BalanceInquiryResult | null => {
      if (targetOutgoingId === undefined) {
        return null;
      }

      const isDirectReply = event.replyToMessageId === targetOutgoingId;
      const eventTimeMs = normalizeEpochMs(event.timestamp);
      const isAfterSendById = event.messageId > targetOutgoingId;
      const isWithinClockTolerance =
        eventTimeMs >= normalizeEpochMs(sendStartedAt) - DEFAULT_CLOCK_SKEW_TOLERANCE_MS;
      const isUnthreadedCandidate =
        event.replyToMessageId === undefined && (isAfterSendById || isWithinClockTolerance);

      if (!isDirectReply && !isUnthreadedCandidate) {
        return null;
      }

      if (
        !isDirectReply &&
        parsed.outcome !== 'balance_info' &&
        (parsed.botOrderId !== undefined ||
          parsed.extractedPhone !== undefined ||
          parsed.extractedAmount !== undefined)
      ) {
        return null;
      }

      if (parsed.outcome === 'balance_info' && parsed.extractedBalance !== undefined) {
        return {
          ok: true,
          status: 'success',
          balance: parsed.extractedBalance,
          rawText: parsed.rawText,
          receivedAt: eventTimeMs || Date.now(),
        };
      }

      if (
        parsed.outcome === 'unregistered' ||
        parsed.outcome === 'pending_registration' ||
        parsed.outcome === 'failed'
      ) {
        return {
          ok: false,
          status: 'rejected_or_error',
          rawText: parsed.rawText,
          errorMessageAr: parsed.summaryAr,
        };
      }

      return {
        ok: false,
        status: 'unrecognized_reply',
        rawText: parsed.rawText,
        errorMessageAr:
          'وصل رد من البوت عند طلب الرصيد لكن صيغته غير معروفة للمحلل. راجع النص الأصلي أدناه.',
      };
    };

    const unsubIncoming = this.subscribeIncomingBotMessages((event, _msg, parsed) => {
      if (resolved) return;
      if (targetOutgoingId === undefined) {
        bufferedEvents.push({ event, parsed });
        return;
      }
      const matched = tryMatchEvent(event, parsed);
      if (matched) {
        resolved = true;
        cleanup(unsubIncoming);
        resolveBalance(matched);
      }
    });

    const sendRes = await this.transport.sendCommand({
      clientRequestId,
      text: commandText,
      createdAt: sendStartedAt,
    });

    if (!sendRes.sent) {
      resolved = true;
      cleanup(unsubIncoming);
      return {
        ok: false,
        status: 'send_failed',
        errorMessageAr: sendRes.errorMessageAr,
      };
    }

    targetOutgoingId = sendRes.messageId;
    await this.recordOutgoingSend({
      messageId: sendRes.messageId,
      text: commandText,
      timestamp: sendRes.timestamp,
      clientRequestId,
    });

    for (const item of bufferedEvents) {
      if (resolved) break;
      const matched = tryMatchEvent(item.event, item.parsed);
      if (matched) {
        resolved = true;
        cleanup(unsubIncoming);
        return matched;
      }
    }

    timeoutHandle = setTimeout(() => {
      if (resolved) return;
      resolved = true;
      cleanup(unsubIncoming);
      resolveBalance({
        ok: false,
        status: 'no_reply_timeout',
        errorMessageAr: 'انتهت مهلة انتظار رد البوت على طلب الرصيد دون وصول أي رد.',
      });
    }, timeoutMs);

    if (timeoutMs >= 300) {
      midPollHandle = setTimeout(() => {
        if (!resolved && this.transport.getConnectionStatus() === 'connected') {
          void this.syncHistory({ reason: 'poll', limit: 20, force: true });
        }
      }, Math.max(150, Math.floor(timeoutMs * 0.55)));
    }

    return resultPromise;
  }

  async sendChatText(
    text: string,
    options: { readonly replyToMessageId?: number } = {},
  ): Promise<SendMessageResult> {
    const trimmed = text.trim();
    if (!trimmed) {
      return {
        sent: false,
        uncertain: false,
        errorCode: 'EMPTY_MESSAGE',
        errorMessageAr: 'لا يمكن إرسال رسالة فارغة.',
      };
    }

    if (this.transport.getBotIdentity().expectedBotId === null) {
      return {
        sent: false,
        uncertain: false,
        errorCode: 'BOT_NOT_SELECTED',
        errorMessageAr: 'يرجى اختيار بوت التعبئة والتحقق من هويته أولاً قبل إرسال أي أمر.',
      };
    }

    if (this.transport.getConnectionStatus() !== 'connected') {
      return {
        sent: false,
        uncertain: false,
        errorCode: 'NOT_CONNECTED',
        errorMessageAr: 'الاتصال بالبوت غير نشط حالياً. تعذر إرسال الرسالة.',
      };
    }

    const clientRequestId = `chat-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    const sendResult = await this.transport.sendCommand({
      clientRequestId,
      text: trimmed,
      createdAt: Date.now(),
      replyToMessageId: options.replyToMessageId,
    });

    if (sendResult.sent) {
      await this.recordOutgoingSend({
        messageId: sendResult.messageId,
        text: trimmed,
        timestamp: sendResult.timestamp,
        clientRequestId,
        replyToMessageId: options.replyToMessageId,
      });
      this.consecutivePollCount = 0;
      this.evaluatePolling();
    }

    return sendResult;
  }

  async executeChatButton(
    messageId: number,
    button: InlineButton,
  ): Promise<ChatButtonExecutionResult> {
    const kind =
      button.kind ??
      (button.callbackData !== undefined
        ? 'callback'
        : button.url !== undefined
          ? 'url'
          : button.copyText !== undefined
            ? 'copy'
            : 'unsupported');

    if (kind === 'reply_text') {
      const sendResult = await this.sendChatText(button.text);
      if (!sendResult.sent) {
        return {
          ok: false,
          kind: 'reply_text',
          errorCode: sendResult.errorCode,
          errorMessageAr: sendResult.errorMessageAr,
          uncertain: sendResult.uncertain,
        };
      }
      return {
        ok: true,
        kind: 'reply_text',
        sendResult,
      };
    }

    if (kind === 'url') {
      if (!isSafeExternalUrl(button.url)) {
        return {
          ok: false,
          kind: 'url',
          errorCode: 'UNSAFE_URL',
          errorMessageAr: 'هذا الرابط غير مدعوم أو غير آمن للفتح من المتصفح.',
        };
      }
      return {
        ok: true,
        kind: 'url',
        url: button.url.trim(),
      };
    }

    if (kind === 'copy') {
      const copyText = button.copyText ?? button.text;
      return {
        ok: true,
        kind: 'copy',
        copyText,
      };
    }

    if (kind === 'unsupported') {
      return {
        ok: false,
        kind: 'unsupported',
        errorCode: 'UNSUPPORTED_BUTTON',
        errorMessageAr:
          button.unsupportedReasonAr ?? 'نوع هذا الزر غير مدعوم للتنفيذ من الواجهة.',
      };
    }

    const res = await this.transport.clickInlineButton(messageId, button);
    if (!res.sent) {
      return {
        ok: false,
        kind: 'callback',
        errorCode: res.errorCode,
        errorMessageAr: res.errorMessageAr,
        uncertain: res.uncertain,
      };
    }

    this.consecutivePollCount = 0;
    return {
      ok: true,
      kind: 'callback',
      sendResult: res,
      url: res.callbackAnswerUrl,
      feedbackAr: res.callbackAnswerText,
      showAlert: res.callbackAnswerShowAlert,
    };
  }

  /**
   * Synchronizes conversation history from the bot using getHistory (read-only).
   * NEVER resends any financial command.
   * All fetched messages flow through the same ingestion pipeline as live updates.
   */
  async syncHistory(options: {
    readonly reason: ChatSyncReason;
    readonly limit?: number;
    readonly force?: boolean;
  }): Promise<void> {
    if (this.disposed) return;

    if (this.activeSyncPromise) {
      return this.activeSyncPromise;
    }

    const now = Date.now();
    if (!options.force && now - this.lastHistorySyncAt < this.syncCooldownMs) {
      return;
    }

    if (this.transport.getConnectionStatus() !== 'connected') {
      return;
    }

    this.activeSyncPromise = (async () => {
      this.lastHistorySyncAt = Date.now();
      this.syncState = {
        ...this.syncState,
        isSyncing: true,
        lastSyncReason: options.reason,
        lastSyncErrorAr: undefined,
      };
      this.notifyState();

      try {
        await this.transport.syncUpdates?.();

        const limit = options.limit ?? 50;
        if (this.transport.fetchChatHistory) {
          const history = await this.transport.fetchChatHistory(limit);
          for (const item of history) {
            if (item.isOutgoing) {
              await this.ingestOutgoingHistoryItem(item);
            } else {
              await this.ingestIncomingBotEvent(item, 'history_sync');
            }
          }
        } else {
          const botOnly = await this.transport.fetchRecentBotMessages(limit);
          for (const event of botOnly) {
            await this.ingestIncomingBotEvent(event, 'history_sync');
          }
        }

        this.syncState = {
          ...this.syncState,
          isSyncing: false,
          lastSyncAt: Date.now(),
          lastSyncReason: options.reason,
          lastSyncErrorAr: undefined,
        };
      } catch (err) {
        const reasonText = err instanceof Error ? err.message : 'خطأ غير معروف';
        this.logger.warn('BotChatManager', 'History sync failed', {
          reason: options.reason,
          errorName: err instanceof Error ? err.name : 'UnknownError',
        });
        this.syncState = {
          ...this.syncState,
          isSyncing: false,
          lastSyncReason: options.reason,
          lastSyncErrorAr: `تعذر مزامنة سجل المحادثة: ${reasonText}`,
        };
      } finally {
        this.activeSyncPromise = null;
        this.notifyState();
      }
    })();

    return this.activeSyncPromise;
  }

  async clearLocalHistory(): Promise<void> {
    this.messages = [];
    this.activeReplyKeyboard = null;
    this.seenLiveUpdateKeys.clear();
    this.syncState = {
      ...this.syncState,
      unreadCount: 0,
    };
    if (this.store.clearChatMessages) {
      await this.store.clearChatMessages(this.accountId);
    }
    this.notifyState();
  }

  dispose(): void {
    this.disposed = true;
    this.stopPolling();
    for (const unsub of this.unsubscribers) {
      unsub();
    }
    this.unsubscribers.length = 0;
    this.stateListeners.clear();
    this.incomingBotMessageListeners.clear();
  }

  private async handleLiveBotMessage(event: BotMessageEvent): Promise<void> {
    if (this.disposed) return;

    const result = await this.ingestIncomingBotEvent(event, 'live_update');

    if (result.accepted) {
      this.consecutivePollCount = 0;
      const missingReplyParent =
        event.replyToMessageId !== undefined &&
        !this.messages.some((m) => m.messageId === event.replyToMessageId);

      if (missingReplyParent) {
        void this.syncHistory({ reason: 'gap', limit: 30 });
      }
    }
  }

  private async handleOutgoingTransportMessage(event: ChatHistoryMessage): Promise<void> {
    if (this.disposed) return;
    await this.ingestOutgoingHistoryItem(event);
  }

  private async handleConnectionChange(status: ConnectionStatus): Promise<void> {
    if (this.disposed) return;

    if (
      status === 'disconnected' ||
      status === 'reconnecting' ||
      status === 'offline' ||
      status === 'error' ||
      status === 'session_expired'
    ) {
      this.hadDisconnectSinceLastSync = true;
      this.evaluatePolling();
      return;
    }

    if (status === 'connected') {
      if (this.hadDisconnectSinceLastSync || this.chatViewOpenCount > 0) {
        this.hadDisconnectSinceLastSync = false;
        this.consecutivePollCount = 0;
        await this.syncHistory({ reason: 'reconnect', limit: 50, force: true });
      }
      this.evaluatePolling();
    }
  }

  private async ingestOutgoingHistoryItem(item: ChatHistoryMessage): Promise<void> {
    const botId = this.transport.getBotIdentity().expectedBotId;
    if (botId === null || item.chatId !== botId) {
      return;
    }
    const currentUser = this.transport.getCurrentUser();
    if (currentUser && item.senderId !== currentUser.id) {
      return;
    }

    const existing = this.messages.find((m) => m.messageId === item.messageId);
    const nextMsg: BotChatMessage = {
      key: `msg:${item.messageId}`,
      messageId: item.messageId,
      clientRequestId: existing?.clientRequestId,
      chatId: item.chatId,
      senderId: item.senderId,
      direction: 'outgoing',
      text: item.text,
      replyToMessageId: item.replyToMessageId,
      timestamp: existing?.timestamp ?? item.timestamp,
      editedAt: item.isEdited ? item.timestamp : existing?.editedAt,
      isEdited: Boolean(existing?.isEdited || item.isEdited),
      source: existing?.source ?? 'history_sync',
    };

    const changed = await this.upsertChatMessage(nextMsg);
    if (changed) {
      this.notifyState();
    }
  }

  private async ingestIncomingBotEvent(
    event: BotMessageEvent,
    source: 'live_update' | 'history_sync',
  ): Promise<{ readonly accepted: boolean; readonly isNewOrEdited: boolean }> {
    if (!this.transport.isTrustedBotMessage(event)) {
      this.logger.warn('BotChatManager', 'Rejected untrusted message outside BOT_ID', {
        chatId: event.chatId,
        senderId: event.senderId,
        isBotVerified: event.isBotVerified,
      });
      return { accepted: false, isNewOrEdited: false };
    }

    if (source === 'live_update') {
      const liveKey = `${event.updateId}:${event.isEdited ? 'edit' : 'new'}:${event.messageId}`;
      if (this.seenLiveUpdateKeys.has(liveKey)) {
        return { accepted: true, isNewOrEdited: false };
      }
      this.seenLiveUpdateKeys.add(liveKey);
    }

    const parsed = this.protocol.parseBotReply(event.text, event.inlineButtons);
    const existing = this.messages.find((m) => m.messageId === event.messageId);

    const candidate: BotChatMessage = {
      key: `msg:${event.messageId}`,
      messageId: event.messageId,
      chatId: event.chatId,
      senderId: event.senderId,
      direction: 'incoming',
      text: parsed.rawText,
      sensitiveCardCode: parsed.sensitiveCardCode ?? existing?.sensitiveCardCode,
      replyToMessageId: event.replyToMessageId,
      inlineButtons: event.inlineButtons,
      replyKeyboard: event.replyKeyboard,
      replyKeyboardHide: event.replyKeyboardHide,
      replyKeyboardOneTime: event.replyKeyboardOneTime,
      replyKeyboardPlaceholder: event.replyKeyboardPlaceholder,
      timestamp: existing?.timestamp ?? event.timestamp,
      editedAt:
        event.isEdited || (existing && existing.text !== parsed.rawText)
          ? event.timestamp
          : existing?.editedAt,
      isEdited: Boolean(
        existing?.isEdited ||
          event.isEdited ||
          (existing && existing.text !== parsed.rawText),
      ),
      parseOutcome: parsed.outcome,
      source: existing && source === 'history_sync' ? existing.source : source,
    };

    const isBrandNew = !existing;
    const contentChanged = existing ? hasMessageContentChanged(existing, candidate) : true;

    if (!isBrandNew && !contentChanged && !event.isEdited) {
      return { accepted: true, isNewOrEdited: false };
    }

    await this.upsertChatMessage(candidate);

    if (candidate.replyKeyboardHide) {
      this.activeReplyKeyboard = null;
    } else if (candidate.replyKeyboard && candidate.replyKeyboard.length > 0) {
      this.activeReplyKeyboard = {
        messageId: event.messageId,
        buttons: candidate.replyKeyboard,
        oneTime: Boolean(candidate.replyKeyboardOneTime),
        placeholder: candidate.replyKeyboardPlaceholder,
      };
    }

    if (isBrandNew && this.chatViewOpenCount === 0 && source === 'live_update') {
      this.syncState = {
        ...this.syncState,
        unreadCount: this.syncState.unreadCount + 1,
      };
    }

    this.notifyState();

    // Dispatch EVERY verified incoming/edited bot message (including outcome === 'unknown')
    // to registered subscribers such as /balance listeners.
    for (const listener of this.incomingBotMessageListeners) {
      try {
        await listener(event, candidate, parsed);
      } catch {
        this.logger.warn('BotChatManager', 'Downstream listener error on bot message', {
          messageId: event.messageId,
        });
      }
    }

    return { accepted: true, isNewOrEdited: true };
  }

  private async upsertChatMessage(nextMsg: BotChatMessage): Promise<boolean> {
    const idx = this.messages.findIndex((m) => m.key === nextMsg.key);
    if (idx >= 0) {
      const existing = this.messages[idx]!;
      if (!hasMessageContentChanged(existing, nextMsg) && existing.isEdited === nextMsg.isEdited) {
        return false;
      }
      this.messages = [
        ...this.messages.slice(0, idx),
        nextMsg,
        ...this.messages.slice(idx + 1),
      ].sort(compareChatMessages);
    } else {
      this.messages = [...this.messages, nextMsg].sort(compareChatMessages);
    }

    await this.persistMessage(nextMsg);
    return true;
  }

  private async persistMessage(msg: BotChatMessage): Promise<void> {
    if (!this.store.saveChatMessage) return;
    try {
      await this.store.saveChatMessage(this.accountId, msg);
    } catch {
      this.logger.warn('BotChatManager', 'Failed to persist chat message to IndexedDB');
    }
  }

  private recomputeReplyKeyboard(): void {
    let active: ActiveReplyKeyboard | null = null;
    for (const msg of this.messages) {
      if (msg.direction === 'incoming') {
        if (msg.replyKeyboardHide) {
          active = null;
        } else if (msg.replyKeyboard && msg.replyKeyboard.length > 0 && msg.messageId !== undefined) {
          active = {
            messageId: msg.messageId,
            buttons: msg.replyKeyboard,
            oneTime: Boolean(msg.replyKeyboardOneTime),
            placeholder: msg.replyKeyboardPlaceholder,
          };
        }
      } else if (msg.direction === 'outgoing' && active?.oneTime) {
        active = null;
      }
    }
    this.activeReplyKeyboard = active;
  }

  private evaluatePolling(): void {
    const shouldPoll =
      !this.disposed &&
      this.chatViewOpenCount > 0 &&
      this.transport.getConnectionStatus() === 'connected' &&
      this.consecutivePollCount < this.maxConsecutivePolls;

    if (shouldPoll && !this.pollTimer) {
      this.pollTimer = setInterval(() => {
        if (
          this.disposed ||
          this.transport.getConnectionStatus() !== 'connected' ||
          this.chatViewOpenCount === 0 ||
          this.consecutivePollCount >= this.maxConsecutivePolls
        ) {
          this.stopPolling();
          return;
        }
        this.consecutivePollCount += 1;
        void this.syncHistory({
          reason: 'poll',
          limit: 30,
          force: true,
        }).finally(() => {
          if (this.consecutivePollCount >= this.maxConsecutivePolls) {
            this.stopPolling();
          }
        });
      }, this.pollIntervalMs);

      if (!this.syncState.isPollingActive) {
        this.syncState = { ...this.syncState, isPollingActive: true };
        this.notifyState();
      }
    } else if (!shouldPoll && this.pollTimer) {
      this.stopPolling();
    }
  }

  private stopPolling(): void {
    if (this.pollTimer) {
      clearInterval(this.pollTimer);
      this.pollTimer = null;
    }
    if (this.syncState.isPollingActive) {
      this.syncState = { ...this.syncState, isPollingActive: false };
      this.notifyState();
    }
  }

  private notifyState(): void {
    const snapshot = {
      messages: this.getMessages(),
      activeReplyKeyboard: this.activeReplyKeyboard,
      syncState: this.syncState,
    };
    for (const listener of this.stateListeners) {
      listener(snapshot);
    }
  }
}
