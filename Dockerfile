# syntax=docker/dockerfile:1
# Builds the hiveit service image from the repo root: `docker build .`
# The image contains the API and the dashboard's static export, so one
# container serves both from one origin. Published as ghcr.io/siddsarkar/hiveit
# by .github/workflows/release-image.yml; deploy/compose.yaml runs it.
ARG NODE_VERSION=24
ARG PNPM_VERSION=11.21.0

FROM node:${NODE_VERSION}-alpine AS base
ARG PNPM_VERSION
RUN npm install -g pnpm@${PNPM_VERSION}
# Registry fetches through Docker NAT can flake; retry hard and go easy on it.
ENV npm_config_fetch_retries=5 \
    npm_config_fetch_retry_maxtimeout=60000 \
    npm_config_network_concurrency=6
WORKDIR /repo

# Manifests only, so dependency layers are cached until a package.json changes.
FROM base AS manifests
COPY pnpm-lock.yaml pnpm-workspace.yaml package.json ./
COPY apps/api/package.json apps/api/
COPY apps/dashboard/package.json apps/dashboard/
COPY packages/core/package.json packages/core/
COPY packages/express/package.json packages/express/
COPY packages/browser/package.json packages/browser/
COPY packages/next/package.json packages/next/
COPY tooling/tsconfig/package.json tooling/tsconfig/

FROM manifests AS build
# --ignore-scripts: no husky/.git in the image.
RUN --mount=type=cache,id=pnpm-store,target=/pnpm/store \
    pnpm install --store-dir /pnpm/store --frozen-lockfile --ignore-scripts \
      --filter @hiveit/api... --filter @hiveit/dashboard...
COPY tooling/tsconfig/ tooling/tsconfig/
COPY packages/ packages/
COPY apps/api/ apps/api/
COPY apps/dashboard/ apps/dashboard/
RUN pnpm --filter @hiveit/api build \
 && NEXT_TELEMETRY_DISABLED=1 pnpm --filter @hiveit/dashboard build

FROM manifests AS prod-deps
RUN --mount=type=cache,id=pnpm-store,target=/pnpm/store \
    pnpm install --store-dir /pnpm/store --frozen-lockfile --ignore-scripts --prod --filter @hiveit/api...

FROM node:${NODE_VERSION}-alpine AS runtime
# The service runs `node dist/index.js` and nothing else: patch the OS, then
# drop npm and its bundled dependencies, which are only attack surface here.
RUN apk upgrade --no-cache \
 && rm -rf /usr/local/lib/node_modules/npm /usr/local/bin/npm /usr/local/bin/npx
ENV NODE_ENV=production \
    HIVEIT_DASHBOARD_DIR=/app/dashboard
# Links the GHCR package to the repository; the release workflow adds the version labels.
LABEL org.opencontainers.image.source="https://github.com/siddsarkar/hiveit" \
      org.opencontainers.image.licenses="MIT"
WORKDIR /app
# pnpm's node_modules use relative symlinks, so copying both trees keeps them valid.
COPY --from=prod-deps /repo/node_modules ./node_modules
COPY --from=prod-deps /repo/apps/api/node_modules ./apps/api/node_modules
COPY --from=prod-deps /repo/apps/api/package.json ./apps/api/package.json
COPY --from=build /repo/apps/api/dist ./apps/api/dist
COPY --from=build /repo/apps/api/migrations ./apps/api/migrations
COPY --from=build /repo/apps/dashboard/out ./dashboard
WORKDIR /app/apps/api
USER node
EXPOSE 3000
HEALTHCHECK --interval=15s --timeout=3s --start-period=20s --retries=5 \
  CMD wget -qO- http://127.0.0.1:3000/health || exit 1
CMD ["node", "dist/index.js"]
