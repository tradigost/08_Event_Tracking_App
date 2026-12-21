import React, { useState } from 'react';
import {
  Check,
  Copy,
  KeyRound,
  Plus,
  Shield,
  Trash2,
} from 'lucide-react';
import {
  TICKET_CATEGORIES,
  type ScannerCredential,
  type TicketCategory,
} from '../types/event';
import { validateScannerInput } from '../utils/checkInEngine';

interface ScannersPermissionsViewProps {
  scanners: ScannerCredential[];
  onCreateScanner: (data: {
    label: string;
    gateName: string;
    accessCode: string;
    passcode: string;
    canScan: boolean;
    canManualCheckIn: boolean;
    canAllowReEntry: boolean;
    canViewLiveStats: boolean;
    allowedCategories: TicketCategory[];
  }) => Promise<void>;
  onToggleActive: (scanner: ScannerCredential) => Promise<void>;
  onUpdatePermissions: (
    scanner: ScannerCredential,
    patch: Partial<{
      canManualCheckIn: boolean;
      canAllowReEntry: boolean;
      canViewLiveStats: boolean;
    }>
  ) => Promise<void>;
  onDeleteScanner: (scanner: ScannerCredential) => void;
}

function generateAccessCode(): string {
  const num = Math.floor(10 + Math.random() * 89);
  return `KAPI-${num}`;
}

function generatePasscode(): string {
  return String(Math.floor(100000 + Math.random() * 899999));
}

