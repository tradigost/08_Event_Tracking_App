import React, { useState } from 'react';
import {
  Area,
  AreaChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  ArrowRight,
  Camera,
  CloudUpload,
  MapPin,
  Calendar,
} from 'lucide-react';
import {
  EVENT_COVERS,
  type DashboardAnalytics,
  type EventRecord,
  type ScanLogRecord,
  type ScanResultType,
  type ScannerCredential,
} from '../types/event';
import { formatShortTimeTr } from '../utils/checkInEngine';

interface OwnerDashboardViewProps {
  event: EventRecord;
  analytics: DashboardAnalytics;
  scans: ScanLogRecord[];
  scanners: ScannerCredential[];
  pendingOfflineCount: number;
  onOpenScanner: () => void;
  onOpenReports: () => void;
  onOpenTickets: () => void;
}

const RESULT_TEXT: Record<ScanResultType, { label: string; colorClass: string }> = {
  approved: { label: 'Onaylandı', colorClass: 'text-emerald-700' },
  reentry: { label: 'Tekrar Giriş', colorClass: 'text-blue-700' },
  duplicate: { label: 'Mükerrer', colorClass: 'text-amber-700' },
  unauthorized_gate: { label: 'Yetkisiz Kapı', colorClass: 'text-rose-700' },
  invalid: { label: 'Geçersiz', colorClass: 'text-rose-700' },
};

