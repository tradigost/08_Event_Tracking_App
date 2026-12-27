import React, { useRef, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  ClipboardPaste,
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
import { parseRawQrCodeList } from '../utils/externalQrImport';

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
  const [importMode, setImportMode] = useState<'file' | 'paste'>('file');
  const [pasteText, setPasteText] = useState<string>('');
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
      const isTxtFile = file.name.trim().toLowerCase().endsWith('.txt');
      const result = isTxtFile
        ? parseRawQrCodeList(await file.text(), existingTicketCodes)
        : await parseSpreadsheetFile(file, existingTicketCodes);
      if (result.rows.length === 0) {
        setParseError(
          isTxtFile
            ? 'Metin dosyasında geçerli QR kodu bulunamadı. Her satırda veya virgülle ayrılmış en az 4 karakterli kodlar girin.'
            : 'Dosyada geçerli katılımcı veya QR satırı bulunamadı. Başlıkları (Ad Soyad, Kategori, Kapı, Bilet Kodu) veya tek sütunlu QR listenizi kontrol edin.'
        );
        setSummary(null);
      } else {
        setSummary(result);
      }
    } catch (err) {
      setParseError(
        err instanceof Error
          ? `Dosya okunamadı: ${err.message}`
          : 'Excel, CSV veya TXT dosyası okunamadı.'
      );
      setSummary(null);
    } finally {
      setParsing(false);
    }
  };

  const handleParsePastedList = () => {
    setParseError(null);
    const result = parseRawQrCodeList(pasteText, existingTicketCodes);
    if (result.rows.length === 0) {
      setParseError(
        'Yapıştırılan metinde çözümlenecek QR kodu bulunamadı. Satır satır, virgülle veya noktalı virgülle ayrılmış QR kodları yapıştırın.'
      );
      setSummary(null);
      return;
    }
    setSummary(result);
  };

  const handleModeSwitch = (nextMode: 'file' | 'paste') => {
    if (importing || parsing) return;
    setImportMode(nextMode);
    setParseError(null);
    setSummary(null);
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
      setPasteText('');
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
    setPasteText('');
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
              Toplu Bilet ve Harici QR Listesi İçe Aktarımı
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Excel, CSV, TXT dosyası yükleyin veya Word/Excel&apos;den kopyaladığınız QR kod metinlerini yapıştırın.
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
          {/* Mode Switcher */}
          <div className="inline-flex items-center gap-1 p-1 bg-slate-100 rounded-xl">
            <button
              type="button"
              onClick={() => handleModeSwitch('file')}
              className={`px-3.5 py-2 rounded-lg text-xs font-semibold transition-colors cursor-pointer inline-flex items-center gap-1.5 ${
                importMode === 'file'
                  ? 'bg-white text-slate-950 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <Upload className="w-3.5 h-3.5" />
              Dosya Yükle (.xlsx / .csv / .txt)
            </button>
            <button
              type="button"
              onClick={() => handleModeSwitch('paste')}
              className={`px-3.5 py-2 rounded-lg text-xs font-semibold transition-colors cursor-pointer inline-flex items-center gap-1.5 ${
                importMode === 'paste'
                  ? 'bg-white text-slate-950 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <ClipboardPaste className="w-3.5 h-3.5" />
              QR Metin Listesi Yapıştır
            </button>
          </div>

          {importMode === 'file' ? (
            /* Template & Upload Controls */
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
                  {fileName
                    ? `Seçili dosya: ${fileName}`
                    : 'Excel (.xlsx, .xls), CSV veya TXT dosyanızı sürükleyin'}
                </p>
                <p className="text-xs text-slate-500 mt-1">
                  Katılımcı tablosu (Ad Soyad, Kategori, Kapı, Bilet Kodu) veya yalnızca harici QR kodu listesi yükleyebilirsiniz.
                </p>
                <input
                  ref={fileInputRef}
                  type="file"
                  accept=".xlsx,.xls,.csv,.txt"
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
                    Hazır sütun başlıklarıyla Excel şablonunu indirip katılımcılarınızı veya harici QR kodlarınızı doldurun.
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
          ) : (
            /* Paste QR List Controls */
            <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-4 space-y-3">
              <div>
                <label
                  htmlFor="bulk-paste-qr-textarea"
                  className="block text-xs font-semibold text-slate-800 mb-1"
                >
                  Word veya Excel&apos;den kopyaladığınız QR kod metinlerini yapıştırın
                </label>
                <p className="text-xs text-slate-500">
                  Her satıra bir QR kodu yazabilir ya da kodları virgül (,) veya noktalı virgül (;) ile ayırabilirsiniz.
                </p>
              </div>
              <textarea
                id="bulk-paste-qr-textarea"
                rows={5}
                value={pasteText}
                onChange={(e) => setPasteText(e.target.value)}
                placeholder={'EXT-QR-2026-001\nEXT-QR-2026-002\nKAPIQR:evt1:EXT-QR-2026-003'}
                className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 bg-white font-mono text-xs text-slate-950 focus:outline-none focus:ring-2 focus:ring-blue-600"
              />
              <div className="flex justify-end">
                <button
                  type="button"
                  onClick={handleParsePastedList}
                  disabled={importing}
                  className="px-4 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold transition-colors cursor-pointer disabled:opacity-60"
                >
                  Listeyi Çözümle ve Önizle
                </button>
              </div>
            </div>
          )}

          {/* Code Format Normalization Notice */}
          <p className="rounded-xl border border-slate-200 bg-slate-50 px-4 py-2.5 text-xs text-slate-600 leading-relaxed">
            <strong>Kod Biçimi Bilgisi:</strong> Harici QR kodları sistem ve veritabanı güvenlik kuralları gereği otomatik olarak{' '}
            <span className="font-mono font-semibold text-slate-800">A-Z, 0-9, -</span> (4–64 karakter) biçimine dönüştürülür; 4 karakterden kısa kodlar reddedilir. Kapı tarayıcısı aynı kurala göre ham QR metnini de eşleştirir.
          </p>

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
