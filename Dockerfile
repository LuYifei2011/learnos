FROM node:24-bookworm-slim AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY index.html vite.config.js ./
COPY LICENSE THIRD_PARTY_NOTICES.md PRIVACY.md ./
COPY LICENSES ./LICENSES
COPY scripts/notices.mjs ./scripts/
COPY public ./public
COPY shared ./shared
COPY src ./src
COPY docs/examples/roadmap.json ./docs/examples/roadmap.json
ARG LEARNOS_SOURCE_URL
RUN npm run build && npm prune --omit=dev --no-audit --no-fund

FROM node:24-bookworm-slim
WORKDIR /app
ENV NODE_ENV=production HOST=0.0.0.0 PORT=3000 DATA_DIR=/app/data
COPY --from=build /app/node_modules ./node_modules
COPY --from=build /app/dist ./dist
COPY package.json LICENSE LICENSING.md TRADEMARK.md THIRD_PARTY_NOTICES.md PRIVACY.md ./
COPY LICENSES ./LICENSES
COPY server ./server
COPY shared ./shared
RUN install -d -m 0700 -o node -g node /app/data
USER node
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=5s --start-period=10s CMD ["node", "-e", "fetch('http://127.0.0.1:'+process.env.PORT+'/').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"]
CMD ["node", "server/index.js"]
