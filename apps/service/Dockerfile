# FXLock service (quote signer, indexer, keeper, wallet API, faucet).
# Build context is the repository root:
#   docker build -f apps/service/Dockerfile -t fxlock-service .
# Start command: node /app/apps/service/dist/main.js

FROM node:24-slim
WORKDIR /app
RUN npm install -g pnpm@12.15.0

# Every workspace manifest is needed for --frozen-lockfile; install is cached
# across source changes.
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml tsconfig.base.json ./
COPY packages/sdk/package.json packages/sdk/
COPY packages/test-vectors/package.json packages/test-vectors/
COPY apps/service/package.json apps/service/
COPY apps/web/package.json apps/web/
COPY scripts/package.json scripts/
RUN pnpm install --frozen-lockfile --filter "@fxlock/service..."

COPY packages ./packages
COPY apps/service ./apps/service
# The service build compiles @fxlock/sdk first (see apps/service/package.json).
RUN pnpm --filter @fxlock/service build

ENV NODE_ENV=production
WORKDIR /app/apps/service
USER node
EXPOSE 3000
CMD ["node", "/app/apps/service/dist/main.js"]
