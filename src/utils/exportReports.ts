import type {
  DashboardAnalytics,
  EventRecord,
  ScanLogRecord,
  ScanResultType,
  TicketRecord,
} from '../types/event';

const RESULT_LABELS: Record<ScanResultType, string> = {
  approved: 'Onaylandı',
  reentry: 'Tekrar Giriş',
  duplicate: 'Mükerrer',
  invalid: 'Geçersiz',
  unauthorized_gate: 'Yetkisiz Kapı',
};

const TICKET_STATUS_LABELS: Record<TicketRecord['status'], string> = {
  valid: 'Bekliyor',
  checked_in: 'Giriş Yaptı',
  revoked: 'İptal',
};

function formatDateTimeTr(iso: string): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString('tr-TR', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });
}

function safeFileSlug(title: string): string {
  return (
    title
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[^a-zA-Z0-9]+/g, '_')
      .replace(/^_+|_+$/g, '')
      .slice(0, 40) || 'Etkinlik'
  );
}

/**
 * Normalizes Turkish characters not supported by jsPDF's built-in Latin-1 Helvetica
 * so exported PDFs stay 100% crisp and legible offline without garbled glyphs.
 */
function pdfSafeTr(text: string): string {
  return text
    .replace(/ğ/g, 'g')
    .replace(/Ğ/g, 'G')
    .replace(/ş/g, 's')
    .replace(/Ş/g, 'S')
    .replace(/ı/g, 'i')
    .replace(/İ/g, 'I')
    .replace(/—/g, '-')
    .replace(/·/g, '|');
}

export async function exportEventReportExcel(params: {
  event: EventRecord;
  analytics: DashboardAnalytics;
  scans: ScanLogRecord[];
  tickets: TicketRecord[];
}): Promise<void> {
  const XLSX = await import('xlsx');
  const wb = XLSX.utils.book_new();

  // Sheet 1: Özet Rapor
  const summaryRows = [
    ['KapıQR Etkinlik Giriş Raporu', ''],
    ['Etkinlik Adı', params.event.title],
    ['Mekan', params.event.venue],
    ['Tarih', params.event.eventDate],
    ['Rapor Oluşturma', formatDateTimeTr(new Date().toISOString())],
    ['', ''],
    ['Genel Metrikler', 'Değer'],
    ['Toplam Aktif Bilet', params.analytics.totalTickets],
    ['Giriş Yapan Katılımcı', params.analytics.checkedInTickets],
    ['Doluluk Oranı (%)', `${params.analytics.occupancyPercent}%`],
    ['Toplam QR Okuma', params.analytics.totalScans],
    ['Onaylanan Giriş', params.analytics.approvedScans],
    ['Tekrar Giriş', params.analytics.reentryScans],
    ['Mükerrer / Reddedilen', params.analytics.rejectedScans],
    ['Çevrimdışı Senkronize Edilen', params.analytics.offlineSyncedCount],
    ['', ''],
    ['Kategori Dağılımı', 'Giriş / Toplam (%)'],
    ...params.analytics.categoryBreakdown.map((c) => [
      c.category,
      `${c.checkedIn} / ${c.total} (%${c.percent})`,
    ]),
  ];
  const summarySheet = XLSX.utils.aoa_to_sheet(summaryRows);
  summarySheet['!cols'] = [{ wch: 30 }, { wch: 36 }];
  XLSX.utils.book_append_sheet(wb, summarySheet, 'Özet Rapor');

  // Sheet 2: QR Okuma Kayıtları
  const scanRows = params.scans.map((s) => ({
    'Tarih / Saat': formatDateTimeTr(s.scannedAtIso),
    'Bilet Kodu': s.ticketCode,
    'Katılımcı': s.holderName || '—',
    'Kategori': s.category,
    'Sonuç': RESULT_LABELS[s.result] ?? s.result,
    'Açıklama': s.reason,
    'Görevli': s.scannerName,
    'Kapı': s.gateName,
    'Yöntem': s.source === 'camera' ? 'Kamera QR' : 'Manuel Kod',
    'Senkron': s.offlineSynced ? 'Çevrimdışı Senkron' : 'Canlı',
  }));
  const scansSheet = XLSX.utils.json_to_sheet(
    scanRows.length > 0
      ? scanRows
      : [{ Bilgi: 'Henüz QR okuma kaydı bulunmuyor.' }]
  );
  scansSheet['!cols'] = [
    { wch: 20 },
    { wch: 18 },
    { wch: 24 },
    { wch: 14 },
    { wch: 16 },
    { wch: 38 },
    { wch: 20 },
    { wch: 16 },
    { wch: 12 },
    { wch: 18 },
  ];
  XLSX.utils.book_append_sheet(wb, scansSheet, 'QR Okuma Kayıtları');

  // Sheet 3: Katılımcı & Bilet Listesi
  const ticketRows = params.tickets.map((t) => ({
    'Bilet Kodu': t.code,
    'Katılımcı Adı': t.holderName,
    'Kategori': t.category,
    'Kapı': t.gate,
    'Durum': TICKET_STATUS_LABELS[t.status],
    'Geçiş Sayısı': t.checkInCount,
    'Son Giriş': formatDateTimeTr(t.lastCheckedInAt),
    'Okuyan Görevli': t.lastScannerName || '—',
  }));
  const ticketsSheet = XLSX.utils.json_to_sheet(
    ticketRows.length > 0
      ? ticketRows
      : [{ Bilgi: 'Henüz bilet tanımlanmamış.' }]
  );
  ticketsSheet['!cols'] = [
    { wch: 18 },
    { wch: 26 },
    { wch: 16 },
    { wch: 16 },
    { wch: 14 },
    { wch: 12 },
    { wch: 20 },
    { wch: 22 },
  ];
  XLSX.utils.book_append_sheet(wb, ticketsSheet, 'Katılımcı Listesi');

  const fileName = `KapiQR_${safeFileSlug(params.event.title)}_Rapor.xlsx`;
  XLSX.writeFile(wb, fileName);
}

