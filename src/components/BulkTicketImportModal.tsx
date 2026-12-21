import React, { useRef, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Download,
  FileSpreadsheet,
  Upload,
  X,
} from 'lucide-react';
import type { BulkImportRow, BulkImportSummary, TicketCategory } from '../types/event';
import {
  downloadTicketImportTemplate,
  parseSpreadsheetFile,
} from '../utils/bulkImport';

interface BulkTicketImportModalProps {
  open: boolean;
  existingTicketCodes: string[];
  onClose: () => void;
  onImportTickets: (
    rows: Array<{
      code: string;
      holderName: string;
      category: TicketCategory;
      gate: string;
    }>
  ) => Promise<void>;
}

export const BulkTicketImportModal: React.FC<BulkTicketImportModalProps> = ({
  open,
  existingTicketCodes,
  onClose,
  onImportTickets,
}) => {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [fileName, setFileName] = useState<string>('');
  const [summary, setSummary] = useState<BulkImportSummary | null>(null);
  const [parseError, setParseError] = useState<string | null>(null);
  const [parsing, setParsing] = useState(false);
  const [importing, setImporting] = useState(false);

  if (!open) return null;

  const handleFileSelected = async (file: File | null) => {
    if (!file) return;
    setParseError(null);
    setParsing(true);
    setFileName(file.name);
    try {
      const result = await parseSpreadsheetFile(file, existingTicketCodes);
      if (result.rows.length === 0) {
        setParseError(
          'Dosyada geçerli katılımcı satırı bulunamadı. Lütfen şablon başlıklarını (Ad Soyad, Kategori, Kapı, Bilet Kodu) kontrol edin.'
        );
        setSummary(null);
      } else {
        setSummary(result);
      }
    } catch (err) {
      setParseError(
        err instanceof Error
          ? `Dosya okunamadı: ${err.message}`
          : 'Excel veya CSV dosyası okunamadı.'
      );
      setSummary(null);
    } finally {
      setParsing(false);
    }
  };

  const handleConfirmImport = async () => {
    if (!summary || summary.validCount === 0) return;
    const validRows = summary.rows
      .filter((r) => r.status === 'valid')
      .map((r) => ({
        code: r.code,
        holderName: r.holderName,
        category: r.category,
        gate: r.gate,
      }));

    setImporting(true);
    setParseError(null);
    try {
      await onImportTickets(validRows);
      setSummary(null);
      setFileName('');
      onClose();
    } catch (err) {
      setParseError(
        err instanceof Error ? err.message : 'Toplu bilet aktarımı başarısız oldu.'
      );
    } finally {
      setImporting(false);
    }
  };

  const resetAndClose = () => {
    if (importing) return;
    setSummary(null);
    setFileName('');
    setParseError(null);
    onClose();
  };

  const statusMeta: Record<BulkImportRow['status'], { label: string; color: string }> = {
    valid: { label: 'Hazır', color: 'text-emerald-700' },
    duplicate: { label: 'Mükerrer', color: 'text-amber-700' },
    invalid: { label: 'Hatalı', color: 'text-rose-700' },
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/65 backdrop-blur-xs p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="bulk-import-title"
    >
      <div className="w-full max-w-3xl bg-white border border-slate-200 rounded-2xl shadow-2xl overflow-hidden flex flex-col max-h-[88vh]">
        {/* Header */}
        <div className="px-6 py-5 border-b border-slate-100 flex items-start justify-between gap-4">
          <div>
            <h2 id="bulk-import-title" className="text-lg font-bold text-slate-950">
              Excel / CSV Toplu Bilet İçe Aktarımı
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Katılımcı listenizi yükleyin; eksik QR bilet kodları otomatik ve çakışmasız üretilir.
            </p>
          </div>
          <button
            type="button"
            onClick={resetAndClose}
            aria-label="İçe aktarım penceresini kapat"
            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Body */}
        <div className="p-6 overflow-y-auto space-y-5 flex-1">
          {/* Template & Upload Controls */}
          <div className="grid grid-cols-1 sm:grid-cols-12 gap-4 items-stretch">
            <div
              onDragOver={(e) => e.preventDefault()}
              onDrop={(e) => {
                e.preventDefault();
                const dropped = e.dataTransfer.files?.[0] ?? null;
                void handleFileSelected(dropped);
              }}
              className="sm:col-span-8 rounded-xl border-2 border-dashed border-slate-300 hover:border-blue-500 bg-slate-50/70 p-5 flex flex-col items-center justify-center text-center transition-colors"
            >
              <Upload className="w-7 h-7 text-blue-600 mb-2" />
              <p className="text-sm font-semibold text-slate-900">
                {fileName ? `Seçili dosya: ${fileName}` : 'Excel (.xlsx, .xls) veya CSV dosyanızı sürükleyin'}
              </p>
              <p className="text-xs text-slate-500 mt-1">
                Desteklenen sütunlar: Ad Soyad · Kategori · Kapı · Bilet Kodu (opsiyonel)
              </p>
              <input
                ref={fileInputRef}
                type="file"
                accept=".xlsx,.xls,.csv"
                className="sr-only"
                onChange={(e) => void handleFileSelected(e.target.files?.[0] ?? null)}
              />
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                disabled={parsing || importing}
                className="mt-3 px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold transition-colors cursor-pointer"
              >
                {parsing ? 'Dosya Okunuyor...' : 'Dosya Seç'}
              </button>
            </div>

            <div className="sm:col-span-4 rounded-xl bg-emerald-50/70 border border-emerald-200 p-5 flex flex-col justify-between">
              <div>
                <FileSpreadsheet className="w-6 h-6 text-emerald-700 mb-2" />
                <p className="text-sm font-bold text-slate-950">Örnek Şablon</p>
                <p className="text-xs text-slate-600 mt-1 leading-relaxed">
                  Hazır sütun başlıklarıyla Excel şablonunu indirip katılımcılarınızı doldurun.
                </p>
              </div>
              <button
                type="button"
                onClick={() => void downloadTicketImportTemplate()}
                className="mt-4 w-full py-2 px-3 rounded-xl bg-white hover:bg-emerald-100/60 border border-emerald-300 text-emerald-800 text-xs font-semibold transition-colors cursor-pointer inline-flex items-center justify-center gap-1.5"
              >
                <Download className="w-3.5 h-3.5" />
                Şablon İndir (.xlsx)
              </button>
            </div>
          </div>

          {parseError && (
            <div
              role="alert"
              className="rounded-xl bg-rose-50 border border-rose-200 px-4 py-3 text-xs font-medium text-rose-700 flex items-start gap-2"
            >
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{parseError}</span>
            </div>
          )}

          {/* Preview Summary & Table */}
          {summary && (
            <div className="space-y-4">
              <div className="grid grid-cols-3 gap-3">
                <div className="rounded-xl bg-emerald-50 border border-emerald-200 px-4 py-3">
                  <p className="text-xs text-emerald-700 font-medium">Aktarılmaya Hazır</p>
                  <p className="text-2xl font-extrabold font-mono tabular-nums text-emerald-800 mt-0.5">
                    {summary.validCount}
                  </p>
                </div>
                <div className="rounded-xl bg-amber-50 border border-amber-200 px-4 py-3">
                  <p className="text-xs text-amber-700 font-medium">Mükerrer (Atlanacak)</p>
                  <p className="text-2xl font-extrabold font-mono tabular-nums text-amber-800 mt-0.5">
                    {summary.duplicateCount}
                  </p>
                </div>
                <div className="rounded-xl bg-rose-50 border border-rose-200 px-4 py-3">
                  <p className="text-xs text-rose-700 font-medium">Hatalı Satır</p>
                  <p className="text-2xl font-extrabold font-mono tabular-nums text-rose-800 mt-0.5">
                    {summary.invalidCount}
                  </p>
                </div>
              </div>

              <div className="border border-slate-200 rounded-xl overflow-hidden">
                <div className="max-h-64 overflow-y-auto">
                  <table className="w-full text-left border-collapse text-xs">
                    <thead className="bg-slate-50 border-b border-slate-200 sticky top-0">
                      <tr className="text-slate-500 font-semibold">
                        <th className="py-2.5 px-3">Satır</th>
                        <th className="py-2.5 px-3">Katılımcı</th>
                        <th className="py-2.5 px-3">Kategori · Kapı</th>
                        <th className="py-2.5 px-3">QR Kodu</th>
                        <th className="py-2.5 px-3">Durum</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {summary.rows.slice(0, 100).map((row) => (
                        <tr key={`${row.rowNumber}-${row.code}`} className="hover:bg-slate-50/70">
                          <td className="py-2 px-3 font-mono text-slate-400">#{row.rowNumber}</td>
                          <td className="py-2 px-3 font-semibold text-slate-900">
                            {row.holderName}
                          </td>
                          <td className="py-2 px-3 text-slate-600 whitespace-nowrap">
                            {row.category} · {row.gate}
                          </td>
                          <td className="py-2 px-3 font-mono text-slate-800 whitespace-nowrap">
                            {row.code}
                          </td>
                          <td className="py-2 px-3">
                            <span className={`font-bold ${statusMeta[row.status].color}`}>
                              {statusMeta[row.status].label}
                            </span>
                            <span className="text-slate-500 ml-1.5">{row.message}</span>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                {summary.rows.length > 100 && (
                  <p className="px-3 py-2 text-xs text-slate-500 bg-slate-50 border-t border-slate-200">
                    İlk 100 satır önizleniyor (toplam {summary.rows.length} satır okundu).
                  </p>
                )}
              </div>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="px-6 py-4 border-t border-slate-100 bg-slate-50/70 flex items-center justify-end gap-3">
          <button
            type="button"
            onClick={resetAndClose}
            disabled={importing}
            className="px-4 py-2.5 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-xs font-semibold transition-colors cursor-pointer"
          >
            Vazgeç
          </button>
          <button
            type="button"
            onClick={() => void handleConfirmImport()}
            disabled={!summary || summary.validCount === 0 || importing}
            className="px-5 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold transition-colors cursor-pointer disabled:opacity-50 inline-flex items-center gap-1.5"
          >
            <CheckCircle2 className="w-4 h-4" />
            {importing
              ? 'Biletler Ekleniyor...'
              : summary && summary.validCount > 0
                ? `${summary.validCount} Bileti İçe Aktar`
                : 'Biletleri İçe Aktar'}
          </button>
        </div>
      </div>
    </div>
  );
};
