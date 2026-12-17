import { AlertTriangle, Copy, ExternalLink } from 'lucide-react';
import { useState } from 'react';
import type { BotInteractivePrompt } from '../../domain/types';
import type { InlineButton } from '../../transport/BotTransport';

function isSafeExternalUrl(url: string | undefined): url is string {
  if (!url) return false;
  const trimmed = url.trim();
  return /^https?:\/\//i.test(trimmed) || /^tg:\/\//i.test(trimmed);
}

function getButtonKind(button: InlineButton): NonNullable<InlineButton['kind']> {
  if (button.kind) return button.kind;
  if (button.callbackData !== undefined) return 'callback';
  if (button.url !== undefined) return 'url';
  if (button.copyText !== undefined) return 'copy';
  return 'callback';
}

export function BotPromptCard({
  prompt,
  disabled,
  onSelectButton,
}: {
  readonly prompt: BotInteractivePrompt;
  readonly disabled?: boolean;
  readonly onSelectButton: (button: InlineButton) => Promise<void>;
}) {
  const [submittingIndex, setSubmittingIndex] = useState<number | null>(null);
  const [copiedIndex, setCopiedIndex] = useState<number | null>(null);

  const handleClick = async (button: InlineButton, index: number) => {
    const kind = getButtonKind(button);
    if (kind === 'copy') {
      const value = button.copyText ?? button.text;
      if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(value).catch(() => undefined);
      }
      setCopiedIndex(index);
      setTimeout(() => {
        setCopiedIndex((prev) => (prev === index ? null : prev));
      }, 2000);
      return;
    }

    if (disabled || submittingIndex !== null || kind === 'unsupported') return;
    setSubmittingIndex(index);
    try {
      await onSelectButton(button);
    } finally {
      setSubmittingIndex(null);
    }
  };

  return (
    <div className="rounded-xl border border-amber-300 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/30 p-4 space-y-3">
      <div className="flex items-start gap-2.5 text-amber-800 dark:text-amber-300">
        <AlertTriangle className="h-5 w-5 shrink-0 mt-0.5" aria-hidden="true" />
        <div className="space-y-1">
          <p className="text-xs font-bold">مطلوب رد تفاعلي على رسالة البوت</p>
          <p className="text-xs leading-relaxed text-slate-800 dark:text-slate-200 whitespace-pre-line">
            {prompt.promptText}
          </p>
        </div>
      </div>

      <div className="flex flex-wrap gap-2">
        {prompt.buttons.map((button, index) => {
          const kind = getButtonKind(button);
          const isCancel = button.text.includes('إلغاء');
          const isBusy = submittingIndex === index;
          const isCopied = copiedIndex === index;

          if (kind === 'url') {
            if (isSafeExternalUrl(button.url)) {
              return (
                <a
                  key={`${button.text}-${index}`}
                  href={button.url.trim()}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="min-h-[44px] px-4 py-2 rounded-xl border border-sky-300 dark:border-sky-800 bg-white dark:bg-slate-900 text-sky-700 dark:text-sky-300 text-xs font-semibold inline-flex items-center gap-1.5 hover:bg-sky-50 dark:hover:bg-sky-950/30 whitespace-nowrap"
                >
                  <span>{button.text}</span>
                  <ExternalLink className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                </a>
              );
            }
            return (
              <span
                key={`${button.text}-${index}`}
                className="min-h-[44px] px-4 py-2 rounded-xl border border-slate-200 dark:border-slate-800 text-xs text-slate-400 inline-flex items-center whitespace-nowrap"
              >
                {button.text} (رابط غير صالح)
              </span>
            );
          }

          if (kind === 'unsupported') {
            return (
              <button
                key={`${button.text}-${index}`}
                type="button"
                disabled
                title={button.unsupportedReasonAr ?? 'زر غير مدعوم من الواجهة'}
                className="min-h-[44px] px-4 py-2 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-100 dark:bg-slate-900 text-xs font-semibold text-slate-400 opacity-60 cursor-not-allowed whitespace-nowrap"
              >
                {button.text}
              </button>
            );
          }

          return (
            <button
              key={`${button.text}-${index}`}
              type="button"
              disabled={disabled || submittingIndex !== null}
              onClick={() => void handleClick(button, index)}
              className={`min-h-[44px] px-4 py-2 rounded-xl text-xs font-semibold transition-colors cursor-pointer disabled:opacity-50 whitespace-nowrap inline-flex items-center gap-1.5 ${
                isCancel
                  ? 'border border-rose-300 dark:border-rose-800 bg-white dark:bg-slate-900 text-rose-700 dark:text-rose-300 hover:bg-rose-50 dark:hover:bg-rose-950/30'
                  : kind === 'copy'
                    ? 'border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800'
                    : 'bg-emerald-700 hover:bg-emerald-800 text-white'
              }`}
            >
              {kind === 'copy' && <Copy className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />}
              <span>{isBusy ? 'جارٍ الإرسال...' : isCopied ? 'تم النسخ' : button.text}</span>
            </button>
          );
        })}
      </div>
    </div>
  );
}
