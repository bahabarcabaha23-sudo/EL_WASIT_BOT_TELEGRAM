import { describe, expect, it } from 'vitest';
import { InMemoryLockProvider } from '../domain/deduplication';
import { OperationManager } from '../domain/operationManager';
import type { FinancialOperation } from '../domain/types';
import {
  matchBotMessageToOperation,
  normalizeEpochMs,
} from '../protocol/messageMatcher';
import { MinoAminProtocolAdapter } from '../protocol/minoAminAdapter';
import { parseMinoAminReply } from '../protocol/responseParser';
import { CARTE_INTERNET_CATALOG, FLEXY_QUICK_AMOUNTS } from '../protocol/types';
import { InMemoryOperationStore } from '../storage/indexedDb';
import { SafeLogger } from '../storage/logger';
import type { BotMessageEvent } from '../transport/BotTransport';
import { FakeTransport } from '../transport/FakeTransport';

function wait(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function createProtocolHarness(scenario: ConstructorParameters<typeof FakeTransport>[0] = {}) {
  const transport = new FakeTransport({ replyDelayMs: 8, ...scenario });
  const store = new InMemoryOperationStore();
  const lockProvider = new InMemoryLockProvider();
  const logger = new SafeLogger();
  const protocol = new MinoAminProtocolAdapter();
  const manager = new OperationManager({
    transport,
    protocol,
    store,
    lockProvider,
    logger,
    awaitingTimeoutMs: 500,
  });
  return { transport, store, lockProvider, logger, protocol, manager };
}

describe('@MinoAmin_bot protocol: command builder & catalog', () => {
  const adapter = new MinoAminProtocolAdapter();

  it('builds exact Flexy direct command and Carte Internet trigger command', () => {
    expect(
      adapter.buildCommandText({
        serviceType: 'recharge',
        operator: 'mobilis',
        phoneNumber: '0661234567',
        amount: 100,
      }),
    ).toBe('0661234567 100');

    expect(
      adapter.buildCommandText({
        serviceType: 'internet_card',
        operator: 'mobilis',
        cardType: 'ADSL',
        amount: 1000,
      }),
    ).toBe('🎟️ Carte Internet');

    expect(adapter.buildBalanceCommand()).toBe('/balance');
    expect(adapter.buildCancelFlowCommand()).toBe('/cancel_flow');
  });

  it('exposes documented Flexy quick amounts and Carte Internet catalog without Sama or Carte Recharge', () => {
    expect(FLEXY_QUICK_AMOUNTS).toEqual([100, 200, 500, 1000, 2000]);
    expect(CARTE_INTERNET_CATALOG.ADSL).toEqual([500, 1000, 2000, 3000]);
    expect(CARTE_INTERNET_CATALOG.Fibre).toEqual([500, 1000, 2000, 3000]);
    expect(CARTE_INTERNET_CATALOG['4G']).toEqual([500, 1000, 1200, 1500, 2500, 3500, 6500]);
    expect(Object.keys(CARTE_INTERNET_CATALOG)).toEqual(['ADSL', 'Fibre', '4G']);
  });
});

describe('@MinoAmin_bot protocol: response parser', () => {
  it('parses literal bot success, failure, admin review, and resolution messages', () => {
    const ok = parseMinoAminReply('اكتمل الأمر #1042 بنجاح');
    expect(ok.outcome).toBe('success');
    expect(ok.botOrderId).toBe(1042);

    const fail = parseMinoAminReply('فشل الأمر #1042');
    expect(fail.outcome).toBe('failed');
    expect(fail.botOrderId).toBe(1042);

    const review = parseMinoAminReply('الأمر #1042 قيد المراجعة الإدارية');
    expect(review.outcome).toBe('uncertain_admin_review');
    expect(review.botOrderId).toBe(1042);

    const reviewSuccess = parseMinoAminReply('تم تأكيد نجاح العملية #1042 بعد المراجعة');
    expect(reviewSuccess.outcome).toBe('success');
    expect(reviewSuccess.botOrderId).toBe(1042);

    const reviewRefund = parseMinoAminReply('تم إرجاع الرصيد للأمر #1042 بعد المراجعة');
    expect(reviewRefund.outcome).toBe('failed');
    expect(reviewRefund.botOrderId).toBe(1042);
  });

  it('parses validation, insufficient balance, operator minimum, and registration errors', () => {
    expect(parseMinoAminReply('رقم الهاتف غير صالح').outcome).toBe('failed');
    expect(parseMinoAminReply('قيمة التعبئة غير صالحة').outcome).toBe('failed');
    expect(parseMinoAminReply('رصيدك غير كافٍ لهذه القيمة').outcome).toBe('failed');
    expect(parseMinoAminReply('لم أفهم هذا النص كأمر شحن').outcome).toBe('failed');

    const minErr = parseMinoAminReply('المبلغ المدخل 50 أصغر من المطلوب لمشغل Mobilis!');
    expect(minErr.outcome).toBe('failed');
    expect(minErr.extractedAmount).toBe(50);

    expect(parseMinoAminReply('حسابك غير مسجل بعد في النظام').outcome).toBe('unregistered');
    expect(parseMinoAminReply('طلب تسجيلك قيد المراجعة من طرف المدير.').outcome).toBe(
      'pending_registration',
    );
  });

  it('extracts and redacts sensitive card codes from rawText', () => {
    const reply = parseMinoAminReply(
      'اكتمل الأمر #5012 بنجاح — بطاقة ADSL 1000 دج\nكود التفعيل: 9812-4401-7723-1109',
    );
    expect(reply.outcome).toBe('success');
    expect(reply.botOrderId).toBe(5012);
    expect(reply.sensitiveCardCode).toBe('9812-4401-7723-1109');
    expect(reply.rawText).not.toContain('9812-4401-7723-1109');
    expect(reply.rawText).toContain('[محجوب لحمايتك]');
  });

  it('parses diverse /balance response formats and classifies unrecognized messages as unknown without guessing', () => {
    const bal = parseMinoAminReply('رصيدك الحالي: 14500 دج');
    expect(bal.outcome).toBe('balance_info');
    expect(bal.extractedBalance).toBe(14500);

    const balComma = parseMinoAminReply('رصيدك المتاح: 14,500.75 دج');
    expect(balComma.outcome).toBe('balance_info');
    expect(balComma.extractedBalance).toBe(14500.75);

    const balArabicDigits = parseMinoAminReply('الرصيد الحالي هو ٩٨٥٠ د.ج');
    expect(balArabicDigits.outcome).toBe('balance_info');
    expect(balArabicDigits.extractedBalance).toBe(9850);

    const balFrench = parseMinoAminReply('**Solde actuel** : 3200 DA');
    expect(balFrench.outcome).toBe('balance_info');
    expect(balFrench.extractedBalance).toBe(3200);

    const balEnglish = parseMinoAminReply('Available balance: 7500 DZD');
    expect(balEnglish.outcome).toBe('balance_info');
    expect(balEnglish.extractedBalance).toBe(7500);

    const unknown = parseMinoAminReply('تنبيه إداري عام: سيتم التحديث ليلاً');
    expect(unknown.outcome).toBe('unknown');
  });
});

describe('@MinoAmin_bot protocol: 8-level unique message matcher', () => {
  const baseOp: FinancialOperation = {
    id: 'op-a',
    clientRequestId: 'op-a',
    serviceType: 'recharge',
    operator: 'mobilis',
    phoneNumber: '0661234567',
    amount: 200,
    status: 'awaiting',
    createdAt: 1000,
    updatedAt: 1000,
    sendAttemptedAt: 1000,
    outgoingMessageId: 500,
    botOrderId: 901,
    botReplyMessageIds: [501],
    rawBotReplies: [],
    statusSummaryAr: 'انتظار',
    duplicateWarningAcknowledged: false,
  };

  it('matches by replyToMessageId to outgoingMessageId, bot chain, and botOrderId', () => {
    const evt1: BotMessageEvent = {
      updateId: 'u1',
      messageId: 502,
      chatId: 7549376493,
      senderId: 7549376493,
      isBotVerified: true,
      text: 'اكتمل الأمر #901 بنجاح',
      replyToMessageId: 500,
      timestamp: 1500,
      isEdited: false,
    };
    const r1 = matchBotMessageToOperation(evt1, parseMinoAminReply(evt1.text), [baseOp]);
    expect(r1.kind).toBe('unique');
    expect(r1.matchedLevel).toBe('reply_to_outgoing');

    const evt2: BotMessageEvent = { ...evt1, replyToMessageId: 501 };
    const r2 = matchBotMessageToOperation(evt2, parseMinoAminReply(evt2.text), [baseOp]);
    expect(r2.kind).toBe('unique');
    expect(r2.matchedLevel).toBe('reply_to_bot_chain');

    const evt3: BotMessageEvent = { ...evt1, replyToMessageId: undefined };
    const r3 = matchBotMessageToOperation(evt3, parseMinoAminReply(evt3.text), [baseOp]);
    expect(r3.kind).toBe('unique');
    expect(r3.matchedLevel).toBe('bot_order_id');
  });

  it('flags ambiguous candidates when multiple active operations match without unique reply/orderId', () => {
    const opB: FinancialOperation = { ...baseOp, id: 'op-b', outgoingMessageId: 600, botOrderId: 902 };
    const evt: BotMessageEvent = {
      updateId: 'u2',
      messageId: 650,
      chatId: 7549376493,
      senderId: 7549376493,
      isBotVerified: true,
      text: 'فشل تنفيذ العملية للمبلغ 200 دج للرقم 0661234567',
      timestamp: 1500,
      isEdited: false,
    };
    const res = matchBotMessageToOperation(evt, parseMinoAminReply(evt.text), [baseOp, opB]);
    expect(res.kind).toBe('ambiguous');
  });

  it('does not drop real bot replies when device clock differs from Telegram server clock', () => {
    const telegramServerSec = 1_760_000_000;
    const telegramServerMs = telegramServerSec * 1000;
    expect(normalizeEpochMs(telegramServerSec)).toBe(telegramServerMs);
    expect(normalizeEpochMs(telegramServerMs)).toBe(telegramServerMs);

    // 1. With outgoingMessageId: device clock is 5 hours ahead of Telegram server time
    const opWithMsgId: FinancialOperation = {
      ...baseOp,
      id: 'op-skew-1',
      botOrderId: undefined,
      botReplyMessageIds: [],
      outgoingMessageId: 700,
      createdAt: telegramServerMs + 5 * 60 * 60 * 1000,
      sendAttemptedAt: telegramServerMs + 5 * 60 * 60 * 1000,
    };
    const botReplyUnthreaded: BotMessageEvent = {
      updateId: 'u-skew-1',
      messageId: 701,
      chatId: 7549376493,
      senderId: 7549376493,
      isBotVerified: true,
      text: 'تأكيد طلب التعبئة للرقم 0661234567 بمبلغ 200 دج؟',
      inlineButtons: [[{ text: '✅ تأكيد الطلب', callbackData: 'confirm' }]],
      timestamp: telegramServerSec, // mixed Unix seconds vs client ms!
      isEdited: false,
    };
    const matchedWithId = matchBotMessageToOperation(
      botReplyUnthreaded,
      parseMinoAminReply(botReplyUnthreaded.text, botReplyUnthreaded.inlineButtons),
      [opWithMsgId],
    );
    expect(matchedWithId.kind).toBe('unique');

    // 2. Without outgoingMessageId (send_attempted_unknown): 45 min device skew within tolerance
    const opNoMsgId: FinancialOperation = {
      ...baseOp,
      id: 'op-skew-2',
      status: 'send_attempted_unknown',
      outgoingMessageId: undefined,
      botOrderId: undefined,
      botReplyMessageIds: [],
      createdAt: telegramServerMs + 45 * 60 * 1000,
      sendAttemptedAt: telegramServerMs + 45 * 60 * 1000,
    };
    const matchedNoId = matchBotMessageToOperation(
      botReplyUnthreaded,
      parseMinoAminReply(botReplyUnthreaded.text, botReplyUnthreaded.inlineButtons),
      [opNoMsgId],
    );
    expect(matchedNoId.kind).toBe('unique');
  });
});

describe('@MinoAmin_bot end-to-end manager flows', () => {
  it('completes full Carte Internet inline-button sequence (4G 1200 دج) and masks card code in raw replies', async () => {
    const { manager, transport } = createProtocolHarness({ defaultScenario: 'success' });

    const draft = await manager.createDraft({
      serviceType: 'internet_card',
      operator: 'mobilis',
      cardType: '4G',
      amount: 1200,
    });
    expect(draft.ok).toBe(true);
    if (!draft.ok) return;

    await manager.proceedToConfirm(draft.operation.id);
    const sent = await manager.confirmAndSend(draft.operation.id);
    expect(sent.ok).toBe(true);

    await wait(120);
    const finalOp = manager.getOperationById(draft.operation.id);
    expect(finalOp?.status).toBe('success');
    expect(finalOp?.sensitiveCardCode).toBeTruthy();
    expect(finalOp?.rawBotReplies.join('\n')).not.toContain(finalOp?.sensitiveCardCode ?? 'NO_CODE');

    transport.dispose();
    manager.dispose();
  });

  it('stops for explicit user choice on duplicate_3min and ooredoo_debt prompts without auto-clicking', async () => {
    // 1. duplicate_3min -> confirm
    const h1 = createProtocolHarness({ defaultScenario: 'duplicate_3min' });
    const d1 = await h1.manager.createDraft({
      serviceType: 'recharge',
      operator: 'mobilis',
      phoneNumber: '0661234567',
      amount: 200,
    });
    if (!d1.ok) throw new Error('d1 failed');
    await h1.manager.proceedToConfirm(d1.operation.id);
    await h1.manager.confirmAndSend(d1.operation.id);

    await wait(40);
    const waitingDup = h1.manager.getOperationById(d1.operation.id);
    expect(waitingDup?.status).toBe('awaiting');
    expect(waitingDup?.pendingBotPrompt?.kind).toBe('duplicate_3min');

    const confirmBtn = waitingDup?.pendingBotPrompt?.buttons.find((b) =>
      b.text.includes('تأكيد التكرار'),
    );
    expect(confirmBtn).toBeDefined();
    if (confirmBtn) {
      await h1.manager.respondToBotPrompt(d1.operation.id, confirmBtn);
    }

    await wait(70);
    expect(h1.manager.getOperationById(d1.operation.id)?.status).toBe('success');
    h1.transport.dispose();
    h1.manager.dispose();

    // 2. ooredoo_debt -> cancel via ❌ إلغاء العملية
    const h2 = createProtocolHarness({ defaultScenario: 'ooredoo_debt' });
    const d2 = await h2.manager.createDraft({
      serviceType: 'recharge',
      operator: 'ooredoo',
      phoneNumber: '0550123456',
      amount: 500,
    });
    if (!d2.ok) throw new Error('d2 failed');
    await h2.manager.proceedToConfirm(d2.operation.id);
    await h2.manager.confirmAndSend(d2.operation.id);

    await wait(40);
    const waitingDebt = h2.manager.getOperationById(d2.operation.id);
    expect(waitingDebt?.status).toBe('awaiting');
    expect(waitingDebt?.pendingBotPrompt?.kind).toBe('ooredoo_debt');

    const cancelBtn = waitingDebt?.pendingBotPrompt?.buttons.find((b) =>
      b.text.includes('إلغاء'),
    );
    expect(cancelBtn).toBeDefined();
    if (cancelBtn) {
      await h2.manager.respondToBotPrompt(d2.operation.id, cancelBtn);
    }

    await wait(40);
    expect(h2.manager.getOperationById(d2.operation.id)?.status).toBe('failed');
    h2.transport.dispose();
    h2.manager.dispose();
  });

  it('treats admin review as uncertain first and resolves on delayed success or refund decision', async () => {
    const hSuccess = createProtocolHarness({ defaultScenario: 'admin_review_success' });
    const d1 = await hSuccess.manager.createDraft({
      serviceType: 'recharge',
      operator: 'djezzy',
      phoneNumber: '0770123456',
      amount: 500,
    });
    if (!d1.ok) throw new Error('d1 failed');
    await hSuccess.manager.proceedToConfirm(d1.operation.id);
    await hSuccess.manager.confirmAndSend(d1.operation.id);

    await wait(35);
    expect(hSuccess.manager.getOperationById(d1.operation.id)?.status).toBe('uncertain');
    await wait(60);
    expect(hSuccess.manager.getOperationById(d1.operation.id)?.status).toBe('success');
    hSuccess.transport.dispose();
    hSuccess.manager.dispose();

    const hRefund = createProtocolHarness({ defaultScenario: 'admin_review_refund' });
    const d2 = await hRefund.manager.createDraft({
      serviceType: 'recharge',
      operator: 'mobilis',
      phoneNumber: '0661234567',
      amount: 500,
    });
    if (!d2.ok) throw new Error('d2 failed');
    await hRefund.manager.proceedToConfirm(d2.operation.id);
    await hRefund.manager.confirmAndSend(d2.operation.id);

    await wait(35);
    expect(hRefund.manager.getOperationById(d2.operation.id)?.status).toBe('uncertain');
    await wait(60);
    expect(hRefund.manager.getOperationById(d2.operation.id)?.status).toBe('failed');
    hRefund.transport.dispose();
    hRefund.manager.dispose();
  });

  it('queries /balance on demand and distinguishes unrecognized reply from no-reply timeout', async () => {
    const { manager, transport } = createProtocolHarness({ defaultScenario: 'success' });
    const bal = await manager.requestBalance(1000);
    expect(bal.ok).toBe(true);
    if (bal.ok) {
      expect(bal.status).toBe('success');
      expect(bal.balance).toBe(14500);
    }

    // Inject an unrecognized reply directly to /balance outgoing message
    const originalSend = transport.sendCommand.bind(transport);
    transport.sendCommand = async (msg) => {
      const res = await originalSend(msg);
      if (res.sent) {
        setTimeout(() => {
          transport.injectBotMessage({
            text: 'خدمة الرصيد قيد الصيانة المؤقتة يرجى المحاولة لاحقاً',
            replyToMessageId: res.messageId,
          });
        }, 10);
      }
      return res;
    };
    transport.setScenario('timeout');
    const unrecognized = await manager.requestBalance(500);
    expect(unrecognized.ok).toBe(false);
    if (!unrecognized.ok) {
      expect(unrecognized.status).toBe('unrecognized_reply');
      expect(unrecognized.rawText).toContain('خدمة الرصيد قيد الصيانة المؤقتة');
    }

    // True no-reply timeout
    transport.sendCommand = originalSend;
    const timedOut = await manager.requestBalance(100);
    expect(timedOut.ok).toBe(false);
    if (!timedOut.ok) {
      expect(timedOut.status).toBe('no_reply_timeout');
      expect(timedOut.rawText).toBeUndefined();
    }

    transport.dispose();
    manager.dispose();
  });
});
