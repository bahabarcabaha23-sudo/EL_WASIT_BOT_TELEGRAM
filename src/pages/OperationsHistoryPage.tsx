import { AlertTriangle, CheckCircle2, Info, Search, X, XCircle } from 'lucide-react';
import { useMemo, useState } from 'react';
import { useAppContext } from '../app/AppContext';
import { MaskedCodeBox } from '../components/security/MaskedCodeBox';
import { BotPromptCard } from '../components/status/BotPromptCard';
import {
  OperationStatusBadge,
  StateNoticePanel,
} from '../components/status/StatusIndicators';
import type { FinancialOperation, OperationStatus, ServiceType } from '../domain/types';
import { OPERATOR_LABELS_AR } from '../domain/validation';

type DateFilter = 'all' | 'today' | 'last_7_days';
type StatusFilter = 'all' | 'success' | 'failed' | 'uncertain' | 'pending' | 'cancelled';

function formatDateTime(ts: number): string {
  return new Intl.DateTimeFormat('ar-DZ', {
    dateStyle: 'medium',
    timeStyle: 'short',
    numberingSystem: 'latn',
  }).format(ts);
}

function matchesStatusFilter(status: OperationStatus, filter: StatusFilter): boolean {
  switch (filter) {
    case 'all':
      return true;
    case 'success':
      return status === 'success';
    case 'failed':
      return status === 'failed';
    case 'uncertain':
      return status === 'uncertain' || status === 'send_attempted_unknown';
    case 'pending':
      return status === 'draft' || status === 'confirming' || status === 'sending' || status === 'awaiting';
    case 'cancelled':
      return status === 'cancelled_before_send';
  }
}

