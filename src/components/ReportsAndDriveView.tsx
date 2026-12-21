import React, { useMemo, useState } from 'react';
import {
  CloudUpload,
  ExternalLink,
  FileSpreadsheet,
  FileText,
  RefreshCw,
  Search,
  Table2,
  Trash2,
} from 'lucide-react';
import {
  TICKET_CATEGORIES,
  type DashboardAnalytics,
  type DriveBackupFile,
  type EventRecord,
  type ScanLogRecord,
  type ScanResultType,
  type TicketRecord,
} from '../types/event';
import {
  exportEventReportExcel,
  exportEventReportPdf,
} from '../utils/exportReports';
import { formatShortTimeTr } from '../utils/checkInEngine';

interface ReportsAndDriveViewProps {
  event: EventRecord;
  analytics: DashboardAnalytics;
  tickets: TicketRecord[];
  scans: ScanLogRecord[];
  hasDriveToken: boolean;
  driveFiles: DriveBackupFile[];
  driveLoading: boolean;
  driveBackingUp: boolean;
  driveError: string | null;
  sheetsSyncing: boolean;
  sheetsError: string | null;
  onReconnectDrive: () => Promise<void>;
  onRefreshDriveFiles: () => Promise<void>;
  onToggleAutoBackup: (nextEnabled: boolean) => void;
  onRequestManualBackup: () => void;
  onRequestDeleteDriveFile: (file: DriveBackupFile) => void;
  onRequestCreateSpreadsheet: () => void;
  onToggleAutoSheetsSync: (nextEnabled: boolean) => void;
  onRequestManualSheetsSync: () => void;
}

const RESULT_LABELS: Record<ScanResultType, { text: string; color: string }> = {
  approved: { text: 'Onaylandı', color: 'text-emerald-700' },
  reentry: { text: 'Tekrar Giriş', color: 'text-blue-700' },
  duplicate: { text: 'Mükerrer', color: 'text-amber-700' },
  unauthorized_gate: { text: 'Yetkisiz Kapı', color: 'text-rose-700' },
  invalid: { text: 'Geçersiz', color: 'text-rose-700' },
};

function formatFileSize(sizeStr?: string): string {
  const bytes = Number(sizeStr);
  if (!Number.isFinite(bytes) || bytes <= 0) return '—';
  if (bytes < 1024) return `${bytes} B`;
  return `${(bytes / 1024).toFixed(1)} KB`;
}

