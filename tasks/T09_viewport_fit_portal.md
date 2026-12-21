# Task T09: Fit `SignedOutPortal.tsx` cleanly inside a single viewport (`100dvh`)

## Goal
Tighten the vertical rhythm of `src/components/SignedOutPortal.tsx` and move the feature spotlight **in-place** inside the left hero panel so the entire page fits comfortably inside a single laptop/desktop viewport (`1366x768` / `1440x900` / `1920x1080`) with zero vertical overflow, both before and after clicking any top-bar item.

## Target File
- `src/components/SignedOutPortal.tsx`

## Requirements
1. **Clean imports**: Remove unused `useEffect` and `XCircle` imports if unused.
2. **Root container**: Change `min-h-screen` to `min-h-dvh bg-slate-50 flex flex-col overflow-x-hidden`.
3. **Compact Header (`<header>`)**:
   - Change header inner height from `h-16` to `h-14` (`px-4 sm:px-6`).
   - Add `cursor-pointer` to the logo and nav buttons.
   - Keep the mobile scrollable strip compact (`py-1.5 px-4`).
4. **Add concise `shortDesc` to each `FEATURE_MAP` entry** (for the 4 compact bottom cards):
   - `scanner.shortDesc`: `'Arka planda kesintisiz hazır bekler.'`
   - `codes.shortDesc`: `'E-postasız kod ve şifreyle giriş.'`
   - `offline.shortDesc`: `'İnternet kesilse de okutur, eşitler.'`
   - `drive.shortDesc`: `'Otomatik Drive, Sheets ve Excel/PDF.'`
5. **Compact `<main>` & Grid**:
   - `<main>`: `flex-1 flex items-center max-w-7xl w-full mx-auto px-4 sm:px-6 py-4 lg:py-5`
   - Grid: `grid grid-cols-1 lg:grid-cols-12 gap-5 lg:gap-6 items-stretch w-full`
6. **Left Editorial Showcase (`lg:col-span-7`)**:
   - Remove `min-h-[420px] lg:min-h-[460px]`. Use `relative rounded-2xl overflow-hidden bg-slate-900 flex flex-col justify-between p-5 sm:p-6 lg:p-7 text-white`.
   - **Upper area — In-Place Spotlight (ZERO extra page height!)**:
     - When `activeFeature === null`:
       - Kicker: `text-xs sm:text-sm font-semibold text-blue-200 mb-2`
       - Headline: `text-2xl sm:text-3xl lg:text-4xl font-extrabold tracking-tight leading-tight mb-3 max-w-xl`
       - Subtitle: `text-sm sm:text-base text-slate-100 max-w-xl leading-relaxed`
     - When `activeFeature !== null`:
       - Render a crisp translucent dark spotlight card **in place of the headline/subtitle**:
         `id="ozellikler-detay"` with `bg-slate-950/65 backdrop-blur-sm border border-white/15 rounded-xl p-4 sm:p-5 space-y-3`
       - Show feature icon + title (`text-xl font-bold text-white`) + `description` (`text-sm text-slate-100`) + 3 `highlights` (`CheckCircle2` green/emerald icon + `text-xs sm:text-sm text-slate-100`) + primary CTA button (`setAuthTab(selected.targetTab)`, focuses `#scanner-access-code` if `'scanner'`) + secondary button **`Genel Bakışa Dön`** (`setActiveFeature(null)`).
   - **Lower area — 4 Compact Feature Cards (`#ozellikler`)**:
     - `grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-4 mt-4 border-t border-white/15`
     - Each button: `text-left flex items-start gap-2.5 p-3 rounded-xl transition-all cursor-pointer`
     - Active: `ring-2 ring-blue-400 bg-white/15`, Inactive: `bg-white/5 hover:bg-white/10`.
     - Inside each button render `feature.title` (`text-sm font-semibold text-white`) and **`feature.shortDesc`** (`text-xs text-slate-200 mt-0.5 line-clamp-1`) — NOT the long `description`!
7. **Right Auth Portal (`#giris-paneli`, `lg:col-span-5`)**:
   - **REMOVE** the misplaced `{activeFeature && <div id="ozellikler-detay">...</div>}` block from inside `#giris-paneli`!
   - Tighten padding/margins: `p-5 sm:p-6`, heading block `mb-4`, segmented tabs `mb-5`, owner/scanner content `space-y-4`, benefits box `p-4 space-y-2`, footer `mt-5 pt-4`.
8. **`selectFeature(key)`**:
   - Call `setActiveFeature(key)` and `setAuthTab(FEATURE_MAP[key].targetTab)`.
   - Only scroll `#ozellikler-detay` into view on mobile viewports (`if (window.innerWidth < 1024)`), so desktop stays perfectly anchored in 1 screen.
9. Keep ALL existing auth logic, Google Sign-In button, scanner validation, and Turkish copy intact.
10. **Verification**: `npm run verify` MUST pass cleanly.
