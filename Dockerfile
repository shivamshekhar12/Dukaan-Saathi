# Stage 1: Build React client
FROM node:22-bookworm-slim AS client-build
WORKDIR /app/client
COPY client/package*.json ./
RUN npm ci
COPY client/ ./
RUN npm run build

# Stage 2: Production Node.js + Express runtime
FROM node:22-bookworm-slim AS runtime
WORKDIR /app

COPY server/package*.json ./server/
RUN npm --prefix server ci --omit=dev

COPY server/src ./server/src
COPY database/migrations ./database/migrations
COPY --from=client-build /app/client/dist ./client/dist

RUN mkdir -p /app/data && chown -R node:node /app /app/data

USER node

ENV NODE_ENV=production
ENV PORT=3001
ENV DATABASE_PATH=/app/data/dukaan-saathi.db

EXPOSE 3001

CMD ["node", "server/src/server.js"]
