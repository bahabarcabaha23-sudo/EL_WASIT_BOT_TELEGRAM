import type { InternetCardType } from '../domain/types';
import type { InlineButton } from '../transport/BotTransport';
import { flattenInlineButtons } from './commandBuilder';
import type { ParsedBotReply } from './types';

const CARD_CODE_REGEX =
  /(?:كود\s*(?:التفعيل|البطاقة|الشحن)?|الكود|الرمز|PIN|Code)\s*[:：]\s*([A-Z0-9][A-Z0-9-]{4,31})/i;

function extractPhone(text: string): string | undefined {
  const match = /\b(0[567]\d{8})\b/.exec(text);
  return match?.[1];
}

function extractAmount(text: string): number | undefined {
  const dzdMatch = /\b(\d{2,6})\s*(?:دج|DZD)\b/i.exec(text);
  if (dzdMatch?.[1]) {
    const n = Number(dzdMatch[1]);
    return Number.isSafeInteger(n) ? n : undefined;
  }
  const minMatch = /المبلغ المدخل\s+(\d+)\s+أصغر من المطلوب/.exec(text);
  if (minMatch?.[1]) {
    const n = Number(minMatch[1]);
    return Number.isSafeInteger(n) ? n : undefined;
  }
  const labelMatch = /المبلغ\s*[:：]\s*(\d{2,6})/.exec(text);
  if (labelMatch?.[1]) {
    const n = Number(labelMatch[1]);
    return Number.isSafeInteger(n) ? n : undefined;
  }
  return undefined;
}

function extractCardType(text: string): InternetCardType | undefined {
  if (/\bADSL\b/i.test(text)) return 'ADSL';
  if (/\bFibre\b/i.test(text)) return 'Fibre';
  if (/\b4G\b/i.test(text)) return '4G';
  return undefined;
}

function extractOrderId(text: string): number | undefined {
  const match = /#(\d+)/.exec(text);
  if (!match?.[1]) return undefined;
  const n = Number(match[1]);
  return Number.isSafeInteger(n) && n > 0 ? n : undefined;
}

function extractAndRedactCardCode(text: string): {
  readonly code?: string;
  readonly redactedText: string;
} {
  const match = CARD_CODE_REGEX.exec(text);
  if (!match?.[1]) {
    return { redactedText: text };
  }
  const code = match[1].trim();
  return {
    code,
    redactedText: text.replace(code, '[محجوب لحمايتك]'),
  };
}

