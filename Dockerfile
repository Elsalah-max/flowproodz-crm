# syntax=docker/dockerfile:1
FROM node:22-alpine AS build
WORKDIR /app
COPY package.json package-lock.json ./
COPY apps/web/package.json apps/web/
COPY packages/ui/package.json packages/ui/
RUN npm ci
COPY . .
RUN npm run build -w web

FROM node:22-alpine AS run
ENV NODE_ENV=production
WORKDIR /app
COPY package.json package-lock.json ./
COPY apps/web/package.json apps/web/
COPY packages/ui/package.json packages/ui/
RUN npm ci --omit=dev && npm cache clean --force
COPY --from=build /app/apps/web/dist apps/web/dist
COPY apps/web/instrument.mjs apps/web/instrument.mjs
COPY apps/web/node-server.mjs apps/web/node-server.mjs
COPY apps/web/scripts apps/web/scripts
COPY apps/web/db/migrations apps/web/db/migrations
USER node
WORKDIR /app/apps/web
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
  CMD wget -qO- http://127.0.0.1:${PORT:-3000}/healthz || exit 1
CMD ["sh", "-c", "node scripts/migrate.mjs && node --import ./instrument.mjs node-server.mjs"]
