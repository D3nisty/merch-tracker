# Kaimono — Project Guide

The app was renamed from MerchTracker to **Kaimono** (買い物, "shopping"). Only the visible brand changed: the repo, the Docker service (`merch-tracker`), the default database file (`merch-tracker.db`) and data/volume paths deliberately keep the old name so existing deployments and data keep working — don't rename those.

## Overview
Self-hosted full-stack app for planning merch purchases at anime conventions and travel destinations.
Two modes: **Convention** (halls + booths) and **Travel** (countries/cities + shops, plus a trip planner).

The app was ported from Nuxt 4 / Vue to **Next.js** on the `next-port` branch. The old Vue app has been deleted (it is still on `main` / in git history for reference). [`PORTING.md`](../PORTING.md) records the port's conventions, status and the legacy bugs that were fixed along the way; the durable parts are folded into this file.

## Tech Stack
- **Framework**: Next.js 16 (App Router, Turbopack) + React 19, TypeScript. `next.config.ts`: `output: 'standalone'` (Docker image), `serverExternalPackages: ['better-sqlite3']` (native addon, never bundled), `images.unoptimized`.
- **UI**: Tailwind CSS v4 (CSS-first config in `app/globals.css`, no `tailwind.config.ts`) + **shadcn/ui** (new-york style, Radix primitives via the `radix-ui` package) in `components/ui/*`, `lucide-react` icons, `sonner` toasts (`toast.success/error`), `next-themes` (class-based dark mode, **dark default**), `cmdk` (search palette), `@dnd-kit` (drag & drop).
- **State**: Zustand stores in `stores/` (`events.ts` uses the `immer` middleware). See [Frontend conventions](#frontend-conventions).
- **Database**: SQLite via `better-sqlite3` + Drizzle ORM (`server/db/schema.ts`, `server/db/index.ts`).
- **Backend**: the original h3/Nitro handlers in `server/api/**` run **unchanged** behind one Next catch-all route via a small h3 shim. See [Backend architecture](#backend-architecture).
- **Auth**: Rolled in-house. `scrypt` password hash (Node built-in), httpOnly session cookie `mt_session`, no third-party dependency. See `server/utils/auth.ts`. The root layout resolves the session server-side (`lib/session.ts` → `getServerUser()`) and seeds `useAuthStore` through `components/providers.tsx`, so the first paint already knows the user. `useAuthStore` runs a defensive `sane()` check: a truthy user missing `username` or `role` is treated as null so the shell never renders `(no name) · (unknown role)`.
- **OCR**: `tesseract.js` (client-side, dynamically imported in `components/catalog/catalog-viewer.tsx` for price OCR and `components/hallplan/ocr-setup-dialog.tsx` for booth numbers).
- **QR scanning**: `qr-scanner`, dynamically imported inside `components/events/qr-scanner-dialog.tsx` so it never runs on the server.
- **Maps**: `leaflet`, dynamically imported in `components/travel/trip-map-dialog.tsx`. Uses standard **OpenStreetMap tiles** with a CSS filter for the dark look (CARTO now needs a key). Geocoding is server-side (Nominatim, see Travel planner).
- **EXIF GPS**: `exifr`, dynamically imported in `components/catalog/upload-dialog.tsx` (and the receipt upload dialog). GPS is read in the background for every picked file; a "save location" toggle (on by default) decides whether `latitude` / `longitude` ride along in the multipart upload. `POST /api/upload/image` validates the ranges (±90 / ±180) and persists to `catalog_images.latitude/longitude`. URL-based images (`POST /api/images/from-url`) never have GPS.
- **Spreadsheets**: `fflate` (zip) powers both the hand-built `.xlsx` export (`lib/export.ts`) and the client-side `.xlsx`/`.csv` itinerary import (`lib/itinerary-import.ts`).
- **Currency conversion**: server-side rate fetcher in [`server/utils/currency.ts`](../server/utils/currency.ts) with two providers — Visa's public Foreign-Exchange-Calculator JSON endpoint (`https://www.visa.com/cmsapi/fx/rates`, undocumented, can change without notice) and [Frankfurter](https://www.frankfurter.app) (free ECB-rates proxy). Provider is admin-selectable at `/admin/settings`; if the configured provider throws, the fetcher transparently falls back to Frankfurter. **Historical lookups** via an optional ISO `date` on `getRate(from, to, date?)` (Visa via `exchangedate=MM/DD/YYYY`, Frankfurter via `/<YYYY-MM-DD>`). Used by the settlement math so debts reflect the FX rate as of each receipt's date. Server cache per (provider, pair, date) — **12h TTL for `'latest'`**, **~1y TTL for historical**. `clearRateCache()` runs on any settings change and on `POST /api/admin/settings/refresh-rates`. Client side: [`stores/currency.ts`](../stores/currency.ts) holds `displayCurrency`, `provider` and a `rates` map keyed `${from}->${to}@${date|'latest'}` (future dates collapse to `latest`; client TTL 6h for latest). `convert(amount, from, date?)` / `convertTotals(byCurrency, date?)` are **synchronous**: the first call for a new pair/date returns null and schedules a fetch; components subscribed to `rates` re-render when it lands. [`components/common/price-converted.tsx`](../components/common/price-converted.tsx) (`<PriceConverted amount currency date? variant? />`) is the canonical UI primitive — renders `≈ €X.XX`, hides when same currency / rate not ready. Stored prices are NEVER mutated; conversion is display-only. Endpoints: `GET /api/settings/public` (anyone), `GET /api/currency/rate?from=JPY&to=EUR&date=2026-05-26` (anyone, cached, `date` optional), `GET/PUT /api/admin/settings` + `POST /api/admin/settings/refresh-rates` (admin-only).
- **File uploads**: multipart form data → `UPLOAD_DIR` (default `public/uploads/`, resolved by `uploadDir()` in `server/utils/uploads.ts`), served at `/uploads/[filename]` by a **runtime route** (`app/uploads/[filename]/route.ts` → `server/routes/uploads/[filename].get.ts`, `Cache-Control: public, max-age=2147483648, immutable`). Do NOT rely on Next's `/public` serving for uploads — it is a build-time snapshot and 404s on runtime uploads. Cleanup: `deleteUploadedFile(path)` in [`server/utils/uploads.ts`](../server/utils/uploads.ts) — best-effort `unlink` that silently ignores external URLs, missing files and anything outside UPLOAD_DIR. Wired into every endpoint that orphans a local file: image DELETE (incl. sub-images), image replace, booth icon POST + booth PUT (`iconPath` change), floor plan POST + location PUT (`floorPlanImage` change), and the cascade-delete paths (booth/location/event DELETE walk the subtree FIRST to collect every uploaded path — incl. receipts, itinerary attachments and hall-plan layout page images — before the FK CASCADE wipes the rows).
- **Remote image URLs**: catalog images and floor plans accept external URLs instead of a file. `catalogImages.path` / `locations.floorPlanImage` store the raw `http(s)://…` URL; the browser fetches it directly. `POST /api/images/from-url` for catalog images, `PUT /api/locations/[id]` with `floorPlanImage = <url>` for floor plans. `filename` is `''` for remote images.
- **i18n**: hand-rolled. `useT()` from [`lib/i18n/index.ts`](../lib/i18n/index.ts) → `{ t, locale, setLocale }`; strings in [`lib/i18n/messages.ts`](../lib/i18n/messages.ts) with `en` + `de` (`de: typeof en` enforces parity at compile time). `t('a.b', { name })` substitutes `{name}` tokens. Locale persists in `localStorage` (`restoreLocale()` runs in Providers after hydration; server render is always `en`).

## Backend architecture
- **Catch-all API route**: [`app/api/[...path]/route.ts`](../app/api/[...path]/route.ts) (`runtime = 'nodejs'`, `dynamic = 'force-dynamic'`) looks up the handler with `findRoute()` in [`server/dispatch.ts`](../server/dispatch.ts) and runs it with `runHandler()`, which builds an `H3Event` from the Web `Request` and converts the result (JSON / string / stream / null → `null` 200 / undefined → 204 / thrown `H3Error` → JSON error) into a `Response`.
- **h3 shim**: [`server/h3.ts`](../server/h3.ts) implements only the h3 helpers the handlers use: `defineEventHandler`, `createError`, `getRouterParam`, `readBody`, `getQuery`, `readMultipartFormData`, `getCookie`, `setCookie`, `setHeader`, `sendStream`, `useRuntimeConfig` (returns `dbPath` from `DB_PATH`), plus `isDev` (`NODE_ENV !== 'production'`). Handlers import these via relative paths (`'../../h3'` etc.) — not from the real `h3` package (it isn't installed). If a new handler needs another h3 helper, add it to the shim.
- **Route manifest**: [`server/api-manifest.ts`](../server/api-manifest.ts) is **generated** by `scripts/gen-api-manifest.mjs`. **Run `npm run gen:api` after adding, renaming or removing any file under `server/api/`** — otherwise the route 404s. File naming follows the old Nitro convention: `server/api/foo/[id].put.ts` → `PUT /api/foo/:id`, `index` maps to the folder, no method suffix = any method. Static segments sort before params (so `/events/x/persons` beats `/events/:id`).
- **Uploads route**: `app/uploads/[filename]/route.ts` reuses the same `runHandler` with `server/routes/uploads/[filename].get.ts`.
- **Session cookie**: `Secure` whenever `NODE_ENV === 'production'` (i.e. `next start` / Docker). Running the production build over plain `http://` (other than behind an HTTPS proxy) means the browser drops the cookie and login appears to do nothing.

## Directory Structure
```
app/
  layout.tsx                       # Root: fonts (Sora / Public Sans / IBM Plex Mono via next/font), metadata, getServerUser() → <Providers>
  globals.css                      # Tailwind v4 + Nomad v2 tokens (light :root + .dark), @utility helpers, responsive rem scale
  api/[...path]/route.ts           # Catch-all → server/dispatch.ts → server/api/** handlers
  uploads/[filename]/route.ts      # Runtime file server for UPLOAD_DIR
  (auth)/login/                    # Full-bleed sign-in (no app shell): page.tsx + login-form.tsx
  (app)/                           # Everything inside the app shell (layout.tsx → components/shell/app-shell.tsx)
    page.tsx, trips-dashboard.tsx  # "/" trips dashboard (?type=travel|convention filter)
    events/create/                 # New event form (+ travel import entry point)
    events/[slug]/                 # page.tsx + event-detail.tsx (convention overview / travel views via ?view=)
      booth/[boothSlug]/           # page.tsx + booth-detail.tsx (tabs via ?tab=items|catalog|articles|receipts)
      hallplan/                    # page.tsx + hall-plan-page.tsx
    invite/[token]/                # Event magic-link landing
    booth-invite/[token]/          # Booth magic-link landing
    (settings)/                    # One guarded layout (components/settings/settings-frame.tsx) + Settings menu
      account/                     # Profile, colour, password, "View as", My purchases + export
      admin/groups|users|persons|permissions|settings/
components/
  ui/          # shadcn/ui primitives (dialog, sheet, dropdown-menu, select, tabs, command, …) — generated, edit sparingly
  shell/       # app-shell.tsx (sidebar, top bar, mobile tab bar + FAB, ⌘K), kbd.tsx
  search/      # search-palette.tsx (⌘K global search + file explorer)
  common/      # confirm-dialog.tsx, price-converted.tsx
  events/      # event-card, event-header (+ EventStats), locations-board, location-section, booth-tile,
               # add-location/add-booth/edit-event/share-event dialogs, qr-scanner-dialog
  booth/       # items-list, product-row, product-dialog, discounts-card, presets-card (+ use-booth-presets),
               # edit-booth-dialog, share-booth-dialog, person-breakdown, shared.tsx (Pill, PillPicker, CurrencySelect, maps helpers)
  catalog/     # Catalog picker — see "Catalog picker" below. index.tsx is the public contract.
  hallplan/    # hall-plan.tsx, layout.ts, booth-panel, booth-dialog, floor-plan-dialog, ocr-setup-dialog
  travel/      # trip-views (TripTimetable/TripCalendar), city-planner, itinerary-item, participants, receipts,
               # settlements-card, trip-map, import-travel dialogs; itinerary-shared.tsx, receipt-shared.tsx
  settings/    # settings-frame, account-view, purchases-section, *-admin views, parts.tsx (PageHeader, Section, ColorPicker, Segmented, RoleBadge)
  providers.tsx # ThemeProvider, Toaster, TooltipProvider, auth seed, locale restore, currency settings + persons fetch
stores/        # auth.ts, events.ts, persons.ts, currency.ts, ui.ts (Zustand)
hooks/         # use-load-event.ts
lib/
  api.ts               # api<T>() fetch wrapper + ApiError + errorMessage()
  session.ts           # server-only getServerUser() for Server Components
  i18n/                # index.ts (useT, translate, restoreLocale), messages.ts (en/de)
  format.ts            # formatDateRange, countdown, daysUntil, formatMoney
  export.ts            # exportCsv / exportXlsx (client-side, fflate)
  itinerary-import.ts  # parseItinerary(file) → city blocks (xlsx/csv)
  merch-constants.ts   # DEFAULT_SIZES, DEFAULT_CATEGORIES, CURRENCIES, currencySymbol, usedValues
  person-color.ts      # personColorClass(), initial()
  utils.ts             # cn()
server/
  api/**               # h3-style handlers (unchanged from the Nuxt app)
  api-manifest.ts      # GENERATED — npm run gen:api
  dispatch.ts, h3.ts   # Next ↔ h3 bridge
  db/schema.ts         # Drizzle schema
  db/index.ts          # DB singleton, CREATE TABLE / additive ALTERs, admin seed, backfills
  routes/uploads/[filename].get.ts
  utils/               # auth.ts, permissions.ts, currency.ts, geocode.ts, uploads.ts, id.ts
scripts/
  gen-api-manifest.mjs # builds server/api-manifest.ts
  reset-admin.mjs      # reset admin password without losing data
data/                  # SQLite DB file (auto-created, gitignored)
public/                # favicon.svg; public/uploads/ holds dev uploads when UPLOAD_DIR isn't set (gitignored)
```
Route pages are thin Server Components (metadata + `<Suspense>`) wrapping a `'use client'` component in the same folder (e.g. `booth-detail.tsx`). `useSearchParams()` needs that Suspense boundary.

## Frontend conventions
- **Fetching**: `api<T>(path, { method, body, query })` from [`lib/api.ts`](../lib/api.ts). JSON in/out, `FormData` passed through untouched, throws `ApiError` (with the server's `message`). On 401 (except `/api/auth/*`, or with `noAuthRedirect`) it redirects to `/login?redirect=…` — the replacement for the old auth-redirect plugin. Show failures with `toast.error(errorMessage(e))`.
- **Event loading**: `useLoadEvent(slug)` ([`hooks/use-load-event.ts`](../hooks/use-load-event.ts)) fetches `currentEvent` (by slug or id) client-side and returns `{ event, status: 'loading'|'ready'|'missing'|'error' }`; pages render a skeleton / not-found state accordingly. Data fetching happens in the browser (the session cookie goes along automatically), so the old Nuxt SSR cookie-forwarding workaround is no longer needed.
- **Stores**:
  - `stores/auth.ts` — `useAuthStore` + `useAuth()` derived flags: `user`, `loading`, `isLoggedIn`, `isAdmin`, and the legacy `isEditing` (`admin || editor`). **Don't use `isEditing` to gate per-resource edits** (see permissions below).
  - `stores/events.ts` — `useEventsStore` (Zustand + immer): `events`, `currentEvent`, all CRUD actions and the money/marks/discount/settlement getters. In components use **`useEvents()`**, which subscribes to the tree, loading state and FX rates and returns the store so getter methods (`getBoothPlannedByCurrency`, `eventSettlements`, …) return fresh values during render. Also exports the domain types (`Event`, `Location`, `Booth`, `Product`, `CatalogImage`, `ItineraryItem`, `LocationReceipt`, …) and pure helpers (`productReceiptId`, `formatEventDateRange`).
  - `stores/persons.ts` — Person tags + `currentPersonId` ("View as" override, persisted in localStorage).
  - `stores/currency.ts` — FX settings + rates (above).
  - `stores/ui.ts` — `globalSearch` (top-bar quick filter), `searchOpen`/`openSearch()` (⌘K palette), and the mobile FAB: pages call `useUiStore().setFab({ label, run })` in an effect and clear it on unmount.
- **Permission flags in the UI** (per resource, not role):
  - Event pages: `canEdit = !!event.canEdit` (server-stamped on `GET /api/events/[id]`).
  - Booth page ([`booth-detail.tsx`](../app/(app)/events/[slug]/booth/[boothSlug]/booth-detail.tsx)): `canEdit = booth.canEdit ?? event.canEdit ?? false` (booth-share editors get edit on just that booth); `canEditEvent = event.canEdit` for event-level structure.
  - Marking: `canMark = isLoggedIn && !!event.viewerPersonId` (booth-detail.tsx and hall-plan-page.tsx). Passed down as props (`canEdit` / `canMark`) to items, catalog tabs, hall-plan booth panel, etc.
  - Share management: `canManageShares = isAdmin || event.ownerId === user.id`.
- **Per-person totals defaulting**: `effectivePersonId = personsStore.currentPersonId ?? event.viewerPersonId ?? user.personId ?? null`. A logged-in user lands on "my budget" automatically; admins can switch via "View as" on `/account`.
- **Dialogs**: shadcn `Dialog`/`Sheet`/`AlertDialog` with controlled `open` + `onOpenChange` props (pattern: `function FooDialog({ open, onOpenChange, … })`). Destructive confirmations use `components/common/confirm-dialog.tsx`. Radix overlays sit at `z-50`; the sticky top bar is `z-40`; the fullscreen catalog viewer is `fixed inset-0 z-50`.
- **Dates & money**: `lib/format.ts` (`formatDateRange`, `countdown`, `formatMoney`). Person colour dots: `personColorClass()` from `lib/person-color.ts`.

## Design System — "Nomad v2"
Cool-slate dark theme (default; light mirrors it) with a **sky** primary accent (`#38bdf8`) and an **indigo** convention accent (`conv`, `#818cf8`). Fonts via `next/font/google` in `app/layout.tsx`: **Sora** (`font-display`, headings), **Public Sans** (`font-sans`, body), **IBM Plex Mono** (`mono` / `font-mono`, money & counts).
- **Tokens** live as CSS variables in [`app/globals.css`](../app/globals.css) (`:root` = light, `.dark` = dark; next-themes stamps `.dark` on `<html>`) and are exposed through `@theme inline`. Surfaces `bg-background` / `bg-sidebar` / `bg-card` / `bg-surface-2` / `bg-muted`; text `text-foreground` / `text-muted-foreground` / `text-faint`; lines `border-border` / `border-border-soft`; accents `sky` / `conv` / `planned` (amber) / `bought` (emerald) / `must` (rose); `text-on-accent` for text on bright fills. Utilities: `grad-primary` (sky→indigo), `grad-conv`, `grad-progress`, `cover-travel`, `cover-conv`, `mono`, `scrollbar-none`, `shadow-elevated`, `shadow-pop`.
- **No legacy gray/purple bridge** — use the tokens directly (no raw `gray-*`/`purple-*`).
- **Convention accent**: on convention detail/booth pages the shell and page accents switch to indigo (`useConvContext()` in app-shell; pages use a `conv` boolean = `event.type === 'convention'`).
- **App shell** ([`components/shell/app-shell.tsx`](../components/shell/app-shell.tsx)): a 232px left sidebar (brand, All trips / Travel / Conventions nav, Groups, a contextual "This trip / convention" location list on detail pages linking to `#loc-<id>`, Settings, user card with menu) + a sticky top bar (search + language + theme toggle + New-trip gradient button). Under `lg` it collapses to a mobile top bar + bottom tab bar with a context-aware center `+` FAB (`useUiStore().fab`). The login page lives in the `(auth)` group and has no shell.
- **Responsive density**: at ≥1024px `html { font-size: clamp(16px, calc(12px + 0.4vw), 20px) }` in globals.css, so the rem-based UI scales up on wide screens. Use `px` for anything that must stay fixed.
- **Product list "scroll-hunt fix"** (`components/booth/items-list.tsx`): search + All/Planned/Bought/Must filter chips with counts + sort (priority/name/price), category sub-headers with per-group totals. i18n group `plist.*`.

## Catalog picker (`components/catalog/*`)
Public contract for the booth page is [`components/catalog/index.tsx`](../components/catalog/index.tsx): `CatalogTab`, `ArticlesTab`, `ReceiptsTab`, `UploadImagesDialog`, `ShoppingList`, `CatalogFocus`, `CatalogTabProps` (`booth`, `canEdit`, `canMark`, `focus?`).
- **`ImageStage` + `RegionBox`** ([`image-stage.tsx`](../components/catalog/image-stage.tsx)): shared zoom/pan surface. Overlays use **image-percent coordinates** inside the same transformed box, so boxes stay glued at every zoom. Pointer events (mouse/touch/pen share one path): wheel zooms (fullscreen always; inline only with Ctrl/⌘ so the page still scrolls), pinch zoom + two-finger pan, one-finger drag pans when zoomed or draws in Draw mode, double-click/tap toggles 2.5×, **horizontal touch swipe at 1× flips pages**. `StageHandle` exposes `focus(rect)`, `zoomBy`, `reset`. `RegionBox` = select by click; when editable + selected it shows a move body and four constant-size corner handles, committing once on release.
- **Items**: one "item" = all products sharing an exact rectangle (one product row per size variant), grouped by `regionKey()` / `groupProducts()` in [`shared.ts`](../components/catalog/shared.ts) (rounded to 0.01% so DB float noise doesn't split groups, but different boxes never merge). Moving/resizing a box updates every variant. `groupState()` → `bought` / `planned` / `open` styles.
- **`CatalogViewer`** ([`catalog-viewer.tsx`](../components/catalog/catalog-viewer.tsx)): Select/Draw modes, page strip, fullscreen (desktop: stage + 380px side panel; mobile: bottom sheet), keyboard shortcuts scoped to the focused/fullscreen viewer only (Esc, ←/→ pages, D draw, V select, +/−/0 zoom), "Add rect" (20×20% box at center), price OCR (keeps the detected currency, one-click add).
- **Serial drawing**: after saving a drawn item the viewer returns to Draw mode and the next box inherits the last item's sizes/prices/category/currency (`templateFrom()`); an empty name becomes `<Category> <n>` (`autoName`, numbered per category on the page). Built for collage pages with ~30 unnamed prints and section prices.
- **`ItemForm`** ([`item-form.tsx`](../components/catalog/item-form.tsx)): the one create/edit form (name, sizes + prices, category, currency, link). Size/category pills come from defaults + values already used in the booth + session extras typed via "+" (`mergeValues`).
- **`ItemCard` / `RegionThumb` / `MarkControls`** ([`item-list.tsx`](../components/catalog/item-list.tsx)): list rows show a crop of the region as the picture; `MarkControls` = Plan / Bought / quantity for the viewer's own person.
- **`ShoppingList`** ([`shopping-list.tsx`](../components/catalog/shopping-list.tsx)): on the booth **Items** tab — every catalog region and article price source in one list with region crops; tapping a row switches to the Catalog/Articles tab and zooms to the box (`CatalogFocus { imageId, key? }`).
- **Articles** (`articles-tab.tsx`): multiple price sources per item (each source = a product row), photo carousel incl. sub-images, "only one source planned" rule per person. **Receipts** (`receipts-tab.tsx`): image + purchase checklist.
- **Upload** ([`upload-dialog.tsx`](../components/catalog/upload-dialog.tsx)): 3-step dialog (files/camera/URL → details → done), background EXIF GPS, then broadcasts `window` event **`mt:images-uploaded`** (`{ boothId, type, ids }`); `useUploadedJump()` in `use-media.ts` makes the tabs jump to the new page/article/receipt.
- `image-actions.tsx`: shared "⋯" menu (rename, split sections, replace, move to another booth, open photo location in Google Maps, delete). Catalog page order is drag-and-drop (dnd-kit) and persists via `reorderImages`.

## Offline mode + PWA (`public/sw.js`, `lib/offline.ts`, `components/pwa/*`)
- **Service worker** `public/sw.js` (registered in production only, from `components/providers.tsx`). Caches: `kaimono-static-v1` (`/_next/static`, icons; cache-first), `kaimono-media-v1` (`/uploads/*` + remote images; cache-first), `kaimono-pages-v1` (page HTML keyed by pathname without query; network-first) and `kaimono-data-v1` (allow-listed read-only API GETs; network-first). Network-first gives up after 4 s when a cached copy exists. RSC requests are never cached — offline they fail and Next falls back to a full navigation served from the pages cache. Uncached API → 503 with `x-kaimono-offline`, uncached page → a small offline page. **Cache names are duplicated in `lib/offline.ts` — keep them in sync.**
- **"Save offline"** (`SaveOfflineButton` in the event header) → `saveEventOffline()`: fetches every page of the event (+ the `/_next/static` chunks referenced in their HTML), the event/settings/persons/rate API responses and every catalog/article/receipt image, booth icon, floor plan and layout page into those caches. Per-device record in localStorage `kaimono:offline-saved`.
- **Offline marks**: `setMark` in `stores/events.ts` catches network errors (`isNetworkError`: TypeError / `ApiError.status === 0`), applies the mark locally (`applyLocalMark`) and queues it (`enqueueMark`, localStorage `kaimono:offline-queue`, merged per product+person). `fetchEvent` re-applies pending marks so a cached event still shows them. `OfflineStatus` (top bar) flushes the queue on reconnect / every 30 s, then refetches the event. Only marks are queued — other mutations show `offline.requestFailed` (`lib/api.ts` maps fetch failures to `ApiError(0, …)`).
- **Logout** calls `clearOfflineUserData()` (drops pages/data caches, queue, saved records).
- **Installable**: `app/manifest.ts` + `public/icons/*` (regenerate from `public/favicon.svg`).

## Hall plan route (`components/hallplan/route.ts`, `route-panel.tsx`)
"My route" on the hall plan page (`?route=1`, linked from the convention event header): booths where the viewer marked items, must-haves first, then hall → layout page → nearest-neighbour + 2-opt walk from an optional start point; unmapped booths last. Visited state + start point per device in localStorage `kaimono:route:<eventId>`. Booth ↔ map-box matching is shared via `matchPlanItems()` in `components/hallplan/layout.ts`.

## Convention toolkit (money, booth intel, catalog extras)
- **Buy for others** (`components/money/mark-extras.tsx`): a mark can carry `paidByPersonId` (+ `paymentMethod`). The gift button in the catalog / shopping-list mark controls marks an item bought for a participant, paid by me. Marks endpoint rule: a viewer without edit may mark for someone else only when `paidByPersonId` is their own person and the target is an event member (`server/utils/event-members.ts`: participants, owner, direct/group share users); it never touches their Planned flag or overrides someone else's purchase. `markDebts()` in `stores/events.ts` turns these into debts (price × qty, FX at the mark's `updatedAt` date) and `eventSettlements()` nets them with receipt debts — for every event type; receipts skip marks that have their own payer.
- **Budget / cash** (`components/money/budget-tile.tsx`, `lib/money.ts`, `lib/payment.ts`): per-person `event_budgets` via `GET/PUT /api/events/[id]/budget` (own row only, cached by the SW). Tile on the event overview: planned + bought − bundle savings vs budget (amber ≥ 85 %, rose when over); cash left = cash start − cash purchases in the cash currency. Ticking Bought records the device's last-used payment method (localStorage); the chip next to the stepper changes it.
- **Bundle hints** (`components/money/bundle-hints.tsx`): "1 more A4 → 3 for €40 applies (saves ≈ €5)" / "applied ✓", simulated by adding the cheapest matching unmarked item.
- **Booth status** (`components/intel/booth-status.tsx`): one `booth_status` row per booth (open / sold_out / restock + time / closed, note, who / when) — `PUT/DELETE /api/booths/[id]/status`, any logged-in booth viewer. Shown on tiles, the booth header, the hall-plan panel and route stops (sold out / closed are struck through and never "next").
- **Live refresh**: `useLoadEvent` refetches the event every 30 s while the tab is visible and online (`refreshEvent`: no skeleton; a result is discarded if local state changed meanwhile). The hall plan pauses it while a dialog is open.
- **Tags + visit day**: `booths.tags` (JSON array, ≤ 12, case-insensitive dedupe) and `booths.visit_day` via booth PUT. Tag filter row on the event page (`locations-board.tsx`; drag is disabled while filtering); `/api/search` matches tags and booth numbers. The day picker is limited to the event dates; route mode has a day selector (that day + booths without a day).
- **Page prices** (`components/catalog/page-prices.ts`, `page-prices-dialog.tsx`): `catalog_images.price_list` JSON `[{ size, price, currency }]` via `PUT /api/images/[id]` (`priceList`). Editor in the ⋯ menu with a paste parser ("A3/A4/A6 | 20/15/6€"); in `ItemForm` toggling a size fills its page price, and page prices beat the serial-drawing template. The event GET returns the raw JSON text — read it with `pagePrices(image)`.
- **Exhibitor import** (`components/import/import-exhibitors-dialog.tsx`, `lib/artist-import.ts`): conventions, editors only. .xlsx / .csv, header detection (en/de), editable column mapping, ADD / SKIP preview (dedupe by normalised booth number, else name), creates missing halls, then booths (+ a tags PUT).
- **Haul** (`/events/[slug]/haul`, `components/haul/*`): the viewer's bought items with region crops, totals by category / booth, priciest item, CSV / XLSX export and a print stylesheet.

## Database Schema
| Table | Purpose |
|-------|---------|
| `users` | Account records (username, scrypt-hashed password, role: admin/editor/user, `personId` linking to the user's auto-created person) |
| `sessions` | Session tokens with `expires_at` (30-day TTL) |
| `groups` | Named collections of users; `ownerId` is who manages it |
| `group_members` | Many-to-many between groups and users (UNIQUE on `group_id, user_id`) |
| `event_shares` | Per-user share of an event with `level` of `view` or `edit` |
| `event_group_shares` | Per-group share of an event with `level` of `view` or `edit` |
| `event_invites` | Magic-link invite tokens. Multi-use until expired/revoked; redeeming creates an `event_shares` row |
| `booth_shares` | Per-(booth, user) share grant — layers ON TOP of event-level access, e.g. give one artist edit rights on JUST their booth. UNIQUE on (booth_id, user_id). `level` `'view'`/`'edit'`. Cascades on booth or user delete. |
| `booth_group_shares` | Per-(booth, group) share grant — every member inherits the level. UNIQUE on (booth_id, group_id). Cascades on booth or group delete. Effective booth edit pool = direct user-shares ∪ group-shares. |
| `booth_invites` | Magic-link tokens for booth-level access. Mirrors `event_invites` (redeeming creates a `booth_shares` row). UNIQUE `token`. Cascades on booth delete; `created_by` SET NULL if the inviter is deleted. |
| `persons` | Coloured labels for tagging. Every User gets one auto-created on signup (1:1 via `users.personId`). Legacy standalone persons (no linked user) still exist for backwards compatibility |
| `events` | Top-level events. `date` = start day; `date_to` = optional end day. When `date_to` is null or ≤ `date` the UI renders a single date — POST/PUT normalise this (drop `date_to` unless strictly after `date`). `isPublic` + `ownerId` drive permissions. |
| `locations` | Halls (convention) or cities/areas (travel). Also `floor_plan_image`, `layout_data` (JSON hall-plan layout: `{ images: [{ id, path, naturalWidth, naturalHeight, booths: [{ boothNr, x, y, w, h }] }] }` — multi-page floor plans with OCR-detected booth positions), `sort_order`, `transport` / `accommodation` (travel logistics), `latitude` / `longitude` (geocoded for the trip map) |
| `booths` | Vendor booths or shops, with optional map coordinates and `sort_order`. `tags` (JSON string array) and `visit_day` (ISO date) — see Convention toolkit. `icon_path` is an optional square avatar (booth tile + booth header): `/uploads/icon-…` or an external URL. Set via `POST /api/booths/[id]/icon` (multipart, `requireBoothEdit`) or `PUT /api/booths/[id]` with `iconPath: <url>`; `null` clears. |
| `catalog_images` | Uploaded catalog pages per booth (`image_type` catalog / article / receipt), optional parent for article sub-images, `display_mode`/`split_count`, `sort_order`, `custom_name`. Optional `latitude` / `longitude` (EXIF GPS); article/receipt views offer an "open in Google Maps" action. `price_list` = page prices JSON. |
| `products` | Items to buy: price, currency, size, category, optional region rect (`region_x/y/w/h` in image percent), `ownerId` (creator) for visibility filtering. `is_planned`/`is_purchased` are MAINTAINED AS ANY-PERSON AGGREGATES server-side, but the event API substitutes them with the *requesting user's* own mark — so single-perspective UI keeps working. **`split_among_marked`**: when true AND ≥2 purchased markers on a receipt, each marker owes `price / N` (per-person quantity ignored — "group pizza splits by headcount"). Default: each marker owes `price × own quantity`. To split a multi-unit line, enter the line total, then split. |
| `product_person_marks` | Per-(product, person) `is_planned`/`is_purchased` **plus per-person `quantity`**. UNIQUE (product_id, person_id). Rows with both flags false are deleted. This is how view-share users contribute "I want this" without edit rights. Discount engine and booth totals multiply by `quantity`; `products.quantity` is only the unmarked display default. Optional `paid_by_person_id` (someone else paid → settlement debt) and `payment_method` (cash/card/paypal/other). |
| `event_budgets` | Per-(event, person) `budget` + `currency`, `cash_start` + `cash_currency`. UNIQUE (event_id, person_id), CASCADE. Only the row's own person reads / writes it. |
| `booth_status` | Live status per booth (PK `booth_id`, CASCADE): `status` open/closed/sold_out/restock, `note`, `restock_at` (HH:MM), `updated_by_person_id` (SET NULL), `updated_at`. |
| `booth_price_presets` | Per-booth quick-fill price chips |
| `booth_discounts` | Per-booth discount rules. `type='buy_get_free'` uses `trigger_qty` + `free_qty`; `type='bundle'` uses `trigger_qty` + `bundle_price` + `bundle_currency`. `scope_type` `'size'`/`'category'` + `scope_value`. Legacy DBs have NOT NULL on `free_qty`; bundle rows write `0`. |
| `app_settings` | Global key/value store for admin preferences: `currency_provider` (`'visa'`/`'frankfurter'`) and `display_currency` (ISO code, default `'EUR'`). Defaults INSERT-OR-IGNORE-d on boot in `server/db/index.ts`. Read via `getAppSetting(key, fallback)` (`server/utils/currency.ts`); written only via `PUT /api/admin/settings` (admin-only, also clears the FX cache). |
| `event_persons` | Explicit travel-companion list per event, decoupled from `event_shares` so persons without an account can participate. UNIQUE (event_id, person_id), CASCADE both sides. `GET/POST /api/events/[id]/persons`, `DELETE /api/events/[id]/persons/[personId]` (mutations owner/admin only). `GET /api/events/[id]` returns `participants: Person[]`; receipt UI falls back to every Person when empty. UI: `components/travel/participants-dialog.tsx` (Participants button on the travel event header). |
| `location_receipts` | Travel "city receipts" — a receipt image attached to a location (not a booth) for bills spanning several shops. Columns mirror catalog_images (filename, originalName, path, displayMode, splitCount, sortOrder, customName, latitude, longitude, createdAt) with FK `location_id` (CASCADE) plus `paid_by_person_id` (FK persons, SET NULL) = who paid; drives settlements. Endpoints: `POST /api/upload/location-receipt` (multipart, `requireEventEdit` via `eventIdForLocation`), `PUT /api/location-receipts/[id]` (rename / displayMode / splitCount / paidByPersonId), `DELETE /api/location-receipts/[id]`. Event/location DELETE walkers collect `location_receipts.path`. `GET /api/events/[id]` nests `receipts[]` (each with `items`) per location. UI: `components/travel/location-receipts.tsx` (thumbnail strip + add tile on each travel location, disabled until the city has a shop) → `receipt-upload-dialog.tsx` / `receipt-viewer-dialog.tsx`. |
| `location_receipt_items` | Ad-hoc receipt lines not tied to a product (tip, taxi, cover charge). `receipt_id` CASCADE. name, price (nullable), currency, sort_order, `split_among_marked`, created_at. `POST /api/location-receipts/[id]/items`, `PUT/DELETE /api/location-receipt-items/[id]` (all `requireEventEdit`). |
| `location_receipt_item_marks` | Per-(receipt-item, person) claim with `quantity`. UNIQUE (item_id, person_id). `POST /api/location-receipt-items/[id]/marks` with `{ personId, quantity }`; `quantity <= 0` removes. Permission model matches product marks (anyone for themselves, editors for anyone). |
| `itinerary_items` | Travel-planner entries per city (`location_id` + `event_id`, CASCADE). `kind` (`activity`/`ticket`/`food`/`transport`/`shopping`/`note`), `title`, optional `date` + `time` (null = anytime), `end_time`, `from_loc`/`to_loc` (transport legs), `done`, `price` + `currency` (shopping budget), `url`, notes. `POST /api/itinerary`, `PUT/DELETE /api/itinerary/[id]` (`requireEventEdit`). |
| `itinerary_attachments` | Multiple files per itinerary item (id, item_id CASCADE, path, name, sortOrder). `POST /api/upload/itinerary-attachment` appends N files; `DELETE /api/itinerary/attachments/[id]` removes one. Nested as `attachments[]`. Cascade walkers unlink them. |
| `itinerary_item_persons` | Assigned people per entry: EITHER `person_id` (FK persons CASCADE, nullable) OR a free-text `name`. `GET /api/events/[id]` resolves them into `assignees: [{ id, personId, name, color }]`. `POST /api/itinerary/[id]/persons` (`{ personId }` or `{ name }`, idempotent on person_id), `DELETE /api/itinerary/persons/[id]`. |

All IDs are UUIDs. SQLite with WAL mode + foreign keys enabled. Schema changes are additive and idempotent at boot (`CREATE TABLE IF NOT EXISTS` + guarded `ALTER TABLE` in `server/db/index.ts`).

### Settlements (computed, no table)
"Who owes who" math lives in `stores/events.ts`.
- `perReceiptDebts(receipt, location)` → one entry per non-payer person with assigned items: a per-currency map of what they owe the receipt's payer. Booth products in a city are listed on every receipt of that city, so to avoid double-charging they are settled **only on the city's first paid receipt** (`productReceiptId(location)`: by sortOrder, then createdAt). Receipt-only items always belong to their own receipt.
- `eventSettlements()` rolls up every receipt in the event: each currency is converted to the display currency **at the FX rate of the receipt's `createdAt` date** (historical lookup), accumulated per pair, and reverse flows subtracted (A→B and B→A cancel, even across currencies, since everything is reduced to the display currency before netting). Returns `{ converted, target, partial, byCurrency }` per pair; `partial=true` if a rate hadn't loaded yet (UI then shows raw currencies).
- Surfaces: bottom of `receipt-viewer-dialog.tsx` and `components/travel/settlements-card.tsx` on the event page (only when there are settlements).

## Auth & Permissions

**Roles**: `admin`, `editor`, `user`.

**Guest view**:
- **Logged out**: travel events hidden on the dashboard, person filter hidden, paid/spent totals and person dots hidden, Plan/Bought controls hidden, checkboxes disabled. Listed prices still visible.
- **Logged-in `role === 'user'`** (view-share or public viewer): no edit affordances, but **can mark anything for their own person** (gated on `canMark`, not on edit rights). Editing/drawing/deleting still needs `canEdit`.

**API enforcement** — [`server/utils/permissions.ts`](../server/utils/permissions.ts):
- **Per-event**: `canViewEvent(user, eventId)` — admin OR public OR owner OR direct share OR group share (any level). `canEditEvent` — admin OR editor role OR owner OR direct/group `edit` share. `requireEventView` / `requireEventEdit` throw 401/403/404. `requireEventMark` (softer than edit: `requireUser` + `canViewEvent`) is used only by `POST /api/products/[id]/marks`, which additionally requires `personId` to be the requester's own person unless they also pass `canEditEvent`.
- Resource-to-event walkers: `eventIdForLocation`, `eventIdForBooth`, `eventIdForProduct`, `eventIdForImage`, `eventIdForPreset`, `eventIdForDiscount` — every nested mutation gates on the parent event. `accessibleEventIds(user)` filters `GET /api/events` and search.
- **Per-booth** (layered on top): `canViewBooth`, `canEditBooth`, `requireBoothView`, `requireBoothEdit` — the last gates EVERY booth-scoped mutation (products, catalog images incl. upload/replace/move/from-url, presets, discounts, booth PUT, booth icon). Deleting a booth or creating booths uses `requireEventEdit` (structural). `userBoothEditIds(user)` lets `GET /api/events/[id]` stamp `canEdit` per booth. `boothShareLevel` picks the higher of direct and group shares.
- **Booth share management**: `GET /api/booths/[id]/shares` → `{ users, groups }` (any logged-in viewer). `POST` accepts `{ userId?, groupId?, level }`. `DELETE /api/booths/[id]/shares/[shareId]` checks both tables. Granting/revoking is owner-or-admin only (booth editors can't re-share).
- **Booth magic links**: `GET/POST /api/booths/[id]/invites` + `DELETE /api/booths/[id]/invites/[inviteId]` (owner/admin only). Public `GET /api/booth-invites/[token]` (introspection) and `POST /api/booth-invites/[token]/accept` (logged-in: upsert `booth_shares`; logged-out: also creates a user + session from `{ username, password }`). Landing page `/booth-invite/[token]`.
- **Event share management**: `/api/events/[id]/shares` (GET any viewer; POST/DELETE owner-or-admin). Event delete also owner-or-admin only.
- **Event magic links**: `POST/GET/DELETE /api/events/[id]/invites` (owner/admin; body `{ level, expiresInHours? }`), public `GET /api/invites/[token]`, `POST /api/invites/[token]/accept` (logged-in: create/upgrade share; logged-out: `{ username, password }` creates a `user` + session). Landing page `/invite/[token]`; invite UI in `components/events/share-event-dialog.tsx`.
- **Bulk permissions** (`/admin/permissions`, `components/settings/permissions-admin.tsx`): four sections (users→events, groups→events, users→booths, groups→booths), multi-select lists + level + Grant, fanning out over the cross-product via the per-resource share endpoints and reporting `{ granted, failed }` (failures are usually "already has equal or better access"). Booth list from `GET /api/admin/booths` (admin-only flat list with event + location info).
- **`persons` mutations** stay on `requireRole(['admin','editor'])` (global tags).
- **Auth endpoints**: `login`/`logout`/`me` public; `change-password` uses `requireUser`; `PUT /api/auth/me` updates the caller's own person name/colour.
- **Admin endpoints**: `/api/admin/users/*` uses `requireRole(['admin'])` with last-admin and self-demotion safety rails.
- **Groups**: `/api/groups/*` managed by group owner or admin; members can leave.

**Settings area guard**: `components/settings/settings-frame.tsx` redirects logged-out users to `/login?redirect=…` and non-admins away from `/admin/users|persons|permissions|settings` (with a toast). `/account` and `/admin/groups` only need a session. Server endpoints enforce the real rules regardless.

**Event creation**: any logged-in user can `POST /api/events` and becomes `ownerId`.

**Legacy backfill**: on boot, events with `NULL` owner_id are reassigned to the first admin.

**Per-product visibility**: `products.ownerId` = creator. `GET /api/events/[id]` shows viewers without edit access only products where `ownerId IS NULL`, = event owner, or = themselves. Edit-access viewers see everything. Product mutations still require booth edit — view-share users can't add products yet.

**Default admin seed**: on first DB creation with an empty `users` table, an admin is seeded from `ADMIN_DEFAULT_USERNAME` (default `admin`) and `ADMIN_DEFAULT_PASSWORD`; if the password is unset a random one is generated and printed once to stdout. **Never hardcode a password in source.**

**Reset admin password without losing data**: `npm run reset-admin` ([`scripts/reset-admin.mjs`](../scripts/reset-admin.mjs), runs with `node --env-file=.env`, so `.env` must exist) — rewrites the admin's password hash from `ADMIN_DEFAULT_*` and clears all sessions. It operates directly on the SQLite file (optional path argument, default `./data/merch-tracker.db`). For Docker either stop the container and run from the host, or run inside it (the image ships `scripts/` and `better-sqlite3`): `docker compose exec merch-tracker node /app/scripts/reset-admin.mjs /app/data/merch-tracker.db`.

## Key Features
- **Trips dashboard** (`/`, `app/(app)/trips-dashboard.tsx`): event cards (`components/events/event-card.tsx`), `?type=travel|convention` filter, live top-bar quick filter (`useUiStore().globalSearch`).
- **Global search + file explorer** (`components/search/search-palette.tsx`, top-bar search / ⌘K·Ctrl+K / mobile magnifier). Backed by `GET /api/search?q=` (permission-scoped via `accessibleEventIds`). Six groups: events, locations, booths, products, itinerary, files. On `/events/[slug]…` routes it defaults to **This trip ↔ Everywhere** scoping (`&eventId=`, permission-checked server-side). **All** tab = grouped results; **Files** tab = file explorer (no query → every accessible file grouped by event; query → filter by name) unifying itinerary attachments, catalog images, location receipts, floor plans and booth icons, each with an `openTo` deep link. Debounced 220 ms; strings under `search.*`.
- **Drag-and-drop reorder** (dnd-kit): halls (`locations-board.tsx` / `location-section.tsx` drag handles), booths incl. **cross-hall moves** (drop a booth tile onto another hall), and catalog pages on the booth page. Persisted via `locations.sort_order`, `booths.sort_order`, `catalog_images.sort_order` and `POST /api/events/[id]/reorder-locations` (`{ ids }`), `POST /api/events/[id]/reorder-booths` (`{ groups: [{ locationId, boothIds }] }`), `POST /api/booths/[id]/reorder-images` (`{ ids }`, parent images only). All reject partial arrangements (the ID set must equal the current full set). **`reorderLocations` / `reorderBooths` do NOT update local state**: apply the new order with `useEventsStore.setState(d => { … })` first, then call the action (it refetches on failure).
- **Hall plan** (`/events/[slug]/hallplan`, `components/hallplan/hall-plan.tsx`): floor plan image(s) per hall with percentage-positioned booth overlays coloured by purchase status (`boothStatus()`), click-to-place / drag to reposition, booth side panel (`booth-panel.tsx`). Multi-page plans + booth boxes are stored in `locations.layout_data` (`layout.ts`: `parseLayout`, `planPages`, `toLayout`). Floor plan upload/URL: `floor-plan-dialog.tsx`. **Pattern replication** in Draw mode creates a whole row/column of booths from one drawn rectangle (auto-incrementing booth numbers, skipping `I`).
- **Hall plan OCR setup** (`ocr-setup-dialog.tsx`): vanilla Tesseract (no preprocessing, default PSM, no whitelist), confidence ≥ 28, then merges adjacent horizontal word pairs (`10N` + `18` → `10N18`). Preprocessing / PSM tweaks regressed accuracy on real floor plans — keep it simple.
- **Catalog picker / articles / receipts**: see [Catalog picker](#catalog-picker-componentscatalog).
- **QR scan to booth** (convention events only, `components/events/qr-scanner-dialog.tsx`): decode → `normUrl()` (strip scheme, `www.`, trailing slash, lowercase) → `findBoothByUrl()`: (1) exact `booth.website` match, (2) startsWith either direction, (3) last path segment vs `booth.slug`, then `booth.name` substring. Hit → navigate to the booth; miss → show the scanned URL and keep scanning.
- **Per-person marks**: any logged-in viewer can mark visible products planned/purchased for THEIR own person (`store.setMark`, `POST /api/products/[id]/marks` with `{ isPlanned?, isPurchased?, quantity?, personId? }`; quantity clamped ≥1, preserved when omitted, defaults to 1). Controls: Plan toggle, Bought checkbox, −/N/+ stepper ("−" at 1 un-marks) in `components/booth/product-row.tsx` and catalog `MarkControls`. The endpoint upserts, deletes rows with both flags false and recomputes the legacy aggregate. The discount engine expands each marker's contribution by quantity (two people wanting one A4 each = 2 units in the same batch). Editors may mark on behalf of others; view-share users get 403.
- **Mark privacy**: rows show only the viewer's own mark — no other-person dots. The per-person cost breakdown (`components/booth/person-breakdown.tsx`) is admin-only. Marks are still returned by the event API.
- **My purchases** (`/account`, `components/settings/purchases-section.tsx`): per-event list of products the viewer marked purchased (`GET /api/me/purchases`), un-mark per row, "Clear all in this event" / "Clear all" (`DELETE /api/me/purchases` with optional `{ eventId }`). **Export** per event or all, as **CSV** (UTF-8 BOM) or **Excel .xlsx** (hand-built OOXML zipped with fflate, bold header, numeric qty/price cells; "all" = one sheet per event) via `lib/export.ts` — fully client-side. Columns: Booth, Item, Size, Category, Qty, Unit price, Currency, Line total, Planned.
- **Admin person management** (`/admin/persons`): `GET /api/admin/persons` (with mark/product counts), `DELETE /api/admin/persons/[id]` (refuses persons linked to a user), `DELETE /api/admin/persons/orphans` (bulk-delete persons not linked to any user). Public `GET /api/persons` INNER-JOINs users, so orphans never appear in "View as".
- **App settings** (`/admin/settings`, `components/settings/app-settings-admin.tsx`): FX provider, display currency, refresh rates.
- **Booth discounts** (`components/booth/discounts-card.tsx`, `POST /api/booths/[id]/discounts`, `PUT/DELETE /api/discounts/[id]`, booth-edit gated):
  - **`buy_get_free`** — per currency, sort matching priced units desc, for every batch of `triggerQty` the cheapest `freeQty` are free.
  - **`bundle`** — only units in `bundleCurrency`; per batch of `triggerQty`, savings = `max(0, sum(batch) − bundlePrice)`.
  - Store helpers return GROSS amounts (`getPlannedCostByCurrency`, `getPaidCostByCurrency`, `getBoothPlannedByCurrency`, `getBoothPaidByCurrency`). The **net = gross − savings subtraction happens in the consumer** (`netOf()` in `components/events/booth-tile.tsx`, `subtractMap()` in `components/booth/shared.tsx`; used by booth-detail, booth-tile, event-detail, person-breakdown, city-planner). `getDiscountSavingsByCurrency` / `getBoothSavingsByCurrency(boothId)` return realised savings (purchased units only). `getBoothBuyEverythingByCurrency(boothId)` = person-independent "one of each" total (cheapest source for articles, qty 1), shown dimmed on booth tiles and the booth header. PUT clears the opposite type's fields when switching `type`.
- **Travel planner** (`components/travel/*`):
  - **Views**: travel events have a **Today ↔ Overview ↔ Timetable ↔ Calendar** toggle in `?view=` (`today` default, `plan` = overview); conventions always show the overview. `TripTimetable` (`trip-views.tsx`) flattens every city's itinerary into a day-by-day schedule with a "Jump to day" month navigator (days with entries glow; click scrolls to `#ttday-<ISO>`), add/edit in place; with `focusToday` it becomes the Today view (banner with date + current city, today + "Next up", placeholder when empty). `TripCalendar` is a day-column time grid with positioned blocks (duration from `time`→`endTime` for transport, else 60 min), lane layout for overlaps, an all-day band and a day quick-nav strip. Today's date is computed client-side to avoid hydration mismatch.
  - **City planner** (`city-planner-dialog.tsx`, calendar button on each travel location): logistics (transport/accommodation), day-grouped itinerary, shopping wishlist, per-city budget (booth products via the `getBooth*ByCurrency` helpers net of savings + wishlist items).
  - **Itinerary editor** (`itinerary-item-dialog.tsx`): the single add/edit surface — city, kind, title, transport from→to, date/time/arrival, price+currency, url, notes, multi-attachments (buffered on create, live on edit) and "Who's involved" (participant chips + free-text names).
  - **Trip map** (`trip-map-dialog.tsx`): Leaflet + OSM tiles, numbered city pins + route polyline; missing coordinates are geocoded on demand via `POST /api/locations/[id]/geocode` ([`server/utils/geocode.ts`](../server/utils/geocode.ts), Nominatim, ≤1 req/s so the dialog throttles). Popups are built from DOM nodes (`textContent`) because city names are user input.
  - **Receipts / settlements / participants**: see the schema table and [Settlements](#settlements-computed-no-table).
  - **Excel/CSV import** (`import-travel-dialog.tsx` + `lib/itinerary-import.ts`): parses an `.xlsx`/`.csv` day→place sheet client-side into city blocks with date ranges + per-day notes (legacy binary `.xls` is reported as an error instead of failing silently). **Create** mode (from `/events/create`, with travel/convention toggle + name) and **append** mode (Import button on a travel event, `targetEvent`). Preview flags every stop/day-item ADD or SKIP; append de-dupes stops by `normKey(name)` + identical date range and day-items by `date|normKey(title)`. Commit fans out `POST /api/locations` + `POST /api/itinerary`, then refreshes or routes to the new event. Convention imports create halls and skip itinerary items.
- **i18n**: English + German throughout, `{name}` interpolation.

## Environment Variables
| Var | Purpose | Default |
|-----|---------|---------|
| `ADMIN_DEFAULT_USERNAME` | First-run admin username | `admin` |
| `ADMIN_DEFAULT_PASSWORD` | First-run admin password (only used if no users exist) | random, printed once |
| `DB_PATH` | SQLite file path | `./data/merch-tracker.db` (Docker image: `/app/data/merch-tracker.db`) |
| `UPLOAD_DIR` | Where uploaded files are stored | `./public/uploads` (dev) / `/app/uploads` (Docker) |
| `HOSTNAME` / `PORT` | Listen address of the standalone server | `0.0.0.0` / `3000` (set in the Dockerfile) |
| `NODE_ENV` | `production` makes the session cookie `Secure` | set by `next dev` / `next start` |

Document new env vars here and in `.env.example`.

## Quirks / Gotchas
- **Run `npm run gen:api` after adding/removing a `server/api/**` file** — the catch-all only knows routes in the generated manifest.
- **Uploads are served by a route**, not from `/public` (build-time snapshot). Don't move them.
- **immer freezes store state**: anything returned from `useEventsStore` is frozen — copy before mutating (`[...arr].sort()`, `{ ...obj }`); mutate store state only inside `set(d => …)` / `useEventsStore.setState(d => …)`.
- **Use `useEvents()`** (not a bare `useEventsStore.getState()`) in components that call getter methods during render, or they won't re-render when the tree or FX rates change.
- **Gate edits on `canEdit` (per event/booth), not on role** (`isEditing`). The legacy role gating was a bug source (booth-share editors couldn't annotate, itinerary edits ignored event permissions).
- **i18n keys go in both `en` and `de`** in `lib/i18n/messages.ts` — the `typeof en` type fails the build otherwise.
- **`AGENTS.md`** at the repo root is generated/re-added by `next dev` (Next's agent rules). It is untracked — don't commit it. It points at `node_modules/next/dist/docs/` — Next 16 differs from older versions (async `params` / `cookies()`, etc.); check those docs before using unfamiliar Next APIs.
- Radix dialogs/sheets/popovers render at `z-50`; the top bar is `z-40`. Custom fullscreen overlays use `fixed inset-0 z-50` (the catalog viewer also locks body scroll).
- `useSearchParams()` in a client page needs a `<Suspense>` boundary in the route's `page.tsx`.
- Browser-only libraries (tesseract.js, qr-scanner, leaflet, exifr) must be `await import()`-ed inside effects/handlers, never at module top level of a component rendered on the server.
- `lib/session.ts` is `server-only`; never import it (or `server/**`) from a client component.
- **Person ↔ user link**: every User has an auto-created Person (`users.personId`, 1:1) via `createPersonForUser(userId, displayName)` in `server/utils/auth.ts` — call it from every new user creation path. The current-person filter defaults to the logged-in user's own person; admins can override via "View as" on `/account`. Legacy standalone persons are not auto-cleaned (use `/admin/persons`).

## Adding New Features
- **New entity** → `server/db/schema.ts` + `CREATE TABLE IF NOT EXISTS` / guarded `ALTER` in `server/db/index.ts` → handlers in `server/api/**` following existing patterns (gate with `requireEventEdit` / `requireBoothEdit` / `requireRole`) → `npm run gen:api` → types + actions in `stores/events.ts` (or a new store).
- **New dialog** → `components/<area>/<name>-dialog.tsx` using shadcn `Dialog` with `open` / `onOpenChange` props.
- **New page** → `app/(app)/<route>/page.tsx` (Server Component: metadata + Suspense) + a `'use client'` component next to it. Settings pages go under `app/(app)/(settings)/` (add admin-only paths to `ADMIN_PATHS` and the nav in `settings-frame.tsx`).
- **New shadcn component** → `npx shadcn@latest add <name>` (config in `components.json`).
- **New strings** → both `en` and `de` in `lib/i18n/messages.ts`.
- **New env var** → document here + `.env.example`.

## Running the App
```bash
npm install
npm run dev        # http://localhost:3000 (next dev, Turbopack)
npm run lint       # tsc --noEmit (type check)
npm run build      # next build → .next/standalone
npm run start      # next start (production; session cookie is Secure)
npm run gen:api    # regenerate server/api-manifest.ts
npm run db:studio  # Drizzle Studio
npm run reset-admin
```
**Docker:** GitHub Actions ([`.github/workflows/docker.yml`](../.github/workflows/docker.yml)) builds the image on every push to `main` (native amd64 + arm64 runners, merged into one multi-arch tag) and publishes `ghcr.io/d3nisty/merch-tracker:latest` + `:sha-<short>`. `docker-compose.yml` uses that image — servers update with `docker compose pull && docker compose up -d`. Build locally with `docker build -t ghcr.io/d3nisty/merch-tracker:latest .` (multi-stage `node:22-alpine`, runs `node server.js` from the standalone output; `./data` and `./uploads` are bind-mounted). See [`README.md`](../README.md).

## Roadmap
- ~~Phase 3–5~~ Done: per-mutation guards, per-event ownership + public/private + user/group sharing, magic-link invites, per-product visibility, booth-level shares.
- ~~Next.js port~~ Done (see `PORTING.md`); a visual redesign is the next step.
- **Phase 6 candidates** — view-share users adding their own products (a "contribute" level between view and edit); per-product sharing; email delivery for invites.

## Future Ideas
- Export shopping list to PDF
- Budget cap alerts
- Barcode/price tag OCR improvement with image preprocessing
