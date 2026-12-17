import {
  ArrowLeft,
  Bot,
  CreditCard,
  MessageSquare,
  RefreshCw,
  ShieldCheck,
  Smartphone,
  UserCheck,
  Wallet,
} from 'lucide-react';
import { useAppContext } from '../app/AppContext';
import {
  ConnectionStatusIndicator,
  OperationStatusBadge,
  StateNoticePanel,
} from '../components/status/StatusIndicators';
import { findBlockingUnresolvedOperation } from '../domain/deduplication';
import { OPERATOR_LABELS_AR } from '../domain/validation';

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
    operations,
    chatMessages,
    connectionStatus,
    authState,
    balanceResult,
    isFetchingBalance,
    refreshBalance,
    syncBotUpdatesAndHistory,
  } = useAppContext();
  const user = authState.kind === 'authenticated' ? authState.user : transport.getCurrentUser();
  const botIdentity = transport.getBotIdentity();
  const blockingOp = findBlockingUnresolvedOperation(operations);
  const recentOperations = operations.slice(0, 5);
  const isConnected = connectionStatus === 'connected';
  const updatesHealthError =
    transportHealth.lastUpdatesErrorAr ??
    transportHealth.lastReceiveErrorAr ??
    transportHealth.lastReconnectErrorAr;

  return (
    <div className="space-y-6">
      {/* Offline or Session Expired Notice */}
      {connectionStatus === 'offline' && (
        <StateNoticePanel
          variant="offline"
          title="الاتصال بالإنترنت غير متاح"
          description="تم إيقاف إرسال العمليات المالية في وضع عدم الاتصال. يمكنك تصفح السجل المحلي فقط حتى يعود الاتصال."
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

      {/* Unresolved Operation Alert */}
      {blockingOp && (
        <StateNoticePanel
          variant="warning"
          title="توجد عملية قيد الانتظار أو غير مؤكدة"
          description="حمايةً من تكرار التنفيذ أو تداخل ردود البوت، تم تعليق بدء عمليات مالية جديدة مؤقتاً حتى يتم التحقق من العملية المعلقة."
          actionLabel="فحص العملية في السجل"
          onAction={() => setRoute('history')}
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

        <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-2">
          <div className="flex items-center gap-2 text-xs font-medium text-slate-500 dark:text-slate-400">
            <Bot className="h-4 w-4" aria-hidden="true" />
            <span>حالة الاتصال بالبوت</span>
          </div>
          <p className="text-base font-bold text-slate-900 dark:text-slate-100">
            <span className="ltr-digits">@{botIdentity.botUsername}</span>
          </p>
          <div className="flex items-center gap-2 text-xs text-slate-600 dark:text-slate-300">
            <ShieldCheck className="h-4 w-4 text-emerald-700 dark:text-emerald-400 shrink-0" aria-hidden="true" />
            <span>
              متطابق مع المعرف الرقمي{' '}
              <span className="ltr-digits font-mono">({botIdentity.expectedBotId})</span>
            </span>
          </div>
          <div className="pt-1">
            <ConnectionStatusIndicator
              status={connectionStatus}
              isSimulated={transport.isSimulated}
              health={transportHealth}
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
              disabled={!isConnected || isFetchingBalance}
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
              يُجلب الرصيد فقط عند طلب <span className="ltr-digits font-mono">/balance</span> من البوت، وتبقى الحسابات والعمولات داخل نظام C#.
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
            onClick={() => setRoute('recharge')}
            className="text-right rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 hover:border-emerald-600 dark:hover:border-emerald-500 transition-colors flex items-center justify-between gap-4 cursor-pointer"
          >
            <div className="space-y-1.5">
              <div className="inline-flex items-center gap-2 text-emerald-700 dark:text-emerald-400 font-semibold text-sm">
                <Smartphone className="h-5 w-5" aria-hidden="true" />
                <span>تعبئة رصيد الهاتف (Flexy)</span>
              </div>
              <p className="text-sm text-slate-600 dark:text-slate-300">
                إرسال أمر تعبئة مباشر لـ Ooredoo أو Mobilis أو Djezzy مع المراجعة قبل الإرسال.
              </p>
            </div>
            <ArrowLeft className="h-5 w-5 text-slate-400 shrink-0" aria-hidden="true" />
          </button>

          <button
            type="button"
            onClick={() => setRoute('internet_cards')}
            className="text-right rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 hover:border-emerald-600 dark:hover:border-emerald-500 transition-colors flex items-center justify-between gap-4 cursor-pointer"
          >
            <div className="space-y-1.5">
              <div className="inline-flex items-center gap-2 text-emerald-700 dark:text-emerald-400 font-semibold text-sm">
                <CreditCard className="h-5 w-5" aria-hidden="true" />
                <span>بطاقات الإنترنت (Carte Internet)</span>
              </div>
              <p className="text-sm text-slate-600 dark:text-slate-300">
                شراء بطاقات ADSL أو Fibre أو 4G عبر أزرار البوت التفاعلية مع حجب الأكواد افتراضياً.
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
        </div>
      </section>

      {/* Recent Local Operations */}
      <section className="space-y-3">
        <div className="flex items-center justify-between gap-4">
          <h2 className="text-base font-bold text-slate-900 dark:text-slate-100">
            ملخص آخر العمليات المحلية
          </h2>
          {operations.length > 0 && (
            <button
              type="button"
              onClick={() => setRoute('history')}
              className="text-xs font-semibold text-emerald-700 dark:text-emerald-400 hover:underline cursor-pointer"
            >
              عرض السجل الكامل
            </button>
          )}
        </div>

        {recentOperations.length === 0 ? (
          <StateNoticePanel
            variant="empty"
            title="لا توجد عمليات مسجلة محلياً بعد"
            description="يُحفظ هنا ملخص العمليات المنفذة عبر هذا المتصفح فقط لتسهيل المراجعة، بينما يبقى سجل محادثة البوت هو المرجع الأساسي."
            actionLabel="بدء تعبئة رصيد"
            onAction={() => setRoute('recharge')}
          />
        ) : (
          <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 divide-y divide-slate-100 dark:divide-slate-800">
            {recentOperations.map((op) => (
              <div
                key={op.id}
                className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
              >
                <div className="space-y-1">
                  <div className="flex flex-wrap items-center gap-2 text-sm font-semibold text-slate-900 dark:text-slate-100">
                    <span>
                      {op.serviceType === 'recharge'
                        ? 'تعبئة رصيد'
                        : `بطاقة إنترنت (${op.cardType ?? 'ADSL'})`}
                    </span>
                    <span aria-hidden="true">·</span>
                    <span>
                      {op.serviceType === 'recharge'
                        ? OPERATOR_LABELS_AR[op.operator]
                        : op.offerLabel ?? ''}
                    </span>
                    {op.phoneNumber && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span className="ltr-digits">{op.phoneNumber}</span>
                      </>
                    )}
                    {op.botOrderId !== undefined && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span className="ltr-digits text-xs text-slate-500">#{op.botOrderId}</span>
                      </>
                    )}
                  </div>
                  <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
                    <span className="tabular-nums">{formatDateTime(op.createdAt)}</span>
                    <span aria-hidden="true">·</span>
                    <span>{op.statusSummaryAr}</span>
                  </div>
                </div>

                <div className="flex items-center justify-between sm:justify-end gap-4 shrink-0">
                  {op.amount !== undefined && (
                    <span className="text-sm font-bold text-slate-900 dark:text-slate-100">
                      <span className="ltr-digits">{op.amount}</span> دج
                    </span>
                  )}
                  <OperationStatusBadge status={op.status} />
                </div>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
