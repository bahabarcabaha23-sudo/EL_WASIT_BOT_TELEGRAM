import {
  AlertTriangle,
  ArrowLeftRight,
  CheckCircle2,
  Eye,
  EyeOff,
  KeyRound,
  LogOut,
  Monitor,
  Moon,
  Pencil,
  Plus,
  Shield,
  Smartphone,
  Sun,
  Trash2,
  UserPlus,
  Users,
} from 'lucide-react';
import { useEffect, useState, type FormEvent } from 'react';
import { useAppContext } from '../app/AppContext';
import { PWAInstallButton } from '../components/common/PWAInstallButton';
import {
  ConnectionStatusIndicator,
  ModeIndicatorBanner,
} from '../components/status/StatusIndicators';
import { usePWAInstall } from '../hooks/usePWAInstall';
import type { TelegramAccountProfile, ThemePreference } from '../storage/indexedDb';
import type { ConnectionStatus } from '../transport/BotTransport';
import { FakeTransport, type FakeBotScenario } from '../transport/FakeTransport';
import { parsePositiveIntId, sanitizeBotUsername } from '../utils/accounts';

const SCENARIOS: ReadonlyArray<{ readonly id: FakeBotScenario; readonly label: string }> = [
  { id: 'success', label: 'رد نجاح طبيعي (اكتمل الأمر بنجاح)' },
  { id: 'duplicate_3min', label: 'طلب تأكيد التكرار (خلال آخر 3 دقائق)' },
  { id: 'ooredoo_debt', label: 'تنبيه دين Ooredoo (تجاهل / تسديد)' },
  { id: 'admin_review', label: 'قيد المراجعة الإدارية (Uncertain)' },
  { id: 'admin_review_success', label: 'مراجعة إدارية متبوعة بتأكيد النجاح' },
  { id: 'admin_review_refund', label: 'مراجعة إدارية متبوعة بإرجاع الرصيد' },
  { id: 'insufficient_balance', label: 'رصيد غير كافٍ لدى البوت' },
  { id: 'operator_min_error', label: 'مبلغ أصغر من المطلوب للمشغل' },
  { id: 'unregistered_user', label: 'حساب غير مسجل لدى البوت' },
  { id: 'failed', label: 'فشل الأمر من البوت' },
  { id: 'unknown_reply', label: 'رد غير معروف الصيغة (Uncertain)' },
  { id: 'delayed_reply', label: 'رد متأخر' },
  { id: 'multi_message', label: 'ردود متعددة (انتظار ثم نجاح)' },
  { id: 'edited_message', label: 'رسالة معدّلة من البوت' },
  { id: 'duplicate_update', label: 'تحديث مكرر لنفس الرسالة' },
  { id: 'timeout', label: 'انتهاء المهلة دون رد' },
  { id: 'disconnect_during_send', label: 'انقطاع الاتصال أثناء الإرسال' },
];

