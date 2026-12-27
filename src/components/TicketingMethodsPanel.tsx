import React, { useEffect, useState } from 'react';
import {
  FileSpreadsheet,
  Infinity as InfinityIcon,
  Link2,
  SlidersHorizontal,
} from 'lucide-react';
import type { EventTicketingConfig, EventTicketingMethods } from '../types/event';

interface TicketingMethodsPanelProps {
  eventId: string;
  config: EventTicketingConfig;
  onUpdateTicketingSettings: (
    settings: Partial<EventTicketingMethods>
  ) => Promise<void>;
}

type MethodKey = keyof EventTicketingMethods;

interface MethodDescriptor {
  key: MethodKey;
  title: string;
  description: string;
  icon: React.ReactNode;
}

const METHOD_DESCRIPTORS: MethodDescriptor[] = [
  {
    key: 'msFormsQrEnabled',
    title: 'MS Forms + Tek Tıkla Kendi QR Üretimi',
    description:
      'Katılımcılar MS Forms anketi sonrasında ek bilgi doldurmadan tek tıkla benzersiz giriş QR kodu üretir.',
    icon: <Link2 className="w-4 h-4 text-blue-600 shrink-0" />,
  },
  {
    key: 'masterQrEnabled',
    title: 'Master QR (Sınırsız Geçiş)',
    description:
      'Etkinlik için tanımlanan tek bir QR kod veya görsel kapılarda kullanım hakkı tükenmeden okutulur.',
    icon: <InfinityIcon className="w-4 h-4 text-blue-600 shrink-0" />,
  },
  {
    key: 'bulkImportEnabled',
    title: 'Harici QR Listesi (Excel / CSV Toplu Yükleme)',
    description:
      'Excel, CSV veya Word/metin listesiyle harici üretilmiş QR kodlarını etkinlik biletlerine aktarır.',
    icon: <FileSpreadsheet className="w-4 h-4 text-blue-600 shrink-0" />,
  },
];

export const TicketingMethodsPanel: React.FC<TicketingMethodsPanelProps> = ({
  eventId,
  config,
  onUpdateTicketingSettings,
}) => {
  const [savingKey, setSavingKey] = useState<MethodKey | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    setSavingKey(null);
    setErrorMsg(null);
  }, [eventId]);

  const handleToggle = async (key: MethodKey) => {
    if (savingKey !== null) return;
    const nextValue = !config[key];
    setSavingKey(key);
    setErrorMsg(null);
    try {
      await onUpdateTicketingSettings({ [key]: nextValue });
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : 'Biletlendirme yöntemi güncellenirken bir hata oluştu.'
      );
    } finally {
      setSavingKey(null);
    }
  };

  return (
    <section className="bg-white border border-slate-200 rounded-2xl p-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-4 border-b border-slate-100">
        <div>
          <div className="flex items-center gap-2">
            <SlidersHorizontal className="w-4 h-4 text-blue-600 shrink-0" />
            <h2 className="text-base font-bold text-slate-950">
              Etkinlik Biletlendirme Yöntemleri
            </h2>
          </div>
          <p className="text-xs text-slate-500 mt-0.5">
            Bu etkinlikte hangi giriş ve bilet oluşturma yöntemlerinin aktif olacağını bağımsız olarak seçin.
          </p>
        </div>
        {savingKey !== null && (
          <span className="text-xs font-semibold text-blue-600 whitespace-nowrap">
            Kaydediliyor...
          </span>
        )}
      </div>

      <div className="mt-4 grid grid-cols-1 lg:grid-cols-3 gap-4">
        {METHOD_DESCRIPTORS.map((item) => {
          const enabled = config[item.key];
          const isSaving = savingKey === item.key;

          return (
            <div
              key={item.key}
              className={`rounded-xl border p-4 flex flex-col justify-between gap-4 transition-colors ${
                enabled
                  ? 'border-blue-200 bg-blue-50/30'
                  : 'border-slate-200 bg-slate-50/60'
              }`}
            >
              <div>
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 min-w-0">
                    {item.icon}
                    <h3 className="text-sm font-bold text-slate-950 leading-snug">
                      {item.title}
                    </h3>
                  </div>
                </div>
                <p className="text-xs text-slate-600 mt-2 leading-relaxed">
                  {item.description}
                </p>
              </div>

              <div className="flex items-center justify-between gap-3 pt-3 border-t border-slate-200/70">
                <span
                  className={`text-xs font-semibold ${
                    enabled ? 'text-emerald-700' : 'text-slate-500'
                  }`}
                >
                  {enabled ? 'Durum: Aktif' : 'Durum: Kapalı'}
                </span>

                <button
                  type="button"
                  role="switch"
                  aria-checked={enabled}
                  aria-label={`${item.title} yöntemini ${enabled ? 'kapat' : 'aç'}`}
                  disabled={savingKey !== null}
                  onClick={() => void handleToggle(item.key)}
                  className={`px-3.5 py-1.5 rounded-xl text-xs font-semibold border transition-colors cursor-pointer disabled:opacity-60 whitespace-nowrap ${
                    enabled
                      ? 'bg-emerald-600 text-white border-emerald-600 hover:bg-emerald-700'
                      : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-100'
                  }`}
                >
                  {isSaving
                    ? 'Kaydediliyor...'
                    : enabled
                      ? 'Aktif (Kapat)'
                      : 'Kapalı (Aç)'}
                </button>
              </div>
            </div>
          );
        })}
      </div>

      {errorMsg && (
        <p role="alert" className="mt-4 text-xs font-medium text-rose-600">
          {errorMsg}
        </p>
      )}
    </section>
  );
};
