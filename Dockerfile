FROM node:22-bookworm-slim AS dependencies
WORKDIR /app
ENV COREPACK_ENABLE_DOWNLOAD_PROMPT=0 \
    PUPPETEER_SKIP_DOWNLOAD=true
RUN corepack enable
COPY package.json pnpm-lock.yaml .npmrc ./
COPY pnpm-workspace.yaml ./pnpm-workspace.yaml
COPY prisma ./prisma
RUN apt-get update \
    && apt-get install -y --no-install-recommends openssl ca-certificates \
    && rm -rf /var/lib/apt/lists/*
RUN pnpm install --frozen-lockfile

FROM dependencies AS build
COPY . .
RUN pnpm build \
    && pnpm prune --prod

FROM node:22-bookworm-slim AS runtime
ENV NODE_ENV=production \
    PORT=3060 \
    PUPPETEER_EXECUTABLE_PATH=/usr/bin/chromium \
    CHROME_BIN=/usr/bin/chromium \
    NODE_OPTIONS=--max-old-space-size=640
WORKDIR /app
RUN apt-get update \
    && apt-get install -y --no-install-recommends chromium ca-certificates fonts-liberation openssl \
    && rm -rf /var/lib/apt/lists/* \
    && groupadd --system --gid 1001 telemind \
    && useradd --system --uid 1001 --gid telemind --create-home telemind
COPY --from=build --chown=telemind:telemind /app/node_modules ./node_modules
COPY --from=build --chown=telemind:telemind /app/dist ./dist
COPY --from=build --chown=telemind:telemind /app/prisma ./prisma
COPY --from=build --chown=telemind:telemind /app/package.json ./package.json
RUN mkdir -p /app/.wwebjs_auth && chown -R telemind:telemind /app
USER telemind
EXPOSE 3060
CMD ["sh", "-c", "npx prisma migrate deploy && node dist/main.js"]
