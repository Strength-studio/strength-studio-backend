# syntax=docker/dockerfile:1.7
FROM node:22-bookworm-slim AS base
ENV CI=true
ENV PNPM_HOME=/pnpm
ENV PATH="$PNPM_HOME:$PATH"
RUN corepack enable && corepack prepare pnpm@10.34.9 --activate
WORKDIR /app

FROM base AS deps
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY apps/backend/package.json ./apps/backend/package.json
COPY apps/backend/prisma ./apps/backend/prisma
RUN pnpm install --frozen-lockfile --filter @strength-studio/backend...

FROM deps AS builder
COPY apps/backend/tsconfig.json ./apps/backend/tsconfig.json
COPY apps/backend/src ./apps/backend/src
RUN DATABASE_URL=postgresql://localhost/unused \
    MIGRATION_DATABASE_URL=postgresql://localhost/unused \
    pnpm --filter @strength-studio/backend db:generate && \
    pnpm --filter @strength-studio/backend build && \
    pnpm prune --prod

FROM node:22-bookworm-slim AS runtime
WORKDIR /app
ENV NODE_ENV=staging
ENV API_HOST=0.0.0.0
ENV API_PORT=3000

RUN mkdir -p /var/lib/strength-studio/sandbox-mail && \
    chown -R node:node /var/lib/strength-studio && \
    chmod 0700 /var/lib/strength-studio/sandbox-mail

COPY --from=builder --chown=node:node /app/package.json ./package.json
COPY --from=builder --chown=node:node /app/pnpm-workspace.yaml ./pnpm-workspace.yaml
COPY --from=builder --chown=node:node /app/node_modules ./node_modules
COPY --from=builder --chown=node:node /app/apps/backend/package.json ./apps/backend/package.json
COPY --from=builder --chown=node:node /app/apps/backend/node_modules ./apps/backend/node_modules
COPY --from=builder --chown=node:node /app/apps/backend/dist ./apps/backend/dist
COPY --from=builder --chown=node:node /app/apps/backend/prisma/schema.prisma ./apps/backend/prisma/schema.prisma
COPY --from=builder --chown=node:node /app/apps/backend/prisma/migrations ./apps/backend/prisma/migrations

USER node
EXPOSE 3000

HEALTHCHECK --interval=15s --timeout=5s --start-period=20s --retries=3 \
  CMD ["node", "-e", "fetch('http://127.0.0.1:' + (process.env.API_PORT || 3000) + '/api/v1/health').then(r => process.exit(r.ok ? 0 : 1)).catch(() => process.exit(1))"]

CMD ["node", "apps/backend/dist/main.js"]
