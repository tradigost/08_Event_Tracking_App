import type { Request } from 'express';

export interface FirebaseAppletConfig {
  projectId: string;
}

export interface StoredScannerRecord {
  id: string;
  eventId: string;
  ownerId: string;
  label: string;
  gateName: string;
  accessCode: string;
  passcodeHash: string;
  canScan: boolean;
  canManualCheckIn: boolean;
  canAllowReEntry: boolean;
  canViewLiveStats: boolean;
  allowedCategories: string[];
  active: boolean;
  scanCount: number;
}

export type TicketIssuanceMethod =
  | 'owner'
  | 'bulk_import'
  | 'self_register'
  | 'ms_forms';

export interface StoredMsFormsNonce {
  nonce: string;
  ticketId: string;
}

export interface StoredTicketRecord {
  id: string;
  eventId: string;
  ownerId: string;
  code: string;
  holderName: string;
  category: string;
  gate: string;
  status: 'valid' | 'checked_in' | 'revoked';
  checkInCount: number;
  lastCheckedInAt: string;
  lastScannerName: string;
  syncedToOwner?: boolean;
  issuanceMethod?: TicketIssuanceMethod;
}

export interface StoredScanRecord {
  id: string;
  eventId: string;
  ownerId: string;
  ticketCode: string;
  holderName: string;
  category: string;
  result: 'approved' | 'reentry' | 'duplicate' | 'invalid' | 'unauthorized_gate';
  reason: string;
  scannerId: string;
  scannerName: string;
  gateName: string;
  source: 'camera' | 'manual';
  offlineSynced: boolean;
  scannedAtIso: string;
  syncedToOwner?: boolean;
}

export interface StoredMasterQrRecord {
  code: string;
  sourceType: 'code' | 'image';
  imageName: string;
  scanCount: number;
  updatedAtIso: string;
  lastScannedAtIso: string;
  lastScannerName: string;
}

export interface StoredTicketingConfig {
  msFormsQrEnabled: boolean;
  masterQrEnabled: boolean;
  bulkImportEnabled: boolean;
  msFormsUrl: string;
  msFormsQrLimit: number;
  msFormsQrGeneratedCount: number;
}

export interface StoredEventStation {
  eventId: string;
  ownerId: string;
  eventTitle: string;
  eventVenue: string;
  eventDate: string;
  eventCoverKey: 'stage' | 'summit' | 'gala';
  capacity: number;
  selfRegistrationEnabled: boolean;
  allowedRegistrationCategories: string[];
  masterQr: StoredMasterQrRecord | null;
  msFormsQrEnabled: boolean;
  masterQrEnabled: boolean;
  bulkImportEnabled: boolean;
  msFormsUrl: string;
  msFormsQrLimit: number;
  msFormsQrGeneratedCount: number;
  recentMsFormsNonces?: StoredMsFormsNonce[];
  tickets: StoredTicketRecord[];
  scanners: StoredScannerRecord[];
  scans: StoredScanRecord[];
  pendingGuestTickets: StoredTicketRecord[];
  updatedAtIso: string;
}

export interface ScannerTokenPayload {
  scannerId: string;
  eventId: string;
  ownerId: string;
  accessCode: string;
  exp: number;
}

export interface VerifiedFirebaseUser {
  uid: string;
  email: string;
  emailVerified: boolean;
}

export interface AuthedOwnerRequest extends Request {
  owner?: VerifiedFirebaseUser;
}

export interface AuthedScannerRequest extends Request {
  scannerAuth?: ScannerTokenPayload;
}

export const VALID_CATEGORIES = ['VIP', 'Genel Giriş', 'Sahne Önü', 'Basın / Ekip'] as const;
export const DEFAULT_GATE_MAP: Record<string, string> = {
  VIP: 'VIP Kapısı',
  'Genel Giriş': 'Ana Giriş',
  'Sahne Önü': 'Kuzey Kapısı',
  'Basın / Ekip': 'Basın Kapısı',
};
export const CATEGORY_PREFIX_MAP: Record<string, string> = {
  VIP: 'VIP',
  'Genel Giriş': 'GEN',
  'Sahne Önü': 'SHN',
  'Basın / Ekip': 'BSN',
};
