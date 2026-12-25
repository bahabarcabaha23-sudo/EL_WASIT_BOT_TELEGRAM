import { Download, Share, Smartphone, X } from 'lucide-react';
import { useState } from 'react';
import { usePWAInstall } from '../../hooks/usePWAInstall';

interface PWAInstallButtonProps {
  readonly className?: string;
  readonly collapsed?: boolean;
}

export function PWAInstallButton({
  className = '',
  collapsed = false,
}: PWAInstallButtonProps) {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showIOSGuide, setShowIOSGuide] = useState(false);

  if (isInstalled) {
    return null;
  }

  if (isInstallable) {
    return (
      <button
        type="button"
        onClick={() => void install()}
        aria-label="تثبيت التطبيق"
        title={collapsed ? 'تثبيت التطبيق' : undefined}
        className={`min-h-[44px] ${
          collapsed ? 'w-11 px-0 mx-auto' : 'px-3.5'
        } py-2 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-semibold inline-flex items-center justify-center gap-2 transition-colors cursor-pointer whitespace-nowrap ${className}`}
      >
        <Download className="h-4 w-4 shrink-0" aria-hidden="true" />
        {!collapsed && <span>تثبيت التطبيق</span>}
      </button>
    );
  }

  if (isIOS) {
    return (
      <>
        <button
          type="button"
          onClick={() => setShowIOSGuide(true)}
          aria-label="تثبيت على iOS"
          title={collapsed ? 'تثبيت على iOS' : undefined}
          className={`min-h-[44px] ${
            collapsed ? 'w-11 px-0 mx-auto' : 'px-3.5'
          } py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 text-xs font-semibold inline-flex items-center justify-center gap-2 transition-colors cursor-pointer whitespace-nowrap ${className}`}
        >
          <Smartphone className="h-4 w-4 shrink-0" aria-hidden="true" />
          {!collapsed && <span>تثبيت على iOS</span>}
        </button>

        {showIOSGuide && (
          <IOSInstallGuideModal onClose={() => setShowIOSGuide(false)} />
        )}
      </>
    );
  }

  return null;
}

export function IOSInstallGuideModal({ onClose }: { readonly onClose: () => void }) {
  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-950/60 backdrop-blur-xs p-0 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="ios-install-guide-title"
    >
      <div className="w-full sm:max-w-sm rounded-t-3xl sm:rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 shadow-xl space-y-4">
        <div className="flex items-center justify-between gap-4">
          <h3 id="ios-install-guide-title" className="text-base font-bold text-slate-900 dark:text-slate-100">
            تثبيت التطبيق على iPhone / iPad
          </h3>
          <button
            type="button"
            onClick={onClose}
            aria-label="إغلاق تعليمات التثبيت"
            className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-xl text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <ol className="list-decimal pr-5 space-y-2.5 text-sm text-slate-700 dark:text-slate-300 leading-relaxed">
          <li className="flex items-start gap-2">
            <span>
              اضغط على زر <strong>المشاركة</strong> (<Share className="inline h-4 w-4 mx-0.5 align-text-bottom" aria-hidden="true" />) في شريط متصفح Safari.
            </span>
          </li>
          <li>
            مرّر للأسفل واختر <strong>إضافة إلى الشاشة الرئيسية (Add to Home Screen)</strong>.
          </li>
          <li>
            اضغط <strong>إضافة</strong> ليعمل التطبيق كتطبيق مستقل على جهازك.
          </li>
        </ol>

        <button
          type="button"
          onClick={onClose}
          className="w-full min-h-[44px] rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white text-sm font-semibold cursor-pointer"
        >
          حسناً
        </button>
      </div>
    </div>
  );
}
