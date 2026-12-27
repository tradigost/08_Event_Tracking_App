import React, { useMemo, useState, useEffect } from 'react';
import QRCode from 'qrcode';
import {
  Check,
  Copy,
  Download,
  ExternalLink,
  FileSpreadsheet,
  Infinity as InfinityIcon,
  Link2,
  Lock,
  Plus,
  QrCode,
  Search,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import {
  TICKET_CATEGORIES,
  type EventRecord,
  type EventTicketingConfig,
  type MasterQrSourceType,
  type MasterQrState,
  type TicketCategory,
  type TicketRecord,
} from '../types/event';
import { formatShortTimeTr, validateTicketInput } from '../utils/checkInEngine';
import { getEventTicketingConfig } from '../utils/ticketingMethods';
import { BulkTicketImportModal } from './BulkTicketImportModal';
import { MasterQrPanel, type MasterQrConfirmRequest } from './MasterQrPanel';
import { MsFormsQrPanel } from './MsFormsQrPanel';
import { TicketingMethodsPanel } from './TicketingMethodsPanel';
import { DEFAULT_TICKET_UI_PAGE_SIZE, paginateItems } from '../utils/ticketPagination';

interface TicketsManagerViewProps {
  event: EventRecord;
  tickets: TicketRecord[];
  masterQr: MasterQrState | null;
  onSaveMasterQr: (params: {
    code: string;
    sourceType: MasterQrSourceType;
    imageName: string;
  }) => Promise<void>;
  onClearMasterQr: () => Promise<void>;
  onUpdateTicketingSettings: (settings: Partial<EventTicketingConfig>) => Promise<void>;
  onRequestConfirm: (request: MasterQrConfirmRequest) => void;
  onCreateTicket: (data: {
    holderName: string;
    code: string;
    category: TicketCategory;
    gate: string;
  }) => Promise<void>;
  onBulkImportTickets: (
    rows: Array<{
      code: string;
      holderName: string;
      category: TicketCategory;
      gate: string;
    }>
  ) => Promise<void>;
  onUpdateRegistrationSettings: (settings: {
    selfRegistrationEnabled: boolean;
    allowedRegistrationCategories: TicketCategory[];
  }) => Promise<void>;
  onSeedStarterTickets: () => Promise<void>;
  onToggleRevoke: (ticket: TicketRecord) => Promise<void>;
  onDeleteTicket: (ticket: TicketRecord) => void;
  hasMoreTickets?: boolean;
  onLoadMoreTickets?: () => void;
}

const STATUS_LABEL: Record<TicketRecord['status'], { text: string; color: string }> = {
  valid: { text: 'Bekliyor', color: 'text-slate-600' },
  checked_in: { text: 'Giriş Yaptı', color: 'text-emerald-700' },
  revoked: { text: 'İptal', color: 'text-rose-700' },
};

function makeRandomTicketCode(category: TicketCategory): string {
  const prefix =
    category === 'VIP'
      ? 'VIP'
      : category === 'Sahne Önü'
        ? 'SHN'
        : category === 'Basın / Ekip'
          ? 'BSN'
          : 'GEN';
  const num = Math.floor(1000 + Math.random() * 9000);
  return `KAPI-${prefix}-${num}`;
}

export const TicketsManagerView: React.FC<TicketsManagerViewProps> = ({
  event,
  tickets,
  masterQr,
  onSaveMasterQr,
  onClearMasterQr,
  onUpdateTicketingSettings,
  onRequestConfirm,
  onCreateTicket,
  onBulkImportTickets,
  onUpdateRegistrationSettings,
  onSeedStarterTickets,
  onToggleRevoke,
  onDeleteTicket,
  hasMoreTickets,
  onLoadMoreTickets,
}) => {
  const [holderName, setHolderName] = useState('');
  const [category, setCategory] = useState<TicketCategory>('Genel Giriş');
  const [gate, setGate] = useState('Ana Giriş');
  const [code, setCode] = useState(() => makeRandomTicketCode('Genel Giriş'));
  const [formError, setFormError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [seeding, setSeeding] = useState(false);

  const [bulkImportOpen, setBulkImportOpen] = useState(false);
  const [savingRegSettings, setSavingRegSettings] = useState(false);
  const [copiedRegLink, setCopiedRegLink] = useState(false);
  const [regQrDataUrl, setRegQrDataUrl] = useState<string | null>(null);

  const [searchTerm, setSearchTerm] = useState('');
  const [categoryFilter, setCategoryFilter] = useState<string>('ALL');
  const [statusFilter, setStatusFilter] = useState<string>('ALL');
  const [currentPage, setCurrentPage] = useState(1);

  const [qrModalTicket, setQrModalTicket] = useState<TicketRecord | null>(null);
  const [qrDataUrl, setQrDataUrl] = useState<string>('');

  const ticketingConfig = useMemo(() => getEventTicketingConfig(event), [event]);
  const selfRegEnabled = Boolean(event.selfRegistrationEnabled);
  const allowedRegCategories: TicketCategory[] =
    event.allowedRegistrationCategories && event.allowedRegistrationCategories.length > 0
      ? event.allowedRegistrationCategories
      : ['Genel Giriş'];

  const registrationUrl =
    typeof window !== 'undefined'
      ? `${window.location.origin}/?register=${encodeURIComponent(event.id)}`
      : `/?register=${encodeURIComponent(event.id)}`;

  const existingCodes = useMemo(() => tickets.map((t) => t.code), [tickets]);

  const filteredTickets = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    return tickets.filter((t) => {
      if (categoryFilter !== 'ALL' && t.category !== categoryFilter) return false;
      if (statusFilter !== 'ALL' && t.status !== statusFilter) return false;
      if (
        q &&
        !t.holderName.toLowerCase().includes(q) &&
        !t.code.toLowerCase().includes(q) &&
        !t.gate.toLowerCase().includes(q)
      ) {
        return false;
      }
      return true;
    });
  }, [tickets, searchTerm, categoryFilter, statusFilter]);

  useEffect(() => {
    // Reset to first page when filters change
    setCurrentPage(1);
  }, [searchTerm, categoryFilter, statusFilter]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);
    const normalizedCode = code.trim().toUpperCase();
    const validationErr = validateTicketInput({
      holderName,
      code: normalizedCode,
      gate,
      category,
    });
    if (validationErr) {
      setFormError(validationErr);
      return;
    }
    if (tickets.some((t) => t.code.toUpperCase() === normalizedCode)) {
      setFormError('Bu bilet kodu etkinlikte zaten kayıtlı.');
      return;
    }

    setSubmitting(true);
    try {
      await onCreateTicket({
        holderName: holderName.trim(),
        code: normalizedCode,
        category,
        gate: gate.trim(),
      });
      setHolderName('');
      setCode(makeRandomTicketCode(category));
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Bilet oluşturulamadı.');
    } finally {
      setSubmitting(false);
    }
  };

  const paginatedTickets = useMemo(() => paginateItems(filteredTickets, currentPage, DEFAULT_TICKET_UI_PAGE_SIZE), [filteredTickets, currentPage]);

  const openQrModal = async (ticket: TicketRecord) => {
    setQrModalTicket(ticket);
    const payload = `KAPIQR:${event.id}:${ticket.code}`;
    const url = await QRCode.toDataURL(payload, {
      width: 320,
      margin: 2,
      color: { dark: '#0F172A', light: '#FFFFFF' },
    });
    setQrDataUrl(url);
  };

  const handleOpenRegistrationQr = async () => {
    const url = await QRCode.toDataURL(registrationUrl, {
      width: 320,
      margin: 2,
      color: { dark: '#0F172A', light: '#FFFFFF' },
    });
    setRegQrDataUrl(url);
  };

  const handleCopyRegistrationLink = async () => {
    try {
      await navigator.clipboard.writeText(registrationUrl);
      setCopiedRegLink(true);
      window.setTimeout(() => setCopiedRegLink(false), 2500);
    } catch {
      // Clipboard fallback ignored
    }
  };

  const handleToggleSelfRegistration = async () => {
    setSavingRegSettings(true);
    try {
      await onUpdateRegistrationSettings({
        selfRegistrationEnabled: !selfRegEnabled,
        allowedRegistrationCategories: allowedRegCategories,
      });
    } finally {
      setSavingRegSettings(false);
    }
  };

  const handleToggleAllowedCategory = async (cat: TicketCategory) => {
    const exists = allowedRegCategories.includes(cat);
    if (exists && allowedRegCategories.length === 1) return;
    const next = exists
      ? allowedRegCategories.filter((c) => c !== cat)
      : [...allowedRegCategories, cat];
    setSavingRegSettings(true);
    try {
      await onUpdateRegistrationSettings({
        selfRegistrationEnabled: selfRegEnabled,
        allowedRegistrationCategories: next,
      });
    } finally {
      setSavingRegSettings(false);
    }
  };

  const handleSeedClick = async () => {
    setSeeding(true);
    try {
      await onSeedStarterTickets();
    } finally {
      setSeeding(false);
    }
  };

  return (
    <div className="space-y-6">
      <TicketingMethodsPanel
        eventId={event.id}
        config={ticketingConfig}
        onUpdateTicketingSettings={onUpdateTicketingSettings}
      />

      {ticketingConfig.msFormsQrEnabled && (
        <MsFormsQrPanel
          eventId={event.id}
          eventTitle={event.title}
          config={ticketingConfig}
          onSaveSettings={onUpdateTicketingSettings}
        />
      )}

      {ticketingConfig.masterQrEnabled ? (
        <MasterQrPanel
          key={event.id}
          eventId={event.id}
          masterQr={masterQr}
          onSaveMasterQr={onSaveMasterQr}
          onClearMasterQr={onClearMasterQr}
          onRequestConfirm={onRequestConfirm}
        />
      ) : (
        <section className="bg-white border border-slate-200 rounded-2xl p-6">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex items-start gap-3">
              <div className="w-9 h-9 rounded-xl bg-slate-100 text-slate-500 flex items-center justify-center shrink-0">
                <InfinityIcon className="w-4 h-4" />
              </div>
              <div>
                <div className="flex items-center gap-2">
                  <h2 className="text-base font-bold text-slate-950">
                    Etkinlik Master QR (Sınırsız Geçiş)
                  </h2>
                  <span className="inline-flex items-center gap-1 text-xs font-semibold text-slate-500">
                    <Lock className="w-3.5 h-3.5" />
                    Devre dışı
                  </span>
                </div>
                <p className="text-xs text-slate-500 mt-1">
                  Master QR yöntemi bu etkinlik için kapalıdır. Kapılarda sınırsız geçiş için yukarıdaki Biletlendirme Yöntemleri bölümünden yeniden açabilirsiniz.
                </p>
              </div>
            </div>
          </div>
        </section>
      )}

      {/* Public Guest Self-Registration Share Card */}
      <section className="bg-white border border-slate-200 rounded-2xl p-6">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 pb-4 border-b border-slate-100">
          <div>
            <div className="flex items-center gap-2">
              <Link2 className="w-4 h-4 text-blue-600" />
              <h2 className="text-base font-bold text-slate-950">
                Misafir Kendi Kayıt Sayfası &amp; Anında QR Bilet
              </h2>
            </div>
            <p className="text-xs text-slate-500 mt-0.5">
              Bağlantıyı paylaştığınız katılımcılar ad-soyad ve kategori seçerek anında kendi dijital QR biletlerini oluşturur.
            </p>
          </div>

          <button
            type="button"
            disabled={savingRegSettings}
            onClick={() => void handleToggleSelfRegistration()}
            className={`px-4 py-2 rounded-xl text-xs font-semibold border transition-colors cursor-pointer whitespace-nowrap ${
              selfRegEnabled
                ? 'bg-emerald-600 text-white border-emerald-600 hover:bg-emerald-700'
                : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-50'
            }`}
          >
            {savingRegSettings
              ? 'Kaydediliyor...'
              : selfRegEnabled
                ? 'Misafir Kaydı: Açık'
                : 'Misafir Kaydı: Kapalı'}
          </button>
        </div>

        <div className="mt-4 grid grid-cols-1 lg:grid-cols-12 gap-4 items-center">
          <div className="lg:col-span-7 space-y-2.5">
            <p className="text-xs font-semibold text-slate-700">
              Misafirlerin Kayıt Olabileceği Kategoriler
            </p>
            <div className="flex flex-wrap gap-2">
              {TICKET_CATEGORIES.map((cat) => {
                const selected = allowedRegCategories.includes(cat);
                return (
                  <button
                    key={cat}
                    type="button"
                    disabled={savingRegSettings}
                    onClick={() => void handleToggleAllowedCategory(cat)}
                    className={`px-3 py-1.5 rounded-lg text-xs font-semibold border transition-colors cursor-pointer ${
                      selected
                        ? 'bg-blue-50 border-blue-300 text-blue-800'
                        : 'bg-white border-slate-200 text-slate-500 hover:text-slate-800'
                    }`}
                  >
                    {selected ? '✓ ' : ''}
                    {cat}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="lg:col-span-5 flex flex-wrap items-center lg:justify-end gap-2">
            <button
              type="button"
              onClick={() => void handleCopyRegistrationLink()}
              className="px-3.5 py-2 rounded-xl border border-slate-200 bg-slate-50 hover:bg-slate-100 text-slate-800 text-xs font-semibold transition-colors cursor-pointer inline-flex items-center gap-1.5 whitespace-nowrap"
            >
              {copiedRegLink ? (
                <>
                  <Check className="w-3.5 h-3.5 text-emerald-600" />
                  Link Kopyalandı
                </>
              ) : (
                <>
                  <Copy className="w-3.5 h-3.5 text-slate-500" />
                  Kayıt Linkini Kopyala
                </>
              )}
            </button>
            <button
              type="button"
              onClick={() => void handleOpenRegistrationQr()}
              className="px-3.5 py-2 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-800 text-xs font-semibold transition-colors cursor-pointer inline-flex items-center gap-1.5 whitespace-nowrap"
            >
              <QrCode className="w-3.5 h-3.5 text-blue-600" />
              Kayıt QR Kodu
            </button>
            <a
              href={registrationUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="px-3.5 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold transition-colors inline-flex items-center gap-1.5 whitespace-nowrap"
            >
              Önizle
              <ExternalLink className="w-3.5 h-3.5" />
            </a>
          </div>
        </div>
      </section>

      {/* Add New Ticket Form + Bulk Excel/CSV Trigger */}
      <section className="bg-white border border-slate-200 rounded-2xl p-6">
        <div className="flex flex-wrap items-center justify-between gap-3 mb-5">
          <div>
            <h2 className="text-lg font-bold text-slate-950">Yeni QR Bilet Oluştur</h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Tek tek bilet ekleyebilir veya Excel/CSV dosyasından yüzlerce katılımcıyı toplu aktarabilirsiniz.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={!ticketingConfig.bulkImportEnabled}
              onClick={() => {
                if (ticketingConfig.bulkImportEnabled) {
                  setBulkImportOpen(true);
                }
              }}
              className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold transition-colors cursor-pointer disabled:bg-slate-200 disabled:text-slate-500 disabled:cursor-not-allowed inline-flex items-center gap-1.5 whitespace-nowrap"
            >
              <FileSpreadsheet className="w-3.5 h-3.5" />
              Excel / CSV İçe Aktar
            </button>
            {tickets.length === 0 && (
              <button
                type="button"
                onClick={() => void handleSeedClick()}
                disabled={seeding}
                className="px-4 py-2 rounded-xl bg-indigo-50 hover:bg-indigo-100 text-indigo-700 text-xs font-semibold transition-colors cursor-pointer inline-flex items-center gap-1.5 whitespace-nowrap"
              >
                <Sparkles className="w-3.5 h-3.5" />
                {seeding ? 'Oluşturuluyor...' : '8 Örnek Bilet Oluştur'}
              </button>
            )}
          </div>
        </div>

        {!ticketingConfig.bulkImportEnabled && (
          <p className="mb-4 text-xs font-medium text-amber-800 bg-amber-50 border border-amber-200 rounded-xl px-3.5 py-2.5">
            Harici QR Listesi (Excel / CSV Toplu Yükleme) yöntemi bu etkinlik için kapalıdır. Toplu yükleme yapmak için yukarıdaki Biletlendirme Yöntemleri bölümünden açın.
          </p>
        )}

        <form onSubmit={handleSubmit} className="grid grid-cols-1 md:grid-cols-12 gap-4" noValidate>
          <div className="md:col-span-3">
            <label htmlFor="ticket-holder" className="block text-xs font-semibold text-slate-700 mb-1.5">
              Katılımcı Adı Soyadı
            </label>
            <input
              id="ticket-holder"
              type="text"
              value={holderName}
              onChange={(e) => setHolderName(e.target.value)}
              placeholder="Örn: Selin Demirtaş"
              className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm text-slate-950 focus:outline-none focus:ring-2 focus:ring-blue-600"
            />
          </div>

          <div className="md:col-span-3">
            <label htmlFor="ticket-category" className="block text-xs font-semibold text-slate-700 mb-1.5">
              Bilet Kategorisi
            </label>
            <select
              id="ticket-category"
              value={category}
              onChange={(e) => {
                const nextCat = e.target.value as TicketCategory;
                setCategory(nextCat);
                setCode(makeRandomTicketCode(nextCat));
              }}
              className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm text-slate-950 bg-white focus:outline-none focus:ring-2 focus:ring-blue-600"
            >
              {TICKET_CATEGORIES.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
          </div>

          <div className="md:col-span-2">
            <label htmlFor="ticket-gate" className="block text-xs font-semibold text-slate-700 mb-1.5">
              Giriş Kapısı
            </label>
            <input
              id="ticket-gate"
              type="text"
              value={gate}
              onChange={(e) => setGate(e.target.value)}
              placeholder="Ana Giriş"
              className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm text-slate-950 focus:outline-none focus:ring-2 focus:ring-blue-600"
            />
          </div>

          <div className="md:col-span-2">
            <label htmlFor="ticket-code" className="block text-xs font-semibold text-slate-700 mb-1.5">
              Bilet Kodu
            </label>
            <input
              id="ticket-code"
              type="text"
              value={code}
              onChange={(e) => setCode(e.target.value.toUpperCase())}
              className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 font-mono text-sm uppercase text-slate-950 focus:outline-none focus:ring-2 focus:ring-blue-600"
            />
          </div>

          <div className="md:col-span-2 flex items-end">
            <button
              type="submit"
              disabled={submitting}
              className="w-full py-2.5 px-4 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-sm font-semibold transition-colors cursor-pointer disabled:opacity-60 inline-flex items-center justify-center gap-1.5 whitespace-nowrap"
            >
              <Plus className="w-4 h-4" />
              {submitting ? 'Ekleniyor...' : 'Bilet Ekle'}
            </button>
          </div>
        </form>

        {formError && (
          <p role="alert" className="mt-3 text-xs font-medium text-rose-600">
            {formError}
          </p>
        )}
      </section>

      {/* Tickets Table & Filter Bar */}
      <section className="bg-white border border-slate-200 rounded-2xl overflow-hidden">
        <div className="p-5 border-b border-slate-100 flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div className="relative flex-1 max-w-md">
            <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
            <input
              type="search"
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              aria-label="Bilet veya katılımcı ara"
              placeholder="Katılımcı adı, bilet kodu veya kapı ara..."
              className="w-full pl-10 pr-4 py-2 rounded-xl border border-slate-200 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600"
            />
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <select
              aria-label="Kategori filtresi"
              value={categoryFilter}
              onChange={(e) => setCategoryFilter(e.target.value)}
              className="px-3 py-2 rounded-xl border border-slate-200 text-xs font-medium text-slate-700 bg-white"
            >
              <option value="ALL">Tüm Kategoriler</option>
              {TICKET_CATEGORIES.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>

            <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-xl">
              {[
                { key: 'ALL', label: 'Tümü' },
                { key: 'valid', label: 'Bekliyor' },
                { key: 'checked_in', label: 'Giriş Yaptı' },
                { key: 'revoked', label: 'İptal' },
              ].map((tab) => (
                <button
                  key={tab.key}
                  type="button"
                  onClick={() => setStatusFilter(tab.key)}
                  className={`px-3 py-1 rounded-lg text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                    statusFilter === tab.key
                      ? 'bg-white text-slate-950 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>
          </div>
        </div>

        {paginatedTickets.items.length === 0 ? (
          <div className="px-6 py-12 text-center text-sm text-slate-500">
            {tickets.length === 0
              ? 'Bu etkinlikte henüz bilet tanımlanmamış. Yukarıdan yeni bilet ekleyebilir, Excel/CSV yükleyebilir veya misafir kayıt linkini açabilirsiniz.'
              : 'Filtrelerle eşleşen bilet bulunamadı.'}
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-100 text-xs font-semibold text-slate-500 bg-slate-50/70">
                  <th className="py-3 px-6">Bilet Kodu</th>
                  <th className="py-3 px-4">Katılımcı</th>
                  <th className="py-3 px-4">Kategori · Kapı</th>
                  <th className="py-3 px-4">Durum</th>
                  <th className="py-3 px-4">Son Giriş</th>
                  <th className="py-3 px-6 text-right">İşlemler</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-sm">
                {paginatedTickets.items.map((t) => (
                  <tr key={t.id} className="hover:bg-slate-50/60 transition-colors">
                    <td className="py-3 px-6 font-mono font-semibold text-xs text-slate-900 whitespace-nowrap">
                      {t.code}
                    </td>
                    <td className="py-3 px-4 font-semibold text-slate-900">
                      {t.holderName}
                    </td>
                    <td className="py-3 px-4 text-xs text-slate-600 whitespace-nowrap">
                      <span className="font-semibold text-slate-800">{t.category}</span>
                      <span aria-hidden="true"> · </span>
                      <span>{t.gate}</span>
                    </td>
                    <td className="py-3 px-4 whitespace-nowrap">
                      <span className={`text-xs font-bold ${STATUS_LABEL[t.status].color}`}>
                        {STATUS_LABEL[t.status].text}
                      </span>
                      {t.checkInCount > 0 && (
                        <span className="text-xs font-mono text-slate-400 ml-1.5">
                          ({t.checkInCount}x)
                        </span>
                      )}
                    </td>
                    <td className="py-3 px-4 text-xs font-mono tabular-nums text-slate-500 whitespace-nowrap">
                      {t.lastCheckedInAt ? formatShortTimeTr(t.lastCheckedInAt) : '—'}
                    </td>
                    <td className="py-3 px-6 text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => void openQrModal(t)}
                          className="px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-800 transition-colors cursor-pointer inline-flex items-center gap-1"
                        >
                          <QrCode className="w-3.5 h-3.5 text-blue-600" />
                          QR Kartı
                        </button>
                        {t.status !== 'revoked' && (
                          <button
                            type="button"
                            onClick={() => void onToggleRevoke(t)}
                            className="px-2.5 py-1.5 rounded-lg text-xs font-medium text-amber-700 hover:bg-amber-50 transition-colors cursor-pointer"
                          >
                            İptal Et
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => onDeleteTicket(t)}
                          aria-label={`${t.holderName} biletini sil`}
                          className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 transition-colors cursor-pointer"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>

            {/* Pagination Controls */}
            {paginatedTickets.totalItems > 0 && (
              <div className="p-4 border-t border-slate-100 flex flex-col sm:flex-row items-center justify-between gap-3">
                <p className="text-sm text-slate-600">
                  Toplam {paginatedTickets.totalItems} bilet ({paginatedTickets.startIndex}–{paginatedTickets.endIndex} gösteriliyor)
                </p>
                
                {paginatedTickets.totalPages > 1 && (
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      disabled={paginatedTickets.page <= 1}
                      onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
                      className="px-3 py-1.5 rounded-lg border border-slate-200 bg-white text-sm font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50 disabled:cursor-not-allowed"
                    >
                      Önceki
                    </button>
                    
                    <span className="text-sm font-medium text-slate-700">
                      Sayfa {paginatedTickets.page} / {paginatedTickets.totalPages}
                    </span>
                    
                    <button
                      type="button"
                      disabled={paginatedTickets.page >= paginatedTickets.totalPages}
                      onClick={() => setCurrentPage((p) => Math.min(paginatedTickets.totalPages, p + 1))}
                      className="px-3 py-1.5 rounded-lg border border-slate-200 bg-white text-sm font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50 disabled:cursor-not-allowed"
                    >
                      Sonraki
                    </button>
                  </div>
                )}
                
                {hasMoreTickets && onLoadMoreTickets && (
                  <button
                    type="button"
                    onClick={() => void onLoadMoreTickets()}
                    className="px-4 py-2 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-sm font-semibold transition-colors cursor-pointer inline-flex items-center gap-1.5"
                  >
                    Daha fazla bilet yükle (+500)
                  </button>
                )}
              </div>
            )}
          </div>
        )}
      </section>

      {/* Bulk Excel/CSV Ticket Import Modal */}
      <BulkTicketImportModal
        open={bulkImportOpen}
        existingTicketCodes={existingCodes}
        onClose={() => setBulkImportOpen(false)}
        onImportTickets={onBulkImportTickets}
      />

      {/* Scannable QR Ticket Modal */}
      {qrModalTicket && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/65 backdrop-blur-xs p-4"
          role="dialog"
          aria-modal="true"
          aria-label="QR Bilet Kartı"
        >
          <div className="w-full max-w-sm bg-white border border-slate-200 rounded-2xl overflow-hidden shadow-2xl">
            <div className="bg-slate-950 text-white px-6 py-5 flex items-start justify-between gap-4">
              <div>
                <p className="text-xs text-blue-300 font-medium">{event.title}</p>
                <h3 className="text-lg font-bold mt-0.5">{qrModalTicket.holderName}</h3>
                <p className="text-xs text-slate-300 mt-1">
                  {qrModalTicket.category} · {qrModalTicket.gate}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setQrModalTicket(null)}
                aria-label="QR penceresini kapat"
                className="p-1 rounded-lg text-slate-400 hover:text-white cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="p-6 flex flex-col items-center text-center">
              {qrDataUrl && (
                <img
                  src={qrDataUrl}
                  alt={`${qrModalTicket.code} QR kodu`}
                  className="w-56 h-56 rounded-xl border border-slate-200 p-2 bg-white"
                />
              )}
              <p className="font-mono font-bold text-base tracking-wider text-slate-950 mt-4">
                {qrModalTicket.code}
              </p>
              <p className="text-xs text-slate-500 mt-1">
                Bu QR kodu başka bir telefondan veya KapıQR tarayıcısından okutabilirsiniz.
              </p>
              <div className="w-full flex gap-3 mt-6">
                <a
                  href={qrDataUrl}
                  download={`${qrModalTicket.code}.png`}
                  className="flex-1 py-2.5 px-4 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-sm font-semibold transition-colors inline-flex items-center justify-center gap-2"
                >
                  <Download className="w-4 h-4" />
                  PNG İndir
                </a>
                <button
                  type="button"
                  onClick={() => setQrModalTicket(null)}
                  className="py-2.5 px-4 rounded-xl border border-slate-200 text-slate-700 text-sm font-semibold hover:bg-slate-50 transition-colors cursor-pointer"
                >
                  Kapat
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Shareable Guest Registration QR Modal */}
      {regQrDataUrl && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/65 backdrop-blur-xs p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Misafir Kayıt QR Kodu"
        >
          <div className="w-full max-w-sm bg-white border border-slate-200 rounded-2xl overflow-hidden shadow-2xl">
            <div className="bg-slate-950 text-white px-6 py-5 flex items-start justify-between gap-4">
              <div>
                <p className="text-xs text-emerald-300 font-medium">Misafir Kayıt QR Kodu</p>
                <h3 className="text-lg font-bold mt-0.5">{event.title}</h3>
              </div>
              <button
                type="button"
                onClick={() => setRegQrDataUrl(null)}
                aria-label="Kayıt QR penceresini kapat"
                className="p-1 rounded-lg text-slate-400 hover:text-white cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="p-6 flex flex-col items-center text-center">
              <img
                src={regQrDataUrl}
                alt="Misafir kayıt sayfası QR kodu"
                className="w-56 h-56 rounded-xl border border-slate-200 p-2 bg-white"
              />
              <p className="text-xs text-slate-500 mt-4 leading-relaxed">
                Bu QR kodu okutan misafirler doğrudan kayıt formuna yönlendirilir ve anında dijital QR biletlerini alır.
              </p>
              <div className="w-full flex gap-3 mt-5">
                <a
                  href={regQrDataUrl}
                  download={`KapiQR_Kayit_${event.id}.png`}
                  className="flex-1 py-2.5 px-4 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-sm font-semibold transition-colors inline-flex items-center justify-center gap-2"
                >
                  <Download className="w-4 h-4" />
                  PNG İndir
                </a>
                <button
                  type="button"
                  onClick={() => setRegQrDataUrl(null)}
                  className="py-2.5 px-4 rounded-xl border border-slate-200 text-slate-700 text-sm font-semibold hover:bg-slate-50 transition-colors cursor-pointer"
                >
                  Kapat
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
