import { CreditCard, Info, Send } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { useAppContext } from '../app/AppContext';
import { ConfirmDialog } from '../components/common/ConfirmDialog';
import { MaskedCodeBox } from '../components/security/MaskedCodeBox';
import { BotPromptCard } from '../components/status/BotPromptCard';
import {
  OperationStatusBadge,
  StateNoticePanel,
} from '../components/status/StatusIndicators';
import {
  findBlockingUnresolvedOperation,
  type DuplicateWarning,
} from '../domain/deduplication';
import type { FinancialOperation, InternetCardType } from '../domain/types';
import { CARTE_INTERNET_CATALOG, INTERNET_CARD_TYPES } from '../protocol/types';

export function InternetCardsPage() {
  const { manager, operations, connectionStatus, setRoute } = useAppContext();

  const [cardType, setCardType] = useState<InternetCardType>('ADSL');
  const [selectedAmount, setSelectedAmount] = useState<number>(CARTE_INTERNET_CATALOG.ADSL[0] ?? 500);
  const [formError, setFormError] = useState<string | null>(null);

  const [confirmOp, setConfirmOp] = useState<FinancialOperation | null>(null);
  const [duplicateWarning, setDuplicateWarning] = useState<DuplicateWarning | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [sendError, setSendError] = useState<string | null>(null);
  const [trackedOpId, setTrackedOpId] = useState<string | null>(null);

  const blockingOp = findBlockingUnresolvedOperation(operations);
  const isOfflineOrDisconnected = connectionStatus !== 'connected';
  const trackedOperation = trackedOpId
    ? operations.find((op) => op.id === trackedOpId) ?? null
    : blockingOp?.serviceType === 'internet_card'
      ? blockingOp
      : null;

  const amountsForType = CARTE_INTERNET_CATALOG[cardType];

  const handleCardTypeChange = (nextType: InternetCardType) => {
    setCardType(nextType);
    const nextAmounts = CARTE_INTERNET_CATALOG[nextType];
    if (!nextAmounts.includes(selectedAmount)) {
      setSelectedAmount(nextAmounts[0] ?? 500);
    }
    setFormError(null);
  };

  const handleReviewOrder = async (e: FormEvent) => {
    e.preventDefault();
    setFormError(null);
    setSendError(null);

    if (blockingOp) {
      setFormError('توجد عملية غير محسومة حالياً. يرجى التحقق منها أولاً.');
      return;
    }

    if (isOfflineOrDisconnected) {
      setFormError('لا يمكن إرسال طلب أثناء عدم الاتصال.');
      return;
    }

    if (!amountsForType.includes(selectedAmount)) {
      setFormError('يرجى اختيار فئة مبلغ معتمدة.');
      return;
    }

    const draftResult = await manager.createDraft({
      serviceType: 'internet_card',
      operator: 'mobilis',
      cardType,
      amount: selectedAmount,
      offerId: `${cardType}_${selectedAmount}`,
      offerLabel: `بطاقة ${cardType} — ${selectedAmount} دج`,
    });

    if (!draftResult.ok) {
      setFormError(draftResult.errorMessageAr);
      return;
    }

    const confirming = await manager.proceedToConfirm(draftResult.operation.id);
    setConfirmOp(confirming);
    setDuplicateWarning(draftResult.duplicateWarning);
  };

  const handleConfirmSend = async (acknowledgeDuplicate: boolean) => {
    if (!confirmOp || isSubmitting) return;
    setIsSubmitting(true);
    setSendError(null);

    try {
      const result = await manager.confirmAndSend(confirmOp.id, {
        acknowledgeDuplicateWarning: acknowledgeDuplicate,
      });
      setTrackedOpId(confirmOp.id);
      if (result.ok) {
        setConfirmOp(null);
        setDuplicateWarning(null);
      } else {
        setSendError(result.errorMessageAr);
        if (result.operation && result.operation.status !== 'confirming') {
          setConfirmOp(null);
        }
      }
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleCancelConfirm = async () => {
    if (confirmOp && !isSubmitting) {
      await manager.cancelBeforeSend(confirmOp.id);
    }
    setConfirmOp(null);
    setDuplicateWarning(null);
    setSendError(null);
  };

  return (
    <div className="space-y-6">
      {isOfflineOrDisconnected && (
        <StateNoticePanel
          variant="offline"
          title="الإرسال معطل لعدم توفر الاتصال"
          description="يجب أن يكون الاتصال بالبوت نشطاً لطلب بطاقات الإنترنت."
        />
      )}

      {blockingOp && !blockingOp.pendingBotPrompt && (
        <StateNoticePanel
          variant="warning"
          title="عملية سابقة غير محسومة"
          description="تم تعليق الطلبات الجديدة حتى يتم التحقق من العملية المعلقة في السجل."
          actionLabel="مراجعة السجل"
          onAction={() => setRoute('history')}
        />
      )}

      {/* Result including masked card code */}
      {trackedOperation && (
        <section
          aria-live="polite"
          className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-4"
        >
          <div className="flex items-center justify-between gap-4">
            <h2 className="text-sm font-bold">
              {trackedOperation.botOrderId !== undefined
                ? `متابعة طلب البطاقة #${trackedOperation.botOrderId}`
                : 'نتيجة طلب بطاقة الإنترنت'}
            </h2>
            <OperationStatusBadge status={trackedOperation.status} />
          </div>

          <p className="text-sm text-slate-700 dark:text-slate-300 leading-relaxed">
            {trackedOperation.statusSummaryAr}
          </p>

          {trackedOperation.pendingBotPrompt && (
            <BotPromptCard
              prompt={trackedOperation.pendingBotPrompt}
              disabled={isOfflineOrDisconnected}
              onSelectButton={async (button) => {
                await manager.respondToBotPrompt(trackedOperation.id, button);
              }}
            />
          )}

          {trackedOperation.sensitiveCardCode && (
            <MaskedCodeBox code={trackedOperation.sensitiveCardCode} />
          )}

          {trackedOperation.rawBotReplies.length > 0 && (
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/60 p-3 space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-medium text-slate-500 dark:text-slate-400">
                  ردود البوت المستلمة:
                </span>
                <button
                  type="button"
                  onClick={() => setRoute('bot_mirror')}
                  className="text-xs font-semibold text-emerald-700 dark:text-emerald-400 hover:underline cursor-pointer"
                >
                  فتح محادثة البوت
                </button>
              </div>
              {trackedOperation.rawBotReplies.map((reply, idx) => (
                <p
                  key={idx}
                  className="text-xs font-mono text-slate-800 dark:text-slate-200 break-words whitespace-pre-line"
                >
                  {reply}
                </p>
              ))}
            </div>
          )}
        </section>
      )}

      <section className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-6">
        <div className="space-y-1">
          <h2 className="text-lg font-bold flex items-center gap-2">
            <CreditCard className="h-5 w-5 text-emerald-700 dark:text-emerald-400" aria-hidden="true" />
            <span>بطاقات الإنترنت (Carte Internet)</span>
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            يُحفظ أي كود بطاقة مستلم في وضع الإخفاء الافتراضي ولا يُسجل في وحدة التحكم أو السجلات النصية.
          </p>
        </div>

        <form onSubmit={(e) => void handleReviewOrder(e)} className="space-y-5">
          {/* Card Type Selector */}
          <fieldset className="space-y-2">
            <legend className="text-sm font-semibold">1. اختيار نوع البطاقة</legend>
            <div className="grid grid-cols-3 gap-2">
              {INTERNET_CARD_TYPES.map((typeOption) => {
                const selected = cardType === typeOption;
                return (
                  <button
                    key={typeOption}
                    type="button"
                    onClick={() => handleCardTypeChange(typeOption)}
                    aria-pressed={selected}
                    className={`min-h-[48px] px-3 py-2 rounded-xl border text-sm font-semibold transition-colors cursor-pointer ltr-digits ${
                      selected
                        ? 'border-emerald-700 bg-emerald-700 text-white dark:border-emerald-500 dark:bg-emerald-600'
                        : 'border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/60 hover:bg-slate-100 dark:hover:bg-slate-800'
                    }`}
                  >
                    {typeOption}
                  </button>
                );
              })}
            </div>
          </fieldset>

          {/* Documented Amounts for Card Type */}
          <fieldset className="space-y-2">
            <legend className="text-sm font-semibold">
              2. اختيار الفئة المعتمدة ({cardType})
            </legend>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
              {amountsForType.map((amt) => {
                const selected = selectedAmount === amt;
                return (
                  <button
                    key={amt}
                    type="button"
                    onClick={() => {
                      setSelectedAmount(amt);
                      setFormError(null);
                    }}
                    aria-pressed={selected}
                    className={`min-h-[48px] px-3 py-2 rounded-xl border text-sm font-bold transition-colors cursor-pointer ${
                      selected
                        ? 'border-emerald-700 bg-emerald-700 text-white dark:border-emerald-500 dark:bg-emerald-600'
                        : 'border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/60 hover:bg-slate-100 dark:hover:bg-slate-800'
                    }`}
                  >
                    <span className="ltr-digits">{amt}</span> دج
                  </button>
                );
              })}
            </div>
          </fieldset>

          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/60 p-3.5 flex items-start gap-2.5 text-xs text-slate-600 dark:text-slate-300">
            <Info className="h-4 w-4 shrink-0 mt-0.5 text-slate-500" aria-hidden="true" />
            <p className="leading-relaxed">
              تُنفذ طلبات بطاقات الإنترنت عبر تسلسل الأزرار التفاعلية في البوت فقط، وذلك بعد تأكيدك النهائي في نافذة المراجعة.
            </p>
          </div>

          {formError && (
            <p role="alert" className="text-sm font-medium text-rose-600 dark:text-rose-400">
              {formError}
            </p>
          )}

          <button
            type="submit"
            disabled={Boolean(blockingOp) || isOfflineOrDisconnected}
            className="w-full min-h-[48px] px-5 py-3 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white text-sm font-semibold inline-flex items-center justify-center gap-2 transition-colors disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
          >
            <Send className="h-4 w-4" aria-hidden="true" />
            <span>مراجعة وتأكيد طلب البطاقة</span>
          </button>
        </form>
      </section>

      <ConfirmDialog
        open={confirmOp !== null}
        title="تأكيد طلب بطاقة إنترنت"
        details={
          confirmOp
            ? [
                { label: 'الخدمة', value: 'بطاقة إنترنت (Carte Internet)' },
                { label: 'النوع', value: confirmOp.cardType ?? 'ADSL', ltr: true },
                { label: 'الفئة', value: `${confirmOp.amount ?? 0} دج`, ltr: false },
              ]
            : []
        }
        duplicateWarning={duplicateWarning}
        isSubmitting={isSubmitting}
        errorMessage={sendError}
        onConfirm={handleConfirmSend}
        onCancel={() => void handleCancelConfirm()}
      />
    </div>
  );
}
