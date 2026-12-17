import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import {
  BotChatManager,
  type ActiveReplyKeyboard,
} from '../domain/botChatManager';
import { BrowserWebLockProvider } from '../domain/deduplication';
import { OperationManager, type BalanceInquiryResult } from '../domain/operationManager';
import type {
  BotChatMessage,
  ChatSyncState,
  FinancialOperation,
} from '../domain/types';
import { useTheme } from '../hooks/useTheme';
import { MinoAminProtocolAdapter } from '../protocol/minoAminAdapter';
import {
  DEFAULT_PREFERENCES,
  InMemoryOperationStore,
  IndexedDbOperationStore,
  type AppPreferences,
  type OperationStore,
  type TelegramAccountProfile,
  type ThemePreference,
} from '../storage/indexedDb';
import { SafeLogger } from '../storage/logger';
import type {
  AuthState,
  BotTransport,
  ConnectionStatus,
  LogoutResult,
  TransportHealthInfo,
  UserProfile,
} from '../transport/BotTransport';
import { FakeTransport } from '../transport/FakeTransport';
import {
  MtprotoTransport,
  deleteIndexedDbDatabase,
} from '../transport/MtprotoTransport';
import {
  buildStorageDbNameForAccount,
  generateNewAccountId,
  normalizePreferencesWithAccounts,
  parsePositiveIntId,
  resolveEffectiveAccountRuntime,
  sanitizeBotUsername,
  type AddAccountInput,
  type EffectiveAccountRuntime,
  type GlobalTelegramSettingsInput,
  type UpdateAccountInput,
} from '../utils/accounts';
import {
  loadRuntimeConfig,
  readTelegramClientCredentials,
  type AppRuntimeConfig,
} from '../utils/config';
import type { AppRoute } from './routes';

interface RuntimeServices {
  readonly config: AppRuntimeConfig;
  readonly credentialsSource: EffectiveAccountRuntime['credentialsSource'];
  readonly store: OperationStore;
  readonly logger: SafeLogger;
  readonly transport: BotTransport;
  readonly chatManager: BotChatManager;
  readonly manager: OperationManager;
  readonly activeAccountId: string;
}

interface AppContextValue {
  readonly route: AppRoute;
  readonly setRoute: (route: AppRoute) => void;
  readonly runtimeConfig: AppRuntimeConfig;
  readonly credentialsSource: EffectiveAccountRuntime['credentialsSource'];
  readonly transport: BotTransport;
  readonly chatManager: BotChatManager;
  readonly manager: OperationManager;
  readonly logger: SafeLogger;
  readonly operations: readonly FinancialOperation[];
  readonly chatMessages: readonly BotChatMessage[];
  readonly activeReplyKeyboard: ActiveReplyKeyboard | null;
  readonly chatSyncState: ChatSyncState;
  readonly transportHealth: TransportHealthInfo;
  readonly connectionStatus: ConnectionStatus;
  readonly authState: AuthState;
  readonly isBrowserOnline: boolean;
  readonly isInitializing: boolean;
  readonly isSwitchingAccount: boolean;
  readonly showUnauthSettings: boolean;
  readonly setShowUnauthSettings: (show: boolean) => void;
  readonly preferences: AppPreferences;
  readonly accounts: readonly TelegramAccountProfile[];
  readonly activeAccount: TelegramAccountProfile;
  readonly theme: ThemePreference;
  readonly setTheme: (theme: ThemePreference) => Promise<void>;
  readonly acceptConsentAndContinue: () => Promise<void>;
  readonly trustResolvedBotId: (botId: number) => Promise<void>;
  readonly addTelegramAccount: (
    input: AddAccountInput,
    switchImmediately?: boolean,
  ) => Promise<TelegramAccountProfile>;
  readonly updateTelegramAccount: (
    accountId: string,
    input: UpdateAccountInput,
  ) => Promise<void>;
  readonly switchTelegramAccount: (accountId: string) => Promise<void>;
  readonly deleteTelegramAccount: (accountId: string) => Promise<void>;
  readonly saveGlobalTelegramSettings: (
    input: GlobalTelegramSettingsInput,
  ) => Promise<void>;
  readonly performLogout: () => Promise<LogoutResult>;
  readonly lastLogoutResult: LogoutResult | null;
  readonly clearLastLogoutResult: () => void;
  readonly balanceResult: BalanceInquiryResult | null;
  readonly isFetchingBalance: boolean;
  readonly refreshBalance: () => Promise<void>;
  readonly syncBotUpdatesAndHistory: () => Promise<void>;
}

