# Task T08: Make the top navigation bar in `SignedOutPortal.tsx` interactive

## Goal
In `src/components/SignedOutPortal.tsx`, the 4 top-bar links (`QR Tarayıcı`, `Yetki Kodları`, `Çevrimdışı Mod`, `Drive Yedekleme`) are currently dead `<a href="#ozellikler">` anchors. Convert them into real interactive feature controls that highlight the selected feature, open a detailed feature spotlight panel, and switch the right-hand auth tab (`Etkinlik Sahibi` vs `QR Okuyucu (Kod)`).

## Target File
- `src/components/SignedOutPortal.tsx`

## Requirements
1. Define a typed feature catalog inside `SignedOutPortal.tsx`:
   - `type FeatureKey = 'scanner' | 'codes' | 'offline' | 'drive';`
   - Four entries (`scanner`, `codes`, `offline`, `drive`) with:
     - `label` (exact top-bar text: `'QR Tarayıcı'`, `'Yetki Kodları'`, `'Çevrimdışı Mod'`, `'Drive Yedekleme'`)
     - `title` (Turkish heading)
     - `description` (concise Turkish paragraph)
     - `highlights` (array of 3 concrete Turkish capability strings)
     - `targetTab` (`'scanner'` for `scanner` and `codes`, `'owner'` for `offline` and `drive`)
     - `ctaLabel`:
       - `scanner`: `'QR Okuyucu ile Giriş Yap'`
       - `codes`: `'Görevli Kodunu Gir'`
       - `offline`: `'Etkinlik Sahibi Olarak Giriş Yap'`
       - `drive`: `'Google ile Bağlan'`
2. Add state: `const [activeFeature, setActiveFeature] = useState<FeatureKey | null>(null);`.
3. Helper `selectFeature(key: FeatureKey)`:
   - Calls `setActiveFeature(key)`.
   - Syncs the auth tab: `setAuthTab(FEATURE_MAP[key].targetTab)`.
   - After a tick (`requestAnimationFrame`), smoothly scrolls `#ozellikler-detay` into view (`behavior: 'smooth', block: 'nearest'`).
4. **Header navigation (`<header>`)**:
   - Clicking the `KapıQR` logo resets `setActiveFeature(null)` and scrolls smoothly to top.
   - Replace the 4 `<a href="#ozellikler">` links with `<button type="button">` buttons calling `selectFeature(key)`.
   - Give the active button `aria-pressed={activeFeature === key}` and clear active styling (`text-blue-700 bg-blue-50 px-3 py-1.5 rounded-lg` when active; `text-slate-600 hover:text-slate-950 px-3 py-1.5 rounded-lg hover:bg-slate-100` when inactive).
   - Add a clean scrollable mobile strip (`md:hidden flex items-center gap-2 overflow-x-auto px-4 pb-3 border-t border-slate-100 pt-2`) so the 4 tabs work on mobile too.
5. **Hero feature cards (`#ozellikler`)**:
   - Convert the 4 cards from static `<div>` to clickable `<button type="button">` cards calling `selectFeature(key)`.
   - Highlight the active card with `ring-2 ring-blue-400 bg-white/15` vs `bg-white/5 hover:bg-white/10`, with subtle padding and rounded-xl transitions.
6. **Feature spotlight panel (`id="ozellikler-detay"`)**:
   - Render below the hero/auth grid inside `<main>` whenever `activeFeature !== null`:
     - Clean white card (`mt-8 bg-white border border-slate-200 rounded-2xl p-6 shadow-xs`) with:
       - Feature icon + Turkish title + description
       - 3 capability bullet items (with `CheckCircle2` or colored dot)
       - Primary CTA button calling `setAuthTab(selected.targetTab)`, scrolling `#giris-paneli` into view, and focusing `#scanner-access-code` if `selected.targetTab === 'scanner'`
       - Close button (`Kapat`) calling `setActiveFeature(null)`
7. Keep ALL existing auth logic, Turkish copy, validation, `PWAInstallButton`, and `Görevli Girişi` button 100% intact.
8. **Verification**: `npm run verify` MUST pass cleanly.
