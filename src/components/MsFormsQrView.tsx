import React, { useEffect, useState } from 'react';
import QRCode from 'qrcode';
import {
  AlertCircle,
  ArrowLeft,
  Calendar,
  CheckCircle2,
  Download,
  ExternalLink,
  Loader2,
  MapPin,
  Plus,
  QrCode,
  Sparkles,
} from 'lucide-react';
import { EVENT_COVERS, type PublicEventInfo } from '../types/event';
import {
  StationApiError,
  fetchPublicEventInfo,
  generateMsFormsQrPass,
  type MsFormsQrPassResponse,
} from '../services/stationApi';

interface MsFormsQrViewProps {
  eventId: string;
  initialStep: 'form' | 'qr' | 'generate';
  onExitToHome: () => void;
}

const MS_FORMS_PASS_STORAGE_PREFIX = (eventId: string) => `kapiqr_msforms_pass_v1_${eventId}`;
const MS_FORMS_NONCE_STORAGE_PREFIX = (eventId: string) => `kapiqr_msforms_nonce_v1_${eventId}`;

function getOrCreateClientNonce(eventId: string): string {
  try {
    const stored = localStorage.getItem(MS_FORMS_NONCE_STORAGE_PREFIX(eventId));
    if (stored) return stored;
    
    let nonce: string;
    if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
      nonce = crypto.randomUUID().slice(0, 64);
    } else {
      nonce = `msf_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 12)}`;
    }
    
    localStorage.setItem(MS_FORMS_NONCE_STORAGE_PREFIX(eventId), nonce);
    return nonce;
  } catch {
    // If localStorage is not available or fails, generate a temporary nonce
    if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
      return crypto.randomUUID().slice(0, 64);
    }
    return `msf_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 12)}`;
  }
}

function loadSavedMsFormsPass(eventId: string): MsFormsQrPassResponse | null {
  try {
    const raw = localStorage.getItem(MS_FORMS_PASS_STORAGE_PREFIX(eventId));
    if (!raw) return null;
    const parsed = JSON.parse(raw) as MsFormsQrPassResponse;
    return parsed?.ticket?.code && parsed?.event?.eventId === eventId ? parsed : null;
  } catch {
    return null;
  }
}

function saveMsFormsPass(eventId: string, pass: MsFormsQrPassResponse): void {
  try {
    localStorage.setItem(MS_FORMS_PASS_STORAGE_PREFIX(eventId), JSON.stringify(pass));
  } catch {
    // Ignore localStorage quota errors
  }
}

