# syntax=docker/dockerfile:1.7
FROM node:22-bookworm-slim AS base
ENV CI=true
ENV PNPM_HOME=/pnpm
ENV PATH="$PNPM_HOME:$PATH"
ENV NEXT_TELEMETRY_DISABLED=1
RUN corepack enable && corepack prepare pnpm@10.34.9 --activate
WORKDIR /app

FROM base AS deps
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY apps/dashboard/package.json ./apps/dashboard/package.json
RUN pnpm install --frozen-lockfile --filter @strength-studio/dashboard...

FROM deps AS builder
COPY apps/dashboard ./apps/dashboard
RUN pnpm --filter @strength-studio/dashboard build

FROM base AS prod-deps
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY apps/dashboard/package.json ./apps/dashboard/package.json
RUN pnpm install --frozen-lockfile --prod --filter @strength-studio/dashboard...

FROM node:22-bookworm-slim AS runtime
WORKDIR /app/apps/dashboard
ENV NODE_ENV=production
ENV NEXT_TELEMETRY_DISABLED=1
ENV HOSTNAME=0.0.0.0
ENV PORT=3001

COPY --from=prod-deps --chown=node:node /app/node_modules /app/node_modules
COPY --from=prod-deps --chown=node:node /app/apps/dashboard/package.json ./package.json
COPY --from=prod-deps --chown=node:node /app/apps/dashboard/node_modules ./node_modules
COPY --from=builder --chown=node:node /app/apps/dashboard/next.config.mjs ./next.config.mjs
COPY --from=builder --chown=node:node /app/apps/dashboard/.next ./.next

USER node
EXPOSE 3001

HEALTHCHECK --interval=15s --timeout=5s --start-period=20s --retries=3 \
  CMD ["node", "-e", "fetch('http://127.0.0.1:' + (process.env.PORT || 3001) + '/').then(r => process.exit(r.ok ? 0 : 1)).catch(() => process.exit(1))"]

CMD ["./node_modules/.bin/next", "start", "--hostname", "0.0.0.0", "--port", "3001"]
