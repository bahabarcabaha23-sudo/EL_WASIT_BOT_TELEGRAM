import {
  ArrowLeft,
  Bot,
  MessageSquare,
  RefreshCw,
  Settings,
  ShieldCheck,
  UserCheck,
  Wallet,
} from 'lucide-react';
import { useAppContext } from '../app/AppContext';
import {
  ConnectionStatusIndicator,
  ModeIndicatorBanner,
  StateNoticePanel,
} from '../components/status/StatusIndicators';

function formatDateTime(ts: number): string {
  return new Intl.DateTimeFormat('ar-DZ', {
    dateStyle: 'short',
    timeStyle: 'short',
    numberingSystem: 'latn',
  }).format(ts);
}

export function DashboardPage() {
  const {
    setRoute,
    transport,
    transportHealth,
    chatMessages,
    connectionStatus,
    authState,
    balanceResult,
    isFetchingBalance,
    refreshBalance,
    syncBotUpdatesAndHistory,
    selectedBot,
    hasVerifiedBot,
  } = useAppContext();
  const user = authState.kind === 'authenticated' ? authState.user : transport.getCurrentUser();
  const isConnected = connectionStatus === 'connected';
  const updatesHealthError =
    transportHealth.lastUpdatesErrorAr ??
    transportHealth.lastReceiveErrorAr ??
    transportHealth.lastReconnectErrorAr;

  return (
    <div className="space-y-6">
      <ModeIndicatorBanner isSimulated={Boolean(transport.isSimulated)} />

      {!hasVerifiedBot && (
        <StateNoticePanel
          variant="warning"
          title="لم يتم اختيار بوت التعبئة بعد"
          description="اختر بوت التعبئة من محادثاتك أو عبر البحث في Telegram وتحقق من معرفه الرقمي قبل الاستعلام عن الرصيد أو إرسال أي أمر."
          actionLabel="اختيار البوت الآن"
          onAction={() => setRoute('bot_selection')}
        />
      )}
      {/* Offline or Session Expired Notice */}
      {connectionStatus === 'offline' && (
        <StateNoticePanel
          variant="offline"
          title="الاتصال بالإنترنت غير متاح"
          description="الاتصال بالبوت متوقف في وضع عدم الاتصال. يمكنك تصفح سجل محادثة البوت المحلي فقط حتى يعود الاتصال."
        />
      )}

      {connectionStatus === 'session_expired' && (
        <StateNoticePanel
          variant="session_expired"
          title="انتهت صلاحية جلسة Telegram"
          description="يرجى تسجيل الخروج وإعادة ربط حسابك الشخصي للمتابعة بأمان."
          actionLabel="الانتقال إلى الإعدادات"
          onAction={() => setRoute('settings')}
        />
      )}

      {updatesHealthError && connectionStatus !== 'session_expired' && (
        <StateNoticePanel
          variant="warning"
          title="خلل في استقبال تحديثات البوت"
          description={updatesHealthError}
          actionLabel="إعادة الاتصال والمزامنة"
          onAction={() => void syncBotUpdatesAndHistory()}
        />
      )}

      {/* Account, Bot Identity & Balance Inquiry Grid */}
      <section className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-2">
          <div className="flex items-center gap-2 text-xs font-medium text-slate-500 dark:text-slate-400">
            <UserCheck className="h-4 w-4" aria-hidden="true" />
            <span>حساب Telegram المسجل</span>
          </div>
          <p className="text-base font-bold text-slate-900 dark:text-slate-100">
            {user?.displayName ?? 'غير محدد'}
          </p>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            {user?.username ? (
              <span className="ltr-digits">@{user.username}</span>
            ) : (
              <span className="ltr-digits">ID: {user?.id ?? '—'}</span>
            )}
          </p>
        </div>

        <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-xs font-medium text-slate-500 dark:text-slate-400">
              <Bot className="h-4 w-4" aria-hidden="true" />
              <span>بوت التعبئة المختار</span>
            </div>
            <button
              type="button"
              onClick={() => setRoute('bot_selection')}
              className="text-xs font-semibold text-emerald-700 dark:text-emerald-400 hover:underline cursor-pointer whitespace-nowrap"
            >
              {hasVerifiedBot ? 'تغيير البوت' : 'اختيار بوت'}
            </button>
          </div>
          {hasVerifiedBot && selectedBot ? (
            <>
              <p className="text-base font-bold text-slate-900 dark:text-slate-100 truncate">
                {selectedBot.displayName}
              </p>
              <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-slate-600 dark:text-slate-300">
                <ShieldCheck className="h-4 w-4 text-emerald-700 dark:text-emerald-400 shrink-0" aria-hidden="true" />
                {selectedBot.username && (
                  <span dir="ltr" className="ltr-digits font-mono">
                    @{selectedBot.username}
                  </span>
                )}
                <span className="ltr-digits font-mono">(ID: {selectedBot.id})</span>
              </div>
            </>
          ) : (
            <p className="text-sm font-semibold text-amber-700 dark:text-amber-400">
              لم يُختر بوت بعد
            </p>
          )}
          <div className="pt-0.5">
            <ConnectionStatusIndicator
              status={connectionStatus}
              isSimulated={transport.isSimulated}
              health={transportHealth}
              hasSelectedBot={hasVerifiedBot}
            />
          </div>
        </div>

        <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-xs font-medium text-slate-500 dark:text-slate-400">
              <Wallet className="h-4 w-4" aria-hidden="true" />
              <span>الرصيد لدى البوت</span>
            </div>
            <button
              type="button"
              disabled={!isConnected || !hasVerifiedBot || isFetchingBalance}
              onClick={() => void refreshBalance()}
              className="min-h-[34px] px-2.5 py-1 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50 whitespace-nowrap"
            >
              <RefreshCw
                className={`h-3.5 w-3.5 ${isFetchingBalance ? 'animate-spin' : ''}`}
                aria-hidden="true"
              />
              <span>
                {isFetchingBalance ? (
                  'جارٍ الاستعلام...'
                ) : (
                  <>
                    استعلام <span className="ltr-digits">/balance</span>
                  </>
                )}
              </span>
            </button>
          </div>

          {balanceResult ? (
            balanceResult.ok ? (
              <div className="space-y-1">
                <p className="text-lg font-bold text-emerald-700 dark:text-emerald-400">
                  <span className="ltr-digits">{balanceResult.balance}</span> دج
                </p>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  آخر تحديث من البوت: <span className="tabular-nums">{formatDateTime(balanceResult.receivedAt)}</span>
                </p>
              </div>
            ) : (
              <div className="space-y-1.5">
                <p className="text-xs font-medium text-rose-600 dark:text-rose-400 leading-relaxed">
                  {balanceResult.errorMessageAr}
                </p>
                {balanceResult.rawText && (
                  <p className="text-xs font-mono rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/60 p-2 text-slate-800 dark:text-slate-200 whitespace-pre-line break-words">
                    {balanceResult.rawText}
                  </p>
                )}
              </div>
            )
          ) : (
            <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
              يُجلب الرصيد مباشرة من البوت المختار عند طلب <span className="ltr-digits font-mono">/balance</span>، ولا يُنشئ التطبيق نظام أرصدة موازٍ.
            </p>
          )}
        </div>
      </section>

      {/* Primary Services */}
      <section className="space-y-3">
        <h2 className="text-base font-bold text-slate-900 dark:text-slate-100">الخدمات الأساسية</h2>
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <button
            type="button"
            onClick={() => setRoute('bot_selection')}
            className="text-right rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 hover:border-emerald-600 dark:hover:border-emerald-500 transition-colors flex items-center justify-between gap-4 cursor-pointer"
          >
            <div className="space-y-1.5">
              <div className="inline-flex items-center gap-2 text-emerald-700 dark:text-emerald-400 font-semibold text-sm">
                <Bot className="h-5 w-5" aria-hidden="true" />
                <span>اختيار بوت التعبئة</span>
              </div>
              <p className="text-sm text-slate-600 dark:text-slate-300">
                اختر البوت من محادثاتك أو عبر البحث في Telegram مع التحقق من معرفه الرقمي.
              </p>
            </div>
            <ArrowLeft className="h-5 w-5 text-slate-400 shrink-0" aria-hidden="true" />
          </button>
          <button
            type="button"
            onClick={() => setRoute('bot_mirror')}
            className="text-right rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 hover:border-emerald-600 dark:hover:border-emerald-500 transition-colors flex items-center justify-between gap-4 cursor-pointer"
          >
            <div className="space-y-1.5">
              <div className="inline-flex items-center gap-2 text-emerald-700 dark:text-emerald-400 font-semibold text-sm">
                <MessageSquare className="h-5 w-5" aria-hidden="true" />
                <span>محادثة البوت المباشرة</span>
              </div>
              <p className="text-sm text-slate-600 dark:text-slate-300">
                متابعة جميع رسائل وأزرار البوت ({chatMessages.length} رسالة محفوظة محلياً) في الوقت الفعلي.
              </p>
            </div>
            <ArrowLeft className="h-5 w-5 text-slate-400 shrink-0" aria-hidden="true" />
          </button>

          <button
            type="button"
            onClick={() => setRoute('settings')}
            className="text-right rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 hover:border-emerald-600 dark:hover:border-emerald-500 transition-colors flex items-center justify-between gap-4 cursor-pointer"
          >
            <div className="space-y-1.5">
              <div className="inline-flex items-center gap-2 text-emerald-700 dark:text-emerald-400 font-semibold text-sm">
                <Settings className="h-5 w-5" aria-hidden="true" />
                <span>إعدادات الحسابات والاتصال</span>
              </div>
              <p className="text-sm text-slate-600 dark:text-slate-300">
                إدارة حسابات Telegram، إعدادات API، المظهر، ومراقبة حالة الاتصال بالبوت.
              </p>
            </div>
            <ArrowLeft className="h-5 w-5 text-slate-400 shrink-0" aria-hidden="true" />
          </button>
        </div>
      </section>
    </div>
  );
}
