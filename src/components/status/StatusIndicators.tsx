import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  Loader2,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  WifiOff,
  XCircle,
} from 'lucide-react';
import type { ConnectionStatus, TransportHealthInfo } from '../../transport/BotTransport';

export function ConnectionStatusIndicator({
  status,
  isSimulated,
  health,
  hasSelectedBot = true,
}: {
  readonly status: ConnectionStatus;
  readonly isSimulated?: boolean;
  readonly health?: TransportHealthInfo;
  readonly hasSelectedBot?: boolean;
}) {
  const errorDetail =
    health?.lastUpdatesErrorAr ?? health?.lastReceiveErrorAr ?? health?.lastReconnectErrorAr;

  switch (status) {
    case 'connected':
      return (
        <span
          title={isSimulated ? 'وضع المحاكاة المحلي' : 'الاتصال واستقبال التحديثات الفورية جاهزان'}
          className="inline-flex items-center gap-1.5 text-xs font-medium text-emerald-700 dark:text-emerald-400 whitespace-nowrap shrink-0"
        >
          <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span>{isSimulated ? 'متصل (محاكاة)' : 'متصل بـ Telegram'}</span>
        </span>
      );
    case 'connecting':
      return (
        <span className="inline-flex items-center gap-1.5 text-xs font-medium text-sky-700 dark:text-sky-400 whitespace-nowrap shrink-0">
          <Loader2 className="h-4 w-4 shrink-0 animate-spin" aria-hidden="true" />
          <span>جارٍ الاتصال...</span>
        </span>
      );
    case 'reconnecting':
      return (
        <span
          title={errorDetail}
          className="inline-flex items-center gap-1.5 text-xs font-medium text-amber-700 dark:text-amber-400 whitespace-nowrap shrink-0"
        >
          <RefreshCw className="h-4 w-4 shrink-0 animate-spin" aria-hidden="true" />
          <span>إعادة الاتصال والمزامنة...</span>
        </span>
      );
    case 'offline':
      return (
        <span
          title={errorDetail}
          className="inline-flex items-center gap-1.5 text-xs font-medium text-rose-700 dark:text-rose-400 whitespace-nowrap shrink-0"
        >
          <WifiOff className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span>غير متصل بالإنترنت</span>
        </span>
      );
    case 'session_expired':
      return (
        <span className="inline-flex items-center gap-1.5 text-xs font-medium text-rose-700 dark:text-rose-400 whitespace-nowrap shrink-0">
          <ShieldAlert className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span>انتهت الجلسة</span>
        </span>
      );
    case 'error':
      return (
        <span
          title={errorDetail}
          className="inline-flex items-center gap-1.5 text-xs font-medium text-rose-700 dark:text-rose-400 whitespace-nowrap shrink-0"
        >
          <AlertTriangle className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span>
            {health?.updatesReadiness === 'error'
              ? 'تعطل استقبال التحديثات'
              : 'خطأ في الاتصال'}
          </span>
        </span>
      );
    case 'disconnected':
      return (
        <span className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-600 dark:text-slate-400 whitespace-nowrap shrink-0">
          <WifiOff className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span>{hasSelectedBot ? 'غير متصل' : 'لم يُختر بوت بعد'}</span>
        </span>
      );
  }
}

export function ModeIndicatorBanner({
  isSimulated,
}: {
  readonly isSimulated: boolean;
}) {
  if (isSimulated) {
    return (
      <div
        role="status"
        className="rounded-xl border border-amber-300 dark:border-amber-800/80 bg-amber-50 dark:bg-amber-950/35 px-4 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs text-amber-950 dark:text-amber-200"
      >
        <div className="flex items-center gap-2 font-semibold">
          <AlertTriangle className="h-4 w-4 text-amber-600 dark:text-amber-400 shrink-0" aria-hidden="true" />
          <span>وضع المحاكاة المحلي نشط (FakeTransport)</span>
        </div>
        <span className="text-[11px] text-amber-800 dark:text-amber-300">
          لا يتصل بحسابك الحقيقي ولا يُرسل أوامر فعلية إلى Telegram.
        </span>
      </div>
    );
  }

  return (
    <div
      role="status"
      className="rounded-xl border border-emerald-200 dark:border-emerald-900/70 bg-emerald-50/70 dark:bg-emerald-950/25 px-4 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs text-emerald-950 dark:text-emerald-200"
    >
      <div className="flex items-center gap-2 font-semibold">
        <ShieldCheck className="h-4 w-4 text-emerald-700 dark:text-emerald-400 shrink-0" aria-hidden="true" />
        <span>اتصال Telegram الحقيقي (MTProto مباشر من متصفحك)</span>
      </div>
      <span className="text-[11px] text-emerald-800 dark:text-emerald-300">
        جلستك وبياناتك محفوظة محلياً على جهازك فقط.
      </span>
    </div>
  );
}

export function StateNoticePanel({
  variant,
  title,
  description,
  actionLabel,
  onAction,
}: {
  readonly variant: 'loading' | 'empty' | 'error' | 'offline' | 'session_expired' | 'warning';
  readonly title: string;
  readonly description: string;
  readonly actionLabel?: string;
  readonly onAction?: () => void;
}) {
  const palette = {
    loading: 'border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900',
    empty: 'border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900',
    error: 'border-rose-200 dark:border-rose-900/60 bg-rose-50/70 dark:bg-rose-950/30',
    offline: 'border-amber-200 dark:border-amber-900/60 bg-amber-50/70 dark:bg-amber-950/30',
    session_expired: 'border-rose-200 dark:border-rose-900/60 bg-rose-50/70 dark:bg-rose-950/30',
    warning: 'border-amber-200 dark:border-amber-900/60 bg-amber-50/70 dark:bg-amber-950/30',
  }[variant];

  const Icon = {
    loading: Loader2,
    empty: Clock,
    error: XCircle,
    offline: WifiOff,
    session_expired: ShieldAlert,
    warning: AlertTriangle,
  }[variant];

  return (
    <div
      role={variant === 'error' || variant === 'session_expired' ? 'alert' : 'status'}
      className={`rounded-2xl border p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4 ${palette}`}
    >
      <div className="flex items-start gap-3">
        <Icon
          className={`h-5 w-5 mt-0.5 shrink-0 ${
            variant === 'loading'
              ? 'animate-spin text-sky-600 dark:text-sky-400'
              : variant === 'error' || variant === 'session_expired'
                ? 'text-rose-600 dark:text-rose-400'
                : variant === 'warning' || variant === 'offline'
                  ? 'text-amber-600 dark:text-amber-400'
                  : 'text-slate-500 dark:text-slate-400'
          }`}
          aria-hidden="true"
        />
        <div className="space-y-1">
          <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">{title}</h3>
          <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed">{description}</p>
        </div>
      </div>
      {actionLabel && onAction && (
        <button
          type="button"
          onClick={onAction}
          className="min-h-[44px] px-4 py-2 rounded-xl bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 text-sm font-medium hover:bg-slate-800 dark:hover:bg-slate-200 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
        >
          {actionLabel}
        </button>
      )}
    </div>
  );
}
