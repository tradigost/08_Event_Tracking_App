# Task T05b: Lazy-load views in `src/App.tsx` & add Vite 8 vendor chunking in `vite.config.ts`

## Goal
Split heavy view components via `React.lazy` + `<Suspense>` and isolate vendor libraries (`firebase`, `react`, `recharts`) into separate chunks in `vite.config.ts` so the main entry bundle `dist/assets/index-*.js` is **under 500 kB**.

## Target Files
- `src/App.tsx`
- `vite.config.ts`

## Requirements
1. **`src/App.tsx`**:
   - Import `Suspense` and `lazy` from `'react'`.
   - Convert these named-export view components to `lazy(() => import('./components/...').then((m) => ({ default: m.ComponentName })))`:
     - `OwnerDashboardView`
     - `ContinuousQrScanner`
     - `TicketsManagerView`
     - `ScannersPermissionsView`
     - `ReportsAndDriveView`
     - `ScannerTerminalWorkspace`
     - `CreateEventModal`
     - `GuestRegistrationView`
   - Keep `ErrorBoundary`, `ConfirmDialog`, `SignedOutPortal`, and `PWAInstallButton` statically imported for instant first paint.
   - Wrap each lazy component usage (or the tab/modal content area) in `<Suspense fallback={<div className="py-16 text-center text-sm font-medium text-slate-500">Yükleniyor...</div>}>`.
   - Keep ALL Turkish labels and behavior identical.

2. **`vite.config.ts`**:
   - Add `build.chunkSizeWarningLimit: 600` ONLY if needed (prefer genuine chunking!).
   - Add `build.rolldownOptions.output.manualChunks` function separating vendor modules cleanly:
     - `firebase` (`id.includes('node_modules/firebase')` or `id.includes('node_modules/@firebase')`) → `'vendor-firebase'`
     - `recharts` (`id.includes('node_modules/recharts')` or `id.includes('node_modules/d3-')`) → `'vendor-charts'`
     - `react` (`id.includes('node_modules/react')` or `id.includes('node_modules/react-dom')`) → `'vendor-react'`
     - `qr` (`id.includes('node_modules/qrcode')` or `id.includes('node_modules/jsqr')`) → `'vendor-qr'`
   - Do NOT break PWA config (`VitePWA`) or `copy-unbundled-src-assets` plugin.

3. **Verification**: `npm run verify` MUST pass cleanly.
