# Kaimono

*買い物 — "shopping".* Formerly MerchTracker; technical identifiers (repo, Docker service `merch-tracker`, database file `merch-tracker.db`) keep the old name so existing installs keep working.

Plan your merch purchases for anime conventions and travel destinations. Upload catalog pages, draw rectangles on items, mark them off as you buy them, compare prices across shops, and track per-booth spending — all in a self-hosted Next.js + SQLite app.

![Two modes](https://img.shields.io/badge/modes-Convention%20%2F%20Travel-purple)
![Next.js 16](https://img.shields.io/badge/next.js-16-000000)
![SQLite](https://img.shields.io/badge/db-SQLite-003B57)
![License](https://img.shields.io/badge/license-MIT-blue)

---

## Features

- **Convention mode**: Halls → Booths → Catalogs/Articles/Receipts → Products
- **Travel mode**: Countries / Cities → Shops with date ranges
- **Interactive hall plans**: Upload a floor plan image, click to drop booth markers, drag to reposition
- **QR scan to booth**: Scan a booth's QR code (its website / social link) with the phone camera and jump straight to that booth
- **OCR booth-number detection**: Tesseract.js reads booth numbers off your floor plan image and pins them automatically
- **Catalog annotations**: Drag a rectangle over an item on a scanned catalog page → it becomes a product with size and price variants. Zoom, pan and draw on touch screens too. *Serial drawing* for price lists with many unnamed prints: the next box inherits sizes, prices and category, and empty names are numbered automatically ("Print 4"). Swipe between catalog pages on mobile
- **Shopping list**: Every item you drew on a booth's catalog pages in one list, with a crop of the picture — tap to jump to it
- **Offline mode**: "Save offline" downloads an event (pages, catalog pictures, floor plans) for convention halls without reception; Plan / Bought marks made offline sync automatically when you're back online. Installable as an app (Add to Home Screen)
- **My route**: Your planned booths highlighted on the hall plan in a walking order (must-haves first), with a next-stop card and visited ticks, filterable by visit day
- **Group coordination at the con**: live booth status (sold out / restock at 14:00 / closed + note) shared with everyone, buy items for friends and see "who owes whom", automatic refresh every 30 s
- **Budget & cash**: your own budget per event with a warning before you overspend, payment method per purchase and a "cash left" counter; bundle hints like "1 more A4 and the 3-for-€40 deal applies"
- **Fandom tags & visit days**: tag booths, filter the hall list by fandom, plan which day to visit each booth
- **Page prices**: section prices per catalog page ("A3/A4/A6 = 20/15/6 €") fill in automatically when you pick a size
- **Exhibitor import**: turn an artist-alley list (.xlsx / .csv) into halls and booths with numbers, links and tags
- **Haul overview**: everything you bought with pictures, totals by category and booth, export and print to PDF
- **Article galleries**: Multiple price sources per item (shop name, price, link) with "planned" / "paid" tracking
- **Receipt mode**: Tick off purchases against a checklist while standing at the booth
- **Cost tracking**: Per-booth, per-event, per-currency totals, with optional conversion to a display currency (Visa or ECB/Frankfurter rates)
- **Booth discounts**: "Buy N get M free" and "N for a fixed price" rules applied automatically to your totals
- **Travel planner**: Day-by-day itinerary (Today / Timetable / Calendar views), city planner, trip map, Excel/CSV import
- **Shared receipts & settlements**: Attach city receipts, assign items to travel companions, see who owes whom
- **Global search**: ⌘K / Ctrl+K palette across events, booths, products, itinerary and files
- **User accounts**: Admin / editor / regular-user roles, scrypt-hashed passwords, httpOnly session cookies
- **Public / private events**: Mark an event public for anyone-can-view, or keep it private to you and people you invite
- **Per-event sharing**: Invite individual users or whole groups to view or edit specific events
- **Booth-level sharing**: Give someone access to a single booth (e.g. an artist editing their own booth) without exposing the whole event
- **Magic-link invites**: Generate a shareable URL — the recipient signs up (or signs in) and is auto-added to the event (or booth) with the level you chose
- **Groups**: Create named groups, add members, share events with the whole group at once
- **Per-person marks**: Everyone marks what *they* plan to buy and have bought, with their own quantities and totals
- **Per-product privacy**: Products you add to a shared event are visible only to you + the event owner + edit-share collaborators — other view-share users don't see your "wishlist" items
- **Export**: Download your purchases as CSV or Excel
- **Admin user management**: Admins can create users, change roles, reset passwords from `/admin/users`; bulk-grant permissions from `/admin/permissions`
- **Guest view**: Browse public events without an account — personal info, paid status, and spent totals are hidden (admins can switch guest browsing off in **Settings → App settings**)
- **i18n**: English + German throughout

---

## Quick start with Docker Compose

> Already running an older version that was set up with `git clone` + `docker compose up --build`? See [Migrating an existing install](#migrating-an-existing-install).

### 1. Get the compose file

Every push to `main` builds a ready-made image (amd64 + arm64) with GitHub Actions and publishes it as `ghcr.io/d3nisty/merch-tracker:latest`. The server only needs the compose file — no git checkout, no Node, no build:

```bash
mkdir kaimono && cd kaimono
curl -O https://raw.githubusercontent.com/D3nisty/merch-tracker/main/docker-compose.yml
curl -o .env.example https://raw.githubusercontent.com/D3nisty/merch-tracker/main/.env.example
```

Want to build from source instead? Clone the repo and run `docker build -t ghcr.io/d3nisty/merch-tracker:latest .` before step 3.

Image tags: `latest` follows `main`; every commit is also published as `sha-<short-hash>`, so you can pin or roll back by changing the `image:` line in `docker-compose.yml`. Git tags like `v1.2.0` additionally publish `1.2.0`.

### 2. Set the admin password (optional but recommended)

```bash
cp .env.example .env
```

Edit `.env` and set:

```env
ADMIN_DEFAULT_USERNAME=admin
ADMIN_DEFAULT_PASSWORD=your-strong-password-here
```

> If you skip this step, a random password is generated on first boot and printed to the container logs once. Read it from `docker compose logs merch-tracker`.

### 3. Boot

```bash
docker compose pull
docker compose up -d
```

The app is now running on **http://localhost:3000**.

> The container runs in production mode, so session cookies are marked `Secure`. Chrome and Firefox accept them on `http://localhost` (Safari may not), but from any other host you need HTTPS in front of the app (see [Behind a reverse proxy](#behind-a-reverse-proxy-caddy--nginx--traefik)).

### 4. Sign in

Open `http://localhost:3000/login` and use the credentials from your `.env` (or the random one from the logs). Change it in **Settings** → **Account** → **Change password** afterwards.

---

## What gets persisted

The compose file creates two bind-mounted directories in your project root:

```
./data/        — SQLite database (merch-tracker.db + WAL files)
./uploads/     — Uploaded catalog, receipt, floor-plan and attachment files
```

Back these up to preserve your data. Everything else is ephemeral.

---

## Configuration

All settings are environment variables. The compose file reads an optional `.env` (`env_file` with `required: false`), so anything in `.env` is passed straight into the container.

| Variable | Purpose | Default |
|---|---|---|
| `ADMIN_DEFAULT_USERNAME` | First-run admin username | `admin` |
| `ADMIN_DEFAULT_PASSWORD` | First-run admin password (only used if the `users` table is empty) | random, printed once |
| `DB_PATH` | SQLite database file | `/app/data/merch-tracker.db` in the image, `./data/merch-tracker.db` locally |
| `UPLOAD_DIR` | Where uploaded files are written | `/app/uploads` in the image, `./public/uploads` locally |
| `HOSTNAME` | Listen address | `0.0.0.0` |
| `PORT` | Listen port | `3000` |

`ADMIN_DEFAULT_*` are only consulted on the very first run when no users exist. After that, change passwords through the **Account** page or with the reset script below.

Exchange-rate provider and display currency are set in the app by an admin under **Settings** → **App settings** (`/admin/settings`).

---

## Common operations

### Update to a new version

```bash
docker compose pull && docker compose up -d
```

`data/` and `uploads/` are bind mounts, so updates never touch your data. Want fully automatic updates? Add [Watchtower](https://containrrr.dev/watchtower/) to the server; it pulls new images as soon as GitHub Actions publishes them.

The DB schema auto-migrates on startup (idempotent `CREATE TABLE IF NOT EXISTS` / additive `ALTER TABLE`).

### Migrating an existing install

If your server still runs a git checkout that builds the image itself (including the old Nuxt version), switch over in the same folder. The database and uploads are fully compatible and stay where they are:

```bash
git pull                 # brings the new docker-compose.yml (uses the prebuilt image)
docker compose pull
docker compose up -d
```

Check your `.env` while you're at it: the database path variable is `DB_PATH` (only needed if you changed it) and the listen address is `HOSTNAME`, not `HOST`. After this, the git checkout is no longer needed — you can move `docker-compose.yml`, `.env`, `data/` and `uploads/` into a fresh folder and delete the rest.

### View logs

```bash
docker compose logs -f merch-tracker
```

### Reset everything

```bash
docker compose down
rm -rf data uploads
docker compose up -d
```

### Reset just the admin password

Non-destructive — keeps all your events/booths/products, only rewrites the admin password hash and clears active sessions.

Local (requires a `.env` file — the script runs with `node --env-file=.env`):

```bash
npm run reset-admin
```

Docker, from a source checkout on the host (host has Node and the project's dependencies installed):

```bash
docker compose stop merch-tracker
npm run reset-admin                  # writes to ./data/merch-tracker.db via the bind mount
docker compose start merch-tracker
```

Docker (host has no Node — run the script inside the container; the image ships `scripts/` and `better-sqlite3`):

```bash
docker compose exec merch-tracker \
  node /app/scripts/reset-admin.mjs /app/data/merch-tracker.db
```

The script reads `ADMIN_DEFAULT_USERNAME` / `ADMIN_DEFAULT_PASSWORD` from the environment (`.env` locally; inside the container they come from the compose `env_file`, so restart the container after editing `.env`). Change those first if you want a different value.

If you'd rather wipe the database entirely (loses everything):

```bash
docker compose down
rm data/merch-tracker.db data/merch-tracker.db-shm data/merch-tracker.db-wal
docker compose up -d
```

### Behind a reverse proxy (Caddy / nginx / Traefik)

The app listens on plain HTTP. Terminate TLS at the proxy and forward to port 3000 (`localhost:3000` from the host, or `http://merch-tracker:3000` from a proxy container on the same Docker network). Session cookies are `Secure` whenever `NODE_ENV=production` (always the case in the Docker image), so HTTPS at the edge is required for cookies to stick.

Caddy example:

```caddy
merch.example.com {
    reverse_proxy localhost:3000
}
```

---

## Development (without Docker)

Requires Node 20.9+ (the Docker image uses Node 22). `better-sqlite3` is a native module, so a C/C++ build toolchain may be needed if no prebuilt binary matches your platform.

```bash
npm install
cp .env.example .env   # optional, set ADMIN_DEFAULT_PASSWORD
npm run dev            # http://localhost:3000
```

Scripts:

```
npm run dev          # Next.js dev server with hot reload
npm run build        # Production build (standalone server in .next/standalone)
npm run start        # Serve the production build (Secure cookies: use localhost or HTTPS).
                     # Docker runs the standalone server instead: node .next/standalone/server.js
npm run lint         # Type check (tsc --noEmit)
npm run gen:api      # Regenerate server/api-manifest.ts after adding/removing an API handler
npm run db:push      # Push the Drizzle schema to the DB (normally not needed — the app migrates on boot)
npm run db:studio    # Drizzle Studio (DB browser)
npm run reset-admin  # Reset the admin password (see above)
```

---

## Tech stack

- **[Next.js 16](https://nextjs.org)** (App Router) with **React 19** and TypeScript
- **[Tailwind CSS v4](https://tailwindcss.com)** + **[shadcn/ui](https://ui.shadcn.com)** (Radix primitives), [lucide](https://lucide.dev) icons, [sonner](https://sonner.emilkowal.ski) toasts
- **[Zustand](https://zustand.docs.pmnd.rs)** (+ immer) for state
- **[Drizzle ORM](https://orm.drizzle.team)** + **[better-sqlite3](https://github.com/WiseLibs/better-sqlite3)**
- **[Tesseract.js](https://github.com/naptha/tesseract.js)** for client-side OCR, **[qr-scanner](https://github.com/nimiq/qr-scanner)** for booth QR codes, **[Leaflet](https://leafletjs.com)** + OpenStreetMap for the trip map, **[dnd-kit](https://dndkit.com)** for drag-and-drop
- **Rolled-in-house auth**: Node's built-in `scrypt` for password hashing, httpOnly cookie sessions. No third-party auth service, no extra dependencies.

---

## Project layout (high-level)

```
app/         Next.js App Router: pages and layouts, the /api catch-all route, the /uploads file route
components/  React components (shadcn/ui primitives in components/ui, one folder per feature area)
stores/      Zustand stores (events, auth, persons, currency, ui)
lib/         Fetch wrapper, i18n (en/de), formatting, export/import helpers
hooks/       Shared React hooks
server/      Backend: API handlers (server/api), DB schema + bootstrap, auth/permission utilities
scripts/     API-manifest generator and the admin-password reset script
.github/     GitHub Actions workflow that builds + publishes the Docker image to ghcr.io
data/        SQLite database (gitignored)
public/      Static assets (uploads land in public/uploads in dev)
.claude/     Notes for AI agents working on the codebase
Dockerfile           Multi-stage build (Node 22-alpine, Next.js standalone output)
docker-compose.yml   One-service compose definition using the prebuilt ghcr.io image, with bind mounts
```

For deeper details — schema, auth design, API/file-server architecture, known quirks — see [`.claude/CLAUDE.md`](.claude/CLAUDE.md).

---

## Permission model

| Action | Who can do it |
|---|---|
| View a public event | Anyone, even logged out |
| View a private event | Admin, event owner, any user who has been shared with directly, any member of a group the event is shared with, or anyone who redeemed a valid invite link |
| See another collaborator's products on a shared event | Only the product creator + event owner + admin + edit-share collaborators. View-only shares see the event owner's products plus their own |
| Edit content in an event (add booths/products, upload images) | Admin, `editor` role, event owner, any user with an `edit`-level share |
| Edit content in a single booth | Anyone who can edit the event, plus users/groups with an `edit` share on that booth |
| Mark items as planned / bought for yourself | Any logged-in user who can view the event |
| Toggle public/private, share/unshare, mint/revoke invite links, delete the event | Admin or event owner only |
| Create a new event | Any logged-in user (they become the owner) |
| Manage users (create/delete/change role/reset password) | Admin only — `/admin/users` |
| Manage groups | Group owner or admin — `/admin/groups` |
| Add/remove members of a group | Group owner or admin; members can remove themselves (leave) |

Sessions are httpOnly, SameSite=Lax, 30-day TTL, and `Secure` in production. Passwords are scrypt-hashed with random per-user salts. No third-party auth service is involved. If a session expires mid-action, the client auto-redirects to `/login` with a `?redirect=` back-link.

---

## License

MIT — see [`LICENSE`](LICENSE).
