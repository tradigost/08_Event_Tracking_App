# KapıQR — Hybrid Team Architecture (Gemini Architect + RTX 3090 Local Agents)

This project uses a hybrid AI development team designed to minimize cloud Gemini token usage by delegating all coding, refactoring, visual QA, and test/build fix loops to local models running on the **NVIDIA GeForce RTX 3090 (24 GB VRAM)**.

## Team Roster

| Role | Environment / Model | Responsibility | Gemini Token Cost |
|---|---|---|---|
| **Proje Mimarı & Diff Denetçisi** | Antigravity (Cloud — Gemini) | Roadmap, small task cards (`tasks/Txx_*.md`), API/type contracts, final review via `git diff` only | Minimal (~5–10%) |
| **Kıdemli Yerel Mühendis & Görsel QA** (`-Role senior` / `-Role ui-vision`) | RTX 3090 — Ollama `muse-glimmer-1.5:latest` + Aider | Complex multi-file refactors (`App.tsx`, `stationCore.ts`), race-condition/sync bugs, multimodal screenshot UI review & fixes | **0** |
| **Hızlı Yerel Kodlayıcı & Test Döngüsü** (`-Role fast`) | RTX 3090 — Ollama `qwen3-coder:30b` + Aider | Routine components, CRUD routes, fast `lint / test / build` auto-fix loops | **0** |
| **Yerel Derin Analiz Yedeği** (`-Role deep`) | RTX 3090 — Ollama `qwen4-35b-unsloth:latest` + Aider | Heavy root-cause analysis when needed | **0** |
| **Güvenlik Kuralları Uzmanı** | Antigravity (`firestore-rules-author`) | Exclusively `firestore.rules` & critical auth changes (forbidden to local agents) | Only on security tasks |

## RTX 3090 VRAM Policy
- `OLLAMA_MAX_LOADED_MODELS=1` — keep **one model loaded at a time** to avoid RAM offload and swap stalls.
- `OLLAMA_FLASH_ATTENTION=1` and `OLLAMA_KV_CACHE_TYPE=q8_0` — maximize context headroom inside 24 GB VRAM (`num_ctx: 32768`).
- `OLLAMA_KEEP_ALIVE=15m` — keep the active model warm across consecutive tasks in the same phase.

## 4-Step Execution Loop
1. **Task Card:** Architect writes a focused `tasks/Txx_*.md` targeting 2–4 files with explicit acceptance criteria.
2. **Local Run (0 Gemini tokens):**
   ```powershell
   .\scripts\run-local-coder.ps1 -Role senior -TaskFile tasks\T01_example.md -Files src\path\a.ts,src\path\b.ts
   ```
3. **Auto-Verify Gate:** Aider runs `npm run verify` (`tsc --noEmit` + `npm test` + `vite build`) locally and self-fixes failures.
4. **Surgical Review:** Architect inspects only `git diff` + verification summary, then commits.

## Roadmap & Completion Status
- **Faz 0 — Infrastructure & Pilot (`✅ Tamamlandı`, `2e7e0e1`):** Local agent bridge (`scripts/run-local-coder.ps1`), Ollama `v0.40.25`, `muse-glimmer-1.5:latest` (17.9 GB) + `qwen3-coder:30b` (17.3 GB), `npm run verify`, pilot fix on `vite.config.ts` (`__dirname` → `import.meta.dirname`).
- **Faz 1 — Monolith Decomposition (`✅ Tamamlandı`, `0bd6259`, `5ae1a1a`, `1a52ebf`):**
  - `server/stationCore.ts`: **910 → 38 lines (-96%)** — extracted `types.ts` (98), `store.ts` (131), `auth.ts` (183), `routes/{owner,public,scanner}Routes.ts` (190 / 133 / 209), plus `server/stationCore.test.ts` (unit + HTTP API tests).
  - `src/App.tsx`: **1,266 → 807 lines (-36%)** — extracted `useOwnerAuth.ts` (64), `useEventWorkspace.ts` (237), `useOfflineSync.ts` (199, incl. `useNetworkStatus`), `useWorkspaceBackup.ts` (227).
- **Faz 2 — Bundle Performance & Scale (`✅ Tamamlandı`, `2487982`, `4e1ffb7`):**
  - Main entry bundle `dist/assets/index-*.js`: **2,480.31 kB → 83.47 kB** (`gzip: 24.54 kB`, **-96.6%**).
  - Dynamic imports for `xlsx` (418 kB), `jspdf` (399 kB), `jspdf-autotable` (30 kB); `React.lazy` views + Vite 8 vendor chunking (`vendor-react`, `vendor-qr`, `vendor-charts`, `vendor-firebase`).
  - Scalable Firestore ticket loading past `limit(500)` (`ticketPagination.ts` + 7 unit tests) and 50/page UI pagination with *"Daha fazla bilet yükle (+500)"* in `TicketsManagerView.tsx`.
  - Total test suite: **12 → 24 passing tests** (`npm run verify`: **0 TS errors, 24/24 tests, 614ms build**).
- **Faz 3 — Product Features (`⏳ Sıradaki`):** Ready to receive user-defined product features executed on the RTX 3090 local agent team.
