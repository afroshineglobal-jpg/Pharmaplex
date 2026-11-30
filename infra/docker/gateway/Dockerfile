# The PharmaPlex gateway (P0A design, section 4): one small nginx that serves
# the admin app and the storefront and passes /api and /socket.io to the API.
# The host nginx sends it all PharmaPlex traffic on 127.0.0.1.
#
# Build from the repo root: docker build -f infra/docker/gateway/Dockerfile .
FROM node:24-alpine AS build
RUN corepack enable
WORKDIR /repo
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml tsconfig.base.json ./
COPY apps/web/package.json apps/web/
COPY apps/portal/package.json apps/portal/
COPY packages/contracts/package.json packages/contracts/
COPY packages/domain/package.json packages/domain/
COPY packages/ui/package.json packages/ui/
COPY packages/api-client/package.json packages/api-client/
RUN pnpm install --frozen-lockfile --filter "@pharmaplex/web..." --filter "@pharmaplex/portal..."
COPY packages/config/tsconfig packages/config/tsconfig
COPY packages/contracts packages/contracts
COPY packages/domain packages/domain
COPY packages/ui packages/ui
COPY packages/api-client packages/api-client
COPY apps/web apps/web
COPY apps/portal apps/portal
# Admin app at "/"; the storefront twice: at "/" (production host) and
# under "/shop/" (staging, where one host serves everything). The staging
# copies of both apps turn on the previews (apps/portal/src/preview/flag.ts,
# apps/web/src/features/imports-preview/data.ts).
RUN pnpm --filter @pharmaplex/web build \
 && cd apps/web && VITE_ADMIN_PREVIEW=true pnpm exec vite build --outDir dist-staging && cd ../.. \
 && pnpm --filter @pharmaplex/portal build \
 && cd apps/portal && VITE_PORTAL_PREVIEW=true pnpm exec vite build --base=/shop/ --outDir dist-shop

FROM nginx:1.29-alpine
LABEL com.pharmaplex.project="pharmaplex" com.pharmaplex.service="gateway"
COPY --from=build /repo/apps/web/dist /srv/admin
COPY --from=build /repo/apps/web/dist-staging /srv/staging-admin
COPY --from=build /repo/apps/portal/dist /srv/portal
COPY --from=build /repo/apps/portal/dist-shop /srv/staging-shop/shop
COPY infra/docker/gateway/conf /etc/nginx/ppx
COPY infra/docker/gateway/40-ppx-gateway.sh /docker-entrypoint.d/40-ppx-gateway.sh
RUN chmod +x /docker-entrypoint.d/40-ppx-gateway.sh && rm -f /etc/nginx/conf.d/default.conf
EXPOSE 80
HEALTHCHECK --interval=30s --timeout=3s CMD wget -qO- http://127.0.0.1/gateway-health || exit 1
