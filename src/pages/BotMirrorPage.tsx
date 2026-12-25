import {
  AlertTriangle,
  Bot,
  ChevronDown,
  ChevronUp,
  Copy,
  ExternalLink,
  Keyboard,
  RefreshCw,
  Send,
  ShieldCheck,
} from 'lucide-react';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { useAppContext } from '../app/AppContext';
import { FinancialConfirmDialog } from '../components/common/FinancialConfirmDialog';
import { MaskedCodeBox } from '../components/security/MaskedCodeBox';
import {
  ConnectionStatusIndicator,
  ModeIndicatorBanner,
  StateNoticePanel,
} from '../components/status/StatusIndicators';
import {
  evaluateCommandSafety,
  isFinancialCallbackButton,
  type CommandClassification,
} from '../domain/commandSafety';
import type { BotChatMessage } from '../domain/types';
import type { InlineButton } from '../transport/BotTransport';

function formatMessageTime(ts: number): string {
  return new Intl.DateTimeFormat('ar-DZ', {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    numberingSystem: 'latn',
  }).format(ts);
}

function isSafeExternalUrl(url: string | undefined): url is string {
  if (!url) return false;
  const trimmed = url.trim();
  return /^https?:\/\//i.test(trimmed) || /^tg:\/\//i.test(trimmed);
}

function resolveButtonKind(btn: InlineButton): NonNullable<InlineButton['kind']> {
  if (btn.kind) return btn.kind;
  if (btn.callbackData !== undefined) return 'callback';
  if (btn.url !== undefined) return 'url';
  if (btn.copyText !== undefined) return 'copy';
  return 'unsupported';
}

