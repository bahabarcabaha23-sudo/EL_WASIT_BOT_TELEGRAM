import { Info, Send, Smartphone } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { useAppContext } from '../app/AppContext';
import { ConfirmDialog } from '../components/common/ConfirmDialog';
import { BotPromptCard } from '../components/status/BotPromptCard';
import {
  OperationStatusBadge,
  StateNoticePanel,
} from '../components/status/StatusIndicators';
import {
  findBlockingUnresolvedOperation,
  type DuplicateWarning,
} from '../domain/deduplication';
import type { FinancialOperation, OperatorId } from '../domain/types';
import {
  OPERATOR_LABELS_AR,
  SYNTACTIC_VALIDATION_NOTICE_AR,
  detectOperatorFromPhone,
  validateAlgerianPhone,
  validateAmount,
} from '../domain/validation';
import { FLEXY_QUICK_AMOUNTS } from '../protocol/types';

const OPERATORS: ReadonlyArray<{
  readonly id: OperatorId;
  readonly label: string;
  readonly prefix: string;
}> = [
  { id: 'ooredoo', label: 'Ooredoo', prefix: '05' },
  { id: 'mobilis', label: 'Mobilis', prefix: '06' },
  { id: 'djezzy', label: 'Djezzy', prefix: '07' },
];

