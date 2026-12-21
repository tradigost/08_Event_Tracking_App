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

## Roadmap
- **Faz 0 — Infrastructure & Pilot:** Local agent bridge (`scripts/run-local-coder.ps1`), `muse-glimmer-1.5:latest`, `npm run verify`, pilot fix on `vite.config.ts`.
- **Faz 1 — Monolith Decomposition & Performance:** Split `src/App.tsx` (1,266 lines) into domain hooks, split `server/stationCore.ts` (910 lines) into modular routes/store/auth + API tests, reduce 2.48 MB bundle via lazy loading.
- **Faz 2 — Scale & Reliability:** Paginate Firestore ticket queries past `limit(500)`.
- **Faz 3 — Product Features:** User-defined features executed via the local RTX 3090 team.
