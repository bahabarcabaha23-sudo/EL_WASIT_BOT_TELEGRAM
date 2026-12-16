import { AlertTriangle, X } from 'lucide-react';
import { useEffect, useState } from 'react';
import type { DuplicateWarning } from '../../domain/deduplication';

interface ConfirmDialogProps {
  readonly open: boolean;
  readonly title: string;
  readonly details: ReadonlyArray<{ readonly label: string; readonly value: string; readonly ltr?: boolean }>;
  readonly duplicateWarning: DuplicateWarning | null;
  readonly isSubmitting: boolean;
  readonly errorMessage?: string | null;
  readonly onConfirm: (acknowledgeDuplicate: boolean) => Promise<void>;
  readonly onCancel: () => void;
}

export function ConfirmDialog({
  open,
  title,
  details,
  duplicateWarning,
  isSubmitting,
  errorMessage,
  onConfirm,
  onCancel,
}: ConfirmDialogProps) {
  const [ackDuplicate, setAckDuplicate] = useState(false);

  useEffect(() => {
    setAckDuplicate(false);
  }, [open, duplicateWarning]);

  if (!open) return null;

  const canConfirm = !isSubmitting && (!duplicateWarning || ackDuplicate);

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-950/60 backdrop-blur-xs p-0 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="confirm-dialog-title"
    >
      <div className="w-full sm:max-w-md rounded-t-3xl sm:rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 shadow-xl space-y-5">
        <div className="flex items-center justify-between gap-4">
          <h2
            id="confirm-dialog-title"
            className="text-lg font-bold text-slate-900 dark:text-slate-100"
          >
            {title}
          </h2>
          <button
            type="button"
            onClick={onCancel}
            disabled={isSubmitting}
            aria-label="إغلاق نافذة التأكيد"
            className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer disabled:opacity-50"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <dl className="divide-y divide-slate-100 dark:divide-slate-800 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/60 px-4">
          {details.map((row) => (
            <div key={row.label} className="py-3 flex items-center justify-between gap-4 text-sm">
              <dt className="text-slate-600 dark:text-slate-400">{row.label}</dt>
              <dd
                className={`font-semibold text-slate-900 dark:text-slate-100 ${
                  row.ltr ? 'ltr-digits' : ''
                }`}
              >
                {row.value}
              </dd>
            </div>
          ))}
        </dl>

        <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
          سيُرسل هذا الأمر مباشرة عبر حسابك الشخصي إلى البوت <span className="ltr-digits font-medium">@MinoAmin_bot</span>.
          التحقق النهائي من الرصيد والصلاحيات يتم داخل نظام C#.
        </p>

        {duplicateWarning && (
          <div className="rounded-xl border border-amber-300 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/40 p-4 space-y-3">
            <div className="flex items-start gap-2.5 text-amber-800 dark:text-amber-300">
              <AlertTriangle className="h-5 w-5 shrink-0 mt-0.5" aria-hidden="true" />
              <p className="text-xs leading-relaxed font-medium">{duplicateWarning.messageAr}</p>
            </div>
            <label className="flex items-center gap-2.5 text-xs font-semibold text-slate-900 dark:text-slate-100 cursor-pointer min-h-[36px]">
              <input
                type="checkbox"
                checked={ackDuplicate}
                onChange={(e) => setAckDuplicate(e.target.checked)}
                className="h-4 w-4 rounded border-amber-400 text-amber-600"
              />
              <span>أؤكد رغبتي في إرسال هذه العملية رغم تطابقها خلال آخر 5 دقائق</span>
            </label>
          </div>
        )}

        {errorMessage && (
          <p role="alert" className="text-xs font-medium text-rose-600 dark:text-rose-400">
            {errorMessage}
          </p>
        )}

        <div className="flex items-center gap-3 pt-1">
          <button
            type="button"
            disabled={!canConfirm}
            onClick={() => void onConfirm(ackDuplicate)}
            className="flex-1 min-h-[48px] px-4 py-2.5 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white text-sm font-semibold transition-colors disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer whitespace-nowrap"
          >
            {isSubmitting ? 'جارٍ الإرسال...' : 'تأكيد وإرسال الأمر'}
          </button>
          <button
            type="button"
            disabled={isSubmitting}
            onClick={onCancel}
            className="min-h-[48px] px-4 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 text-sm font-medium hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors disabled:opacity-50 cursor-pointer whitespace-nowrap"
          >
            إلغاء
          </button>
        </div>
      </div>
    </div>
  );
}
