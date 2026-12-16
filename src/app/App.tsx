import { AppProvider, useAppContext } from './AppContext';
import { ErrorBoundary } from '../components/common/ErrorBoundary';
import { AppShell } from '../components/layout/AppShell';
import { StateNoticePanel } from '../components/status/StatusIndicators';
import { DashboardPage } from '../pages/DashboardPage';
import { InternetCardsPage } from '../pages/InternetCardsPage';
import { LoginPage } from '../pages/LoginPage';
import { OperationsHistoryPage } from '../pages/OperationsHistoryPage';
import { RechargePage } from '../pages/RechargePage';
import { SettingsPage } from '../pages/SettingsPage';

function AppRouter() {
  const { authState, route, isInitializing } = useAppContext();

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
    return <LoginPage />;
  }

  return (
    <AppShell>
      {route === 'dashboard' && <DashboardPage />}
      {route === 'recharge' && <RechargePage />}
      {route === 'internet_cards' && <InternetCardsPage />}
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
