# syntax=docker/dockerfile:1

# ==============================================================================
# TeleMind Backend - Multi-Stage Production Dockerfile
# ==============================================================================

FROM node:22-bookworm-slim AS base
WORKDIR /app
ENV PNPM_HOME="/pnpm"
ENV PATH="$PNPM_HOME:$PATH"
ENV PUPPETEER_SKIP_CHROMIUM_DOWNLOAD=true
RUN apt-get update && apt-get install -y --no-install-recommends \
    openssl \
    ca-certificates \
    && rm -rf /var/lib/apt/lists/*
RUN corepack enable && corepack prepare pnpm@12.15.0 --activate

# ------------------------------------------------------------------------------
# Stage 1: Install all dependencies (with frozen lockfile, no browser download)
# ------------------------------------------------------------------------------
FROM base AS deps
COPY package.json pnpm-lock.yaml .npmrc ./
RUN pnpm install --frozen-lockfile --ignore-scripts

# ------------------------------------------------------------------------------
# Stage 2: Generate Prisma Client for Linux, compile NestJS, prune devDeps
# ------------------------------------------------------------------------------
FROM deps AS builder
COPY prisma ./prisma
COPY tsconfig.json nest-cli.json ./
COPY src ./src
RUN pnpm run build && pnpm prune --prod --ignore-scripts

# ------------------------------------------------------------------------------
# Stage 3: Minimal production runtime with OpenSSL, Chromium, tini, and non-root user
# ------------------------------------------------------------------------------
FROM node:22-bookworm-slim AS runner
WORKDIR /app

ENV NODE_ENV=production
ENV PORT=3060
ENV PUPPETEER_SKIP_CHROMIUM_DOWNLOAD=true
ENV PUPPETEER_EXECUTABLE_PATH=/usr/bin/chromium

RUN apt-get update && apt-get install -y --no-install-recommends \
    tini \
    openssl \
    ca-certificates \
    chromium \
    fonts-liberation \
    && rm -rf /var/lib/apt/lists/*

RUN groupadd --system --gid 1001 telemind \
    && useradd --system --uid 1001 --gid telemind --create-home telemind \
    && mkdir -p /app/.wwebjs_auth /app/.wwebjs_cache /app/storage/uploads \
    && chown -R telemind:telemind /app

COPY --from=builder --chown=telemind:telemind /app/package.json ./package.json
COPY --from=builder --chown=telemind:telemind /app/node_modules ./node_modules
COPY --from=builder --chown=telemind:telemind /app/dist ./dist
COPY --from=builder --chown=telemind:telemind /app/prisma ./prisma

USER telemind

EXPOSE 3060

HEALTHCHECK --interval=30s --timeout=5s --start-period=30s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:3060/api/v1/health').then((r)=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"

ENTRYPOINT ["/usr/bin/tini", "--"]
CMD ["node", "dist/main.js"]
