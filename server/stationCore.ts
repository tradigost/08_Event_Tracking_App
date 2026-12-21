import express, { type Express, type Request, type Response } from 'express';

import { USE_REMOTE_KV } from './store';
import { requireOwnerAuth } from './auth';
import { registerOwnerRoutes } from './routes/ownerRoutes';
import { registerPublicRoutes } from './routes/publicRoutes';
import { registerScannerRoutes } from './routes/scannerRoutes';
import {
  type StoredEventStation,
  type StoredScanRecord,
  type StoredScannerRecord,
  type StoredTicketRecord,
} from './types';

export type {
  StoredEventStation,
  StoredScanRecord,
  StoredScannerRecord,
  StoredTicketRecord,
};
export { hashPasscode, verifyPasscode } from './auth';







export function attachApiRoutes(app: Express): void {
  // Health & storage capability check
  app.get('/api/health', (_req, res) => {
    res.json({
      ok: true,
      storage: USE_REMOTE_KV ? 'kv' : 'local',
    });
  });

  registerOwnerRoutes(app);
  registerPublicRoutes(app);
  registerScannerRoutes(app);
}

export function createApiApp(): Express {
  const app = express();
  app.set('trust proxy', 1);
  app.use(express.json({ limit: '4mb' }));
  attachApiRoutes(app);
  return app;
}
