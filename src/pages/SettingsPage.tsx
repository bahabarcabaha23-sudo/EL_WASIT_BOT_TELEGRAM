import { CheckCircle2, LogOut, Monitor, Moon, Shield, Smartphone, Sun } from 'lucide-react';
import { useState } from 'react';
import { useAppContext } from '../app/AppContext';
import { PWAInstallButton } from '../components/common/PWAInstallButton';
import { ConnectionStatusIndicator } from '../components/status/StatusIndicators';
import { usePWAInstall } from '../hooks/usePWAInstall';
import type { ThemePreference } from '../storage/indexedDb';
import type { ConnectionStatus } from '../transport/BotTransport';
import { FakeTransport, type FakeBotScenario } from '../transport/FakeTransport';

const SCENARIOS: ReadonlyArray<{ readonly id: FakeBotScenario; readonly label: string }> = [
  { id: 'success', label: 'رد نجاح طبيعي (اكتمل الأمر بنجاح)' },
  { id: 'duplicate_3min', label: 'طلب تأكيد التكرار (خلال آخر 3 دقائق)' },
  { id: 'ooredoo_debt', label: 'تنبيه دين Ooredoo (تجاهل / تسديد)' },
  { id: 'admin_review', label: 'قيد المراجعة الإدارية (Uncertain)' },
  { id: 'admin_review_success', label: 'مراجعة إدارية متبوعة بتأكيد النجاح' },
  { id: 'admin_review_refund', label: 'مراجعة إدارية متبوعة بإرجاع الرصيد' },
  { id: 'insufficient_balance', label: 'رصيد غير كافٍ لدى البوت' },
  { id: 'operator_min_error', label: 'مبلغ أصغر من المطلوب للمشغل' },
  { id: 'unregistered_user', label: 'حساب غير مسجل لدى البوت' },
  { id: 'failed', label: 'فشل الأمر من البوت' },
  { id: 'unknown_reply', label: 'رد غير معروف الصيغة (Uncertain)' },
  { id: 'delayed_reply', label: 'رد متأخر' },
  { id: 'multi_message', label: 'ردود متعددة (انتظار ثم نجاح)' },
  { id: 'edited_message', label: 'رسالة معدّلة من البوت' },
  { id: 'duplicate_update', label: 'تحديث مكرر لنفس الرسالة' },
  { id: 'timeout', label: 'انتهاء المهلة دون رد' },
  { id: 'disconnect_during_send', label: 'انقطاع الاتصال أثناء الإرسال' },
];

