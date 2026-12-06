# ─── Stage 1: Build ────────────────────────────────────────────────────────
FROM node:22-alpine AS builder

# Native build tools required by better-sqlite3
RUN apk add --no-cache python3 make g++

WORKDIR /app
COPY package*.json ./
RUN npm ci

COPY . .
RUN npm run build

# ─── Stage 2: Runtime ──────────────────────────────────────────────────────
FROM node:22-alpine AS runner
WORKDIR /app

# Next standalone output: server.js + the minimal node_modules it traced
# (includes the compiled better-sqlite3 addon via serverExternalPackages).
COPY --from=builder /app/.next/standalone ./
COPY --from=builder /app/.next/static ./.next/static
COPY --from=builder /app/public ./public

# Maintenance scripts (admin password reset) need better-sqlite3 resolvable
# from /app/node_modules — copy the compiled module + its tiny dep tree.
COPY scripts ./scripts
COPY --from=builder /app/node_modules/better-sqlite3 ./node_modules/better-sqlite3
COPY --from=builder /app/node_modules/bindings ./node_modules/bindings
COPY --from=builder /app/node_modules/file-uri-to-path ./node_modules/file-uri-to-path

# Pre-create bind-mount targets so Docker doesn't create them root-owned.
RUN mkdir -p /app/uploads /app/data

ENV NODE_ENV=production
ENV HOSTNAME=0.0.0.0
ENV PORT=3000
ENV UPLOAD_DIR=/app/uploads
ENV DB_PATH=/app/data/merch-tracker.db

EXPOSE 3000
CMD ["node", "server.js"]
