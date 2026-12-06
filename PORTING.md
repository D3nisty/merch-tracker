# Nuxt → Next.js port — conventions & status

Branch `next-port`. The old Vue app lives in `legacy-nuxt/` as reference only
(excluded from tsconfig) and is deleted once every screen is ported.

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
- [ ] Event detail (overview / today / timetable / calendar), location cards, booth cards
- [ ] Booth detail + **catalog image viewer redesign** + upload flow redesign
- [ ] Hall plan + OCR setup, QR scanner
- [ ] Receipts / settlements, city planner, itinerary editor, trip map, import
- [ ] Share / invite modals + invite landing pages
- [ ] Account, admin pages (users, groups, persons, permissions, settings)
- [ ] Delete `legacy-nuxt/`, rewrite `.claude/CLAUDE.md` for the Next stack

## Known legacy bugs to fix while porting (found during inventory)
- Booth page `canEdit` was self-referential (`booth.canEdit ?? canEdit`) → always truthy. Use `booth.canEdit ?? event.canEdit`.
- Catalog viewer gated edits on role (`isEditing`) instead of per-booth `canEdit` → booth-share editors couldn't annotate.
- Article carousel / sub-images in CatalogImageViewer were unreachable from the UI (~800 lines dead).
- Viewer's keydown listener was per-instance: Esc exited annotate mode on every viewer at once.
- OCR always displayed "€" and created products with no currency/region.
- Existing regions could not be moved/resized; region grouping merged near-identical rectangles.

## Reorder / immer notes
- `reorderLocations` / `reorderBooths` do NOT update local state: apply the new order with
  `useEventsStore.setState(d => { ... })` first, then call the action (it refetches on failure).
- Store objects are frozen by immer — copy before mutating anything returned from the store.
