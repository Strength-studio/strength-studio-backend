# syntax=docker/dockerfile:1.7
FROM node:22-bookworm-slim@sha256:be979e5523c76fa4d5ca4ebd3099078f220aa47ec39c48ad5b5df9314debd6eb AS base
ARG STUDIO_SOURCE_SHA=development
LABEL org.opencontainers.image.revision=$STUDIO_SOURCE_SHA
ENV CI=true
ENV PNPM_HOME=/pnpm
ENV PATH="$PNPM_HOME:$PATH"
RUN apt-get update && DEBIAN_FRONTEND=noninteractive apt-get upgrade -y && apt-get install -y --no-install-recommends openssl ca-certificates && rm -rf /var/lib/apt/lists/*
RUN corepack enable && corepack prepare pnpm@10.34.9 --activate
WORKDIR /app

FROM base AS deps
ARG STUDIO_SOURCE_SHA=development
LABEL org.opencontainers.image.revision=$STUDIO_SOURCE_SHA
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY apps/backend/package.json ./apps/backend/package.json
COPY apps/backend/prisma ./apps/backend/prisma
RUN pnpm install --frozen-lockfile --filter @strength-studio/backend...

FROM deps AS builder
ARG STUDIO_SOURCE_SHA=development
LABEL org.opencontainers.image.revision=$STUDIO_SOURCE_SHA
COPY apps/backend/tsconfig.json ./apps/backend/tsconfig.json
COPY apps/backend/src ./apps/backend/src
RUN DATABASE_URL=postgresql://localhost/unused \
    MIGRATION_DATABASE_URL=postgresql://localhost/unused \
    pnpm --filter @strength-studio/backend db:generate && \
    pnpm --filter @strength-studio/backend build && \
    mkdir -p /tmp/generated-prisma && \
    cp -a "$(node -p "require('node:path').resolve(require.resolve('./apps/backend/node_modules/@prisma/client/package.json'), '../../../.prisma')")" /tmp/generated-prisma/.prisma

FROM builder AS migrator
ARG STUDIO_SOURCE_SHA=development
LABEL org.opencontainers.image.revision=$STUDIO_SOURCE_SHA
RUN rm -rf /usr/local/lib/node_modules/npm /usr/local/lib/node_modules/corepack /root/.cache/node/corepack && rm -f /usr/local/bin/npm /usr/local/bin/npx /usr/local/bin/corepack /usr/local/bin/pnpm /usr/local/bin/pnpx /usr/local/bin/yarn /usr/local/bin/yarnpkg
USER node
CMD ["node", "apps/backend/node_modules/prisma/build/index.js", "migrate", "deploy", "--schema", "apps/backend/prisma/schema.prisma"]

FROM base AS prod-deps
ARG STUDIO_SOURCE_SHA=development
LABEL org.opencontainers.image.revision=$STUDIO_SOURCE_SHA
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY apps/backend/package.json ./apps/backend/package.json
RUN pnpm install --frozen-lockfile --prod --filter @strength-studio/backend...
COPY --from=builder /tmp/generated-prisma/.prisma /tmp/generated-prisma/.prisma
RUN cp -a /tmp/generated-prisma/.prisma "$(node -p "require('node:path').resolve(require.resolve('./apps/backend/node_modules/@prisma/client/package.json'), '../../..')")" && \
    rm -rf /tmp/generated-prisma

FROM node:22-bookworm-slim@sha256:be979e5523c76fa4d5ca4ebd3099078f220aa47ec39c48ad5b5df9314debd6eb AS runtime
ARG STUDIO_SOURCE_SHA=development
LABEL org.opencontainers.image.revision=$STUDIO_SOURCE_SHA
LABEL io.strength-studio.schema="20261223000000_coach_cancel_own_decision_guard"
LABEL io.strength-studio.attendance-policy="ABP-v1"
WORKDIR /app
ENV NODE_ENV=staging
ENV API_HOST=0.0.0.0
ENV API_PORT=3000

RUN apt-get update && DEBIAN_FRONTEND=noninteractive apt-get upgrade -y && apt-get install -y --no-install-recommends openssl ca-certificates && rm -rf /var/lib/apt/lists/* && rm -rf /usr/local/lib/node_modules/npm /usr/local/lib/node_modules/corepack && rm -f /usr/local/bin/npm /usr/local/bin/npx /usr/local/bin/corepack /usr/local/bin/pnpm /usr/local/bin/pnpx /usr/local/bin/yarn /usr/local/bin/yarnpkg && \
    mkdir -p /var/lib/strength-studio/sandbox-mail && \
    chown -R node:node /var/lib/strength-studio && \
    chmod 0700 /var/lib/strength-studio/sandbox-mail

COPY --from=prod-deps --chown=node:node /app/package.json ./package.json
COPY --from=prod-deps --chown=node:node /app/pnpm-workspace.yaml ./pnpm-workspace.yaml
COPY --from=prod-deps --chown=node:node /app/node_modules ./node_modules
COPY --from=prod-deps --chown=node:node /app/apps/backend/package.json ./apps/backend/package.json
COPY --from=prod-deps --chown=node:node /app/apps/backend/node_modules ./apps/backend/node_modules
COPY --from=builder --chown=node:node /app/apps/backend/dist ./apps/backend/dist
COPY --from=builder --chown=node:node /app/apps/backend/prisma/schema.prisma ./apps/backend/prisma/schema.prisma
COPY --from=builder --chown=node:node /app/apps/backend/prisma/migrations ./apps/backend/prisma/migrations

USER node
EXPOSE 3000

HEALTHCHECK --interval=15s --timeout=5s --start-period=20s --retries=3 \
  CMD ["node", "-e", "fetch('http://127.0.0.1:' + (process.env.API_PORT || 3000) + '/api/v1/health').then(r => process.exit(r.ok ? 0 : 1)).catch(() => process.exit(1))"]

CMD ["node", "apps/backend/dist/main.js"]