export function RechargePage() {
  const { manager, operations, connectionStatus, setRoute } = useAppContext();

  const [operator, setOperator] = useState<OperatorId>('ooredoo');
  const [phoneNumber, setPhoneNumber] = useState('');
  const [amountInput, setAmountInput] = useState('');
  const [formError, setFormError] = useState<string | null>(null);

  const [confirmOp, setConfirmOp] = useState<FinancialOperation | null>(null);
  const [duplicateWarning, setDuplicateWarning] = useState<DuplicateWarning | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [sendError, setSendError] = useState<string | null>(null);
  const [trackedOpId, setTrackedOpId] = useState<string | null>(null);

  const blockingOp = findBlockingUnresolvedOperation(operations);
  const trackedOperation = trackedOpId
    ? operations.find((op) => op.id === trackedOpId) ?? null
    : blockingOp;
  const isOfflineOrDisconnected = connectionStatus !== 'connected';

  const handlePhoneChange = (value: string) => {
    setPhoneNumber(value);
    setFormError(null);
    const detected = detectOperatorFromPhone(value);
    if (detected) {
      setOperator(detected);
    }
  };

  const phoneValidation =
    phoneNumber.trim().length > 0 ? validateAlgerianPhone(phoneNumber, operator) : null;
  const amountValidation =
    amountInput.trim().length > 0 ? validateAmount(amountInput) : null;

  const handleReviewSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setFormError(null);
    setSendError(null);

    if (blockingOp) {
      setFormError('توجد عملية غير محسومة حالياً. يرجى التحقق منها أولاً.');
      return;
    }

    if (isOfflineOrDisconnected) {
      setFormError('لا يمكن بدء عملية مالية أثناء عدم الاتصال.');
      return;
    }

    const phoneCheck = validateAlgerianPhone(phoneNumber, operator);
    if (!phoneCheck.valid) {
      setFormError(phoneCheck.errorMessageAr ?? 'رقم الهاتف غير صالح.');
      return;
    }

    const amountCheck = validateAmount(amountInput);
    if (!amountCheck.valid || amountCheck.amount === null) {
      setFormError(amountCheck.errorMessageAr ?? 'المبلغ غير صالح.');
      return;
    }

    const draftResult = await manager.createDraft({
      serviceType: 'recharge',
      operator,
      phoneNumber: phoneCheck.normalizedPhone,
      amount: amountCheck.amount,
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
        setPhoneNumber('');
        setAmountInput('');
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
          description="يجب أن يكون الاتصال بالبوت نشطاً لإرسال عمليات تعبئة الرصيد."
        />
      )}

      {blockingOp && !blockingOp.pendingBotPrompt && (
        <StateNoticePanel
          variant="warning"
          title="عملية سابقة غير محسومة"
          description="يُمنع إرسال عملية تعبئة جديدة قبل حسم أو مراجعة العملية السابقة في السجل لضمان عدم تداخل ردود البوت."
          actionLabel="مراجعة العملية في السجل"
          onAction={() => setRoute('history')}
        />
      )}

      {/* Live Tracked Operation Result + Interactive Bot Prompts */}
      {trackedOperation && (
        <section
          aria-live="polite"
          className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-3"
        >
          <div className="flex items-center justify-between gap-4">
            <h2 className="text-sm font-bold text-slate-900 dark:text-slate-100">
              {trackedOperation.botOrderId !== undefined
                ? `متابعة الأمر #${trackedOperation.botOrderId}`
                : 'حالة آخر عملية مرسلة'}
            </h2>
            <OperationStatusBadge status={trackedOperation.status} />
          </div>

          <div className="flex flex-wrap items-center gap-2 text-xs text-slate-600 dark:text-slate-300">
            <span>{OPERATOR_LABELS_AR[trackedOperation.operator]}</span>
            {trackedOperation.phoneNumber && (
              <>
                <span aria-hidden="true">·</span>
                <span className="ltr-digits font-semibold">{trackedOperation.phoneNumber}</span>
              </>
            )}
            {trackedOperation.amount !== undefined && (
              <>
                <span aria-hidden="true">·</span>
                <span className="font-semibold">
                  <span className="ltr-digits">{trackedOperation.amount}</span> دج
                </span>
              </>
            )}
          </div>

          <p className="text-sm text-slate-800 dark:text-slate-200 leading-relaxed">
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

      {/* Recharge Form */}
      <form
        onSubmit={(e) => void handleReviewSubmit(e)}
        className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-6"
      >
        <div className="space-y-1">
          <h2 className="text-lg font-bold text-slate-900 dark:text-slate-100 flex items-center gap-2">
            <Smartphone className="h-5 w-5 text-emerald-700 dark:text-emerald-400" aria-hidden="true" />
            <span>بيانات تعبئة الرصيد (Flexy)</span>
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            يُرسل الأمر المباشر للبوت بالصيغة المعتمدة مع المراجعة وتأكيد الطلب قبل التنفيذ.
          </p>
        </div>

        {/* Operator Selector */}
        <fieldset className="space-y-2">
          <legend className="text-sm font-semibold text-slate-800 dark:text-slate-200">
            اختيار المتعامل
          </legend>
          <div className="grid grid-cols-3 gap-2">
            {OPERATORS.map((item) => {
              const selected = operator === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => {
                    setOperator(item.id);
                    setFormError(null);
                  }}
                  aria-pressed={selected}
                  className={`min-h-[48px] px-3 py-2 rounded-xl border text-sm font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                    selected
                      ? 'border-emerald-700 bg-emerald-700 text-white dark:border-emerald-500 dark:bg-emerald-600'
                      : 'border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/60 text-slate-800 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800'
                  }`}
                >
                  <span>{item.label}</span>{' '}
                  <span className="ltr-digits text-xs opacity-80">({item.prefix})</span>
                </button>
              );
            })}
          </div>
        </fieldset>

        {/* Phone Number */}
        <label className="block space-y-1.5">
          <span className="text-sm font-semibold text-slate-800 dark:text-slate-200">
            رقم الهاتف المستهدف
          </span>
          <input
            type="tel"
            inputMode="numeric"
            dir="ltr"
            maxLength={10}
            value={phoneNumber}
            onChange={(e) => handlePhoneChange(e.target.value)}
            placeholder="0550123456"
            className="w-full min-h-[48px] px-4 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-base font-semibold ltr-digits"
          />
          {phoneValidation && !phoneValidation.valid && (
            <p className="text-xs font-medium text-rose-600 dark:text-rose-400">
              {phoneValidation.errorMessageAr}
            </p>
          )}
          {phoneValidation?.valid && phoneValidation.detectedOperator && (
            <p className="text-xs font-medium text-emerald-700 dark:text-emerald-400">
              تم التعرف على البادئة: {OPERATOR_LABELS_AR[phoneValidation.detectedOperator]}
            </p>
          )}
          <p className="text-xs text-slate-500 dark:text-slate-400">
            {SYNTACTIC_VALIDATION_NOTICE_AR}
          </p>
        </label>

        {/* Amount + Documented Quick Amounts */}
        <div className="space-y-3">
          <label className="block space-y-1.5">
            <span className="text-sm font-semibold text-slate-800 dark:text-slate-200">
              المبلغ (دج — بالأرقام اللاتينية الصحيحة)
            </span>
            <input
              type="text"
              inputMode="numeric"
              dir="ltr"
              value={amountInput}
              onChange={(e) => {
                setAmountInput(e.target.value);
                setFormError(null);
              }}
              placeholder="500"
              className="w-full min-h-[48px] px-4 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-base font-semibold ltr-digits"
            />
            {amountValidation && !amountValidation.valid && (
              <p className="text-xs font-medium text-rose-600 dark:text-rose-400">
                {amountValidation.errorMessageAr}
              </p>
            )}
          </label>

          <div className="space-y-1.5">
            <span className="text-xs font-medium text-slate-500 dark:text-slate-400 block">
              المبالغ السريعة المعتمدة في البوت:
            </span>
            <div className="flex flex-wrap gap-2">
              {FLEXY_QUICK_AMOUNTS.map((preset) => {
                const isActive = amountInput.trim() === String(preset);
                return (
                  <button
                    key={preset}
                    type="button"
                    onClick={() => {
                      setAmountInput(String(preset));
                      setFormError(null);
                    }}
                    className={`min-h-[40px] px-3.5 py-1.5 rounded-xl border text-xs font-bold transition-colors cursor-pointer ${
                      isActive
                        ? 'border-emerald-700 bg-emerald-700 text-white dark:border-emerald-500 dark:bg-emerald-600'
                        : 'border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/60 text-slate-800 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800'
                    }`}
                  >
                    <span className="ltr-digits">{preset}</span> دج
                  </button>
                );
              })}
            </div>
          </div>
        </div>

        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/60 p-3.5 flex items-start gap-2.5 text-xs text-slate-600 dark:text-slate-300">
          <Info className="h-4 w-4 shrink-0 mt-0.5 text-slate-500" aria-hidden="true" />
          <p className="leading-relaxed">
            الحد الأدنى المسموح لكل متعامل مضبوط ديناميكياً داخل نظام C#، وعند إدخال مبلغ أقل يرد البوت برسالة رفض واضحة دون خصم الرصيد.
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
          <span>مراجعة البيانات وتأكيد التعبئة</span>
        </button>
      </form>

      <ConfirmDialog
        open={confirmOp !== null}
        title="تأكيد عملية تعبئة الرصيد"
        details={
          confirmOp
            ? [
                { label: 'نوع الخدمة', value: 'تعبئة رصيد الهاتف (Flexy)' },
                { label: 'المتعامل', value: OPERATOR_LABELS_AR[confirmOp.operator] },
                { label: 'رقم الهاتف', value: confirmOp.phoneNumber ?? '—', ltr: true },
                { label: 'المبلغ', value: `${confirmOp.amount ?? 0} دج`, ltr: false },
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
