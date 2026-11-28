# Build from the repo root: docker build -f apps/api/Dockerfile .
FROM node:24-alpine AS build
RUN corepack enable
WORKDIR /repo
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml tsconfig.base.json ./
COPY apps/api/package.json apps/api/
COPY packages/domain/package.json packages/domain/
COPY packages/contracts/package.json packages/contracts/
RUN pnpm install --frozen-lockfile --filter "@pharmaplex/api..."
COPY packages packages
COPY apps/api apps/api
RUN pnpm --filter @pharmaplex/domain --filter @pharmaplex/contracts build \
 && pnpm --filter @pharmaplex/api build \
 && pnpm deploy --filter @pharmaplex/api --prod --legacy /out

FROM node:24-alpine
ENV NODE_ENV=production
WORKDIR /app
COPY --from=build --chown=node:node /out ./
USER node
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=5s --start-period=40s \
  CMD wget -qO- http://127.0.0.1:3000/api/health || exit 1
# Apply migrations, load demo data if SEED_DEMO=true, then start the API.
CMD ["sh", "-c", "npx prisma migrate deploy && node dist/seed/run-seed.js && exec node --enable-source-maps dist/main.js"]
