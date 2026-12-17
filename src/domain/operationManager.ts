import {
  findCardAmountButton,
  findCardTypeButton,
  findConfirmOrderButton,
} from '../protocol/commandBuilder';
import {
  DEFAULT_CLOCK_SKEW_TOLERANCE_MS,
  matchBotMessageToOperation,
  normalizeEpochMs,
} from '../protocol/messageMatcher';
import {
  CARTE_INTERNET_CATALOG,
  type BotProtocolAdapter,
  type ParsedBotReply,
} from '../protocol/types';
import type { OperationStore } from '../storage/indexedDb';
import type { SafeLogger } from '../storage/logger';
import type {
  BotMessageEvent,
  BotTransport,
  ConnectionStatus,
  InlineButton,
  SendMessageResult,
} from '../transport/BotTransport';
import type { BotChatManager } from './botChatManager';
import {
  findBlockingUnresolvedOperation,
  findRecentDuplicateWarning,
  type DuplicateWarning,
  type OperationLockProvider,
} from './deduplication';
import { isUnresolvedOperationStatus, transitionOperation } from './stateMachine';
import type { FinancialOperation, OperationDraftInput } from './types';
import { validateAlgerianPhone, validateAmount } from './validation';

export interface OperationManagerConfig {
  readonly transport: BotTransport;
  readonly protocol: BotProtocolAdapter;
  readonly store: OperationStore;
  readonly lockProvider: OperationLockProvider;
  readonly logger: SafeLogger;
  readonly chatManager?: BotChatManager;
  readonly awaitingTimeoutMs?: number;
}

export type CreateDraftResult =
  | {
      readonly ok: true;
      readonly operation: FinancialOperation;
      readonly duplicateWarning: DuplicateWarning | null;
    }
  | {
      readonly ok: false;
      readonly errorCode: string;
      readonly errorMessageAr: string;
      readonly blockingOperation?: FinancialOperation;
    };

export type ConfirmAndSendResult =
  | { readonly ok: true; readonly operation: FinancialOperation }
  | {
      readonly ok: false;
      readonly errorCode: string;
      readonly errorMessageAr: string;
      readonly operation?: FinancialOperation;
      readonly duplicateWarning?: DuplicateWarning;
    };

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
      readonly messageId?: number;
    }
  | {
      readonly ok: false;
      readonly status: Exclude<BalanceInquiryStatus, 'success'>;
      readonly errorMessageAr: string;
      readonly rawText?: string;
      readonly receivedAt?: number;
      readonly messageId?: number;
    };