export const MsFormsQrView: React.FC<MsFormsQrViewProps> = ({
  eventId,
  initialStep,
  onExitToHome,
}) => {
  const [eventInfo, setEventInfo] = useState<PublicEventInfo | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [step, setStep] = useState<'form' | 'qr'>(initialStep === 'form' ? 'form' : 'qr');
  const [generating, setGenerating] = useState(false);
  const [generateError, setGenerateError] = useState<string | null>(null);
  const [issuedPass, setIssuedPass] = useState<MsFormsQrPassResponse | null>(() =>
    loadSavedMsFormsPass(eventId)
  );
  const [qrDataUrl, setQrDataUrl] = useState<string>('');
  const [imgFailed, setImgFailed] = useState(false);

  useEffect(() => {
    // Reset states when eventId changes
    setEventInfo(null);
    setLoadError(null);
    setStep(initialStep === 'form' ? 'form' : 'qr');
    setGenerating(false);
    setGenerateError(null);
    setIssuedPass(loadSavedMsFormsPass(eventId));
    setQrDataUrl('');
  }, [eventId, initialStep]);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setLoadError(null);
    
    fetchPublicEventInfo(eventId)
      .then((info) => {
        if (!active) return;
        setEventInfo(info);
        
        // If MS Forms URL is not set, automatically go to QR step
        if (info.msFormsQrEnabled && !info.msFormsUrl) {
          setStep('qr');
        }
      })
      .catch((err) => {
        if (!active) return;
        setLoadError(err instanceof Error ? err.message : 'Etkinlik bilgileri yüklenemedi.');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    
    return () => {
      active = false;
    };
  }, [eventId]);

  useEffect(() => {
    if (!issuedPass) {
      setQrDataUrl('');
      return;
    }
    
    const payload = `KAPIQR:${issuedPass.event.eventId}:${issuedPass.ticket.code}`;
    void QRCode.toDataURL(payload, {
      width: 320,
      margin: 2,
      color: { dark: '#0F172A', light: '#FFFFFF' },
    }).then(setQrDataUrl);
  }, [issuedPass]);

  const handleGenerateQr = async () => {
    if (generating || !eventInfo) return;
    
    setGenerateError(null);
    setGenerating(true);
    
    try {
      const nonce = getOrCreateClientNonce(eventId);
      const response = await generateMsFormsQrPass(eventId, nonce);
      
      setIssuedPass(response);
      saveMsFormsPass(eventId, response);
      
      setEventInfo(prev =>
        prev
          ? {
              ...prev,
              msFormsQrGeneratedCount: response.msFormsStats.generatedCount,
              msFormsQrLimit: response.msFormsStats.limit,
              msFormsRemainingCount: response.msFormsStats.remaining,
            }
          : prev
      );
    } catch (err) {
      if (err instanceof StationApiError && err.status === 409) {
        setEventInfo(prev => 
          prev ? { ...prev, msFormsRemainingCount: 0 } : prev
        );
        setGenerateError('Maksimum QR üretim limitine ulaşıldı. Yeni QR üretimi durduruldu.');
      } else if (err instanceof StationApiError && err.status === 403) {
        setEventInfo(prev => 
          prev ? { ...prev, msFormsQrEnabled: false } : prev
        );
        setGenerateError('Bu etkinlik için MS Forms ile QR üretimi kapalıdır.');
      } else {
        setGenerateError(err instanceof Error ? err.message : 'QR kodu üretilemedi. Lütfen tekrar deneyin.');
      }
    } finally {
      setGenerating(false);
    }
  };

  const handleStartNewPass = () => {
    if (!eventInfo || !eventInfo.msFormsQrEnabled) return;
    
    setIssuedPass(null);
    setGenerateError(null);
    setStep('qr');
  };

  const cover =
    EVENT_COVERS[issuedPass?.event.eventCoverKey ?? eventInfo?.eventCoverKey ?? 'stage'] ??
    EVENT_COVERS.stage;
  
  const isDisabledMethod = eventInfo !== null && !eventInfo.msFormsQrEnabled;
  const isQuotaExhausted = eventInfo !== null && eventInfo.msFormsRemainingCount <= 0;
  const canCreateAnotherPass = 
    eventInfo !== null && eventInfo.msFormsQrEnabled && eventInfo.msFormsRemainingCount > 0;
  
  const bannerEvent = issuedPass?.event ?? eventInfo;

  if (loading && !issuedPass) {
    return (
      <div className="min-h-screen bg-slate-50 flex flex-col">
        <header className="bg-white border-b border-slate-200 sticky top-0 z-20">
          <div className="max-w-2xl mx-auto px-5 h-15 flex items-center justify-between gap-4">
            <button 
              type="button" 
              onClick={onExitToHome} 
              className="inline-flex items-center gap-2 text-sm font-extrabold text-slate-950 hover:text-blue-600 transition-colors cursor-pointer"
            >
              <ArrowLeft className="w-4 h-4" />
              KapıQR
            </button>
          </div>
        </header>

        <main className="flex-1 max-w-2xl w-full mx-auto px-5 py-6 sm:py-8">
          <div className="space-y-4">
            <div className="h-44 rounded-2xl bg-slate-200/70 animate-pulse" />
            <div className="h-56 rounded-2xl bg-slate-200/70 animate-pulse" />
          </div>
        </main>
      </div>
    );
  }

  if (!issuedPass && (loadError || !eventInfo)) {
    return (
      <div className="min-h-screen bg-slate-50 flex flex-col">
        <header className="bg-white border-b border-slate-200 sticky top-0 z-20">
          <div className="max-w-2xl mx-auto px-5 h-15 flex items-center justify-between gap-4">
            <button 
              type="button" 
              onClick={onExitToHome} 
              className="inline-flex items-center gap-2 text-sm font-extrabold text-slate-950 hover:text-blue-600 transition-colors cursor-pointer"
            >
              <ArrowLeft className="w-4 h-4" />
              KapıQR
            </button>
          </div>
        </header>

        <main className="flex-1 max-w-2xl w-full mx-auto px-5 py-6 sm:py-8">
          <section className="bg-white border border-slate-200 rounded-2xl p-8 text-center">
            <Sparkles className="w-10 h-10 text-slate-400 mx-auto mb-3" />
            <h1 className="text-xl font-bold text-slate-950">Etkinlik Bilgileri Yüklenemedi</h1>
            <p className="text-sm text-slate-600 mt-2 max-w-md mx-auto leading-relaxed">
              {loadError || 'Etkinlik bağlantısı geçersiz veya etkinlik henüz yayına alınmamış.'}
            </p>
            <button 
              type="button" 
              onClick={onExitToHome} 
              className="mt-6 min-h-[44px] px-5 py-2.5 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-sm font-semibold transition-colors cursor-pointer"
            >
              Ana Sayfaya Dön
            </button>
          </section>
        </main>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-slate-50 flex flex-col">
      <header className="bg-white border-b border-slate-200 sticky top-0 z-20">
        <div className="max-w-2xl mx-auto px-5 h-15 flex items-center justify-between gap-4">
          <button 
            type="button" 
            onClick={onExitToHome} 
            className="inline-flex items-center gap-2 text-sm font-extrabold text-slate-950 hover:text-blue-600 transition-colors cursor-pointer"
          >
            <ArrowLeft className="w-4 h-4" />
            KapıQR
          </button>
        </div>
      </header>

      <main className="flex-1 max-w-2xl w-full mx-auto px-5 py-6 sm:py-8">
        <section className="bg-white border border-slate-200 rounded-2xl overflow-hidden shadow-sm">
          <div className="relative bg-slate-950 text-white p-6 sm:p-7">
            {!imgFailed ? (
              <img 
                src={cover.src} 
                alt={bannerEvent?.eventTitle ?? ''} 
                referrerPolicy="no-referrer" 
                onError={() => setImgFailed(true)} 
                className="absolute inset-0 w-full h-full object-cover opacity-40" 
              />
            ) : (
              <div className={`absolute inset-0 bg-gradient-to-br ${cover.gradient} opacity-65`} />
            )}
            <div className="absolute inset-0 bg-gradient-to-t from-slate-950/95 via-slate-950/75 to-slate-950/35" />
            <div className="relative z-10">
              {issuedPass ? (
                <div className="inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-300 mb-2">
                  <CheckCircle2 className="w-4 h-4" />
                  QR Biletiniz Hazır
                </div>
              ) : (
                <p className="text-xs font-semibold text-blue-200 mb-1.5">MS Forms Katılımcı Giriş Kartı</p>
              )}
              <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight">{bannerEvent?.eventTitle}</h1>
              <div className="mt-2.5 flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs text-slate-200">
                <span className="inline-flex items-center gap-1.5"><MapPin className="w-3.5 h-3.5 text-blue-300" />{bannerEvent?.eventVenue}</span>
                <span className="inline-flex items-center gap-1.5"><Calendar className="w-3.5 h-3.5 text-blue-300" />{bannerEvent?.eventDate}</span>
              </div>
            </div>
          </div>

          {issuedPass ? (
            <div className="p-6 sm:p-8 flex flex-col items-center text-center">
              <div className="w-full max-w-xs rounded-2xl border-2 border-slate-200 bg-white p-4 flex flex-col items-center">
                {qrDataUrl ? (
                  <img 
                    src={qrDataUrl} 
                    alt={`${issuedPass.ticket.code} giriş QR kodu`} 
                    className="w-60 h-60 object-contain" 
                  />
                ) : (
                  <div className="w-60 h-60 bg-slate-100 rounded-xl animate-pulse" />
                )}
                <p className="font-mono text-lg font-extrabold tracking-wider text-slate-950 mt-3">
                  {issuedPass.ticket.code}
                </p>
              </div>
              <div className="mt-5 space-y-1">
                <p className="text-lg font-bold text-slate-950">{issuedPass.ticket.holderName}</p>
                <p className="text-sm text-slate-600">{issuedPass.ticket.category} · {issuedPass.ticket.gate}</p>
              </div>
              <p className="text-xs text-slate-500 mt-4 max-w-sm leading-relaxed">
                Giriş kapısında bu QR kodu görevliye okutmanız yeterlidir. Sayfayı yenilediğinizde bile biletiniz bu cihazda saklanır.
              </p>
              <div className="w-full max-w-sm mt-6 flex flex-col sm:flex-row gap-3">
                <a 
                  href={qrDataUrl} 
                  download={`${issuedPass.ticket.code}.png`} 
                  className="flex-1 min-h-[48px] px-5 py-3 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-sm font-semibold transition-colors inline-flex items-center justify-center gap-2"
                >
                  <Download className="w-4 h-4" />
                  QR Görselini İndir (PNG)
                </a>
                <button
                  type="button"
                  disabled={!canCreateAnotherPass}
                  onClick={handleStartNewPass}
                  className="min-h-[48px] px-4 py-3 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-sm font-semibold transition-colors cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed inline-flex items-center justify-center gap-1.5"
                >
                  <Plus className="w-4 h-4" />
                  Yeni QR Üret
                </button>
              </div>
              {eventInfo && !canCreateAnotherPass && (
                <p className="mt-3 text-xs font-medium text-amber-800 bg-amber-50 border border-amber-200 rounded-xl px-3.5 py-2 max-w-sm">
                  {!eventInfo.msFormsQrEnabled
                    ? 'Bu etkinlik için MS Forms ile QR üretimi kapatıldığı için yeni QR üretilemez.'
                    : 'Maksimum QR üretim limitine ulaşıldığı için yeni QR üretimi durduruldu.'}
                </p>
              )}
              <button 
                type="button" 
                onClick={onExitToHome} 
                className="mt-6 min-h-[44px] px-5 py-2.5 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-sm font-semibold transition-colors cursor-pointer"
              >
                Ana Sayfaya Dön
              </button>
            </div>
          ) : (
            <div className="p-6 sm:p-7 space-y-5">
              {isDisabledMethod ? (
                <div className="rounded-xl bg-amber-50 border border-amber-200 p-5 text-center">
                  <p className="text-sm font-bold text-amber-900">Bu etkinlik için MS Forms ile QR bilet üretimi şu anda kapalıdır.</p>
                  <p className="text-xs text-amber-800 mt-1.5 leading-relaxed">Etkinlik sahibi bu biletlendirme yöntemini devre dışı bırakmıştır.</p>
                </div>
              ) : isQuotaExhausted ? (
                <div className="space-y-4">
                  <div role="alert" className="rounded-xl bg-rose-50 border border-rose-200 p-5 text-center">
                    <p className="text-sm font-bold text-rose-900">Maksimum QR üretim limitine ulaşıldı. Yeni QR bilet üretilemiyor.</p>
                    <p className="text-xs text-rose-700 mt-1.5">Etkinlik için belirlenen QR üretim kotası dolmuştur.</p>
                  </div>
                  <div className="rounded-xl border border-slate-200 bg-slate-50 p-4">
                    <p className="text-sm font-bold text-slate-950">Üretilen / Limit: {eventInfo?.msFormsQrGeneratedCount} / {eventInfo?.msFormsQrLimit}</p>
                  </div>
                  <button 
                    type="button" 
                    disabled 
                    className="w-full min-h-[52px] py-3.5 px-5 rounded-xl bg-slate-200 text-slate-500 text-base font-bold cursor-not-allowed inline-flex items-center justify-center gap-2"
                  >
                    <QrCode className="w-5 h-5" />
                    Tek Tıkla QR Biletimi Üret
                  </button>
                </div>
              ) : step === 'form' && eventInfo?.msFormsUrl ? (
                <div className="space-y-4">
                  <div className="rounded-xl border border-slate-200 bg-slate-50 p-4 space-y-2">
                    <p className="text-sm font-bold text-slate-950">1. Adım: MS Forms Anketini Doldurun</p>
                    <p className="text-xs text-slate-600 leading-relaxed">
                      MS Forms anketini tamamlayıp geri dönün, ardından tek tıkla QR biletinizi oluşturabilirsiniz.
                    </p>
                  </div>
                  <div className="flex flex-col sm:flex-row gap-3">
                    <a 
                      href={eventInfo.msFormsUrl} 
                      target="_blank" 
                      rel="noopener noreferrer" 
                      className="flex-1 min-h-[48px] px-5 py-3 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-sm font-bold transition-colors inline-flex items-center justify-center gap-2"
                    >
                      MS Forms Anketini Aç
                      <ExternalLink className="w-4 h-4" />
                    </a>
                    <button 
                      type="button" 
                      onClick={() => setStep('qr')} 
                      className="flex-1 min-h-[48px] px-5 py-3 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-slate-900 text-sm font-bold transition-colors cursor-pointer"
                    >
                      Anketi Doldurdum, QR Üretmeye Geç
                    </button>
                  </div>
                </div>
              ) : (
                <div className="space-y-4">
                  <div className="rounded-xl border border-slate-200 bg-slate-50 p-4">
                    <p className="text-sm font-bold text-slate-950">Ek bilgi girmeden QR biletinizi oluşturun</p>
                    <p className="text-xs text-slate-600 mt-1 leading-relaxed">
                      Aşağıdaki butona tek kez dokunduğunuzda size özel benzersiz giriş QR kodunuz anında oluşturulur ve cihazınıza kaydedilir.
                    </p>
                  </div>
                  
                  {eventInfo && (
                    <div className="rounded-xl border border-slate-200 bg-slate-50 p-4">
                      <p className="text-sm font-bold text-slate-950">Kalan QR Hakkı: {eventInfo.msFormsRemainingCount}</p>
                    </div>
                  )}
                  
                  {generateError && (
                    <div role="alert" className="rounded-xl bg-rose-50 border border-rose-200 px-4 py-3 text-sm text-rose-700 flex items-start gap-2">
                      <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                      <span>{generateError}</span>
                    </div>
                  )}
                  
                  <button
                    type="button"
                    disabled={generating || isQuotaExhausted || isDisabledMethod}
                    onClick={() => void handleGenerateQr()}
                    className="w-full min-h-[52px] py-3.5 px-5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-base font-bold transition-colors cursor-pointer disabled:opacity-60 inline-flex items-center justify-center gap-2"
                  >
                    {generating ? (
                      <>
                        <Loader2 className="w-5 h-5 animate-spin" />
                        QR Bileti Üretiliyor...
                      </>
                    ) : (
                      <>
                        <QrCode className="w-5 h-5" />
                        Tek Tıkla QR Biletimi Üret
                      </>
                    )}
                  </button>
                  
                  {eventInfo?.msFormsUrl && (
                    <button 
                      type="button" 
                      onClick={() => setStep('form')} 
                      className="text-sm text-blue-600 hover:text-blue-800 font-medium text-center w-full"
                    >
                      Anketi tekrar aç
                    </button>
                  )}
                </div>
              )}
            </div>
          )}
        </section>
      </main>
    </div>
  );
};
