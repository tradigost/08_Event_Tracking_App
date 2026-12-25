# AGENTS.md — KapıQR Local Agent Guidelines

You are working on **KapıQR — Etkinlik & QR Bilet Yönetimi** as part of a hybrid team led by the Architect (Antigravity). Follow these rules strictly on every task.

## Stack
- React 19 + TypeScript + Vite 8 + Tailwind CSS v4 + PWA (`vite-plugin-pwa`)
- Express backend (`server.ts` / `server/stationCore.ts`) + Vercel Serverless entry (`api/[...route].ts`)
- Firebase Auth + Firestore (`src/services/firebase.ts`, `src/services/firestoreService.ts`)
- Tests: Node built-in test runner via `tsx --test` (`npm test`)

## Hard Rules
1. **Forbidden files (NEVER modify or read secrets from):**
   - `.env`, `.env.local`, `.env.*` (only `.env.example` may be touched if explicitly requested)
   - `firebase-applet-config.json`
   - `firestore.rules` (owned exclusively by the security rules specialist)
   - `security_spec.md`
2. **Scope discipline:** Only edit files explicitly listed in the task card. Do not refactor unrelated code.
3. **Preserve Turkish UI copy:** All user-facing labels, errors, buttons, and placeholders must stay in Turkish.
4. **TypeScript strictness:** No `any` unless unavoidable and documented. Keep types synchronized with `src/types/event.ts` and `firebase-blueprint.json`.
5. **Module size:** Keep new modules focused and under ~350 lines. Extract pure logic into `src/utils/` or `server/` helpers with unit tests when appropriate.
6. **Do not commit or push:** Leave changes unstaged/working tree for the Architect to review via `git diff`.
7. **Lean documentation:** Keep this file under 100 lines. Do not accumulate completed task/plan `.md` files in the repo.
8. **Anti-AI-slop UI:** Avoid generic glassmorphism, neon gradients, nested decorative cards, and badge clutter; keep layouts crisp, scannable, and action-focused.

## Verification Gate
Every task MUST pass before completion:
```bash
npm run verify
```
`npm run verify` runs `tsc --noEmit` (`lint`), all `*.test.ts` suites (`test`), and `vite build` (`build`).
