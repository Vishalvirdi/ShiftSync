# ---- build: install everything, generate Prisma client, build the React app ----
FROM node:24-slim AS build
WORKDIR /app
RUN apt-get update && apt-get install -y --no-install-recommends openssl && rm -rf /var/lib/apt/lists/*
COPY package.json package-lock.json ./
COPY client/package.json client/
COPY server/package.json server/
RUN npm ci
COPY server/prisma server/prisma
COPY server/prisma.config.js server/
COPY client client
RUN npm run build

# ---- runtime: server deps only, plus the generated client and built React app ----
FROM node:24-slim
ENV NODE_ENV=production
WORKDIR /app
RUN apt-get update && apt-get install -y --no-install-recommends openssl && rm -rf /var/lib/apt/lists/*
COPY package.json package-lock.json ./
COPY client/package.json client/
COPY server/package.json server/
RUN npm ci -w server --omit=dev && npm cache clean --force
COPY --from=build /app/node_modules/@prisma/client node_modules/@prisma/client
COPY --from=build /app/node_modules/.prisma node_modules/.prisma
COPY server server
COPY --from=build /app/client/dist client/dist
USER node
EXPOSE 3000
WORKDIR /app/server
# Apply any pending migrations, then start.
CMD ["npm", "run", "start:prod"]
