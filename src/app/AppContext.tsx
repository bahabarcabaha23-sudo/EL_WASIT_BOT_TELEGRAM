import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useState,
  type ReactNode,
} from 'react';
import { BrowserWebLockProvider } from '../domain/deduplication';
import { OperationManager, type BalanceInquiryResult } from '../domain/operationManager';
import type { FinancialOperation } from '../domain/types';
import { useTheme } from '../hooks/useTheme';
import { MinoAminProtocolAdapter } from '../protocol/minoAminAdapter';
import {
  DEFAULT_PREFERENCES,
  InMemoryOperationStore,
  IndexedDbOperationStore,
  type AppPreferences,
  type OperationStore,
  type ThemePreference,
} from '../storage/indexedDb';
import { SafeLogger } from '../storage/logger';
import type {
  AuthState,
  BotTransport,
  ConnectionStatus,
  LogoutResult,
} from '../transport/BotTransport';
import { FakeTransport } from '../transport/FakeTransport';
import { MtprotoTransport } from '../transport/MtprotoTransport';
import {
  loadRuntimeConfig,
  readTelegramClientCredentials,
  type AppRuntimeConfig,
} from '../utils/config';
import type { AppRoute } from './routes';

interface RuntimeServices {
  readonly config: AppRuntimeConfig;
  readonly store: OperationStore;
  readonly logger: SafeLogger;
  readonly transport: BotTransport;
  readonly manager: OperationManager;
}

interface AppContextValue {
  readonly route: AppRoute;
  readonly setRoute: (route: AppRoute) => void;
  readonly runtimeConfig: AppRuntimeConfig;
  readonly transport: BotTransport;
  readonly manager: OperationManager;
  readonly logger: SafeLogger;
  readonly operations: readonly FinancialOperation[];
  readonly connectionStatus: ConnectionStatus;
  readonly authState: AuthState;
  readonly isBrowserOnline: boolean;
  readonly isInitializing: boolean;
  readonly preferences: AppPreferences;
  readonly theme: ThemePreference;
  readonly setTheme: (theme: ThemePreference) => Promise<void>;
  readonly acceptConsentAndContinue: () => Promise<void>;
  readonly performLogout: () => Promise<LogoutResult>;
  readonly lastLogoutResult: LogoutResult | null;
  readonly clearLastLogoutResult: () => void;
  readonly balanceResult: BalanceInquiryResult | null;
  readonly isFetchingBalance: boolean;
  readonly refreshBalance: () => Promise<void>;
}

const AppContext = createContext<AppContextValue | null>(null);

function createStore(): OperationStore {
  if (typeof indexedDB !== 'undefined') {
    return new IndexedDbOperationStore();
  }
  return new InMemoryOperationStore();
}

function createServices(): RuntimeServices {
  const config = loadRuntimeConfig();
  const credentials = readTelegramClientCredentials();
  const searchParams =
    typeof window !== 'undefined' ? new URLSearchParams(window.location.search) : null;
  const isAutostart = searchParams?.get('autostart') === '1';
  const forceSim = searchParams?.get('sim') === '1' || isAutostart;

  const store = createStore();
  const logger = new SafeLogger(120);

  const transport: BotTransport =
    credentials && !forceSim
      ? new MtprotoTransport({
          apiId: credentials.apiId,
          apiHash: credentials.apiHash,
          expectedBotId: config.expectedBotId,
          botUsername: config.botUsername,
        })
      : new FakeTransport({
          expectedBotId: config.expectedBotId,
          botUsername: config.botUsername,
          initialUser: isAutostart
            ? { id: 100001, displayName: 'مستخدم تجريبي', username: 'demo_user' }
            : null,
          initialConnectionStatus: isAutostart ? 'connected' : 'disconnected',
          replyDelayMs: 220,
        });

  const manager = new OperationManager({
    transport,
    protocol: new MinoAminProtocolAdapter(),
    store,
    lockProvider: new BrowserWebLockProvider(),
    logger,
    awaitingTimeoutMs: 25_000,
  });

  return { config, store, logger, transport, manager };
}

