export type TelegramAuthErrorCode =
  | 'PHONE_CODE_INVALID'
  | 'PHONE_CODE_EXPIRED'
  | 'SESSION_PASSWORD_NEEDED'
  | 'PASSWORD_HASH_INVALID'
  | 'PHONE_NUMBER_INVALID'
  | 'PHONE_NUMBER_BANNED'
  | 'PHONE_NUMBER_FLOOD'
  | 'FLOOD_WAIT'
  | 'API_ID_INVALID'
  | 'API_HASH_INVALID'
  | 'API_ID_PUBLISHED_FLOOD'
  | 'AUTH_KEY_UNREGISTERED'
  | 'SESSION_REVOKED'
  | 'BOT_IDENTITY_MISMATCH'
  | 'BOT_NOT_FOUND'
  | 'NOT_A_BOT'
  | 'BOT_SEARCH_UNAVAILABLE'
  | 'NETWORK_ERROR'
  | 'QR_EXPIRED'
  | 'QR_CANCELLED'
  | 'QR_TIMEOUT'
  | 'QR_CLOCK_SKEW'
  | 'LOCAL_STORAGE_ERROR'
  | 'UPDATES_START_FAILED'
  | 'UPDATES_LOOP_ERROR'
  | 'UNKNOWN_ERROR';

const ARABIC_AUTH_ERRORS: Record<TelegramAuthErrorCode, string> = {
  PHONE_CODE_INVALID: 'رمز التحقق غير صحيح. يرجى التأكد من الرمز المرسل إليك عبر Telegram والمحاولة مجدداً.',
  PHONE_CODE_EXPIRED: 'انتهت صلاحية رمز التحقق. يرجى طلب رمز جديد.',
  SESSION_PASSWORD_NEEDED: 'الحساب محمي بالتحقق بخطوتين (2FA). يرجى إدخال كلمة مرور التحقق بخطوتين.',
  PASSWORD_HASH_INVALID: 'كلمة مرور التحقق بخطوتين (2FA) غير صحيحة. يرجى التأكد منها والمحاولة مجدداً.',
  PHONE_NUMBER_INVALID: 'رقم الهاتف المدخل غير صالح لـ Telegram. تأكد من مفتاح الدولة والرقم.',
  PHONE_NUMBER_BANNED: 'هذا الرقم محظور من استخدام Telegram ولا يمكن تسجيل الدخول به.',
  PHONE_NUMBER_FLOOD: 'تم إرسال محاولات كثيرة لهذا الرقم. يرجى الانتظار قبل المحاولة مجدداً.',
  FLOOD_WAIT: 'تم تقييد الطلبات مؤقتاً من Telegram لكثرة المحاولات. يرجى الانتظار ثم المحاولة مجدداً.',
  API_ID_INVALID: 'إعدادات التطبيق (API ID / API Hash) غير صالحة. يرجى مراجعة الإعدادات أو متغيرات البيئة.',
  API_HASH_INVALID: 'قيمة API Hash غير صالحة أو لا تطابق API ID. يرجى التحقق منها في الإعدادات.',
  API_ID_PUBLISHED_FLOOD: 'تم تقييد معرف التطبيق مؤقتاً بسبب كثرة الطلبات. يرجى المحاولة لاحقاً.',
  AUTH_KEY_UNREGISTERED: 'انتهت صلاحية جلسة Telegram أو تم إنهاؤها من جهاز آخر. يرجى إعادة تسجيل الدخول.',
  SESSION_REVOKED: 'تم إلغاء هذه الجلسة من إعدادات Telegram. يرجى إعادة تسجيل الدخول.',
  BOT_IDENTITY_MISMATCH: 'تعذر التحقق من الهوية الرقمية للبوت المختار. تم حظر المراسلة حمايةً لحسابك.',
  BOT_NOT_FOUND: 'لم يُعثر على البوت المطلوب في Telegram. تأكد من اسم المستخدم أو ابدأ محادثة معه داخل تطبيق Telegram أولاً.',
  NOT_A_BOT: 'المحادثة أو الحساب المحدد ليس بوت Telegram. لا يُسمح بإرسال الأوامر إلى حسابات شخصية أو مجموعات.',
  BOT_SEARCH_UNAVAILABLE: 'البحث العام في Telegram غير متاح حالياً. يمكنك إدخال اسم المستخدم @username يدوياً أو اختيار البوت من محادثاتك.',
  NETWORK_ERROR: 'تعذر الاتصال بخوادم Telegram عبر WebSocket. تحقق من اتصال الإنترنت أو VPN أو مانع الإعلانات، أو جرّب الدخول برقم الهاتف.',
  QR_EXPIRED: 'انتهت صلاحية رمز QR. تم أو سيتم تحديث الرمز تلقائياً.',
  QR_CANCELLED: 'تم إلغاء تسجيل الدخول عبر رمز QR.',
  QR_TIMEOUT: 'انتهت مهلة جلب رمز QR من خوادم Telegram. تحقق من الاتصال أو من عدم حظر web.telegram.org ثم أعد المحاولة أو استخدم رقم الهاتف.',
  QR_CLOCK_SKEW: 'تم تجديد رمز QR بسرعة غير طبيعية بسبب اختلاف وقت الجهاز عن خوادم Telegram. يرجى ضبط التاريخ والوقت تلقائياً في جهازك ثم إعادة المحاولة.',
  LOCAL_STORAGE_ERROR: 'تعذر تهيئة التخزين المحلي للمتصفح (IndexedDB / WebAssembly) لجلب رمز QR. تأكد من عدم فتح نافذة تصفح خاصة مقيدة، ثم أعد تحميل الصفحة.',
  UPDATES_START_FAILED: 'تعذر بدء استقبال تحديثات Telegram الفورية. يرجى إعادة المحاولة أو مزامنة السجل.',
  UPDATES_LOOP_ERROR: 'حدث خطأ أثناء استقبال تحديثات Telegram الفورية.',
  UNKNOWN_ERROR: 'حدث خطأ غير متوقع أثناء المصادقة. يرجى المحاولة مجدداً.',
};