export function SettingsPage() {
  const {
    transport,
    authState,
    connectionStatus,
    theme,
    setTheme,
    performLogout,
  } = useAppContext();

  const fakeTransport = transport instanceof FakeTransport ? transport : null;
  const { isInstalled, isInstallable, isIOS } = usePWAInstall();

  const [scenario, setScenario] = useState<FakeBotScenario>(
    fakeTransport?.getScenario() ?? 'success',
  );
  const [remoteLogoutFail, setRemoteLogoutFail] = useState(
    fakeTransport?.getRemoteLogoutFailure() ?? false,
  );
  const [confirmingLogout, setConfirmingLogout] = useState(false);
  const [isLoggingOut, setIsLoggingOut] = useState(false);

  const user = authState.kind === 'authenticated' ? authState.user : transport.getCurrentUser();
  const botIdentity = transport.getBotIdentity();

  const handleScenarioChange = (next: FakeBotScenario) => {
    setScenario(next);
    fakeTransport?.setScenario(next);
  };

  const handleLogout = async () => {
    setIsLoggingOut(true);
    try {
      await performLogout();
    } finally {
      setIsLoggingOut(false);
      setConfirmingLogout(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Account & Bot Info */}
      <section className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-4">
        <h2 className="text-base font-bold">معلومات الحساب والاتصال</h2>
        <dl className="divide-y divide-slate-100 dark:divide-slate-800 text-sm">
          <div className="py-3 flex items-center justify-between gap-4">
            <dt className="text-slate-500 dark:text-slate-400">الاسم المسجل</dt>
            <dd className="font-semibold">{user?.displayName ?? '—'}</dd>
          </div>
          <div className="py-3 flex items-center justify-between gap-4">
            <dt className="text-slate-500 dark:text-slate-400">معرف المستخدم</dt>
            <dd className="ltr-digits font-mono">{user?.id ?? '—'}</dd>
          </div>
          <div className="py-3 flex items-center justify-between gap-4">
            <dt className="text-slate-500 dark:text-slate-400">نوع الاتصال</dt>
            <dd className="font-medium">
              {fakeTransport ? 'وضع المحاكاة المحلي (FakeTransport)' : 'اتصال MTProto مباشر عبر المتصفح'}
            </dd>
          </div>
          <div className="py-3 flex items-center justify-between gap-4">
            <dt className="text-slate-500 dark:text-slate-400">اتصال Telegram</dt>
            <dd>
              <ConnectionStatusIndicator status={connectionStatus} />
            </dd>
          </div>
          <div className="py-3 flex items-center justify-between gap-4">
            <dt className="text-slate-500 dark:text-slate-400">البوت المعتمد</dt>
            <dd className="ltr-digits font-semibold">@{botIdentity.botUsername}</dd>
          </div>
        </dl>
      </section>

      {/* Theme Selector */}
      <section className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-4">
        <h2 className="text-base font-bold">المظهر</h2>
        <div className="grid grid-cols-3 gap-2">
          {(
            [
              { id: 'light', label: 'فاتح', Icon: Sun },
              { id: 'dark', label: 'داكن', Icon: Moon },
              { id: 'system', label: 'حسب النظام', Icon: Monitor },
            ] as ReadonlyArray<{ readonly id: ThemePreference; readonly label: string; readonly Icon: typeof Sun }>
          ).map(({ id, label, Icon }) => (
            <button
              key={id}
              type="button"
              onClick={() => void setTheme(id)}
              aria-pressed={theme === id}
              className={`min-h-[48px] px-3 py-2 rounded-xl border text-sm font-medium inline-flex items-center justify-center gap-2 cursor-pointer ${
                theme === id
                  ? 'border-emerald-700 bg-emerald-700 text-white dark:border-emerald-500 dark:bg-emerald-600'
                  : 'border-slate-200 dark:border-slate-800 hover:bg-slate-100 dark:hover:bg-slate-800'
              }`}
            >
              <Icon className="h-4 w-4" aria-hidden="true" />
              <span>{label}</span>
            </button>
          ))}
        </div>
      </section>

      {/* Manual Session Revoke Instructions */}
      <section className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-3">
        <div className="flex items-center gap-2">
          <Shield className="h-5 w-5 text-emerald-700 dark:text-emerald-400" aria-hidden="true" />
          <h2 className="text-base font-bold">إلغاء جلسة التطبيق يدوياً من Telegram</h2>
        </div>
        <ol className="list-decimal pr-5 space-y-1.5 text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
          <li>افتح تطبيق Telegram الرسمي على هاتفك أو جهازك.</li>
          <li>انتقل إلى الإعدادات (Settings) ثم الأجهزة (Devices / Active Sessions).</li>
          <li>ابحث عن جلسة هذا المتصفح ضمن الجلسات النشطة واختر إنهاء الجلسة (Terminate Session).</li>
        </ol>
      </section>

      {/* PWA Install Status */}
      <section className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-3">
        <div className="flex items-center justify-between gap-4">
          <div className="flex items-center gap-2">
            <Smartphone className="h-5 w-5 text-emerald-700 dark:text-emerald-400" aria-hidden="true" />
            <h2 className="text-base font-bold">تثبيت التطبيق على الجهاز (PWA)</h2>
          </div>
          <PWAInstallButton />
        </div>
        {isInstalled ? (
          <p className="text-sm text-emerald-700 dark:text-emerald-400 font-medium inline-flex items-center gap-2">
            <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>التطبيق مثبت ويعمل حالياً في الوضع المستقل.</span>
          </p>
        ) : isInstallable || isIOS ? (
          <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
            يمكنك تثبيت «وسيط التعبئة» على الشاشة الرئيسية لتجربة أسرع وتصفح السجل المحلي دون اتصال.
          </p>
        ) : (
          <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
            لتثبيت التطبيق من متصفحك، افتح قائمة المتصفح واختر «تثبيت التطبيق» أو «إضافة إلى الشاشة الرئيسية». يُخزن السجل المحلي وجلسة المتصفح محلياً فقط، وتُمنع العمليات المالية تلقائياً عند انقطاع الإنترنت.
          </p>
        )}
      </section>

      {/* FakeTransport QA Simulator (Active only in simulation/fallback mode) */}
      {fakeTransport && (
        <section className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-4">
          <div className="space-y-1">
            <h2 className="text-base font-bold">أدوات محاكاة البروتوكول (FakeTransport)</h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              لتجربة جميع حالات البوت الحقيقية وانقطاع الاتصال في وضع المحاكاة المحلي.
            </p>
          </div>

          <label className="block space-y-1.5">
            <span className="text-xs font-semibold text-slate-600 dark:text-slate-400">
              سيناريو رد البوت عند الإرسال القادم
            </span>
            <select
              value={scenario}
              onChange={(e) => handleScenarioChange(e.target.value as FakeBotScenario)}
              className="w-full min-h-[44px] px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
            >
              {SCENARIOS.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.label}
                </option>
              ))}
            </select>
          </label>

          <div className="space-y-2">
            <span className="text-xs font-semibold text-slate-600 dark:text-slate-400 block">
              محاكاة حالة الاتصال
            </span>
            <div className="flex flex-wrap gap-2">
              {(
                [
                  { id: 'connected', label: 'متصل' },
                  { id: 'connecting', label: 'جارٍ الاتصال' },
                  { id: 'reconnecting', label: 'إعادة الاتصال' },
                  { id: 'offline', label: 'Offline' },
                  { id: 'session_expired', label: 'انتهت الجلسة' },
                ] as ReadonlyArray<{ readonly id: ConnectionStatus; readonly label: string }>
              ).map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => fakeTransport.simulateConnectionStatus(item.id)}
                  className="min-h-[38px] px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-medium hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                >
                  {item.label}
                </button>
              ))}
            </div>
          </div>

          <label className="flex items-center gap-2.5 text-xs text-slate-700 dark:text-slate-300 cursor-pointer">
            <input
              type="checkbox"
              checked={remoteLogoutFail}
              onChange={(e) => {
                setRemoteLogoutFail(e.target.checked);
                fakeTransport.setRemoteLogoutFailure(e.target.checked);
              }}
              className="h-4 w-4 rounded border-slate-300"
            />
            <span>محاكاة فشل إلغاء التفويض من خوادم Telegram عند تسجيل الخروج</span>
          </label>
        </section>
      )}

      {/* Logout & Version */}
      <section className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="space-y-1">
          <p className="text-sm font-bold">تسجيل الخروج وإنهاء الجلسة</p>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            الإصدار <span className="ltr-digits">1.0.0</span> — عميل ويب مستقل عبر MTProto لـ{' '}
            <span className="ltr-digits">@MinoAmin_bot</span>
          </p>
        </div>

        {!confirmingLogout ? (
          <button
            type="button"
            onClick={() => setConfirmingLogout(true)}
            className="min-h-[44px] px-5 py-2.5 rounded-xl bg-rose-700 hover:bg-rose-800 text-white text-sm font-semibold inline-flex items-center justify-center gap-2 cursor-pointer whitespace-nowrap"
          >
            <LogOut className="h-4 w-4" aria-hidden="true" />
            <span>تسجيل الخروج</span>
          </button>
        ) : (
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={isLoggingOut}
              onClick={() => void handleLogout()}
              className="min-h-[44px] px-4 py-2 rounded-xl bg-rose-700 hover:bg-rose-800 text-white text-xs font-semibold cursor-pointer disabled:opacity-50"
            >
              {isLoggingOut ? 'جارٍ الإلغاء...' : 'تأكيد الخروج وحذف الجلسة'}
            </button>
            <button
              type="button"
              disabled={isLoggingOut}
              onClick={() => setConfirmingLogout(false)}
              className="min-h-[44px] px-4 py-2 rounded-xl border border-slate-300 dark:border-slate-700 text-xs font-medium cursor-pointer"
            >
              إلغاء
            </button>
          </div>
        )}
      </section>
    </div>
  );
}