export async function exportEventReportPdf(params: {
  event: EventRecord;
  analytics: DashboardAnalytics;
  scans: ScanLogRecord[];
}): Promise<void> {
  const [{ jsPDF }, { default: autoTable }] = await Promise.all([
    import('jspdf'),
    import('jspdf-autotable'),
  ]);
  const doc = new jsPDF({ orientation: 'landscape', unit: 'pt', format: 'a4' });

  // Header band
  doc.setFillColor(15, 23, 42);
  doc.rect(0, 0, doc.internal.pageSize.getWidth(), 78, 'F');

  doc.setTextColor(255, 255, 255);
  doc.setFontSize(18);
  doc.setFont('helvetica', 'bold');
  doc.text(pdfSafeTr(`KapiQR | ${params.event.title}`), 36, 36);

  doc.setFontSize(10);
  doc.setFont('helvetica', 'normal');
  doc.setTextColor(203, 213, 225);
  doc.text(
    pdfSafeTr(
      `Mekan: ${params.event.venue}  |  Tarih: ${params.event.eventDate}  |  Olusturma: ${formatDateTimeTr(new Date().toISOString())}`
    ),
    36,
    56
  );

  // KPI summary boxes
  const kpis = [
    {
      label: 'Giris / Bilet',
      value: `${params.analytics.checkedInTickets} / ${params.analytics.totalTickets} (%${params.analytics.occupancyPercent})`,
    },
    { label: 'Toplam QR Okuma', value: String(params.analytics.totalScans) },
    { label: 'Onaylanan + Tekrar', value: String(params.analytics.approvedScans + params.analytics.reentryScans) },
    { label: 'Reddedilen / Mukerrer', value: String(params.analytics.rejectedScans) },
    { label: 'Cevrimdisi Senkron', value: String(params.analytics.offlineSyncedCount) },
  ];

  let x = 36;
  const boxW = 148;
  for (const kpi of kpis) {
    doc.setFillColor(248, 250, 252);
    doc.setDrawColor(226, 232, 240);
    doc.roundedRect(x, 96, boxW, 52, 6, 6, 'FD');
    doc.setFontSize(8.5);
    doc.setTextColor(100, 116, 139);
    doc.text(pdfSafeTr(kpi.label), x + 12, 114);
    doc.setFontSize(13);
    doc.setFont('helvetica', 'bold');
    doc.setTextColor(15, 23, 42);
    doc.text(pdfSafeTr(kpi.value), x + 12, 136);
    doc.setFont('helvetica', 'normal');
    x += boxW + 10;
  }

  // Category breakdown table
  autoTable(doc, {
    startY: 166,
    head: [['Kategori', 'Toplam Bilet', 'Giris Yapan', 'Doluluk']],
    body: params.analytics.categoryBreakdown.map((c) => [
      pdfSafeTr(c.category),
      String(c.total),
      String(c.checkedIn),
      `%${c.percent}`,
    ]),
    theme: 'grid',
    headStyles: { fillColor: [37, 99, 235], textColor: 255, fontSize: 9 },
    styles: { fontSize: 8.5, cellPadding: 6 },
    margin: { left: 36, right: 36 },
  });

  const afterCatY = (doc as unknown as { lastAutoTable?: { finalY?: number } }).lastAutoTable?.finalY ?? 260;

  // Scan logs table
  doc.setFontSize(11);
  doc.setFont('helvetica', 'bold');
  doc.setTextColor(15, 23, 42);
  doc.text(pdfSafeTr(`QR Okuma Kayitlari (${params.scans.length})`), 36, afterCatY + 24);

  autoTable(doc, {
    startY: afterCatY + 34,
    head: [['Saat', 'Bilet Kodu', 'Katilimci', 'Kategori', 'Sonuc', 'Gorevli / Kapi', 'Mod']],
    body:
      params.scans.length > 0
        ? params.scans.map((s) => [
            pdfSafeTr(formatDateTimeTr(s.scannedAtIso)),
            pdfSafeTr(s.ticketCode),
            pdfSafeTr(s.holderName || '-'),
            pdfSafeTr(s.category),
            pdfSafeTr(RESULT_LABELS[s.result] ?? s.result),
            pdfSafeTr(`${s.scannerName} (${s.gateName})`),
            pdfSafeTr(s.offlineSynced ? 'Cevrimdisi' : 'Canli'),
          ])
        : [['-', '-', 'Henuz kayit yok', '-', '-', '-', '-']],
    theme: 'striped',
    headStyles: { fillColor: [15, 23, 42], textColor: 255, fontSize: 8.5 },
    styles: { fontSize: 8, cellPadding: 5 },
    margin: { left: 36, right: 36 },
  });

  const fileName = `KapiQR_${safeFileSlug(params.event.title)}_Rapor.pdf`;
  doc.save(fileName);
}
