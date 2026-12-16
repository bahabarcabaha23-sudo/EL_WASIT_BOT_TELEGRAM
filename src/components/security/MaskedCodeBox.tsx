import { Check, Copy, Eye, EyeOff } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';

const AUTO_REMASK_MS = 30_000;
const COPY_FEEDBACK_MS = 2_000;

export function MaskedCodeBox({
  code,
  label = 'كود البطاقة',
}: {
  readonly code: string;
  readonly label?: string;
}) {
  const [revealed, setRevealed] = useState(false);
  const [copied, setCopied] = useState(false);
  const [copyError, setCopyError] = useState(false);

  const copyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const maskTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    setRevealed(false);
    setCopied(false);
    setCopyError(false);
  }, [code]);

  useEffect(() => {
    if (maskTimerRef.current) {
      clearTimeout(maskTimerRef.current);
      maskTimerRef.current = null;
    }
    if (revealed) {
      maskTimerRef.current = setTimeout(() => {
        setRevealed(false);
        maskTimerRef.current = null;
      }, AUTO_REMASK_MS);
    }
    return () => {
      if (maskTimerRef.current) {
        clearTimeout(maskTimerRef.current);
        maskTimerRef.current = null;
      }
    };
  }, [revealed]);

  useEffect(() => {
    return () => {
      if (copyTimerRef.current) {
        clearTimeout(copyTimerRef.current);
        copyTimerRef.current = null;
      }
    };
  }, []);

  const handleCopy = async () => {
    setCopyError(false);
    if (typeof navigator === 'undefined' || !navigator.clipboard) {
      setCopyError(true);
      return;
    }
    try {
      await navigator.clipboard.writeText(code);
      setCopied(true);
      if (copyTimerRef.current) {
        clearTimeout(copyTimerRef.current);
      }
      copyTimerRef.current = setTimeout(() => {
        setCopied(false);
        copyTimerRef.current = null;
      }, COPY_FEEDBACK_MS);
    } catch {
      setCopyError(true);
    }
  };

  return (
    <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/60 p-4 space-y-3">
      <div className="flex items-center justify-between gap-2">
        <span className="text-xs font-medium text-slate-600 dark:text-slate-400">{label}</span>
        <span className="text-xs text-slate-500 dark:text-slate-400">
          {revealed ? 'ظاهر الآن (يُخفى تلقائياً)' : 'مخفي افتراضياً لحمايتك'}
        </span>
      </div>

      <div className="font-mono text-base font-bold tracking-wider text-slate-900 dark:text-slate-100 ltr-digits select-all">
        {revealed ? code : '••••-••••-••••-••••'}
      </div>

      {copyError && (
        <p role="alert" className="text-xs text-rose-600 dark:text-rose-400">
          تعذر النسخ التلقائي إلى الحافظة. يمكنك إظهار الكود ونسخه يدوياً.
        </p>
      )}

      <div className="flex items-center gap-2">
        <button
          type="button"
          onClick={() => setRevealed((prev) => !prev)}
          className="min-h-[40px] px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-medium text-slate-800 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
        >
          {revealed ? (
            <>
              <EyeOff className="h-4 w-4" aria-hidden="true" />
              <span>إخفاء الكود</span>
            </>
          ) : (
            <>
              <Eye className="h-4 w-4" aria-hidden="true" />
              <span>إظهار الكود</span>
            </>
          )}
        </button>

        <button
          type="button"
          onClick={() => void handleCopy()}
          className="min-h-[40px] px-3 py-2 rounded-lg bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 text-xs font-medium hover:bg-slate-800 dark:hover:bg-slate-200 inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
        >
          {copied ? (
            <>
              <Check className="h-4 w-4" aria-hidden="true" />
              <span>تم النسخ</span>
            </>
          ) : (
            <>
              <Copy className="h-4 w-4" aria-hidden="true" />
              <span>نسخ الكود</span>
            </>
          )}
        </button>
      </div>
    </div>
  );
}
