export const MTPROTO_SESSION_DB_NAME = 'minoamin_mtproto_session';

export interface AppRuntimeConfig {
  readonly botUsername: string | null;
  readonly expectedBotId: number | null;
  readonly telegramApiId: number | null;
  readonly hasApiHash: boolean;
  readonly isMtprotoConfigured: boolean;
}

export interface TelegramClientCredentials {
  readonly apiId: number;
  readonly apiHash: string;
}

function cleanBotUsername(raw: string | undefined): string | null {
  if (!raw) return null;
  const cleaned = raw.trim().replace(/^@+/, '');
  return cleaned.length > 0 ? cleaned : null;
}

export function loadRuntimeConfig(
  env: Record<string, string | undefined> = (import.meta.env ?? {}) as Record<string, string | undefined>,
): AppRuntimeConfig {
  const rawApiId = env['VITE_TELEGRAM_API_ID']?.trim() ?? '';
  const rawApiHash = env['VITE_TELEGRAM_API_HASH']?.trim() ?? '';
  const rawBotId = env['VITE_TELEGRAM_BOT_ID']?.trim() ?? '';
  const rawBotUsername = cleanBotUsername(env['VITE_TELEGRAM_BOT_USERNAME']);

  const parsedApiId = /^\d+$/.test(rawApiId) ? Number(rawApiId) : null;
  const parsedBotId = /^\d+$/.test(rawBotId) ? Number(rawBotId) : null;
  const validApiId =
    parsedApiId && Number.isSafeInteger(parsedApiId) && parsedApiId > 0 ? parsedApiId : null;
  const validBotId =
    parsedBotId && Number.isSafeInteger(parsedBotId) && parsedBotId > 0 ? parsedBotId : null;
  const hasApiHash = rawApiHash.length > 0;

  return {
    botUsername: rawBotUsername,
    expectedBotId: validBotId,
    telegramApiId: validApiId,
    hasApiHash,
    isMtprotoConfigured: validApiId !== null && hasApiHash,
  };
}

export function readTelegramClientCredentials(
  env: Record<string, string | undefined> = (import.meta.env ?? {}) as Record<string, string | undefined>,
): TelegramClientCredentials | null {
  const runtime = loadRuntimeConfig(env);
  const rawApiHash = env['VITE_TELEGRAM_API_HASH']?.trim() ?? '';
  if (runtime.telegramApiId === null || rawApiHash.length === 0) {
    return null;
  }
  return {
    apiId: runtime.telegramApiId,
    apiHash: rawApiHash,
  };
}
