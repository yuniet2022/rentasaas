FROM node:24-bookworm-slim AS api
WORKDIR /app
COPY backend/package.json backend/package-lock.json ./
RUN npm ci --omit=dev
COPY --chown=node:node backend/ ./
USER node
EXPOSE 3001
CMD ["node", "server.js"]

FROM node:24-bookworm-slim AS frontend-build
WORKDIR /app
COPY app/package.json app/package-lock.json ./
RUN npm ci
COPY app/ ./
ENV VITE_API_URL=/api
RUN npm run build

FROM nginx:1.28-alpine AS web
COPY deploy/docker/web.nginx /etc/nginx/conf.d/default.conf
COPY --from=frontend-build /app/dist/ /usr/share/nginx/html/
