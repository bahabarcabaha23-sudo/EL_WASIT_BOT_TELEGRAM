import { AlertTriangle, RotateCw } from 'lucide-react';
import { Component, type ReactNode } from 'react';

interface ErrorBoundaryState {
  readonly hasError: boolean;
}

export class ErrorBoundary extends Component<{ readonly children: ReactNode }, ErrorBoundaryState> {
  override state: ErrorBoundaryState = { hasError: false };

  static getDerivedStateFromError(): ErrorBoundaryState {
    return { hasError: true };
  }

  override componentDidCatch(): void {
    // Deliberately suppress raw error stack dumps to browser console or DOM
  }

  private handleReload = () => {
    if (typeof window !== 'undefined') {
      window.location.reload();
    }
  };

  override render() {
    if (this.state.hasError) {
      return (
        <main className="min-h-screen bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 flex items-center justify-center p-4">
          <div
            role="alert"
            className="max-w-md w-full rounded-2xl border border-rose-200 dark:border-rose-900/60 bg-white dark:bg-slate-900 p-6 space-y-4 text-center shadow-sm"
          >
            <div className="mx-auto h-12 w-12 rounded-2xl bg-rose-50 dark:bg-rose-950/40 text-rose-600 dark:text-rose-400 flex items-center justify-center">
              <AlertTriangle className="h-6 w-6" aria-hidden="true" />
            </div>
            <div className="space-y-1.5">
              <h1 className="text-lg font-bold">حدث خطأ غير متوقع في الواجهة</h1>
              <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
                توقف العرض مؤقتاً لحماية بياناتك. لن يُعاد إرسال أي عملية تلقائياً؛ يرجى إعادة تحميل الصفحة والتحقق من السجل.
              </p>
            </div>
            <button
              type="button"
              onClick={this.handleReload}
              className="w-full min-h-[44px] px-4 py-2.5 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white text-sm font-semibold inline-flex items-center justify-center gap-2 cursor-pointer"
            >
              <RotateCw className="h-4 w-4" aria-hidden="true" />
              <span>إعادة تحميل التطبيق</span>
            </button>
          </div>
        </main>
      );
    }

    return this.props.children;
  }
}
