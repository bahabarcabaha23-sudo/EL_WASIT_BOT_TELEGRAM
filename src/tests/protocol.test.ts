import { describe, expect, it } from 'vitest';
import { BotChatManager, normalizeEpochMs } from '../domain/botChatManager';
import { MinoAminProtocolAdapter } from '../protocol/minoAminAdapter';
import { parseMinoAminReply } from '../protocol/responseParser';
import { CARTE_INTERNET_CATALOG } from '../protocol/types';
import { InMemoryOperationStore } from '../storage/indexedDb';
import { SafeLogger } from '../storage/logger';
import { FakeTransport } from '../transport/FakeTransport';

function createBalanceHarness(scenario: ConstructorParameters<typeof FakeTransport>[0] = {}) {
  const transport = new FakeTransport({ replyDelayMs: 8, ...scenario });
  const store = new InMemoryOperationStore();
  const logger = new SafeLogger();
  const protocol = new MinoAminProtocolAdapter();
  const chatManager = new BotChatManager({
    transport,
    protocol,
    store,
    logger,
    accountId: 'test-balance',
    syncCooldownMs: 0,
  });
  return { transport, store, logger, protocol, chatManager };
}

describe('@MinoAmin_bot protocol: command builder & catalog', () => {
  const adapter = new MinoAminProtocolAdapter();

  it('builds /balance and /cancel_flow commands', () => {
    expect(adapter.buildBalanceCommand()).toBe('/balance');
    expect(adapter.buildCancelFlowCommand()).toBe('/cancel_flow');
  });

  it('exposes documented Carte Internet catalog without Sama or Carte Recharge', () => {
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

describe('@MinoAmin_bot protocol: balance inquiry & clock skew resilience', () => {
  it('normalizes epoch seconds and milliseconds and tolerates device clock skew on /balance replies', async () => {
    const telegramServerSec = 1_760_000_000;
    const telegramServerMs = telegramServerSec * 1000;
    expect(normalizeEpochMs(telegramServerSec)).toBe(telegramServerMs);
    expect(normalizeEpochMs(telegramServerMs)).toBe(telegramServerMs);

    const { transport, chatManager } = createBalanceHarness({ defaultScenario: 'timeout' });
    await chatManager.initialize();

    const originalSend = transport.sendCommand.bind(transport);
    transport.sendCommand = async (msg) => {
      const res = await originalSend(msg);
      if (res.sent) {
        setTimeout(() => {
          transport.injectBotMessage({
            messageId: res.messageId + 1,
            text: 'رصيدك الحالي: 19250 دج',
            timestamp: telegramServerSec,
          });
        }, 10);
      }
      return res;
    };

    const skewedRes = await chatManager.requestBalance(500);
    expect(skewedRes.ok).toBe(true);
    if (skewedRes.ok) {
      expect(skewedRes.balance).toBe(19250);
      expect(skewedRes.receivedAt).toBe(telegramServerMs);
    }

    chatManager.dispose();
    transport.dispose();
  });

  it('queries /balance on demand and distinguishes unrecognized reply from no-reply timeout', async () => {
    const { chatManager, transport } = createBalanceHarness({ defaultScenario: 'success' });
    await chatManager.initialize();

    const bal = await chatManager.requestBalance(1000);
    expect(bal.ok).toBe(true);
    if (bal.ok) {
      expect(bal.status).toBe('success');
      expect(bal.balance).toBe(14500);
    }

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
    const unrecognized = await chatManager.requestBalance(500);
    expect(unrecognized.ok).toBe(false);
    if (!unrecognized.ok) {
      expect(unrecognized.status).toBe('unrecognized_reply');
      expect(unrecognized.rawText).toContain('خدمة الرصيد قيد الصيانة المؤقتة');
    }

    transport.sendCommand = originalSend;
    const timedOut = await chatManager.requestBalance(100);
    expect(timedOut.ok).toBe(false);
    if (!timedOut.ok) {
      expect(timedOut.status).toBe('no_reply_timeout');
      expect(timedOut.rawText).toBeUndefined();
    }

    chatManager.dispose();
    transport.dispose();
  });
});
