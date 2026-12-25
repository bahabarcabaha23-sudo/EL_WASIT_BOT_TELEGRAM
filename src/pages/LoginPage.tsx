import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  KeyRound,
  Loader2,
  Moon,
  QrCode,
  RefreshCw,
  Settings,
  ShieldCheck,
  Smartphone,
  Sun,
} from 'lucide-react';
import { useEffect, useState, type FormEvent } from 'react';
import { useAppContext } from '../app/AppContext';
import { QrCodeCanvas } from '../components/auth/QrCodeCanvas';
import { PWAInstallButton } from '../components/common/PWAInstallButton';
import { BrandMark } from '../components/layout/AppShell';
import {
  ModeIndicatorBanner,
  StateNoticePanel,
} from '../components/status/StatusIndicators';
import type { AuthMethod } from '../transport/BotTransport';
import { FakeTransport } from '../transport/FakeTransport';

const COUNTRY_CODES = [
  { code: '+213', label: 'الجزائر (+213)' },
  { code: '+216', label: 'تونس (+216)' },
  { code: '+212', label: 'المغرب (+212)' },
  { code: '+20', label: 'مصر (+20)' },
  { code: '+966', label: 'السعودية (+966)' },
  { code: '+33', label: 'فرنسا (+33)' },
];

export function LoginPage() {
  const {
    runtimeConfig,
    transport,
    authState,
    activeAccount,
    accounts,
    setShowUnauthSettings,
    theme,
    setTheme,
    acceptConsentAndContinue,
    trustResolvedBotId,
    clearSelectedBot,
    performLogout,
    lastLogoutResult,
    clearLastLogoutResult,
  } = useAppContext();

  const fakeTransport = transport instanceof FakeTransport ? transport : null;

  const [consentChecked, setConsentChecked] = useState(false);
  const [confirmBotTrustChecked, setConfirmBotTrustChecked] = useState(false);
  const [isConfirmingBotTrust, setIsConfirmingBotTrust] = useState(false);
  const [isLoggingOutMismatch, setIsLoggingOutMismatch] = useState(false);
  const [method, setMethod] = useState<AuthMethod>('qr');
  const [dialCode, setDialCode] = useState('+213');
  const [localPhone, setLocalPhone] = useState('');
  const [verificationCode, setVerificationCode] = useState('');
  const [twoFactorPassword, setTwoFactorPassword] = useState('');
  const [sim2faEnabled, setSim2faEnabled] = useState(
    fakeTransport?.getRequireFake2FA() ?? false,
  );
  const [qrSecondsLeft, setQrSecondsLeft] = useState(30);

  useEffect(() => {
    setConfirmBotTrustChecked(false);
  }, [authState]);

  useEffect(() => {
    if (authState.kind !== 'qr_ready') return;
    const tick = () => {
      const remaining = Math.max(0, Math.ceil((authState.expiresAt - Date.now()) / 1000));
      setQrSecondsLeft(remaining);
    };
    tick();
    const id = setInterval(tick, 1000);
    return () => clearInterval(id);
  }, [authState]);

  const handleConsentSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!consentChecked) return;
    clearLastLogoutResult();
    await acceptConsentAndContinue();
  };

  const handleSendPhoneCode = async (e: FormEvent) => {
    e.preventDefault();
    clearLastLogoutResult();
    const cleaned = localPhone.trim().replace(/^0+/, '');
    await transport.sendPhoneCode(`${dialCode}${cleaned}`);
  };

  const handleVerifyCode = async (e: FormEvent) => {
    e.preventDefault();
    await transport.submitPhoneCode(verificationCode);
  };

  const handleVerify2fa = async (e: FormEvent) => {
    e.preventDefault();
    await transport.submitTwoFactorPassword(twoFactorPassword);
  };

  const toggle2faSim = (checked: boolean) => {
    setSim2faEnabled(checked);
    fakeTransport?.setRequireFake2FA(checked);
  };

  return (
    <div className="min-h-screen bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 flex flex-col">
      <header className="h-16 px-4 lg:px-8 border-b border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 flex items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <BrandMark />
          <span className="text-base font-bold whitespace-nowrap">وسيط التعبئة</span>
        </div>
        <div className="flex items-center gap-2">
          <PWAInstallButton />
          <button
            type="button"
            onClick={() => setShowUnauthSettings(true)}
            className="min-h-[44px] px-3 rounded-xl border border-slate-200 dark:border-slate-800 text-xs font-medium inline-flex items-center gap-2 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer whitespace-nowrap"
          >
            <Settings className="h-4 w-4" aria-hidden="true" />
            <span>الإعدادات والحسابات</span>
          </button>
          <button
            type="button"
            onClick={() => void setTheme(theme === 'dark' ? 'light' : 'dark')}
            aria-label={theme === 'dark' ? 'التبديل إلى الوضع الفاتح' : 'التبديل إلى الوضع الداكن'}
            className="min-h-[44px] min-w-[44px] px-3 rounded-xl border border-slate-200 dark:border-slate-800 text-xs font-medium inline-flex items-center gap-2 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
          >
            {theme === 'dark' ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
            <span className="hidden sm:inline">{theme === 'dark' ? 'الوضع الفاتح' : 'الوضع الداكن'}</span>
          </button>
        </div>
      </header>

      <main className="flex-1 flex items-center justify-center p-4 lg:p-8">
        <div className="w-full max-w-2xl space-y-5">
          <ModeIndicatorBanner isSimulated={Boolean(transport.isSimulated)} />

          {accounts.length > 0 && (
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-4 py-3 flex flex-wrap items-center justify-between gap-3 text-xs">
              <div className="flex flex-wrap items-center gap-2 text-slate-700 dark:text-slate-300">
                <span className="text-slate-500 dark:text-slate-400">الحساب المحدد حالياً:</span>
                <span className="font-bold text-slate-900 dark:text-slate-100">
                  {activeAccount.label}
                </span>
                <span className="text-slate-400">·</span>
                <span className="ltr-digits font-mono text-slate-600 dark:text-slate-300">
                  {runtimeConfig.botUsername
                    ? `@${runtimeConfig.botUsername}`
                    : runtimeConfig.expectedBotId !== null
                      ? `ID: ${runtimeConfig.expectedBotId}`
                      : 'لم يُختر بوت بعد'}
                </span>
              </div>
              <button
                type="button"
                onClick={() => setShowUnauthSettings(true)}
                className="font-semibold text-emerald-700 dark:text-emerald-400 hover:underline cursor-pointer"
              >
                تغيير أو إضافة حساب
              </button>
            </div>
          )}
          {lastLogoutResult && (
            <StateNoticePanel
              variant={lastLogoutResult.requiresManualRevoke ? 'warning' : 'empty'}
              title={
                lastLogoutResult.requiresManualRevoke
                  ? 'تنبيه مهم حول إلغاء الجلسة'
                  : 'تم تسجيل الخروج'
              }
              description={lastLogoutResult.messageAr}
              actionLabel="إغلاق التنبيه"
              onAction={clearLastLogoutResult}
            />
          )}

          <section className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 sm:p-8 space-y-6">
            <div className="space-y-2">
              <div className="flex items-center gap-2 text-xs font-semibold text-emerald-700 dark:text-emerald-400">
                <ShieldCheck className="h-4 w-4" aria-hidden="true" />
                <span>واجهة ويب مستقلة غير تابعة لشركة Telegram</span>
              </div>
              <h1 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-slate-100">
                تسجيل الدخول بحساب Telegram الشخصي
              </h1>
              <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
                أداة ويب لتسهيل التواصل مع بوت التعبئة الخاص بك مباشرة من حسابك الشخصي، مع اختيار البوت والتحقق من هويته الرقمية بعد تسجيل الدخول.
              </p>
            </div>

            {/* Consent & Transparency Gate */}
            {authState.kind === 'awaiting_consent' ? (
              <form onSubmit={(e) => void handleConsentSubmit(e)} className="space-y-5">
                <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/60 p-5 space-y-3">
                  <h2 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                    الموافقة والشفافية قبل الاتصال
                  </h2>
                  <ul className="space-y-2 text-sm text-slate-700 dark:text-slate-300 list-disc pr-5 leading-relaxed">
                    <li>يستخدم التطبيق واجهة Telegram API (MTProto) للاتصال بحسابك الشخصي مباشرة.</li>
                    <li>ينشئ التطبيق جلسة Telegram مستقلة وخاصة بك وحدك دون مشاركة مع أي مستخدم آخر.</li>
                    <li>تُحفظ الجلسة واختيار البوت محلياً داخل متصفحك فقط (IndexedDB)، ولا تُرسل إلى أي خادم مركزي.</li>
                    <li>لا يطلب التطبيق رمز بوت (Bot Token) ولا يُنشئ نظام أرصدة أو عمولات موازٍ.</li>
                    <li>بعد الدخول يمكنك اختيار بوت التعبئة من محادثاتك أو البحث عنه، وتقتصر الأوامر والردود على البوت المختار بعد التحقق من معرفه الرقمي.</li>
                    <li>يمكنك إلغاء جلسة هذا التطبيق في أي وقت من تطبيق Telegram عبر: الإعدادات ← الأجهزة / الجلسات النشطة (Devices / Active Sessions).</li>
                  </ul>
                </div>

                <label className="flex items-start gap-3 text-sm text-slate-800 dark:text-slate-200 cursor-pointer min-h-[44px]">
                  <input
                    type="checkbox"
                    checked={consentChecked}
                    onChange={(e) => setConsentChecked(e.target.checked)}
                    className="mt-1 h-4 w-4 rounded border-slate-300 text-emerald-700"
                  />
                  <span>قرأت وفهمت آلية عمل التطبيق وأوافق على الاتصال بحسابي الشخصي محلياً عبر المتصفح.</span>
                </label>

                <button
                  type="submit"
                  disabled={!consentChecked}
                  className="w-full min-h-[48px] px-5 py-3 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white text-sm font-semibold transition-colors disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
                >
                  الموافقة والمتابعة لتسجيل الدخول
                </button>
              </form>
            ) : (
              <div className="space-y-6">
                {/* Method Switcher */}
                {(authState.kind === 'unauthenticated' ||
                  authState.kind === 'qr_loading' ||
                  authState.kind === 'qr_ready' ||
                  authState.kind === 'error') && (
                  <div
                    role="tablist"
                    aria-label="طريقة تسجيل الدخول"
                    className="grid grid-cols-2 gap-1 p-1 rounded-xl bg-slate-100 dark:bg-slate-800"
                  >
                    <button
                      type="button"
                      role="tab"
                      aria-selected={method === 'qr'}
                      onClick={() => {
                        setMethod('qr');
                        transport.resetAuthToMethodSelection();
                      }}
                      className={`min-h-[44px] px-3 py-2 rounded-lg text-sm font-medium inline-flex items-center justify-center gap-2 transition-colors cursor-pointer whitespace-nowrap ${
                        method === 'qr'
                          ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                          : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
                      }`}
                    >
                      <QrCode className="h-4 w-4" aria-hidden="true" />
                      <span>رمز QR</span>
                    </button>
                    <button
                      type="button"
                      role="tab"
                      aria-selected={method === 'phone'}
                      onClick={() => {
                        setMethod('phone');
                        transport.resetAuthToMethodSelection();
                      }}
                      className={`min-h-[44px] px-3 py-2 rounded-lg text-sm font-medium inline-flex items-center justify-center gap-2 transition-colors cursor-pointer whitespace-nowrap ${
                        method === 'phone'
                          ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                          : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
                      }`}
                    >
                      <Smartphone className="h-4 w-4" aria-hidden="true" />
                      <span>رقم الهاتف</span>
                    </button>
                  </div>
                )}

                {authState.kind === 'error' && (
                  <div
                    role="alert"
                    className="rounded-xl border border-rose-200 dark:border-rose-900/60 bg-rose-50 dark:bg-rose-950/30 p-4 flex items-start gap-3"
                  >
                    <AlertTriangle className="h-5 w-5 text-rose-600 dark:text-rose-400 shrink-0 mt-0.5" aria-hidden="true" />
                    <div className="space-y-3 flex-1 min-w-0">
                      <div className="space-y-1">
                        <p className="text-sm font-semibold text-rose-800 dark:text-rose-300">
                          تعذر إكمال تسجيل الدخول
                        </p>
                        <p className="text-sm text-rose-700 dark:text-rose-200 leading-relaxed">
                          {authState.messageAr}
                        </p>
                      </div>

                      {authState.code === 'BOT_IDENTITY_MISMATCH' && authState.botMismatch && (
                        <div className="rounded-lg border border-rose-200 dark:border-rose-800/70 bg-white/80 dark:bg-slate-900/70 p-3 space-y-3 text-xs text-slate-800 dark:text-slate-200">
                          <dl className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                            <div>
                              <dt className="text-slate-500 dark:text-slate-400">المعرف المتوقع (BOT_ID)</dt>
                              <dd className="ltr-digits font-mono font-semibold">
                                {authState.botMismatch.expectedBotId}
                              </dd>
                            </div>
                            <div>
                              <dt className="text-slate-500 dark:text-slate-400">المعرف الفعلي من Telegram</dt>
                              <dd className="ltr-digits font-mono font-semibold">
                                {authState.botMismatch.resolvedBotId}
                              </dd>
                            </div>
                            <div>
                              <dt className="text-slate-500 dark:text-slate-400">نوع الحساب</dt>
                              <dd className="ltr-digits font-mono">
                                {authState.botMismatch.peerType} (isBot: {String(authState.botMismatch.isBot ?? false)})
                              </dd>
                            </div>
                            {authState.botMismatch.resolvedUsername && (
                              <div>
                                <dt className="text-slate-500 dark:text-slate-400">اسم المستخدم العائد</dt>
                                <dd className="ltr-digits font-mono">
                                  @{authState.botMismatch.resolvedUsername}
                                </dd>
                              </div>
                            )}
                          </dl>

                          {authState.botMismatch.peerType === 'user' &&
                            authState.botMismatch.isBot !== false && (
                              <div className="pt-2 border-t border-rose-200/80 dark:border-rose-800/50 space-y-2.5">
                                <label className="flex items-start gap-2 cursor-pointer leading-relaxed">
                                  <input
                                    type="checkbox"
                                    checked={confirmBotTrustChecked}
                                    onChange={(e) => setConfirmBotTrustChecked(e.target.checked)}
                                    className="mt-0.5 h-4 w-4 rounded border-slate-300 text-emerald-700"
                                  />
                                  <span>
                                    تحققتُ أن المعرف الرقمي{' '}
                                    <span className="ltr-digits font-mono font-semibold">
                                      {authState.botMismatch.resolvedBotId}
                                    </span>{' '}
                                    هو المعرف الحقيقي لبوت <span className="ltr-digits font-semibold">@{authState.botMismatch.botUsername}</span> وأوافق على اعتماده في هذا المتصفح.
                                  </span>
                                </label>
                                <div className="flex flex-wrap items-center gap-2">
                                  <button
                                    type="button"
                                    disabled={!confirmBotTrustChecked || isConfirmingBotTrust || isLoggingOutMismatch}
                                    onClick={() => {
                                      const resolvedId = authState.botMismatch?.resolvedBotId;
                                      if (!resolvedId) return;
                                      setIsConfirmingBotTrust(true);
                                      void trustResolvedBotId(resolvedId).finally(() =>
                                        setIsConfirmingBotTrust(false),
                                      );
                                    }}
                                    className="min-h-[40px] px-4 py-2 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-semibold disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
                                  >
                                    {isConfirmingBotTrust
                                      ? 'جارٍ التحقق والاعتماد...'
                                      : `اعتماد المعرف ${authState.botMismatch.resolvedBotId} والمتابعة`}
                                  </button>
                                  <button
                                    type="button"
                                    disabled={isConfirmingBotTrust || isLoggingOutMismatch}
                                    onClick={() => {
                                      void clearSelectedBot();
                                    }}
                                    className="min-h-[40px] px-4 py-2 rounded-lg border border-emerald-600 text-emerald-800 dark:text-emerald-300 text-xs font-semibold hover:bg-emerald-50 dark:hover:bg-emerald-950/30 disabled:opacity-50 cursor-pointer"
                                  >
                                    اختيار بوت آخر من القائمة
                                  </button>
                                  <button
                                    type="button"
                                    disabled={isConfirmingBotTrust || isLoggingOutMismatch}
                                    onClick={() => {
                                      setIsLoggingOutMismatch(true);
                                      void performLogout().finally(() =>
                                        setIsLoggingOutMismatch(false),
                                      );
                                    }}
                                    className="min-h-[40px] px-4 py-2 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-medium hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-50 cursor-pointer"
                                  >
                                    {isLoggingOutMismatch ? 'جارٍ الخروج...' : 'تسجيل الخروج وحذف الجلسة'}
                                  </button>
                                </div>
                              </div>
                            )}

                          {(authState.botMismatch.peerType !== 'user' ||
                            authState.botMismatch.isBot === false) && (
                            <div className="pt-2 border-t border-rose-200/80 dark:border-rose-800/50 flex flex-wrap items-center gap-2">
                              <button
                                type="button"
                                disabled={isLoggingOutMismatch}
                                onClick={() => {
                                  void clearSelectedBot();
                                }}
                                className="min-h-[40px] px-4 py-2 rounded-lg border border-emerald-600 text-emerald-800 dark:text-emerald-300 text-xs font-semibold hover:bg-emerald-50 dark:hover:bg-emerald-950/30 disabled:opacity-50 cursor-pointer"
                              >
                                اختيار بوت آخر من القائمة
                              </button>
                              <button
                                type="button"
                                disabled={isLoggingOutMismatch}
                                onClick={() => {
                                  setIsLoggingOutMismatch(true);
                                  void performLogout().finally(() =>
                                    setIsLoggingOutMismatch(false),
                                  );
                                }}
                                className="min-h-[40px] px-4 py-2 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-medium hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-50 cursor-pointer"
                              >
                                {isLoggingOutMismatch ? 'جارٍ الخروج...' : 'تسجيل الخروج وحذف الجلسة'}
                              </button>
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                  </div>
                )}

                {!runtimeConfig.isMtprotoConfigured && (
                  <StateNoticePanel
                    variant="warning"
                    title="وضع التجربة المحلي نشط"
                    description="يعمل التطبيق حالياً في وضع المحاكاة المحلي لأن إعدادات تطبيق Telegram API غير مهيأة في هذه النسخة."
                  />
                )}

                {/* QR Login Flow */}
                {method === 'qr' &&
                  authState.kind !== 'awaiting_phone_code' &&
                  authState.kind !== 'awaiting_2fa_password' && (
                    <div className="space-y-5 text-center">
                      {authState.kind === 'unauthenticated' || authState.kind === 'error' ? (
                        <div className="space-y-4 py-4">
                          <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
                            افتح تطبيق Telegram على هاتفك ← الإعدادات ← الأجهزة ← ربط جهاز سطح مكتب، ثم امسح رمز QR.
                          </p>
                          <button
                            type="button"
                            onClick={() => void transport.startQrLogin()}
                            className="min-h-[48px] px-6 py-3 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white text-sm font-semibold inline-flex items-center justify-center gap-2 cursor-pointer"
                          >
                            <QrCode className="h-4 w-4" aria-hidden="true" />
                            <span>
                              {fakeTransport
                                ? 'عرض رمز QR للمصادقة (محاكاة)'
                                : 'عرض رمز QR لتسجيل الدخول'}
                            </span>
                          </button>
                        </div>
                      ) : authState.kind === 'qr_loading' ? (
                        <div className="py-8 flex flex-col items-center gap-3 text-slate-600 dark:text-slate-300">
                          <Loader2 className="h-7 w-7 animate-spin text-emerald-700 dark:text-emerald-400" />
                          <span className="text-sm">
                            {fakeTransport
                              ? 'جارٍ توليد رمز QR التجريبي...'
                              : 'جارٍ الاتصال بـ Telegram وتوليد رمز QR...'}
                          </span>
                          <button
                            type="button"
                            onClick={() => transport.cancelQrLogin()}
                            className="mt-1 min-h-[40px] px-4 py-1.5 rounded-xl border border-slate-300 dark:border-slate-700 text-xs font-medium hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                          >
                            إلغاء
                          </button>
                        </div>
                      ) : authState.kind === 'qr_ready' ? (
                        <div className="space-y-4">
                          <QrCodeCanvas value={authState.qrUrl} />
                          <div className="space-y-1">
                            <p className="text-sm font-medium text-slate-800 dark:text-slate-200">
                              بانتظار مسح الرمز والموافقة من تطبيق Telegram...
                            </p>
                            <p className="text-xs text-slate-500 dark:text-slate-400">
                              يتجدد الرمز تلقائياً خلال{' '}
                              <span className="ltr-digits font-semibold">{qrSecondsLeft}</span> ثانية
                            </p>
                          </div>
                          <div className="flex flex-wrap items-center justify-center gap-3">
                            {fakeTransport && (
                              <button
                                type="button"
                                onClick={() => fakeTransport.simulateQrScannedAndComplete()}
                                className="min-h-[44px] px-4 py-2 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white text-sm font-semibold inline-flex items-center gap-2 cursor-pointer"
                              >
                                <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
                                <span>محاكاة مسح الرمز والموافقة</span>
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => void transport.startQrLogin()}
                              className="min-h-[44px] px-4 py-2 rounded-xl border border-slate-300 dark:border-slate-700 text-sm font-medium inline-flex items-center gap-2 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                            >
                              <RefreshCw className="h-4 w-4" aria-hidden="true" />
                              <span>تحديث الرمز</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => transport.cancelQrLogin()}
                              className="min-h-[44px] px-4 py-2 rounded-xl border border-slate-300 dark:border-slate-700 text-sm font-medium hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                            >
                              إلغاء
                            </button>
                          </div>
                        </div>
                      ) : authState.kind === 'qr_scanned' ? (
                        <div className="py-8 flex flex-col items-center gap-3">
                          <Loader2 className="h-7 w-7 animate-spin text-emerald-700 dark:text-emerald-400" />
                          <p className="text-sm font-semibold">تم مسح الرمز، جارٍ إتمام تسجيل الدخول...</p>
                        </div>
                      ) : null}
                    </div>
                  )}

                {/* Phone Login Flow */}
                {method === 'phone' &&
                  (authState.kind === 'unauthenticated' ||
                    authState.kind === 'sending_phone_code' ||
                    authState.kind === 'error') && (
                    <form onSubmit={(e) => void handleSendPhoneCode(e)} className="space-y-4">
                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                        <label className="block space-y-1.5">
                          <span className="text-xs font-medium text-slate-700 dark:text-slate-300">
                            الدولة ومفتاح الاتصال
                          </span>
                          <select
                            value={dialCode}
                            onChange={(e) => setDialCode(e.target.value)}
                            className="w-full min-h-[44px] px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
                          >
                            {COUNTRY_CODES.map((c) => (
                              <option key={c.code} value={c.code}>
                                {c.label}
                              </option>
                            ))}
                          </select>
                        </label>

                        <label className="block sm:col-span-2 space-y-1.5">
                          <span className="text-xs font-medium text-slate-700 dark:text-slate-300">
                            رقم الهاتف (بالأرقام اللاتينية)
                          </span>
                          <input
                            type="tel"
                            inputMode="numeric"
                            dir="ltr"
                            value={localPhone}
                            onChange={(e) => setLocalPhone(e.target.value)}
                            placeholder="550123456"
                            required
                            className="w-full min-h-[44px] px-3.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm ltr-digits"
                          />
                        </label>
                      </div>

                      <button
                        type="submit"
                        disabled={authState.kind === 'sending_phone_code'}
                        className="w-full min-h-[48px] px-5 py-3 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white text-sm font-semibold transition-colors disabled:opacity-50 cursor-pointer"
                      >
                        {authState.kind === 'sending_phone_code'
                          ? 'جارٍ إرسال رمز التحقق...'
                          : 'إرسال رمز التحقق عبر Telegram'}
                      </button>
                    </form>
                  )}

                {/* OTP Verification Step */}
                {(authState.kind === 'awaiting_phone_code' || authState.kind === 'verifying_code') && (
                  <form onSubmit={(e) => void handleVerifyCode(e)} className="space-y-4">
                    <div className="space-y-1">
                      <p className="text-sm font-semibold">أدخل رمز التحقق المرسل عبر Telegram</p>
                      {authState.kind === 'awaiting_phone_code' && (
                        <p className="text-xs text-slate-600 dark:text-slate-400">
                          الرقم: <span className="ltr-digits font-semibold">{authState.phoneNumber}</span>
                        </p>
                      )}
                    </div>

                    {authState.kind === 'awaiting_phone_code' && authState.errorMessageAr && (
                      <div
                        role="alert"
                        className="rounded-xl border border-rose-200 dark:border-rose-900/60 bg-rose-50 dark:bg-rose-950/30 p-3 text-xs font-medium text-rose-700 dark:text-rose-200"
                      >
                        {authState.errorMessageAr}
                      </div>
                    )}

                    <label className="block space-y-1.5">
                      <span className="text-xs font-medium text-slate-700 dark:text-slate-300">
                        {fakeTransport
                          ? 'رمز التحقق (في وضع المحاكاة: أي 5 أرقام، أو 00000 للخطأ، أو 99999 لانتهاء الصلاحية)'
                          : 'رمز التحقق المرسل إليك عبر تطبيق Telegram'}
                      </span>
                      <input
                        type="text"
                        inputMode="numeric"
                        dir="ltr"
                        value={verificationCode}
                        onChange={(e) => setVerificationCode(e.target.value)}
                        placeholder="12345"
                        required
                        className="w-full min-h-[44px] px-3.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm ltr-digits"
                      />
                    </label>

                    <div className="flex items-center gap-3">
                      <button
                        type="submit"
                        disabled={authState.kind === 'verifying_code'}
                        className="flex-1 min-h-[48px] px-5 py-3 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white text-sm font-semibold disabled:opacity-50 cursor-pointer"
                      >
                        {authState.kind === 'verifying_code' ? 'جارٍ التحقق...' : 'تأكيد الرمز'}
                      </button>
                      <button
                        type="button"
                        onClick={() => transport.resetAuthToMethodSelection()}
                        className="min-h-[48px] px-4 py-3 rounded-xl border border-slate-300 dark:border-slate-700 text-sm font-medium inline-flex items-center gap-1.5 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                      >
                        <ArrowRight className="h-4 w-4" aria-hidden="true" />
                        <span>رجوع</span>
                      </button>
                    </div>
                  </form>
                )}

                {/* 2FA Password Step */}
                {authState.kind === 'awaiting_2fa_password' && (
                  <form onSubmit={(e) => void handleVerify2fa(e)} className="space-y-4">
                    <div className="flex items-start gap-3">
                      <KeyRound className="h-5 w-5 text-emerald-700 dark:text-emerald-400 mt-0.5 shrink-0" />
                      <div className="space-y-1">
                        <p className="text-sm font-semibold">التحقق بخطوتين (2FA)</p>
                        <p className="text-xs text-slate-600 dark:text-slate-400">
                          هذا الحساب محمي بكلمة مرور التحقق بخطوتين. لا تُحفظ كلمة المرور في المتصفح مطلقاً.
                        </p>
                        {authState.hint && (
                          <p className="text-xs text-slate-500 dark:text-slate-400">
                            تلميح كلمة المرور: {authState.hint}
                          </p>
                        )}
                      </div>
                    </div>

                    {authState.errorMessageAr && (
                      <div
                        role="alert"
                        className="rounded-xl border border-rose-200 dark:border-rose-900/60 bg-rose-50 dark:bg-rose-950/30 p-3 text-xs font-medium text-rose-700 dark:text-rose-200"
                      >
                        {authState.errorMessageAr}
                      </div>
                    )}

                    <label className="block space-y-1.5">
                      <span className="text-xs font-medium text-slate-700 dark:text-slate-300">
                        كلمة مرور التحقق بخطوتين
                      </span>
                      <input
                        type="password"
                        value={twoFactorPassword}
                        onChange={(e) => setTwoFactorPassword(e.target.value)}
                        required
                        className="w-full min-h-[44px] px-3.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
                      />
                    </label>

                    <div className="flex items-center gap-3">
                      <button
                        type="submit"
                        className="flex-1 min-h-[48px] px-5 py-3 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white text-sm font-semibold cursor-pointer"
                      >
                        دخول بالحساب
                      </button>
                      <button
                        type="button"
                        onClick={() => transport.resetAuthToMethodSelection()}
                        className="min-h-[48px] px-4 py-3 rounded-xl border border-slate-300 dark:border-slate-700 text-sm font-medium hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                      >
                        إلغاء
                      </button>
                    </div>
                  </form>
                )}

                {/* Simulator Controls (only shown in FakeTransport mode) */}
                {fakeTransport && (
                  <details className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/60 p-4">
                    <summary className="text-xs font-semibold text-slate-700 dark:text-slate-300 cursor-pointer">
                      خيارات اختبار المصادقة (وضع المحاكاة المحلي)
                    </summary>
                    <div className="mt-3 space-y-3">
                      <label className="flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={sim2faEnabled}
                          onChange={(e) => toggle2faSim(e.target.checked)}
                          className="h-4 w-4 rounded border-slate-300"
                        />
                        <span>محاكاة طلب التحقق بخطوتين (2FA) بعد رمز الهاتف أو QR</span>
                      </label>
                      <div className="flex flex-wrap gap-2">
                        <button
                          type="button"
                          onClick={() => fakeTransport.simulateAuthError('PHONE_NUMBER_FLOOD')}
                          className="min-h-[36px] px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 text-xs hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                        >
                          محاكاة PHONE_NUMBER_FLOOD
                        </button>
                        <button
                          type="button"
                          onClick={() => fakeTransport.simulateAuthError('API_ID_PUBLISHED_FLOOD')}
                          className="min-h-[36px] px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 text-xs hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                        >
                          محاكاة API_ID_PUBLISHED_FLOOD
                        </button>
                      </div>
                    </div>
                  </details>
                )}
              </div>
            )}
          </section>
        </div>
      </main>
    </div>
  );
}