export const ReportsAndDriveView: React.FC<ReportsAndDriveViewProps> = ({
  event,
  analytics,
  tickets,
  scans,
  hasDriveToken,
  driveFiles,
  driveLoading,
  driveBackingUp,
  driveError,
  sheetsSyncing,
  sheetsError,
  onReconnectDrive,
  onRefreshDriveFiles,
  onToggleAutoBackup,
  onRequestManualBackup,
  onRequestDeleteDriveFile,
  onRequestCreateSpreadsheet,
  onToggleAutoSheetsSync,
  onRequestManualSheetsSync,
}) => {
  const [search, setSearch] = useState('');
  const [resultFilter, setResultFilter] = useState<string>('ALL');
  const [categoryFilter, setCategoryFilter] = useState<string>('ALL');
  const [exportNotice, setExportNotice] = useState<string | null>(null);

  const filteredScans = useMemo(() => {
    const q = search.trim().toLowerCase();
    return scans.filter((s) => {
      if (resultFilter !== 'ALL' && s.result !== resultFilter) return false;
      if (categoryFilter !== 'ALL' && s.category !== categoryFilter) return false;
      if (
        q &&
        !s.ticketCode.toLowerCase().includes(q) &&
        !s.holderName.toLowerCase().includes(q) &&
        !s.scannerName.toLowerCase().includes(q) &&
        !s.gateName.toLowerCase().includes(q)
      ) {
        return false;
      }
      return true;
    });
  }, [scans, search, resultFilter, categoryFilter]);

  const handleExcelExport = () => {
    const fileName = exportEventReportExcel({
      event,
      analytics,
      scans: filteredScans,
      tickets,
    });
    setExportNotice(`Excel raporu indirildi: ${fileName}`);
    setTimeout(() => setExportNotice(null), 4000);
  };

  const handlePdfExport = () => {
    const fileName = exportEventReportPdf({
      event,
      analytics,
      scans: filteredScans,
    });
    setExportNotice(`PDF raporu indirildi: ${fileName}`);
    setTimeout(() => setExportNotice(null), 4000);
  };

  const hasLinkedSheet = Boolean(event.spreadsheetId);

  return (
    <div className="space-y-6">
      {/* Google Sheets Live Sync Center */}
      <section className="bg-white border border-slate-200 rounded-2xl p-6">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 pb-5 border-b border-slate-100">
          <div>
            <div className="flex items-center gap-2">
              <Table2 className="w-5 h-5 text-emerald-600" />
              <h2 className="text-lg font-bold text-slate-950">
                Google Sheets Canlı Tablo Senkronizasyonu
              </h2>
            </div>
            <p className="text-xs text-slate-500 mt-1">
              Etkinliğiniz için <strong className="text-slate-700">Özet</strong>,{' '}
              <strong className="text-slate-700">QR Okumaları</strong> ve{' '}
              <strong className="text-slate-700">Katılımcılar</strong> sekmelerinden oluşan canlı Google E-Tablo oluşturur ve her okumada otomatik günceller.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            {!hasDriveToken ? (
              <button
                type="button"
                onClick={() => void onReconnectDrive()}
                className="px-4 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap"
              >
                Google Sheets İzniyle Bağlan
              </button>
            ) : !hasLinkedSheet ? (
              <button
                type="button"
                onClick={onRequestCreateSpreadsheet}
                disabled={sheetsSyncing}
                className="px-4 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold transition-colors cursor-pointer disabled:opacity-60 inline-flex items-center gap-1.5 whitespace-nowrap"
              >
                <Table2 className="w-4 h-4" />
                {sheetsSyncing ? 'Tablo Oluşturuluyor...' : 'Canlı Google Sheets Oluştur'}
              </button>
            ) : (
              <>
                <button
                  type="button"
                  onClick={() => onToggleAutoSheetsSync(!event.sheetsSyncEnabled)}
                  className={`px-4 py-2.5 rounded-xl text-xs font-semibold border transition-colors cursor-pointer whitespace-nowrap ${
                    event.sheetsSyncEnabled
                      ? 'bg-emerald-600 text-white border-emerald-600 hover:bg-emerald-700'
                      : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-50'
                  }`}
                >
                  Canlı Senkron: {event.sheetsSyncEnabled ? 'Açık' : 'Kapalı'}
                </button>
                <button
                  type="button"
                  onClick={onRequestManualSheetsSync}
                  disabled={sheetsSyncing}
                  className="px-4 py-2.5 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold transition-colors cursor-pointer disabled:opacity-60 inline-flex items-center gap-1.5 whitespace-nowrap"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${sheetsSyncing ? 'animate-spin' : ''}`} />
                  {sheetsSyncing ? 'Eşitleniyor...' : 'Şimdi Tabloyu Güncelle'}
                </button>
                {event.spreadsheetUrl && (
                  <a
                    href={event.spreadsheetUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="px-4 py-2.5 rounded-xl border border-emerald-200 bg-emerald-50 hover:bg-emerald-100 text-emerald-800 text-xs font-semibold transition-colors inline-flex items-center gap-1.5 whitespace-nowrap"
                  >
                    Google Sheets&apos;te Aç
                    <ExternalLink className="w-3.5 h-3.5" />
                  </a>
                )}
              </>
            )}
          </div>
        </div>

        {sheetsError && (
          <div
            role="alert"
            className="mt-4 rounded-xl bg-rose-50 border border-rose-200 px-4 py-3 text-xs text-rose-700 flex items-center justify-between gap-3"
          >
            <span>{sheetsError}</span>
            <button
              type="button"
              onClick={() => void onReconnectDrive()}
              className="font-semibold underline whitespace-nowrap cursor-pointer"
            >
              Tekrar Bağlan
            </button>
          </div>
        )}

        <div className="mt-4 text-xs text-slate-600 flex flex-wrap items-center justify-between gap-2">
          {hasLinkedSheet ? (
            <>
              <span>
                Bağlı tablo sekmeleri: <strong className="text-slate-800">Özet</strong> ·{' '}
                <strong className="text-slate-800">QR Okumaları</strong> ·{' '}
                <strong className="text-slate-800">Katılımcılar</strong>
              </span>
              <span className="font-mono tabular-nums text-slate-500">
                Son senkronizasyon:{' '}
                {event.lastSheetsSyncAt
                  ? new Date(event.lastSheetsSyncAt).toLocaleString('tr-TR')
                  : 'Henüz eşitlenmedi'}
              </span>
            </>
          ) : (
            <p className="text-sm text-slate-500">
              {hasDriveToken
                ? 'Canlı tabloyu oluşturduğunuzda ekip arkadaşlarınızla yalnızca okunur veya düzenlenebilir Google Sheets bağlantısını paylaşabilirsiniz.'
                : 'Canlı Google Sheets tablosu oluşturmak için Google hesabınızı Drive ve Sheets izinleriyle yenileyin.'}
            </p>
          )}
        </div>
      </section>

      {/* Google Drive Automatic Backup Center */}
      <section className="bg-white border border-slate-200 rounded-2xl p-6">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 pb-5 border-b border-slate-100">
          <div>
            <div className="flex items-center gap-2">
              <CloudUpload className="w-5 h-5 text-blue-600" />
              <h2 className="text-lg font-bold text-slate-950">
                Google Drive Otomatik Yedekleme
              </h2>
            </div>
            <p className="text-xs text-slate-500 mt-1">
              Toplanan tüm bilet, görevli ve QR okuma verileri kurucunun Google Drive hesabındaki{' '}
              <strong className="text-slate-700">KapıQR Yedekleri</strong> klasörüne yedeklenir.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            {!hasDriveToken ? (
              <button
                type="button"
                onClick={() => void onReconnectDrive()}
                className="px-4 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap"
              >
                Google Drive Bağlantısını Yenile
              </button>
            ) : (
              <>
                <button
                  type="button"
                  onClick={() => onToggleAutoBackup(!event.driveBackupEnabled)}
                  className={`px-4 py-2.5 rounded-xl text-xs font-semibold border transition-colors cursor-pointer whitespace-nowrap ${
                    event.driveBackupEnabled
                      ? 'bg-emerald-600 text-white border-emerald-600 hover:bg-emerald-700'
                      : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-50'
                  }`}
                >
                  Otomatik Yedekleme: {event.driveBackupEnabled ? 'Açık' : 'Kapalı'}
                </button>
                <button
                  type="button"
                  onClick={onRequestManualBackup}
                  disabled={driveBackingUp}
                  className="px-4 py-2.5 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold transition-colors cursor-pointer disabled:opacity-60 inline-flex items-center gap-1.5 whitespace-nowrap"
                >
                  <CloudUpload className="w-3.5 h-3.5" />
                  {driveBackingUp ? 'Yedekleniyor...' : "Şimdi Drive'a Yedekle"}
                </button>
                <button
                  type="button"
                  onClick={() => void onRefreshDriveFiles()}
                  disabled={driveLoading}
                  aria-label="Drive yedek listesini yenile"
                  className="p-2.5 rounded-xl border border-slate-200 text-slate-600 hover:bg-slate-50 transition-colors cursor-pointer"
                >
                  <RefreshCw className={`w-4 h-4 ${driveLoading ? 'animate-spin' : ''}`} />
                </button>
              </>
            )}
          </div>
        </div>

        {driveError && (
          <div
            role="alert"
            className="mt-4 rounded-xl bg-rose-50 border border-rose-200 px-4 py-3 text-xs text-rose-700 flex items-center justify-between gap-3"
          >
            <span>{driveError}</span>
            <button
              type="button"
              onClick={() => void onReconnectDrive()}
              className="font-semibold underline whitespace-nowrap cursor-pointer"
            >
              Tekrar Bağlan
            </button>
          </div>
        )}

        <div className="mt-5">
          {!hasDriveToken ? (
            <p className="text-sm text-slate-600">
              Drive yedeklerinizi listelemek ve otomatik yedeklemeyi çalıştırmak için Google Drive bağlantınızı yenileyin.
            </p>
          ) : driveLoading ? (
            <div className="space-y-2.5">
              <div className="h-11 rounded-xl bg-slate-100 animate-pulse" />
              <div className="h-11 rounded-xl bg-slate-100 animate-pulse" />
            </div>
          ) : driveFiles.length === 0 ? (
            <p className="text-sm text-slate-500">
              Bu etkinlik için Google Drive&apos;da henüz yedek dosyası oluşturulmadı. &ldquo;Şimdi Drive&apos;a Yedekle&rdquo; ile ilk yedeği oluşturabilir veya Otomatik Yedeklemeyi açabilirsiniz.
            </p>
          ) : (
            <div className="divide-y divide-slate-100 border border-slate-100 rounded-xl overflow-hidden">
              {driveFiles.map((file) => (
                <div
                  key={file.id}
                  className="px-4 py-3 flex items-center justify-between gap-4 bg-slate-50/40 hover:bg-slate-50 transition-colors"
                >
                  <div className="min-w-0">
                    <p className="text-sm font-semibold text-slate-900 truncate">
                      {file.name}
                    </p>
                    <p className="text-xs text-slate-500 font-mono tabular-nums mt-0.5">
                      Güncelleme: {new Date(file.modifiedTime).toLocaleString('tr-TR')} ·{' '}
                      {formatFileSize(file.size)}
                    </p>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    {file.webViewLink && (
                      <a
                        href={file.webViewLink}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="px-3 py-1.5 rounded-lg border border-slate-200 bg-white text-xs font-semibold text-slate-700 hover:bg-slate-50 inline-flex items-center gap-1 whitespace-nowrap"
                      >
                        Drive&apos;da Aç
                        <ExternalLink className="w-3 h-3" />
                      </a>
                    )}
                    <button
                      type="button"
                      onClick={() => onRequestDeleteDriveFile(file)}
                      aria-label={`${file.name} yedek dosyasını Drive'dan sil`}
                      className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 transition-colors cursor-pointer"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </section>

      {/* Detailed Report Table & Excel / PDF Export */}
      <section className="bg-white border border-slate-200 rounded-2xl overflow-hidden">
        <div className="p-6 border-b border-slate-100 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div>
            <h2 className="text-lg font-bold text-slate-950">
              Detaylı Raporlama &amp; Dışa Aktarım
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Filtrelenen {filteredScans.length} okuma kaydı ve tüm etkinlik özetini Excel veya PDF olarak indirin.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <button
              type="button"
              onClick={handleExcelExport}
              className="px-4 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold transition-colors cursor-pointer inline-flex items-center gap-2 whitespace-nowrap"
            >
              <FileSpreadsheet className="w-4 h-4" />
              Excel (.xlsx) İndir
            </button>
            <button
              type="button"
              onClick={handlePdfExport}
              className="px-4 py-2.5 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-semibold transition-colors cursor-pointer inline-flex items-center gap-2 whitespace-nowrap"
            >
              <FileText className="w-4 h-4" />
              PDF (.pdf) İndir
            </button>
          </div>
        </div>

        {exportNotice && (
          <div
            role="status"
            className="mx-6 mt-4 rounded-xl bg-emerald-50 border border-emerald-200 px-4 py-2.5 text-xs font-semibold text-emerald-800"
          >
            {exportNotice}
          </div>
        )}

        {/* Filter Bar */}
        <div className="p-5 border-b border-slate-100 flex flex-col md:flex-row md:items-center justify-between gap-3">
          <div className="relative flex-1 max-w-md">
            <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              aria-label="Rapor kayıtlarında ara"
              placeholder="Bilet kodu, katılımcı, görevli veya kapı ara..."
              className="w-full pl-10 pr-4 py-2 rounded-xl border border-slate-200 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600"
            />
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <select
              aria-label="Kategoriye göre filtrele"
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

            <select
              aria-label="Sonuca göre filtrele"
              value={resultFilter}
              onChange={(e) => setResultFilter(e.target.value)}
              className="px-3 py-2 rounded-xl border border-slate-200 text-xs font-medium text-slate-700 bg-white"
            >
              <option value="ALL">Tüm Sonuçlar</option>
              <option value="approved">Onaylandı</option>
              <option value="reentry">Tekrar Giriş</option>
              <option value="duplicate">Mükerrer</option>
              <option value="unauthorized_gate">Yetkisiz Kapı</option>
              <option value="invalid">Geçersiz</option>
            </select>
          </div>
        </div>

        {/* Report Table */}
        {filteredScans.length === 0 ? (
          <div className="px-6 py-12 text-center text-sm text-slate-500">
            Seçili filtrelere uygun QR okuma kaydı bulunmuyor.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-100 text-xs font-semibold text-slate-500 bg-slate-50/70">
                  <th className="py-3 px-6">Saat</th>
                  <th className="py-3 px-4">Bilet &amp; Katılımcı</th>
                  <th className="py-3 px-4">Kategori</th>
                  <th className="py-3 px-4">Sonuç &amp; Açıklama</th>
                  <th className="py-3 px-4">Görevli · Kapı</th>
                  <th className="py-3 px-6 text-right">Mod</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-sm">
                {filteredScans.map((s) => (
                  <tr key={s.id} className="hover:bg-slate-50/60 transition-colors">
                    <td className="py-3 px-6 font-mono tabular-nums text-xs text-slate-600 whitespace-nowrap">
                      {formatShortTimeTr(s.scannedAtIso)}
                    </td>
                    <td className="py-3 px-4">
                      <p className="font-semibold text-slate-900">
                        {s.holderName || '—'}
                      </p>
                      <p className="text-xs font-mono text-slate-500">{s.ticketCode}</p>
                    </td>
                    <td className="py-3 px-4 text-xs text-slate-700 whitespace-nowrap">
                      {s.category}
                    </td>
                    <td className="py-3 px-4">
                      <p className={`text-xs font-bold ${RESULT_LABELS[s.result].color}`}>
                        {RESULT_LABELS[s.result].text}
                      </p>
                      <p className="text-xs text-slate-500 mt-0.5 max-w-xs truncate">
                        {s.reason}
                      </p>
                    </td>
                    <td className="py-3 px-4 text-xs text-slate-600 whitespace-nowrap">
                      <span className="font-semibold text-slate-800">{s.scannerName}</span>
                      <span aria-hidden="true"> · </span>
                      <span>{s.gateName}</span>
                    </td>
                    <td className="py-3 px-6 text-right text-xs text-slate-500 whitespace-nowrap">
                      {s.source === 'camera' ? 'Kamera' : 'Manuel'}
                      {s.offlineSynced ? ' · Çevrimdışı' : ''}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
};
