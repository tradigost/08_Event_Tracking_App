export type OperationalAlertSeverity = 'critical' | 'warning' | 'info';

export interface OperationalAlert {
  id: string;
  severity: OperationalAlertSeverity;
  title: string;
  detail: string;
}

export interface OperationalAlertInput {
  occupancyPercent: number;
  checkedInTickets: number;
  totalTickets: number;
  pendingOfflineCount: number;
  isOffline: boolean;
  lastHourScans: number;
  includeCapacityAlerts?: boolean;
}

export function buildOperationalAlerts(input: OperationalAlertInput): OperationalAlert[] {
  const {
    occupancyPercent,
    checkedInTickets,
    totalTickets,
    pendingOfflineCount,
    isOffline,
    lastHourScans,
    includeCapacityAlerts = true,
  } = input;

  const alerts: OperationalAlert[] = [];

  if (includeCapacityAlerts && totalTickets > 0) {
    if (occupancyPercent >= 100) {
      alerts.push({
        id: 'capacity_full',
        severity: 'critical',
        title: 'Etkinlik kapasitesi doldu (%100)',
        detail: `${checkedInTickets}/${totalTickets} katılımcı giriş yaptı. Yeni girişler için kontrol önerilir.`,
      });
    } else if (occupancyPercent >= 95) {
      alerts.push({
        id: 'capacity_95',
        severity: 'critical',
        title: `Kapasite kritik seviyede (%${occupancyPercent})`,
        detail: `${checkedInTickets}/${totalTickets} bilet okutuldu. Yalnızca ${Math.max(0, totalTickets - checkedInTickets)} kişilik yer kaldı.`,
      });
    } else if (occupancyPercent >= 80) {
      alerts.push({
        id: 'capacity_80',
        severity: 'warning',
        title: `Kapasite %${occupancyPercent} seviyesine ulaştı`,
        detail: `${checkedInTickets}/${totalTickets} katılımcı içeride. Yoğunluk için ek kapı planlayabilirsiniz.`,
      });
    }
  }

  if (pendingOfflineCount >= 50) {
    alerts.push({
      id: 'offline_queue_critical',
      severity: 'critical',
      title: `Çevrimdışı kuyrukta ${pendingOfflineCount} okuma birikti`,
      detail: isOffline
        ? 'İnternet bağlantısı sağlandığında veriler otomatik eşitlenecektir.'
        : 'Biriken okumaları hemen sunucuyla eşitlemek için Eşitle butonuna dokunun.',
    });
  } else if (pendingOfflineCount >= 10) {
    alerts.push({
      id: 'offline_queue_warning',
      severity: 'warning',
      title: `Çevrimdışı kuyrukta ${pendingOfflineCount} okuma bekliyor`,
      detail: isOffline
        ? 'Bağlantı kesik; tüm okumalar cihazda güvenle saklanıyor.'
        : 'Bağlantı aktif; eşitleme otomatik olarak tamamlanacak.',
    });
  }

  if (lastHourScans >= 120) {
    alerts.push({
      id: 'high_throughput',
      severity: 'info',
      title: `Son 1 saatte ${lastHourScans} okutma — kapı akışı yoğun`,
      detail: 'Hızlı akış sürüyor; tüm kapı görevlilerinin tam ekran tarayıcıda olması önerilir.',
    });
  }

  return alerts;
}