export const ScannersPermissionsView: React.FC<ScannersPermissionsViewProps> = ({
  scanners,
  onCreateScanner,
  onToggleActive,
  onUpdatePermissions,
  onDeleteScanner,
}) => {
  const [label, setLabel] = useState('');
  const [gateName, setGateName] = useState('Ana Giriş');
  const [accessCode, setAccessCode] = useState(() => generateAccessCode());
  const [passcode, setPasscode] = useState(() => generatePasscode());
  const [canScan, setCanScan] = useState(true);
  const [canManualCheckIn, setCanManualCheckIn] = useState(true);
  const [canAllowReEntry, setCanAllowReEntry] = useState(false);
  const [canViewLiveStats, setCanViewLiveStats] = useState(true);
  const [allowedCategories, setAllowedCategories] = useState<TicketCategory[]>([
    ...TICKET_CATEGORIES,
  ]);
  const [formError, setFormError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const [createdBanner, setCreatedBanner] = useState<{
    label: string;
    accessCode: string;
    passcode: string;
  } | null>(null);
  const [copied, setCopied] = useState(false);

  const toggleCategory = (cat: TicketCategory) => {
    setAllowedCategories((prev) =>
      prev.includes(cat) ? prev.filter((c) => c !== cat) : [...prev, cat]
    );
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);
    const cleanCode = accessCode.trim().toUpperCase();
    const cleanPass = passcode.trim();

    const err = validateScannerInput({
      label,
      gateName,
      accessCode: cleanCode,
      passcode: cleanPass,
      allowedCategories,
    });
    if (err) {
      setFormError(err);
      return;
    }
    if (scanners.some((s) => s.accessCode.toUpperCase() === cleanCode)) {
      setFormError('Bu yetki kodu zaten kullanılıyor. Farklı bir kod belirleyin.');
      return;
    }

    setSubmitting(true);
    try {
      await onCreateScanner({
        label: label.trim(),
        gateName: gateName.trim(),
        accessCode: cleanCode,
        passcode: cleanPass,
        canScan,
        canManualCheckIn,
        canAllowReEntry,
        canViewLiveStats,
        allowedCategories,
      });
      setCreatedBanner({
        label: label.trim(),
        accessCode: cleanCode,
        passcode: cleanPass,
      });
      setLabel('');
      setAccessCode(generateAccessCode());
      setPasscode(generatePasscode());
    } catch (e2) {
      setFormError(e2 instanceof Error ? e2.message : 'Görevli oluşturulamadı.');
    } finally {
      setSubmitting(false);
    }
  };

  const copyCredentials = async () => {
    if (!createdBanner) return;
    const text = `KapıQR Görevli Girişi (${createdBanner.label})\nYetki Kodu: ${createdBanner.accessCode}\nÖzel Şifre: ${createdBanner.passcode}`;
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // Clipboard blocked in some sandboxes
    }
  };

  return (
    <div className="space-y-6">
      {/* One-time reveal banner right after creating credentials */}
      {createdBanner && (
        <div
          role="status"
          className="rounded-2xl bg-emerald-50 border border-emerald-200 p-5 flex flex-col md:flex-row md:items-center justify-between gap-4"
        >
          <div>
            <p className="text-sm font-bold text-emerald-900">
              Görevli yetki kodu hazır: {createdBanner.label}
            </p>
            <p className="text-xs text-emerald-800 mt-1">
              Görevli e-posta adresine gerek olmadan giriş ekranından &ldquo;QR Okuyucu (Kod)&rdquo; sekmesiyle bağlanabilir. Güvenlik nedeniyle şifre yalnızca şimdi gösterilir.
            </p>
            <div className="flex flex-wrap items-center gap-4 mt-3 font-mono text-sm">
              <span className="bg-white border border-emerald-200 px-3 py-1.5 rounded-lg text-slate-950 font-bold">
                Kod: {createdBanner.accessCode}
              </span>
              <span className="bg-white border border-emerald-200 px-3 py-1.5 rounded-lg text-slate-950 font-bold">
                Şifre: {createdBanner.passcode}
              </span>
            </div>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => void copyCredentials()}
              className="px-4 py-2 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-semibold transition-colors cursor-pointer inline-flex items-center gap-1.5 whitespace-nowrap"
            >
              {copied ? <Check className="w-4 h-4" /> : <Copy className="w-4 h-4" />}
              {copied ? 'Kopyalandı' : 'Bilgileri Kopyala'}
            </button>
            <button
              type="button"
              onClick={() => setCreatedBanner(null)}
              className="px-3 py-2 rounded-xl text-xs font-semibold text-emerald-800 hover:bg-emerald-100 cursor-pointer"
            >
              Tamam
            </button>
          </div>
        </div>
      )}

      {/* Create New Scanner Code & Permissions */}
      <section className="bg-white border border-slate-200 rounded-2xl p-6">
        <div className="flex items-center gap-2.5 mb-1">
          <KeyRound className="w-5 h-5 text-blue-600" />
          <h2 className="text-lg font-bold text-slate-950">
            Yeni QR Okuyucu / Kapı Görevlisi Tanımla
          </h2>
        </div>
        <p className="text-xs text-slate-500 mb-6">
          Görevliler mail adresi kullanmadan yalnızca burada ürettiğiniz yetki kodu ve şifre ile QR okuma ekranına giriş yapar.
        </p>

        <form onSubmit={handleSubmit} className="space-y-6" noValidate>
          <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
            <div>
              <label htmlFor="scanner-label" className="block text-xs font-semibold text-slate-700 mb-1.5">
                Görevli Adı / Ekip
              </label>
              <input
                id="scanner-label"
                type="text"
                value={label}
                onChange={(e) => setLabel(e.target.value)}
                placeholder="Örn: Elif Kaya — VIP Ekip"
                className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm text-slate-950 focus:outline-none focus:ring-2 focus:ring-blue-600"
              />
            </div>

            <div>
              <label htmlFor="scanner-gate" className="block text-xs font-semibold text-slate-700 mb-1.5">
                Atanan Kapı
              </label>
              <input
                id="scanner-gate"
                type="text"
                value={gateName}
                onChange={(e) => setGateName(e.target.value)}
                placeholder="Örn: VIP Kapısı"
                className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm text-slate-950 focus:outline-none focus:ring-2 focus:ring-blue-600"
              />
            </div>

            <div>
              <label htmlFor="scanner-code-input" className="block text-xs font-semibold text-slate-700 mb-1.5">
                Yetki Kodu
              </label>
              <input
                id="scanner-code-input"
                type="text"
                value={accessCode}
                onChange={(e) => setAccessCode(e.target.value.toUpperCase())}
                className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 font-mono text-sm uppercase text-slate-950 focus:outline-none focus:ring-2 focus:ring-blue-600"
              />
            </div>

            <div>
              <label htmlFor="scanner-pass-input" className="block text-xs font-semibold text-slate-700 mb-1.5">
                Özel Şifre (Min. 4 Karakter)
              </label>
              <input
                id="scanner-pass-input"
                type="text"
                value={passcode}
                onChange={(e) => setPasscode(e.target.value)}
                className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 font-mono text-sm text-slate-950 focus:outline-none focus:ring-2 focus:ring-blue-600"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 pt-4 border-t border-slate-100">
            {/* Allowed Categories */}
            <div>
              <p className="text-xs font-bold text-slate-800 mb-2.5">
                Okuyabileceği Bilet Kategorileri
              </p>
              <div className="flex flex-wrap gap-2">
                {TICKET_CATEGORIES.map((cat) => {
                  const selected = allowedCategories.includes(cat);
                  return (
                    <button
                      key={cat}
                      type="button"
                      onClick={() => toggleCategory(cat)}
                      className={`px-3.5 py-2 rounded-xl text-xs font-semibold border transition-colors cursor-pointer ${
                        selected
                          ? 'bg-blue-600 text-white border-blue-600'
                          : 'bg-white text-slate-600 border-slate-200 hover:border-slate-300'
                      }`}
                    >
                      {cat}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Granular Permission Toggles */}
            <div>
              <p className="text-xs font-bold text-slate-800 mb-2.5">
                Özel Yetki Seçenekleri
              </p>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-xs">
                <label className="flex items-center gap-2.5 p-2.5 rounded-xl border border-slate-200 cursor-pointer hover:bg-slate-50">
                  <input
                    type="checkbox"
                    checked={canScan}
                    onChange={(e) => setCanScan(e.target.checked)}
                    className="w-4 h-4 accent-blue-600"
                  />
                  <span className="font-medium text-slate-800">QR Bilet Okutma</span>
                </label>

                <label className="flex items-center gap-2.5 p-2.5 rounded-xl border border-slate-200 cursor-pointer hover:bg-slate-50">
                  <input
                    type="checkbox"
                    checked={canManualCheckIn}
                    onChange={(e) => setCanManualCheckIn(e.target.checked)}
                    className="w-4 h-4 accent-blue-600"
                  />
                  <span className="font-medium text-slate-800">Manuel Kod Girişi</span>
                </label>

                <label className="flex items-center gap-2.5 p-2.5 rounded-xl border border-slate-200 cursor-pointer hover:bg-slate-50">
                  <input
                    type="checkbox"
                    checked={canAllowReEntry}
                    onChange={(e) => setCanAllowReEntry(e.target.checked)}
                    className="w-4 h-4 accent-blue-600"
                  />
                  <span className="font-medium text-slate-800">Tekrar Giriş Onayı</span>
                </label>

                <label className="flex items-center gap-2.5 p-2.5 rounded-xl border border-slate-200 cursor-pointer hover:bg-slate-50">
                  <input
                    type="checkbox"
                    checked={canViewLiveStats}
                    onChange={(e) => setCanViewLiveStats(e.target.checked)}
                    className="w-4 h-4 accent-blue-600"
                  />
                  <span className="font-medium text-slate-800">Canlı Kapı İstatistikleri</span>
                </label>
              </div>
            </div>
          </div>

          {formError && (
            <p role="alert" className="text-xs font-medium text-rose-600">
              {formError}
            </p>
          )}

          <div className="flex justify-end">
            <button
              type="submit"
              disabled={submitting}
              className="px-5 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-sm font-semibold transition-colors cursor-pointer disabled:opacity-60 inline-flex items-center gap-2"
            >
              <Plus className="w-4 h-4" />
              {submitting ? 'Kaydediliyor...' : 'Görevli Yetki Kodu Oluştur'}
            </button>
          </div>
        </form>
      </section>

      {/* Active Scanners List */}
      <section className="bg-white border border-slate-200 rounded-2xl overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-100 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Shield className="w-4 h-4 text-slate-600" />
            <h3 className="text-base font-bold text-slate-950">
              Tanımlı Kapı Görevlileri ({scanners.length})
            </h3>
          </div>
          <span className="text-xs text-slate-500">
            Şifreler sunucuda scrypt ile şifrelenerek saklanır
          </span>
        </div>

        {scanners.length === 0 ? (
          <div className="px-6 py-12 text-center text-sm text-slate-500">
            Henüz görevli tanımlanmadı. Yukarıdaki formdan ilk kapı görevlisi kodunu oluşturun.
          </div>
        ) : (
          <div className="divide-y divide-slate-100">
            {scanners.map((sc) => (
              <div
                key={sc.id}
                className="px-6 py-4 flex flex-col lg:flex-row lg:items-center justify-between gap-4 hover:bg-slate-50/60 transition-colors"
              >
                <div className="space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-bold text-slate-950 text-sm">{sc.label}</span>
                    <span aria-hidden="true" className="text-slate-300">
                      ·
                    </span>
                    <span className="font-mono font-bold text-xs text-blue-700">
                      {sc.accessCode}
                    </span>
                    <span aria-hidden="true" className="text-slate-300">
                      ·
                    </span>
                    <span className="text-xs text-slate-600">{sc.gateName}</span>
                    <span aria-hidden="true" className="text-slate-300">
                      ·
                    </span>
                    <span
                      className={`text-xs font-bold ${
                        sc.active ? 'text-emerald-700' : 'text-rose-600'
                      }`}
                    >
                      {sc.active ? 'Aktif' : 'Devre Dışı'}
                    </span>
                  </div>
                  <p className="text-xs text-slate-500">
                    Kategoriler: <strong className="text-slate-700">{sc.allowedCategories.join(', ')}</strong>
                    {' · '}
                    Okuma Sayısı: <span className="font-mono tabular-nums">{sc.scanCount}</span>
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() =>
                      void onUpdatePermissions(sc, {
                        canManualCheckIn: !sc.canManualCheckIn,
                      })
                    }
                    className={`px-3 py-1.5 rounded-lg text-xs font-semibold border transition-colors cursor-pointer whitespace-nowrap ${
                      sc.canManualCheckIn
                        ? 'bg-slate-900 text-white border-slate-900'
                        : 'bg-white text-slate-500 border-slate-200'
                    }`}
                  >
                    Manuel: {sc.canManualCheckIn ? 'Açık' : 'Kapalı'}
                  </button>

                  <button
                    type="button"
                    onClick={() =>
                      void onUpdatePermissions(sc, {
                        canAllowReEntry: !sc.canAllowReEntry,
                      })
                    }
                    className={`px-3 py-1.5 rounded-lg text-xs font-semibold border transition-colors cursor-pointer whitespace-nowrap ${
                      sc.canAllowReEntry
                        ? 'bg-blue-600 text-white border-blue-600'
                        : 'bg-white text-slate-500 border-slate-200'
                    }`}
                  >
                    Tekrar Giriş: {sc.canAllowReEntry ? 'Açık' : 'Kapalı'}
                  </button>

                  <button
                    type="button"
                    onClick={() => void onToggleActive(sc)}
                    className={`px-3 py-1.5 rounded-lg text-xs font-semibold border transition-colors cursor-pointer whitespace-nowrap ${
                      sc.active
                        ? 'border-amber-200 bg-amber-50 text-amber-800 hover:bg-amber-100'
                        : 'border-emerald-200 bg-emerald-50 text-emerald-800 hover:bg-emerald-100'
                    }`}
                  >
                    {sc.active ? 'Durdur' : 'Aktifleştir'}
                  </button>

                  <button
                    type="button"
                    onClick={() => onDeleteScanner(sc)}
                    aria-label={`${sc.label} görevlisini sil`}
                    className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 transition-colors cursor-pointer"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
};