export const OwnerDashboardView: React.FC<OwnerDashboardViewProps> = ({
  event,
  analytics,
  scans,
  scanners,
  pendingOfflineCount,
  onOpenScanner,
  onOpenReports,
  onOpenTickets,
}) => {
  const [coverErr, setCoverErr] = useState(false);
  const cover = EVENT_COVERS[event.coverKey] ?? EVENT_COVERS.stage;
  const activeScannersCount = scanners.filter((s) => s.active).length;

  return (
    <div className="space-y-8">
      {/* Vibrant Editorial Event Hero Banner */}
      <section className="relative rounded-2xl overflow-hidden bg-slate-900 min-h-[210px] flex items-end">
        {!coverErr ? (
          <img
            src={cover.src}
            alt={`${event.title} etkinlik kapak görseli`}
            referrerPolicy="no-referrer"
            onError={() => setCoverErr(true)}
            className="absolute inset-0 w-full h-full object-cover"
          />
        ) : (
          <div className={`absolute inset-0 bg-gradient-to-r ${cover.gradient}`} />
        )}
        <div className="absolute inset-0 bg-gradient-to-r from-slate-950/90 via-slate-950/65 to-slate-950/35" />

        <div className="relative z-10 w-full p-6 sm:p-8 flex flex-col lg:flex-row lg:items-end justify-between gap-6 text-white">
          <div className="space-y-2 max-w-2xl">
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs font-medium text-blue-200">
              <span className="inline-flex items-center gap-1">
                <Calendar className="w-3.5 h-3.5" />
                {event.eventDate}
              </span>
              <span aria-hidden="true">·</span>
              <span className="inline-flex items-center gap-1">
                <MapPin className="w-3.5 h-3.5" />
                {event.venue}
              </span>
              <span aria-hidden="true">·</span>
              <span>Kapasite: {event.capacity.toLocaleString('tr-TR')}</span>
            </div>
            <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight text-white">
              {event.title}
            </h1>
            <p className="text-sm text-slate-200">
              {event.driveBackupEnabled
                ? `Google Drive otomatik yedekleme etkin${
                    event.lastDriveBackupAt
                      ? ` · Son yedek: ${formatShortTimeTr(event.lastDriveBackupAt)}`
                      : ''
                  }`
                : 'Raporlar bölümünden Google Drive otomatik yedeklemeyi etkinleştirebilirsiniz.'}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-3 shrink-0">
            <button
              type="button"
              onClick={onOpenScanner}
              className="px-5 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-500 text-white text-sm font-semibold transition-colors cursor-pointer inline-flex items-center gap-2 whitespace-nowrap"
            >
              <Camera className="w-4 h-4" />
              Hızlı QR Okuyucuyu Aç
            </button>
            <button
              type="button"
              onClick={onOpenReports}
              className="px-4 py-2.5 rounded-xl bg-white/15 hover:bg-white/25 backdrop-blur-xs text-white text-sm font-semibold transition-colors cursor-pointer inline-flex items-center gap-2 whitespace-nowrap"
            >
              <CloudUpload className="w-4 h-4" />
              Drive &amp; Raporlar
            </button>
          </div>
        </div>
      </section>

      {/* Flat 4-Column KPI Strip (No nested card sandwiches, tabular numerals) */}
      <section className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        <div className="bg-white border border-slate-200 rounded-2xl p-5">
          <p className="text-xs font-medium text-slate-500">Katılımcı Giriş / Doluluk</p>
          <div className="flex items-baseline justify-between mt-2">
            <p className="text-3xl font-extrabold font-mono tabular-nums text-slate-950">
              {analytics.checkedInTickets}
              <span className="text-base font-medium text-slate-400">
                /{analytics.totalTickets}
              </span>
            </p>
            <span className="text-sm font-bold font-mono tabular-nums text-blue-600">
              %{analytics.occupancyPercent}
            </span>
          </div>
          <div className="h-2 w-full bg-slate-100 rounded-full overflow-hidden mt-3">
            <div
              className="h-full bg-gradient-to-r from-blue-600 to-indigo-500 rounded-full transition-all duration-300"
              style={{ width: `${Math.min(100, analytics.occupancyPercent)}%` }}
            />
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-2xl p-5">
          <p className="text-xs font-medium text-slate-500">Son 1 Saat Giriş Hızı</p>
          <p className="text-3xl font-extrabold font-mono tabular-nums text-slate-950 mt-2">
            {analytics.lastHourScans}
          </p>
          <p className="text-xs text-slate-500 mt-2">
            Toplam {analytics.approvedScans + analytics.reentryScans} onaylı geçiş
          </p>
        </div>

        <div className="bg-white border border-slate-200 rounded-2xl p-5">
          <p className="text-xs font-medium text-slate-500">Mükerrer / Reddedilen</p>
          <p className="text-3xl font-extrabold font-mono tabular-nums text-rose-600 mt-2">
            {analytics.rejectedScans}
          </p>
          <p className="text-xs text-slate-500 mt-2">
            {analytics.duplicateScans} mükerrer · {analytics.rejectedScans - analytics.duplicateScans} geçersiz/yetkisiz
          </p>
        </div>

        <div className="bg-white border border-slate-200 rounded-2xl p-5">
          <p className="text-xs font-medium text-slate-500">Aktif Görevli &amp; Senkron</p>
          <p className="text-3xl font-extrabold font-mono tabular-nums text-emerald-600 mt-2">
            {activeScannersCount}
            <span className="text-base font-medium text-slate-400">
              /{scanners.length}
            </span>
          </p>
          <p className="text-xs text-slate-500 mt-2">
            {pendingOfflineCount > 0
              ? `${pendingOfflineCount} okuma senkron bekliyor`
              : `${analytics.offlineSyncedCount} çevrimdışı kayıt eşitlendi`}
          </p>
        </div>
      </section>

      {/* Analytics Row: Hourly Arrival Chart + Category Breakdown */}
      <section className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <div className="lg:col-span-7 bg-white border border-slate-200 rounded-2xl p-6">
          <div className="flex items-center justify-between gap-4 mb-5">
            <div>
              <h2 className="text-base font-bold text-slate-950">
                Saatlik Giriş Akışı
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Onaylanan geçişler ve reddedilen denemelerin saat bazlı dağılımı
              </p>
            </div>
            <div className="flex items-center gap-4 text-xs text-slate-600">
              <span className="inline-flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-xs bg-blue-600" />
                Onaylı
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-xs bg-rose-500" />
                Reddedilen
              </span>
            </div>
          </div>

          {analytics.hourlyFlow.length === 0 ? (
            <div className="h-60 flex flex-col items-center justify-center text-center border border-dashed border-slate-200 rounded-xl p-6">
              <p className="text-sm font-semibold text-slate-800">
                Henüz saatlik okuma verisi oluşmadı
              </p>
              <p className="text-xs text-slate-500 mt-1 max-w-sm">
                Bilet ekleyip QR okuyucudan ilk okutmayı yaptığınızda canlı grafik burada çizilir.
              </p>
              <button
                type="button"
                onClick={analytics.totalTickets === 0 ? onOpenTickets : onOpenScanner}
                className="mt-4 px-4 py-2 rounded-lg bg-slate-900 text-white text-xs font-semibold hover:bg-slate-800 transition-colors cursor-pointer"
              >
                {analytics.totalTickets === 0 ? 'Bilet Oluşturmaya Geç' : 'QR Okumayı Başlat'}
              </button>
            </div>
          ) : (
            <div className="h-60 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart
                  data={analytics.hourlyFlow}
                  margin={{ top: 8, right: 8, left: -16, bottom: 0 }}
                >
                  <defs>
                    <linearGradient id="approvedFill" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="5%" stopColor="#2563EB" stopOpacity={0.28} />
                      <stop offset="95%" stopColor="#2563EB" stopOpacity={0.02} />
                    </linearGradient>
                  </defs>
                  <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" vertical={false} />
                  <XAxis
                    dataKey="hour"
                    tick={{ fontSize: 12, fill: '#64748B' }}
                    axisLine={false}
                    tickLine={false}
                  />
                  <YAxis
                    allowDecimals={false}
                    tick={{ fontSize: 12, fill: '#64748B' }}
                    axisLine={false}
                    tickLine={false}
                  />
                  <Tooltip
                    contentStyle={{
                      borderRadius: '12px',
                      border: '1px solid #E2E8F0',
                      fontSize: '12px',
                    }}
                  />
                  <Area
                    type="monotone"
                    dataKey="approved"
                    name="Onaylı Geçiş"
                    stroke="#2563EB"
                    strokeWidth={2.5}
                    fill="url(#approvedFill)"
                  />
                  <Area
                    type="monotone"
                    dataKey="rejected"
                    name="Reddedilen"
                    stroke="#F43F5E"
                    strokeWidth={2}
                    fillOpacity={0}
                  />
                </AreaChart>
              </ResponsiveContainer>
            </div>
          )}
        </div>

        <div className="lg:col-span-5 bg-white border border-slate-200 rounded-2xl p-6 flex flex-col justify-between">
          <div>
            <h2 className="text-base font-bold text-slate-950">
              Kategori Bazlı Doluluk
            </h2>
            <p className="text-xs text-slate-500 mt-0.5 mb-5">
              Bilet türlerine göre kapıdan giriş yapan katılımcılar
            </p>

            <div className="space-y-4">
              {analytics.categoryBreakdown.map((item) => (
                <div key={item.category}>
                  <div className="flex items-center justify-between text-sm mb-1.5">
                    <span className="font-semibold text-slate-800">{item.category}</span>
                    <span className="font-mono tabular-nums text-xs text-slate-600">
                      {item.checkedIn} / {item.total} (%{item.percent})
                    </span>
                  </div>
                  <div className="h-2.5 w-full bg-slate-100 rounded-full overflow-hidden">
                    <div
                      className="h-full rounded-full transition-all duration-300"
                      style={{
                        width: `${Math.min(100, item.percent)}%`,
                        backgroundColor: item.color,
                      }}
                    />
                  </div>
                </div>
              ))}
            </div>
          </div>

          <div className="mt-6 pt-4 border-t border-slate-100 flex items-center justify-between text-xs">
            <span className="text-slate-500">
              En yoğun kapı:{' '}
              <strong className="text-slate-800">
                {analytics.scannerPerformance[0]?.gateName ?? 'Henüz veri yok'}
              </strong>
            </span>
            <button
              type="button"
              onClick={onOpenReports}
              className="text-blue-600 hover:text-blue-700 font-semibold inline-flex items-center gap-1 cursor-pointer"
            >
              Tüm Raporlar
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      </section>

      {/* Live QR Check-In Feed */}
      <section className="bg-white border border-slate-200 rounded-2xl overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-100 flex items-center justify-between gap-4">
          <div>
            <h2 className="text-base font-bold text-slate-950">Canlı QR Okuma Akışı</h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Tüm kapılardan ve görevli cihazlarından gelen son okuma kayıtları
            </p>
          </div>
          <span className="text-xs font-mono tabular-nums text-slate-500">
            Son {Math.min(10, scans.length)} / {scans.length} kayıt
          </span>
        </div>

        {scans.length === 0 ? (
          <div className="px-6 py-12 text-center text-sm text-slate-500">
            Henüz QR okuma kaydı bulunmuyor. QR Tarayıcı ekranından ilk bileti okutun.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-100 text-xs font-semibold text-slate-500 bg-slate-50/70">
                  <th className="py-3 px-6">Saat</th>
                  <th className="py-3 px-4">Katılımcı &amp; Kod</th>
                  <th className="py-3 px-4">Kategori</th>
                  <th className="py-3 px-4">Görevli · Kapı</th>
                  <th className="py-3 px-4">Sonuç</th>
                  <th className="py-3 px-6 text-right">Kaynak</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-sm">
                {scans.slice(0, 10).map((s) => (
                  <tr key={s.id} className="hover:bg-slate-50/60 transition-colors">
                    <td className="py-3 px-6 font-mono tabular-nums text-xs text-slate-600 whitespace-nowrap">
                      {formatShortTimeTr(s.scannedAtIso)}
                    </td>
                    <td className="py-3 px-4">
                      <p className="font-semibold text-slate-900">
                        {s.holderName || 'Tanımsız Bilet'}
                      </p>
                      <p className="text-xs font-mono text-slate-500">{s.ticketCode}</p>
                    </td>
                    <td className="py-3 px-4 text-slate-700 whitespace-nowrap">
                      {s.category}
                    </td>
                    <td className="py-3 px-4 text-slate-600 text-xs">
                      <span className="font-medium text-slate-800">{s.scannerName}</span>
                      <span aria-hidden="true"> · </span>
                      <span>{s.gateName}</span>
                    </td>
                    <td className="py-3 px-4 whitespace-nowrap">
                      <span className={`text-xs font-bold ${RESULT_TEXT[s.result].colorClass}`}>
                        {RESULT_TEXT[s.result].label}
                      </span>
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
