import {
  AlertTriangle,
  Bot,
  ChevronLeft,
  ChevronRight,
  Home,
  MessageSquare,
  Moon,
  Settings,
  ShieldCheck,
  Sun,
} from 'lucide-react';
import { useState, type ReactNode } from 'react';
import { useAppContext } from '../../app/AppContext';
import { APP_ROUTES, type AppRoute } from '../../app/routes';
import { PWAInstallButton } from '../common/PWAInstallButton';
import { ConnectionStatusIndicator } from '../status/StatusIndicators';

const SIDEBAR_COLLAPSED_STORAGE_KEY = 'waseet_sidebar_collapsed';

function readSidebarCollapsed(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    return window.localStorage.getItem(SIDEBAR_COLLAPSED_STORAGE_KEY) === '1';
  } catch {
    return false;
  }
}

function writeSidebarCollapsed(collapsed: boolean): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(SIDEBAR_COLLAPSED_STORAGE_KEY, collapsed ? '1' : '0');
  } catch {
    // Ignore storage quota or restricted browser context errors
  }
}

const ROUTE_ICONS: Record<AppRoute, typeof Home> = {
  dashboard: Home,
  bot_selection: Bot,
  bot_mirror: MessageSquare,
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
    hasVerifiedBot,
    chatSyncState,
    theme,
    setTheme,
  } = useAppContext();

  const [isSidebarCollapsed, setIsSidebarCollapsed] = useState<boolean>(() =>
    readSidebarCollapsed(),
  );

  const currentMeta = APP_ROUTES.find((r) => r.id === route) ?? APP_ROUTES[0];

  const toggleQuickTheme = () => {
    const next = theme === 'dark' ? 'light' : 'dark';
    void setTheme(next);
  };

  const toggleSidebar = () => {
    setIsSidebarCollapsed((prev) => {
      const next = !prev;
      writeSidebarCollapsed(next);
      return next;
    });
  };

  const modeLabel = transport.isSimulated ? 'وضع المحاكاة المحلي' : 'اتصال MTProto حقيقي';

  return (
    <div className="min-h-screen bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 flex flex-col lg:flex-row">
      {/* Desktop Sidebar (RTL Right, Collapsible) */}
      <aside
        aria-label="الشريط الجانبي"
        data-collapsed={isSidebarCollapsed ? 'true' : 'false'}
        className={`hidden lg:flex lg:shrink-0 lg:flex-col lg:sticky lg:top-0 lg:h-screen relative border-l border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 transition-[width] duration-300 ease-in-out z-40 ${
          isSidebarCollapsed ? 'lg:w-[76px]' : 'lg:w-64'
        }`}
      >
        {/* RTL Edge Collapse/Expand Toggle Button */}
        <button
          type="button"
          onClick={toggleSidebar}
          aria-expanded={!isSidebarCollapsed}
          aria-label={isSidebarCollapsed ? 'توسيع القائمة الجانبية' : 'طي القائمة الجانبية'}
          title={isSidebarCollapsed ? 'توسيع القائمة الجانبية' : 'طي القائمة الجانبية'}
          className="absolute -left-3.5 top-[18px] z-50 h-7 w-7 rounded-full border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 hover:text-emerald-700 dark:hover:text-emerald-400 hover:border-emerald-300 dark:hover:border-emerald-700 hover:bg-slate-50 dark:hover:bg-slate-800 shadow-xs flex items-center justify-center transition-colors cursor-pointer"
        >
          {isSidebarCollapsed ? (
            <ChevronLeft className="h-4 w-4" aria-hidden="true" />
          ) : (
            <ChevronRight className="h-4 w-4" aria-hidden="true" />
          )}
        </button>

        <div
          className={`h-16 flex items-center border-b border-slate-200 dark:border-slate-800 overflow-hidden transition-[padding] duration-300 ${
            isSidebarCollapsed ? 'justify-center px-2' : 'gap-3 px-5'
          }`}
          title={isSidebarCollapsed ? 'وسيط التعبئة' : undefined}
        >
          <BrandMark />
          {!isSidebarCollapsed && (
            <span className="text-base font-bold tracking-tight whitespace-nowrap truncate">
              وسيط التعبئة
            </span>
          )}
        </div>

        <nav aria-label="التنقل الرئيسي" className="flex-1 p-3 space-y-1 overflow-y-auto overflow-x-hidden">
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
                aria-label={item.labelAr}
                title={isSidebarCollapsed ? item.labelAr : undefined}
                className={`relative w-full min-h-[44px] py-2.5 rounded-xl flex items-center text-sm font-medium transition-colors cursor-pointer whitespace-nowrap ${
                  isSidebarCollapsed ? 'justify-center px-0' : 'justify-between gap-2 px-3.5'
                } ${
                  isActive
                    ? 'bg-emerald-700 text-white dark:bg-emerald-600'
                    : 'text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                }`}
              >
                <span className={`inline-flex items-center ${isSidebarCollapsed ? 'justify-center' : 'gap-3 min-w-0'}`}>
                  <Icon className="h-5 w-5 shrink-0" aria-hidden="true" />
                  {!isSidebarCollapsed && <span className="truncate">{item.labelAr}</span>}
                </span>
                {showUnread &&
                  (isSidebarCollapsed ? (
                    <span
                      aria-hidden="true"
                      className="absolute top-2 left-2.5 h-2 w-2 rounded-full bg-emerald-500 ring-2 ring-white dark:ring-slate-900"
                    />
                  ) : (
                    <span className="text-xs font-bold tabular-nums text-emerald-700 dark:text-emerald-400">
                      ({chatSyncState.unreadCount})
                    </span>
                  ))}
              </button>
            );
          })}
        </nav>

        <div
          className={`border-t border-slate-200 dark:border-slate-800 text-xs text-slate-500 dark:text-slate-400 overflow-hidden ${
            isSidebarCollapsed ? 'p-3 flex flex-col items-center gap-2.5' : 'p-4 space-y-3'
          }`}
        >
          <div
            title={modeLabel}
            aria-label={modeLabel}
            className={`rounded-lg font-semibold flex items-center ${
              isSidebarCollapsed ? 'h-10 w-10 justify-center p-0' : 'px-2.5 py-1.5 gap-2'
            } ${
              transport.isSimulated
                ? 'bg-amber-50 dark:bg-amber-950/40 text-amber-800 dark:text-amber-300 border border-amber-200 dark:border-amber-800/70'
                : 'bg-emerald-50 dark:bg-emerald-950/35 text-emerald-800 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-900/70'
            }`}
          >
            {transport.isSimulated ? (
              <AlertTriangle className="h-4 w-4 shrink-0" aria-hidden="true" />
            ) : (
              <ShieldCheck className="h-4 w-4 shrink-0" aria-hidden="true" />
            )}
            {!isSidebarCollapsed && <span className="truncate">{modeLabel}</span>}
          </div>
          <PWAInstallButton
            collapsed={isSidebarCollapsed}
            className={isSidebarCollapsed ? '' : 'w-full'}
          />
          {!isSidebarCollapsed && (
            <p className="truncate">قناة ويب مستقلة عبر حسابك الشخصي</p>
          )}
        </div>
      </aside>

      {/* Main Column */}
      <div className="flex-1 flex flex-col min-w-0">
        {/* Top Bar (3 zones) */}
        <header className="sticky top-0 z-30 h-14 lg:h-16 bg-white/95 dark:bg-slate-900/95 backdrop-blur-md border-b border-slate-200 dark:border-slate-800 px-4 lg:pr-10 lg:pl-8 flex items-center justify-between gap-4">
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
            hasSelectedBot={hasVerifiedBot}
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
        className="lg:hidden fixed bottom-0 left-0 right-0 z-40 h-16 bg-white/95 dark:bg-slate-900/95 backdrop-blur-md border-t border-slate-200 dark:border-slate-800 grid grid-cols-4 items-center"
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
