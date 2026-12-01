# ReCare web app for Cloud Run (built by Cloud Build: `gcloud run deploy recare-web --source .`).
# Production uses PostgreSQL (Cloud SQL): the Prisma client is generated from prisma/postgres/schema.prisma.
# No secrets in the image: DATABASE_URL, AUTH_SECRET, CRON_SECRET and GEMINI_API_KEY come from Secret Manager.

FROM node:22-slim AS build
WORKDIR /app
RUN apt-get update -y && apt-get install -y --no-install-recommends openssl ca-certificates && rm -rf /var/lib/apt/lists/*
ENV NEXT_TELEMETRY_DISABLED=1
COPY package.json package-lock.json ./
COPY prisma ./prisma
RUN npm ci --no-audit --no-fund
COPY . .
RUN node scripts/pg-schema.mjs --check \
  && npx prisma generate --schema prisma/postgres/schema.prisma \
  && npx next build

FROM node:22-slim
WORKDIR /app
RUN apt-get update -y && apt-get install -y --no-install-recommends openssl ca-certificates && rm -rf /var/lib/apt/lists/*
ENV NODE_ENV=production NEXT_TELEMETRY_DISABLED=1 PORT=8080
COPY --from=build /app ./
EXPOSE 8080
# Apply pending database migrations, then serve. (One small instance; migrations are quick and idempotent.)
CMD ["sh", "-c", "npx prisma migrate deploy --schema prisma/postgres/schema.prisma && npx next start -p ${PORT}"]
