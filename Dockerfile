# Build in a disposable stage. No signing keys, private data or desktop packages.
FROM node:22-alpine AS build
WORKDIR /app
COPY package.json package-lock.json ./
COPY server/package.json server/package-lock.json ./server/
RUN npm ci --ignore-scripts --no-audit --no-fund && npm ci --prefix server --ignore-scripts --no-audit --no-fund
COPY tsconfig.json index.html vite.config.ts ./
COPY public ./public
COPY src ./src
COPY shared ./shared
COPY server ./server
RUN npm run build:cloud && npm prune --omit=dev --ignore-scripts --no-audit --no-fund --prefix server

FROM node:22-alpine AS runtime
WORKDIR /app
RUN apk add --no-cache postgresql16-client \
    && mkdir -p /var/lib/tickroom/archives \
    && chown node:node /var/lib/tickroom/archives \
    && chmod 700 /var/lib/tickroom/archives
ENV NODE_ENV=production TICKROOM_BIND=0.0.0.0 TICKROOM_WEB=/app/web PORT=17840
COPY --from=build /app/server/node_modules ./node_modules
COPY --from=build /app/server/out/start.cjs .
COPY --from=build /app/dist ./web
USER node
EXPOSE 17840
HEALTHCHECK --interval=30s --timeout=4s --start-period=15s --retries=3 CMD ["node","-e","const r=require('http').get({host:'127.0.0.1',port:17840,path:'/api/session',headers:{host:new URL(process.env.PUBLIC_ORIGIN).host}},s=>process.exit(s.statusCode===200?0:1));r.on('error',()=>process.exit(1))"]
CMD ["node", "start.cjs"]
