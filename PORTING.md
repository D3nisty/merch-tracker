# Nuxt → Next.js port — conventions & status

Branch `next-port`. Every screen is ported; the old Vue app was removed from this
branch (it is still on `main` / in git history for reference).

## Architecture

| Concern | Nuxt (old) | Next (new) |
|---|---|---|
| API | Nitro `server/api/**` | **Same files, unchanged logic.** `server/h3.ts` shims the h3 helpers; `app/api/[...path]/route.ts` dispatches via `server/api-manifest.ts`. After adding/removing a handler file run `npm run gen:api`. |
| Uploads | `server/routes/uploads/[filename].get.ts` | `app/uploads/[filename]/route.ts` → same handler. Upload dir: `uploadDir()` in `server/utils/uploads.ts`. |
| DB path | `runtimeConfig.dbPath` | `DB_PATH` env (default `./data/merch-tracker.db`). |
| State | Pinia | Zustand in `stores/` (events store uses `immer`). Read derived flags via `useAuth()`; call getter methods via `useEvents()` (subscribes to the tree + FX rates). |
| `$fetch` | Nuxt | `api<T>(path, { method, body, query })` from `lib/api.ts` — throws `ApiError`, redirects to `/login` on 401. |
| i18n | `useLocale()` | `useT()` from `lib/i18n` → `{ t, locale, setLocale }`. Strings in `lib/i18n/messages.ts` (`de: typeof en` parity). |
| UI kit | @nuxt/ui | shadcn/ui (`components/ui/*`, Radix) + lucide-react icons. Toasts: `sonner` (`toast.success/error`). |
| Confirm modals | ad-hoc | `components/common/confirm-dialog.tsx` |
| Auth on first paint | Pinia SSR hydration | Root layout resolves the session cookie server-side (`lib/session.ts`) and seeds `useAuthStore`. |
| Layout | `layouts/default.vue` | `app/(app)/layout.tsx` → `components/shell/app-shell.tsx`. Full-bleed pages go under `app/(auth)/`. |
| Mobile FAB | `useMobileFab` | `useUiStore().setFab({ label, run })` in a page effect; clear on unmount. |
| Dates/money | raw ISO | `lib/format.ts`: `formatDateRange`, `countdown`, `formatMoney`. |

## Design tokens (Nomad v2, `app/globals.css`)
Surfaces `bg-background` / `bg-sidebar` / `bg-card` / `bg-surface-2` / `bg-muted`;
text `text-foreground` / `text-muted-foreground` / `text-faint`; lines `border-border` / `border-border-soft`;
accents `sky` / `conv` (indigo) / `planned` (amber) / `bought` (emerald) / `must` (rose), `text-on-accent` on bright fills;
`grad-primary`, `grad-conv`, `grad-progress`, `cover-travel`, `cover-conv`, `mono`, `shadow-elevated`, `shadow-pop`.
No legacy gray/purple bridge — use tokens directly. Person colour dots: `personColorClass()` from `lib/person-color.ts`.

## Status
- [x] Backend (all 100 routes) + uploads + Docker
- [x] Shell (sidebar, top bar, mobile tabs, ⌘K search palette), login, trips dashboard
- [x] Events store (`stores/events.ts`) — Zustand + immer, same getters/actions
- [x] Event create
- [x] Event detail — convention overview, halls/booth tiles, dnd-kit reorder (incl. cross-hall), add hall/booth, edit event, QR scanner (`components/events/*`)
- [x] Event detail travel views: Today / Overview / Timetable / Calendar toggle in `?view=` (`plan` = overview), `components/travel/trip-views.tsx`
- [x] Booth detail (`components/booth/*`): items list, product dialog, discounts, presets, edit/share booth, admin breakdown
- [x] Catalog picker redesign (`components/catalog/*`): zoom/pan stage, Select/Draw, movable/resizable regions, shared item form, OCR keeps currency, fullscreen + mobile sheet, article gallery restored, receipts, 3-step upload
- [x] Hall plan + OCR setup + floor plan dialog (`components/hallplan/*`), QR scanner
- [x] Receipts / settlements / participants, city planner, itinerary editor, trip map (OSM tiles — CARTO now needs a key), Excel/CSV import (`components/travel/*`, `lib/itinerary-import.ts`)
- [x] Share / invite modals + invite landing pages (event + booth)
- [x] Account, admin pages — route group `app/(app)/(settings)/` with one guarded layout + Settings menu; views in `components/settings/*`, export in `lib/export.ts`
- [x] Delete `legacy-nuxt/`, rewrite `.claude/CLAUDE.md` for the Next stack
- [x] Booth shopping list (`components/catalog/shopping-list.tsx`) on the Items tab: every catalog region + article in one list with region crops; tap → opens the page and zooms to the box

## Legacy bugs fixed in the port
- Booth page `canEdit` was self-referential (`booth.canEdit ?? canEdit`) → always truthy. Use `booth.canEdit ?? event.canEdit`.
- Catalog viewer gated edits on role (`isEditing`) instead of per-booth `canEdit` → booth-share editors couldn't annotate.
- Article carousel / sub-images in CatalogImageViewer were unreachable from the UI (~800 lines dead).
- Viewer's keydown listener was per-instance: Esc exited annotate mode on every viewer at once.
- OCR always displayed "€" and created products with no currency/region.
- Existing regions could not be moved/resized; region grouping merged near-identical rectangles.
- `updateProduct` copied the server's any-person isPlanned/isPurchased aggregates over the viewer's own flags.
- Per-person breakdown used the product creator instead of marks.
- Floor-plan uploads in the OCR setup deleted earlier pages' files; layout page images were orphaned on hall/event delete.
- Uploaded floor plans were never shown (UploadFloorPlanModal unused); booths without a number vanished from the map; replicated booths could be lost (one stale layout write per booth); hall totals summed all currencies as €.
- City receipts charged shop products once per receipt (two paid receipts in a city = double debt). Shop items now settle only on the city's first paid receipt (`productReceiptId`).
- Itinerary edit affordances were gated on role instead of event edit permission; xlsx reader could swallow cells after an empty one; timezone could shift dates a day; city names went into map popups as raw HTML; `.xls` failed silently.
- xlsx export: duplicate/over-long sheet names, control characters and a missing required fill made Excel reject files.

## Catalog picker notes
- `ImageStage` (components/catalog/image-stage.tsx) is the shared zoom/pan surface: overlays use image-percent coords inside the transformed box. Ctrl/⌘+wheel zooms inline, plain wheel in fullscreen.
- One "item" = all products sharing an exact rectangle (one row per size). Moving a box updates every variant.
- The upload dialog broadcasts `mt:images-uploaded` so the tabs jump to the new page/article/receipt.
- Built from real use (DoKomi 2026: ~30 unnamed prints per collage page, section prices): list rows show a crop of the region; after creating a drawn item the viewer returns to Draw and the next box inherits sizes/prices/category/currency; an empty name becomes `<Category> <n>`; touch swipe at 1× flips pages.

## Reorder / immer notes
- `reorderLocations` / `reorderBooths` do NOT update local state: apply the new order with
  `useEventsStore.setState(d => { ... })` first, then call the action (it refetches on failure).
- Store objects are frozen by immer — copy before mutating anything returned from the store.
