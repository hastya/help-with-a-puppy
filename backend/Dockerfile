# ---------------------------------------------------------------------
#  Образ API / воркера Help with a pet (NestJS + Prisma). Node 22 LTS (ТЗ §1).
#  Сборка:  docker build -t hwp-api ./backend
#  Один образ используется для api (node dist/src/main.js) и worker (node dist/src/worker.js).
# ---------------------------------------------------------------------
FROM node:22-bookworm-slim AS build
WORKDIR /app
RUN apt-get update && apt-get install -y --no-install-recommends openssl && rm -rf /var/lib/apt/lists/*
COPY package*.json ./
RUN npm ci
COPY . .
RUN npx prisma generate && npx nest build && npm prune --omit=dev

FROM node:22-bookworm-slim
WORKDIR /app
RUN apt-get update && apt-get install -y --no-install-recommends openssl curl && rm -rf /var/lib/apt/lists/* \
 && groupadd -r hwp && useradd -r -g hwp hwp && mkdir -p /app/uploads && chown hwp:hwp /app/uploads
COPY --from=build /app/node_modules ./node_modules
COPY --from=build /app/dist ./dist
COPY --from=build /app/prisma ./prisma
COPY --from=build /app/package.json ./
# prisma CLI нужен для `prisma migrate deploy` при старте (оставлен в образе)
COPY --from=build /app/node_modules/.bin ./node_modules/.bin
ENV NODE_ENV=production PORT=3001
USER hwp
EXPOSE 3001
HEALTHCHECK --interval=30s --timeout=5s --retries=3 CMD curl -fs http://localhost:3001/api/v1/health || exit 1
CMD ["node", "dist/src/main.js"]
