import React, { useEffect, useState } from 'react';
import QRCode from 'qrcode';
import {
  ArrowLeft,
  Calendar,
  CheckCircle2,
  Download,
  MapPin,
  Ticket,
  UserPlus,
  Users,
} from 'lucide-react';
import {
  EVENT_COVERS,
  type PublicEventInfo,
  type TicketCategory,
} from '../types/event';
import {
  fetchPublicEventInfo,
  registerGuestForEvent,
  type GuestRegisteredTicketResponse,
} from '../services/stationApi';
import { PWAInstallButton } from './PWAInstallButton';

interface GuestRegistrationViewProps {
  eventId: string;
  onExitToHome: () => void;
}

const PASS_STORAGE_PREFIX = 'kapiqr_guest_pass_v1_';

function loadSavedGuestPass(eventId: string): GuestRegisteredTicketResponse | null {
  try {
    const raw = localStorage.getItem(`${PASS_STORAGE_PREFIX}${eventId}`);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as GuestRegisteredTicketResponse;
    if (parsed?.ticket?.code && parsed?.event?.eventId === eventId) {
      return parsed;
    }
    return null;
  } catch {
    return null;
  }
}

function saveGuestPass(eventId: string, pass: GuestRegisteredTicketResponse): void {
  try {
    localStorage.setItem(`${PASS_STORAGE_PREFIX}${eventId}`, JSON.stringify(pass));
  } catch {
    // ignore quota errors
  }
}

