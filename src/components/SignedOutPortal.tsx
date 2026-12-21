import React, { useState } from 'react';
import {
  Camera,
  CloudUpload,
  FileSpreadsheet,
  KeyRound,
  ShieldCheck,
  WifiOff,
} from 'lucide-react';
import { EVENT_COVERS } from '../types/event';
import { PWAInstallButton } from './PWAInstallButton';

interface SignedOutPortalProps {
  onOwnerSignIn: () => Promise<void>;
  onScannerSignIn: (accessCode: string, passcode: string) => Promise<void>;
  isOwnerLoading: boolean;
  ownerError: string | null;
}

export const SignedOutPortal: React.FC<SignedOutPortalProps> = ({
  onOwnerSignIn,
  onScannerSignIn,
  isOwnerLoading,
  ownerError,
}) => {
  const [authTab, setAuthTab] = useState<'owner' | 'scanner'>('owner');
  const [accessCode, setAccessCode] = useState('');
  const [passcode, setPasscode] = useState('');
  const [scannerLoading, setScannerLoading] = useState(false);
  const [scannerError, setScannerError] = useState<string | null>(null);
  const [heroImgFailed, setHeroImgFailed] = useState(false);

  const handleScannerSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setScannerError(null);
    const cleanCode = accessCode.trim().toUpperCase();
    const cleanPass = passcode.trim();

    if (cleanCode.length < 4) {
      setScannerError('Yetki kodu en az 4 karakter olmalıdır (örn. KAPI-A1).');
      return;
    }
    if (cleanPass.length < 4) {
      setScannerError('Özel şifre en az 4 karakter olmalıdır.');
      return;
    }

    setScannerLoading(true);
    try {
      await onScannerSignIn(cleanCode, cleanPass);
    } catch (err) {
      setScannerError(
        err instanceof Error ? err.message : 'Görevli girişi tamamlanamadı.'
      );
    } finally {
      setScannerLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-slate-50 flex flex-col">
      {/* Clean 3-Zone Top Bar */}
      <header className="w-full bg-white border-b border-slate-200">
        <div className="max-w-7xl mx-auto px-6 h-16 flex items-center justify-between gap-8">
          <a
            href="#top"
            className="text-xl font-extrabold tracking-tight text-slate-950 whitespace-nowrap shrink-0"
          >
            KapıQR
          </a>
          <nav className="hidden md:flex items-center gap-7 text-sm font-medium text-slate-600">
            <a
              href="#ozellikler"
              className="hover:text-slate-950 transition-colors whitespace-nowrap shrink-0"
            >
              QR Tarayıcı
            </a>
            <a
              href="#ozellikler"
              className="hover:text-slate-950 transition-colors whitespace-nowrap shrink-0"
            >
              Yetki Kodları
            </a>
            <a
              href="#ozellikler"
              className="hover:text-slate-950 transition-colors whitespace-nowrap shrink-0"
            >
              Çevrimdışı Mod
            </a>
            <a
              href="#ozellikler"
              className="hover:text-slate-950 transition-colors whitespace-nowrap shrink-0"
            >
              Drive Yedekleme
            </a>
          </nav>
          <div className="flex items-center gap-2 shrink-0">
            <PWAInstallButton variant="light" compact />
            <button
              type="button"
              onClick={() => {
                setAuthTab('scanner');
                document.getElementById('giris-paneli')?.scrollIntoView({ behavior: 'smooth' });
              }}
              className="px-4 py-2 rounded-lg bg-slate-900 text-white text-sm font-semibold hover:bg-slate-800 transition-colors cursor-pointer whitespace-nowrap shrink-0"
            >
              Görevli Girişi
            </button>
          </div>
        </div>
      </header>

      {/* Main Split Hero + Auth Portal */}
      <main id="top" className="flex-1 max-w-7xl w-full mx-auto px-6 py-10 lg:py-14">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-stretch">
          {/* Left Vibrant Editorial Showcase */}
          <section className="order-2 lg:order-1 lg:col-span-7 relative rounded-2xl overflow-hidden bg-slate-900 min-h-[420px] lg:min-h-[460px] flex flex-col justify-end">
            {!heroImgFailed ? (
              <img
                src={EVENT_COVERS.stage.src}
                alt="Renkli ışık kemerleriyle modern etkinlik giriş alanı"
                referrerPolicy="no-referrer"
                onError={() => setHeroImgFailed(true)}
                className="absolute inset-0 w-full h-full object-cover"
              />
            ) : (
              <div className="absolute inset-0 bg-gradient-to-br from-blue-600 via-indigo-700 to-rose-600" />
            )}
            <div className="absolute inset-0 bg-gradient-to-t from-slate-950/96 via-slate-950/78 to-slate-950/30" />

            <div className="relative z-10 p-7 lg:p-10 text-white">
              <p className="text-sm font-semibold text-blue-200 mb-3">
                Etkinlik Girişleri · Canlı QR Kontrol · Google Drive Yedekleme
              </p>
              <h1 className="text-3xl sm:text-4xl lg:text-5xl font-extrabold tracking-tight leading-tight mb-4 max-w-2xl">
                Kapıda sıfır bekleme, sahada tam kontrol.
              </h1>
              <p className="text-base text-slate-100 max-w-xl leading-relaxed mb-8">
                Arka planda kesintisiz hazır bekleyen QR kamera, e-posta gerektirmeyen kapı görevlisi kodları, çevrimdışı senkronizasyon ve kurucunun Google Drive hesabına otomatik yedekleme tek platformda.
              </p>

              <div
                id="ozellikler"
                className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-6 border-t border-white/15"
              >
                <div className="flex items-start gap-3">
                  <Camera className="w-5 h-5 text-blue-300 shrink-0 mt-0.5" />
                  <div>
                    <p className="text-sm font-semibold text-white">Kesintisiz QR Kamera</p>
                    <p className="text-xs text-slate-200 mt-0.5">
                      Açılıp kapanmadan arka planda sürekli hazır bekler.
                    </p>
                  </div>
                </div>
                <div className="flex items-start gap-3">
                  <ShieldCheck className="w-5 h-5 text-emerald-300 shrink-0 mt-0.5" />
                  <div>
                    <p className="text-sm font-semibold text-white">Özel Kapı Yetkileri</p>
                    <p className="text-xs text-slate-200 mt-0.5">
                      Görevliler e-posta olmadan kod ve şifreyle bağlanır.
                    </p>
                  </div>
                </div>
                <div className="flex items-start gap-3">
                  <WifiOff className="w-5 h-5 text-amber-300 shrink-0 mt-0.5" />
                  <div>
                    <p className="text-sm font-semibold text-white">Çevrimdışı Senkronizasyon</p>
                    <p className="text-xs text-slate-200 mt-0.5">
                      İnternet kopsa da okutur, gelince otomatik eşitler.
                    </p>
                  </div>
                </div>
                <div className="flex items-start gap-3">
                  <CloudUpload className="w-5 h-5 text-rose-300 shrink-0 mt-0.5" />
                  <div>
                    <p className="text-sm font-semibold text-white">Drive, Sheets &amp; Excel/PDF</p>
                    <p className="text-xs text-slate-200 mt-0.5">
                      Otomatik Drive yedeği, canlı Google Sheets ve toplu Excel içe aktarımı.
                    </p>
                  </div>
                </div>
              </div>
            </div>
          </section>

          {/* Right Auth Portal (first on mobile for instant gate login) */}
          <section
            id="giris-paneli"
            className="order-1 lg:order-2 lg:col-span-5 bg-white border border-slate-200 rounded-2xl p-7 sm:p-8 flex flex-col justify-between"
          >
            <div>
              <div className="mb-6">
                <h2 className="text-2xl font-bold text-slate-950 tracking-tight">
                  Sisteme Giriş Yapın
                </h2>
                <p className="text-sm text-slate-600 mt-1.5">
                  Etkinlik sahibiyseniz Google hesabınızla, kapı görevlisiyseniz size verilen kod ve şifreyle devam edin.
                </p>
              </div>

              {/* Segmented Role Selector */}
              <div
                className="grid grid-cols-2 gap-1 p-1 bg-slate-100 rounded-xl mb-7"
                role="tablist"
                aria-label="Giriş türü seçimi"
              >
                <button
                  type="button"
                  role="tab"
                  aria-selected={authTab === 'owner'}
                  onClick={() => setAuthTab('owner')}
                  className={`py-2.5 px-3 rounded-lg text-sm font-semibold transition-all cursor-pointer whitespace-nowrap ${
                    authTab === 'owner'
                      ? 'bg-white text-slate-950 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  Etkinlik Sahibi
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={authTab === 'scanner'}
                  onClick={() => setAuthTab('scanner')}
                  className={`py-2.5 px-3 rounded-lg text-sm font-semibold transition-all cursor-pointer whitespace-nowrap ${
                    authTab === 'scanner'
                      ? 'bg-white text-slate-950 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  QR Okuyucu (Kod)
                </button>
              </div>

              {authTab === 'owner' ? (
                <div className="space-y-6">
                  <div className="rounded-xl bg-slate-50 border border-slate-200 p-5 space-y-3">
                    <p className="text-sm font-semibold text-slate-900">
                      Google hesabınızla bağlandığınızda açılan özellikler
                    </p>
                    <ul className="space-y-2 text-sm text-slate-600">
                      <li className="flex items-center gap-2.5">
                        <span className="w-1.5 h-1.5 rounded-full bg-blue-600 shrink-0" />
                        <span>Canlı etkinlik panosu, grafikler ve anlık QR takibi</span>
                      </li>
                      <li className="flex items-center gap-2.5">
                        <span className="w-1.5 h-1.5 rounded-full bg-emerald-600 shrink-0" />
                        <span>Kapı görevlilerine özel yetki kodu ve şifre tanımlama</span>
                      </li>
                      <li className="flex items-center gap-2.5">
                        <span className="w-1.5 h-1.5 rounded-full bg-rose-500 shrink-0" />
                        <span>Google Drive yedekleme ve canlı Google Sheets senkronizasyonu</span>
                      </li>
                      <li className="flex items-center gap-2.5">
                        <span className="w-1.5 h-1.5 rounded-full bg-amber-500 shrink-0" />
                        <span>Toplu Excel/CSV bilet yükleme ve misafir QR kayıt sayfası</span>
                      </li>
                    </ul>
                  </div>

                  {ownerError && (
                    <div
                      role="alert"
                      className="rounded-xl bg-rose-50 border border-rose-200 px-4 py-3 text-sm text-rose-700"
                    >
                      {ownerError}
                    </div>
                  )}

                  <button
                    type="button"
                    onClick={() => void onOwnerSignIn()}
                    disabled={isOwnerLoading}
                    className="gsi-material-button w-full"
                  >
                    <div className="gsi-material-button-content-wrapper">
                      <div className="gsi-material-button-icon">
                        <svg
                          version="1.1"
                          xmlns="http://www.w3.org/2000/svg"
                          viewBox="0 0 48 48"
                          style={{ display: 'block' }}
                        >
                          <path
                            fill="#EA4335"
                            d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"
                          />
                          <path
                            fill="#4285F4"
                            d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"
                          />
                          <path
                            fill="#FBBC05"
                            d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"
                          />
                          <path
                            fill="#34A853"
                            d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"
                          />
                        </svg>
                      </div>
                      <span>
                        {isOwnerLoading
                          ? 'Google ile bağlanılıyor...'
                          : 'Google ile Giriş Yap'}
                      </span>
                    </div>
                  </button>

                  <p className="text-xs text-slate-500 leading-relaxed">
                    Google Drive bağlantısı yalnızca KapıQR tarafından oluşturulan yedek dosyalarına erişir ve diğer dosyalarınıza dokunmaz.
                  </p>
                </div>
              ) : (
                <form onSubmit={handleScannerSubmit} className="space-y-5" noValidate>
                  <div className="rounded-xl bg-blue-50/70 border border-blue-100 px-4 py-3 text-sm text-blue-900">
                    E-posta adresine gerek yoktur. Etkinlik sahibinin size ilettiği yetki kodunu ve özel şifreyi girerek doğrudan QR okuma ekranına geçin.
                  </div>

                  <div>
                    <label
                      htmlFor="scanner-access-code"
                      className="block text-sm font-semibold text-slate-800 mb-1.5"
                    >
                      Yetki Kodu
                    </label>
                    <input
                      id="scanner-access-code"
                      type="text"
                      value={accessCode}
                      onChange={(e) => setAccessCode(e.target.value.toUpperCase())}
                      placeholder="Örn: KAPI-A1 veya VIP-01"
                      autoComplete="username"
                      className="w-full px-4 py-3 rounded-xl border border-slate-300 bg-white text-slate-950 font-mono text-sm uppercase tracking-wider focus:outline-none focus:ring-2 focus:ring-blue-600 focus:border-blue-600"
                    />
                  </div>

                  <div>
                    <label
                      htmlFor="scanner-passcode"
                      className="block text-sm font-semibold text-slate-800 mb-1.5"
                    >
                      Özel Şifre
                    </label>
                    <input
                      id="scanner-passcode"
                      type="password"
                      value={passcode}
                      onChange={(e) => setPasscode(e.target.value)}
                      placeholder="En az 4 karakterli şifreniz"
                      autoComplete="current-password"
                      className="w-full px-4 py-3 rounded-xl border border-slate-300 bg-white text-slate-950 font-mono text-sm focus:outline-none focus:ring-2 focus:ring-blue-600 focus:border-blue-600"
                    />
                  </div>

                  {scannerError && (
                    <div
                      role="alert"
                      className="rounded-xl bg-rose-50 border border-rose-200 px-4 py-3 text-sm text-rose-700"
                    >
                      {scannerError}
                    </div>
                  )}

                  <button
                    type="submit"
                    disabled={scannerLoading}
                    className="w-full py-3 px-4 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-sm font-semibold transition-colors cursor-pointer disabled:opacity-60 inline-flex items-center justify-center gap-2"
                  >
                    <KeyRound className="w-4 h-4" />
                    {scannerLoading ? 'Doğrulanıyor...' : 'QR Okuyucu Ekranına Gir'}
                  </button>
                </form>
              )}
            </div>

            <div className="mt-8 pt-5 border-t border-slate-200 flex items-center justify-between text-xs text-slate-500">
              <span className="inline-flex items-center gap-1.5">
                <FileSpreadsheet className="w-3.5 h-3.5 text-slate-400" />
                Excel &amp; PDF Raporlama
              </span>
              <span>KapıQR · Etkinlik Giriş Sistemi</span>
            </div>
          </section>
        </div>
      </main>
    </div>
  );
};
