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
  type BalanceInquiryResult,
} from '../domain/botChatManager';
import type { BotChatMessage, ChatSyncState } from '../domain/types';
import { useTheme } from '../hooks/useTheme';
import { MinoAminProtocolAdapter } from '../protocol/minoAminAdapter';
import {
  DEFAULT_PREFERENCES,
  InMemoryOperationStore,
  IndexedDbOperationStore,
  type AppPreferences,
  type OperationStore,
  type SelectedBotProfile,
  type StoredPendingFinancialOp,
  type StoredRecentFinancialCommand,
  type TelegramAccountProfile,
  type ThemePreference,
} from '../storage/indexedDb';
import { SafeLogger } from '../storage/logger';
import type {
  AuthState,
  BotDialogCandidate,
  BotSearchResult,
  BotSelectionResult,
  BotSelectionTarget,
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
  buildChatScopeKey,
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
  readonly activeAccountId: string;
}

interface AppContextValue {
  readonly route: AppRoute;
  readonly setRoute: (route: AppRoute) => void;
  readonly runtimeConfig: AppRuntimeConfig;
  readonly credentialsSource: EffectiveAccountRuntime['credentialsSource'];
  readonly transport: BotTransport;
  readonly chatManager: BotChatManager;
  readonly logger: SafeLogger;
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
  readonly selectedBot: SelectedBotProfile | null;
  readonly hasVerifiedBot: boolean;
  readonly dialogBots: readonly BotDialogCandidate[];
  readonly isLoadingDialogBots: boolean;
  readonly dialogBotsError: string | null;
  readonly refreshDialogBots: () => Promise<void>;
  readonly searchBots: (query: string) => Promise<BotSearchResult>;
  readonly resolveBotByUsername: (username: string) => Promise<BotSelectionResult>;
  readonly selectAndVerifyBot: (target: BotSelectionTarget) => Promise<BotSelectionResult>;
  readonly clearSelectedBot: () => Promise<void>;
  readonly pendingFinancialOps: readonly StoredPendingFinancialOp[];
  readonly recentFinancialCommands: readonly StoredRecentFinancialCommand[];
  readonly recordPendingFinancialOp: (
    op: Omit<StoredPendingFinancialOp, 'id' | 'createdAt'>,
  ) => Promise<StoredPendingFinancialOp>;
  readonly resolvePendingFinancialOp: (opId: string) => Promise<void>;
  readonly recordRecentFinancialCommand: (cmd: {
    readonly accountId: string;
    readonly botId: number;
    readonly key: string;
    readonly commandText: string;
  }) => Promise<void>;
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

  const isLiveMtproto = Boolean(effective.credentials && !forceSim);
  const effectiveSimBotId = effective.selectedBot?.id ?? (isAutostart ? effective.expectedBotId : null);
  const effectiveSimBotUsername =
    effective.selectedBot?.username ?? (isAutostart ? effective.botUsername : null);

  const config: AppRuntimeConfig = {
    botUsername: isLiveMtproto ? effective.botUsername : effectiveSimBotUsername,
    expectedBotId: isLiveMtproto ? effective.expectedBotId : effectiveSimBotId,
    telegramApiId: effective.telegramApiId,
    hasApiHash: effective.hasApiHash,
    isMtprotoConfigured: effective.isMtprotoConfigured,
  };

  const simInitialUser: UserProfile | null = isAutostart
    ? { id: 100001, displayName: 'مستخدم تجريبي', username: 'demo_user' }
    : null;

  const transport: BotTransport =
    isLiveMtproto && effective.credentials
      ? new MtprotoTransport({
          apiId: effective.credentials.apiId,
          apiHash: effective.credentials.apiHash,
          expectedBotId: config.expectedBotId,
          botUsername: config.botUsername,
          botDisplayName: effective.selectedBot?.displayName ?? null,
          storageDbName: activeAccount.storageDbName,
        })
      : new FakeTransport({
          expectedBotId: config.expectedBotId,
          botUsername: config.botUsername,
          botDisplayName: effective.selectedBot?.displayName ?? null,
          requireBotSelection: !effective.selectedBot && !isAutostart,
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
    accountId: buildChatScopeKey(activeAccount.id, config.expectedBotId),
  });

