# Build from the repo root: docker build -f apps/worker/Dockerfile .
FROM node:24-alpine AS build
RUN corepack enable
WORKDIR /repo
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml tsconfig.base.json ./
COPY apps/worker/package.json apps/worker/
COPY packages/contracts/package.json packages/contracts/
COPY packages/domain/package.json packages/domain/
COPY packages/platform/package.json packages/platform/
RUN pnpm install --frozen-lockfile --filter "@pharmaplex/worker..."
COPY packages packages
COPY apps/worker apps/worker
RUN pnpm --filter "@pharmaplex/worker^..." build \
 && pnpm --filter @pharmaplex/worker build \
 && pnpm deploy --filter @pharmaplex/worker --prod --legacy /out

FROM node:24-alpine
ENV NODE_ENV=production
LABEL com.pharmaplex.project="pharmaplex" com.pharmaplex.service="worker"
WORKDIR /app
COPY --from=build --chown=node:node /out ./
USER node
EXPOSE 3001
HEALTHCHECK --interval=30s --timeout=5s --start-period=30s \
  CMD wget -qO- http://127.0.0.1:${WORKER_PORT:-3001}/health/live || exit 1
CMD ["node", "--enable-source-maps", "dist/main.js"]
