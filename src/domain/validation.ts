import type { AmountBounds, OperatorId } from './types';

export const ALGERIAN_PHONE_REGEX = /^0[567]\d{8}$/;

export const OPERATOR_PREFIX_MAP: Record<string, OperatorId> = {
  '05': 'ooredoo',
  '06': 'mobilis',
  '07': 'djezzy',
};

export const OPERATOR_LABELS_AR: Record<OperatorId, string> = {
  ooredoo: 'Ooredoo',
  mobilis: 'Mobilis',
  djezzy: 'Djezzy',
};

export const SYNTACTIC_VALIDATION_NOTICE_AR =
  'هذا التحقق شكلي وفق قواعد البادئات المعتمدة فقط، ولا يضمن أن الرقم نشط أو أن الخدمة متاحة له.';

export interface PhoneValidationResult {
  readonly valid: boolean;
  readonly normalizedPhone: string;
  readonly detectedOperator: OperatorId | null;
  readonly errorCode?: 'EMPTY_PHONE' | 'INVALID_FORMAT' | 'UNSUPPORTED_PREFIX' | 'OPERATOR_MISMATCH';
  readonly errorMessageAr?: string;
  readonly noticeAr: string;
}

export interface AmountValidationResult {
  readonly valid: boolean;
  readonly amount: number | null;
  readonly errorCode?:
    | 'EMPTY_AMOUNT'
    | 'INVALID_INTEGER'
    | 'NON_POSITIVE'
    | 'BELOW_MIN'
    | 'ABOVE_MAX';
  readonly errorMessageAr?: string;
}

export function detectOperatorFromPhone(phone: string): OperatorId | null {
  const trimmed = phone.trim();
  const prefix = trimmed.slice(0, 2);
  return OPERATOR_PREFIX_MAP[prefix] ?? null;
}

export function validateAlgerianPhone(
  rawPhone: string,
  expectedOperator?: OperatorId,
): PhoneValidationResult {
  const normalized = rawPhone.trim();

  if (normalized.length === 0) {
    return {
      valid: false,
      normalizedPhone: normalized,
      detectedOperator: null,
      errorCode: 'EMPTY_PHONE',
      errorMessageAr: 'يرجى إدخال رقم الهاتف.',
      noticeAr: SYNTACTIC_VALIDATION_NOTICE_AR,
    };
  }

  if (!/^\d{10}$/.test(normalized)) {
    return {
      valid: false,
      normalizedPhone: normalized,
      detectedOperator: null,
      errorCode: 'INVALID_FORMAT',
      errorMessageAr: 'رقم الهاتف يجب أن يتكون من 10 أرقام لاتينية دون رموز أو فراغات.',
      noticeAr: SYNTACTIC_VALIDATION_NOTICE_AR,
    };
  }

  if (!ALGERIAN_PHONE_REGEX.test(normalized)) {
    return {
      valid: false,
      normalizedPhone: normalized,
      detectedOperator: null,
      errorCode: 'UNSUPPORTED_PREFIX',
      errorMessageAr: 'بادئة الرقم غير مدعومة. يجب أن يبدأ الرقم بـ 05 أو 06 أو 07.',
      noticeAr: SYNTACTIC_VALIDATION_NOTICE_AR,
    };
  }

  const detectedOperator = detectOperatorFromPhone(normalized);
  if (expectedOperator && detectedOperator && detectedOperator !== expectedOperator) {
    return {
      valid: false,
      normalizedPhone: normalized,
      detectedOperator,
      errorCode: 'OPERATOR_MISMATCH',
      errorMessageAr: `بادئة الرقم تشير إلى متعامل ${OPERATOR_LABELS_AR[detectedOperator]} وليس ${OPERATOR_LABELS_AR[expectedOperator]}.`,
      noticeAr: SYNTACTIC_VALIDATION_NOTICE_AR,
    };
  }

  return {
    valid: true,
    normalizedPhone: normalized,
    detectedOperator,
    noticeAr: SYNTACTIC_VALIDATION_NOTICE_AR,
  };
}

export function validateAmount(
  rawAmount: number | string,
  documentedBounds?: AmountBounds,
): AmountValidationResult {
  if (typeof rawAmount === 'string') {
    const trimmed = rawAmount.trim();
    if (trimmed.length === 0) {
      return {
        valid: false,
        amount: null,
        errorCode: 'EMPTY_AMOUNT',
        errorMessageAr: 'يرجى إدخال المبلغ.',
      };
    }

    if (!/^-?\d+$/.test(trimmed)) {
      return {
        valid: false,
        amount: null,
        errorCode: 'INVALID_INTEGER',
        errorMessageAr: 'يجب أن يكون المبلغ عدداً صحيحاً بالأرقام اللاتينية دون فواصل أو رموز.',
      };
    }

    const parsed = Number(trimmed);
    return validateParsedAmount(parsed, documentedBounds);
  }

  if (!Number.isFinite(rawAmount) || !Number.isInteger(rawAmount)) {
    return {
      valid: false,
      amount: null,
      errorCode: 'INVALID_INTEGER',
      errorMessageAr: 'يجب أن يكون المبلغ رقماً صحيحاً.',
    };
  }

  return validateParsedAmount(rawAmount, documentedBounds);
}

function validateParsedAmount(
  amount: number,
  documentedBounds?: AmountBounds,
): AmountValidationResult {
  if (!Number.isSafeInteger(amount)) {
    return {
      valid: false,
      amount: null,
      errorCode: 'INVALID_INTEGER',
      errorMessageAr: 'قيمة المبلغ خارج النطاق العددي الآمن.',
    };
  }

  if (amount <= 0) {
    return {
      valid: false,
      amount: null,
      errorCode: 'NON_POSITIVE',
      errorMessageAr: 'يجب أن يكون المبلغ أكبر من الصفر.',
    };
  }

  if (documentedBounds?.min !== undefined && amount < documentedBounds.min) {
    return {
      valid: false,
      amount: null,
      errorCode: 'BELOW_MIN',
      errorMessageAr: `المبلغ أقل من الحد الأدنى المعتمد (${documentedBounds.min}).`,
    };
  }

  if (documentedBounds?.max !== undefined && amount > documentedBounds.max) {
    return {
      valid: false,
      amount: null,
      errorCode: 'ABOVE_MAX',
      errorMessageAr: `المبلغ يتجاوز الحد الأقصى المعتمد (${documentedBounds.max}).`,
    };
  }

  return {
    valid: true,
    amount,
  };
}
