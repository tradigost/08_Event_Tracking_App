import express, { type Express, type Request, type Response } from 'express';

import { USE_REMOTE_KV } from './store.js';
import { requireOwnerAuth } from './auth.js';
import { registerOwnerRoutes } from './routes/ownerRoutes.js';
import { registerPublicRoutes } from './routes/publicRoutes.js';
import { registerScannerRoutes } from './routes/scannerRoutes.js';
import {
  type StoredEventStation,
  type StoredScanRecord,
  type StoredScannerRecord,
  type StoredTicketRecord,
} from './types.js';

export type {
  StoredEventStation,
  StoredScanRecord,
  StoredScannerRecord,
  StoredTicketRecord,
};
export { hashPasscode, verifyPasscode } from './auth.js';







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
