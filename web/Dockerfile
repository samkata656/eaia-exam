# HomeTech Support Desk – Next.js app (standalone output) + bundled migrate script
FROM node:26-alpine AS deps
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --no-audit --no-fund

FROM node:26-alpine AS build
WORKDIR /app
ENV NEXT_TELEMETRY_DISABLED=1
COPY --from=deps /app/node_modules ./node_modules
COPY . .
RUN npm run build \
 && npx esbuild scripts/migrate.ts --bundle --platform=node --format=esm --target=node24 \
      --outfile=dist/migrate.mjs \
      --banner:js="import{createRequire}from'node:module';const require=createRequire(import.meta.url);"

FROM node:26-alpine AS run
WORKDIR /app
ENV NODE_ENV=production \
    NEXT_TELEMETRY_DISABLED=1 \
    PORT=3000 \
    HOSTNAME=0.0.0.0 \
    UPLOAD_DIR=/data/uploads
# App files stay root-owned (read-only for the runtime user); only uploads + cache are writable.
COPY --from=build /app/.next/standalone ./
COPY --from=build /app/.next/static ./.next/static
COPY --from=build /app/public ./public
COPY --from=build /app/drizzle ./drizzle
COPY --from=build /app/dist/migrate.mjs ./scripts/migrate.mjs
RUN mkdir -p /data/uploads /app/.next/cache && chown -R node:node /data/uploads /app/.next/cache
USER node
EXPOSE 3000
CMD ["node", "server.js"]
