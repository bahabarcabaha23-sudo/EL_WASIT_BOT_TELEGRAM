import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  Loader2,
  RefreshCw,
  ShieldAlert,
  WifiOff,
  XCircle,
} from 'lucide-react';
import type { OperationStatus } from '../../domain/types';
import type { ConnectionStatus, TransportHealthInfo } from '../../transport/BotTransport';

export function OperationStatusBadge({ status }: { readonly status: OperationStatus }) {
  switch (status) {
    case 'success':
      return (
        <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-700 dark:text-emerald-400">
          <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span>ناجحة</span>
        </span>
      );
    case 'failed':
      return (
        <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-rose-700 dark:text-rose-400">
          <XCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span>فاشلة</span>
        </span>
      );
    case 'uncertain':
    case 'send_attempted_unknown':
      return (
        <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-amber-700 dark:text-amber-400">
          <AlertTriangle className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span>غير مؤكدة</span>
        </span>
      );
    case 'sending':
      return (
        <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-sky-700 dark:text-sky-400">
          <Loader2 className="h-4 w-4 shrink-0 animate-spin" aria-hidden="true" />
          <span>جارٍ الإرسال</span>
        </span>
      );
    case 'awaiting':
      return (
        <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-sky-700 dark:text-sky-400">
          <Clock className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span>بانتظار رد البوت</span>
        </span>
      );
    case 'confirming':
      return (
        <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-700 dark:text-slate-300">
          <Clock className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span>بانتظار التأكيد</span>
        </span>
      );
    case 'cancelled_before_send':
      return (
        <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-600 dark:text-slate-400">
          <XCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span>ملغاة قبل الإرسال</span>
        </span>
      );
    case 'draft':
      return (
        <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-600 dark:text-slate-400">
          <Clock className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span>مسودة</span>
        </span>
      );
  }
}

export function ConnectionStatusIndicator({
  status,
  isSimulated,
  health,
}: {
  readonly status: ConnectionStatus;
  readonly isSimulated?: boolean;
  readonly health?: TransportHealthInfo;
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
          <span>غير متصل</span>
        </span>
      );
  }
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