export function OperationsHistoryPage() {
  const {
    operations,
    chatManager,
    chatMessages,
    manager,
    connectionStatus,
    setRoute,
  } = useAppContext();

  const [dateFilter, setDateFilter] = useState<DateFilter>('all');
  const [serviceFilter, setServiceFilter] = useState<'all' | ServiceType>('all');
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all');
  const [selectedOpId, setSelectedOpId] = useState<string | null>(null);
  const [showSyncedBotMessages, setShowSyncedBotMessages] = useState(false);
  const [loadingBotMessages, setLoadingBotMessages] = useState(false);

  const filteredOperations = useMemo(() => {
    const now = Date.now();
    const startOfToday = new Date();
    startOfToday.setHours(0, 0, 0, 0);

    return operations.filter((op) => {
      if (serviceFilter !== 'all' && op.serviceType !== serviceFilter) return false;
      if (!matchesStatusFilter(op.status, statusFilter)) return false;
      if (dateFilter === 'today' && op.createdAt < startOfToday.getTime()) return false;
      if (dateFilter === 'last_7_days' && now - op.createdAt > 7 * 24 * 60 * 60 * 1000) return false;
      return true;
    });
  }, [dateFilter, operations, serviceFilter, statusFilter]);

  const recentIncomingMessages = useMemo(
    () => chatMessages.filter((m) => m.direction === 'incoming').slice(-15),
    [chatMessages],
  );

  const selectedOp: FinancialOperation | null = selectedOpId
    ? operations.find((op) => op.id === selectedOpId) ?? null
    : null;

  const handleCheckBotHistory = async () => {
    setLoadingBotMessages(true);
    try {
      await chatManager.syncHistory({
        reason: 'manual',
        limit: 30,
        force: true,
      });
      await manager.reconcileWithBotHistory();
      setShowSyncedBotMessages(true);
    } finally {
      setLoadingBotMessages(false);
    }
  };

  const handleManualResolve = async (outcome: 'success' | 'failed') => {
    if (!selectedOp) return;
    await manager.resolveUncertainManually(
      selectedOp.id,
      outcome,
      outcome === 'success'
        ? 'تم تأكيد نجاح العملية يدوياً بعد مراجعة محادثة البوت.'
        : 'تم تأكيد فشل أو عدم تنفيذ العملية يدوياً بعد مراجعة محادثة البوت.',
    );
  };

  return (
    <div className="space-y-6">
      {/* Local vs Authoritative Bot Log Distinction */}
      <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 flex items-start gap-3 text-xs text-slate-600 dark:text-slate-300">
        <Info className="h-4 w-4 shrink-0 mt-0.5 text-slate-500" aria-hidden="true" />
        <p className="leading-relaxed">
          هذا السجل محفوظ محلياً في متصفحك لتسهيل المتابعة فقط ولا يُعد قاعدة بيانات رسمية.
          المرجع الأساسي والرسمي لحالة العمليات هو محادثة البوت <span className="ltr-digits font-semibold">@MinoAmin_bot</span> ونظام <span dir="ltr" className="inline-block font-semibold">C#</span>.
        </p>
      </div>

      {/* Filters */}
      <section className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 grid grid-cols-1 sm:grid-cols-3 gap-3">
        <label className="block space-y-1">
          <span className="text-xs font-medium text-slate-500 dark:text-slate-400">التاريخ</span>
          <select
            value={dateFilter}
            onChange={(e) => setDateFilter(e.target.value as DateFilter)}
            className="w-full min-h-[44px] px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
          >
            <option value="all">جميع التواريخ</option>
            <option value="today">اليوم</option>
            <option value="last_7_days">آخر 7 أيام</option>
          </select>
        </label>

        <label className="block space-y-1">
          <span className="text-xs font-medium text-slate-500 dark:text-slate-400">نوع العملية</span>
          <select
            value={serviceFilter}
            onChange={(e) => setServiceFilter(e.target.value as 'all' | ServiceType)}
            className="w-full min-h-[44px] px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
          >
            <option value="all">جميع الخدمات</option>
            <option value="recharge">تعبئة رصيد</option>
            <option value="internet_card">بطاقات الإنترنت</option>
          </select>
        </label>

        <label className="block space-y-1">
          <span className="text-xs font-medium text-slate-500 dark:text-slate-400">الحالة</span>
          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value as StatusFilter)}
            className="w-full min-h-[44px] px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
          >
            <option value="all">جميع الحالات</option>
            <option value="success">ناجحة</option>
            <option value="failed">فاشلة</option>
            <option value="uncertain">غير مؤكدة</option>
            <option value="pending">قيد الانتظار</option>
            <option value="cancelled">ملغاة قبل الإرسال</option>
          </select>
        </label>
      </section>

      {/* Operations List */}
      {filteredOperations.length === 0 ? (
        <StateNoticePanel
          variant="empty"
          title="لا توجد عمليات مطابقة للتصفية الحالية"
          description="جرّب تغيير خيارات التصفية أو ابدأ عملية جديدة."
          actionLabel="الانتقال لتعبئة الرصيد"
          onAction={() => setRoute('recharge')}
        />
      ) : (
        <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 divide-y divide-slate-100 dark:divide-slate-800">
          {filteredOperations.map((op) => {
            const isUncertain = op.status === 'uncertain' || op.status === 'send_attempted_unknown';
            return (
              <div
                key={op.id}
                className={`p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 ${
                  isUncertain ? 'bg-amber-50/50 dark:bg-amber-950/20' : ''
                }`}
              >
                <div className="space-y-1">
                  <div className="flex flex-wrap items-center gap-2 text-sm font-semibold">
                    <span>
                      {op.serviceType === 'recharge'
                        ? 'تعبئة رصيد'
                        : `بطاقة إنترنت (${op.cardType ?? 'ADSL'})`}
                    </span>
                    {op.serviceType === 'recharge' && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span>{OPERATOR_LABELS_AR[op.operator]}</span>
                      </>
                    )}
                    {op.phoneNumber && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span className="ltr-digits">{op.phoneNumber}</span>
                      </>
                    )}
                    {op.amount !== undefined && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span>
                          <span className="ltr-digits">{op.amount}</span> دج
                        </span>
                      </>
                    )}
                  </div>
                  <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
                    <span className="tabular-nums">{formatDateTime(op.createdAt)}</span>
                    {op.botOrderId !== undefined && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span>
                          أمر <span className="ltr-digits">#{op.botOrderId}</span>
                        </span>
                      </>
                    )}
                    <span aria-hidden="true">·</span>
                    <span>{op.statusSummaryAr}</span>
                  </div>
                </div>

                <div className="flex items-center justify-between sm:justify-end gap-3 shrink-0">
                  <OperationStatusBadge status={op.status} />
                  <button
                    type="button"
                    onClick={() => {
                      setSelectedOpId(op.id);
                      setShowSyncedBotMessages(false);
                    }}
                    className="min-h-[40px] px-3 py-1.5 rounded-xl border border-slate-300 dark:border-slate-700 text-xs font-medium hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer whitespace-nowrap"
                  >
                    التفاصيل
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Operation Details Modal */}
      {selectedOp && (
        <div
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-950/60 backdrop-blur-xs p-0 sm:p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="op-detail-title"
        >
          <div className="w-full sm:max-w-lg max-h-[90vh] overflow-y-auto rounded-t-3xl sm:rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 shadow-xl space-y-5">
            <div className="flex items-center justify-between gap-4">
              <h2 id="op-detail-title" className="text-lg font-bold">
                تفاصيل العملية
              </h2>
              <button
                type="button"
                onClick={() => setSelectedOpId(null)}
                aria-label="إغلاق تفاصيل العملية"
                className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="flex items-center justify-between">
              <span className="text-xs text-slate-500 dark:text-slate-400">الحالة الحالية</span>
              <OperationStatusBadge status={selectedOp.status} />
            </div>

            <dl className="divide-y divide-slate-100 dark:divide-slate-800 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/60 px-4 text-sm">
              <div className="py-2.5 flex justify-between gap-4">
                <dt className="text-slate-500">التاريخ</dt>
                <dd className="tabular-nums font-medium">{formatDateTime(selectedOp.createdAt)}</dd>
              </div>
              <div className="py-2.5 flex justify-between gap-4">
                <dt className="text-slate-500">الخدمة</dt>
                <dd className="font-medium">
                  {selectedOp.serviceType === 'recharge'
                    ? 'تعبئة رصيد'
                    : `بطاقة إنترنت (${selectedOp.cardType ?? 'ADSL'})`}
                </dd>
              </div>
              {selectedOp.serviceType === 'recharge' && (
                <div className="py-2.5 flex justify-between gap-4">
                  <dt className="text-slate-500">المتعامل</dt>
                  <dd className="font-medium">{OPERATOR_LABELS_AR[selectedOp.operator]}</dd>
                </div>
              )}
              {selectedOp.phoneNumber && (
                <div className="py-2.5 flex justify-between gap-4">
                  <dt className="text-slate-500">رقم الهاتف</dt>
                  <dd className="ltr-digits font-semibold">{selectedOp.phoneNumber}</dd>
                </div>
              )}
              {selectedOp.amount !== undefined && (
                <div className="py-2.5 flex justify-between gap-4">
                  <dt className="text-slate-500">المبلغ</dt>
                  <dd className="font-semibold">
                    <span className="ltr-digits">{selectedOp.amount}</span> دج
                  </dd>
                </div>
              )}
              {selectedOp.botOrderId !== undefined && (
                <div className="py-2.5 flex justify-between gap-4">
                  <dt className="text-slate-500">رقم أمر البوت</dt>
                  <dd className="ltr-digits font-mono font-semibold">#{selectedOp.botOrderId}</dd>
                </div>
              )}
              {selectedOp.outgoingMessageId !== undefined && (
                <div className="py-2.5 flex justify-between gap-4">
                  <dt className="text-slate-500">معرف الرسالة المرسلة</dt>
                  <dd className="ltr-digits font-mono">{selectedOp.outgoingMessageId}</dd>
                </div>
              )}
            </dl>

            <p className="text-sm text-slate-700 dark:text-slate-300 leading-relaxed">
              {selectedOp.statusSummaryAr}
            </p>

            {selectedOp.pendingBotPrompt && (
              <BotPromptCard
                prompt={selectedOp.pendingBotPrompt}
                disabled={connectionStatus !== 'connected'}
                onSelectButton={async (button) => {
                  await manager.respondToBotPrompt(selectedOp.id, button);
                }}
              />
            )}

            {selectedOp.sensitiveCardCode && (
              <MaskedCodeBox code={selectedOp.sensitiveCardCode} />
            )}

            {selectedOp.rawBotReplies.length > 0 && (
              <div className="rounded-xl border border-slate-200 dark:border-slate-800 p-3 space-y-1.5">
                <span className="text-xs font-semibold text-slate-500 dark:text-slate-400 block">
                  ردود البوت المستلمة:
                </span>
                {selectedOp.rawBotReplies.map((r, i) => (
                  <p key={i} className="text-xs font-mono break-words whitespace-pre-line text-slate-800 dark:text-slate-200">
                    {r}
                  </p>
                ))}
              </div>
            )}

            {/* Verification tools for Uncertain / Pending operations */}
            {(selectedOp.status === 'uncertain' || selectedOp.status === 'send_attempted_unknown') && (
              <div className="rounded-xl border border-amber-300 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/30 p-4 space-y-3">
                <div className="flex items-start gap-2 text-amber-800 dark:text-amber-300">
                  <AlertTriangle className="h-5 w-5 shrink-0 mt-0.5" aria-hidden="true" />
                  <p className="text-xs leading-relaxed">
                    عملية غير مؤكدة: راجع سجل محادثة البوت أولاً ولا تعد إرسال الطلب تلقائياً.
                    بعد التحقق من محادثة البوت يمكنك تحديث حالتها يدوياً هنا.
                  </p>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => void handleCheckBotHistory()}
                    disabled={loadingBotMessages}
                    className="min-h-[40px] px-3 py-2 rounded-lg border border-amber-400 dark:border-amber-700 bg-white dark:bg-slate-900 text-xs font-semibold inline-flex items-center justify-center gap-2 cursor-pointer"
                  >
                    <Search className="h-4 w-4" aria-hidden="true" />
                    <span>{loadingBotMessages ? 'جارٍ الجلب...' : 'مزامنة وفحص رسائل البوت'}</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      setSelectedOpId(null);
                      setRoute('bot_mirror');
                    }}
                    className="min-h-[40px] px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-semibold inline-flex items-center justify-center gap-2 cursor-pointer"
                  >
                    <span>فتح محادثة البوت الكاملة</span>
                  </button>
                </div>

                {showSyncedBotMessages && (
                  <div className="rounded-lg bg-white dark:bg-slate-950 p-3 border border-slate-200 dark:border-slate-800 space-y-1.5 max-h-40 overflow-y-auto">
                    {recentIncomingMessages.length === 0 ? (
                      <p className="text-xs text-slate-500">لا توجد رسائل حديثة متاحة من البوت.</p>
                    ) : (
                      recentIncomingMessages.map((msg) => (
                        <div key={msg.key} className="text-xs border-b border-slate-100 dark:border-slate-800 pb-1 last:border-0">
                          <span className="font-mono text-slate-500 ltr-digits">#{msg.messageId ?? '—'}: </span>
                          <span className="whitespace-pre-line">{msg.text}</span>
                        </div>
                      ))
                    )}
                  </div>
                )}

                <div className="grid grid-cols-2 gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => void handleManualResolve('success')}
                    className="min-h-[40px] px-3 py-2 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer"
                  >
                    <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
                    <span>تأكيد النجاح</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleManualResolve('failed')}
                    className="min-h-[40px] px-3 py-2 rounded-lg bg-rose-700 hover:bg-rose-800 text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer"
                  >
                    <XCircle className="h-4 w-4" aria-hidden="true" />
                    <span>تأكيد الفشل</span>
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