const AppContext = createContext<AppContextValue | null>(null);

function createStore(): OperationStore {
  if (typeof indexedDB !== 'undefined') {
    return new IndexedDbOperationStore();
  }
  return new InMemoryOperationStore();
}

function getEnvFlags() {
  const envRecord = (import.meta.env ?? {}) as Record<string, string | undefined>;
  const envConfig = loadRuntimeConfig(envRecord);
  const envCredentials = readTelegramClientCredentials(envRecord);
  const hasExplicitEnvBotId = (envRecord['VITE_TELEGRAM_BOT_ID']?.trim() ?? '').length > 0;
  const searchParams =
    typeof window !== 'undefined' ? new URLSearchParams(window.location.search) : null;
  const isAutostart = searchParams?.get('autostart') === '1';
  const forceSim = searchParams?.get('sim') === '1' || isAutostart;

  return { envConfig, envCredentials, hasExplicitEnvBotId, isAutostart, forceSim };
}

function createRuntimeForAccount(params: {
  readonly store: OperationStore;
  readonly logger: SafeLogger;
  readonly preferences: AppPreferences;
  readonly activeAccount: TelegramAccountProfile;
}): RuntimeServices {
  const { store, logger, preferences, activeAccount } = params;
  const { envConfig, envCredentials, hasExplicitEnvBotId, isAutostart, forceSim } =
    getEnvFlags();

  const effective = resolveEffectiveAccountRuntime({
    preferences,
    activeAccount,
    envConfig,
    envCredentials,
    hasExplicitEnvBotId,
  });

  const config: AppRuntimeConfig = {
    botUsername: effective.botUsername,
    expectedBotId: effective.expectedBotId,
    telegramApiId: effective.telegramApiId,
    hasApiHash: effective.hasApiHash,
    isMtprotoConfigured: effective.isMtprotoConfigured,
  };

  const simInitialUser: UserProfile | null = isAutostart
    ? { id: 100001, displayName: 'مستخدم تجريبي', username: 'demo_user' }
    : null;

  const transport: BotTransport =
    effective.credentials && !forceSim
      ? new MtprotoTransport({
          apiId: effective.credentials.apiId,
          apiHash: effective.credentials.apiHash,
          expectedBotId: config.expectedBotId,
          botUsername: config.botUsername,
          storageDbName: activeAccount.storageDbName,
        })
      : new FakeTransport({
          expectedBotId: config.expectedBotId,
          botUsername: config.botUsername,
          initialUser: simInitialUser,
          initialConnectionStatus: isAutostart ? 'connected' : 'disconnected',
          replyDelayMs: 220,
        });

  const protocol = new MinoAminProtocolAdapter();
  const chatManager = new BotChatManager({
    transport,
    protocol,
    store,
    logger,
    accountId: activeAccount.id,
  });

  const manager = new OperationManager({
    transport,
    protocol,
    store,
    lockProvider: new BrowserWebLockProvider(),
    logger,
    chatManager,
    awaitingTimeoutMs: 25_000,
  });

  return {
    config,
    credentialsSource: effective.credentialsSource,
    store,
    logger,
    transport,
    chatManager,
    manager,
    activeAccountId: activeAccount.id,
  };
}