const SESSION_EXPIRED_CODES = new Set<string>([
  'AUTH_KEY_UNREGISTERED',
  'AUTH_KEY_INVALID',
  'SESSION_REVOKED',
  'SESSION_EXPIRED',
  'USER_DEACTIVATED',
  'USER_DEACTIVATED_BAN',
]);

export function mapTelegramAuthErrorToArabic(rawCode: string): {
  code: TelegramAuthErrorCode;
  messageAr: string;
} {
  const normalized = rawCode.trim().toUpperCase();
  const floodMatch = /^FLOOD_WAIT_(\d+)$/.exec(normalized);
  if (floodMatch?.[1]) {
    const seconds = Number(floodMatch[1]);
    return {
      code: 'FLOOD_WAIT',
      messageAr: `يرجى الانتظار ${seconds} ثانية قبل إعادة المحاولة بسبب حد الطلبات من Telegram.`,
    };
  }
  if (normalized === 'PHONE_CODE_EMPTY') {
    return {
      code: 'PHONE_CODE_INVALID',
      messageAr: ARABIC_AUTH_ERRORS.PHONE_CODE_INVALID,
    };
  }
  if (normalized === 'AUTH_KEY_INVALID' || normalized === 'SESSION_EXPIRED') {
    return {
      code: 'AUTH_KEY_UNREGISTERED',
      messageAr: ARABIC_AUTH_ERRORS.AUTH_KEY_UNREGISTERED,
    };
  }
  if (normalized === 'AUTH_TOKEN_EXPIRED' || normalized === 'AUTH_TOKEN_INVALID') {
    return {
      code: 'QR_EXPIRED',
      messageAr: ARABIC_AUTH_ERRORS.QR_EXPIRED,
    };
  }
  if (normalized === 'API_ID_INVALID' || normalized === 'AUTH_RESTART') {
    return {
      code: normalized === 'API_ID_INVALID' ? 'API_ID_INVALID' : 'UNKNOWN_ERROR',
      messageAr:
        normalized === 'API_ID_INVALID'
          ? ARABIC_AUTH_ERRORS.API_ID_INVALID
          : 'أعادت خوادم Telegram طلب المصادقة. يرجى المحاولة مجدداً.',
    };
  }
  if (normalized in ARABIC_AUTH_ERRORS) {
    const code = normalized as TelegramAuthErrorCode;
    return { code, messageAr: ARABIC_AUTH_ERRORS[code] };
  }
  return {
    code: 'UNKNOWN_ERROR',
    messageAr: ARABIC_AUTH_ERRORS.UNKNOWN_ERROR,
  };
}

export function extractTelegramErrorCode(error: unknown): string {
  if (typeof error === 'string') {
    return error.trim().toUpperCase();
  }
  if (error && typeof error === 'object') {
    const rec = error as { text?: unknown; code?: unknown; message?: unknown; name?: unknown };
    if (typeof rec.text === 'string' && rec.text.trim().length > 0) {
      return rec.text.trim().toUpperCase();
    }
    if (typeof rec.name === 'string' && rec.name === 'SessionPasswordNeededError') {
      return 'SESSION_PASSWORD_NEEDED';
    }
    if (typeof rec.message === 'string') {
      const msg = rec.message.trim();
      const upper = msg.toUpperCase();
      const rpcInline = /\b([A-Z][A-Z0-9_]{3,})\b/.exec(upper);
      if (rpcInline?.[1] && (rpcInline[1] in ARABIC_AUTH_ERRORS || rpcInline[1].startsWith('FLOOD_WAIT_'))) {
        return rpcInline[1];
      }
      if (
        upper.includes('INDEXEDDB') ||
        upper.includes('IDBDATABASE') ||
        upper.includes('SECURITYERROR') ||
        upper.includes('WEBASSEMBLY') ||
        upper.includes('WASM') ||
        upper.includes('QUOTAEXCEEDED')
      ) {
        return 'LOCAL_STORAGE_ERROR';
      }
      if (
        upper.includes('WEBSOCKET') ||
        upper.includes('NETWORK') ||
        upper.includes('FAILED TO FETCH') ||
        upper.includes('TIMEOUT') ||
        upper.includes('TIMED OUT') ||
        upper.includes('CONNECTION CLOSED') ||
        upper.includes('CLOSEEVENT') ||
        upper.includes('ECONN') ||
        upper.includes('NOT CONNECTED')
      ) {
        return 'NETWORK_ERROR';
      }
    }
  }
  return 'UNKNOWN_ERROR';
}

export function isTelegramSessionExpiredError(error: unknown): boolean {
  const code = extractTelegramErrorCode(error);
  return SESSION_EXPIRED_CODES.has(code);
}

export function mapMtcuteErrorToArabic(error: unknown): {
  code: TelegramAuthErrorCode;
  messageAr: string;
  isSessionExpired: boolean;
} {
  const rawCode = extractTelegramErrorCode(error);
  const mapped = mapTelegramAuthErrorToArabic(rawCode);
  return {
    code: mapped.code,
    messageAr: mapped.messageAr,
    isSessionExpired: SESSION_EXPIRED_CODES.has(rawCode),
  };
}
