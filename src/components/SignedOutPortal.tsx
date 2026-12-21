import React, { useState } from 'react';
import {
  Camera,
  CloudUpload,
  FileSpreadsheet,
  KeyRound,
  ShieldCheck,
  WifiOff,
  CheckCircle2,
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
  const [activeFeature, setActiveFeature] = useState<FeatureKey | null>(null);

  // Feature catalog
  type FeatureKey = 'scanner' | 'codes' | 'offline' | 'drive';

  const FEATURE_MAP: Record<FeatureKey, {
    label: string;
    title: string;
    description: string;
    highlights: string[];
    targetTab: 'owner' | 'scanner';
    ctaLabel: string;
    shortDesc: string;
  }> = {
    scanner: {
      label: 'QR Tarayıcı',
      title: 'Kesintisiz QR Kamera',
      description: 'Açılıp kapanmadan arka planda sürekli hazır bekler. Etkinlikteki herhangi bir kapıdan giriş kontrolü yapabilirsiniz.',
      highlights: [
        'Açılıp kapanmadan arka planda sürekli hazır bekler',
        'Kamera aydınlatma ve odaklama ile yüksek doğruluk',
        'Görevliler e-posta olmadan kod ve şifreyle bağlanır'
      ],
      targetTab: 'scanner',
      ctaLabel: 'QR Okuyucu ile Giriş Yap',
      shortDesc: 'Arka planda kesintisiz hazır bekler.'
    },
    codes: {
      label: 'Yetki Kodları',
      title: 'Özel Kapı Yetkileri',
      description: 'Görevliler e-posta olmadan kod ve şifreyle bağlanır. Etkinlik sahibi, görevlilere özel yetki tanımlayabilir.',
      highlights: [
        'E-posta gerektirmeden görevli girişleri',
        'Yetki kodları ve özel şifrelerle kontrol',
        'Etkinlik sahibi tarafından tanımlanabilen görevli roller'
      ],
      targetTab: 'scanner',
      ctaLabel: 'Görevli Kodunu Gir',
      shortDesc: 'E-postasız kod ve şifreyle giriş.'
    },
    offline: {
      label: 'Çevrimdışı Mod',
      title: 'Çevrimdışı Senkronizasyon',
      description: 'İnternet kopsa da okutur, gelince otomatik eşitler. Etkinlikteki tüm giriş kontrolü çevrimdışı modda çalışabilir.',
      highlights: [
        'İnternet kesilse bile okuma yapar',
        'İnternet geldiğinde otomatik senkronize eder',
        'Etkinlikteki tüm giriş kontrolü çevrimdışı modda çalışabilir'
      ],
      targetTab: 'owner',
      ctaLabel: 'Etkinlik Sahibi Olarak Giriş Yap',
      shortDesc: 'İnternet kesilse de okutur, eşitler.'
    },
    drive: {
      label: 'Drive Yedekleme',
      title: 'Drive, Sheets & Excel/PDF',
      description: 'Otomatik Drive yedeği, canlı Google Sheets ve toplu Excel içe aktarımı. Etkinlik verilerinizi güvenli bir şekilde saklayın.',
      highlights: [
        'Otomatik Google Drive yedekleme',
        'Canlı Google Sheets senkronizasyonu',
        'Toplu Excel/CSV bilet yükleme ve raporlama'
      ],
      targetTab: 'owner',
      ctaLabel: 'Google ile Bağlan',
      shortDesc: 'Otomatik Drive, Sheets ve Excel/PDF.'
    }
  };

  const selectFeature = (key: FeatureKey) => {
    setActiveFeature(key);
    setAuthTab(FEATURE_MAP[key].targetTab);
    
    // Only scroll on mobile viewports
    if (window.innerWidth < 1024) {
      requestAnimationFrame(() => {
        const element = document.getElementById('ozellikler-detay');
        if (element) {
          element.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
        }
      });
    }
  };

  // Reset feature when clicking logo
  const resetFeature = () => {
    setActiveFeature(null);
    requestAnimationFrame(() => {
      window.scrollTo({ top: 0, behavior: 'smooth' });
    });
  };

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
    <div className="min-h-dvh bg-slate-50 flex flex-col overflow-x-hidden">
      {/* Clean 3-Zone Top Bar */}
      <header className="w-full bg-white border-b border-slate-200">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 h-14 flex items-center justify-between gap-8">
          <button
            type="button"
            onClick={resetFeature}
            className="text-xl font-extrabold tracking-tight text-slate-950 whitespace-nowrap shrink-0 cursor-pointer"
          >
            KapıQR
          </button>
          <nav className="hidden md:flex items-center gap-7 text-sm font-medium">
            {Object.entries(FEATURE_MAP).map(([key, feature]) => (
              <button
                key={key}
                type="button"
                onClick={() => selectFeature(key as FeatureKey)}
                aria-pressed={activeFeature === key}
                className={`px-3 py-1.5 rounded-lg transition-colors cursor-pointer ${
                  activeFeature === key
                    ? 'text-blue-700 bg-blue-50'
                    : 'text-slate-600 hover:text-slate-950 hover:bg-slate-100'
                }`}
              >
                {feature.label}
              </button>
            ))}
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
        
        {/* Mobile scrollable feature strip */}
        <div className="md:hidden flex items-center gap-2 overflow-x-auto px-4 py-1.5 border-t border-slate-100">
          {Object.entries(FEATURE_MAP).map(([key, feature]) => (
            <button
              key={key}
              type="button"
              onClick={() => selectFeature(key as FeatureKey)}
              aria-pressed={activeFeature === key}
              className={`px-3 py-1.5 rounded-lg text-sm whitespace-nowrap transition-colors cursor-pointer ${
                activeFeature === key
                  ? 'text-blue-700 bg-blue-50'
                  : 'text-slate-600 hover:text-slate-950 hover:bg-slate-100'
              }`}
            >
              {feature.label}
            </button>
          ))}
        </div>
      </header>

      {/* Main Split Hero + Auth Portal */}
      <main id="top" className="flex-1 flex items-center max-w-7xl w-full mx-auto px-4 sm:px-6 py-4 lg:py-5">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 lg:gap-6 items-stretch w-full">
          {/* Left Vibrant Editorial Showcase */}
          <section className="order-2 lg:order-1 lg:col-span-7 relative rounded-2xl overflow-hidden bg-slate-900 flex flex-col justify-between p-5 sm:p-6 lg:p-7 text-white">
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

            <div className="relative z-10">
              {activeFeature === null ? (
                <>
                  <p className="text-xs sm:text-sm font-semibold text-blue-200 mb-2">
                    Etkinlik Girişleri · Canlı QR Kontrol · Google Drive Yedekleme
                  </p>
                  <h1 className="text-2xl sm:text-3xl lg:text-4xl font-extrabold tracking-tight leading-tight mb-3 max-w-xl">
                    Kapıda sıfır bekleme, sahada tam kontrol.
                  </h1>
                  <p className="text-sm sm:text-base text-slate-100 max-w-xl leading-relaxed">
                    Arka planda kesintisiz hazır bekleyen QR kamera, e-posta gerektirmeyen kapı görevlisi kodları, çevrimdışı senkronizasyon ve kurucunun Google Drive hesabına otomatik yedekleme tek platformda.
                  </p>
                </>
              ) : (
                <div 
                  id="ozellikler-detay" 
                  className="bg-slate-950/65 backdrop-blur-sm border border-white/15 rounded-xl p-4 sm:p-5 space-y-3"
                >
                  <div className="flex items-start gap-3">
                    <div className="shrink-0 mt-1">
                      {activeFeature === 'scanner' && <Camera className="w-6 h-6 text-blue-400" />}
                      {activeFeature === 'codes' && <ShieldCheck className="w-6 h-6 text-emerald-400" />}
                      {activeFeature === 'offline' && <WifiOff className="w-6 h-6 text-amber-400" />}
                      {activeFeature === 'drive' && <CloudUpload className="w-6 h-6 text-rose-400" />}
                    </div>
                    <div>
                      <h3 className="text-xl font-bold text-white">{FEATURE_MAP[activeFeature].title}</h3>
                      <p className="text-sm text-slate-100 mt-1">{FEATURE_MAP[activeFeature].description}</p>
                      
                      <div className="mt-3 space-y-2">
                        {FEATURE_MAP[activeFeature].highlights.map((highlight, index) => (
                          <div key={index} className="flex items-start gap-2">
                            <CheckCircle2 className="w-4 h-4 text-green-500 shrink-0 mt-0.5" />
                            <span className="text-xs sm:text-sm text-slate-100">{highlight}</span>
                          </div>
                        ))}
                      </div>
                      
                      <div className="mt-4 flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => {
                            setAuthTab(FEATURE_MAP[activeFeature].targetTab);
                            const panel = document.getElementById('giris-paneli');
                            if (panel) {
                              panel.scrollIntoView({ behavior: 'smooth' });
                              // Focus access code field if needed
                              if (FEATURE_MAP[activeFeature].targetTab === 'scanner') {
                                setTimeout(() => {
                                  const input = document.getElementById('scanner-access-code');
                                  if (input) input.focus();
                                }, 100);
                              }
                            }
                          }}
                          className="px-3 py-1.5 bg-blue-600 hover:bg-blue-700 text-white text-sm font-semibold rounded-lg transition-colors"
                        >
                          {FEATURE_MAP[activeFeature].ctaLabel}
                        </button>
                        <button
                          type="button"
                          onClick={() => setActiveFeature(null)}
                          className="px-3 py-1.5 text-slate-400 hover:text-slate-200 text-sm font-medium rounded-lg transition-colors"
                        >
                          Genel Bakışa Dön
                        </button>
                      </div>
                    </div>
                  </div>
                </div>
              )}

              <div
                id="ozellikler"
                className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-4 mt-4 border-t border-white/15"
              >
                {Object.entries(FEATURE_MAP).map(([key, feature]) => (
                  <button
                    key={key}
                    type="button"
                    onClick={() => selectFeature(key as FeatureKey)}
                    className={`text-left flex items-start gap-2.5 p-3 rounded-xl transition-all cursor-pointer ${
                      activeFeature === key
                        ? 'ring-2 ring-blue-400 bg-white/15'
                        : 'bg-white/5 hover:bg-white/10'
                    }`}
                  >
                    {key === 'scanner' && <Camera className="w-5 h-5 text-blue-300 shrink-0 mt-0.5" />}
                    {key === 'codes' && <ShieldCheck className="w-5 h-5 text-emerald-300 shrink-0 mt-0.5" />}
                    {key === 'offline' && <WifiOff className="w-5 h-5 text-amber-300 shrink-0 mt-0.5" />}
                    {key === 'drive' && <CloudUpload className="w-5 h-5 text-rose-300 shrink-0 mt-0.5" />}
                    <div>
                      <p className="text-sm font-semibold text-white">{feature.title}</p>
                      <p className="text-xs text-slate-200 mt-0.5 line-clamp-1">
                        {feature.shortDesc}
                      </p>
                    </div>
                  </button>
                ))}
              </div>
            </div>
          </section>

          {/* Right Auth Portal (first on mobile for instant gate login) */}
          <section
            id="giris-paneli"
            className="order-1 lg:order-2 lg:col-span-5 bg-white border border-slate-200 rounded-2xl p-5 sm:p-6 flex flex-col justify-between"
          >
            <div>
              <div className="mb-4">
                <h2 className="text-2xl font-bold text-slate-950 tracking-tight">
                  Sisteme Giriş Yapın
                </h2>
                <p className="text-sm text-slate-600 mt-1.5">
                  Etkinlik sahibiyseniz Google hesabınızla, kapı görevlisiyseniz size verilen kod ve şifreyle devam edin.
                </p>
              </div>

              {/* Segmented Role Selector */}
              <div
                className="grid grid-cols-2 gap-1 p-1 bg-slate-100 rounded-xl mb-5"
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
                <div className="space-y-4">
                  <div className="rounded-xl bg-slate-50 border border-slate-200 p-4 space-y-2">
                    <p className="text-sm font-semibold text-slate-900">
                      Google hesabınızla bağlandığınızda açılan özellikler
                    </p>
                    <ul className="space-y-1.5 text-sm text-slate-600">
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
                <form onSubmit={handleScannerSubmit} className="space-y-4" noValidate>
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

            {/* Feature spotlight panel */}
            {activeFeature && (
              <div 
                id="ozellikler-detay" 
                className="mt-8 bg-white border border-slate-200 rounded-2xl p-6 shadow-xs"
              >
                <div className="flex items-start gap-4">
                  <div className="shrink-0 mt-1">
                    {activeFeature === 'scanner' && <Camera className="w-8 h-8 text-blue-600" />}
                    {activeFeature === 'codes' && <ShieldCheck className="w-8 h-8 text-emerald-600" />}
                    {activeFeature === 'offline' && <WifiOff className="w-8 h-8 text-amber-600" />}
                    {activeFeature === 'drive' && <CloudUpload className="w-8 h-8 text-rose-600" />}
                  </div>
                  <div className="flex-1">
                    <h3 className="text-xl font-bold text-slate-950">{FEATURE_MAP[activeFeature].title}</h3>
                    <p className="text-slate-700 mt-2">{FEATURE_MAP[activeFeature].description}</p>
                    
                    <div className="mt-4 space-y-2">
                      {FEATURE_MAP[activeFeature].highlights.map((highlight, index) => (
                        <div key={index} className="flex items-start gap-2">
                          <CheckCircle2 className="w-5 h-5 text-green-500 shrink-0 mt-0.5" />
                          <span className="text-sm text-slate-700">{highlight}</span>
                        </div>
                      ))}
                    </div>
                    
                    <div className="mt-6 flex items-center gap-3">
                      <button
                        type="button"
                        onClick={() => {
                          setAuthTab(FEATURE_MAP[activeFeature].targetTab);
                          const panel = document.getElementById('giris-paneli');
                          if (panel) {
                            panel.scrollIntoView({ behavior: 'smooth' });
                            // Focus access code field if needed
                            if (FEATURE_MAP[activeFeature].targetTab === 'scanner') {
                              setTimeout(() => {
                                const input = document.getElementById('scanner-access-code');
                                if (input) input.focus();
                              }, 100);
                            }
                          }
                        }}
                        className="px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white text-sm font-semibold rounded-lg transition-colors"
                      >
                        {FEATURE_MAP[activeFeature].ctaLabel}
                      </button>
                      <button
                        type="button"
                        onClick={() => setActiveFeature(null)}
                        className="px-4 py-2 text-slate-600 hover:text-slate-800 text-sm font-medium rounded-lg transition-colors"
                      >
                        Kapat
                      </button>
                    </div>
                  </div>
                </div>
              </div>
            )}

            <div className="mt-5 pt-4 border-t border-slate-200 flex items-center justify-between text-xs text-slate-500">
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