const DEFAULT_SYNC_STATE: ChatSyncState = {
  isSyncing: false,
  isPollingActive: false,
  unreadCount: 0,
};

const DEFAULT_HEALTH_INFO: TransportHealthInfo = {
  connectionStatus: 'disconnected',
  updatesReadiness: 'idle',
  isUpdatesActive: false,
  isBotVerified: false,
};

export function AppProvider({ children }: { readonly children: ReactNode }) {
  const [route, setRoute] = useState<AppRoute>('dashboard');
  const [services, setServices] = useState<RuntimeServices | null>(null);
  const [isInitializing, setIsInitializing] = useState(true);
  const [isSwitchingAccount, setIsSwitchingAccount] = useState(false);
  const [showUnauthSettings, setShowUnauthSettings] = useState(false);
  const [preferences, setPreferences] = useState<AppPreferences>(DEFAULT_PREFERENCES);
  const [operations, setOperations] = useState<readonly FinancialOperation[]>([]);
  const [chatMessages, setChatMessages] = useState<readonly BotChatMessage[]>([]);
  const [activeReplyKeyboard, setActiveReplyKeyboard] =
    useState<ActiveReplyKeyboard | null>(null);
  const [chatSyncState, setChatSyncState] = useState<ChatSyncState>(DEFAULT_SYNC_STATE);
  const [transportHealth, setTransportHealth] =
    useState<TransportHealthInfo>(DEFAULT_HEALTH_INFO);
  const [lastLogoutResult, setLastLogoutResult] = useState<LogoutResult | null>(null);
  const [balanceResult, setBalanceResult] = useState<BalanceInquiryResult | null>(null);
  const [isFetchingBalance, setIsFetchingBalance] = useState(false);
  const [isBrowserOnline, setIsBrowserOnline] = useState<boolean>(
    typeof navigator !== 'undefined' ? navigator.onLine : true,
  );
  const [connectionStatus, setConnectionStatus] = useState<ConnectionStatus>('disconnected');
  const [authState, setAuthState] = useState<AuthState>({ kind: 'awaiting_consent' });

  const storeRef = useRef<OperationStore | null>(null);
  const loggerRef = useRef<SafeLogger | null>(null);
  const runtimeRef = useRef<RuntimeServices | null>(null);
  const preferencesRef = useRef<AppPreferences>(DEFAULT_PREFERENCES);
  const cleanupListenersRef = useRef<(() => void) | null>(null);
  const mountedRef = useRef(true);

  const syncAuthenticatedUserToAccount = useCallback(
    async (user: UserProfile, accountId: string) => {
      const store = storeRef.current;
      if (!store) return;

      const currentPrefs = preferencesRef.current;
      const normalized = normalizePreferencesWithAccounts(currentPrefs);
      const target = normalized.accounts.find((acc) => acc.id === accountId);
      if (!target) return;

      if (
        target.telegramUserId === user.id &&
        target.displayName === user.displayName &&
        target.username === user.username
      ) {
        return;
      }

      const now = Date.now();
      const updatedAccounts = normalized.accounts.map((acc) =>
        acc.id === accountId
          ? {
              ...acc,
              telegramUserId: user.id,
              displayName: user.displayName,
              username: user.username,
              lastUsedAt: now,
            }
          : acc,
      );

      const updatedPrefs: AppPreferences = {
        ...normalized.preferences,
        accounts: updatedAccounts,
      };
      preferencesRef.current = updatedPrefs;
      if (mountedRef.current) {
        setPreferences(updatedPrefs);
      }
      await store.savePreferences(updatedPrefs);
    },
    [],
  );

  const activateAccountRuntime = useCallback(
    async (nextPrefsInput: AppPreferences, options?: { readonly closeUnauthSettings?: boolean }) => {
      const store = storeRef.current ?? createStore();
      const logger = loggerRef.current ?? new SafeLogger(120);
      storeRef.current = store;
      loggerRef.current = logger;

      cleanupListenersRef.current?.();
      cleanupListenersRef.current = null;

      if (runtimeRef.current) {
        runtimeRef.current.manager.dispose();
        runtimeRef.current.chatManager.dispose();
        runtimeRef.current.transport.dispose();
        runtimeRef.current = null;
      }

      const normalized = normalizePreferencesWithAccounts(nextPrefsInput);
      preferencesRef.current = normalized.preferences;
      if (mountedRef.current) {
        setPreferences(normalized.preferences);
        setBalanceResult(null);
        setChatMessages([]);
        setActiveReplyKeyboard(null);
        setChatSyncState(DEFAULT_SYNC_STATE);
      }

      const runtime = createRuntimeForAccount({
        store,
        logger,
        preferences: normalized.preferences,
        activeAccount: normalized.activeAccount,
      });
      runtimeRef.current = runtime;

      if (mountedRef.current) {
        setServices(runtime);
        setConnectionStatus(runtime.transport.getConnectionStatus());
        setTransportHealth(
          runtime.transport.getHealthInfo?.() ?? {
            ...DEFAULT_HEALTH_INFO,
            connectionStatus: runtime.transport.getConnectionStatus(),
          },
        );
        setAuthState(runtime.transport.getAuthState());
      }

      const unsubChat = runtime.chatManager.subscribe((snap) => {
        if (mountedRef.current && runtimeRef.current === runtime) {
          setChatMessages(snap.messages);
          setActiveReplyKeyboard(snap.activeReplyKeyboard);
          setChatSyncState(snap.syncState);
        }
      });
      const unsubOps = runtime.manager.subscribe((ops) => {
        if (mountedRef.current && runtimeRef.current === runtime) {
          setOperations(ops);
        }
      });
      const unsubConn = runtime.transport.subscribeConnection((status) => {
        if (mountedRef.current && runtimeRef.current === runtime) {
          setConnectionStatus(status);
        }
      });
      const unsubHealth = runtime.transport.subscribeHealth
        ? runtime.transport.subscribeHealth((info) => {
            if (mountedRef.current && runtimeRef.current === runtime) {
              setTransportHealth(info);
            }
          })
        : () => undefined;
      const unsubAuth = runtime.transport.subscribeAuthState((state) => {
        if (!mountedRef.current || runtimeRef.current !== runtime) return;
        setAuthState(state);
        if (state.kind === 'authenticated') {
          void syncAuthenticatedUserToAccount(state.user, runtime.activeAccountId);
          setShowUnauthSettings(false);
        }
      });

      cleanupListenersRef.current = () => {
        unsubChat();
        unsubOps();
        unsubConn();
        unsubHealth();
        unsubAuth();
      };

      if (
        normalized.preferences.consentAccepted &&
        runtime.transport.getAuthState().kind === 'awaiting_consent'
      ) {
        runtime.transport.acceptConsent();
      }

      try {
        await runtime.transport.initialize?.();
        await runtime.chatManager.initialize();
        const loadedOps = await runtime.manager.initialize();
        if (!mountedRef.current || runtimeRef.current !== runtime) return;

        setOperations(loadedOps);
        setChatMessages(runtime.chatManager.getMessages());
        setActiveReplyKeyboard(runtime.chatManager.getActiveReplyKeyboard());
        setChatSyncState(runtime.chatManager.getSyncState());
        const currentAuth = runtime.transport.getAuthState();
        setConnectionStatus(runtime.transport.getConnectionStatus());
        if (runtime.transport.getHealthInfo) {
          setTransportHealth(runtime.transport.getHealthInfo());
        }
        setAuthState(currentAuth);

        if (
          normalized.preferences.consentAccepted &&
          currentAuth.kind === 'awaiting_consent'
        ) {
          runtime.transport.acceptConsent();
        }

        if (currentAuth.kind === 'authenticated') {
          await syncAuthenticatedUserToAccount(currentAuth.user, runtime.activeAccountId);
          if (options?.closeUnauthSettings) {
            setShowUnauthSettings(false);
          }
        } else if (options?.closeUnauthSettings) {
          setShowUnauthSettings(false);
        }
      } catch {
        logger.error('AppProvider', 'Failed to initialize local state or transport');
      }
    },
    [syncAuthenticatedUserToAccount],
  );

  useEffect(() => {
    mountedRef.current = true;
    const store = createStore();
    const logger = new SafeLogger(120);
    storeRef.current = store;
    loggerRef.current = logger;

    const boot = async () => {
      try {
        const loadedPrefs = await store.loadPreferences();
        const normalized = normalizePreferencesWithAccounts(loadedPrefs);
        if (!loadedPrefs.accounts || loadedPrefs.accounts.length === 0) {
          await store.savePreferences(normalized.preferences);
        }
        if (!mountedRef.current) return;
        await activateAccountRuntime(normalized.preferences);
      } catch {
        logger.error('AppProvider', 'Failed to load preferences during boot');
      } finally {
        if (mountedRef.current) {
          setIsInitializing(false);
        }
      }
    };

    void boot();

    return () => {
      mountedRef.current = false;
      cleanupListenersRef.current?.();
      cleanupListenersRef.current = null;
      if (runtimeRef.current) {
        runtimeRef.current.manager.dispose();
        runtimeRef.current.chatManager.dispose();
        runtimeRef.current.transport.dispose();
        runtimeRef.current = null;
      }
    };
  }, [activateAccountRuntime]);

  useEffect(() => {
    if (typeof window === 'undefined' || !services) return;
    const handleOnline = () => {
      setIsBrowserOnline(true);
      if (services.transport instanceof FakeTransport && services.transport.getCurrentUser()) {
        services.transport.simulateConnectionStatus('connected');
      }
    };
    const handleOffline = () => {
      setIsBrowserOnline(false);
      if (services.transport instanceof FakeTransport) {
        services.transport.simulateConnectionStatus('offline');
      }
    };
    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, [services]);

  const handlePersistTheme = useCallback(async (nextTheme: ThemePreference) => {
    const store = storeRef.current;
    const updated: AppPreferences = { ...preferencesRef.current, theme: nextTheme };
    preferencesRef.current = updated;
    setPreferences(updated);
    if (store) {
      await store.savePreferences(updated);
    }
  }, []);

  const { theme, setTheme } = useTheme(preferences.theme, handlePersistTheme);

  const acceptConsentAndContinue = useCallback(async () => {
    const runtime = runtimeRef.current;
    const store = storeRef.current;
    if (!runtime) return;
    const updated: AppPreferences = {
      ...preferencesRef.current,
      consentAccepted: true,
    };
    preferencesRef.current = updated;
    setPreferences(updated);
    if (store) {
      await store.savePreferences(updated);
    }
    runtime.transport.acceptConsent();
  }, []);

  const trustResolvedBotId = useCallback(async (botId: number) => {
    const runtime = runtimeRef.current;
    const store = storeRef.current;
    if (!runtime?.transport.trustResolvedBotId) return;

    await runtime.transport.trustResolvedBotId(botId);
    if (runtime.transport.getAuthState().kind === 'authenticated') {
      const normalized = normalizePreferencesWithAccounts(preferencesRef.current);
      const updatedAccounts = normalized.accounts.map((acc) =>
        acc.id === normalized.activeAccount.id ? { ...acc, expectedBotId: botId } : acc,
      );
      const updated: AppPreferences = {
        ...normalized.preferences,
        trustedBotId: botId,
        accounts: updatedAccounts,
      };
      preferencesRef.current = updated;
      setPreferences(updated);
      if (store) {
        await store.savePreferences(updated);
      }
    }
  }, []);

  const addTelegramAccount = useCallback(
    async (
      input: AddAccountInput,
      switchImmediately = true,
    ): Promise<TelegramAccountProfile> => {
      const store = storeRef.current;
      const normalized = normalizePreferencesWithAccounts(preferencesRef.current);
      const now = Date.now();
      const accountId = generateNewAccountId(now);
      const cleanLabel = input.label.trim() || `حساب ${normalized.accounts.length + 1}`;
      const newAccount: TelegramAccountProfile = {
        id: accountId,
        label: cleanLabel,
        storageDbName: buildStorageDbNameForAccount(accountId),
        apiId: parsePositiveIntId(input.apiId),
        apiHash: input.apiHash?.trim() ? input.apiHash.trim() : undefined,
        botUsername: sanitizeBotUsername(input.botUsername),
        expectedBotId: parsePositiveIntId(input.expectedBotId),
        createdAt: now,
        lastUsedAt: now,
      };

      const nextPrefs: AppPreferences = {
        ...normalized.preferences,
        accounts: [...normalized.accounts, newAccount],
        activeAccountId: switchImmediately
          ? newAccount.id
          : normalized.activeAccount.id,
      };
      preferencesRef.current = nextPrefs;
      setPreferences(nextPrefs);
      if (store) {
        await store.savePreferences(nextPrefs);
      }

      if (switchImmediately) {
        setIsSwitchingAccount(true);
        try {
          setRoute('dashboard');
          await activateAccountRuntime(nextPrefs, { closeUnauthSettings: true });
        } finally {
          if (mountedRef.current) {
            setIsSwitchingAccount(false);
          }
        }
      }

      return newAccount;
    },
    [activateAccountRuntime],
  );

  const updateTelegramAccount = useCallback(
    async (accountId: string, input: UpdateAccountInput): Promise<void> => {
      const store = storeRef.current;
      const normalized = normalizePreferencesWithAccounts(preferencesRef.current);
      const target = normalized.accounts.find((acc) => acc.id === accountId);
      if (!target) return;

      const trimmedApiHash = input.apiHash?.trim() ?? '';
      const parsedApiId = parsePositiveIntId(input.apiId);

      const updatedAccount: TelegramAccountProfile = {
        ...target,
        label: input.label.trim() || target.label,
        apiId: input.clearApiCredentials ? undefined : parsedApiId ?? target.apiId,
        apiHash: input.clearApiCredentials
          ? undefined
          : trimmedApiHash.length > 0
            ? trimmedApiHash
            : target.apiHash,
        botUsername: sanitizeBotUsername(input.botUsername),
        expectedBotId: parsePositiveIntId(input.expectedBotId),
      };

      const updatedAccounts = normalized.accounts.map((acc) =>
        acc.id === accountId ? updatedAccount : acc,
      );
      const nextPrefs: AppPreferences = {
        ...normalized.preferences,
        accounts: updatedAccounts,
      };

      preferencesRef.current = nextPrefs;
      setPreferences(nextPrefs);
      if (store) {
        await store.savePreferences(nextPrefs);
      }

      if (accountId === normalized.activeAccount.id) {
        setIsSwitchingAccount(true);
        try {
          await activateAccountRuntime(nextPrefs);
        } finally {
          if (mountedRef.current) {
            setIsSwitchingAccount(false);
          }
        }
      }
    },
    [activateAccountRuntime],
  );

  const switchTelegramAccount = useCallback(
    async (accountId: string): Promise<void> => {
      const store = storeRef.current;
      const normalized = normalizePreferencesWithAccounts(preferencesRef.current);
      if (normalized.activeAccount.id === accountId) return;
      const target = normalized.accounts.find((acc) => acc.id === accountId);
      if (!target) return;

      const now = Date.now();
      const updatedAccounts = normalized.accounts.map((acc) =>
        acc.id === accountId ? { ...acc, lastUsedAt: now } : acc,
      );
      const nextPrefs: AppPreferences = {
        ...normalized.preferences,
        accounts: updatedAccounts,
        activeAccountId: accountId,
      };

      preferencesRef.current = nextPrefs;
      setPreferences(nextPrefs);
      if (store) {
        await store.savePreferences(nextPrefs);
      }

      setIsSwitchingAccount(true);
      try {
        setLastLogoutResult(null);
        await activateAccountRuntime(nextPrefs, { closeUnauthSettings: true });
      } finally {
        if (mountedRef.current) {
          setIsSwitchingAccount(false);
        }
      }
    },
    [activateAccountRuntime],
  );

  const deleteTelegramAccount = useCallback(
    async (accountId: string): Promise<void> => {
      const store = storeRef.current;
      const runtime = runtimeRef.current;
      const normalized = normalizePreferencesWithAccounts(preferencesRef.current);
      const target = normalized.accounts.find((acc) => acc.id === accountId);
      if (!target) return;

      const isRemovingActive = normalized.activeAccount.id === accountId;
      if (isRemovingActive && runtime) {
        await runtime.transport.logout().catch(() => undefined);
      }

      await deleteIndexedDbDatabase(target.storageDbName);

      const remaining = normalized.accounts.filter((acc) => acc.id !== accountId);
      const nextRawPrefs: AppPreferences = {
        ...normalized.preferences,
        accounts: remaining.length > 0 ? remaining : undefined,
        activeAccountId:
          remaining.length > 0
            ? isRemovingActive
              ? remaining[0]!.id
              : normalized.activeAccount.id
            : undefined,
      };

      const reNormalized = normalizePreferencesWithAccounts(nextRawPrefs);
      preferencesRef.current = reNormalized.preferences;
      setPreferences(reNormalized.preferences);
      if (store) {
        await store.savePreferences(reNormalized.preferences);
      }

      if (isRemovingActive) {
        setIsSwitchingAccount(true);
        try {
          await activateAccountRuntime(reNormalized.preferences, {
            closeUnauthSettings: true,
          });
        } finally {
          if (mountedRef.current) {
            setIsSwitchingAccount(false);
          }
        }
      }
    },
    [activateAccountRuntime],
  );

  const saveGlobalTelegramSettings = useCallback(
    async (input: GlobalTelegramSettingsInput): Promise<void> => {
      const store = storeRef.current;
      const normalized = normalizePreferencesWithAccounts(preferencesRef.current);
      const trimmedHash = input.apiHash?.trim() ?? '';
      const parsedApiId = parsePositiveIntId(input.apiId);

      const nextPrefs: AppPreferences = {
        ...normalized.preferences,
        defaultApiId: input.clearApiCredentials
          ? undefined
          : parsedApiId ?? normalized.preferences.defaultApiId,
        defaultApiHash: input.clearApiCredentials
          ? undefined
          : trimmedHash.length > 0
            ? trimmedHash
            : normalized.preferences.defaultApiHash,
        defaultBotUsername: sanitizeBotUsername(input.botUsername),
        defaultExpectedBotId: parsePositiveIntId(input.expectedBotId),
      };

      preferencesRef.current = nextPrefs;
      setPreferences(nextPrefs);
      if (store) {
        await store.savePreferences(nextPrefs);
      }

      setIsSwitchingAccount(true);
      try {
        await activateAccountRuntime(nextPrefs);
      } finally {
        if (mountedRef.current) {
          setIsSwitchingAccount(false);
        }
      }
    },
    [activateAccountRuntime],
  );

  const performLogout = useCallback(async (): Promise<LogoutResult> => {
    const runtime = runtimeRef.current;
    const store = storeRef.current;
    if (!runtime) {
      return {
        localCleared: false,
        remoteRevoked: false,
        requiresManualRevoke: true,
        messageAr: 'التطبيق قيد التهيئة.',
      };
    }

    const result = await runtime.transport.logout();
    if (result.localCleared) {
      await runtime.store.clearOperations();
      await runtime.chatManager.clearLocalHistory();
      const normalized = normalizePreferencesWithAccounts(preferencesRef.current);
      const clearedAccounts = normalized.accounts.map((acc) =>
        acc.id === normalized.activeAccount.id
          ? {
              ...acc,
              telegramUserId: undefined,
              displayName: undefined,
              username: undefined,
            }
          : acc,
      );
      const preservedPrefs: AppPreferences = {
        ...normalized.preferences,
        trustedBotId: undefined,
        accounts: clearedAccounts,
      };
      preferencesRef.current = preservedPrefs;
      setPreferences(preservedPrefs);
      if (store) {
        await store.savePreferences(preservedPrefs);
      }
      setOperations([]);
      setChatMessages([]);
      setActiveReplyKeyboard(null);
      setChatSyncState(DEFAULT_SYNC_STATE);
    }
    setBalanceResult(null);
    setLastLogoutResult(result);
    setShowUnauthSettings(false);
    setRoute('dashboard');
    return result;
  }, []);

  const refreshBalance = useCallback(async () => {
    const runtime = runtimeRef.current;
    if (!runtime || isFetchingBalance) return;
    setIsFetchingBalance(true);
    try {
      const res = await runtime.manager.requestBalance();
      setBalanceResult(res);
    } finally {
      setIsFetchingBalance(false);
    }
  }, [isFetchingBalance]);

  const syncBotUpdatesAndHistory = useCallback(async () => {
    const runtime = runtimeRef.current;
    if (!runtime) return;
    if (runtime.transport.getConnectionStatus() !== 'connected') {
      await runtime.transport.reconnectAndSync?.();
    } else {
      await runtime.transport.syncUpdates?.();
    }
    await runtime.chatManager.syncHistory({
      reason: 'manual',
      limit: 60,
      force: true,
    });
    await runtime.manager.reconcileWithBotHistory();
  }, []);

  const clearLastLogoutResult = useCallback(() => {
    setLastLogoutResult(null);
  }, []);

  if (!services) {
    return (
      <main className="min-h-screen bg-slate-50 dark:bg-slate-950 flex items-center justify-center p-4">
        <p className="text-sm text-slate-600 dark:text-slate-300">جارٍ تهيئة التطبيق...</p>
      </main>
    );
  }

  const normalizedAccountsState = normalizePreferencesWithAccounts(preferences);
  const effectiveConnectionStatus: ConnectionStatus = !isBrowserOnline
    ? 'offline'
    : connectionStatus;

  const value: AppContextValue = {
    route,
    setRoute,
    runtimeConfig: services.config,
    credentialsSource: services.credentialsSource,
    transport: services.transport,
    chatManager: services.chatManager,
    manager: services.manager,
    logger: services.logger,
    operations,
    chatMessages,
    activeReplyKeyboard,
    chatSyncState,
    transportHealth,
    connectionStatus: effectiveConnectionStatus,
    authState,
    isBrowserOnline,
    isInitializing,
    isSwitchingAccount,
    showUnauthSettings,
    setShowUnauthSettings,
    preferences: normalizedAccountsState.preferences,
    accounts: normalizedAccountsState.accounts,
    activeAccount: normalizedAccountsState.activeAccount,
    theme,
    setTheme,
    acceptConsentAndContinue,
    trustResolvedBotId,
    addTelegramAccount,
    updateTelegramAccount,
    switchTelegramAccount,
    deleteTelegramAccount,
    saveGlobalTelegramSettings,
    performLogout,
    lastLogoutResult,
    clearLastLogoutResult,
    balanceResult,
    isFetchingBalance,
    refreshBalance,
    syncBotUpdatesAndHistory,
  };

  return <AppContext.Provider value={value}>{children}</AppContext.Provider>;
}

export function useAppContext(): AppContextValue {
  const ctx = useContext(AppContext);
  if (!ctx) {
    throw new Error('useAppContext must be used inside AppProvider');
  }
  return ctx;
}
