# FXLock web app (static SPA served by Caddy).
# Build context is the repository root:
#   docker build -f apps/web/Dockerfile -t fxlock-web .
# Runtime env: API_URL (public URL of the service), PORT (default 8080).
# Start command: sh /usr/local/bin/start-web.sh (writes /srv/config.js, runs Caddy).

FROM node:24-slim AS build
WORKDIR /app
RUN npm install -g pnpm@12.15.0

# Every workspace manifest is needed for --frozen-lockfile.
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml tsconfig.base.json ./
COPY packages/sdk/package.json packages/sdk/
COPY packages/test-vectors/package.json packages/test-vectors/
COPY apps/service/package.json apps/service/
COPY apps/web/package.json apps/web/
COPY scripts/package.json scripts/
RUN pnpm install --frozen-lockfile --filter "@fxlock/web..."

COPY packages/test-vectors ./packages/test-vectors
COPY apps/web ./apps/web
RUN pnpm --filter @fxlock/web build

FROM caddy:2-alpine
COPY apps/web/Caddyfile /etc/caddy/Caddyfile
COPY apps/web/start-web.sh /usr/local/bin/start-web.sh
COPY --from=build /app/apps/web/dist /srv
ENV PORT=8080
EXPOSE 8080
CMD ["sh", "/usr/local/bin/start-web.sh"]
