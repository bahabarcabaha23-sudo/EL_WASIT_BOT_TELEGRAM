import { ArrowRight, Moon, Sun } from 'lucide-react';
import { AppProvider, useAppContext } from './AppContext';
import { ErrorBoundary } from '../components/common/ErrorBoundary';
import { PWAInstallButton } from '../components/common/PWAInstallButton';
import { AppShell, BrandMark } from '../components/layout/AppShell';
import { StateNoticePanel } from '../components/status/StatusIndicators';
import { BotMirrorPage } from '../pages/BotMirrorPage';
import { DashboardPage } from '../pages/DashboardPage';
import { InternetCardsPage } from '../pages/InternetCardsPage';
import { LoginPage } from '../pages/LoginPage';
import { OperationsHistoryPage } from '../pages/OperationsHistoryPage';
import { RechargePage } from '../pages/RechargePage';
import { SettingsPage } from '../pages/SettingsPage';

function UnauthenticatedSettingsShell() {
  const { setShowUnauthSettings, theme, setTheme } = useAppContext();

  return (
    <div className="min-h-screen bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 flex flex-col">
      <header className="sticky top-0 z-30 h-16 px-4 lg:px-8 border-b border-slate-200 dark:border-slate-800 bg-white/95 dark:bg-slate-900/95 backdrop-blur-md flex items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <BrandMark />
          <span className="text-base font-bold whitespace-nowrap">إعدادات الحسابات و Telegram</span>
        </div>
        <div className="flex items-center gap-2">
          <PWAInstallButton />
          <button
            type="button"
            onClick={() => void setTheme(theme === 'dark' ? 'light' : 'dark')}
            aria-label={theme === 'dark' ? 'التبديل إلى الوضع الفاتح' : 'التبديل إلى الوضع الداكن'}
            className="min-h-[44px] min-w-[44px] px-3 rounded-xl border border-slate-200 dark:border-slate-800 text-xs font-medium inline-flex items-center gap-2 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
          >
            {theme === 'dark' ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
            <span className="hidden sm:inline">
              {theme === 'dark' ? 'الوضع الفاتح' : 'الوضع الداكن'}
            </span>
          </button>
          <button
            type="button"
            onClick={() => setShowUnauthSettings(false)}
            className="min-h-[44px] px-4 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-semibold inline-flex items-center gap-2 cursor-pointer whitespace-nowrap"
          >
            <ArrowRight className="h-4 w-4" aria-hidden="true" />
            <span>العودة لتسجيل الدخول</span>
          </button>
        </div>
      </header>

      <main className="flex-1 px-4 py-6 lg:px-8 lg:py-8">
        <div className="max-w-5xl mx-auto space-y-6">
          <SettingsPage />
        </div>
      </main>
    </div>
  );
}

function AppRouter() {
  const { authState, route, isInitializing, showUnauthSettings } = useAppContext();

  if (isInitializing) {
    return (
      <main className="min-h-screen bg-slate-50 dark:bg-slate-950 flex items-center justify-center p-4">
        <div className="max-w-md w-full">
          <StateNoticePanel
            variant="loading"
            title="جارٍ تهيئة التطبيق"
            description="يتم استرجاع التفضيلات وسجل العمليات المحلي من المتصفح..."
          />
        </div>
      </main>
    );
  }

  if (authState.kind !== 'authenticated') {
    if (showUnauthSettings) {
      return <UnauthenticatedSettingsShell />;
    }
    return <LoginPage />;
  }

  return (
    <AppShell>
      {route === 'dashboard' && <DashboardPage />}
      {route === 'recharge' && <RechargePage />}
      {route === 'internet_cards' && <InternetCardsPage />}
      {route === 'bot_mirror' && <BotMirrorPage />}
      {route === 'history' && <OperationsHistoryPage />}
      {route === 'settings' && <SettingsPage />}
    </AppShell>
  );
}

export function App() {
  return (
    <ErrorBoundary>
      <AppProvider>
        <AppRouter />
      </AppProvider>
    </ErrorBoundary>
  );
}

export default App;
