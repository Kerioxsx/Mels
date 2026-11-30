# CLOSET.EXE

A Y2K-desktop-styled digital wardrobe for everyone. You catalogue clothes you own, build outfits on a flat-lay or collage canvas, and plan looks on a calendar. Everything is private and stays on your device.

This is the **MVP web prototype** (spec §14, Option B): React + TypeScript + Vite. It works in mobile Safari and can be added to the iPhone home screen. No account, server, API key or AI service is needed.

## Quick start

```bash
npm install
npm run dev        # http://localhost:5173
npm test           # unit + integration tests (Vitest, jsdom)
npm run typecheck  # tsc --noEmit
npm run build      # typecheck + production build to dist/
npm run preview    # serve dist/
```

Requires Node 18+. There are **no environment variables** and no database migrations: data lives in the browser (see below).

## What works

| Area | Status |
|---|---|
| Onboarding | ✅ Theme, preview style, optional style interests, demo pieces or empty closet, privacy note. Every step can be skipped. It never asks for gender, body data or location. |
| Themes | ✅ 7 built-in themes: Bubblegum Desktop, Silver Cyber, Lavender Dream, Cherry Pop, Aqua Web, Midnight Desktop, Minimal Mode. A decorations toggle and reduced-motion setting (on / off / follow device). WCAG AA contrast is enforced by tests. |
| Closet | ✅ Add (name + category is enough), edit, duplicate, favourite, archive/restore, permanent delete with confirmation. Optional photo (camera or library) with type/size validation, rotate, and on-device resize + thumbnail. Search, category chips, combinable filters, 6 sort orders, multi-select batch actions. |
| Outfit Studio | ✅ Flat-lay and collage modes. Tap to add pieces, drag (with centre snapping) *or* use the d-pad / buttons / keyboard to move, resize, rotate and reorder layers. Undo/redo, “Surprise me”, stickers/text/swatches with a clean mode, autosave (drafts are restored), name/tags/occasion/season/notes, duplicate, share as text. A visible “styling visualisation, not a try-on” label. |
| Saved looks | ✅ Grid, search, filters (favourites/occasion/season/archived), edit, duplicate, add to calendar, share, archive, delete, side-by-side compare. |
| Calendar | ✅ Month / week / agenda views. Plan, change or remove looks per day, with optional event label and notes. Today’s look shows on Home. |
| Outfit ideas | ✅ Deterministic, explainable recommender (no AI). Skips laundry/archived items, gives diverse results with plain-language reasons, “Not my vibe” feedback, and can be turned off. |
| Privacy & data | ✅ JSON export (includes photos), validated import, remove demo data, delete everything. |
| Avatar mode | ⏳ Placeholder only (spec puts it in v1.1). It’s shown as disabled, and flat-lay works without it. |
| Cloud sync / accounts / shared links | ⏳ Not built. Nothing leaves the device, so there’s nothing to share or authorise yet. |
| Background removal, weather, AI | ⏳ Not built (v1.1+). No third-party processing happens. |

## Project layout

```
src/
  domain/      pure, typed business logic (filters, outfit composition, undo history, recommender)
  data/        persistence (localStorage + IndexedDB), image processing, backup, demo wardrobe, store
  theme/       theme tokens + WCAG contrast helpers
  components/  design-system primitives (Window, Button, Dialog, Toast, Icon, ItemArt…)
  screens/     Onboarding, Home, Closet, ItemForm, ItemDetail, Studio, Outfits, Calendar, Profile
  styles/      app.css (all colours via CSS variables)
  __tests__/   Vitest suites
docs/ARCHITECTURE.md  architecture, decision log, limitations
```

## Accessibility

Main actions have visible labels or accessible names. Focus rings are visible and every interaction works by keyboard (Studio shortcuts: arrows / Shift+arrows move, `+`/`-` resize, `[`/`]` rotate, Delete removes, Ctrl/⌘+Z / Shift+Z / Y undo/redo, Ctrl/⌘+S save, Ctrl/⌘+D duplicate). Every drag action has a tap-based alternative, touch targets are ≥44px, and status is never shown by colour alone. Toasts use a polite live region and dialogs use native `<dialog>`. The app respects reduced motion and reduced transparency, and Minimal Mode removes decoration. Text sizes are in `rem` so they follow browser zoom and text-size settings.

## Original assets

All icons, garment illustrations, pixel hearts, butterflies and stickers are drawn in code for this project. The app ships with no film imagery, logos, likenesses or licensed art. “CLOSET.EXE” is a working title and has not been checked for trademarks or naming conflicts.
