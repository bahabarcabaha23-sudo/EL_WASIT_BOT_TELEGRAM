import type {
  StoredPendingFinancialOp,
  StoredRecentFinancialCommand,
} from '../storage/indexedDb';

export const DUPLICATE_COMMAND_WINDOW_MS = 5 * 60 * 1000;
export const MIN_RECHARGE_AMOUNT = 50;
export const MAX_RECHARGE_AMOUNT = 50_000;

export type CommandKind = 'recharge' | 'internet_card' | 'general';

export interface CommandClassification {
  readonly kind: CommandKind;
  readonly isFinancial: boolean;
  readonly normalizedKey: string;
  readonly phone?: string;
  readonly amount?: number;
  readonly operatorLabel?: 'Ooredoo' | 'Mobilis' | 'Djezzy';
  readonly cardType?: 'ADSL' | 'Fibre' | '4G';
  readonly validationErrorAr?: string;
}

export function normalizeCommandKey(rawText: string): string {
  return rawText.trim().replace(/\s+/g, ' ').toLowerCase();
}

export function detectOperator(phone: string): 'Ooredoo' | 'Mobilis' | 'Djezzy' | undefined {
  if (phone.startsWith('05')) return 'Ooredoo';
  if (phone.startsWith('06')) return 'Mobilis';
  if (phone.startsWith('07')) return 'Djezzy';
  return undefined;
}

/**
 * Classifies outgoing commands to detect financial operations and validate inputs
 * before they can be dispatched to the selected Telegram bot.
 */
export function classifyOutgoingCommand(rawText: string): CommandClassification {
  const trimmed = rawText.trim().replace(/\s+/g, ' ');
  const normalizedKey = normalizeCommandKey(trimmed);

  // Non-financial slash commands
  if (/^\/(start|balance|cancel|cancel_flow|help)\b/i.test(trimmed)) {
    return { kind: 'general', isFinancial: false, normalizedKey };
  }

  // Standard recharge format: "0661234567 500" (or invalid 9-11 digit phone starting with 0 followed by amount)
  const phoneAmountMatch = /^(\d{8,12})\s+(-?\d+(?:\.\d+)?)$/.exec(trimmed);
  if (phoneAmountMatch?.[1] && phoneAmountMatch[2]) {
    const phone = phoneAmountMatch[1];
    const amountRaw = Number(phoneAmountMatch[2]);

    if (!/^0[567]\d{8}$/.test(phone)) {
      return {
        kind: 'recharge',
        isFinancial: true,
        normalizedKey,
        phone,
        amount: Number.isFinite(amountRaw) ? amountRaw : undefined,
        validationErrorAr:
          'رقم الهاتف غير صالح. يجب أن يتكون من 10 أرقام ويبدأ بـ 05 أو 06 أو 07.',
      };
    }

    if (!Number.isSafeInteger(amountRaw) || amountRaw <= 0) {
      return {
        kind: 'recharge',
        isFinancial: true,
        normalizedKey,
        phone,
        operatorLabel: detectOperator(phone),
        validationErrorAr: 'مبلغ التعبئة غير صالح. أدخل عدداً صحيحاً موجباً.',
      };
    }

    if (amountRaw < MIN_RECHARGE_AMOUNT) {
      return {
        kind: 'recharge',
        isFinancial: true,
        normalizedKey,
        phone,
        amount: amountRaw,
        operatorLabel: detectOperator(phone),
        validationErrorAr: `مبلغ التعبئة (${amountRaw} دج) أقل من الحد الأدنى المسموح به (${MIN_RECHARGE_AMOUNT} دج).`,
      };
    }

    if (amountRaw > MAX_RECHARGE_AMOUNT) {
      return {
        kind: 'recharge',
        isFinancial: true,
        normalizedKey,
        phone,
        amount: amountRaw,
        operatorLabel: detectOperator(phone),
        validationErrorAr: `مبلغ التعبئة (${amountRaw} دج) يتجاوز الحد الأقصى الآمن للطلب الواحد (${MAX_RECHARGE_AMOUNT} دج).`,
      };
    }

    return {
      kind: 'recharge',
      isFinancial: true,
      normalizedKey,
      phone,
      amount: amountRaw,
      operatorLabel: detectOperator(phone),
    };
  }

  // Internet card purchase triggers (text or reply keyboard)
  if (/carte\s+internet/i.test(trimmed) || /بطاقة\s+الإنترنت/.test(trimmed)) {
    return {
      kind: 'internet_card',
      isFinancial: true,
      normalizedKey,
    };
  }

  const cardTypeAmountMatch = /^(ADSL|Fibre|4G)(?:\s+(\d{3,5}))?$/i.exec(trimmed);
  if (cardTypeAmountMatch?.[1]) {
    const rawType = cardTypeAmountMatch[1].toLowerCase();
    const cardType = rawType === 'adsl' ? 'ADSL' : rawType === 'fibre' ? 'Fibre' : '4G';
    const amount = cardTypeAmountMatch[2] ? Number(cardTypeAmountMatch[2]) : undefined;
    return {
      kind: 'internet_card',
      isFinancial: true,
      normalizedKey,
      cardType,
      amount: amount && Number.isSafeInteger(amount) ? amount : undefined,
    };
  }

  return {
    kind: 'general',
    isFinancial: false,
    normalizedKey,
  };
}

