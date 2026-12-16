import { Loader2 } from 'lucide-react';
import QRCode from 'qrcode';
import { useEffect, useState } from 'react';

export async function generateQrDataUrl(value: string): Promise<string> {
  return QRCode.toDataURL(value, {
    width: 224,
    margin: 2,
    errorCorrectionLevel: 'M',
    color: {
      dark: '#0f172a',
      light: '#ffffff',
    },
  });
}

export function QrCodeCanvas({ value }: { readonly value: string }) {
  const [dataUrl, setDataUrl] = useState<string | null>(null);
  const [hasError, setHasError] = useState(false);

  useEffect(() => {
    let active = true;
    setHasError(false);
    void generateQrDataUrl(value)
      .then((url) => {
        if (active) {
          setDataUrl(url);
        }
      })
      .catch(() => {
        if (active) {
          setHasError(true);
        }
      });
    return () => {
      active = false;
    };
  }, [value]);

  if (hasError) {
    return (
      <div className="mx-auto w-[224px] h-[224px] rounded-2xl border border-rose-200 dark:border-rose-900 bg-rose-50 dark:bg-rose-950/30 flex items-center justify-center p-4 text-xs text-rose-700 dark:text-rose-300">
        تعذر رسم رمز QR. يرجى الضغط على تحديث الرمز.
      </div>
    );
  }

  if (!dataUrl) {
    return (
      <div
        className="mx-auto w-[224px] h-[224px] rounded-2xl border border-slate-200 dark:border-slate-800 bg-white flex items-center justify-center"
        aria-label="جارٍ رسم رمز QR"
      >
        <Loader2 className="h-6 w-6 animate-spin text-emerald-700" />
      </div>
    );
  }

  return (
    <div className="inline-flex p-3 rounded-2xl bg-white border border-slate-200 shadow-xs">
      <img
        src={dataUrl}
        alt="رمز QR لتسجيل الدخول عبر Telegram"
        width={224}
        height={224}
        className="h-[224px] w-[224px] rounded-lg"
      />
    </div>
  );
}
