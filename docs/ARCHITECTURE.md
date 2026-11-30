# Architecture

## Layers
- **domain/** — Pure functions over typed models (`types.ts`): `closet.ts` (search/filter/sort/name suggestion), `outfit.ts` (layer-aware composition, placement, layer moves, unavailable detection), `history.ts` (bounded undo/redo), `recommend.ts` (baseline recommender), `util.ts` (local date keys, calendar grids). There’s no React or I/O here, so it’s easy to unit-test.
- **data/** — `store.tsx` holds a single reducer + context. State autosaves to `localStorage` (debounced, and flushed when the tab is hidden). A failed write shows a “Couldn’t save” badge. `storage.ts` keeps photos as Blobs in IndexedDB (full size ≤1400px plus a 420px thumbnail). `images.ts` validates and resizes photos on-device with `<canvas>`. `backup.ts` handles export/import with shape validation.
- **theme/** — Token sets applied as CSS custom properties on `<html>`. Theme choice is independent of any user attribute.
- **components/ & screens/** — Presentational primitives plus one component per route. Routing is a tiny hash router (`router.ts`), so it works on static hosting and as a home-screen web app.

## Data model
Follows spec §10, minus `user_id` (single local user). Outfit items are embedded as ordered placements (array order = layer order), not as a separate `OutfitItem` table. Covers are rendered live from placements, so they never go stale. There are no gender, measurement or location fields.

## Decision log
| Decision | Why |
|---|---|
| Web prototype (Option B) before React Native | Fastest path to a testable MVP. It runs on iPhone via Safari and the domain layer ports unchanged. |
| On-device storage, no backend | Private by default with zero credentials, and it avoids building auth/authorisation before it’s needed. The `data/` layer is the seam for a future Supabase (or similar) adapter with row-level security. |
| Hash router + no UI framework | Minimal dependencies (runtime deps: React only). The design system is custom, as the spec asks. |
| Native `<dialog>` | Built-in focus trapping, Esc and inert background. |
| Deterministic recommender | Spec §7 requires a non-AI fallback. The colour rules are in one editable object (`COLOR_RULES`). |
| Illustrations drawn as SVG in code | Original IP, theme-tinted, no asset licensing. They double as the placeholder for photo-less items. |

## Known limitations / next steps
- Data is per-browser. Clearing site data erases it, and the Profile page tells users to export backups. Safari may evict storage for sites that haven’t been visited in a long time; installing to the home screen reduces this.
- No cloud sync, accounts or share links. If those are added: server-side validation, per-user authorisation (RLS), private buckets with signed expiring URLs, and revocable links.
- No crop tool or background removal yet (rotate only). Pinch-to-zoom on the canvas isn’t implemented; use the Bigger/Smaller buttons.
- Avatar mode, style boards, packing lists and a custom theme editor are v1.1 items. `contrast()` is already in `themes.ts` for that editor.
- “Share” shares a text list, not an image.
- Weather/location features are intentionally absent.