export type CommandSafetyDecision =
  | { readonly action: 'allow'; readonly classification: CommandClassification }
  | {
      readonly action: 'block';
      readonly reasonCode:
        | 'EMPTY'
        | 'BOT_NOT_SELECTED'
        | 'NOT_CONNECTED'
        | 'INVALID_INPUT'
        | 'PENDING_UNRESOLVED_OP';
      readonly messageAr: string;
      readonly classification: CommandClassification;
      readonly pendingOp?: StoredPendingFinancialOp;
    }
  | {
      readonly action: 'confirm';
      readonly classification: CommandClassification;
      readonly isDuplicate: boolean;
      readonly duplicateMinutesAgo?: number;
    };

export function evaluateCommandSafety(params: {
  readonly rawText: string;
  readonly accountId: string;
  readonly botId: number | null;
  readonly isBotVerified: boolean;
  readonly isConnected: boolean;
  readonly pendingOps: readonly StoredPendingFinancialOp[];
  readonly recentCommands: readonly StoredRecentFinancialCommand[];
  readonly now?: number;
  readonly duplicateWindowMs?: number;
}): CommandSafetyDecision {
  const now = params.now ?? Date.now();
  const windowMs = params.duplicateWindowMs ?? DUPLICATE_COMMAND_WINDOW_MS;
  const trimmed = params.rawText.trim();
  const classification = classifyOutgoingCommand(trimmed);

  if (!trimmed) {
    return {
      action: 'block',
      reasonCode: 'EMPTY',
      messageAr: 'لا يمكن إرسال رسالة فارغة.',
      classification,
    };
  }

  if (params.botId === null || !params.isBotVerified) {
    return {
      action: 'block',
      reasonCode: 'BOT_NOT_SELECTED',
      messageAr: 'لا يمكن إرسال أي أمر قبل اختيار بوت التعبئة والتحقق من هويته الرقمية.',
      classification,
    };
  }

  if (!params.isConnected) {
    return {
      action: 'block',
      reasonCode: 'NOT_CONNECTED',
      messageAr: 'الاتصال بالبوت غير نشط حالياً. تعذر إرسال الأمر.',
      classification,
    };
  }

  if (!classification.isFinancial) {
    return { action: 'allow', classification };
  }

  if (classification.validationErrorAr) {
    return {
      action: 'block',
      reasonCode: 'INVALID_INPUT',
      messageAr: classification.validationErrorAr,
      classification,
    };
  }

  const unresolvedForBot = params.pendingOps.find(
    (op) => op.accountId === params.accountId && op.botId === params.botId,
  );
  if (unresolvedForBot) {
    return {
      action: 'block',
      reasonCode: 'PENDING_UNRESOLVED_OP',
      messageAr:
        'توجد عملية مالية غير محسومة لهذا البوت. راجع سجل المحادثة وأكّد حالتها قبل بدء عملية جديدة.',
      classification,
      pendingOp: unresolvedForBot,
    };
  }

  const duplicate = params.recentCommands.find(
    (cmd) =>
      cmd.accountId === params.accountId &&
      cmd.botId === params.botId &&
      cmd.key === classification.normalizedKey &&
      now - cmd.sentAt >= 0 &&
      now - cmd.sentAt < windowMs,
  );

  return {
    action: 'confirm',
    classification,
    isDuplicate: Boolean(duplicate),
    duplicateMinutesAgo: duplicate
      ? Math.max(0, Math.floor((now - duplicate.sentAt) / 60_000))
      : undefined,
  };
}

export function isFinancialCallbackButton(buttonText: string): boolean {
  const txt = buttonText.trim();
  return (
    txt.includes('تأكيد الطلب') ||
    txt.includes('تأكيد التكرار') ||
    txt.includes('تسديد الدين') ||
    txt.includes('تجاهل الدين')
  );
}