export function parseMinoAminReply(
  rawText: string,
  inlineButtons?: ReadonlyArray<readonly InlineButton[]>,
): ParsedBotReply {
  const text = rawText.trim();
  const flatButtons = flattenInlineButtons(inlineButtons);
  const { code: sensitiveCardCode, redactedText } = extractAndRedactCardCode(text);
  const extractedPhone = extractPhone(redactedText);
  const extractedAmount = extractAmount(redactedText);
  const extractedCardType = extractCardType(redactedText);
  const botOrderId = extractOrderId(redactedText);

  const common = {
    botOrderId,
    extractedPhone,
    extractedAmount,
    extractedCardType,
    sensitiveCardCode,
    availableButtons: flatButtons.length > 0 ? flatButtons : undefined,
    rawText: redactedText,
  };

  // 1. Account registration states
  if (text.includes('حسابك غير مسجل بعد في النظام')) {
    return {
      ...common,
      outcome: 'unregistered',
      summaryAr:
        'حسابك غير مسجل بعد في نظام البوت. يرجى إتمام التسجيل عبر بوت Telegram أولاً.',
    };
  }

  if (text.includes('طلب تسجيلك قيد المراجعة من طرف المدير')) {
    return {
      ...common,
      outcome: 'pending_registration',
      summaryAr: 'طلب تسجيلك لدى البوت قيد المراجعة من طرف المدير.',
    };
  }

  // 2. Final outcomes with #{orderId}
  const completedMatch = /اكتمل الأمر #(\d+) بنجاح/.exec(text);
  if (completedMatch?.[1]) {
    const orderId = Number(completedMatch[1]);
    return {
      ...common,
      botOrderId: orderId,
      outcome: 'success',
      summaryAr: sensitiveCardCode
        ? `اكتمل الأمر #${orderId} بنجاح وتم تسليم كود البطاقة (محجوب افتراضياً).`
        : `اكتمل الأمر #${orderId} بنجاح.`,
    };
  }

  const adminConfirmedMatch = /تم تأكيد نجاح العملية #(\d+) بعد المراجعة/.exec(text);
  if (adminConfirmedMatch?.[1]) {
    const orderId = Number(adminConfirmedMatch[1]);
    return {
      ...common,
      botOrderId: orderId,
      outcome: 'success',
      summaryAr: `تم تأكيد نجاح العملية #${orderId} بعد المراجعة الإدارية.`,
    };
  }

  const adminRefundMatch = /تم إرجاع الرصيد للأمر #(\d+) بعد المراجعة/.exec(text);
  if (adminRefundMatch?.[1]) {
    const orderId = Number(adminRefundMatch[1]);
    return {
      ...common,
      botOrderId: orderId,
      outcome: 'failed',
      summaryAr: `تم إرجاع الرصيد للأمر #${orderId} بعد المراجعة الإدارية.`,
    };
  }

  const failedOrderMatch = /فشل الأمر #(\d+)/.exec(text);
  if (failedOrderMatch?.[1]) {
    const orderId = Number(failedOrderMatch[1]);
    return {
      ...common,
      botOrderId: orderId,
      outcome: 'failed',
      summaryAr: `فشل تنفيذ الأمر #${orderId} من طرف البوت.`,
    };
  }

  const adminReviewMatch = /الأمر #(\d+) قيد المراجعة الإدارية/.exec(text);
  if (adminReviewMatch?.[1]) {
    const orderId = Number(adminReviewMatch[1]);
    return {
      ...common,
      botOrderId: orderId,
      outcome: 'uncertain_admin_review',
      summaryAr: `الأمر #${orderId} قيد المراجعة الإدارية في البوت. لا تقم بإعادة الإرسال بانتظار قرار الإدارة.`,
    };
  }

  // 3. Explicit validation / balance / cancellation failures
  const minAmountMatch =
    /المبلغ المدخل\s+(\d+)\s+أصغر من المطلوب لمشغل\s+([^!\n]+)!?/.exec(text);
  if (minAmountMatch?.[1] && minAmountMatch[2]) {
    const minEntered = Number(minAmountMatch[1]);
    const opName = minAmountMatch[2].trim();
    return {
      ...common,
      extractedAmount: Number.isSafeInteger(minEntered) ? minEntered : extractedAmount,
      outcome: 'failed',
      summaryAr: `رفض البوت الطلب: المبلغ المدخل (${minEntered}) أصغر من الحد المطلوب لمشغل ${opName}.`,
    };
  }

  if (text.includes('رصيدك غير كافٍ لهذه القيمة') || text.includes('رصيدك غير كاف')) {
    return {
      ...common,
      outcome: 'failed',
      summaryAr: 'رفض البوت الطلب: رصيدك الحالي في البوت غير كافٍ لهذه القيمة.',
    };
  }

  if (text.includes('رقم الهاتف غير صالح')) {
    return {
      ...common,
      outcome: 'failed',
      summaryAr: 'رفض البوت الطلب: رقم الهاتف غير صالح.',
    };
  }

  if (text.includes('قيمة التعبئة غير صالحة')) {
    return {
      ...common,
      outcome: 'failed',
      summaryAr: 'رفض البوت الطلب: قيمة التعبئة غير صالحة.',
    };
  }

  if (text.includes('لم أفهم هذا النص كأمر شحن')) {
    return {
      ...common,
      outcome: 'failed',
      summaryAr: 'لم يتعرف البوت على صيغة الأمر المرسل.',
    };
  }

  if (text.includes('تم إلغاء العملية') || text.includes('أُلغيت العملية')) {
    return {
      ...common,
      outcome: 'failed',
      summaryAr: 'تم إلغاء العملية في البوت.',
    };
  }

  // 4. Interactive inline-keyboard prompts (must never guess final outcome)
  const buttonTexts = flatButtons.map((b) => b.text.trim());

  if (
    text.includes('تم شحن هذا الرقم خلال آخر 3 دقائق') ||
    text.includes('تأكيد التكرار') ||
    buttonTexts.some((t) => t.includes('تأكيد التكرار'))
  ) {
    return {
      ...common,
      outcome: 'prompt_duplicate_3min',
      inlinePromptKind: 'duplicate_3min',
      summaryAr: 'يطلب البوت تأكيداً صريحاً لأن هذا الرقم شُحن خلال آخر 3 دقائق.',
    };
  }

  if (
    text.includes('تجاهل الدين') ||
    text.includes('تسديد الدين') ||
    text.includes('دين') && text.includes('أوريدو') ||
    buttonTexts.some((t) => t.includes('تجاهل الدين') || t.includes('تسديد الدين'))
  ) {
    return {
      ...common,
      outcome: 'prompt_ooredoo_debt',
      inlinePromptKind: 'ooredoo_debt',
      summaryAr: 'يطلب البوت تحديد خيار دين Ooredoo (تجاهل أو تسديد الدين) أو إلغاء العملية.',
    };
  }

  if (buttonTexts.some((t) => t.includes('تأكيد الطلب'))) {
    return {
      ...common,
      outcome: 'prompt_confirm_order',
      inlinePromptKind: 'confirm_order',
      summaryAr: 'بانتظار تأكيد الطلب عبر أزرار البوت...',
    };
  }

  if (
    buttonTexts.some((t) => /\b(ADSL|Fibre|4G)\b/i.test(t))
  ) {
    return {
      ...common,
      outcome: 'prompt_card_type',
      inlinePromptKind: 'card_step',
      summaryAr: 'يعرض البوت قائمة أنواع بطاقات الإنترنت...',
    };
  }

  if (
    flatButtons.length > 0 &&
    buttonTexts.some((t) => /^\d{3,5}(\s*دج)?$/.test(t))
  ) {
    return {
      ...common,
      outcome: 'prompt_card_amount',
      inlinePromptKind: 'card_step',
      summaryAr: 'يعرض البوت فئات المبالغ المتاحة لبطاقة الإنترنت...',
    };
  }

  // 5. Intermediate waiting message (with or without #{orderId})
  if (
    /جارٍ\s+(?:تنفيذ|معالجة)\s+(?:الأمر|الطلب)/.test(text) ||
    /جاري\s+(?:تنفيذ|معالجة)\s+(?:الأمر|الطلب)/.test(text) ||
    /تم استلام الطلب #\d+/.test(text)
  ) {
    return {
      ...common,
      outcome: 'pending',
      summaryAr: botOrderId
        ? `تم استلام الأمر #${botOrderId} لدى البوت وجارٍ التنفيذ...`
        : 'تم استلام الطلب لدى البوت وجارٍ التنفيذ...',
    };
  }

  // 6. Balance inquiry response (/balance)
  const balanceMatch =
    /(?:رصيدك\s*(?:الحالي)?|الرصيد\s*(?:الحالي)?)\s*[:：]?\s*([0-9]+(?:[.,][0-9]+)?)\s*(?:دج|DZD)?/i.exec(
      text,
    );
  if (balanceMatch?.[1]) {
    const parsedBalance = Number(balanceMatch[1].replace(',', '.'));
    if (Number.isFinite(parsedBalance)) {
      return {
        ...common,
        outcome: 'balance_info',
        extractedBalance: parsedBalance,
        summaryAr: `رصيدك الحالي لدى البوت: ${parsedBalance} دج`,
      };
    }
  }

  // 7. Strict fallback -> NEVER guess success or failure
  return {
    ...common,
    outcome: 'unknown',
    summaryAr: 'تم استلام رد غير معروف الصيغة من البوت. يرجى مراجعة النص الأصلي وسجل البوت.',
  };
}