function generateOperationId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `op-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

export class OperationManager {
  private readonly transport: BotTransport;
  private readonly protocol: BotProtocolAdapter;
  private readonly store: OperationStore;
  private readonly lockProvider: OperationLockProvider;
  private readonly logger: SafeLogger;
  private readonly chatManager?: BotChatManager;
  private readonly awaitingTimeoutMs: number;

  private operations: FinancialOperation[] = [];
  private readonly seenUpdateIds = new Set<string>();
  private readonly inFlightSendIds = new Set<string>();
  private readonly clickedPromptMessageIds = new Set<number>();
  private readonly timeoutTimers = new Map<string, ReturnType<typeof setTimeout>>();
  private readonly stateListeners = new Set<(operations: readonly FinancialOperation[]) => void>();
  private readonly balanceListeners = new Set<
    (event: BotMessageEvent, parsed: ParsedBotReply) => boolean
  >();
  private readonly unsubscribers: Array<() => void> = [];

  constructor(config: OperationManagerConfig) {
    this.transport = config.transport;
    this.protocol = config.protocol;
    this.store = config.store;
    this.lockProvider = config.lockProvider;
    this.logger = config.logger;
    this.chatManager = config.chatManager;
    this.awaitingTimeoutMs = config.awaitingTimeoutMs ?? 45_000;

    if (this.chatManager) {
      // OperationManager acts purely as a consumer of verified bot messages received by BotChatManager
      this.unsubscribers.push(
        this.chatManager.subscribeIncomingBotMessages((event) => {
          void this.handleIncomingBotMessage(event);
        }),
      );
    } else {
      this.unsubscribers.push(
        this.transport.subscribeMessages((event) => {
          void this.handleIncomingBotMessage(event);
        }),
      );
    }

    this.unsubscribers.push(
      this.transport.subscribeConnection((status) => {
        void this.handleConnectionChange(status);
      }),
    );
  }

  async initialize(): Promise<readonly FinancialOperation[]> {
    this.operations = [...(await this.store.loadOperations())];
    this.syncAwaitingStateToChatManager();
    await this.reconcileWithBotHistory();
    this.notify();
    return this.getOperations();
  }

  getOperations(): readonly FinancialOperation[] {
    return [...this.operations];
  }

  getOperationById(id: string): FinancialOperation | undefined {
    return this.operations.find((op) => op.id === id);
  }

  subscribe(listener: (operations: readonly FinancialOperation[]) => void): () => void {
    this.stateListeners.add(listener);
    return () => {
      this.stateListeners.delete(listener);
    };
  }

  async createDraft(input: OperationDraftInput): Promise<CreateDraftResult> {
    const blocking = findBlockingUnresolvedOperation(this.operations);
    if (blocking) {
      return {
        ok: false,
        errorCode: 'UNRESOLVED_OPERATION_EXISTS',
        errorMessageAr:
          'توجد عملية سابقة غير محسومة. يرجى انتظار الرد أو التحقق من سجل المحادثة قبل بدء عملية جديدة لتجنب خلط الردود.',
        blockingOperation: blocking,
      };
    }

    let normalizedPhone: string | undefined;
    if (
      input.serviceType === 'recharge' ||
      (input.phoneNumber && input.phoneNumber.trim().length > 0)
    ) {
      const phoneCheck = validateAlgerianPhone(input.phoneNumber ?? '', input.operator);
      if (!phoneCheck.valid) {
        return {
          ok: false,
          errorCode: phoneCheck.errorCode ?? 'INVALID_PHONE',
          errorMessageAr: phoneCheck.errorMessageAr ?? 'رقم الهاتف غير صالح.',
        };
      }
      normalizedPhone = phoneCheck.normalizedPhone;
    }

    let validatedAmount: number | undefined;
    let cardType = input.cardType;
    let offerId = input.offerId;
    let offerLabel = input.offerLabel;

    if (input.serviceType === 'recharge') {
      const amountCheck = validateAmount(input.amount ?? '', input.amountBounds);
      if (!amountCheck.valid || amountCheck.amount === null) {
        return {
          ok: false,
          errorCode: amountCheck.errorCode ?? 'INVALID_AMOUNT',
          errorMessageAr: amountCheck.errorMessageAr ?? 'المبلغ غير صالح.',
        };
      }
      validatedAmount = amountCheck.amount;
    } else {
      if (!cardType || !(cardType in CARTE_INTERNET_CATALOG)) {
        return {
          ok: false,
          errorCode: 'MISSING_CARD_TYPE',
          errorMessageAr: 'يرجى اختيار نوع بطاقة الإنترنت (ADSL أو Fibre أو 4G).',
        };
      }
      const allowed = CARTE_INTERNET_CATALOG[cardType];
      if (input.amount === undefined || !allowed.includes(input.amount)) {
        return {
          ok: false,
          errorCode: 'INVALID_CARD_AMOUNT',
          errorMessageAr: 'يرجى اختيار فئة مبلغ معتمدة من كتالوج بطاقة الإنترنت.',
        };
      }
      validatedAmount = input.amount;
      offerId = offerId ?? `${cardType}_${validatedAmount}`;
      offerLabel = offerLabel ?? `بطاقة ${cardType} — ${validatedAmount} دج`;
    }

    const now = Date.now();
    const id = generateOperationId();
    const operation: FinancialOperation = {
      id,
      clientRequestId: id,
      serviceType: input.serviceType,
      operator: input.operator,
      phoneNumber: normalizedPhone,
      amount: validatedAmount,
      cardType,
      offerId,
      offerLabel,
      status: 'draft',
      createdAt: now,
      updatedAt: now,
      botReplyMessageIds: [],
      rawBotReplies: [],
      statusSummaryAr: 'مسودة عملية بانتظار المراجعة.',
      duplicateWarningAcknowledged: false,
    };

    this.operations = [operation, ...this.operations];
    await this.store.saveOperation(operation);
    this.notify();

    const duplicateWarning = findRecentDuplicateWarning(
      {
        serviceType: operation.serviceType,
        phoneNumber: operation.phoneNumber,
        amount: operation.amount,
        offerId: operation.offerId,
      },
      this.operations.filter((item) => item.id !== operation.id),
      now,
    );

    return { ok: true, operation, duplicateWarning };
  }

  async proceedToConfirm(operationId: string): Promise<FinancialOperation> {
    const existing = this.requireOperation(operationId);
    const updated = transitionOperation(existing, 'confirming', {
      statusSummaryAr: 'بانتظار تأكيد المستخدم النهائي قبل الإرسال.',
    });
    await this.replaceOperation(updated);
    return updated;
  }

  async cancelBeforeSend(operationId: string): Promise<FinancialOperation> {
    const existing = this.requireOperation(operationId);
    const updated = transitionOperation(existing, 'cancelled_before_send', {
      statusSummaryAr: 'تم إلغاء العملية قبل الإرسال.',
    });
    await this.replaceOperation(updated);
    return updated;
  }

  async confirmAndSend(
    operationId: string,
    options: { readonly acknowledgeDuplicateWarning?: boolean } = {},
  ): Promise<ConfirmAndSendResult> {
    if (this.inFlightSendIds.has(operationId)) {
      return {
        ok: false,
        errorCode: 'DOUBLE_SUBMIT_PREVENTED',
        errorMessageAr: 'جاري معالجة هذه العملية بالفعل. يرجى عدم الضغط المتكرر.',
      };
    }

    const current = this.getOperationById(operationId);
    if (!current) {
      return {
        ok: false,
        errorCode: 'OPERATION_NOT_FOUND',
        errorMessageAr: 'لم يتم العثور على العملية المطلوبة.',
      };
    }

    if (current.status !== 'confirming') {
      return {
        ok: false,
        errorCode: 'INVALID_OPERATION_STATE',
        errorMessageAr: 'لا يمكن إرسال العملية لأنها ليست في مرحلة التأكيد.',
        operation: current,
      };
    }

    const blocking = findBlockingUnresolvedOperation(
      this.operations.filter((op) => op.id !== operationId),
    );
    if (blocking) {
      return {
        ok: false,
        errorCode: 'UNRESOLVED_OPERATION_EXISTS',
        errorMessageAr:
          'توجد عملية سابقة غير محسومة. يرجى التحقق منها في السجل أو محادثة البوت قبل إرسال عملية جديدة.',
        operation: current,
      };
    }

    if (this.transport.getConnectionStatus() !== 'connected') {
      return {
        ok: false,
        errorCode: 'OFFLINE_OR_DISCONNECTED',
        errorMessageAr: 'لا يمكن إرسال عملية مالية في وضع عدم الاتصال أو أثناء انقطاع الاتصال بالبوت.',
        operation: current,
      };
    }

    const duplicateWarning = findRecentDuplicateWarning(
      {
        serviceType: current.serviceType,
        phoneNumber: current.phoneNumber,
        amount: current.amount,
        offerId: current.offerId,
      },
      this.operations.filter((op) => op.id !== operationId),
    );

    if (duplicateWarning && !options.acknowledgeDuplicateWarning) {
      return {
        ok: false,
        errorCode: 'DUPLICATE_CONFIRMATION_REQUIRED',
        errorMessageAr: duplicateWarning.messageAr,
        operation: current,
        duplicateWarning,
      };
    }

    this.inFlightSendIds.add(operationId);
    const lockResult = await this.lockProvider.acquire();
    if (!lockResult.acquired) {
      this.inFlightSendIds.delete(operationId);
      return {
        ok: false,
        errorCode: lockResult.reason,
        errorMessageAr: lockResult.messageAr,
        operation: current,
      };
    }

    try {
      const sendAttemptedAt = Date.now();
      const sendingOp = transitionOperation(current, 'sending', {
        sendAttemptedAt,
        duplicateWarningAcknowledged: Boolean(options.acknowledgeDuplicateWarning),
        statusSummaryAr: 'تم حفظ محاولة الإرسال وجارٍ إرسال الأمر إلى البوت...',
      });
      await this.replaceOperation(sendingOp);

      const commandText = this.protocol.buildCommandText({
        serviceType: sendingOp.serviceType,
        operator: sendingOp.operator,
        phoneNumber: sendingOp.phoneNumber,
        amount: sendingOp.amount,
        cardType: sendingOp.cardType,
        offerId: sendingOp.offerId,
      });

      const sendResult = await this.transport.sendCommand({
        clientRequestId: sendingOp.clientRequestId,
        text: commandText,
        createdAt: sendAttemptedAt,
      });

      if (!sendResult.sent) {
        const uncertainOp = transitionOperation(
          sendingOp,
          sendResult.uncertain ? 'send_attempted_unknown' : 'uncertain',
          {
            statusSummaryAr: sendResult.errorMessageAr,
            uncertaintyReasonAr: sendResult.errorMessageAr,
          },
        );
        await this.replaceOperation(uncertainOp);
        this.logger.warn('OperationManager', 'Send did not complete cleanly; marked uncertain', {
          operationId,
          errorCode: sendResult.errorCode,
        });
        return {
          ok: false,
          errorCode: sendResult.errorCode,
          errorMessageAr: sendResult.errorMessageAr,
          operation: uncertainOp,
        };
      }

      const latest = this.requireOperation(operationId);
      if (latest.status !== 'sending') {
        return { ok: true, operation: latest };
      }

      const awaitingOp = transitionOperation(latest, 'awaiting', {
        outgoingMessageId: sendResult.messageId,
        statusSummaryAr: 'تم إرسال الأمر وبانتظار رد البوت...',
      });
      await this.replaceOperation(awaitingOp);
      if (this.chatManager) {
        void this.chatManager.recordOutgoingSend({
          messageId: sendResult.messageId,
          text: commandText,
          timestamp: sendResult.timestamp,
          clientRequestId: awaitingOp.clientRequestId,
          linkedOperationId: awaitingOp.id,
        });
      }
      this.armTimeout(operationId);

      return { ok: true, operation: awaitingOp };
    } catch (err) {
      const latest = this.getOperationById(operationId);
      if (latest && latest.status === 'sending') {
        const uncertainOp = transitionOperation(latest, 'uncertain', {
          statusSummaryAr:
            'حدث خطأ غير متوقع أثناء الإرسال. لا يمكن الجزم باستلام البوت للأمر؛ يرجى التحقق من سجل البوت.',
          uncertaintyReasonAr: 'خطأ تقني أثناء محاولة الإرسال.',
        });
        await this.replaceOperation(uncertainOp);
      }
      this.logger.error('OperationManager', 'Unexpected error during confirmAndSend', {
        operationId,
        errorName: err instanceof Error ? err.name : 'UnknownError',
      });
      return {
        ok: false,
        errorCode: 'SEND_EXCEPTION',
        errorMessageAr:
          'حدث خطأ أثناء الإرسال. صُنفت العملية كغير مؤكدة؛ يُمنع إعادة الإرسال تلقائياً قبل التحقق من البوت.',
        operation: this.getOperationById(operationId),
      };
    } finally {
      await lockResult.release();
      this.inFlightSendIds.delete(operationId);
    }
  }

  async respondToBotPrompt(
    operationId: string,
    button: InlineButton,
  ): Promise<SendMessageResult> {
    const op = this.getOperationById(operationId);
    if (!op || !op.pendingBotPrompt) {
      return {
        sent: false,
        uncertain: false,
        errorCode: 'NO_PENDING_PROMPT',
        errorMessageAr: 'لا يوجد سؤال تفاعلي معلق من البوت لهذه العملية.',
      };
    }

    if (this.inFlightSendIds.has(operationId)) {
      return {
        sent: false,
        uncertain: false,
        errorCode: 'DOUBLE_SUBMIT_PREVENTED',
        errorMessageAr: 'جاري إرسال استجابتك للبوت بالفعل...',
      };
    }

    const promptMessageId = op.pendingBotPrompt.messageId;
    if (this.clickedPromptMessageIds.has(promptMessageId)) {
      return {
        sent: false,
        uncertain: false,
        errorCode: 'PROMPT_ALREADY_ANSWERED',
        errorMessageAr: 'تم إرسال الرد على هذا الخيار مسبقاً.',
      };
    }

    this.inFlightSendIds.add(operationId);
    this.clickedPromptMessageIds.add(promptMessageId);
    const lockResult = await this.lockProvider.acquire();
    if (!lockResult.acquired) {
      this.clickedPromptMessageIds.delete(promptMessageId);
      this.inFlightSendIds.delete(operationId);
      return {
        sent: false,
        uncertain: false,
        errorCode: lockResult.reason,
        errorMessageAr: lockResult.messageAr,
      };
    }

    try {
      const updatedOp: FinancialOperation = {
        ...op,
        updatedAt: Date.now(),
        pendingBotPrompt: undefined,
        statusSummaryAr: `تم إرسال اختيارك (${button.text}) وبانتظار رد البوت...`,
      };
      await this.replaceOperation(updatedOp);
      this.armTimeout(operationId);

      const clickResult = await this.transport.clickInlineButton(promptMessageId, button);
      if (!clickResult.sent) {
        this.clearTimeoutFor(operationId);
        const latest = this.requireOperation(operationId);
        if (latest.status === 'awaiting') {
          const uncertainOp = transitionOperation(latest, 'uncertain', {
            pendingBotPrompt: null,
            statusSummaryAr: clickResult.errorMessageAr,
            uncertaintyReasonAr: clickResult.errorMessageAr,
          });
          await this.replaceOperation(uncertainOp);
        }
      }
      return clickResult;
    } finally {
      await lockResult.release();
      this.inFlightSendIds.delete(operationId);
    }
  }

  async requestBalance(timeoutMs = 10_000): Promise<BalanceInquiryResult> {
    if (this.transport.getConnectionStatus() !== 'connected') {
      return {
        ok: false,
        status: 'send_failed',
        errorMessageAr: 'الاتصال بالبوت غير نشط حالياً. تعذر الاستعلام عن الرصيد.',
      };
    }

    const balanceCommand = this.protocol.buildBalanceCommand();
    const clientRequestId = generateOperationId();
    const sendStartedAt = Date.now();
    const sendRes = await this.transport.sendCommand({
      clientRequestId,
      text: balanceCommand,
      createdAt: sendStartedAt,
    });

    if (!sendRes.sent) {
      return {
        ok: false,
        status: 'send_failed',
        errorMessageAr: sendRes.errorMessageAr,
      };
    }

    if (this.chatManager) {
      void this.chatManager.recordOutgoingSend({
        messageId: sendRes.messageId,
        text: balanceCommand,
        timestamp: sendRes.timestamp,
        clientRequestId,
      });
    }

    return new Promise<BalanceInquiryResult>((resolve) => {
      let settled = false;
      let midWaitSyncTimer: ReturnType<typeof setTimeout> | null = null;

      const cleanup = () => {
        clearTimeout(timer);
        if (midWaitSyncTimer) {
          clearTimeout(midWaitSyncTimer);
          midWaitSyncTimer = null;
        }
        this.balanceListeners.delete(listener);
      };

      const timer = setTimeout(() => {
        if (!settled) {
          settled = true;
          cleanup();
          resolve({
            ok: false,
            status: 'no_reply_timeout',
            errorMessageAr: 'لم يصل أي رد من البوت على أمر /balance قبل انتهاء المهلة.',
          });
        }
      }, timeoutMs);

      if (timeoutMs >= 300) {
        const midDelay = Math.min(Math.max(150, Math.floor(timeoutMs * 0.5)), 4_000);
        midWaitSyncTimer = setTimeout(() => {
          if (settled) return;
          if (this.chatManager) {
            void this.chatManager.syncHistory({
              reason: 'poll',
              limit: 20,
              force: true,
            });
          } else {
            void this.transport
              .fetchRecentBotMessages(10)
              .then((events) => {
                for (const evt of events) {
                  void this.handleIncomingBotMessage(evt);
                }
              })
              .catch(() => undefined);
          }
        }, midDelay);
      }

      const listener = (event: BotMessageEvent, parsed: ParsedBotReply): boolean => {
        if (settled) return false;

        const isDirectReply = event.replyToMessageId === sendRes.messageId;
        const isUnthreadedCandidate =
          event.replyToMessageId === undefined &&
          ((sendRes.messageId > 0 && event.messageId > sendRes.messageId) ||
            normalizeEpochMs(event.timestamp) >=
              normalizeEpochMs(sendStartedAt) - DEFAULT_CLOCK_SKEW_TOLERANCE_MS);

        if (!isDirectReply && !isUnthreadedCandidate) {
          return false;
        }

        // Do not accidentally consume a financial operation reply when unthreaded
        if (!isDirectReply && parsed.outcome !== 'balance_info') {
          const matchCheck = matchBotMessageToOperation(event, parsed, this.operations);
          if (
            matchCheck.kind !== 'none' &&
            (parsed.botOrderId !== undefined ||
              parsed.extractedPhone !== undefined ||
              parsed.extractedAmount !== undefined)
          ) {
            return false;
          }
        }

        if (parsed.outcome === 'balance_info' && parsed.extractedBalance !== undefined) {
          settled = true;
          cleanup();
          resolve({
            ok: true,
            status: 'success',
            balance: parsed.extractedBalance,
            rawText: parsed.rawText,
            receivedAt: event.timestamp,
            messageId: event.messageId,
          });
          return true;
        }

        if (
          parsed.outcome === 'unregistered' ||
          parsed.outcome === 'pending_registration' ||
          parsed.outcome === 'failed'
        ) {
          settled = true;
          cleanup();
          resolve({
            ok: false,
            status: 'rejected_or_error',
            errorMessageAr: parsed.summaryAr,
            rawText: parsed.rawText,
            receivedAt: event.timestamp,
            messageId: event.messageId,
          });
          return true;
        }

        // Bot replied with text not recognized as a known balance pattern
        settled = true;
        cleanup();
        resolve({
          ok: false,
          status: 'unrecognized_reply',
          errorMessageAr:
            'وصل رد من البوت على /balance لكن تعذر استخراج قيمة الرصيد من صيغته.',
          rawText: parsed.rawText,
          receivedAt: event.timestamp,
          messageId: event.messageId,
        });
        return true;
      };

      this.balanceListeners.add(listener);
    });
  }

  async handleIncomingBotMessage(
    event: BotMessageEvent,
    sensitiveCardCodeFallback?: string,
  ): Promise<void> {
    if (!this.transport.isTrustedBotMessage(event)) {
      this.logger.warn('SecurityFilter', 'Rejected message not from verified BOT_ID', {
        chatId: event.chatId,
        senderId: event.senderId,
        isBotVerified: event.isBotVerified,
      });
      return;
    }

    const dedupeKey = `${event.updateId}:${event.isEdited ? 'edit' : 'new'}:${event.messageId}`;
    if (this.seenUpdateIds.has(dedupeKey)) {
      return;
    }
    this.seenUpdateIds.add(dedupeKey);

    const rawParsed = this.protocol.parseBotReply(event.text, event.inlineButtons);
    const parsed: ParsedBotReply =
      !rawParsed.sensitiveCardCode && sensitiveCardCodeFallback
        ? { ...rawParsed, sensitiveCardCode: sensitiveCardCodeFallback }
        : rawParsed;

    if (this.balanceListeners.size > 0) {
      let consumedByBalance = false;
      for (const listener of this.balanceListeners) {
        if (listener(event, parsed)) {
          consumedByBalance = true;
        }
      }
      if (consumedByBalance) {
        return;
      }
    }

    if (parsed.outcome === 'balance_info') {
      return;
    }

    const matched = matchBotMessageToOperation(event, parsed, this.operations);

    if (matched.kind === 'none') {
      return;
    }

    if (matched.kind === 'ambiguous') {
      for (const op of matched.candidates) {
        if (op.status === 'awaiting' || op.status === 'send_attempted_unknown') {
          this.clearTimeoutFor(op.id);
          const updatedReplies = op.rawBotReplies.includes(parsed.rawText)
            ? op.rawBotReplies
            : [...op.rawBotReplies, parsed.rawText];
          const updatedMsgIds = op.botReplyMessageIds.includes(event.messageId)
            ? op.botReplyMessageIds
            : [...op.botReplyMessageIds, event.messageId];
          const updated = transitionOperation(op, 'uncertain', {
            rawBotReplies: updatedReplies,
            botReplyMessageIds: updatedMsgIds,
            pendingBotPrompt: null,
            statusSummaryAr:
              'وصل رد لا يمكن نسبته بشكل فريد لعملية واحدة. يرجى التحقق من محادثة البوت.',
            uncertaintyReasonAr: 'وجود أكثر من عملية مرشحة للرد نفسه.',
          });
          await this.replaceOperation(updated);
        }
      }
      return;
    }

    await this.applyParsedReplyToOperation(matched.operation, event, parsed);
  }

  async markOperationTimedOut(operationId: string): Promise<FinancialOperation | undefined> {
    this.clearTimeoutFor(operationId);
    const op = this.getOperationById(operationId);
    if (!op) {
      return undefined;
    }
    if (
      op.status !== 'awaiting' &&
      op.status !== 'sending' &&
      op.status !== 'send_attempted_unknown'
    ) {
      return op;
    }

    const updated = transitionOperation(op, 'uncertain', {
      pendingBotPrompt: null,
      statusSummaryAr:
        'انتهت مهلة انتظار رد البوت دون حسم. لم يتم إعادة إرسال الطلب؛ يرجى التحقق من محادثة البوت.',
      uncertaintyReasonAr: 'انتهاء مهلة الانتظار دون رد حاسم.',
    });
    await this.replaceOperation(updated);
    return updated;
  }

  async resolveUncertainManually(
    operationId: string,
    outcome: 'success' | 'failed',
    summaryAr: string,
  ): Promise<FinancialOperation> {
    const op = this.requireOperation(operationId);
    if (op.status !== 'uncertain' && op.status !== 'send_attempted_unknown') {
      throw new Error('Only uncertain operations can be manually resolved');
    }
    const updated = transitionOperation(op, outcome, {
      pendingBotPrompt: null,
      statusSummaryAr: summaryAr,
      uncertaintyReasonAr: '',
    });
    await this.replaceOperation(updated);
    return updated;
  }

  async handleConnectionChange(status: ConnectionStatus): Promise<void> {
    if (
      status === 'disconnected' ||
      status === 'offline' ||
      status === 'error' ||
      status === 'session_expired'
    ) {
      for (const op of this.operations) {
        if (op.status === 'sending' || op.status === 'awaiting') {
          this.clearTimeoutFor(op.id);
          const updated = transitionOperation(op, 'uncertain', {
            pendingBotPrompt: null,
            statusSummaryAr:
              'انقطع الاتصال قبل حسم نتيجة العملية. لا يمكن الجزم بالنتيجة؛ يرجى التحقق من سجل البوت.',
            uncertaintyReasonAr: `انقطاع الاتصال (${status}).`,
          });
          await this.replaceOperation(updated);
        }
      }
      return;
    }

    if (status === 'connected') {
      await this.reconcileWithBotHistory();
    }
  }

  async reconcileWithBotHistory(): Promise<void> {
    const unresolvedOps = this.operations.filter((op) => isUnresolvedOperationStatus(op.status));
    if (unresolvedOps.length === 0) {
      return;
    }

    try {
      if (this.chatManager) {
        await this.chatManager.syncHistory({
          reason: 'unresolved_operation',
          limit: 40,
          force: true,
        });
        const chatMessages = this.chatManager.getMessages();
        for (const msg of chatMessages) {
          if (msg.direction !== 'incoming' || msg.messageId === undefined) continue;
          const alreadyLinkedToAll = unresolvedOps.every((op) =>
            op.botReplyMessageIds.includes(msg.messageId!),
          );
          if (alreadyLinkedToAll && !msg.isEdited) continue;

          const replayEvent: BotMessageEvent = {
            updateId: `history-replay-${msg.messageId}-${msg.isEdited ? msg.editedAt ?? msg.timestamp : '0'}`,
            messageId: msg.messageId,
            chatId: msg.chatId,
            senderId: msg.senderId,
            isBotVerified: true,
            text: msg.text,
            replyToMessageId: msg.replyToMessageId,
            inlineButtons: msg.inlineButtons,
            replyKeyboard: msg.replyKeyboard,
            replyKeyboardHide: msg.replyKeyboardHide,
            replyKeyboardOneTime: msg.replyKeyboardOneTime,
            replyKeyboardPlaceholder: msg.replyKeyboardPlaceholder,
            timestamp: msg.editedAt ?? msg.timestamp,
            isEdited: msg.isEdited,
          };
          await this.handleIncomingBotMessage(replayEvent, msg.sensitiveCardCode);
        }
      } else {
        const history = await this.transport.fetchRecentBotMessages(30);
        for (const event of history) {
          await this.handleIncomingBotMessage(event);
        }
      }
    } catch {
      this.logger.warn('OperationManager', 'History reconciliation skipped due to fetch error');
    }
  }

  dispose(): void {
    for (const timer of this.timeoutTimers.values()) {
      clearTimeout(timer);
    }
    this.timeoutTimers.clear();
    for (const unsub of this.unsubscribers) {
      unsub();
    }
    this.unsubscribers.length = 0;
    this.stateListeners.clear();
    this.balanceListeners.clear();
  }

  private async dispatchDeterministicInlineClick(
    operationId: string,
    promptMessageId: number,
    button: InlineButton,
  ): Promise<void> {
    if (this.clickedPromptMessageIds.has(promptMessageId)) {
      return;
    }
    this.clickedPromptMessageIds.add(promptMessageId);
    const res = await this.transport.clickInlineButton(promptMessageId, button);
    if (!res.sent) {
      this.clearTimeoutFor(operationId);
      const latest = this.getOperationById(operationId);
      if (latest && latest.status === 'awaiting') {
        const uncertainOp = transitionOperation(latest, 'uncertain', {
          pendingBotPrompt: null,
          statusSummaryAr: res.errorMessageAr,
          uncertaintyReasonAr: res.errorMessageAr,
        });
        await this.replaceOperation(uncertainOp);
      }
    }
  }

  private async applyParsedReplyToOperation(
    target: FinancialOperation,
    event: BotMessageEvent,
    parsed: ParsedBotReply,
  ): Promise<void> {
    if (
      target.status !== 'awaiting' &&
      target.status !== 'send_attempted_unknown' &&
      target.status !== 'uncertain'
    ) {
      return;
    }

    const updatedMessageIds = target.botReplyMessageIds.includes(event.messageId)
      ? target.botReplyMessageIds
      : [...target.botReplyMessageIds, event.messageId];
    const updatedRawReplies = target.rawBotReplies.includes(parsed.rawText)
      ? target.rawBotReplies
      : [...target.rawBotReplies, parsed.rawText];
    const botOrderId = parsed.botOrderId ?? target.botOrderId;

    if (this.chatManager) {
      void this.chatManager.linkMessageToOperation(event.messageId, target.id);
    }

    // 1. Intermediate waiting message (#{orderId})
    if (parsed.outcome === 'pending') {
      if (target.status === 'awaiting') {
        const updated: FinancialOperation = {
          ...target,
          updatedAt: Date.now(),
          botOrderId,
          botReplyMessageIds: updatedMessageIds,
          rawBotReplies: updatedRawReplies,
          pendingBotPrompt: undefined,
          statusSummaryAr: parsed.summaryAr,
        };
        await this.replaceOperation(updated);
      }
      return;
    }

    // 2. Interactive prompts requiring explicit human choice (NEVER auto-click!)
    if (
      parsed.outcome === 'prompt_duplicate_3min' ||
      parsed.outcome === 'prompt_ooredoo_debt'
    ) {
      this.clearTimeoutFor(target.id);
      const buttons = parsed.availableButtons ?? [];
      const updated: FinancialOperation = {
        ...target,
        updatedAt: Date.now(),
        botOrderId,
        botReplyMessageIds: updatedMessageIds,
        rawBotReplies: updatedRawReplies,
        pendingBotPrompt: {
          kind: parsed.outcome === 'prompt_duplicate_3min' ? 'duplicate_3min' : 'ooredoo_debt',
          messageId: event.messageId,
          promptText: parsed.rawText,
          buttons,
        },
        statusSummaryAr: parsed.summaryAr,
      };
      await this.replaceOperation(updated);
      return;
    }

    // 3. Deterministic confirmation / card menu steps already approved in ConfirmDialog
    if (
      parsed.outcome === 'prompt_confirm_order' ||
      parsed.outcome === 'prompt_card_type' ||
      parsed.outcome === 'prompt_card_amount'
    ) {
      if (target.status !== 'awaiting') {
        return;
      }
      const buttons = parsed.availableButtons ?? [];
      let chosenButton: InlineButton | undefined;
      if (parsed.outcome === 'prompt_confirm_order') {
        chosenButton = findConfirmOrderButton(buttons);
      } else if (parsed.outcome === 'prompt_card_type' && target.cardType) {
        chosenButton = findCardTypeButton(buttons, target.cardType);
      } else if (parsed.outcome === 'prompt_card_amount' && target.amount !== undefined) {
        chosenButton = findCardAmountButton(buttons, target.amount);
      }

      if (!chosenButton) {
        this.clearTimeoutFor(target.id);
        const uncertainOp = transitionOperation(target, 'uncertain', {
          botOrderId,
          botReplyMessageIds: updatedMessageIds,
          rawBotReplies: updatedRawReplies,
          pendingBotPrompt: null,
          statusSummaryAr: 'تغيرت خيارات قائمة البوت ولم يُعثر على الزر المطابق. يرجى التحقق من محادثة البوت.',
          uncertaintyReasonAr: 'عدم تطابق أزرار قائمة البوت المتوقعة.',
        });
        await this.replaceOperation(uncertainOp);
        return;
      }

      const updated: FinancialOperation = {
        ...target,
        updatedAt: Date.now(),
        botOrderId,
        botReplyMessageIds: updatedMessageIds,
        rawBotReplies: updatedRawReplies,
        pendingBotPrompt: undefined,
        statusSummaryAr: parsed.summaryAr,
      };
      await this.replaceOperation(updated);
      void this.dispatchDeterministicInlineClick(target.id, event.messageId, chosenButton);
      return;
    }

    this.clearTimeoutFor(target.id);

    // 4. Final success
    if (parsed.outcome === 'success') {
      const updated = transitionOperation(target, 'success', {
        botOrderId,
        botReplyMessageIds: updatedMessageIds,
        rawBotReplies: updatedRawReplies,
        sensitiveCardCode: parsed.sensitiveCardCode,
        pendingBotPrompt: null,
        statusSummaryAr: parsed.summaryAr,
        uncertaintyReasonAr: '',
      });
      await this.replaceOperation(updated);
      return;
    }

    // 5. Explicit failure / rejection / registration block / refund after review
    if (
      parsed.outcome === 'failed' ||
      parsed.outcome === 'unregistered' ||
      parsed.outcome === 'pending_registration'
    ) {
      const updated = transitionOperation(target, 'failed', {
        botOrderId,
        botReplyMessageIds: updatedMessageIds,
        rawBotReplies: updatedRawReplies,
        pendingBotPrompt: null,
        statusSummaryAr: parsed.summaryAr,
        uncertaintyReasonAr: '',
      });
      await this.replaceOperation(updated);
      return;
    }

    // 6. Admin review (uncertain until delayed admin confirmation or refund arrives)
    if (parsed.outcome === 'uncertain_admin_review') {
      const updated: FinancialOperation =
        target.status === 'uncertain'
          ? {
              ...target,
              updatedAt: Date.now(),
              botOrderId,
              botReplyMessageIds: updatedMessageIds,
              rawBotReplies: updatedRawReplies,
              pendingBotPrompt: undefined,
              statusSummaryAr: parsed.summaryAr,
              uncertaintyReasonAr: 'العملية قيد المراجعة الإدارية في البوت.',
            }
          : transitionOperation(target, 'uncertain', {
              botOrderId,
              botReplyMessageIds: updatedMessageIds,
              rawBotReplies: updatedRawReplies,
              pendingBotPrompt: null,
              statusSummaryAr: parsed.summaryAr,
              uncertaintyReasonAr: 'العملية قيد المراجعة الإدارية في البوت.',
            });
      await this.replaceOperation(updated);
      return;
    }

    // 7. Unknown reply -> MUST NOT guess success or failure!
    const updated: FinancialOperation =
      target.status === 'uncertain'
        ? {
            ...target,
            updatedAt: Date.now(),
            botOrderId,
            botReplyMessageIds: updatedMessageIds,
            rawBotReplies: updatedRawReplies,
            pendingBotPrompt: undefined,
            statusSummaryAr:
              'تم استلام رد غير معروف الصيغة من البوت. يرجى مراجعة النص الأصلي وسجل البوت.',
          }
        : transitionOperation(target, 'uncertain', {
            botOrderId,
            botReplyMessageIds: updatedMessageIds,
            rawBotReplies: updatedRawReplies,
            pendingBotPrompt: null,
            statusSummaryAr:
              'تم استلام رد غير معروف الصيغة من البوت. يرجى مراجعة النص الأصلي وسجل البوت.',
            uncertaintyReasonAr: 'صيغة رد البوت غير معروفة.',
          });
    await this.replaceOperation(updated);
  }

  private armTimeout(operationId: string): void {
    this.clearTimeoutFor(operationId);
    const timer = setTimeout(() => {
      this.timeoutTimers.delete(operationId);
      void this.markOperationTimedOut(operationId);
    }, this.awaitingTimeoutMs);
    this.timeoutTimers.set(operationId, timer);
  }

  private clearTimeoutFor(operationId: string): void {
    const timer = this.timeoutTimers.get(operationId);
    if (timer) {
      clearTimeout(timer);
      this.timeoutTimers.delete(operationId);
    }
  }

  private requireOperation(operationId: string): FinancialOperation {
    const op = this.getOperationById(operationId);
    if (!op) {
      throw new Error(`Operation "${operationId}" not found`);
    }
    return op;
  }

  private async replaceOperation(updated: FinancialOperation): Promise<void> {
    this.operations = this.operations.map((op) => (op.id === updated.id ? updated : op));
    await this.store.saveOperation(updated);
    this.syncAwaitingStateToChatManager();
    this.notify();
  }

  private syncAwaitingStateToChatManager(): void {
    if (!this.chatManager) return;
    const hasActiveAwaiting = this.operations.some(
      (op) =>
        op.status === 'sending' ||
        op.status === 'awaiting' ||
        op.status === 'send_attempted_unknown',
    );
    this.chatManager.setHasActiveFinancialAwaiting(hasActiveAwaiting);
  }

  private notify(): void {
    const snapshot = this.getOperations();
    for (const listener of this.stateListeners) {
      listener(snapshot);
    }
  }
}