export const GuestRegistrationView: React.FC<GuestRegistrationViewProps> = ({
  eventId,
  onExitToHome,
}) => {
  const [eventInfo, setEventInfo] = useState<PublicEventInfo | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [holderName, setHolderName] = useState('');
  const [selectedCategory, setSelectedCategory] = useState<TicketCategory>('Genel Giriş');
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);

  const [issuedPass, setIssuedPass] = useState<GuestRegisteredTicketResponse | null>(() =>
    loadSavedGuestPass(eventId)
  );
  const [qrDataUrl, setQrDataUrl] = useState<string>('');
  const [imgFailed, setImgFailed] = useState(false);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setLoadError(null);
    fetchPublicEventInfo(eventId)
      .then((info) => {
        if (!active) return;
        setEventInfo(info);
        if (info.allowedRegistrationCategories.length > 0) {
          setSelectedCategory(info.allowedRegistrationCategories[0]);
        }
      })
      .catch((err) => {
        if (!active) return;
        setLoadError(
          err instanceof Error ? err.message : 'Etkinlik kayıt sayfası bulunamadı.'
        );
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [eventId]);

  // Render high-contrast QR image whenever issuedPass is ready
  useEffect(() => {
    if (!issuedPass) {
      setQrDataUrl('');
      return;
    }
    const payload = `KAPIQR:${issuedPass.event.eventId}:${issuedPass.ticket.code}`;
    void QRCode.toDataURL(payload, {
      width: 360,
      margin: 2,
      color: { dark: '#0F172A', light: '#FFFFFF' },
    }).then(setQrDataUrl);
  }, [issuedPass]);

  const handleRegisterSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitError(null);
    const trimmed = holderName.trim();
    if (trimmed.length < 2) {
      setSubmitError('Lütfen adınızı ve soyadınızı girin (en az 2 karakter).');
      return;
    }

    setSubmitting(true);
    try {
      const registered = await registerGuestForEvent({
        eventId,
        holderName: trimmed,
        category: selectedCategory,
      });
      setIssuedPass(registered);
      saveGuestPass(eventId, registered);
      setHolderName('');
      if (eventInfo) {
        setEventInfo({
          ...eventInfo,
          registeredCount: eventInfo.registeredCount + 1,
          remainingCapacity: Math.max(0, eventInfo.remainingCapacity - 1),
        });
      }
    } catch (err) {
      setSubmitError(
        err instanceof Error ? err.message : 'Kayıt tamamlanamadı. Lütfen tekrar deneyin.'
      );
    } finally {
      setSubmitting(false);
    }
  };

  const cover =
    EVENT_COVERS[issuedPass?.event.eventCoverKey ?? eventInfo?.eventCoverKey ?? 'stage'] ??
    EVENT_COVERS.stage;

  return (
    <div className="min-h-screen bg-slate-50 flex flex-col">
      {/* Compact Header */}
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
          <PWAInstallButton variant="light" compact />
        </div>
      </header>

      <main className="flex-1 max-w-2xl w-full mx-auto px-5 py-6 sm:py-8">
        {loading && !issuedPass ? (
          <div className="space-y-4">
            <div className="h-44 rounded-2xl bg-slate-200/70 animate-pulse" />
            <div className="h-64 rounded-2xl bg-slate-200/70 animate-pulse" />
          </div>
        ) : issuedPass ? (
          /* Digital QR Ticket Pass (Works offline once saved!) */
          <section className="bg-white border border-slate-200 rounded-2xl overflow-hidden shadow-sm">
            <div className="relative bg-slate-950 text-white p-6">
              {!imgFailed ? (
                <img
                  src={cover.src}
                  alt={issuedPass.event.eventTitle}
                  referrerPolicy="no-referrer"
                  onError={() => setImgFailed(true)}
                  className="absolute inset-0 w-full h-full object-cover opacity-35"
                />
              ) : (
                <div className={`absolute inset-0 bg-gradient-to-br ${cover.gradient} opacity-60`} />
              )}
              <div className="absolute inset-0 bg-gradient-to-t from-slate-950/95 via-slate-950/70 to-slate-950/40" />

              <div className="relative z-10">
                <div className="inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-300 mb-2">
                  <CheckCircle2 className="w-4 h-4" />
                  Dijital QR Biletiniz Hazır
                </div>
                <h1 className="text-2xl font-extrabold tracking-tight">
                  {issuedPass.event.eventTitle}
                </h1>
                <p className="text-xs text-slate-200 mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1">
                  <span className="inline-flex items-center gap-1">
                    <MapPin className="w-3.5 h-3.5 text-blue-300" />
                    {issuedPass.event.eventVenue}
                  </span>
                  <span className="inline-flex items-center gap-1">
                    <Calendar className="w-3.5 h-3.5 text-blue-300" />
                    {issuedPass.event.eventDate}
                  </span>
                </p>
              </div>
            </div>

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
                <p className="text-lg font-bold text-slate-950">
                  {issuedPass.ticket.holderName}
                </p>
                <p className="text-sm text-slate-600">
                  {issuedPass.ticket.category} · {issuedPass.ticket.gate}
                </p>
              </div>

              <p className="text-xs text-slate-500 mt-4 max-w-sm leading-relaxed">
                Bu ekran cihazınızda çevrimdışı saklandı. Etkinlik kapısında QR kodunuzu görevliye göstermeniz yeterlidir.
              </p>

              <div className="w-full max-w-sm mt-6 flex flex-col sm:flex-row gap-3">
                <a
                  href={qrDataUrl}
                  download={`${issuedPass.ticket.code}.png`}
                  className="flex-1 min-h-[48px] px-5 py-3 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-sm font-semibold transition-colors inline-flex items-center justify-center gap-2"
                >
                  <Download className="w-4 h-4" />
                  QR Bileti PNG İndir
                </a>
                <button
                  type="button"
                  onClick={() => setIssuedPass(null)}
                  className="min-h-[48px] px-4 py-3 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-sm font-semibold transition-colors cursor-pointer inline-flex items-center justify-center gap-1.5"
                >
                  <UserPlus className="w-4 h-4" />
                  Yeni Kayıt
                </button>
              </div>
            </div>
          </section>
        ) : loadError || !eventInfo ? (
          <section className="bg-white border border-slate-200 rounded-2xl p-8 text-center">
            <Ticket className="w-10 h-10 text-slate-400 mx-auto mb-3" />
            <h1 className="text-xl font-bold text-slate-950">Etkinlik Kayıt Sayfası Bulunamadı</h1>
            <p className="text-sm text-slate-600 mt-2 max-w-md mx-auto leading-relaxed">
              {loadError || 'Etkinlik bağlantısı geçersiz veya etkinlik henüz yayına alınmamış.'}
            </p>
            <button
              type="button"
              onClick={onExitToHome}
              className="mt-6 min-h-[44px] px-5 py-2.5 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-sm font-semibold transition-colors cursor-pointer"
            >
              KapıQR Ana Sayfasına Dön
            </button>
          </section>
        ) : (
          /* Public Guest Registration Card */
          <section className="bg-white border border-slate-200 rounded-2xl overflow-hidden shadow-sm">
            {/* Editorial Event Header */}
            <div className="relative bg-slate-950 text-white p-6 sm:p-7">
              {!imgFailed ? (
                <img
                  src={cover.src}
                  alt={eventInfo.eventTitle}
                  referrerPolicy="no-referrer"
                  onError={() => setImgFailed(true)}
                  className="absolute inset-0 w-full h-full object-cover opacity-45"
                />
              ) : (
                <div className={`absolute inset-0 bg-gradient-to-br ${cover.gradient} opacity-65`} />
              )}
              <div className="absolute inset-0 bg-gradient-to-t from-slate-950/95 via-slate-950/75 to-slate-950/35" />

              <div className="relative z-10">
                <p className="text-xs font-semibold text-blue-200 mb-1.5">
                  Ücretsiz Dijital QR Bilet Kaydı
                </p>
                <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight">
                  {eventInfo.eventTitle}
                </h1>
                <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs text-slate-200">
                  <span className="inline-flex items-center gap-1.5">
                    <MapPin className="w-3.5 h-3.5 text-blue-300" />
                    {eventInfo.eventVenue}
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <Calendar className="w-3.5 h-3.5 text-blue-300" />
                    {eventInfo.eventDate}
                  </span>
                  <span className="inline-flex items-center gap-1.5 font-mono tabular-nums">
                    <Users className="w-3.5 h-3.5 text-emerald-300" />
                    Kalan Kontenjan: {eventInfo.remainingCapacity}
                  </span>
                </div>
              </div>
            </div>

            <div className="p-6 sm:p-7">
              {!eventInfo.selfRegistrationEnabled ? (
                <div className="rounded-xl bg-amber-50 border border-amber-200 p-5 text-center">
                  <p className="text-sm font-bold text-amber-900">
                    Çevrimiçi Misafir Kaydı Şu Anda Kapalı
                  </p>
                  <p className="text-xs text-amber-800 mt-1.5 leading-relaxed">
                    Bu etkinlik için kendi kendine kayıt açılmamış veya etkinlik sahibi tarafından duraklatılmıştır.
                  </p>
                </div>
              ) : eventInfo.remainingCapacity <= 0 ? (
                <div className="rounded-xl bg-rose-50 border border-rose-200 p-5 text-center">
                  <p className="text-sm font-bold text-rose-900">Kontenjan Dolmuştur</p>
                  <p className="text-xs text-rose-700 mt-1.5">
                    Bu etkinlik için ayrılan tüm biletler tükenmiştir.
                  </p>
                </div>
              ) : (
                <form onSubmit={handleRegisterSubmit} className="space-y-5" noValidate>
                  <div>
                    <label
                      htmlFor="guest-holder-name"
                      className="block text-sm font-semibold text-slate-900 mb-1.5"
                    >
                      Adınız Soyadınız
                    </label>
                    <input
                      id="guest-holder-name"
                      type="text"
                      value={holderName}
                      onChange={(e) => setHolderName(e.target.value)}
                      placeholder="Örn: Deniz Karahan"
                      autoComplete="name"
                      className="w-full min-h-[48px] px-4 py-3 rounded-xl border border-slate-300 bg-white text-slate-950 text-base focus:outline-none focus:ring-2 focus:ring-blue-600 focus:border-blue-600"
                    />
                  </div>

                  <div>
                    <span className="block text-sm font-semibold text-slate-900 mb-2">
                      Bilet Kategorisi Seçin
                    </span>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                      {eventInfo.allowedRegistrationCategories.map((cat) => {
                        const active = selectedCategory === cat;
                        return (
                          <button
                            key={cat}
                            type="button"
                            onClick={() => setSelectedCategory(cat)}
                            className={`min-h-[48px] px-4 py-3 rounded-xl border text-left text-sm font-semibold transition-colors cursor-pointer ${
                              active
                                ? 'bg-blue-600 border-blue-600 text-white'
                                : 'bg-white border-slate-200 text-slate-800 hover:bg-slate-50'
                            }`}
                          >
                            {cat}
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  {submitError && (
                    <div
                      role="alert"
                      className="rounded-xl bg-rose-50 border border-rose-200 px-4 py-3 text-sm text-rose-700"
                    >
                      {submitError}
                    </div>
                  )}

                  <button
                    type="submit"
                    disabled={submitting}
                    className="w-full min-h-[52px] py-3.5 px-5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-base font-bold transition-colors cursor-pointer disabled:opacity-60 inline-flex items-center justify-center gap-2"
                  >
                    <Ticket className="w-5 h-5" />
                    {submitting ? 'QR Biletiniz Oluşturuluyor...' : 'Kaydol ve QR Biletimi Al'}
                  </button>
                </form>
              )}
            </div>
          </section>
        )}
      </main>
    </div>
  );
};
