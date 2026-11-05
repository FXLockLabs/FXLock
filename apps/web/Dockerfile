# FXLock web app (static, served by nginx).
# Build context is the repository root:
#   docker build -f apps/web/Dockerfile -t fxlock-web .
# Runtime env: API_URL (service base URL), PORT (default 8080).

FROM node:24-slim AS build
RUN corepack enable
WORKDIR /app

COPY package.json pnpm-lock.yaml pnpm-workspace.yaml tsconfig.base.json ./
COPY packages/sdk/package.json packages/sdk/
COPY packages/test-vectors/package.json packages/test-vectors/
COPY apps/service/package.json apps/service/
COPY apps/web/package.json apps/web/
COPY scripts/package.json scripts/
RUN pnpm install --frozen-lockfile

COPY packages/test-vectors ./packages/test-vectors
COPY apps/web ./apps/web
RUN pnpm --filter @fxlock/web build

FROM nginx:1.27-alpine
ENV PORT=8080
COPY apps/web/docker/default.conf.template /etc/nginx/templates/default.conf.template
COPY apps/web/docker/40-fxlock-config.sh /docker-entrypoint.d/40-fxlock-config.sh
COPY --from=build /app/apps/web/dist /usr/share/nginx/html
EXPOSE 8080