export function BotMirrorPage() {
  const {
    chatManager,
    chatMessages,
    activeReplyKeyboard,
    chatSyncState,
    transport,
    transportHealth,
    connectionStatus,
    syncBotUpdatesAndHistory,
    activeAccount,
    selectedBot,
    hasVerifiedBot,
    setRoute,
    pendingFinancialOps,
    recentFinancialCommands,
    recordPendingFinancialOp,
    resolvePendingFinancialOp,
    recordRecentFinancialCommand,
  } = useAppContext();

  const [composerText, setComposerText] = useState('');
  const [isSending, setIsSending] = useState(false);
  const [sendError, setSendError] = useState<string | null>(null);
  const [busyButtonKey, setBusyButtonKey] = useState<string | null>(null);
  const [copiedButtonKey, setCopiedButtonKey] = useState<string | null>(null);
  const [callbackFeedback, setCallbackFeedback] = useState<{
    readonly text: string;
    readonly isError?: boolean;
    readonly url?: string;
  } | null>(null);
  const [replyKeyboardCollapsed, setReplyKeyboardCollapsed] = useState(false);
  const [pendingConfirm, setPendingConfirm] = useState<{
    readonly text: string;
    readonly clearComposer: boolean;
    readonly classification: CommandClassification;
    readonly isDuplicate: boolean;
    readonly duplicateMinutesAgo?: number;
  } | null>(null);

  const listEndRef = useRef<HTMLDivElement | null>(null);
  const isConnected = connectionStatus === 'connected';
  const activePendingOp =
    selectedBot
      ? pendingFinancialOps.find(
          (op) => op.accountId === activeAccount.id && op.botId === selectedBot.id,
        ) ?? null
      : null;

  useEffect(() => {
    chatManager.openChatView();
    return () => {
      chatManager.closeChatView();
    };
  }, [chatManager]);

  useEffect(() => {
    listEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
  }, [chatMessages.length]);

  // Auto-resolve pending financial operation when a final reply arrives from the selected bot
  useEffect(() => {
    if (!activePendingOp) return;
    const finalReply = chatMessages.find(
      (msg) =>
        msg.direction === 'incoming' &&
        msg.timestamp >= activePendingOp.createdAt &&
        (msg.parseOutcome === 'success' || msg.parseOutcome === 'failed'),
    );
    if (finalReply) {
      void resolvePendingFinancialOp(activePendingOp.id);
    }
  }, [activePendingOp, chatMessages, resolvePendingFinancialOp]);

  const botIdentity = transport.getBotIdentity();
  const botDisplayLabel =
    selectedBot?.displayName ??
    botIdentity.displayName ??
    (botIdentity.botUsername ? `@${botIdentity.botUsername}` : 'البوت المختار');
  const botHandleLabel = selectedBot?.username ?? botIdentity.botUsername;
  const healthError =
    transportHealth.lastUpdatesErrorAr ??
    transportHealth.lastReceiveErrorAr ??
    transportHealth.lastReconnectErrorAr ??
    chatSyncState.lastSyncErrorAr;

  const dispatchChatText = async (
    trimmed: string,
    clearComposer: boolean,
    classification?: CommandClassification,
  ) => {
    if (!selectedBot || !hasVerifiedBot) {
      setSendError('لا يمكن إرسال أي أمر قبل اختيار بوت التعبئة والتحقق من هويته الرقمية.');
      return;
    }
    setIsSending(true);
    setSendError(null);
    setCallbackFeedback(null);
    try {
      const res = await chatManager.sendChatText(trimmed);
      if (res.sent) {
        if (clearComposer) {
          setComposerText('');
        }
        if (classification?.isFinancial) {
          await recordRecentFinancialCommand({
            accountId: activeAccount.id,
            botId: selectedBot.id,
            key: classification.normalizedKey,
            commandText: trimmed,
          });
          await recordPendingFinancialOp({
            accountId: activeAccount.id,
            botId: selectedBot.id,
            commandText: trimmed,
            normalizedKey: classification.normalizedKey,
            phone: classification.phone,
            amount: classification.amount,
            status: 'awaiting_result',
            outgoingMessageId: res.messageId,
          });
        }
      } else {
        setSendError(res.errorMessageAr);
        if (classification?.isFinancial && res.uncertain) {
          await recordPendingFinancialOp({
            accountId: activeAccount.id,
            botId: selectedBot.id,
            commandText: trimmed,
            normalizedKey: classification.normalizedKey,
            phone: classification.phone,
            amount: classification.amount,
            status: 'uncertain',
          });
        }
      }
    } finally {
      setIsSending(false);
    }
  };

  const handleSendText = async (rawText: string, clearComposer = false) => {
    const trimmed = rawText.trim();
    if (!trimmed || isSending) return;
    setSendError(null);
    setCallbackFeedback(null);

    const decision = evaluateCommandSafety({
      rawText: trimmed,
      accountId: activeAccount.id,
      botId: hasVerifiedBot && selectedBot ? selectedBot.id : null,
      isBotVerified: hasVerifiedBot,
      isConnected,
      pendingOps: pendingFinancialOps,
      recentCommands: recentFinancialCommands,
    });

    if (decision.action === 'block') {
      setSendError(decision.messageAr);
      return;
    }

    if (decision.action === 'confirm') {
      setPendingConfirm({
        text: trimmed,
        clearComposer,
        classification: decision.classification,
        isDuplicate: decision.isDuplicate,
        duplicateMinutesAgo: decision.duplicateMinutesAgo,
      });
      return;
    }

    await dispatchChatText(trimmed, clearComposer, decision.classification);
  };

  const handleComposerSubmit = async (e: FormEvent) => {
    e.preventDefault();
    await handleSendText(composerText, true);
  };

  const handleInteractiveButton = async (
    msg: BotChatMessage,
    button: InlineButton,
    buttonKey: string,
  ) => {
    if (msg.messageId === undefined || busyButtonKey) return;
    if (!hasVerifiedBot || !selectedBot) {
      setCallbackFeedback({
        text: 'لا يمكن تنفيذ أزرار قبل التحقق من هوية البوت المختار.',
        isError: true,
      });
      return;
    }

    const kind = resolveButtonKind(button);

    if (kind === 'copy') {
      const textToCopy = button.copyText ?? button.text;
      try {
        if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
          await navigator.clipboard.writeText(textToCopy);
        }
        setCopiedButtonKey(buttonKey);
        setTimeout(() => {
          setCopiedButtonKey((prev) => (prev === buttonKey ? null : prev));
        }, 2000);
      } catch {
        setCallbackFeedback({
          text: 'تعذر النسخ إلى الحافظة تلقائياً.',
          isError: true,
        });
      }
      return;
    }

    const isFinBtn = kind === 'callback' && isFinancialCallbackButton(button.text);
    setBusyButtonKey(buttonKey);
    setCallbackFeedback(null);
    setSendError(null);
    try {
      const res = await chatManager.executeChatButton(msg.messageId, button);
      if (!res.ok) {
        setCallbackFeedback({
          text: res.errorMessageAr,
          isError: true,
        });
      } else {
        if (isFinBtn) {
          await recordPendingFinancialOp({
            accountId: activeAccount.id,
            botId: selectedBot.id,
            commandText: button.text,
            normalizedKey: `btn:${msg.messageId}:${button.text.trim().toLowerCase()}`,
            status: 'awaiting_result',
            outgoingMessageId: msg.messageId,
          });
        }
        if (res.feedbackAr || res.url) {
          setCallbackFeedback({
            text: res.feedbackAr ?? 'تم تنفيذ الإجراء بنجاح.',
            isError: false,
            url: res.url,
          });
        }
      }
    } finally {
      setBusyButtonKey(null);
    }
  };

  if (!hasVerifiedBot || !selectedBot) {
    return (
      <div className="space-y-4">
        <ModeIndicatorBanner isSimulated={Boolean(transport.isSimulated)} />
        <StateNoticePanel
          variant="warning"
          title="لم يتم اختيار بوت التعبئة والتحقق من هويته بعد"
          description="حمايةً لحسابك، تظل المحادثة وإرسال الأوامر موقوفة حتى تختار بوت التعبئة من محادثاتك أو عبر البحث في Telegram وتؤكد معرفه الرقمي."
          actionLabel="الانتقال لاختيار البوت"
          onAction={() => setRoute('bot_selection')}
        />
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-2.5 sm:gap-3 h-[calc(100dvh-10.5rem)] lg:h-[calc(100dvh-8.25rem)] min-h-[600px] lg:min-h-[680px]">
      <div className="shrink-0">
        <ModeIndicatorBanner isSimulated={Boolean(transport.isSimulated)} />
      </div>

      {/* Compact Header & Quick Controls */}
      <section className="shrink-0 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-3.5 py-2.5 sm:px-4 sm:py-3">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-2.5">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 min-w-0">
            <div className="flex items-center gap-2 min-w-0">
              <Bot className="h-4 w-4 text-emerald-700 dark:text-emerald-400 shrink-0" aria-hidden="true" />
              <h2 className="text-sm font-bold text-slate-900 dark:text-slate-100 truncate">
                {botDisplayLabel}
              </h2>
              {botHandleLabel && (
                <span
                  dir="ltr"
                  className="ltr-digits text-xs font-mono font-semibold text-emerald-700 dark:text-emerald-400"
                >
                  @{botHandleLabel}
                </span>
              )}
            </div>
            <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-slate-500 dark:text-slate-400">
              <span className="inline-flex items-center gap-1 text-emerald-700 dark:text-emerald-400 font-semibold">
                <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />
                <span className="ltr-digits font-mono">ID: {selectedBot.id}</span>
              </span>
              <span aria-hidden="true">·</span>
              <ConnectionStatusIndicator
                status={connectionStatus}
                isSimulated={transport.isSimulated}
                health={transportHealth}
                hasSelectedBot={hasVerifiedBot}
              />
              {chatSyncState.lastSyncAt && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="tabular-nums">
                    مزامنة {formatMessageTime(chatSyncState.lastSyncAt)}
                  </span>
                </>
              )}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={() => setRoute('bot_selection')}
              className="min-h-[34px] px-2.5 py-1 rounded-lg border border-emerald-200 dark:border-emerald-900/70 text-xs font-semibold text-emerald-800 dark:text-emerald-300 hover:bg-emerald-50 dark:hover:bg-emerald-950/30 cursor-pointer whitespace-nowrap"
            >
              تغيير البوت
            </button>
            {(['/start', '/balance', '/cancel_flow'] as const).map((cmd) => (
              <button
                key={cmd}
                type="button"
                dir="ltr"
                disabled={!isConnected || isSending}
                onClick={() => void handleSendText(cmd, false)}
                className="min-h-[34px] px-2.5 py-1 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/60 text-xs font-mono font-semibold text-slate-800 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-50 cursor-pointer whitespace-nowrap ltr-digits"
              >
                {cmd}
              </button>
            ))}
            <button
              type="button"
              disabled={chatSyncState.isSyncing}
              onClick={() => void syncBotUpdatesAndHistory()}
              className="min-h-[34px] px-3 py-1 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50 whitespace-nowrap"
            >
              <RefreshCw
                className={`h-3.5 w-3.5 ${chatSyncState.isSyncing ? 'animate-spin' : ''}`}
                aria-hidden="true"
              />
              <span>{chatSyncState.isSyncing ? 'جارٍ المزامنة...' : 'تحديث السجل'}</span>
            </button>
          </div>
        </div>
      </section>

      {/* Unresolved Pending Financial Operation Banner */}
      {activePendingOp && (
        <div className="shrink-0">
          <StateNoticePanel
            variant="warning"
            title="عملية مالية غير محسومة — تم تعليق الطلبات المالية الجديدة"
            description={`آخر أمر مالي (${activePendingOp.commandText}) بانتظار تأكيد النتيجة من البوت. تحقق من آخر رد في سجل المحادثة قبل إنهاء التعليق لمنع التكرار.`}
            actionLabel="تم التحقق — إنهاء التعليق"
            onAction={() => void resolvePendingFinancialOp(activePendingOp.id)}
          />
        </div>
      )}

      {/* Health / Updates Warning */}
      {healthError && (
        <div className="shrink-0">
          <StateNoticePanel
            variant={connectionStatus === 'session_expired' ? 'session_expired' : 'warning'}
            title="تنبيه في استقبال التحديثات أو المزامنة"
            description={healthError}
            actionLabel="إعادة الاتصال والمزامنة"
            onAction={() => void syncBotUpdatesAndHistory()}
          />
        </div>
      )}

      {/* Callback Feedback */}
      {callbackFeedback && (
        <div
          role={callbackFeedback.isError ? 'alert' : 'status'}
          className={`shrink-0 rounded-xl border px-4 py-3 text-xs flex flex-wrap items-center justify-between gap-3 ${
            callbackFeedback.isError
              ? 'border-rose-300 dark:border-rose-800 bg-rose-50 dark:bg-rose-950/30 text-rose-800 dark:text-rose-200'
              : 'border-emerald-300 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/30 text-emerald-800 dark:text-emerald-200'
          }`}
        >
          <span className="font-medium leading-relaxed">{callbackFeedback.text}</span>
          {isSafeExternalUrl(callbackFeedback.url) && (
            <a
              href={callbackFeedback.url}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 font-semibold underline whitespace-nowrap"
            >
              <span>فتح الرابط</span>
              <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
            </a>
          )}
        </div>
      )}

      {/* Conversation Stream (Primary Large Area) */}
      <section
        aria-label="سجل محادثة البوت"
        className="flex-1 min-h-[320px] sm:min-h-[400px] rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 flex flex-col overflow-hidden"
      >
        <div
          aria-live="polite"
          className="flex-1 min-h-[220px] p-3.5 sm:p-5 space-y-3.5 sm:space-y-4 overflow-y-auto"
        >
          {chatMessages.length === 0 ? (
            <div className="py-10">
              <StateNoticePanel
                variant="empty"
                title="لا توجد رسائل مسجلة مع البوت بعد"
                description="أرسل /start لبدء التفاعل مع البوت أو اضغط تحديث السجل لاسترجاع آخر الرسائل من Telegram."
                actionLabel={isConnected ? 'إرسال /start' : 'تحديث السجل'}
                onAction={() => {
                  if (isConnected) {
                    void handleSendText('/start', false);
                  } else {
                    void syncBotUpdatesAndHistory();
                  }
                }}
              />
            </div>
          ) : (
            chatMessages.map((msg) => {
              const isOutgoing = msg.direction === 'outgoing';
              return (
                <div
                  key={msg.key}
                  className={`flex flex-col ${isOutgoing ? 'items-start' : 'items-end'}`}
                >
                  <div
                    className={`max-w-[92%] sm:max-w-[78%] rounded-2xl border px-4 py-3 space-y-2.5 ${
                      isOutgoing
                        ? 'border-emerald-200 dark:border-emerald-900/70 bg-emerald-50/70 dark:bg-emerald-950/30 text-slate-900 dark:text-slate-100'
                        : 'border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/70 text-slate-900 dark:text-slate-100'
                    }`}
                  >
                    <div className="text-xs font-semibold text-slate-500 dark:text-slate-400">
                      {isOutgoing ? (
                        'أنت'
                      ) : (
                        <span dir="ltr" className="ltr-digits">
                          {botHandleLabel ? `@${botHandleLabel}` : botDisplayLabel}
                        </span>
                      )}
                    </div>

                    {msg.text && (
                      <p
                        dir="auto"
                        className="text-sm leading-relaxed whitespace-pre-line break-words [unicode-bidi:plaintext]"
                      >
                        {msg.text}
                      </p>
                    )}

                    {msg.sensitiveCardCode && (
                      <MaskedCodeBox code={msg.sensitiveCardCode} />
                    )}

                    {/* Inline Keyboard Rows */}
                    {msg.inlineButtons && msg.inlineButtons.length > 0 && (
                      <div className="space-y-1.5 pt-1">
                        {msg.inlineButtons.map((row, rIdx) => (
                          <div key={rIdx} className="flex flex-wrap gap-1.5">
                            {row.map((btn, bIdx) => {
                              const kind = resolveButtonKind(btn);
                              const buttonKey = `${msg.key}:${rIdx}:${bIdx}`;

                              if (kind === 'url') {
                                if (isSafeExternalUrl(btn.url)) {
                                  return (
                                    <a
                                      key={buttonKey}
                                      href={btn.url.trim()}
                                      target="_blank"
                                      rel="noopener noreferrer"
                                      className="min-h-[38px] px-3 py-1.5 rounded-xl border border-sky-300 dark:border-sky-800 bg-white dark:bg-slate-900 text-sky-700 dark:text-sky-300 text-xs font-semibold inline-flex items-center gap-1.5 hover:bg-sky-50 dark:hover:bg-sky-950/30"
                                    >
                                      <span>{btn.text}</span>
                                      <ExternalLink className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                                    </a>
                                  );
                                }
                                return (
                                  <span
                                    key={buttonKey}
                                    className="min-h-[38px] px-3 py-1.5 rounded-xl border border-slate-200 dark:border-slate-800 text-xs text-slate-400 inline-flex items-center"
                                  >
                                    {btn.text} (رابط غير صالح)
                                  </span>
                                );
                              }

                              if (kind === 'unsupported') {
                                return (
                                  <button
                                    key={buttonKey}
                                    type="button"
                                    disabled
                                    title={btn.unsupportedReasonAr ?? 'زر غير مدعوم من الواجهة'}
                                    className="min-h-[38px] px-3 py-1.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-100 dark:bg-slate-900 text-xs text-slate-400 inline-flex items-center gap-1 opacity-60 cursor-not-allowed"
                                  >
                                    <AlertTriangle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                                    <span>{btn.text}</span>
                                  </button>
                                );
                              }

                              const isBusy = busyButtonKey === buttonKey;
                              const isCopied = copiedButtonKey === buttonKey;
                              return (
                                <button
                                  key={buttonKey}
                                  type="button"
                                  disabled={!isConnected || busyButtonKey !== null}
                                  onClick={() => void handleInteractiveButton(msg, btn, buttonKey)}
                                  className="min-h-[38px] px-3 py-1.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 hover:border-emerald-600 dark:hover:border-emerald-500 text-slate-800 dark:text-slate-100 text-xs font-semibold inline-flex items-center gap-1.5 transition-colors cursor-pointer disabled:opacity-50"
                                >
                                  {kind === 'copy' && (
                                    <Copy className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                                  )}
                                  <span>
                                    {isBusy
                                      ? 'جارٍ التنفيذ...'
                                      : isCopied
                                        ? 'تم النسخ'
                                        : btn.text}
                                  </span>
                                </button>
                              );
                            })}
                          </div>
                        ))}
                      </div>
                    )}

                    {/* Clean Unboxed Metadata */}
                    <div className="flex flex-wrap items-center gap-2 text-[11px] text-slate-500 dark:text-slate-400 pt-0.5">
                      <span className="tabular-nums">{formatMessageTime(msg.timestamp)}</span>
                      {msg.messageId !== undefined && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="ltr-digits font-mono">#{msg.messageId}</span>
                        </>
                      )}
                      {msg.isEdited && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span>معدّلة</span>
                        </>
                      )}
                      {msg.direction === 'incoming' && msg.parseOutcome === 'unknown' && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span>رد غير مصنف</span>
                        </>
                      )}
                    </div>
                  </div>
                </div>
              );
            })
          )}
          <div ref={listEndRef} />
        </div>

        {/* Message Composer (Above Reply Keyboard) */}
        <form
          onSubmit={(e) => void handleComposerSubmit(e)}
          className="shrink-0 border-t border-slate-200 dark:border-slate-800 p-2.5 sm:p-3 bg-white dark:bg-slate-900 space-y-1.5"
        >
          <div className="flex items-center gap-2">
            <label htmlFor="bot-mirror-composer" className="sr-only">
              إرسال رسالة أو أمر إلى البوت
            </label>
            <input
              id="bot-mirror-composer"
              type="text"
              value={composerText}
              disabled={!isConnected || isSending}
              onChange={(e) => {
                setComposerText(e.target.value);
                setSendError(null);
              }}
              placeholder={
                activeReplyKeyboard?.placeholder ??
                'اكتب أمراً أو رسالة للبوت...'
              }
              className="flex-1 min-w-0 min-h-[56px] py-2 px-4 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-[28px] leading-snug text-slate-900 dark:text-slate-100 disabled:opacity-50"
            />
            <button
              type="submit"
              disabled={!isConnected || isSending || composerText.trim().length === 0}
              className="min-h-[56px] px-4 sm:px-5 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white text-xs sm:text-sm font-semibold inline-flex items-center gap-2 transition-colors disabled:opacity-50 cursor-pointer whitespace-nowrap shrink-0"
            >
              <Send className="h-4 w-4" aria-hidden="true" />
              <span>{isSending ? 'جارٍ الإرسال...' : 'إرسال'}</span>
            </button>
          </div>
          {sendError && (
            <p role="alert" className="text-xs font-medium text-rose-600 dark:text-rose-400">
              {sendError}
            </p>
          )}
        </form>

        {/* Active Reply Keyboard (Compact so messages stay dominant) */}
        {activeReplyKeyboard && activeReplyKeyboard.buttons.length > 0 && (
          <div className="shrink-0 border-t border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/60 px-3 py-2 space-y-1.5">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 text-[11px] font-semibold text-slate-600 dark:text-slate-300">
                <Keyboard className="h-3.5 w-3.5" aria-hidden="true" />
                <span>لوحة أزرار البوت</span>
              </div>
              <button
                type="button"
                onClick={() => setReplyKeyboardCollapsed((prev) => !prev)}
                className="text-[11px] font-medium text-slate-600 dark:text-slate-300 hover:underline inline-flex items-center gap-1 cursor-pointer"
              >
                <span>{replyKeyboardCollapsed ? 'إظهار' : 'إخفاء'}</span>
                {replyKeyboardCollapsed ? (
                  <ChevronUp className="h-3.5 w-3.5" aria-hidden="true" />
                ) : (
                  <ChevronDown className="h-3.5 w-3.5" aria-hidden="true" />
                )}
              </button>
            </div>

            {!replyKeyboardCollapsed && (
              <div className="space-y-1.5 max-h-36 overflow-y-auto">
                {activeReplyKeyboard.buttons.map((row, rIdx) => (
                  <div key={rIdx} className="flex flex-wrap gap-1.5">
                    {row.map((btn, bIdx) => (
                      <button
                        key={`rk:${rIdx}:${bIdx}`}
                        type="button"
                        disabled={!isConnected || isSending}
                        onClick={() => void handleSendText(btn.text, false)}
                        className="min-h-[34px] flex-1 min-w-[100px] px-2.5 py-1 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 hover:border-emerald-600 dark:hover:border-emerald-500 text-xs font-semibold text-slate-800 dark:text-slate-100 transition-colors cursor-pointer disabled:opacity-50"
                      >
                        <span dir="auto" className="[unicode-bidi:plaintext]">
                          {btn.text}
                        </span>
                      </button>
                    ))}
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </section>

      {pendingConfirm && (
        <FinancialConfirmDialog
          open
          commandText={pendingConfirm.text}
          classification={pendingConfirm.classification}
          botDisplayName={selectedBot.displayName}
          botUsername={selectedBot.username ?? null}
          botId={selectedBot.id}
          isDuplicate={pendingConfirm.isDuplicate}
          duplicateMinutesAgo={pendingConfirm.duplicateMinutesAgo}
          isSimulated={Boolean(transport.isSimulated)}
          onCancel={() => setPendingConfirm(null)}
          onConfirm={() => {
            const payload = pendingConfirm;
            setPendingConfirm(null);
            void dispatchChatText(payload.text, payload.clearComposer, payload.classification);
          }}
        />
      )}
    </div>
  );
}
