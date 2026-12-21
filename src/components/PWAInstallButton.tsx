import React, { useState } from 'react';
import { Download, PlusSquare, Share, Smartphone, X } from 'lucide-react';
import { usePWAInstall } from '../hooks/usePWAInstall';

interface PWAInstallButtonProps {
  variant?: 'light' | 'dark';
  compact?: boolean;
}

export const PWAInstallButton: React.FC<PWAInstallButtonProps> = ({
  variant = 'light',
  compact = false,
}) => {
  const { canNativeInstall, isIOSInstallable, isInstalled, triggerInstall } = usePWAInstall();
  const [showGuide, setShowGuide] = useState(false);

  if (isInstalled) {
    return null;
  }

  const handleClick = async () => {
    if (canNativeInstall) {
      await triggerInstall();
      return;
    }
    setShowGuide(true);
  };

  const buttonClasses =
    variant === 'dark'
      ? 'bg-slate-800 hover:bg-slate-700 text-slate-100 border border-slate-700'
      : 'bg-white hover:bg-slate-50 text-slate-800 border border-slate-200';

  return (
    <>
      <button
        type="button"
        onClick={() => void handleClick()}
        title="KapıQR uygulamasını telefon veya bilgisayar ana ekranına kurun"
        className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 ${buttonClasses}`}
      >
        {canNativeInstall ? (
          <Download className="w-3.5 h-3.5 text-blue-500" />
        ) : (
          <Smartphone className="w-3.5 h-3.5 text-blue-500" />
        )}
        <span>{compact ? 'Uygulamayı Kur' : 'Telefona Kur'}</span>
      </button>

      {showGuide && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/65 backdrop-blur-xs p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="pwa-guide-title"
        >
          <div className="w-full max-w-md bg-white border border-slate-200 rounded-2xl p-6 shadow-2xl text-slate-900">
            <div className="flex items-start justify-between gap-4 mb-4">
              <div>
                <h2 id="pwa-guide-title" className="text-lg font-bold text-slate-950">
                  KapıQR&apos;ı Ana Ekrana Ekle
                </h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  Tam ekran QR kamera ve çevrimdışı mod için uygulama olarak kurun.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowGuide(false)}
                aria-label="Kurulum rehberini kapat"
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {isIOSInstallable ? (
              <ol className="space-y-3 text-sm text-slate-700">
                <li className="flex items-start gap-3 rounded-xl bg-slate-50 border border-slate-200 p-3">
                  <Share className="w-4 h-4 text-blue-600 shrink-0 mt-0.5" />
                  <span>
                    Safari alt çubuğundaki <strong>Paylaş</strong> simgesine dokunun.
                  </span>
                </li>
                <li className="flex items-start gap-3 rounded-xl bg-slate-50 border border-slate-200 p-3">
                  <PlusSquare className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
                  <span>
                    Menüyü aşağı kaydırıp <strong>Ana Ekrana Ekle</strong> seçeneğine dokunun ve <strong>Ekle</strong> deyin.
                  </span>
                </li>
              </ol>
            ) : (
              <ol className="space-y-3 text-sm text-slate-700">
                <li className="flex items-start gap-3 rounded-xl bg-slate-50 border border-slate-200 p-3">
                  <Smartphone className="w-4 h-4 text-blue-600 shrink-0 mt-0.5" />
                  <span>
                    <strong>Android Chrome:</strong> Sağ üstteki <strong>⋮</strong> menüsünden <strong>Uygulamayı yükle</strong> veya <strong>Ana ekrana ekle</strong> seçeneğini seçin.
                  </span>
                </li>
                <li className="flex items-start gap-3 rounded-xl bg-slate-50 border border-slate-200 p-3">
                  <Share className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
                  <span>
                    <strong>iPhone / iPad Safari:</strong> Alt çubuktaki <strong>Paylaş</strong> simgesine dokunup <strong>Ana Ekrana Ekle</strong> deyin.
                  </span>
                </li>
              </ol>
            )}

            <button
              type="button"
              onClick={() => setShowGuide(false)}
              className="mt-6 w-full py-2.5 px-4 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-sm font-semibold transition-colors cursor-pointer"
            >
              Anladım
            </button>
          </div>
        </div>
      )}
    </>
  );
};