export function SettingsPage() {
  const {
    runtimeConfig,
    credentialsSource,
    transport,
    authState,
    connectionStatus,
    preferences,
    accounts,
    activeAccount,
    isSwitchingAccount,
    theme,
    setTheme,
    addTelegramAccount,
    updateTelegramAccount,
    switchTelegramAccount,
    deleteTelegramAccount,
    saveGlobalTelegramSettings,
    performLogout,
    selectedBot,
    hasVerifiedBot,
    clearSelectedBot,
    setRoute,
    setShowUnauthSettings,
  } = useAppContext();

  const fakeTransport = transport instanceof FakeTransport ? transport : null;
  const { isInstalled, isInstallable, isIOS } = usePWAInstall();

  // Account management UI state
  const [feedback, setFeedback] = useState<{
    readonly type: 'success' | 'error';
    readonly text: string;
  } | null>(null);

  const [showAddForm, setShowAddForm] = useState(false);
  const [newLabel, setNewLabel] = useState('');
  const [newApiId, setNewApiId] = useState('');
  const [newApiHash, setNewApiHash] = useState('');
  const [showNewApiHash, setShowNewApiHash] = useState(false);
  const [newBotUsername, setNewBotUsername] = useState('');
  const [newExpectedBotId, setNewExpectedBotId] = useState('');

  const [editingAccountId, setEditingAccountId] = useState<string | null>(null);
  const [editLabel, setEditLabel] = useState('');
  const [editApiId, setEditApiId] = useState('');
  const [editApiHash, setEditApiHash] = useState('');
  const [showEditApiHash, setShowEditApiHash] = useState(false);
  const [clearEditApiCreds, setClearEditApiCreds] = useState(false);
  const [editBotUsername, setEditBotUsername] = useState('');
  const [editExpectedBotId, setEditExpectedBotId] = useState('');

  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  // Global Telegram API settings state
  const [globalApiId, setGlobalApiId] = useState(
    preferences.defaultApiId ? String(preferences.defaultApiId) : '',
  );
  const [globalApiHash, setGlobalApiHash] = useState('');
  const [showGlobalApiHash, setShowGlobalApiHash] = useState(false);
  const [globalBotUsername, setGlobalBotUsername] = useState(
    preferences.defaultBotUsername ?? '',
  );
  const [globalExpectedBotId, setGlobalExpectedBotId] = useState(
    preferences.defaultExpectedBotId ? String(preferences.defaultExpectedBotId) : '',
  );
  const [isSavingGlobal, setIsSavingGlobal] = useState(false);

  useEffect(() => {
    setGlobalApiId(preferences.defaultApiId ? String(preferences.defaultApiId) : '');
    setGlobalBotUsername(preferences.defaultBotUsername ?? '');
    setGlobalExpectedBotId(
      preferences.defaultExpectedBotId ? String(preferences.defaultExpectedBotId) : '',
    );
  }, [
    preferences.defaultApiId,
    preferences.defaultBotUsername,
    preferences.defaultExpectedBotId,
  ]);

  // Simulator & Logout state
  const [scenario, setScenario] = useState<FakeBotScenario>(
    fakeTransport?.getScenario() ?? 'success',
  );
  const [remoteLogoutFail, setRemoteLogoutFail] = useState(
    fakeTransport?.getRemoteLogoutFailure() ?? false,
  );
  const [confirmingLogout, setConfirmingLogout] = useState(false);
  const [isLoggingOut, setIsLoggingOut] = useState(false);

  const user = authState.kind === 'authenticated' ? authState.user : transport.getCurrentUser();
  const botIdentity = transport.getBotIdentity();

  const startEditingAccount = (acc: TelegramAccountProfile) => {
    setFeedback(null);
    setConfirmDeleteId(null);
    setEditingAccountId(acc.id);
    setEditLabel(acc.label);
    setEditApiId(acc.apiId ? String(acc.apiId) : '');
    setEditApiHash('');
    setShowEditApiHash(false);
    setClearEditApiCreds(false);
    setEditBotUsername(acc.botUsername ?? '');
    setEditExpectedBotId(acc.expectedBotId ? String(acc.expectedBotId) : '');
  };

  const handleAddAccount = async (e: FormEvent, switchImmediately: boolean) => {
    e.preventDefault();
    setFeedback(null);

    const trimmedApiId = newApiId.trim();
    const trimmedApiHash = newApiHash.trim();
    if ((trimmedApiId.length > 0) !== (trimmedApiHash.length > 0)) {
      setFeedback({
        type: 'error',
        text: 'عند تخصيص API للحساب، يجب إدخال كل من API ID و API Hash معاً أو تركهما فارغين.',
      });
      return;
    }

    let parsedApiId: number | undefined;
    if (trimmedApiId.length > 0) {
      parsedApiId = parsePositiveIntId(trimmedApiId);
      if (!parsedApiId) {
        setFeedback({
          type: 'error',
          text: 'قيمة API ID غير صالحة. يجب أن تكون رقماً صحيحاً موجباً.',
        });
        return;
      }
    }

    let parsedBotId: number | undefined;
    if (newExpectedBotId.trim().length > 0) {
      parsedBotId = parsePositiveIntId(newExpectedBotId);
      if (!parsedBotId) {
        setFeedback({
          type: 'error',
          text: 'قيمة المعرف الرقمي للبوت (BOT_ID) غير صالحة.',
        });
        return;
      }
    }

    const created = await addTelegramAccount(
      {
        label: newLabel,
        apiId: parsedApiId,
        apiHash: trimmedApiHash || undefined,
        botUsername: sanitizeBotUsername(newBotUsername),
        expectedBotId: parsedBotId,
      },
      switchImmediately,
    );

    setNewLabel('');
    setNewApiId('');
    setNewApiHash('');
    setNewBotUsername('');
    setNewExpectedBotId('');
    setShowAddForm(false);
    setFeedback({
      type: 'success',
      text: switchImmediately
        ? `تمت إضافة «${created.label}» وتفعيله الآن.`
        : `تمت إضافة «${created.label}» إلى قائمة الحسابات.`,
    });
  };

  const handleSaveEditAccount = async (e: FormEvent, account: TelegramAccountProfile) => {
    e.preventDefault();
    setFeedback(null);

    const trimmedApiId = editApiId.trim();
    const trimmedApiHash = editApiHash.trim();

    let parsedApiId: number | undefined;
    if (!clearEditApiCreds && trimmedApiId.length > 0) {
      parsedApiId = parsePositiveIntId(trimmedApiId);
      if (!parsedApiId) {
        setFeedback({
          type: 'error',
          text: 'قيمة API ID غير صالحة. يجب أن تكون رقماً صحيحاً موجباً.',
        });
        return;
      }
      if (!account.apiHash && trimmedApiHash.length === 0) {
        setFeedback({
          type: 'error',
          text: 'يرجى إدخال API Hash مع API ID لحفظ بيانات التطبيق الخاصة بهذا الحساب.',
        });
        return;
      }
    }

    if (!clearEditApiCreds && trimmedApiHash.length > 0 && !parsedApiId && !account.apiId) {
      setFeedback({
        type: 'error',
        text: 'يرجى إدخال API ID عند تعيين API Hash.',
      });
      return;
    }

    let parsedBotId: number | undefined;
    if (editExpectedBotId.trim().length > 0) {
      parsedBotId = parsePositiveIntId(editExpectedBotId);
      if (!parsedBotId) {
        setFeedback({
          type: 'error',
          text: 'قيمة المعرف الرقمي للبوت (BOT_ID) غير صالحة.',
        });
        return;
      }
    }

    await updateTelegramAccount(account.id, {
      label: editLabel,
      apiId: parsedApiId,
      apiHash: trimmedApiHash || undefined,
      clearApiCredentials: clearEditApiCreds,
      botUsername: sanitizeBotUsername(editBotUsername),
      expectedBotId: parsedBotId,
    });

    setEditingAccountId(null);
    setEditApiHash('');
    setFeedback({
      type: 'success',
      text: `تم تحديث إعدادات الحساب «${editLabel.trim() || account.label}».`,
    });
  };

  const handleSwitchAccount = async (account: TelegramAccountProfile) => {
    setFeedback(null);
    setConfirmDeleteId(null);
    setEditingAccountId(null);
    await switchTelegramAccount(account.id);
    setFeedback({
      type: 'success',
      text: `تم التبديل إلى الحساب «${account.label}».`,
    });
  };

  const handleDeleteAccount = async (account: TelegramAccountProfile) => {
    setFeedback(null);
    await deleteTelegramAccount(account.id);
    setConfirmDeleteId(null);
    setEditingAccountId(null);
    setFeedback({
      type: 'success',
      text: `تم حذف الحساب «${account.label}» ومسح جلسته المحلية.`,
    });
  };

  const handleSaveGlobalApi = async (e: FormEvent) => {
    e.preventDefault();
    setFeedback(null);

    const trimmedId = globalApiId.trim();
    const trimmedHash = globalApiHash.trim();

    let parsedId: number | undefined;
    if (trimmedId.length > 0) {
      parsedId = parsePositiveIntId(trimmedId);
      if (!parsedId) {
        setFeedback({
          type: 'error',
          text: 'قيمة API ID العامة غير صالحة. يجب أن تكون رقماً صحيحاً موجباً.',
        });
        return;
      }
      if (!preferences.defaultApiHash && trimmedHash.length === 0) {
        setFeedback({
          type: 'error',
          text: 'يرجى إدخال API Hash مع API ID لتفعيل الاتصال الحقيقي عبر MTProto.',
        });
        return;
      }
    }

    if (trimmedHash.length > 0 && !parsedId && !preferences.defaultApiId) {
      setFeedback({
        type: 'error',
        text: 'يرجى إدخال API ID عند تعيين API Hash.',
      });
      return;
    }

    let parsedBotId: number | undefined;
    if (globalExpectedBotId.trim().length > 0) {
      parsedBotId = parsePositiveIntId(globalExpectedBotId);
      if (!parsedBotId) {
        setFeedback({
          type: 'error',
          text: 'قيمة المعرف الرقمي للبوت (BOT_ID) غير صالحة.',
        });
        return;
      }
    }

    setIsSavingGlobal(true);
    try {
      await saveGlobalTelegramSettings({
        apiId: parsedId,
        apiHash: trimmedHash || undefined,
        clearApiCredentials: trimmedId.length === 0 && trimmedHash.length === 0,
        botUsername: sanitizeBotUsername(globalBotUsername),
        expectedBotId: parsedBotId,
      });
      setGlobalApiHash('');
      setFeedback({
        type: 'success',
        text: 'تم حفظ إعدادات Telegram API وتطبيقها على الاتصال الحالي.',
      });
    } finally {
      setIsSavingGlobal(false);
    }
  };

  const handleClearGlobalApi = async () => {
    setFeedback(null);
    setIsSavingGlobal(true);
    try {
      await saveGlobalTelegramSettings({
        clearApiCredentials: true,
        botUsername: sanitizeBotUsername(globalBotUsername),
        expectedBotId: parsePositiveIntId(globalExpectedBotId),
      });
      setGlobalApiId('');
      setGlobalApiHash('');
      setFeedback({
        type: 'success',
        text: 'تم مسح بيانات API المحفوظة محلياً والعودة لإعدادات البيئة الافتراضية.',
      });
    } finally {
      setIsSavingGlobal(false);
    }
  };

  const handleScenarioChange = (next: FakeBotScenario) => {
    setScenario(next);
    fakeTransport?.setScenario(next);
  };

  const handleLogout = async () => {
    setIsLoggingOut(true);
    try {
      await performLogout();
    } finally {
      setIsLoggingOut(false);
      setConfirmingLogout(false);
    }
  };

  return (
    <div className="space-y-6">
      <ModeIndicatorBanner isSimulated={Boolean(transport.isSimulated)} />

      {feedback && (
        <div
          role={feedback.type === 'error' ? 'alert' : 'status'}
          className={`rounded-xl border p-4 flex items-start gap-3 text-sm ${
            feedback.type === 'error'
              ? 'border-rose-200 dark:border-rose-900/60 bg-rose-50 dark:bg-rose-950/30 text-rose-800 dark:text-rose-200'
              : 'border-emerald-200 dark:border-emerald-900/60 bg-emerald-50 dark:bg-emerald-950/30 text-emerald-800 dark:text-emerald-200'
          }`}
        >
          {feedback.type === 'error' ? (
            <AlertTriangle className="h-5 w-5 shrink-0 mt-0.5" aria-hidden="true" />
          ) : (
            <CheckCircle2 className="h-5 w-5 shrink-0 mt-0.5" aria-hidden="true" />
          )}
          <span className="font-medium leading-relaxed">{feedback.text}</span>
        </div>
      )}

      {/* Selected Bot Summary */}
      {user && (
        <section className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="space-y-1">
            <h2 className="text-base font-bold">بوت التعبئة المختار لهذا الحساب</h2>
            {hasVerifiedBot && selectedBot ? (
              <p className="text-xs text-slate-600 dark:text-slate-300 flex flex-wrap items-center gap-2">
                <strong className="text-slate-900 dark:text-slate-100">
                  {selectedBot.displayName}
                </strong>
                {selectedBot.username && (
                  <span dir="ltr" className="ltr-digits font-mono">
                    @{selectedBot.username}
                  </span>
                )}
                <span aria-hidden="true">·</span>
                <span className="ltr-digits font-mono">ID: {selectedBot.id}</span>
              </p>
            ) : (
              <p className="text-xs text-amber-700 dark:text-amber-400">
                لم يتم اختيار بوت تعبئة بعد. اختر بوتاً من محادثاتك أو عبر البحث قبل إرسال أي أمر.
              </p>
            )}
          </div>
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => {
                setShowUnauthSettings(false);
                setRoute('bot_selection');
              }}
              className="min-h-[42px] px-4 py-2 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-semibold cursor-pointer whitespace-nowrap"
            >
              {hasVerifiedBot ? 'اختيار / تغيير البوت' : 'اختيار البوت الآن'}
            </button>
            {hasVerifiedBot && (
              <button
                type="button"
                onClick={() => void clearSelectedBot()}
                className="min-h-[42px] px-3.5 py-2 rounded-xl border border-rose-200 dark:border-rose-900/60 text-rose-700 dark:text-rose-400 text-xs font-medium hover:bg-rose-50 dark:hover:bg-rose-950/30 cursor-pointer whitespace-nowrap"
              >
                مسح اختيار البوت
              </button>
            )}
          </div>
        </section>
      )}

      {/* Multi-Account Telegram Manager */}
      <section className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="space-y-1">
            <div className="flex items-center gap-2">
              <Users className="h-5 w-5 text-emerald-700 dark:text-emerald-400" aria-hidden="true" />
              <h2 className="text-base font-bold">إدارة حسابات Telegram</h2>
            </div>
            <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
              أضف أكثر من حساب Telegram أو عدّل بيانات أي حساب وبدّل بينها؛ يحتفظ كل حساب بجلسته المستقلة داخل المتصفح.
            </p>
          </div>

          <button
            type="button"
            disabled={isSwitchingAccount}
            onClick={() => {
              setShowAddForm((prev) => !prev);
              setEditingAccountId(null);
              setConfirmDeleteId(null);
            }}
            className="min-h-[44px] px-4 py-2 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-semibold inline-flex items-center justify-center gap-2 cursor-pointer whitespace-nowrap disabled:opacity-50"
          >
            <UserPlus className="h-4 w-4" aria-hidden="true" />
            <span>{showAddForm ? 'إغلاق نموذج الإضافة' : 'إضافة حساب Telegram'}</span>
          </button>
        </div>

        {/* Add Account Form */}
        {showAddForm && (
          <form
            onSubmit={(e) => void handleAddAccount(e, true)}
            className="rounded-xl border border-emerald-200 dark:border-emerald-900/60 bg-emerald-50/40 dark:bg-emerald-950/20 p-4 sm:p-5 space-y-4"
          >
            <div className="flex items-center gap-2 text-sm font-bold text-slate-900 dark:text-slate-100">
              <Plus className="h-4 w-4 text-emerald-700 dark:text-emerald-400" aria-hidden="true" />
              <span>إضافة حساب Telegram جديد</span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <label className="block space-y-1.5 sm:col-span-2">
                <span className="text-xs font-medium text-slate-700 dark:text-slate-300">
                  الاسم التعريفي للحساب (مثال: حساب العمل، الحساب الشخصي)
                </span>
                <input
                  type="text"
                  value={newLabel}
                  onChange={(e) => setNewLabel(e.target.value)}
                  placeholder={`حساب ${accounts.length + 1}`}
                  className="w-full min-h-[44px] px-3.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
                />
              </label>

              <label className="block space-y-1.5">
                <span className="text-xs font-medium text-slate-700 dark:text-slate-300">
                  اسم مستخدم البوت (اختياري)
                </span>
                <input
                  type="text"
                  dir="ltr"
                  value={newBotUsername}
                  onChange={(e) => setNewBotUsername(e.target.value)}
                  placeholder={preferences.defaultBotUsername ?? 'اتركه فارغاً للاختيار بعد الدخول'}
                  className="w-full min-h-[44px] px-3.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm ltr-digits"
                />
              </label>

              <label className="block space-y-1.5">
                <span className="text-xs font-medium text-slate-700 dark:text-slate-300">
                  المعرف الرقمي للبوت BOT_ID (اختياري)
                </span>
                <input
                  type="text"
                  inputMode="numeric"
                  dir="ltr"
                  value={newExpectedBotId}
                  onChange={(e) => setNewExpectedBotId(e.target.value)}
                  placeholder={
                    preferences.defaultExpectedBotId
                      ? String(preferences.defaultExpectedBotId)
                      : 'اتركه فارغاً للتحقق عند الاختيار'
                  }
                  className="w-full min-h-[44px] px-3.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm ltr-digits"
                />
              </label>

              <label className="block space-y-1.5">
                <span className="text-xs font-medium text-slate-700 dark:text-slate-300">
                  Telegram API ID مخصص للحساب (اختياري)
                </span>
                <input
                  type="text"
                  inputMode="numeric"
                  dir="ltr"
                  value={newApiId}
                  onChange={(e) => setNewApiId(e.target.value)}
                  placeholder="اتركه فارغاً لاستخدام الإعدادات العامة"
                  className="w-full min-h-[44px] px-3.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm ltr-digits"
                />
              </label>

              <label className="block space-y-1.5">
                <span className="text-xs font-medium text-slate-700 dark:text-slate-300">
                  Telegram API Hash مخصص للحساب (اختياري)
                </span>
                <div className="relative">
                  <input
                    type={showNewApiHash ? 'text' : 'password'}
                    dir="ltr"
                    value={newApiHash}
                    onChange={(e) => setNewApiHash(e.target.value)}
                    placeholder="اتركه فارغاً لاستخدام الإعدادات العامة"
                    className="w-full min-h-[44px] pl-10 pr-3.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm ltr-digits"
                  />
                  <button
                    type="button"
                    onClick={() => setShowNewApiHash((v) => !v)}
                    aria-label={showNewApiHash ? 'إخفاء API Hash' : 'إظهار API Hash'}
                    className="absolute left-2 top-1/2 -translate-y-1/2 p-1.5 text-slate-500 hover:text-slate-800 dark:hover:text-slate-200 cursor-pointer"
                  >
                    {showNewApiHash ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                  </button>
                </div>
              </label>
            </div>

            <div className="flex flex-wrap items-center gap-2 pt-1">
              <button
                type="submit"
                disabled={isSwitchingAccount}
                className="min-h-[44px] px-4 py-2 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-semibold cursor-pointer disabled:opacity-50"
              >
                إضافة وتبديل لهذا الحساب
              </button>
              <button
                type="button"
                disabled={isSwitchingAccount}
                onClick={(e) => void handleAddAccount(e, false)}
                className="min-h-[44px] px-4 py-2 rounded-xl border border-slate-300 dark:border-slate-700 text-xs font-medium hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer disabled:opacity-50"
              >
                حفظ في القائمة فقط
              </button>
              <button
                type="button"
                onClick={() => setShowAddForm(false)}
                className="min-h-[44px] px-4 py-2 rounded-xl text-xs font-medium text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
              >
                إلغاء
              </button>
            </div>
          </form>
        )}

        {/* Saved Accounts List */}
        <div className="space-y-3">
          {accounts.map((acc) => {
            const isActive = acc.id === activeAccount.id;
            const isEditing = editingAccountId === acc.id;
            const isConfirmingDelete = confirmDeleteId === acc.id;
            const effectiveBot = acc.selectedBot?.username ?? acc.botUsername ?? preferences.defaultBotUsername;
            const effectiveBotId =
              acc.selectedBot?.id ?? acc.expectedBotId ?? preferences.defaultExpectedBotId;

            return (
              <div
                key={acc.id}
                className={`rounded-xl border p-4 space-y-3 transition-colors ${
                  isActive
                    ? 'border-emerald-500/80 dark:border-emerald-600/80 bg-emerald-50/30 dark:bg-emerald-950/15'
                    : 'border-slate-200 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-950/40'
                }`}
              >
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div className="space-y-1 min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-sm font-bold text-slate-900 dark:text-slate-100">
                        {acc.label}
                      </span>
                      {isActive && (
                        <span className="px-2 py-0.5 rounded-md bg-emerald-700 text-white text-[11px] font-semibold">
                          الحساب النشط
                        </span>
                      )}
                      {acc.apiId && acc.apiHash && (
                        <span className="px-2 py-0.5 rounded-md bg-slate-200 dark:bg-slate-800 text-slate-700 dark:text-slate-300 text-[11px] font-medium">
                          API مخصص
                        </span>
                      )}
                    </div>

                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-600 dark:text-slate-400">
                      {acc.telegramUserId ? (
                        <>
                          <span>
                            المستخدم:{' '}
                            <strong className="text-slate-800 dark:text-slate-200">
                              {acc.displayName ?? 'مسجل'}
                            </strong>
                          </span>
                          {acc.username && (
                            <span className="ltr-digits font-mono">@{acc.username}</span>
                          )}
                          <span className="ltr-digits font-mono">ID: {acc.telegramUserId}</span>
                        </>
                      ) : (
                        <span>لم يُسجل الدخول في هذا الحساب بعد</span>
                      )}
                      <span>·</span>
                      <span className="ltr-digits font-mono">
                        {effectiveBot
                          ? `@${effectiveBot}${effectiveBotId ? ` (${effectiveBotId})` : ''}`
                          : effectiveBotId
                            ? `ID: ${effectiveBotId}`
                            : 'لم يُختر بوت بعد'}
                      </span>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    {!isActive && (
                      <button
                        type="button"
                        disabled={isSwitchingAccount}
                        onClick={() => void handleSwitchAccount(acc)}
                        className="min-h-[40px] px-3.5 py-2 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                      >
                        <ArrowLeftRight className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>{isSwitchingAccount ? 'جارٍ التبديل...' : 'تبديل لهذا الحساب'}</span>
                      </button>
                    )}

                    <button
                      type="button"
                      disabled={isSwitchingAccount}
                      onClick={() =>
                        isEditing ? setEditingAccountId(null) : startEditingAccount(acc)
                      }
                      className="min-h-[40px] px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 text-xs font-medium inline-flex items-center gap-1.5 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer disabled:opacity-50"
                    >
                      <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>{isEditing ? 'إلغاء التعديل' : 'تعديل'}</span>
                    </button>

                    {(accounts.length > 1 || acc.telegramUserId !== undefined) && (
                      <button
                        type="button"
                        disabled={isSwitchingAccount}
                        onClick={() => {
                          setConfirmDeleteId(isConfirmingDelete ? null : acc.id);
                          setEditingAccountId(null);
                        }}
                        aria-label={`حذف الحساب ${acc.label}`}
                        className="min-h-[40px] px-3 py-2 rounded-xl border border-rose-200 dark:border-rose-900/60 text-rose-700 dark:text-rose-400 text-xs font-medium inline-flex items-center gap-1.5 hover:bg-rose-50 dark:hover:bg-rose-950/30 cursor-pointer disabled:opacity-50"
                      >
                        <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>حذف</span>
                      </button>
                    )}
                  </div>
                </div>

                {/* Confirm Delete Inline Bar */}
                {isConfirmingDelete && (
                  <div className="rounded-lg border border-rose-200 dark:border-rose-900/60 bg-rose-50 dark:bg-rose-950/30 p-3 flex flex-wrap items-center justify-between gap-3 text-xs">
                    <span className="text-rose-800 dark:text-rose-200 font-medium">
                      سيتم حذف «{acc.label}» ومسح جلسته المحلية من المتصفح نهائياً. هل تريد المتابعة؟
                    </span>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        disabled={isSwitchingAccount}
                        onClick={() => void handleDeleteAccount(acc)}
                        className="min-h-[36px] px-3 py-1.5 rounded-lg bg-rose-700 hover:bg-rose-800 text-white font-semibold cursor-pointer disabled:opacity-50"
                      >
                        تأكيد الحذف
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteId(null)}
                        className="min-h-[36px] px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 font-medium cursor-pointer"
                      >
                        إلغاء
                      </button>
                    </div>
                  </div>
                )}

                {/* Edit Account Form */}
                {isEditing && (
                  <form
                    onSubmit={(e) => void handleSaveEditAccount(e, acc)}
                    className="pt-3 border-t border-slate-200 dark:border-slate-800 space-y-3"
                  >
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <label className="block space-y-1 sm:col-span-2">
                        <span className="text-xs font-medium text-slate-700 dark:text-slate-300">
                          الاسم التعريفي للحساب
                        </span>
                        <input
                          type="text"
                          value={editLabel}
                          onChange={(e) => setEditLabel(e.target.value)}
                          required
                          className="w-full min-h-[42px] px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
                        />
                      </label>

                      <label className="block space-y-1">
                        <span className="text-xs font-medium text-slate-700 dark:text-slate-300">
                          اسم مستخدم البوت (اتركه فارغاً للافتراضي)
                        </span>
                        <input
                          type="text"
                          dir="ltr"
                          value={editBotUsername}
                          onChange={(e) => setEditBotUsername(e.target.value)}
                          placeholder={preferences.defaultBotUsername ?? 'اتركه فارغاً للاختيار بعد الدخول'}
                          className="w-full min-h-[42px] px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm ltr-digits"
                        />
                      </label>

                      <label className="block space-y-1">
                        <span className="text-xs font-medium text-slate-700 dark:text-slate-300">
                          المعرف الرقمي للبوت BOT_ID (اختياري)
                        </span>
                        <input
                          type="text"
                          inputMode="numeric"
                          dir="ltr"
                          value={editExpectedBotId}
                          onChange={(e) => setEditExpectedBotId(e.target.value)}
                          placeholder={
                            preferences.defaultExpectedBotId
                              ? String(preferences.defaultExpectedBotId)
                              : 'اتركه فارغاً للتحقق عند الاختيار'
                          }
                          className="w-full min-h-[42px] px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm ltr-digits"
                        />
                      </label>

                      <label className="block space-y-1">
                        <span className="text-xs font-medium text-slate-700 dark:text-slate-300">
                          API ID مخصص لهذا الحساب (اختياري)
                        </span>
                        <input
                          type="text"
                          inputMode="numeric"
                          dir="ltr"
                          disabled={clearEditApiCreds}
                          value={editApiId}
                          onChange={(e) => setEditApiId(e.target.value)}
                          placeholder="استخدام الإعدادات العامة"
                          className="w-full min-h-[42px] px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm ltr-digits disabled:opacity-50"
                        />
                      </label>

                      <label className="block space-y-1">
                        <span className="text-xs font-medium text-slate-700 dark:text-slate-300">
                          {acc.apiHash
                            ? 'API Hash مخصص (محفوظ — أدخل قيمة جديدة للتغيير)'
                            : 'API Hash مخصص لهذا الحساب (اختياري)'}
                        </span>
                        <div className="relative">
                          <input
                            type={showEditApiHash ? 'text' : 'password'}
                            dir="ltr"
                            disabled={clearEditApiCreds}
                            value={editApiHash}
                            onChange={(e) => setEditApiHash(e.target.value)}
                            placeholder={acc.apiHash ? '••••••••••••' : 'استخدام الإعدادات العامة'}
                            className="w-full min-h-[42px] pl-10 pr-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm ltr-digits disabled:opacity-50"
                          />
                          <button
                            type="button"
                            onClick={() => setShowEditApiHash((v) => !v)}
                            aria-label={showEditApiHash ? 'إخفاء API Hash' : 'إظهار API Hash'}
                            className="absolute left-2 top-1/2 -translate-y-1/2 p-1.5 text-slate-500 hover:text-slate-800 dark:hover:text-slate-200 cursor-pointer"
                          >
                            {showEditApiHash ? (
                              <EyeOff className="h-4 w-4" />
                            ) : (
                              <Eye className="h-4 w-4" />
                            )}
                          </button>
                        </div>
                      </label>
                    </div>

                    {(acc.apiId || acc.apiHash) && (
                      <label className="flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={clearEditApiCreds}
                          onChange={(e) => setClearEditApiCreds(e.target.checked)}
                          className="h-4 w-4 rounded border-slate-300"
                        />
                        <span>إزالة بيانات API المخصصة لهذا الحساب والاعتماد على الإعدادات العامة</span>
                      </label>
                    )}

                    <div className="flex items-center gap-2">
                      <button
                        type="submit"
                        disabled={isSwitchingAccount}
                        className="min-h-[40px] px-4 py-2 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-semibold cursor-pointer disabled:opacity-50"
                      >
                        حفظ التعديلات
                      </button>
                      <button
                        type="button"
                        onClick={() => setEditingAccountId(null)}
                        className="min-h-[40px] px-4 py-2 rounded-xl border border-slate-300 dark:border-slate-700 text-xs font-medium cursor-pointer"
                      >
                        إلغاء
                      </button>
                    </div>
                  </form>
                )}
              </div>
            );
          })}
        </div>
      </section>

      {/* Global Telegram API & Bot Configuration */}
      <section className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-4">
        <div className="space-y-1">
          <div className="flex items-center gap-2">
            <KeyRound className="h-5 w-5 text-emerald-700 dark:text-emerald-400" aria-hidden="true" />
            <h2 className="text-base font-bold">إعدادات اتصال Telegram API (والبوت الافتراضي الاختياري)</h2>
          </div>
          <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
            أضف أو عدّل <span className="ltr-digits font-mono">API ID</span> و{' '}
            <span className="ltr-digits font-mono">API Hash</span> من{' '}
            <span className="ltr-digits font-mono">my.telegram.org</span> لتفعيل الاتصال الحقيقي عبر MTProto مباشرة من متصفحك. إعدادات البوت الافتراضية أدناه اختيارية ومتقدمة ويمكن اختيار البوت من قائمة محادثاتك بعد الدخول.
          </p>
        </div>

        <div className="rounded-xl bg-slate-50 dark:bg-slate-950/60 border border-slate-200 dark:border-slate-800 px-4 py-3 text-xs flex flex-wrap items-center justify-between gap-2">
          <span className="text-slate-600 dark:text-slate-400">مصدر إعدادات API المستخدم حالياً:</span>
          <span className="font-semibold text-slate-900 dark:text-slate-100">
            {credentialsSource === 'account'
              ? 'مخصص للحساب النشط'
              : credentialsSource === 'saved'
                ? 'محفوظ محلياً في المتصفح (IndexedDB)'
                : credentialsSource === 'env'
                  ? 'متغيرات البيئة (.env)'
                  : 'غير مهيأة (وضع المحاكاة المحلي نشط)'}
          </span>
        </div>

        <form onSubmit={(e) => void handleSaveGlobalApi(e)} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <label className="block space-y-1.5">
              <span className="text-xs font-medium text-slate-700 dark:text-slate-300">
                Telegram API ID
              </span>
              <input
                type="text"
                inputMode="numeric"
                dir="ltr"
                value={globalApiId}
                onChange={(e) => setGlobalApiId(e.target.value)}
                placeholder="مثال: 12345678"
                className="w-full min-h-[44px] px-3.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm ltr-digits"
              />
            </label>

            <label className="block space-y-1.5">
              <span className="text-xs font-medium text-slate-700 dark:text-slate-300">
                {preferences.defaultApiHash
                  ? 'Telegram API Hash (محفوظ — أدخل قيمة جديدة للتحديث)'
                  : 'Telegram API Hash'}
              </span>
              <div className="relative">
                <input
                  type={showGlobalApiHash ? 'text' : 'password'}
                  dir="ltr"
                  value={globalApiHash}
                  onChange={(e) => setGlobalApiHash(e.target.value)}
                  placeholder={preferences.defaultApiHash ? '••••••••••••••••••••' : '32-char hex string'}
                  className="w-full min-h-[44px] pl-10 pr-3.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm ltr-digits"
                />
                <button
                  type="button"
                  onClick={() => setShowGlobalApiHash((v) => !v)}
                  aria-label={showGlobalApiHash ? 'إخفاء API Hash' : 'إظهار API Hash'}
                  className="absolute left-2 top-1/2 -translate-y-1/2 p-1.5 text-slate-500 hover:text-slate-800 dark:hover:text-slate-200 cursor-pointer"
                >
                  {showGlobalApiHash ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
              </div>
            </label>

            <label className="block space-y-1.5">
              <span className="text-xs font-medium text-slate-700 dark:text-slate-300">
                اسم مستخدم البوت الافتراضي (متقدم — اختياري)
              </span>
              <input
                type="text"
                dir="ltr"
                value={globalBotUsername}
                onChange={(e) => setGlobalBotUsername(e.target.value)}
                placeholder="example_bot"
                className="w-full min-h-[44px] px-3.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm ltr-digits"
              />
            </label>

            <label className="block space-y-1.5">
              <span className="text-xs font-medium text-slate-700 dark:text-slate-300">
                المعرف الرقمي للبوت BOT_ID (متقدم — اختياري)
              </span>
              <input
                type="text"
                inputMode="numeric"
                dir="ltr"
                value={globalExpectedBotId}
                onChange={(e) => setGlobalExpectedBotId(e.target.value)}
                placeholder="اتركه فارغاً للاختيار والتحقق بعد الدخول"
                className="w-full min-h-[44px] px-3.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm ltr-digits"
              />
            </label>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="submit"
              disabled={isSavingGlobal || isSwitchingAccount}
              className="min-h-[44px] px-5 py-2.5 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-semibold cursor-pointer disabled:opacity-50"
            >
              {isSavingGlobal ? 'جارٍ الحفظ والتطبيق...' : 'حفظ وتطبيق إعدادات API'}
            </button>
            {(preferences.defaultApiId || preferences.defaultApiHash) && (
              <button
                type="button"
                disabled={isSavingGlobal || isSwitchingAccount}
                onClick={() => void handleClearGlobalApi()}
                className="min-h-[44px] px-4 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 text-xs font-medium hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer disabled:opacity-50"
              >
                مسح بيانات API المحفوظة محلياً
              </button>
            )}
          </div>
        </form>
      </section>

      {/* Account & Bot Info */}
      <section className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-4">
        <h2 className="text-base font-bold">معلومات الحساب النشط والاتصال</h2>
        <dl className="divide-y divide-slate-100 dark:divide-slate-800 text-sm">
          <div className="py-3 flex items-center justify-between gap-4">
            <dt className="text-slate-500 dark:text-slate-400">ملف الحساب في التطبيق</dt>
            <dd className="font-semibold">{activeAccount.label}</dd>
          </div>
          <div className="py-3 flex items-center justify-between gap-4">
            <dt className="text-slate-500 dark:text-slate-400">الاسم المسجل في Telegram</dt>
            <dd className="font-semibold">{user?.displayName ?? 'غير مسجل الدخول'}</dd>
          </div>
          <div className="py-3 flex items-center justify-between gap-4">
            <dt className="text-slate-500 dark:text-slate-400">معرف المستخدم</dt>
            <dd className="ltr-digits font-mono">{user?.id ?? '—'}</dd>
          </div>
          <div className="py-3 flex items-center justify-between gap-4">
            <dt className="text-slate-500 dark:text-slate-400">نوع الاتصال</dt>
            <dd className="font-medium">
              {fakeTransport
                ? 'وضع المحاكاة المحلي (FakeTransport)'
                : 'اتصال MTProto مباشر عبر المتصفح'}
            </dd>
          </div>
          <div className="py-3 flex items-center justify-between gap-4">
            <dt className="text-slate-500 dark:text-slate-400">اتصال Telegram</dt>
            <dd>
              <ConnectionStatusIndicator
                status={connectionStatus}
                isSimulated={transport.isSimulated}
                hasSelectedBot={hasVerifiedBot}
              />
            </dd>
          </div>
          <div className="py-3 flex items-center justify-between gap-4">
            <dt className="text-slate-500 dark:text-slate-400">البوت المعتمد</dt>
            <dd className="ltr-digits font-semibold">
              {hasVerifiedBot && botIdentity.expectedBotId !== null ? (
                <>
                  {botIdentity.botUsername ? `@${botIdentity.botUsername}` : botIdentity.displayName ?? 'بوت مختار'}{' '}
                  <span className="font-mono text-xs text-slate-500">
                    ({runtimeConfig.expectedBotId ?? botIdentity.expectedBotId})
                  </span>
                </>
              ) : (
                <span className="text-amber-700 dark:text-amber-400 font-medium">
                  لم يُختر بوت بعد
                </span>
              )}
            </dd>
          </div>
        </dl>
      </section>

      {/* Theme Selector */}
      <section className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-4">
        <h2 className="text-base font-bold">المظهر</h2>
        <div className="grid grid-cols-3 gap-2">
          {(
            [
              { id: 'light', label: 'فاتح', Icon: Sun },
              { id: 'dark', label: 'داكن', Icon: Moon },
              { id: 'system', label: 'حسب النظام', Icon: Monitor },
            ] as ReadonlyArray<{
              readonly id: ThemePreference;
              readonly label: string;
              readonly Icon: typeof Sun;
            }>
          ).map(({ id, label, Icon }) => (
            <button
              key={id}
              type="button"
              onClick={() => void setTheme(id)}
              aria-pressed={theme === id}
              className={`min-h-[48px] px-3 py-2 rounded-xl border text-sm font-medium inline-flex items-center justify-center gap-2 cursor-pointer ${
                theme === id
                  ? 'border-emerald-700 bg-emerald-700 text-white dark:border-emerald-500 dark:bg-emerald-600'
                  : 'border-slate-200 dark:border-slate-800 hover:bg-slate-100 dark:hover:bg-slate-800'
              }`}
            >
              <Icon className="h-4 w-4" aria-hidden="true" />
              <span>{label}</span>
            </button>
          ))}
        </div>
      </section>

      {/* Manual Session Revoke Instructions */}
      <section className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-3">
        <div className="flex items-center gap-2">
          <Shield className="h-5 w-5 text-emerald-700 dark:text-emerald-400" aria-hidden="true" />
          <h2 className="text-base font-bold">إلغاء جلسة التطبيق يدوياً من Telegram</h2>
        </div>
        <ol className="list-decimal pr-5 space-y-1.5 text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
          <li>افتح تطبيق Telegram الرسمي على هاتفك أو جهازك.</li>
          <li>انتقل إلى الإعدادات (Settings) ثم الأجهزة (Devices / Active Sessions).</li>
          <li>ابحث عن جلسة هذا المتصفح ضمن الجلسات النشطة واختر إنهاء الجلسة (Terminate Session).</li>
        </ol>
      </section>

      {/* PWA Install Status */}
      <section className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-3">
        <div className="flex items-center justify-between gap-4">
          <div className="flex items-center gap-2">
            <Smartphone className="h-5 w-5 text-emerald-700 dark:text-emerald-400" aria-hidden="true" />
            <h2 className="text-base font-bold">تثبيت التطبيق على الجهاز (PWA)</h2>
          </div>
          <PWAInstallButton />
        </div>
        {isInstalled ? (
          <p className="text-sm text-emerald-700 dark:text-emerald-400 font-medium inline-flex items-center gap-2">
            <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>التطبيق مثبت ويعمل حالياً في الوضع المستقل.</span>
          </p>
        ) : isInstallable || isIOS ? (
          <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
            يمكنك تثبيت «وسيط التعبئة» على الشاشة الرئيسية لتجربة أسرع وتصفح سجل المحادثة المحلي دون اتصال.
          </p>
        ) : (
          <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
            لتثبيت التطبيق من متصفحك، افتح قائمة المتصفح واختر «تثبيت التطبيق» أو «إضافة إلى الشاشة الرئيسية». يُخزن سجل المحادثة وجلسة المتصفح محلياً فقط.
          </p>
        )}
      </section>

      {/* FakeTransport QA Simulator (Active only in simulation/fallback mode) */}
      {fakeTransport && (
        <section className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-4">
          <div className="space-y-1">
            <h2 className="text-base font-bold">أدوات محاكاة البروتوكول (FakeTransport)</h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              لتجربة جميع حالات البوت الحقيقية وانقطاع الاتصال في وضع المحاكاة المحلي.
            </p>
          </div>

          <label className="block space-y-1.5">
            <span className="text-xs font-semibold text-slate-600 dark:text-slate-400">
              سيناريو رد البوت عند الإرسال القادم
            </span>
            <select
              value={scenario}
              onChange={(e) => handleScenarioChange(e.target.value as FakeBotScenario)}
              className="w-full min-h-[44px] px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
            >
              {SCENARIOS.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.label}
                </option>
              ))}
            </select>
          </label>

          <div className="space-y-2">
            <span className="text-xs font-semibold text-slate-600 dark:text-slate-400 block">
              محاكاة حالة الاتصال
            </span>
            <div className="flex flex-wrap gap-2">
              {(
                [
                  { id: 'connected', label: 'متصل' },
                  { id: 'connecting', label: 'جارٍ الاتصال' },
                  { id: 'reconnecting', label: 'إعادة الاتصال' },
                  { id: 'offline', label: 'Offline' },
                  { id: 'session_expired', label: 'انتهت الجلسة' },
                ] as ReadonlyArray<{ readonly id: ConnectionStatus; readonly label: string }>
              ).map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => fakeTransport.simulateConnectionStatus(item.id)}
                  className="min-h-[38px] px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-medium hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                >
                  {item.label}
                </button>
              ))}
            </div>
          </div>

          <label className="flex items-center gap-2.5 text-xs text-slate-700 dark:text-slate-300 cursor-pointer">
            <input
              type="checkbox"
              checked={remoteLogoutFail}
              onChange={(e) => {
                setRemoteLogoutFail(e.target.checked);
                fakeTransport.setRemoteLogoutFailure(e.target.checked);
              }}
              className="h-4 w-4 rounded border-slate-300"
            />
            <span>محاكاة فشل إلغاء التفويض من خوادم Telegram عند تسجيل الخروج</span>
          </label>
        </section>
      )}

      {/* Logout & Version */}
      <section className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="space-y-1">
          <p className="text-sm font-bold">تسجيل الخروج وإنهاء الجلسة</p>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            الإصدار <span className="ltr-digits">1.0.0</span> — عميل ويب مستقل عبر MTProto مع اختيار ديناميكي للبوت
          </p>
        </div>

        {user && (
          !confirmingLogout ? (
            <button
              type="button"
              onClick={() => setConfirmingLogout(true)}
              className="min-h-[44px] px-5 py-2.5 rounded-xl bg-rose-700 hover:bg-rose-800 text-white text-sm font-semibold inline-flex items-center justify-center gap-2 cursor-pointer whitespace-nowrap"
            >
              <LogOut className="h-4 w-4" aria-hidden="true" />
              <span>تسجيل الخروج</span>
            </button>
          ) : (
            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={isLoggingOut}
                onClick={() => void handleLogout()}
                className="min-h-[44px] px-4 py-2 rounded-xl bg-rose-700 hover:bg-rose-800 text-white text-xs font-semibold cursor-pointer disabled:opacity-50"
              >
                {isLoggingOut ? 'جارٍ الإلغاء...' : 'تأكيد الخروج وحذف الجلسة'}
              </button>
              <button
                type="button"
                disabled={isLoggingOut}
                onClick={() => setConfirmingLogout(false)}
                className="min-h-[44px] px-4 py-2 rounded-xl border border-slate-300 dark:border-slate-700 text-xs font-medium cursor-pointer"
              >
                إلغاء
              </button>
            </div>
          )
        )}
      </section>
    </div>
  );
}
