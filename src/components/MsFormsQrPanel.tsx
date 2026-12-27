import React, { useEffect, useState } from 'react';
import QRCode from 'qrcode';
import { AlertCircle, Check, Copy, Download, ExternalLink, Link2, QrCode, Save, X } from 'lucide-react';
import type { EventTicketingConfig } from '../types/event';
import { buildMsFormsQrLink, validateMsFormsLimit, validateMsFormsUrl } from '../utils/ticketingMethods';

interface MsFormsQrPanelProps {
  eventId: string;
  eventTitle: string;
  config: EventTicketingConfig;
  onSaveSettings: (settings: { msFormsUrl: string; msFormsQrLimit: number }) => Promise<void>;
}

export const MsFormsQrPanel: React.FC<MsFormsQrPanelProps> = ({
  eventId,
  eventTitle,
  config,
  onSaveSettings,
}) => {
  const [urlInput, setUrlInput] = useState(config.msFormsUrl);
  const [limitInput, setLimitInput] = useState(String(config.msFormsQrLimit));
  const [saving, setSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [copiedKey, setCopiedKey] = useState<'primary' | 'twoStep' | null>(null);
  const [qrModalUrl, setQrModalUrl] = useState<string | null>(null);

  useEffect(() => {
    setUrlInput(config.msFormsUrl);
    setLimitInput(String(config.msFormsQrLimit));
    setErrorMsg(null);
    setSaving(false);
  }, [eventId]);

  useEffect(() => {
    setUrlInput(config.msFormsUrl);
  }, [config.msFormsUrl]);

  useEffect(() => {
    setLimitInput(String(config.msFormsQrLimit));
  }, [config.msFormsQrLimit]);

  const origin = typeof window !== 'undefined' ? window.location.origin : 'https://kapiqr.app';
  const primaryQrLink = buildMsFormsQrLink(origin, eventId);
  const twoStepQrLink = buildMsFormsQrLink(origin, eventId, 'form');

  const generatedCount = Math.max(0, config.msFormsQrGeneratedCount);
  const limitCount = Math.max(1, config.msFormsQrLimit);
  const remainingCount = Math.max(0, limitCount - generatedCount);
  const progressPercent = Math.min(100, Math.round((generatedCount / limitCount) * 100));
  const isLimitReached = generatedCount >= limitCount;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    const urlErr = validateMsFormsUrl(urlInput);
    if (urlErr) {
      setErrorMsg(urlErr);
      return;
    }
    const parsedLimit = Number(limitInput.trim());
    const limitErr = validateMsFormsLimit(parsedLimit);
    if (limitErr) {
      setErrorMsg(limitErr);
      return;
    }
    setSaving(true);
    try {
      await onSaveSettings({ msFormsUrl: urlInput.trim(), msFormsQrLimit: parsedLimit });
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'MS Forms ayarları kaydedilirken bir hata oluştu.');
    } finally {
      setSaving(false);
    }
  };

  const handleCopy = async (text: string, key: 'primary' | 'twoStep') => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKey(key);
      window.setTimeout(() => setCopiedKey((curr) => (curr === key ? null : curr)), 2200);
    } catch {
      // Clipboard blocked
    }
  };

  const handleOpenQrModal = async () => {
    const dataUrl = await QRCode.toDataURL(primaryQrLink, {
      width: 320,
      margin: 2,
      color: { dark: '#0F172A', light: '#FFFFFF' },
    });
    setQrModalUrl(dataUrl);
  };

  const linkRows: Array<{ key: 'primary' | 'twoStep'; label: string; url: string }> = [
    { key: 'primary', label: 'Birincil Tek Tıkla QR Bağlantısı (Önerilen)', url: primaryQrLink },
    { key: 'twoStep', label: 'İsteğe Bağlı 2 Adımlı Başlangıç Bağlantısı (Önce MS Forms Anketi, Sonra QR)', url: twoStepQrLink },
  ];

  return (
    <section className="bg-white border border-slate-200 rounded-2xl p-6 space-y-5">
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 pb-4 border-b border-slate-100">
        <div>
          <div className="flex items-center gap-2">
            <Link2 className="w-4 h-4 text-blue-600 shrink-0" />
            <h2 className="text-base font-bold text-slate-950">MS Forms Bağlantısı &amp; Tek Tıkla QR Üretimi</h2>
          </div>
          <p className="text-xs text-slate-500 mt-0.5">
            Power Automate veya webhook gerekmez; MS Forms bitiş/teşekkür mesajına QR bağlantısını eklemeniz yeterlidir.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => void handleOpenQrModal()}
            className="px-3.5 py-2 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-800 text-xs font-semibold transition-colors cursor-pointer inline-flex items-center gap-1.5 whitespace-nowrap"
          >
            <QrCode className="w-3.5 h-3.5 text-blue-600" />
            Katılımcı QR Kodu
          </button>
          <a
            href={primaryQrLink}
            target="_blank"
            rel="noopener noreferrer"
            className="px-3.5 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold transition-colors inline-flex items-center gap-1.5 whitespace-nowrap"
          >
            Sayfayı Önizle
            <ExternalLink className="w-3.5 h-3.5" />
          </a>
        </div>
      </div>

      {/* Live Counter & Quota Bar */}
      <div className="rounded-xl border border-slate-200 bg-slate-50 p-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div>
            <p className="text-xs font-medium text-slate-500">MS Forms QR Üretim Kotası</p>
            <p className="text-lg font-extrabold font-mono tabular-nums text-slate-950 mt-0.5">
              Üretilen QR: {generatedCount.toLocaleString('tr-TR')} / {limitCount.toLocaleString('tr-TR')}
            </p>
          </div>
          <div className="sm:text-right">
            <p className="text-xs font-semibold font-mono tabular-nums text-slate-700">
              Kalan: {remainingCount.toLocaleString('tr-TR')}
            </p>
            <p className="text-xs text-slate-500 mt-0.5">Doluluk %{progressPercent}</p>
          </div>
        </div>
        <div className="h-2.5 w-full bg-slate-200 rounded-full overflow-hidden mt-3">
          <div
            className={`h-full rounded-full transition-all duration-300 ${isLimitReached ? 'bg-rose-600' : 'bg-blue-600'}`}
            style={{ width: `${progressPercent}%` }}
          />
        </div>
        {isLimitReached && (
          <div role="alert" className="mt-3 rounded-lg bg-rose-50 border border-rose-200 px-3 py-2 text-xs font-semibold text-rose-700 flex items-center gap-2">
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span>Limit Doldu: Maksimum QR üretim limitine ulaşıldığı için katılımcılara yeni QR üretimi durduruldu. Devam etmek için limiti artırın.</span>
          </div>
        )}
      </div>

      {!config.msFormsUrl.trim() && (
        <div className="rounded-xl bg-amber-50 border border-amber-200 px-4 py-3 text-xs font-medium text-amber-800 flex items-start gap-2">
          <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-amber-700" />
          <span>MS Forms anket bağlantısı henüz girilmedi. Katılımcılar doğrudan QR üretim bağlantısını kullanabilir; anket yönlendirmesi için formu ekleyin.</span>
        </div>
      )}

      {/* MS Forms URL & Quota Form */}
      <form onSubmit={handleSubmit} className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-end" noValidate>
        <div className="lg:col-span-7">
          <label htmlFor="msforms-url-input" className="block text-xs font-semibold text-slate-700 mb-1.5">
            MS Forms Anket Bağlantısı (Opsiyonel)
          </label>
          <input
            id="msforms-url-input"
            type="url"
            value={urlInput}
            onChange={(e) => setUrlInput(e.target.value)}
            placeholder="https://forms.office.com/r/..."
            className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm text-slate-950 focus:outline-none focus:ring-2 focus:ring-blue-600"
          />
        </div>
        <div className="lg:col-span-3">
          <label htmlFor="msforms-limit-input" className="block text-xs font-semibold text-slate-700 mb-1.5">
            Maksimum QR Limiti (1–500.000)
          </label>
          <input
            id="msforms-limit-input"
            type="number"
            min={1}
            max={500000}
            step={1}
            value={limitInput}
            onChange={(e) => setLimitInput(e.target.value)}
            className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 font-mono text-sm text-slate-950 focus:outline-none focus:ring-2 focus:ring-blue-600"
          />
        </div>
        <div className="lg:col-span-2">
          <button
            type="submit"
            disabled={saving}
            className="w-full px-4 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-sm font-semibold transition-colors cursor-pointer disabled:opacity-60 inline-flex items-center justify-center gap-1.5 whitespace-nowrap"
          >
            <Save className="w-4 h-4" />
            {saving ? 'Kaydediliyor...' : 'Kaydet'}
          </button>
        </div>
      </form>

      {errorMsg && <p role="alert" className="text-xs font-medium text-rose-600">{errorMsg}</p>}

      {/* Ready-to-paste MS Forms Thank-you / Redirect Links */}
      <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-4 space-y-3">
        <div>
          <p className="text-xs font-bold text-slate-900">
            MS Forms &ldquo;Teşekkür mesajını özelleştir&rdquo; / Yönlendirme Bağlantıları
          </p>
          <p className="text-xs text-slate-500 mt-0.5">
            Form ayarlarındaki teşekkür mesajına birincil bağlantıyı yapıştırın. Katılımcı formu gönderdikten sonra bu bağlantıya tıklayıp tek tıkla giriş QR kodunu alır.
          </p>
        </div>
        <div className="space-y-2.5">
          {linkRows.map((item) => (
            <div key={item.key}>
              <p className="text-xs font-semibold text-slate-700 mb-1">{item.label}</p>
              <div className="flex items-center gap-2">
                <code className="flex-1 min-w-0 px-3 py-2 rounded-lg bg-white border border-slate-200 font-mono text-xs text-slate-900 break-all">
                  {item.url}
                </code>
                <button
                  type="button"
                  onClick={() => void handleCopy(item.url, item.key)}
                  className="px-3 py-2 rounded-lg border border-slate-200 bg-white hover:bg-slate-100 text-xs font-semibold text-slate-700 transition-colors cursor-pointer inline-flex items-center gap-1 shrink-0"
                >
                  {copiedKey === item.key ? (
                    <>
                      <Check className="w-3.5 h-3.5 text-emerald-600" />
                      Kopyalandı
                    </>
                  ) : (
                    <>
                      <Copy className="w-3.5 h-3.5 text-slate-500" />
                      Kopyala
                    </>
                  )}
                </button>
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* Downloadable QR Modal */}
      {qrModalUrl && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/65 backdrop-blur-xs p-4"
          role="dialog"
          aria-modal="true"
          aria-label="MS Forms QR Üretim Sayfası Kodu"
        >
          <div className="w-full max-w-sm bg-white border border-slate-200 rounded-2xl overflow-hidden shadow-2xl">
            <div className="bg-slate-950 text-white px-6 py-5 flex items-start justify-between gap-4">
              <div>
                <p className="text-xs text-blue-300 font-medium">MS Forms Tek Tıkla QR Bağlantısı</p>
                <h3 className="text-lg font-bold mt-0.5">{eventTitle}</h3>
              </div>
              <button type="button" onClick={() => setQrModalUrl(null)} aria-label="QR penceresini kapat" className="p-1 rounded-lg text-slate-400 hover:text-white cursor-pointer">
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="p-6 flex flex-col items-center text-center">
              <img src={qrModalUrl} alt="MS Forms katılımcı QR üretim sayfası kodu" className="w-56 h-56 rounded-xl border border-slate-200 p-2 bg-white" />
              <p className="text-xs text-slate-500 mt-4 leading-relaxed">
                Bu QR kodu okutan katılımcılar doğrudan tek tıkla dijital giriş QR kodu üretme ekranına ulaşır.
              </p>
              <div className="w-full flex gap-3 mt-5">
                <a
                  href={qrModalUrl}
                  download={`KapiQR_MSForms_${eventId}.png`}
                  className="flex-1 py-2.5 px-4 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-sm font-semibold transition-colors inline-flex items-center justify-center gap-2"
                >
                  <Download className="w-4 h-4" />
                  PNG İndir
                </a>
                <button
                  type="button"
                  onClick={() => setQrModalUrl(null)}
                  className="py-2.5 px-4 rounded-xl border border-slate-200 text-slate-700 text-sm font-semibold hover:bg-slate-50 transition-colors cursor-pointer"
                >
                  Kapat
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </section>
  );
};
