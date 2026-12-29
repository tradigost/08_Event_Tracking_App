import type { ScanResultType } from '../types/event';

export const HAPTICS_STORAGE_KEY = 'kapiqr_haptics_v1';

export function getVibrationPattern(result: ScanResultType): number | number[] {
  if (result === 'approved' || result === 'reentry') {
    return 45;
  }
  return [120, 70, 180];
}

export function triggerScanHaptic(result: ScanResultType, enabled: boolean): boolean {
  if (!enabled) return false;
  if (typeof navigator === 'undefined' || typeof navigator.vibrate !== 'function') {
    return false;
  }
  try {
    return navigator.vibrate(getVibrationPattern(result));
  } catch {
    return false;
  }
}

export function loadHapticsPreference(): boolean {
  try {
    const raw = window.localStorage.getItem(HAPTICS_STORAGE_KEY);
    if (raw === 'false') return false;
    if (raw === 'true') return true;
    return true;
  } catch {
    return true;
  }
}

export function saveHapticsPreference(enabled: boolean): void {
  try {
    window.localStorage.setItem(HAPTICS_STORAGE_KEY, enabled ? 'true' : 'false');
  } catch {
    // Ignore storage errors gracefully
  }
}
