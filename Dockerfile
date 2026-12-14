FROM caddy:2-alpine AS caddy_bin

FROM node:24-bookworm-slim

RUN apt-get update && apt-get install -y --no-install-recommends \
    ca-certificates \
    && rm -rf /var/lib/apt/lists/*

COPY --from=caddy_bin /usr/bin/caddy /usr/bin/caddy

WORKDIR /app

COPY backend/package.json backend/package-lock.json ./backend/
RUN npm --prefix /app/backend ci --include=dev && npm cache clean --force

COPY backend/prisma.config.ts ./backend/
COPY backend/prisma ./backend/prisma
COPY backend/tsconfig.json ./backend/
COPY backend/source ./backend/source
RUN npm --prefix /app/backend run build
COPY web ./web
COPY deploy/Caddyfile.render /etc/caddy/Caddyfile
COPY deploy/render-entrypoint.sh /app/deploy/render-entrypoint.sh

RUN sed -i 's/\r$//' /app/deploy/render-entrypoint.sh && chmod +x /app/deploy/render-entrypoint.sh

ENV NODE_ENV=production
ENV TRUST_LOOPBACK_PROXY=1

EXPOSE 10000

ENTRYPOINT ["sh", "/app/deploy/render-entrypoint.sh"]
