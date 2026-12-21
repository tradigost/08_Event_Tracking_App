import dotenv from 'dotenv';
import express from 'express';
import http from 'node:http';
import path from 'node:path';
import { createServer as createViteServer } from 'vite';
import { attachApiRoutes } from './server/stationCore';

dotenv.config({ path: '.env.local' });
dotenv.config();

const ROOT_DIR = process.cwd();

async function startServer(): Promise<void> {
  const app = express();
  app.set('trust proxy', 1);
  app.use(express.json({ limit: '4mb' }));

  // Mount shared KapıQR API routes (/api/health, /api/owner/*, /api/scanner/*, /api/public/*)
  attachApiRoutes(app);

  const httpServer = http.createServer(app);

  // Mount Vite middleware in dev or serve built dist in production
  const isProd = process.env.NODE_ENV === 'production';
  if (!isProd) {
    const hmrDisabled = process.env.DISABLE_HMR === 'true';
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: !hmrDisabled,
        ws: hmrDisabled ? false : { server: httpServer },
      },
      appType: 'spa',
    });

    // When HMR is explicitly disabled, serve /@vite/client without initiating a WebSocket connection
    if (hmrDisabled) {
      app.get('/@vite/client', async (_req, res, next) => {
        try {
          const result = await vite.transformRequest('/@vite/client');
          if (!result?.code) {
            next();
            return;
          }
          const patched = result.code
            .replace(
              'transport.connect(createHMRHandler(handleMessage));',
              '/* HMR WebSocket disabled */'
            )
            .replace(
              'throw new SendBeforeConnectError("send was called before connect");',
              'return;'
            );
          res.type('application/javascript').send(patched);
        } catch (err) {
          next(err);
        }
      });

      app.get('/manifest.webmanifest', (_req, res) => {
        res.type('application/manifest+json').json({
          id: '/',
          name: 'KapıQR — Etkinlik & QR Bilet Yönetimi',
          short_name: 'KapıQR',
          description:
            'Kesintisiz kamera QR bilet okuma, yetkili kapı kodları, çevrimdışı senkronizasyon, Google Drive ve Google Sheets bağlantılı etkinlik yönetim sistemi.',
          theme_color: '#0F172A',
          background_color: '#F8FAFC',
          display: 'standalone',
          start_url: '/',
          scope: '/',
          icons: [
            { src: '/pwa-192x192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
            { src: '/pwa-512x512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
            {
              src: '/pwa-maskable-512x512.png',
              sizes: '512x512',
              type: 'image/png',
              purpose: 'maskable',
            },
          ],
        });
      });
    }

    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(ROOT_DIR, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.resolve(distDir, 'index.html'));
    });
  }

  const PORT = Number(process.env.PORT) || 3000;
  httpServer.listen(PORT, '0.0.0.0', () => {
    console.log(`KapıQR server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start KapıQR server:', err);
  process.exit(1);
});
