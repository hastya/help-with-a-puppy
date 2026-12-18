# ---------------------------------------------------------------------
#  Веб-кабинет + админка (Next.js 15, output: standalone)
#  ВАЖНО: rewrites /api/v1 → API вычисляются при сборке, поэтому адрес API
#  внутри docker-сети передаётся build-аргументом API_INTERNAL_URL.
# ---------------------------------------------------------------------
FROM node:22-bookworm-slim AS build
WORKDIR /app
ARG API_INTERNAL_URL=http://api:3001
ENV API_INTERNAL_URL=$API_INTERNAL_URL NEXT_TELEMETRY_DISABLED=1
COPY package*.json ./
RUN npm ci
COPY . .
# [v0.2.0] ИСПРАВЛЕНО: в проекте нет папки public, из-за чего падал COPY --from=build /app/public ниже.
# Создаём пустую папку, если её нет (статические файлы можно класть в web/public).
RUN mkdir -p public && npx next build

FROM node:22-bookworm-slim
WORKDIR /app
ENV NODE_ENV=production PORT=3000 HOSTNAME=0.0.0.0 NEXT_TELEMETRY_DISABLED=1
RUN groupadd -r web && useradd -r -g web web
COPY --from=build /app/.next/standalone ./
COPY --from=build /app/.next/static ./.next/static
COPY --from=build /app/public ./public
USER web
EXPOSE 3000
CMD ["node", "server.js"]