export function AppProvider({ children }: { readonly children: ReactNode }) {
  const [route, setRoute] = useState<AppRoute>('dashboard');
  const [services, setServices] = useState<RuntimeServices | null>(null);
  const [isInitializing, setIsInitializing] = useState(true);
  const [preferences, setPreferences] = useState<AppPreferences>(DEFAULT_PREFERENCES);
  const [operations, setOperations] = useState<readonly FinancialOperation[]>([]);
  const [lastLogoutResult, setLastLogoutResult] = useState<LogoutResult | null>(null);
  const [balanceResult, setBalanceResult] = useState<BalanceInquiryResult | null>(null);
  const [isFetchingBalance, setIsFetchingBalance] = useState(false);
  const [isBrowserOnline, setIsBrowserOnline] = useState<boolean>(
    typeof navigator !== 'undefined' ? navigator.onLine : true,
  );
  const [connectionStatus, setConnectionStatus] = useState<ConnectionStatus>('disconnected');
  const [authState, setAuthState] = useState<AuthState>({ kind: 'awaiting_consent' });

  useEffect(() => {
    let active = true;
    const runtime = createServices();
    setServices(runtime);
    setConnectionStatus(runtime.transport.getConnectionStatus());
    setAuthState(runtime.transport.getAuthState());

    const unsubOps = runtime.manager.subscribe((ops) => {
      if (active) {
        setOperations(ops);
      }
    });
    const unsubConn = runtime.transport.subscribeConnection((status) => {
      if (active) {
        setConnectionStatus(status);
      }
    });
    const unsubAuth = runtime.transport.subscribeAuthState((state) => {
      if (active) {
        setAuthState(state);
      }
    });

    const boot = async () => {
      try {
        const loadedPrefs = await runtime.store.loadPreferences();
        await runtime.transport.initialize?.();
        const loadedOps = await runtime.manager.initialize();
        if (!active) return;

        setPreferences(loadedPrefs);
        setOperations(loadedOps);
        setConnectionStatus(runtime.transport.getConnectionStatus());
        setAuthState(runtime.transport.getAuthState());

        if (
          loadedPrefs.consentAccepted &&
          runtime.transport.getAuthState().kind === 'awaiting_consent'
        ) {
          runtime.transport.acceptConsent();
        }
      } catch {
        runtime.logger.error('AppProvider', 'Failed to initialize local state or transport');
      } finally {
        if (active) {
          setIsInitializing(false);
        }
      }
    };

    void boot();

    return () => {
      active = false;
      unsubOps();
      unsubConn();
      unsubAuth();
      runtime.manager.dispose();
      runtime.transport.dispose();
    };
  }, []);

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

  const handlePersistTheme = useCallback(
    async (nextTheme: ThemePreference) => {
      const updated: AppPreferences = { ...preferences, theme: nextTheme };
      setPreferences(updated);
      if (services) {
        await services.store.savePreferences(updated);
      }
    },
    [preferences, services],
  );

  const { theme, setTheme } = useTheme(preferences.theme, handlePersistTheme);

  const acceptConsentAndContinue = useCallback(async () => {
    if (!services) return;
    const updated: AppPreferences = { ...preferences, consentAccepted: true };
    setPreferences(updated);
    await services.store.savePreferences(updated);
    services.transport.acceptConsent();
  }, [preferences, services]);

  const performLogout = useCallback(async (): Promise<LogoutResult> => {
    if (!services) {
      return {
        localCleared: false,
        remoteRevoked: false,
        requiresManualRevoke: true,
        messageAr: 'التطبيق قيد التهيئة.',
      };
    }
    const result = await services.transport.logout();
    if (result.localCleared) {
      await services.store.clearOperations();
      const preservedTheme: AppPreferences = {
        theme: preferences.theme,
        consentAccepted: preferences.consentAccepted,
      };
      await services.store.savePreferences(preservedTheme);
      setOperations([]);
    }
    setBalanceResult(null);
    setLastLogoutResult(result);
    setRoute('dashboard');
    return result;
  }, [preferences.consentAccepted, preferences.theme, services]);

  const refreshBalance = useCallback(async () => {
    if (!services || isFetchingBalance) return;
    setIsFetchingBalance(true);
    try {
      const res = await services.manager.requestBalance();
      setBalanceResult(res);
    } finally {
      setIsFetchingBalance(false);
    }
  }, [isFetchingBalance, services]);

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

  const effectiveConnectionStatus: ConnectionStatus = !isBrowserOnline
    ? 'offline'
    : connectionStatus;

  const value: AppContextValue = {
    route,
    setRoute,
    runtimeConfig: services.config,
    transport: services.transport,
    manager: services.manager,
    logger: services.logger,
    operations,
    connectionStatus: effectiveConnectionStatus,
    authState,
    isBrowserOnline,
    isInitializing,
    preferences,
    theme,
    setTheme,
    acceptConsentAndContinue,
    performLogout,
    lastLogoutResult,
    clearLastLogoutResult,
    balanceResult,
    isFetchingBalance,
    refreshBalance,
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
