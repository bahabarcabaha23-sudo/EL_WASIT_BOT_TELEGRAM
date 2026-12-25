import type {
  AppPreferences,
  SelectedBotProfile,
  TelegramAccountProfile,
} from '../storage/indexedDb';
import {
  MTPROTO_SESSION_DB_NAME,
  type AppRuntimeConfig,
  type TelegramClientCredentials,
} from './config';

export const DEFAULT_PRIMARY_ACCOUNT_ID = 'default';

export interface EffectiveAccountRuntime {
  readonly botUsername: string | null;
  readonly expectedBotId: number | null;
  readonly selectedBot: SelectedBotProfile | null;
  readonly telegramApiId: number | null;
  readonly hasApiHash: boolean;
  readonly isMtprotoConfigured: boolean;
  readonly credentials: TelegramClientCredentials | null;
  readonly credentialsSource: 'account' | 'saved' | 'env' | 'none';
}

export interface AddAccountInput {
  readonly label: string;
  readonly apiId?: number;
  readonly apiHash?: string;
  readonly botUsername?: string;
  readonly expectedBotId?: number;
}

export interface UpdateAccountInput {
  readonly label: string;
  readonly apiId?: number;
  readonly apiHash?: string;
  readonly clearApiCredentials?: boolean;
  readonly botUsername?: string;
  readonly expectedBotId?: number;
}

export interface GlobalTelegramSettingsInput {
  readonly apiId?: number;
  readonly apiHash?: string;
  readonly clearApiCredentials?: boolean;
  readonly botUsername?: string;
  readonly expectedBotId?: number;
}

export function sanitizeBotUsername(raw: string | undefined | null): string | undefined {
  if (!raw) return undefined;
  const cleaned = raw.trim().replace(/^@+/, '');
  return cleaned.length > 0 ? cleaned : undefined;
}

export function parsePositiveIntId(raw: string | number | undefined | null): number | undefined {
  if (raw === undefined || raw === null) return undefined;
  if (typeof raw === 'number') {
    return Number.isSafeInteger(raw) && raw > 0 ? raw : undefined;
  }
  const trimmed = raw.trim();
  if (!/^\d+$/.test(trimmed)) return undefined;
  const num = Number(trimmed);
  return Number.isSafeInteger(num) && num > 0 ? num : undefined;
}

export function normalizePreferencesWithAccounts(
  prefs: AppPreferences,
  now = Date.now(),
): {
  readonly preferences: AppPreferences;
  readonly accounts: readonly TelegramAccountProfile[];
  readonly activeAccount: TelegramAccountProfile;
} {
  const existing = prefs.accounts ?? [];
  let accounts: TelegramAccountProfile[];

  if (existing.length === 0) {
    accounts = [
      {
        id: DEFAULT_PRIMARY_ACCOUNT_ID,
        label: 'الحساب الأساسي',
        storageDbName: MTPROTO_SESSION_DB_NAME,
        expectedBotId: prefs.trustedBotId,
        createdAt: now,
        lastUsedAt: now,
      },
    ];
  } else {
    accounts = [...existing];
  }

  const activeFound =
    accounts.find((acc) => acc.id === prefs.activeAccountId) ?? accounts[0]!;

  const normalizedPrefs: AppPreferences = {
    ...prefs,
    accounts,
    activeAccountId: activeFound.id,
  };

  return {
    preferences: normalizedPrefs,
    accounts,
    activeAccount: activeFound,
  };
}

export function generateNewAccountId(now = Date.now()): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `acc_${crypto.randomUUID().slice(0, 8)}`;
  }
  return `acc_${now.toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
}

export function buildStorageDbNameForAccount(accountId: string): string {
  if (accountId === DEFAULT_PRIMARY_ACCOUNT_ID) {
    return MTPROTO_SESSION_DB_NAME;
  }
  const safe = accountId.replace(/[^a-zA-Z0-9_-]/g, '_');
  return `${MTPROTO_SESSION_DB_NAME}_${safe}`;
}

export function buildChatScopeKey(accountId: string, botId: number | null): string {
  if (botId !== null && Number.isSafeInteger(botId) && botId > 0) {
    return `${accountId}::bot:${botId}`;
  }
  return `${accountId}::no-bot`;
}

export function resolveEffectiveAccountRuntime(params: {
  readonly preferences: AppPreferences;
  readonly activeAccount: TelegramAccountProfile;
  readonly envConfig: AppRuntimeConfig;
  readonly envCredentials: TelegramClientCredentials | null;
  readonly hasExplicitEnvBotId: boolean;
}): EffectiveAccountRuntime {
  const { preferences, activeAccount, envConfig, envCredentials, hasExplicitEnvBotId } = params;

  const accountApiId = parsePositiveIntId(activeAccount.apiId);
  const accountApiHash = activeAccount.apiHash?.trim() ?? '';
  const savedApiId = parsePositiveIntId(preferences.defaultApiId);
  const savedApiHash = preferences.defaultApiHash?.trim() ?? '';

  let credentials: TelegramClientCredentials | null = null;
  let credentialsSource: EffectiveAccountRuntime['credentialsSource'] = 'none';

  if (accountApiId && accountApiHash.length > 0) {
    credentials = { apiId: accountApiId, apiHash: accountApiHash };
    credentialsSource = 'account';
  } else if (savedApiId && savedApiHash.length > 0) {
    credentials = { apiId: savedApiId, apiHash: savedApiHash };
    credentialsSource = 'saved';
  } else if (envCredentials) {
    credentials = envCredentials;
    credentialsSource = 'env';
  }

  const selectedBot =
    activeAccount.selectedBot && activeAccount.selectedBot.isIdentityVerified
      ? activeAccount.selectedBot
      : null;

  const botUsername =
    sanitizeBotUsername(selectedBot?.username) ??
    sanitizeBotUsername(activeAccount.botUsername) ??
    sanitizeBotUsername(preferences.defaultBotUsername) ??
    sanitizeBotUsername(envConfig.botUsername) ??
    null;

  const expectedBotId =
    parsePositiveIntId(selectedBot?.id) ??
    parsePositiveIntId(activeAccount.expectedBotId) ??
    parsePositiveIntId(preferences.defaultExpectedBotId) ??
    (!hasExplicitEnvBotId ? parsePositiveIntId(preferences.trustedBotId) : undefined) ??
    parsePositiveIntId(envConfig.expectedBotId) ??
    null;

  return {
    botUsername,
    expectedBotId,
    selectedBot,
    telegramApiId: credentials?.apiId ?? null,
    hasApiHash: credentials !== null,
    isMtprotoConfigured: credentials !== null,
    credentials,
    credentialsSource,
  };
}
