import {
  AlertTriangle,
  AtSign,
  Bot,
  CheckCircle2,
  Loader2,
  MessageSquare,
  RefreshCw,
  Search,
  ShieldAlert,
  ShieldCheck,
  Trash2,
} from 'lucide-react';
import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { useAppContext } from '../app/AppContext';
import { ModeIndicatorBanner, StateNoticePanel } from '../components/status/StatusIndicators';
import type {
  BotDialogCandidate,
  BotSelectionResult,
} from '../transport/BotTransport';
import { parsePositiveIntId, sanitizeBotUsername } from '../utils/accounts';

type SelectionTab = 'dialogs' | 'search' | 'manual';

export function BotSelectionPage() {
  const {
    transport,
    selectedBot,
    hasVerifiedBot,
    dialogBots,
    isLoadingDialogBots,
    dialogBotsError,
    refreshDialogBots,
    searchBots,
    resolveBotByUsername,
    selectAndVerifyBot,
    clearSelectedBot,
    setRoute,
  } = useAppContext();

  const [tab, setTab] = useState<SelectionTab>('dialogs');
  const [dialogFilter, setDialogFilter] = useState('');

  // Search tab state
  const [searchQuery, setSearchQuery] = useState('');
  const [searchResults, setSearchResults] = useState<readonly BotDialogCandidate[]>([]);
  const [isSearching, setIsSearching] = useState(false);
  const [searchMessage, setSearchMessage] = useState<string | null>(null);
  const [searchUnavailable, setSearchUnavailable] = useState(false);
  const [hasSearched, setHasSearched] = useState(false);

  // Manual tab state
  const [manualUsername, setManualUsername] = useState('');
  const [manualExpectedId, setManualExpectedId] = useState('');
  const [isResolvingManual, setIsResolvingManual] = useState(false);

  // Confirmation & error state
  const [pendingCandidate, setPendingCandidate] = useState<{
    readonly bot: BotDialogCandidate;
    readonly pinnedExpectedId?: number;
  } | null>(null);
  const [confirmIdentityChecked, setConfirmIdentityChecked] = useState(false);
  const [isSelecting, setIsSelecting] = useState(false);
  const [selectionError, setSelectionError] = useState<
    Exclude<BotSelectionResult, { ok: true }> | null
  >(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);

  useEffect(() => {
    void refreshDialogBots();
  }, [refreshDialogBots]);

  useEffect(() => {
    setConfirmIdentityChecked(false);
  }, [pendingCandidate]);

  const filteredDialogs = useMemo(() => {
    const q = dialogFilter.trim().replace(/^@+/, '').toLowerCase();
    if (!q) return dialogBots;
    return dialogBots.filter(
      (b) =>
        b.displayName.toLowerCase().includes(q) ||
        (b.username?.toLowerCase().includes(q) ?? false) ||
        String(b.id).includes(q),
    );
  }, [dialogBots, dialogFilter]);

  const handleSearchSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setSelectionError(null);
    setSuccessMessage(null);
    setHasSearched(true);
    setIsSearching(true);
    setSearchMessage(null);
    setSearchUnavailable(false);
    try {
      const res = await searchBots(searchQuery);
      setSearchResults(res.bots);
      setSearchUnavailable(Boolean(res.unavailable));
      if (!res.ok) {
        setSearchMessage(res.errorMessageAr ?? 'تعذر إتمام البحث في Telegram حالياً.');
      } else if (res.bots.length === 0) {
        setSearchMessage(
          'لم تظهر أي بوتات مطابقة لهذا البحث. يمكنك تجربة إدخال @username يدوياً أو بدء محادثة مع البوت في Telegram أولاً.',
        );
      }
    } finally {
      setIsSearching(false);
    }
  };

  const handleManualResolve = async (e: FormEvent) => {
    e.preventDefault();
    setSelectionError(null);
    setSuccessMessage(null);

    const cleaned = sanitizeBotUsername(manualUsername);
    if (!cleaned) {
      setSelectionError({
        ok: false,
        errorCode: 'INVALID_USERNAME',
        errorMessageAr: 'يرجى إدخال اسم مستخدم البوت مثل example_bot.',
      });
      return;
    }

    let pinnedId: number | undefined;
    if (manualExpectedId.trim().length > 0) {
      pinnedId = parsePositiveIntId(manualExpectedId);
      if (!pinnedId) {
        setSelectionError({
          ok: false,
          errorCode: 'INVALID_USERNAME',
          errorMessageAr: 'المعرف الرقمي المتوقع (BOT_ID) يجب أن يكون رقماً صحيحاً موجباً.',
        });
        return;
      }
    }

    setIsResolvingManual(true);
    try {
      const res = await resolveBotByUsername(cleaned);
      if (!res.ok) {
        setSelectionError(res);
        return;
      }

      if (pinnedId !== undefined && res.bot.id !== pinnedId) {
        setSelectionError({
          ok: false,
          errorCode: 'BOT_IDENTITY_MISMATCH',
          errorMessageAr: `المعرف الرقمي الفعلي للبوت @${res.bot.username ?? cleaned} هو (${res.bot.id}) ولا يطابق المعرف المتوقع الذي أدخلته (${pinnedId}). تم إيقاف الاختيار حمايةً لحسابك.`,
          botMismatch: {
            botUsername: res.bot.username ?? cleaned,
            expectedBotId: pinnedId,
            resolvedBotId: res.bot.id,
            peerType: 'user',
            isBot: true,
            resolvedUsername: res.bot.username,
          },
        });
        return;
      }

      setPendingCandidate({
        bot: {
          id: res.bot.id,
          displayName: res.bot.displayName,
          username: res.bot.username,
          isBot: true,
          isTelegramVerified: res.bot.isTelegramVerified,
          source: 'manual',
        },
        pinnedExpectedId: pinnedId,
      });
    } finally {
      setIsResolvingManual(false);
    }
  };

  const handleConfirmSelection = async () => {
    if (!pendingCandidate || !confirmIdentityChecked || isSelecting) return;
    setIsSelecting(true);
    setSelectionError(null);
    setSuccessMessage(null);
    try {
      const res = await selectAndVerifyBot({
        id: pendingCandidate.bot.id,
        username: pendingCandidate.bot.username,
        displayName: pendingCandidate.bot.displayName,
        expectedBotId: pendingCandidate.pinnedExpectedId,
        source: pendingCandidate.bot.source,
      });
      if (!res.ok) {
        setSelectionError(res);
        setPendingCandidate(null);
        return;
      }
      setPendingCandidate(null);
      setSuccessMessage(
        `تم التحقق من البوت «${res.bot.displayName}» (${res.bot.username ? `@${res.bot.username} · ` : ''}ID: ${res.bot.id}) واعتماده بنجاح.`,
      );
    } finally {
      setIsSelecting(false);
    }
  };

  const renderBotCard = (bot: BotDialogCandidate) => {
    const isCurrent = selectedBot?.id === bot.id && hasVerifiedBot;
    return (
      <div
        key={`${bot.source}:${bot.id}`}
        className={`rounded-xl border p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 transition-colors ${
          isCurrent
            ? 'border-emerald-500 bg-emerald-50/40 dark:bg-emerald-950/20'
            : 'border-slate-200 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-950/40'
        }`}
      >
        <div className="min-w-0 space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <Bot className="h-4 w-4 text-emerald-700 dark:text-emerald-400 shrink-0" aria-hidden="true" />
            <span className="text-sm font-bold text-slate-900 dark:text-slate-100 truncate">
              {bot.displayName}
            </span>
            {bot.isTelegramVerified && (
              <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-sky-700 dark:text-sky-400">
                <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                <span>موثق من Telegram</span>
              </span>
            )}
            {isCurrent && (
              <span className="text-[11px] font-semibold text-emerald-700 dark:text-emerald-400">
                (المختار حالياً)
              </span>
            )}
          </div>
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-600 dark:text-slate-400">
            {bot.username ? (
              <span dir="ltr" className="ltr-digits font-mono">
                @{bot.username}
              </span>
            ) : (
              <span>بدون اسم مستخدم عام</span>
            )}
            <span aria-hidden="true">·</span>
            <span className="ltr-digits font-mono">ID: {bot.id}</span>
          </div>
        </div>

        <button
          type="button"
          onClick={() => {
            setSelectionError(null);
            setSuccessMessage(null);
            setPendingCandidate({ bot });
          }}
          className="min-h-[42px] px-4 py-2 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-semibold cursor-pointer whitespace-nowrap shrink-0"
        >
          {isCurrent ? 'إعادة التحقق' : 'اختيار هذا البوت'}
        </button>
      </div>
    );
  };

  return (
    <div className="space-y-6">
      <ModeIndicatorBanner isSimulated={Boolean(transport.isSimulated)} />

      {/* Current Active Selected Bot */}
      {selectedBot && hasVerifiedBot ? (
        <section className="rounded-2xl border border-emerald-300 dark:border-emerald-800/80 bg-emerald-50/50 dark:bg-emerald-950/20 p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="space-y-1">
            <div className="inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-800 dark:text-emerald-300">
              <ShieldCheck className="h-4 w-4" aria-hidden="true" />
              <span>البوت المعتمد حالياً (تم التحقق من المعرف الرقمي)</span>
            </div>
            <p className="text-base font-bold text-slate-900 dark:text-slate-100">
              {selectedBot.displayName}
            </p>
            <p className="text-xs text-slate-600 dark:text-slate-300 flex flex-wrap items-center gap-2">
              {selectedBot.username && (
                <span dir="ltr" className="ltr-digits font-mono">
                  @{selectedBot.username}
                </span>
              )}
              <span aria-hidden="true">·</span>
              <span className="ltr-digits font-mono">ID: {selectedBot.id}</span>
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setRoute('bot_mirror')}
              className="min-h-[42px] px-4 py-2 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
            >
              <MessageSquare className="h-4 w-4" aria-hidden="true" />
              <span>فتح المحادثة</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setSuccessMessage(null);
                void clearSelectedBot();
              }}
              className="min-h-[42px] px-3.5 py-2 rounded-xl border border-rose-200 dark:border-rose-900/60 text-rose-700 dark:text-rose-400 text-xs font-medium inline-flex items-center gap-1.5 hover:bg-rose-50 dark:hover:bg-rose-950/30 cursor-pointer"
            >
              <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
              <span>إلغاء الاختيار</span>
            </button>
          </div>
        </section>
      ) : (
        <StateNoticePanel
          variant="warning"
          title="لم يتم اختيار بوت التعبئة بعد"
          description="لا يمكن إرسال أي أمر مالي أو استعلام عن الرصيد قبل اختيار البوت من القائمة أدناه والتحقق من معرف Telegram الرقمي الفعلي له."
        />
      )}

      {/* Identity Notice */}
      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-4 py-3 text-xs text-slate-600 dark:text-slate-300 flex items-start gap-2.5 leading-relaxed">
        <ShieldAlert className="h-4 w-4 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" aria-hidden="true" />
        <span>
          <strong>تنبيه أمني:</strong> الاسم الظاهر للبوت وحده ليس إثباتاً لهويته؛ يتحقق التطبيق
          تلقائياً من أن المحادثة بوت حقيقي (<span dir="ltr" className="font-mono whitespace-nowrap">isBot = true</span>) ويطابق
          معرف Telegram الرقمي (<span dir="ltr" className="font-mono whitespace-nowrap">ID</span>) قبل إرسال أي أمر أو قراءة أي رد.
        </span>
      </div>

      {/* Feedback & Errors */}
      {successMessage && (
        <div
          role="status"
          className="rounded-xl border border-emerald-200 dark:border-emerald-900/60 bg-emerald-50 dark:bg-emerald-950/30 p-4 flex flex-wrap items-center justify-between gap-3 text-sm text-emerald-800 dark:text-emerald-200"
        >
          <div className="flex items-center gap-2">
            <CheckCircle2 className="h-5 w-5 shrink-0" aria-hidden="true" />
            <span className="font-medium">{successMessage}</span>
          </div>
          <button
            type="button"
            onClick={() => setRoute('bot_mirror')}
            className="min-h-[38px] px-4 py-1.5 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-semibold cursor-pointer"
          >
            الانتقال لمحادثة البوت
          </button>
        </div>
      )}

      {selectionError && (
        <div
          role="alert"
          className="rounded-xl border border-rose-200 dark:border-rose-900/60 bg-rose-50 dark:bg-rose-950/30 p-4 flex items-start gap-3 text-sm text-rose-800 dark:text-rose-200"
        >
          <AlertTriangle className="h-5 w-5 shrink-0 mt-0.5" aria-hidden="true" />
          <div className="space-y-1.5 flex-1">
            <p className="font-bold">تعذر اعتماد البوت</p>
            <p className="text-xs leading-relaxed">{selectionError.errorMessageAr}</p>
            {selectionError.errorCode === 'BOT_NOT_FOUND' && (
              <p className="text-xs text-rose-700 dark:text-rose-300 leading-relaxed">
                لإظهار البوت في حسابك: افتح تطبيق Telegram الرسمي، ابحث عن البوت، ثم اضغط زر{' '}
                <strong>Start</strong> لبدء محادثة معه، وبعدها اضغط تحديث القائمة هنا.
              </p>
            )}
          </div>
        </div>
      )}

      {/* Pending Identity Confirmation Card */}
      {pendingCandidate && (
        <section
          role="dialog"
          aria-modal="false"
          aria-label="تأكيد هوية البوت قبل الاعتماد"
          className="rounded-2xl border-2 border-emerald-600 bg-white dark:bg-slate-900 p-5 sm:p-6 space-y-4"
        >
          <div className="space-y-1">
            <h2 className="text-base font-bold text-slate-900 dark:text-slate-100">
              تأكيد هوية البوت قبل الاعتماد
            </h2>
            <p className="text-xs text-slate-600 dark:text-slate-400">
              راجع البيانات العائدة من Telegram وتأكد أن هذا هو البوت الصحيح الذي تريد توجيه الأوامر إليه.
            </p>
          </div>

          <dl className="grid grid-cols-1 sm:grid-cols-3 gap-3 rounded-xl bg-slate-50 dark:bg-slate-950/60 border border-slate-200 dark:border-slate-800 p-4 text-xs">
            <div>
              <dt className="text-slate-500 dark:text-slate-400">الاسم الظاهر</dt>
              <dd className="font-bold text-slate-900 dark:text-slate-100 mt-0.5">
                {pendingCandidate.bot.displayName}
              </dd>
            </div>
            <div>
              <dt className="text-slate-500 dark:text-slate-400">اسم المستخدم</dt>
              <dd dir="ltr" className="ltr-digits font-mono font-semibold mt-0.5">
                {pendingCandidate.bot.username ? `@${pendingCandidate.bot.username}` : 'بدون username'}
              </dd>
            </div>
            <div>
              <dt className="text-slate-500 dark:text-slate-400">معرف Telegram الرقمي</dt>
              <dd className="ltr-digits font-mono font-bold text-emerald-700 dark:text-emerald-400 mt-0.5">
                {pendingCandidate.bot.id}
              </dd>
            </div>
          </dl>

          <label className="flex items-start gap-2.5 text-xs text-slate-800 dark:text-slate-200 cursor-pointer">
            <input
              type="checkbox"
              checked={confirmIdentityChecked}
              onChange={(e) => setConfirmIdentityChecked(e.target.checked)}
              className="mt-0.5 h-4 w-4 rounded border-slate-300 text-emerald-700"
            />
            <span className="leading-relaxed">
              تحققتُ أن المعرف الرقمي{' '}
              <strong className="ltr-digits font-mono">{pendingCandidate.bot.id}</strong> يخص البوت
              الذي أرغب بالتعامل معه، وأوافق على حصر جميع الأوامر والردود في هذه المحادثة فقط.
            </span>
          </label>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={!confirmIdentityChecked || isSelecting}
              onClick={() => void handleConfirmSelection()}
              className="min-h-[44px] px-5 py-2.5 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-semibold cursor-pointer disabled:opacity-50"
            >
              {isSelecting ? 'جارٍ التحقق والاعتماد...' : 'تأكيد واعتماد هذا البوت'}
            </button>
            <button
              type="button"
              disabled={isSelecting}
              onClick={() => setPendingCandidate(null)}
              className="min-h-[44px] px-4 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 text-xs font-medium hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
            >
              إلغاء
            </button>
          </div>
        </section>
      )}

      {/* Discovery Tabs */}
      <section className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 sm:p-6 space-y-5">
        <div
          role="tablist"
          aria-label="طرق اختيار بوت التعبئة"
          className="grid grid-cols-1 sm:grid-cols-3 gap-1 p-1 rounded-xl bg-slate-100 dark:bg-slate-800"
        >
          {(
            [
              { id: 'dialogs', label: 'بوتات محادثاتك', Icon: Bot },
              { id: 'search', label: 'بحث في Telegram', Icon: Search },
              { id: 'manual', label: 'إدخال @username يدوياً', Icon: AtSign },
            ] as const
          ).map(({ id, label, Icon }) => (
            <button
              key={id}
              type="button"
              role="tab"
              aria-selected={tab === id}
              onClick={() => {
                setTab(id);
                setSelectionError(null);
              }}
              className={`min-h-[44px] px-3 py-2 rounded-lg text-xs font-semibold inline-flex items-center justify-center gap-2 transition-colors cursor-pointer ${
                tab === id
                  ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
              }`}
            >
              <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>
                {id === 'manual' ? (
                  <>
                    إدخال <span dir="ltr" className="font-mono">@username</span> يدوياً
                  </>
                ) : (
                  label
                )}
              </span>
            </button>
          ))}
        </div>

        {/* Tab 1: Dialog Bots */}
        {tab === 'dialogs' && (
          <div className="space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center gap-2.5">
              <div className="relative flex-1">
                <label htmlFor="dialog-bot-filter" className="sr-only">
                  تصفية البوتات الموجودة في محادثاتك
                </label>
                <input
                  id="dialog-bot-filter"
                  type="text"
                  value={dialogFilter}
                  onChange={(e) => setDialogFilter(e.target.value)}
                  placeholder="صفِّ القائمة بالاسم أو @username أو المعرف..."
                  className="w-full min-h-[44px] px-3.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-sm"
                />
              </div>
              <button
                type="button"
                disabled={isLoadingDialogBots}
                onClick={() => void refreshDialogBots()}
                className="min-h-[44px] px-4 py-2 rounded-xl border border-slate-300 dark:border-slate-700 text-xs font-semibold inline-flex items-center justify-center gap-1.5 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer disabled:opacity-50 whitespace-nowrap"
              >
                <RefreshCw
                  className={`h-4 w-4 ${isLoadingDialogBots ? 'animate-spin' : ''}`}
                  aria-hidden="true"
                />
                <span>{isLoadingDialogBots ? 'جارٍ الجلب...' : 'تحديث القائمة'}</span>
              </button>
            </div>

            {dialogBotsError && (
              <StateNoticePanel
                variant="warning"
                title="تعذر تحميل بوتات المحادثات"
                description={dialogBotsError}
                actionLabel="إدخال @username يدوياً"
                onAction={() => setTab('manual')}
              />
            )}

            {isLoadingDialogBots ? (
              <div className="py-8 flex flex-col items-center gap-2 text-xs text-slate-500">
                <Loader2 className="h-6 w-6 animate-spin text-emerald-700 dark:text-emerald-400" />
                <span>جارٍ جلب البوتات من محادثاتك في Telegram...</span>
              </div>
            ) : filteredDialogs.length === 0 ? (
              <StateNoticePanel
                variant="empty"
                title="لا توجد بوتات مطابقة في محادثاتك"
                description="يمكنك البحث عن البوت داخل Telegram أو إدخال @username يدوياً. تأكد من بدء محادثة مع البوت (Start) داخل تطبيق Telegram إن لم يظهر هنا."
                actionLabel="بحث في Telegram"
                onAction={() => setTab('search')}
              />
            ) : (
              <div className="space-y-2.5">{filteredDialogs.map(renderBotCard)}</div>
            )}
          </div>
        )}

        {/* Tab 2: Telegram API Search */}
        {tab === 'search' && (
          <div className="space-y-4">
            <form onSubmit={(e) => void handleSearchSubmit(e)} className="flex flex-col sm:flex-row gap-2.5">
              <label htmlFor="telegram-bot-search" className="sr-only">
                البحث عن بوت عبر Telegram API
              </label>
              <input
                id="telegram-bot-search"
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="اكتب اسم البوت أو جزءاً من @username (حرفان على الأقل)..."
                className="flex-1 min-h-[44px] px-3.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-sm"
              />
              <button
                type="submit"
                disabled={isSearching || searchQuery.trim().length < 2}
                className="min-h-[44px] px-5 py-2 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50 whitespace-nowrap"
              >
                {isSearching ? (
                  <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                ) : (
                  <Search className="h-4 w-4" aria-hidden="true" />
                )}
                <span>{isSearching ? 'جارٍ البحث...' : 'بحث'}</span>
              </button>
            </form>

            {searchMessage && (
              <StateNoticePanel
                variant={searchUnavailable ? 'warning' : 'empty'}
                title={searchUnavailable ? 'البحث العام غير متاح' : 'نتائج البحث'}
                description={searchMessage}
                actionLabel="إدخال @username يدوياً"
                onAction={() => {
                  setManualUsername(searchQuery.trim().replace(/^@+/, ''));
                  setTab('manual');
                }}
              />
            )}

            {searchResults.length > 0 && (
              <div className="space-y-2.5">{searchResults.map(renderBotCard)}</div>
            )}

            {!hasSearched && (
              <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
                يستخدم هذا البحث واجهة Telegram (<span className="font-mono">contacts.search</span>) ويعرض
                حسابات البوت فقط. إذا لم يظهر البوت أو قُيِّد البحث، انتقل لتبويب «إدخال @username يدوياً».
              </p>
            )}
          </div>
        )}

        {/* Tab 3: Manual Username + Optional Expected ID Pin */}
        {tab === 'manual' && (
          <div className="space-y-5">
            <form onSubmit={(e) => void handleManualResolve(e)} className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <label className="block space-y-1.5">
                  <span className="text-xs font-medium text-slate-700 dark:text-slate-300">
                    اسم مستخدم البوت (<span dir="ltr" className="font-mono">@username</span>)
                  </span>
                  <input
                    type="text"
                    dir="ltr"
                    value={manualUsername}
                    onChange={(e) => setManualUsername(e.target.value)}
                    placeholder="example_bot"
                    required
                    className="w-full min-h-[44px] px-3.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-sm ltr-digits"
                  />
                </label>

                <label className="block space-y-1.5">
                  <span className="text-xs font-medium text-slate-700 dark:text-slate-300">
                    المعرف الرقمي المتوقع <span dir="ltr" className="font-mono">BOT_ID</span> (اختياري)
                  </span>
                  <input
                    type="text"
                    inputMode="numeric"
                    dir="ltr"
                    value={manualExpectedId}
                    onChange={(e) => setManualExpectedId(e.target.value)}
                    placeholder="123456789"
                    className="w-full min-h-[44px] px-3.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-sm ltr-digits"
                  />
                  <span className="block text-[11px] text-slate-500 dark:text-slate-400">
                    اتركه فارغاً للتحقق من المعرف الرقمي عبر Telegram مباشرة.
                  </span>
                </label>
              </div>

              <button
                type="submit"
                disabled={isResolvingManual}
                className="min-h-[46px] px-5 py-2.5 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white text-sm font-semibold inline-flex items-center gap-2 cursor-pointer disabled:opacity-50"
              >
                {isResolvingManual ? (
                  <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                ) : (
                  <ShieldCheck className="h-4 w-4" aria-hidden="true" />
                )}
                <span>{isResolvingManual ? 'جارٍ التحقق من Telegram...' : 'البحث والتحقق من الهوية'}</span>
              </button>
            </form>

            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/60 p-4 space-y-2">
              <h3 className="text-xs font-bold text-slate-900 dark:text-slate-100">
                كيف تبدأ محادثة مع البوت إذا لم يظهر؟
              </h3>
              <ol className="list-decimal pr-5 space-y-1 text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                <li>افتح تطبيق Telegram الرسمي على هاتفك أو حاسوبك.</li>
                <li>ابحث عن اسم مستخدم البوت الصحيح (<span dir="ltr" className="font-mono">@username</span>) من المصدر الرسمي لمزود الخدمة.</li>
                <li>افتح محادثة البوت واضغط زر <strong>Start</strong> لإرسال أول رسالة وتفعيل ظهوره ضمن محادثاتك.</li>
                <li>ارجع إلى تبويب «بوتات محادثاتك» هنا واضغط «تحديث القائمة» أو أعد التحقق من اسمه يدوياً.</li>
              </ol>
            </div>
          </div>
        )}
      </section>
    </div>
  );
}
