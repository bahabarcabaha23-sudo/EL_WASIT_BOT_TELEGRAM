import { AlertTriangle, Bot, ShieldCheck, X } from 'lucide-react';
import { useEffect, useState } from 'react';
import type { CommandClassification } from '../../domain/commandSafety';

export interface FinancialConfirmDialogProps {
  readonly open: boolean;
  readonly commandText: string;
  readonly classification: CommandClassification;
  readonly botDisplayName: string;
  readonly botUsername: string | null;
  readonly botId: number;
  readonly isDuplicate: boolean;
  readonly duplicateMinutesAgo?: number;
  readonly isSimulated?: boolean;
  readonly onConfirm: () => void;
  readonly onCancel: () => void;
}

export function FinancialConfirmDialog({
  open,
  commandText,
  classification,
  botDisplayName,
  botUsername,
  botId,
  isDuplicate,
  duplicateMinutesAgo,
  isSimulated,
  onConfirm,
  onCancel,
}: FinancialConfirmDialogProps) {
  const [duplicateAcknowledged, setDuplicateAcknowledged] = useState(false);

  useEffect(() => {
    setDuplicateAcknowledged(false);
  }, [open, commandText, isDuplicate]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onCancel();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onCancel]);

  if (!open) return null;

  const confirmDisabled = isDuplicate && !duplicateAcknowledged;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/60 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-labelledby="financial-confirm-title"
    >
      <div className="w-full max-w-lg rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-xl p-6 space-y-5">
        <div className="flex items-start justify-between gap-3">
          <div className="space-y-1">
            <h2
              id="financial-confirm-title"
              className="text-base font-bold text-slate-900 dark:text-slate-100"
            >
              مراجعة وتأكيد إرسال أمر مالي
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              تحقق من تفاصيل العملية وهوية البوت المستهدف قبل الإرسال النهائي.
            </p>
          </div>
          <button
            type="button"
            onClick={onCancel}
            aria-label="إغلاق نافذة التأكيد"
            className="min-h-[36px] min-w-[36px] rounded-lg border border-slate-200 dark:border-slate-800 inline-flex items-center justify-center text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        {/* Verified Target Bot Card */}
        <div className="rounded-xl border border-emerald-200 dark:border-emerald-900/60 bg-emerald-50/60 dark:bg-emerald-950/25 p-4 space-y-1.5">
          <div className="flex items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-800 dark:text-emerald-300">
              <Bot className="h-4 w-4" aria-hidden="true" />
              <span>البوت المستهدف (متحقق منه)</span>
            </span>
            <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-emerald-700 dark:text-emerald-400">
              <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />
              <span>{isSimulated ? 'محاكاة' : 'ID موثق'}</span>
            </span>
          </div>
          <p className="text-sm font-bold text-slate-900 dark:text-slate-100">{botDisplayName}</p>
          <p className="text-xs text-slate-600 dark:text-slate-300 flex flex-wrap items-center gap-2">
            {botUsername && <span className="ltr-digits font-mono">@{botUsername}</span>}
            <span aria-hidden="true">·</span>
            <span className="ltr-digits font-mono">ID: {botId}</span>
          </p>
        </div>

        {/* Command Summary */}
        <dl className="divide-y divide-slate-100 dark:divide-slate-800 text-sm rounded-xl border border-slate-200 dark:border-slate-800 px-4">
          <div className="py-2.5 flex items-center justify-between gap-4">
            <dt className="text-xs text-slate-500 dark:text-slate-400">نوع الأمر</dt>
            <dd className="font-semibold text-slate-900 dark:text-slate-100">
              {classification.kind === 'recharge'
                ? 'طلب تعبئة رصيد'
                : classification.kind === 'internet_card'
                  ? 'طلب بطاقة إنترنت'
                  : 'أمر تفاعلي'}
            </dd>
          </div>
          {classification.phone && (
            <div className="py-2.5 flex items-center justify-between gap-4">
              <dt className="text-xs text-slate-500 dark:text-slate-400">رقم الهاتف</dt>
              <dd className="ltr-digits font-mono font-semibold">{classification.phone}</dd>
            </div>
          )}
          {classification.operatorLabel && (
            <div className="py-2.5 flex items-center justify-between gap-4">
              <dt className="text-xs text-slate-500 dark:text-slate-400">المشغل</dt>
              <dd className="font-semibold">{classification.operatorLabel}</dd>
            </div>
          )}
          {classification.amount !== undefined && (
            <div className="py-2.5 flex items-center justify-between gap-4">
              <dt className="text-xs text-slate-500 dark:text-slate-400">المبلغ</dt>
              <dd className="font-bold text-emerald-700 dark:text-emerald-400">
                <span className="ltr-digits">{classification.amount}</span> دج
              </dd>
            </div>
          )}
          <div className="py-2.5 flex items-center justify-between gap-4">
            <dt className="text-xs text-slate-500 dark:text-slate-400">النص المرسل للبوت</dt>
            <dd
              dir="auto"
              className="font-mono text-xs rounded-md bg-slate-100 dark:bg-slate-800 px-2 py-1 [unicode-bidi:plaintext]"
            >
              {commandText}
            </dd>
          </div>
        </dl>

        {/* Duplicate Warning */}
        {isDuplicate && (
          <div
            role="alert"
            className="rounded-xl border border-amber-300 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/30 p-4 space-y-2.5 text-xs text-amber-900 dark:text-amber-200"
          >
            <div className="flex items-start gap-2">
              <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5" aria-hidden="true" />
              <p className="leading-relaxed font-medium">
                تنبيه تكرار محتمل: أُرسل أمر مطابق لهذا البوت{' '}
                {duplicateMinutesAgo !== undefined && duplicateMinutesAgo > 0
                  ? `قبل ${duplicateMinutesAgo} دقيقة`
                  : 'قبل لحظات'}.
                تأكد من أنك لا تكرر نفس الطلب بالخطأ.
              </p>
            </div>
            <label className="flex items-start gap-2 cursor-pointer font-semibold">
              <input
                type="checkbox"
                checked={duplicateAcknowledged}
                onChange={(e) => setDuplicateAcknowledged(e.target.checked)}
                className="mt-0.5 h-4 w-4 rounded border-amber-400 text-amber-700"
              />
              <span>أدرك أنه طلب مكرر وأؤكد إرساله مجدداً عن قصد.</span>
            </label>
          </div>
        )}

        <div className="flex flex-wrap items-center justify-end gap-2 pt-1">
          <button
            type="button"
            onClick={onCancel}
            className="min-h-[44px] px-4 py-2 rounded-xl border border-slate-300 dark:border-slate-700 text-sm font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
          >
            إلغاء
          </button>
          <button
            type="button"
            disabled={confirmDisabled}
            onClick={onConfirm}
            className="min-h-[44px] px-5 py-2 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white text-sm font-semibold disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
          >
            تأكيد وإرسال للبوت
          </button>
        </div>
      </div>
    </div>
  );
}