  return {
    config,
    credentialsSource: effective.credentialsSource,
    store,
    logger,
    transport,
    chatManager,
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
  const [dialogBots, setDialogBots] = useState<readonly BotDialogCandidate[]>([]);
  const [isLoadingDialogBots, setIsLoadingDialogBots] = useState(false);
  const [dialogBotsError, setDialogBotsError] = useState<string | null>(null);

  const storeRef = useRef<OperationStore | null>(null);
  const loggerRef = useRef<SafeLogger | null>(null);
  const runtimeRef = useRef<RuntimeServices | null>(null);
  const preferencesRef = useRef<AppPreferences>(DEFAULT_PREFERENCES);
  const cleanupListenersRef = useRef<(() => void) | null>(null);
  const cleanupChatListenerRef = useRef<(() => void) | null>(null);
  const mountedRef = useRef(true);
  const autoRoutedBotSelectionRef = useRef(false);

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
      cleanupChatListenerRef.current?.();
      cleanupChatListenerRef.current = null;

      if (runtimeRef.current) {
        runtimeRef.current.chatManager.dispose();
        runtimeRef.current.transport.dispose();
        runtimeRef.current = null;
      }

      const normalized = normalizePreferencesWithAccounts(nextPrefsInput);
      preferencesRef.current = normalized.preferences;
      autoRoutedBotSelectionRef.current = false;
      if (mountedRef.current) {
        setPreferences(normalized.preferences);
        setBalanceResult(null);
        setChatMessages([]);
        setActiveReplyKeyboard(null);
        setChatSyncState(DEFAULT_SYNC_STATE);
        setDialogBots([]);
        setDialogBotsError(null);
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

      cleanupChatListenerRef.current = runtime.chatManager.subscribe((snap) => {
        if (mountedRef.current && runtimeRef.current === runtime) {
          setChatMessages(snap.messages);
          setActiveReplyKeyboard(snap.activeReplyKeyboard);
          setChatSyncState(snap.syncState);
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
          const health = runtime.transport.getHealthInfo?.();
          const botId = runtime.transport.getBotIdentity().expectedBotId;
          const hasBotNow = Boolean(health?.isBotVerified && botId !== null);
          if (!hasBotNow && !autoRoutedBotSelectionRef.current) {
            autoRoutedBotSelectionRef.current = true;
            setRoute('bot_selection');
          }
        }
      });

      cleanupListenersRef.current = () => {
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
        if (!mountedRef.current || runtimeRef.current !== runtime) return;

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
          const healthAfterBoot = runtime.transport.getHealthInfo?.();
          const botIdAfterBoot = runtime.transport.getBotIdentity().expectedBotId;
          if ((!healthAfterBoot?.isBotVerified || botIdAfterBoot === null) && !autoRoutedBotSelectionRef.current) {
            autoRoutedBotSelectionRef.current = true;
            setRoute('bot_selection');
          }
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
      cleanupChatListenerRef.current?.();
      cleanupChatListenerRef.current = null;
      if (runtimeRef.current) {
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

  const swapChatManagerScope = useCallback(
    async (runtime: RuntimeServices, botId: number | null, botUsername: string | null) => {
      cleanupChatListenerRef.current?.();
      cleanupChatListenerRef.current = null;
      runtime.chatManager.dispose();

      const protocol = new MinoAminProtocolAdapter();
      const nextChatManager = new BotChatManager({
        transport: runtime.transport,
        protocol,
        store: runtime.store,
        logger: runtime.logger,
        accountId: buildChatScopeKey(runtime.activeAccountId, botId),
      });

      const nextRuntime: RuntimeServices = {
        ...runtime,
        config: {
          ...runtime.config,
          expectedBotId: botId,
          botUsername,
        },
        chatManager: nextChatManager,
      };
      runtimeRef.current = nextRuntime;

      cleanupChatListenerRef.current = nextChatManager.subscribe((snap) => {
        if (mountedRef.current && runtimeRef.current === nextRuntime) {
          setChatMessages(snap.messages);
          setActiveReplyKeyboard(snap.activeReplyKeyboard);
          setChatSyncState(snap.syncState);
        }
      });

      if (mountedRef.current) {
        setServices(nextRuntime);
        setBalanceResult(null);
        setChatMessages([]);
        setActiveReplyKeyboard(null);
        setChatSyncState(DEFAULT_SYNC_STATE);
        setConnectionStatus(nextRuntime.transport.getConnectionStatus());
        if (nextRuntime.transport.getHealthInfo) {
          setTransportHealth(nextRuntime.transport.getHealthInfo());
        }
      }

      await nextChatManager.initialize();
      if (mountedRef.current && runtimeRef.current === nextRuntime) {
        setChatMessages(nextChatManager.getMessages());
        setActiveReplyKeyboard(nextChatManager.getActiveReplyKeyboard());
        setChatSyncState(nextChatManager.getSyncState());
      }
    },
    [],
  );

  const trustResolvedBotId = useCallback(
    async (botId: number) => {
      const runtime = runtimeRef.current;
      const store = storeRef.current;
      if (!runtime?.transport.trustResolvedBotId) return;

      await runtime.transport.trustResolvedBotId(botId);
      if (runtime.transport.getAuthState().kind === 'authenticated') {
        const identity = runtime.transport.getBotIdentity();
        const normalized = normalizePreferencesWithAccounts(preferencesRef.current);
        const now = Date.now();
        const trustedProfile: SelectedBotProfile = {
          id: botId,
          displayName: identity.displayName ?? (identity.botUsername ? `@${identity.botUsername}` : `Bot ${botId}`),
          username: identity.botUsername ?? undefined,
          isIdentityVerified: true,
          verifiedAt: now,
          pinnedExpectedId: botId,
          source: 'configured',
        };
        const updatedAccounts = normalized.accounts.map((acc) =>
          acc.id === normalized.activeAccount.id
            ? {
                ...acc,
                expectedBotId: botId,
                botUsername: identity.botUsername ?? acc.botUsername,
                selectedBot: trustedProfile,
              }
            : acc,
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
        await swapChatManagerScope(runtime, botId, identity.botUsername);
      }
    },
    [swapChatManagerScope],
  );

  const refreshDialogBots = useCallback(async () => {
    const runtime = runtimeRef.current;
    if (!runtime?.transport.listDialogBots) {
      setDialogBots([]);
      setDialogBotsError('لا يدعم هذا الوضع جلب قائمة بوتات المحادثات تلقائياً.');
      return;
    }
    setIsLoadingDialogBots(true);
    setDialogBotsError(null);
    try {
      const res = await runtime.transport.listDialogBots();
      if (mountedRef.current && runtimeRef.current === runtime) {
        setDialogBots(res.bots);
        if (!res.ok) {
          setDialogBotsError(
            res.errorMessageAr ??
              'تعذر جلب قائمة البوتات من محادثاتك في Telegram حالياً. يمكنك البحث أو إدخال @username يدوياً.',
          );
        }
      }
    } catch {
      if (mountedRef.current && runtimeRef.current === runtime) {
        setDialogBots([]);
        setDialogBotsError(
          'تعذر جلب قائمة البوتات من محادثاتك في Telegram حالياً. يمكنك البحث أو إدخال @username يدوياً.',
        );
      }
    } finally {
      if (mountedRef.current && runtimeRef.current === runtime) {
        setIsLoadingDialogBots(false);
      }
    }
  }, []);

  const searchBots = useCallback(async (query: string): Promise<BotSearchResult> => {
    const runtime = runtimeRef.current;
    if (!runtime?.transport.searchTelegramBots) {
      return {
        ok: false,
        bots: [],
        unavailable: true,
        errorMessageAr:
          'البحث العام غير متاح في هذا الوضع. يمكنك إدخال @username يدوياً أو بدء محادثة مع البوت في Telegram.',
      };
    }
    return runtime.transport.searchTelegramBots(query);
  }, []);

  const resolveBotByUsername = useCallback(
    async (username: string): Promise<BotSelectionResult> => {
      const runtime = runtimeRef.current;
      if (!runtime?.transport.resolveBotByUsername) {
        return {
          ok: false,
          errorCode: 'NETWORK_ERROR',
          errorMessageAr: 'التحقق اليدوي من اسم المستخدم غير مدعوم حالياً.',
        };
      }
      return runtime.transport.resolveBotByUsername(username);
    },
    [],
  );

  const selectAndVerifyBot = useCallback(
    async (target: BotSelectionTarget): Promise<BotSelectionResult> => {
      const runtime = runtimeRef.current;
      const store = storeRef.current;
      if (!runtime?.transport.selectBot) {
        return {
          ok: false,
          errorCode: 'NETWORK_ERROR',
          errorMessageAr: 'لا يدعم الاتصال الحالي اختيار البوت ديناميكياً.',
        };
      }
      const res = await runtime.transport.selectBot(target);
      if (!res.ok) {
        return res;
      }

      const normalized = normalizePreferencesWithAccounts(preferencesRef.current);
      const savedProfile: SelectedBotProfile = {
        id: res.bot.id,
        displayName: res.bot.displayName,
        username: res.bot.username,
        isTelegramVerified: res.bot.isTelegramVerified,
        isIdentityVerified: true,
        verifiedAt: Date.now(),
        pinnedExpectedId: target.expectedBotId,
        source: target.source ?? 'dialog',
      };

      const updatedAccounts = normalized.accounts.map((acc) =>
        acc.id === normalized.activeAccount.id
          ? {
              ...acc,
              selectedBot: savedProfile,
              expectedBotId: res.bot.id,
              botUsername: res.bot.username,
            }
          : acc,
      );
      const nextPrefs: AppPreferences = {
        ...normalized.preferences,
        trustedBotId: res.bot.id,
        accounts: updatedAccounts,
      };
      preferencesRef.current = nextPrefs;
      if (mountedRef.current) {
        setPreferences(nextPrefs);
      }
      if (store) {
        await store.savePreferences(nextPrefs);
      }

      await swapChatManagerScope(runtime, res.bot.id, res.bot.username ?? null);
      autoRoutedBotSelectionRef.current = false;
      return res;
    },
    [swapChatManagerScope],
  );

  const clearSelectedBot = useCallback(async () => {
    const runtime = runtimeRef.current;
    const store = storeRef.current;
    if (runtime?.transport.clearSelectedBot) {
      await runtime.transport.clearSelectedBot();
    }

    const normalized = normalizePreferencesWithAccounts(preferencesRef.current);
    const updatedAccounts = normalized.accounts.map((acc) =>
      acc.id === normalized.activeAccount.id
        ? {
            ...acc,
            selectedBot: undefined,
            expectedBotId: undefined,
            botUsername: undefined,
          }
        : acc,
    );
    const nextPrefs: AppPreferences = {
      ...normalized.preferences,
      trustedBotId: undefined,
      accounts: updatedAccounts,
    };
    preferencesRef.current = nextPrefs;
    if (mountedRef.current) {
      setPreferences(nextPrefs);
    }
    if (store) {
      await store.savePreferences(nextPrefs);
    }

    if (runtime) {
      await swapChatManagerScope(runtime, null, null);
    }
    if (mountedRef.current) {
      setRoute('bot_selection');
    }
  }, [swapChatManagerScope]);

  const recordPendingFinancialOp = useCallback(
    async (
      op: Omit<StoredPendingFinancialOp, 'id' | 'createdAt'>,
    ): Promise<StoredPendingFinancialOp> => {
      const store = storeRef.current;
      const now = Date.now();
      const created: StoredPendingFinancialOp = {
        ...op,
        id: `op_${now}_${Math.random().toString(36).slice(2, 8)}`,
        createdAt: now,
      };
      const existing = preferencesRef.current.pendingFinancialOps ?? [];
      const nextPrefs: AppPreferences = {
        ...preferencesRef.current,
        pendingFinancialOps: [...existing, created],
      };
      preferencesRef.current = nextPrefs;
      if (mountedRef.current) {
        setPreferences(nextPrefs);
      }
      if (store) {
        await store.savePreferences(nextPrefs);
      }
      return created;
    },
    [],
  );

  const resolvePendingFinancialOp = useCallback(async (opId: string) => {
    const store = storeRef.current;
    const existing = preferencesRef.current.pendingFinancialOps ?? [];
    const filtered = existing.filter((op) => op.id !== opId);
    if (filtered.length === existing.length) return;
    const nextPrefs: AppPreferences = {
      ...preferencesRef.current,
      pendingFinancialOps: filtered,
    };
    preferencesRef.current = nextPrefs;
    if (mountedRef.current) {
      setPreferences(nextPrefs);
    }
    if (store) {
      await store.savePreferences(nextPrefs);
    }
  }, []);

  const recordRecentFinancialCommand = useCallback(
    async (cmd: {
      readonly accountId: string;
      readonly botId: number;
      readonly key: string;
      readonly commandText: string;
    }) => {
      const store = storeRef.current;
      const now = Date.now();
      const existing = (preferencesRef.current.recentFinancialCommands ?? []).filter(
        (item) => now - item.sentAt < 60 * 60 * 1000,
      );
      const nextEntry: StoredRecentFinancialCommand = {
        ...cmd,
        sentAt: now,
      };
      const nextPrefs: AppPreferences = {
        ...preferencesRef.current,
        recentFinancialCommands: [...existing.slice(-49), nextEntry],
      };
      preferencesRef.current = nextPrefs;
      if (mountedRef.current) {
        setPreferences(nextPrefs);
      }
      if (store) {
        await store.savePreferences(nextPrefs);
      }
    },
    [],
  );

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
      const activeId = runtime.activeAccountId;
      await runtime.chatManager.clearLocalHistory();
      if (store?.clearChatMessagesByPrefix) {
        await store.clearChatMessagesByPrefix(`${activeId}::`);
      }
      const normalized = normalizePreferencesWithAccounts(preferencesRef.current);
      const clearedAccounts = normalized.accounts.map((acc) =>
        acc.id === normalized.activeAccount.id
          ? {
              ...acc,
              telegramUserId: undefined,
              displayName: undefined,
              username: undefined,
              selectedBot: undefined,
            }
          : acc,
      );
      const remainingPending = (normalized.preferences.pendingFinancialOps ?? []).filter(
        (op) => op.accountId !== activeId,
      );
      const remainingRecent = (normalized.preferences.recentFinancialCommands ?? []).filter(
        (cmd) => cmd.accountId !== activeId,
      );
      const preservedPrefs: AppPreferences = {
        ...normalized.preferences,
        trustedBotId: undefined,
        accounts: clearedAccounts,
        pendingFinancialOps: remainingPending,
        recentFinancialCommands: remainingRecent,
      };
      preferencesRef.current = preservedPrefs;
      setPreferences(preservedPrefs);
      if (store) {
        await store.savePreferences(preservedPrefs);
      }
      setChatMessages([]);
      setActiveReplyKeyboard(null);
      setChatSyncState(DEFAULT_SYNC_STATE);
      setDialogBots([]);
      setDialogBotsError(null);
      autoRoutedBotSelectionRef.current = false;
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
      const res = await runtime.chatManager.requestBalance();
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
  const currentBotIdentity = services.transport.getBotIdentity();
  const hasVerifiedBot = Boolean(
    transportHealth.isBotVerified && currentBotIdentity.expectedBotId !== null,
  );
  const savedSelectedBot = normalizedAccountsState.activeAccount.selectedBot;
  const selectedBot: SelectedBotProfile | null =
    hasVerifiedBot && currentBotIdentity.expectedBotId !== null
      ? savedSelectedBot && savedSelectedBot.id === currentBotIdentity.expectedBotId
        ? savedSelectedBot
        : {
            id: currentBotIdentity.expectedBotId,
            displayName:
              currentBotIdentity.displayName ??
              (currentBotIdentity.botUsername
                ? `@${currentBotIdentity.botUsername}`
                : `Bot ${currentBotIdentity.expectedBotId}`),
            username: currentBotIdentity.botUsername ?? undefined,
            isIdentityVerified: true,
            verifiedAt: savedSelectedBot?.verifiedAt ?? Date.now(),
            source: savedSelectedBot?.source ?? 'configured',
          }
      : null;

  const value: AppContextValue = {
    route,
    setRoute,
    runtimeConfig: services.config,
    credentialsSource: services.credentialsSource,
    transport: services.transport,
    chatManager: services.chatManager,
    logger: services.logger,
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
    selectedBot,
    hasVerifiedBot,
    dialogBots,
    isLoadingDialogBots,
    dialogBotsError,
    refreshDialogBots,
    searchBots,
    resolveBotByUsername,
    selectAndVerifyBot,
    clearSelectedBot,
    pendingFinancialOps: normalizedAccountsState.preferences.pendingFinancialOps ?? [],
    recentFinancialCommands: normalizedAccountsState.preferences.recentFinancialCommands ?? [],
    recordPendingFinancialOp,
    resolvePendingFinancialOp,
    recordRecentFinancialCommand,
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
