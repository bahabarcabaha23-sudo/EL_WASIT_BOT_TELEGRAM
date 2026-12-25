import { describe, expect, it } from 'vitest';
import { DEFAULT_PREFERENCES, type AppPreferences } from '../storage/indexedDb';
import {
  DEFAULT_PRIMARY_ACCOUNT_ID,
  buildStorageDbNameForAccount,
  normalizePreferencesWithAccounts,
  resolveEffectiveAccountRuntime,
} from '../utils/accounts';
import {
  MTPROTO_SESSION_DB_NAME,
  loadRuntimeConfig,
} from '../utils/config';

describe('Telegram multi-account normalization and config resolution', () => {
  it('initializes a primary default account preserving legacy MTPROTO_SESSION_DB_NAME', () => {
    const res = normalizePreferencesWithAccounts(DEFAULT_PREFERENCES, 1000);
    expect(res.accounts).toHaveLength(1);
    expect(res.activeAccount.id).toBe(DEFAULT_PRIMARY_ACCOUNT_ID);
    expect(res.activeAccount.storageDbName).toBe(MTPROTO_SESSION_DB_NAME);
    expect(buildStorageDbNameForAccount('acc_123')).toBe('minoamin_mtproto_session_acc_123');
  });

  it('resolves credentials and bot settings in account -> saved -> env priority order', () => {
    const envConfig = loadRuntimeConfig({
      VITE_TELEGRAM_API_ID: '11111',
      VITE_TELEGRAM_API_HASH: 'env-hash',
      VITE_TELEGRAM_BOT_ID: '22222',
    });

    const prefs: AppPreferences = {
      theme: 'system',
      consentAccepted: true,
      defaultApiId: 33333,
      defaultApiHash: 'saved-hash',
      defaultBotUsername: 'SavedBot',
      defaultExpectedBotId: 44444,
      accounts: [
        {
          id: 'default',
          label: 'أساسي',
          storageDbName: MTPROTO_SESSION_DB_NAME,
          createdAt: 1,
          lastUsedAt: 1,
        },
        {
          id: 'acc_work',
          label: 'العمل',
          storageDbName: 'minoamin_mtproto_session_acc_work',
          apiId: 55555,
          apiHash: 'account-hash',
          botUsername: 'CustomBot',
          expectedBotId: 66666,
          createdAt: 2,
          lastUsedAt: 2,
        },
      ],
      activeAccountId: 'acc_work',
    };

    const normWork = normalizePreferencesWithAccounts(prefs);
    const workRuntime = resolveEffectiveAccountRuntime({
      preferences: normWork.preferences,
      activeAccount: normWork.activeAccount,
      envConfig,
      envCredentials: { apiId: 11111, apiHash: 'env-hash' },
      hasExplicitEnvBotId: true,
    });
    expect(workRuntime.credentials).toEqual({ apiId: 55555, apiHash: 'account-hash' });
    expect(workRuntime.credentialsSource).toBe('account');
    expect(workRuntime.botUsername).toBe('CustomBot');
    expect(workRuntime.expectedBotId).toBe(66666);

    const normDefault = normalizePreferencesWithAccounts({
      ...prefs,
      activeAccountId: 'default',
    });
    const defaultRuntime = resolveEffectiveAccountRuntime({
      preferences: normDefault.preferences,
      activeAccount: normDefault.activeAccount,
      envConfig,
      envCredentials: { apiId: 11111, apiHash: 'env-hash' },
      hasExplicitEnvBotId: true,
    });
    expect(defaultRuntime.credentials).toEqual({ apiId: 33333, apiHash: 'saved-hash' });
    expect(defaultRuntime.credentialsSource).toBe('saved');
    expect(defaultRuntime.botUsername).toBe('SavedBot');
    expect(defaultRuntime.expectedBotId).toBe(44444);

    const fallbackRuntime = resolveEffectiveAccountRuntime({
      preferences: DEFAULT_PREFERENCES,
      activeAccount: normDefault.activeAccount,
      envConfig: loadRuntimeConfig({}),
      envCredentials: null,
      hasExplicitEnvBotId: false,
    });
    expect(fallbackRuntime.credentials).toBeNull();
    expect(fallbackRuntime.credentialsSource).toBe('none');
    expect(fallbackRuntime.botUsername).toBeNull();
    expect(fallbackRuntime.expectedBotId).toBeNull();
    expect(fallbackRuntime.selectedBot).toBeNull();
  });
});
