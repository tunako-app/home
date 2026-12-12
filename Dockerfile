# Tunako Home. Build and run: `docker build -t tunako-home .`, then `docker run -p 5111:5111 --env-file .env tunako-home`.
# Behind a TLS-intercepting proxy, trust its CA from outside this file (a throwaway build context with the CA
# copied in): never bake a proxy or a CA into the committed image.
FROM node:24-alpine AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci
COPY tsconfig.json tsconfig.build.json ./
COPY src ./src
COPY web ./web
RUN npm run build
# The SPA is bundled into web/dist: only the server's dependencies stay for run time.
RUN npm prune --omit=dev

FROM node:24-alpine
ENV NODE_ENV=production
WORKDIR /app
COPY package.json ./
COPY --from=build /app/node_modules node_modules
COPY --from=build /app/dist dist
COPY --from=build /app/web/dist web/dist
COPY migrations migrations
USER node
EXPOSE 5111
# HOST defaults to 127.0.0.1 in the kit: a container must listen on all interfaces.
ENV HOST=0.0.0.0 PORT=5111
CMD ["node", "dist/main.js"]
