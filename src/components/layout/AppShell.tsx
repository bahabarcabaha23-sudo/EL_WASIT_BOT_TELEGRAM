import {
  CreditCard,
  History,
  Home,
  MessageSquare,
  Moon,
  Settings,
  Smartphone,
  Sun,
} from 'lucide-react';
import type { ReactNode } from 'react';
import { useAppContext } from '../../app/AppContext';
import { APP_ROUTES, type AppRoute } from '../../app/routes';
import { PWAInstallButton } from '../common/PWAInstallButton';
import { ConnectionStatusIndicator } from '../status/StatusIndicators';

const ROUTE_ICONS: Record<AppRoute, typeof Home> = {
  dashboard: Home,
  recharge: Smartphone,
  internet_cards: CreditCard,
  bot_mirror: MessageSquare,
  history: History,
  settings: Settings,
};

export function BrandMark() {
  return (
    <svg
      width="28"
      height="28"
      viewBox="0 0 28 28"
      fill="none"
      aria-hidden="true"
      className="shrink-0 text-emerald-700 dark:text-emerald-400"
    >
      <rect width="28" height="28" rx="8" fill="currentColor" fillOpacity="0.12" />
      <path
        d="M8 14.5L12.5 19L20 9.5"
        stroke="currentColor"
        strokeWidth="2.4"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

export function AppShell({ children }: { readonly children: ReactNode }) {
  const {
    route,
    setRoute,
    connectionStatus,
    transport,
    transportHealth,
    chatSyncState,
    theme,
    setTheme,
  } = useAppContext();

  const currentMeta = APP_ROUTES.find((r) => r.id === route) ?? APP_ROUTES[0];

  const toggleQuickTheme = () => {
    const next = theme === 'dark' ? 'light' : 'dark';
    void setTheme(next);
  };

  return (
    <div className="min-h-screen bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 flex flex-col lg:flex-row">
      {/* Desktop Sidebar (RTL Right) */}
      <aside className="hidden lg:flex lg:w-64 lg:shrink-0 lg:flex-col border-l border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900">
        <div className="h-16 px-5 flex items-center gap-3 border-b border-slate-200 dark:border-slate-800">
          <BrandMark />
          <span className="text-base font-bold tracking-tight whitespace-nowrap">
            وسيط التعبئة
          </span>
        </div>

        <nav aria-label="التنقل الرئيسي" className="flex-1 p-3 space-y-1">
          {APP_ROUTES.map((item) => {
            const Icon = ROUTE_ICONS[item.id];
            const isActive = route === item.id;
            const showUnread = item.id === 'bot_mirror' && chatSyncState.unreadCount > 0 && !isActive;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setRoute(item.id)}
                aria-current={isActive ? 'page' : undefined}
                className={`w-full min-h-[44px] px-3.5 py-2.5 rounded-xl flex items-center justify-between gap-2 text-sm font-medium transition-colors cursor-pointer whitespace-nowrap ${
                  isActive
                    ? 'bg-emerald-700 text-white dark:bg-emerald-600'
                    : 'text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                }`}
              >
                <span className="inline-flex items-center gap-3">
                  <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
                  <span>{item.labelAr}</span>
                </span>
                {showUnread && (
                  <span className="text-xs font-bold tabular-nums text-emerald-700 dark:text-emerald-400">
                    ({chatSyncState.unreadCount})
                  </span>
                )}
              </button>
            );
          })}
        </nav>

        <div className="p-4 border-t border-slate-200 dark:border-slate-800 space-y-3 text-xs text-slate-500 dark:text-slate-400">
          <PWAInstallButton className="w-full" />
          <p>قناة ويب مستقلة عبر حسابك الشخصي</p>
        </div>
      </aside>

      {/* Main Column */}
      <div className="flex-1 flex flex-col min-w-0">
        {/* Top Bar (3 zones) */}
        <header className="sticky top-0 z-30 h-14 lg:h-16 bg-white/95 dark:bg-slate-900/95 backdrop-blur-md border-b border-slate-200 dark:border-slate-800 px-4 lg:px-8 flex items-center justify-between gap-4">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="lg:hidden">
              <BrandMark />
            </div>
            <h1 className="text-base lg:text-lg font-bold truncate">
              {currentMeta?.labelAr ?? 'وسيط التعبئة'}
            </h1>
          </div>

          <ConnectionStatusIndicator
            status={connectionStatus}
            isSimulated={transport.isSimulated}
            health={transportHealth}
          />

          <div className="flex items-center gap-2 shrink-0">
            <PWAInstallButton className="lg:hidden" />
            <button
              type="button"
              onClick={toggleQuickTheme}
              aria-label={theme === 'dark' ? 'التبديل إلى الوضع الفاتح' : 'التبديل إلى الوضع الداكن'}
              className="min-h-[44px] min-w-[44px] px-3 rounded-xl border border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 inline-flex items-center justify-center gap-2 text-xs font-medium cursor-pointer whitespace-nowrap shrink-0"
            >
              {theme === 'dark' ? (
                <>
                  <Sun className="h-4 w-4" aria-hidden="true" />
                  <span className="hidden sm:inline">الوضع الفاتح</span>
                </>
              ) : (
                <>
                  <Moon className="h-4 w-4" aria-hidden="true" />
                  <span className="hidden sm:inline">الوضع الداكن</span>
                </>
              )}
            </button>
          </div>
        </header>

        {/* Scrollable Content */}
        <main className="flex-1 px-4 py-6 lg:px-8 lg:py-8 pb-24 lg:pb-10">
          <div className="max-w-5xl mx-auto space-y-6">{children}</div>
        </main>
      </div>

      {/* Mobile Bottom Tab Bar */}
      <nav
        aria-label="التنقل السفلي"
        className="lg:hidden fixed bottom-0 left-0 right-0 z-40 h-16 bg-white/95 dark:bg-slate-900/95 backdrop-blur-md border-t border-slate-200 dark:border-slate-800 grid grid-cols-6 items-center"
      >
        {APP_ROUTES.map((item) => {
          const Icon = ROUTE_ICONS[item.id];
          const isActive = route === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => setRoute(item.id)}
              aria-current={isActive ? 'page' : undefined}
              className={`h-full min-h-[44px] flex flex-col items-center justify-center gap-1 text-[11px] font-medium transition-colors cursor-pointer ${
                isActive
                  ? 'text-emerald-700 dark:text-emerald-400 font-semibold'
                  : 'text-slate-600 dark:text-slate-400'
              }`}
            >
              <Icon className="h-5 w-5" aria-hidden="true" />
              <span className="truncate max-w-full px-0.5">
                {item.mobileLabelAr ?? item.labelAr}
              </span>
            </button>
          );
        })}
      </nav>
    </div>
  );
}
