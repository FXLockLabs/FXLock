# FXLock service (quote signer, indexer, keeper).
# Build context is the repository root:
#   docker build -f apps/service/Dockerfile -t fxlock-service .

FROM node:24-slim AS build
RUN corepack enable
WORKDIR /app

# Manifests first for a cacheable install layer.
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml tsconfig.base.json ./
COPY packages/sdk/package.json packages/sdk/
COPY packages/test-vectors/package.json packages/test-vectors/
COPY apps/service/package.json apps/service/
COPY apps/web/package.json apps/web/
COPY scripts/package.json scripts/
RUN pnpm install --frozen-lockfile

COPY packages ./packages
COPY apps/service ./apps/service
RUN pnpm --filter @fxlock/sdk --filter @fxlock/service build

FROM node:24-slim
ENV NODE_ENV=production
WORKDIR /app
COPY --from=build /app /app
WORKDIR /app/apps/service
EXPOSE 3000
CMD ["node", "dist/main.js"]
