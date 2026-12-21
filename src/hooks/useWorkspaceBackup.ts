import React from 'react';
import type {
  DashboardAnalytics,
  DriveBackupFile,
  EventRecord,
  ScanLogRecord,
  ScannerCredential,
  TicketRecord,
} from '../types/event';
import {
  updateEventDriveSettings,
  updateEventSheetsSettings,
} from '../services/firestoreService';
import {
  DriveAuthExpiredError,
  listDriveBackupFiles,
  uploadEventBackupToDrive,
} from '../services/driveBackupService';
import { syncEventToSpreadsheet } from '../services/sheetsSyncService';
import { refreshDriveAccessToken } from '../services/firebase';

export function useWorkspaceBackup(params: {
  activeEvent: EventRecord | null;
  activeTab: string;
  driveToken: string | null;
  setDriveToken: (token: string | null) => void;
  isOffline: boolean;
  tickets: TicketRecord[];
  scanners: ScannerCredential[];
  combinedScans: ScanLogRecord[];
  analytics: DashboardAnalytics;
  showToast: (msg: string) => void;
}) {
  const {
    activeEvent,
    activeTab,
    driveToken,
    setDriveToken,
    isOffline,
    tickets,
    scanners,
    combinedScans,
    analytics,
    showToast,
  } = params;

  const [driveFiles, setDriveFiles] = React.useState<DriveBackupFile[]>([]);
  const [driveLoading, setDriveLoading] = React.useState(false);
  const [driveBackingUp, setDriveBackingUp] = React.useState(false);
  const [driveError, setDriveError] = React.useState<string | null>(null);
  const [sheetsSyncing, setSheetsSyncing] = React.useState(false);
  const [sheetsError, setSheetsError] = React.useState<string | null>(null);

  const lastBackedScanCountRef = React.useRef<number>(0);
  const lastSheetFingerprintRef = React.useRef<string>('');

  const loadDriveFiles = React.useCallback(async () => {
    if (!driveToken || !activeEvent) {
      setDriveFiles([]);
      return;
    }
    setDriveLoading(true);
    setDriveError(null);
    try {
      const files = await listDriveBackupFiles(activeEvent.id);
      setDriveFiles(files);
    } catch (err) {
      if (err instanceof DriveAuthExpiredError) {
        setDriveToken(null);
        setDriveError(err.message);
      } else {
        setDriveError(
          err instanceof Error ? err.message : 'Google Drive dosyaları okunamadı.'
        );
      }
    } finally {
      setDriveLoading(false);
    }
  }, [driveToken, activeEvent]);

  const performDriveBackup = React.useCallback(
    async (silent = false) => {
      if (!activeEvent || !driveToken) return;
      setDriveBackingUp(true);
      setDriveError(null);
      try {
        const existingBackup = driveFiles[0];
        const { file, folderId } = await uploadEventBackupToDrive({
          event: activeEvent,
          tickets,
          scanners,
          scans: combinedScans,
          existingFileId: existingBackup?.id,
        });
        await updateEventDriveSettings(activeEvent.id, {
          driveBackupEnabled: activeEvent.driveBackupEnabled,
          driveFolderId: folderId,
          lastDriveBackupAt: new Date().toISOString(),
        });
        setDriveFiles((prev) => [file, ...prev.filter((f) => f.id !== file.id)]);
        if (!silent) {
          showToast(`Google Drive yedeği güncellendi: ${file.name}`);
        }
      } catch (err) {
        if (err instanceof DriveAuthExpiredError) {
          setDriveToken(null);
          setDriveError(err.message);
        } else {
          setDriveError(
            err instanceof Error ? err.message : 'Google Drive yedeklemesi başarısız oldu.'
          );
        }
      } finally {
        setDriveBackingUp(false);
      }
    },
    [activeEvent, driveToken, driveFiles, tickets, scanners, combinedScans, showToast]
  );

  const performSheetsSync = React.useCallback(
    async (silent = false, overrideSpreadsheet?: { id: string; url: string; enabled: boolean }) => {
      if (!activeEvent || !driveToken) return;
      const targetId = overrideSpreadsheet?.id ?? activeEvent.spreadsheetId ?? '';
      const targetUrl = overrideSpreadsheet?.url ?? activeEvent.spreadsheetUrl ?? '';
      const targetEnabled =
        overrideSpreadsheet?.enabled ?? Boolean(activeEvent.sheetsSyncEnabled);
      if (!targetId) return;

      setSheetsSyncing(true);
      setSheetsError(null);
      try {
        const { syncedAtIso } = await syncEventToSpreadsheet({
          spreadsheetId: targetId,
          event: activeEvent,
          analytics,
          tickets,
          scans: combinedScans,
        });
        await updateEventSheetsSettings(activeEvent.id, {
          sheetsSyncEnabled: targetEnabled,
          spreadsheetId: targetId,
          spreadsheetUrl: targetUrl,
          lastSheetsSyncAt: syncedAtIso,
        });
        if (!silent) {
          showToast('Google Sheets canlı tablosu güncellendi.');
        }
      } catch (err) {
        if (err instanceof DriveAuthExpiredError) {
          setDriveToken(null);
          setSheetsError(err.message);
        } else {
          setSheetsError(
            err instanceof Error ? err.message : 'Google Sheets senkronizasyonu başarısız oldu.'
          );
        }
      } finally {
        setSheetsSyncing(false);
      }
    },
    [activeEvent, driveToken, analytics, tickets, combinedScans, showToast]
  );

  const handleReconnectDrive = React.useCallback(async () => {
    try {
      const token = await refreshDriveAccessToken();
      setDriveToken(token);
      setDriveError(null);
      setSheetsError(null);
      showToast('Google Drive ve Sheets bağlantısı yenilendi.');
    } catch {
      setDriveError('Google Workspace bağlantısı yenilenemedi.');
    }
  }, [setDriveToken, showToast]);

  // Load Drive files when reports tab is active
  React.useEffect(() => {
    if (activeTab === 'reports' && driveToken && activeEvent) {
      void loadDriveFiles();
    }
  }, [activeTab, driveToken, activeEvent, loadDriveFiles]);

  // Automatic Drive Backup (debounced when owner enabled auto-backup)
  React.useEffect(() => {
    if (
      !activeEvent ||
      !activeEvent.driveBackupEnabled ||
      !driveToken ||
      isOffline ||
      combinedScans.length === 0 ||
      combinedScans.length === lastBackedScanCountRef.current
    ) {
      return;
    }

    const timer = window.setTimeout(() => {
      lastBackedScanCountRef.current = combinedScans.length;
      void performDriveBackup(true);
    }, 15000);

    return () => window.clearTimeout(timer);
  }, [activeEvent, driveToken, isOffline, combinedScans.length, performDriveBackup]);

  // Automatic Google Sheets Live Sync (debounced when owner enabled live sync)
  React.useEffect(() => {
    const fingerprint = `${activeEvent?.id ?? ''}:${tickets.length}:${combinedScans.length}`;
    if (
      !activeEvent ||
      !activeEvent.sheetsSyncEnabled ||
      !activeEvent.spreadsheetId ||
      !driveToken ||
      isOffline ||
      (tickets.length === 0 && combinedScans.length === 0) ||
      fingerprint === lastSheetFingerprintRef.current
    ) {
      return;
    }

    const timer = window.setTimeout(() => {
      lastSheetFingerprintRef.current = fingerprint;
      void performSheetsSync(true);
    }, 12000);

    return () => window.clearTimeout(timer);
  }, [activeEvent, driveToken, isOffline, tickets.length, combinedScans.length, performSheetsSync]);

  return {
    driveFiles,
    setDriveFiles,
    driveLoading,
    driveBackingUp,
    driveError,
    setDriveError,
    sheetsSyncing,
    setSheetsSyncing,
    sheetsError,
    setSheetsError,
    loadDriveFiles,
    performDriveBackup,
    performSheetsSync,
    handleReconnectDrive,
  };
}
