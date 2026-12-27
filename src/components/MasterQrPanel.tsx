import React, { useEffect, useRef, useState } from 'react';
import QRCode from 'qrcode';
import {
  Check,
  Copy,
  Download,
  ImageUp,
  Infinity as InfinityIcon,
  Save,
  Trash2,
} from 'lucide-react';
import type { MasterQrSourceType, MasterQrState } from '../types/event';
import { formatShortTimeTr } from '../utils/checkInEngine';
import { normalizeMasterQrCode, validateMasterQrCode } from '../utils/masterQr';
import { decodeQrFromImageFile } from '../utils/qrImageDecoder';

export interface MasterQrConfirmRequest {
  title: string;
  description: string;
  confirmLabel: string;
  variant: 'primary' | 'danger';
  action: () => Promise<void>;
}

interface MasterQrPanelProps {
  eventId: string;
  masterQr: MasterQrState | null;
  onSaveMasterQr: (params: {
    code: string;
    sourceType: MasterQrSourceType;
    imageName: string;
  }) => Promise<void>;
  onClearMasterQr: () => Promise<void>;
  onRequestConfirm: (request: MasterQrConfirmRequest) => void;
}

export const MasterQrPanel: React.FC<MasterQrPanelProps> = ({
  eventId,
  masterQr,
  onSaveMasterQr,
  onClearMasterQr,
  onRequestConfirm,
}) => {
  const [codeInput, setCodeInput] = useState(masterQr?.code ?? '');
  const [previewQrUrl, setPreviewQrUrl] = useState<string>('');
  const [decodedImageInfo, setDecodedImageInfo] = useState<{
    fileName: string;
    code: string;
  } | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [decodingImage, setDecodingImage] = useState(false);
  const [copied, setCopied] = useState(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  // Reset draft, preview, and errors whenever active event changes
  useEffect(() => {
    setCodeInput(masterQr?.code ?? '');
    setDecodedImageInfo(null);
    setErrorMsg(null);
    setCopied(false);
    setSaving(false);
    setDecodingImage(false);
    if (fileInputRef.current) {
      fileInputRef.current.value = '';
    }
  }, [eventId]);

  // Keep input synced when masterQr changes from Firestore (e.g. cleared or saved)
  useEffect(() => {
    setCodeInput(masterQr?.code ?? '');
  }, [masterQr?.code]);

  // Render crisp QR preview for active Master QR
  useEffect(() => {
    let active = true;
    if (!masterQr?.code) {
      setPreviewQrUrl('');
      return;
    }
    void QRCode.toDataURL(masterQr.code, {
      width: 240,
      margin: 2,
      color: { dark: '#0F172A', light: '#FFFFFF' },
    })
      .then((url) => {
        if (active) setPreviewQrUrl(url);
      })
      .catch(() => {
        if (active) setPreviewQrUrl('');
      });
    return () => {
      active = false;
    };
  }, [masterQr?.code]);

  const executeSave = async (params: {
    code: string;
    sourceType: MasterQrSourceType;
    imageName: string;
  }) => {
    setSaving(true);
    setErrorMsg(null);
    try {
      await onSaveMasterQr(params);
      setCodeInput(params.code);
      if (params.sourceType === 'image') {
        setDecodedImageInfo({ fileName: params.imageName, code: params.code });
      } else {
        setDecodedImageInfo(null);
      }
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'Master QR kaydedilirken bir hata oluştu.'
      );
    } finally {
      setSaving(false);
    }
  };

  const commitWithResetGuard = (params: {
    rawCode: string;
    sourceType: MasterQrSourceType;
    imageName: string;
  }) => {
    const validationErr = validateMasterQrCode(params.rawCode);
    if (validationErr) {
      setErrorMsg(validationErr);
      return;
    }

    const normalized = normalizeMasterQrCode(params.rawCode);
    const isReplacingWithDifferentCode =
      masterQr !== null && masterQr.scanCount > 0 && normalized !== masterQr.code;

    if (isReplacingWithDifferentCode) {
      onRequestConfirm({
        title: "Master QR'ı Değiştir",
        description: `Mevcut Master QR'ın ${masterQr.scanCount} adet okutma sayacı sıfırlanacak ve önceki QR kodu derhal geçersiz olacaktır. Devam etmek istiyor musunuz?`,
        confirmLabel: "Değiştir ve Sayacı Sıfırla",
        variant: 'danger',
        action: async () => {
          await executeSave({
            code: normalized,
            sourceType: params.sourceType,
            imageName: params.imageName,
          });
        },
      });
      return;
    }

    void executeSave({
      code: normalized,
      sourceType: params.sourceType,
      imageName: params.imageName,
    });
  };

  const handleManualSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    commitWithResetGuard({
      rawCode: codeInput,
      sourceType: 'code',
      imageName: '',
    });
  };

  const handleImageChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    setErrorMsg(null);
    setDecodingImage(true);
    try {
      const decoded = await decodeQrFromImageFile(file);
      const validationErr = validateMasterQrCode(decoded);
      if (validationErr) {
        setErrorMsg(validationErr);
        return;
      }
      const normalized = normalizeMasterQrCode(decoded);
      commitWithResetGuard({
        rawCode: normalized,
        sourceType: 'image',
        imageName: file.name,
      });
    } catch (err) {
      setDecodedImageInfo(null);
      setErrorMsg(
        err instanceof Error
          ? err.message
          : 'Görselde okunabilir bir QR kod bulunamadı. Lütfen net bir QR görseli seçin veya kodu elle girin.'
      );
    } finally {
      setDecodingImage(false);
      e.target.value = '';
    }
  };

  const handleClearClick = () => {
    if (!masterQr) return;
    if (masterQr.scanCount > 0) {
      onRequestConfirm({
        title: "Master QR'ı Kaldır",
        description: `Mevcut Master QR'ın ${masterQr.scanCount} adet okutma sayacı sıfırlanacak ve bu QR kodu artık sınırsız giriş sağlamayacaktır. Kaldırmak istediğinize emin misiniz?`,
        confirmLabel: "Master QR'ı Kaldır",
        variant: 'danger',
        action: async () => {
          setErrorMsg(null);
          await onClearMasterQr();
          setDecodedImageInfo(null);
        },
      });
      return;
    }

    void (async () => {
      setSaving(true);
      setErrorMsg(null);
      try {
        await onClearMasterQr();
        setDecodedImageInfo(null);
      } catch (err) {
        setErrorMsg(
          err instanceof Error ? err.message : 'Master QR kaldırılamadı.'
        );
      } finally {
        setSaving(false);
      }
    })();
  };

  const handleCopyCode = async () => {
    if (!masterQr?.code) return;
    try {
      await navigator.clipboard.writeText(masterQr.code);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      // Clipboard blocked
    }
  };

  return (
    <section className="bg-white border border-slate-200 rounded-2xl p-6">
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 pb-4 border-b border-slate-100">
        <div>
          <div className="flex items-center gap-2">
            <InfinityIcon className="w-4 h-4 text-blue-600 shrink-0" />
            <h2 className="text-base font-bold text-slate-950">
              Etkinlik Master QR (Sınırsız Geçiş)
            </h2>
          </div>
          <p className="text-xs text-slate-500 mt-0.5">
            Etkinlik başına en fazla 1 adet aktif Master QR tanımlanabilir. Tanımlanan QR kod veya görsel kullanım hakkı tükenmeden sınırsız kez okutulur ve okutma sayısı ayrı sayaçta tutulur.
          </p>
        </div>

        {masterQr && (
          <button
            type="button"
            disabled={saving || decodingImage}
            onClick={handleClearClick}
            className="px-3.5 py-2 rounded-xl border border-rose-200 bg-rose-50 hover:bg-rose-100 text-rose-700 text-xs font-semibold transition-colors cursor-pointer inline-flex items-center gap-1.5 whitespace-nowrap self-start lg:self-auto disabled:opacity-60"
          >
            <Trash2 className="w-3.5 h-3.5" />
            Master QR&apos;ı Kaldır
          </button>
        )}
      </div>

      {/* Active Master QR Summary */}
      {masterQr ? (
        <div className="mt-5 grid grid-cols-1 lg:grid-cols-12 gap-5 items-center bg-slate-50 border border-slate-200 rounded-xl p-4">
          <div className="lg:col-span-3 flex flex-col items-center justify-center">
            {previewQrUrl ? (
              <img
                src={previewQrUrl}
                alt="Aktif Etkinlik Master QR önizlemesi"
                className="w-32 h-32 rounded-xl border border-slate-200 bg-white p-1.5"
              />
            ) : (
              <div className="w-32 h-32 rounded-xl border border-slate-200 bg-white flex items-center justify-center text-xs text-slate-400">
                QR Hazırlanıyor
              </div>
            )}
            {previewQrUrl && (
              <a
                href={previewQrUrl}
                download={`KapiQR_MasterQR_${eventId}.png`}
                className="mt-2 text-xs font-semibold text-blue-600 hover:text-blue-700 inline-flex items-center gap-1"
              >
                <Download className="w-3.5 h-3.5" />
                PNG İndir
              </a>
            )}
          </div>

          <div className="lg:col-span-6 space-y-2 min-w-0">
            <p className="text-xs font-semibold text-slate-500">
              {masterQr.sourceType === 'image'
                ? `Görselden yüklendi: ${masterQr.imageName || 'QR Görseli'}`
                : 'Kod ile tanımlandı'}
            </p>
            <div className="flex items-center gap-2">
              <code className="flex-1 min-w-0 px-3 py-2 rounded-lg bg-white border border-slate-200 font-mono text-xs text-slate-900 break-all">
                {masterQr.code}
              </code>
              <button
                type="button"
                onClick={() => void handleCopyCode()}
                className="px-3 py-2 rounded-lg border border-slate-200 bg-white hover:bg-slate-100 text-xs font-semibold text-slate-700 transition-colors cursor-pointer inline-flex items-center gap-1 shrink-0"
              >
                {copied ? (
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
            <p className="text-xs text-slate-500">
              {masterQr.lastScannedAtIso
                ? `Son okutma: ${formatShortTimeTr(masterQr.lastScannedAtIso)}${
                    masterQr.lastScannerName ? ` · ${masterQr.lastScannerName}` : ''
                  }`
                : 'Henüz okutulmadı'}
            </p>
          </div>

          <div className="lg:col-span-3 bg-white border border-slate-200 rounded-xl p-4 text-left lg:text-right">
            <p className="text-xs font-medium text-slate-500">Master QR Okutma Sayacı</p>
            <p className="text-3xl font-extrabold font-mono tabular-nums text-blue-600 mt-1">
              {masterQr.scanCount}
            </p>
            <p className="text-xs text-slate-500 mt-1">Sınırsız geçiş aktif</p>
          </div>
        </div>
      ) : (
        <div className="mt-5 rounded-xl border border-dashed border-slate-200 bg-slate-50/70 px-4 py-3 text-xs text-slate-600">
          Bu etkinlik için henüz Master QR tanımlanmamış. Aşağıdan mevcut bir QR kodunu girebilir veya QR görseli yükleyebilirsiniz.
        </div>
      )}

      {/* Define / Replace Controls */}
      <div className="mt-5 grid grid-cols-1 lg:grid-cols-12 gap-4 items-end">
        <form onSubmit={handleManualSubmit} className="lg:col-span-8 flex flex-col sm:flex-row gap-3 items-end" noValidate>
          <div className="flex-1 w-full">
            <label htmlFor="master-qr-code-input" className="block text-xs font-semibold text-slate-700 mb-1.5">
              Seçenek A — Mevcut QR Kodu Girin
            </label>
            <input
              id="master-qr-code-input"
              type="text"
              value={codeInput}
              onChange={(e) => setCodeInput(e.target.value)}
              placeholder="Örn: MASTER-GIRIS-2026 veya mevcut QR bağlantısı"
              className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 font-mono text-sm text-slate-950 focus:outline-none focus:ring-2 focus:ring-blue-600"
            />
          </div>
          <button
            type="submit"
            disabled={saving || decodingImage}
            className="w-full sm:w-auto px-4 py-2.5 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-sm font-semibold transition-colors cursor-pointer disabled:opacity-60 inline-flex items-center justify-center gap-1.5 whitespace-nowrap"
          >
            <Save className="w-4 h-4" />
            {saving
              ? 'Kaydediliyor...'
              : masterQr
                ? "Master QR'ı Değiştir"
                : 'Master QR Kaydet'}
          </button>
        </form>

        <div className="lg:col-span-4">
          <label
            htmlFor="master-qr-image-input"
            className="block text-xs font-semibold text-slate-700 mb-1.5"
          >
            Seçenek B — QR Görseli Yükle
          </label>
          <input
            ref={fileInputRef}
            id="master-qr-image-input"
            type="file"
            accept="image/png,image/jpeg,image/webp,image/svg+xml,image/gif"
            onChange={(e) => void handleImageChange(e)}
            disabled={saving || decodingImage}
            className="hidden"
          />
          <button
            type="button"
            disabled={saving || decodingImage}
            onClick={() => fileInputRef.current?.click()}
            className="w-full px-4 py-2.5 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-slate-800 text-sm font-semibold transition-colors cursor-pointer disabled:opacity-60 inline-flex items-center justify-center gap-2 whitespace-nowrap"
          >
            <ImageUp className="w-4 h-4 text-blue-600" />
            {decodingImage ? 'Görsel Çözümleniyor...' : 'QR Görseli Seç (PNG/JPG/SVG)'}
          </button>
        </div>
      </div>

      {decodedImageInfo && (
        <p className="mt-3 text-xs text-slate-600">
          Çözümlenen görsel: <span className="font-semibold text-slate-900">{decodedImageInfo.fileName}</span>{' '}
          (<span className="font-mono">{decodedImageInfo.code}</span>)
        </p>
      )}

      {errorMsg && (
        <p role="alert" className="mt-3 text-xs font-medium text-rose-600">
          {errorMsg}
        </p>
      )}
    </section>
  );
};
