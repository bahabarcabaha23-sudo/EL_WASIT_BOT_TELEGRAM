import { AlertTriangle } from 'lucide-react';
import { useState } from 'react';
import type { BotInteractivePrompt } from '../../domain/types';
import type { InlineButton } from '../../transport/BotTransport';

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

  const handleClick = async (button: InlineButton, index: number) => {
    if (disabled || submittingIndex !== null) return;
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
          <p className="text-xs leading-relaxed text-slate-800 dark:text-slate-200">
            {prompt.promptText}
          </p>
        </div>
      </div>

      <div className="flex flex-wrap gap-2">
        {prompt.buttons.map((button, index) => {
          const isCancel = button.text.includes('إلغاء');
          const isBusy = submittingIndex === index;
          return (
            <button
              key={`${button.text}-${index}`}
              type="button"
              disabled={disabled || submittingIndex !== null}
              onClick={() => void handleClick(button, index)}
              className={`min-h-[44px] px-4 py-2 rounded-xl text-xs font-semibold transition-colors cursor-pointer disabled:opacity-50 whitespace-nowrap ${
                isCancel
                  ? 'border border-rose-300 dark:border-rose-800 bg-white dark:bg-slate-900 text-rose-700 dark:text-rose-300 hover:bg-rose-50 dark:hover:bg-rose-950/30'
                  : 'bg-emerald-700 hover:bg-emerald-800 text-white'
              }`}
            >
              {isBusy ? 'جارٍ الإرسال...' : button.text}
            </button>
          );
        })}
      </div>
    </div>
  );
}
