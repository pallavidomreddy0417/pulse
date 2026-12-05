# --- build stage -----------------------------------------------------------
FROM node:24-alpine AS build
WORKDIR /app

# Install dependencies first so Docker can cache this layer.
COPY package.json package-lock.json ./
COPY server/package.json ./server/package.json
COPY web/package.json ./web/package.json
RUN npm ci --no-audit --no-fund

# Build the SPA.
COPY . .
RUN npm run build

# Drop dev-only packages (vite, tailwind, etc). The built assets stay.
RUN npm prune --omit=dev


# --- runtime stage ---------------------------------------------------------
FROM node:24-alpine AS runtime
WORKDIR /app

ENV NODE_ENV=production \
    PORT=8080 \
    DATA_DIR=/data

RUN addgroup -S app && adduser -S app -G app \
    && mkdir -p /data && chown -R app:app /data

COPY --from=build --chown=app:app /app/package.json ./package.json
COPY --from=build --chown=app:app /app/package-lock.json ./package-lock.json
COPY --from=build --chown=app:app /app/node_modules ./node_modules
COPY --from=build --chown=app:app /app/server ./server
COPY --from=build --chown=app:app /app/web/dist ./web/dist

USER app
EXPOSE 8080 443
VOLUME ["/data"]

# Health check accepts both a direct 200 and the 301 HTTP→HTTPS redirect.
HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:' + process.env.PORT + '/api/health', { redirect: 'manual' }).then(r => process.exit([200, 301].includes(r.status) ? 0 : 1)).catch(() => process.exit(1))"

CMD ["node", "server/src/index.js"]
