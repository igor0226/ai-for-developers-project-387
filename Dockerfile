FROM node:26-bookworm-slim AS frontend-build

ARG VITE_MAPBOX_ACCESS_TOKEN=""

WORKDIR /workspace

RUN npm install --global pnpm@12.26.0

COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY api/package.json ./api/package.json
COPY frontend/package.json ./frontend/package.json
RUN pnpm install --frozen-lockfile

COPY api ./api
COPY frontend ./frontend
RUN VITE_MAPBOX_ACCESS_TOKEN="$VITE_MAPBOX_ACCESS_TOKEN" pnpm --dir frontend build

FROM eclipse-temurin:25-jdk AS backend-build

WORKDIR /workspace/backend

COPY backend ./
RUN ./gradlew --no-daemon bootJar \
    && cp build/libs/*-0.1.0.jar /workspace/app.jar

FROM eclipse-temurin:25-jre AS runtime

RUN apt-get update \
    && DEBIAN_FRONTEND=noninteractive apt-get install --yes --no-install-recommends \
        curl gettext-base nginx \
    && rm -rf /var/lib/apt/lists/* \
    && groupadd --system app \
    && useradd --uid 10001 --gid app --home-dir /app --no-create-home \
        --shell /usr/sbin/nologin app \
    && mkdir -p /app /usr/share/nginx/html /tmp/nginx/client_temp \
        /tmp/nginx/proxy_temp /tmp/nginx/fastcgi_temp /tmp/nginx/uwsgi_temp \
        /tmp/nginx/scgi_temp \
    && chown -R app:app /app /usr/share/nginx/html /tmp/nginx

WORKDIR /app

ENV PORT=8080
# Optional runtime Mapbox token; pass with `docker run -e MAPBOX_ACCESS_TOKEN=...`.
ENV MAPBOX_ACCESS_TOKEN=""

COPY --from=backend-build --chown=app:app /workspace/app.jar ./app.jar
COPY --from=frontend-build --chown=app:app /workspace/frontend/dist/ /usr/share/nginx/html/
COPY docker/nginx.conf /etc/nginx/nginx.conf.template
COPY docker/entrypoint.sh /usr/local/bin/container-entrypoint

RUN chmod 0555 /usr/local/bin/container-entrypoint

USER app:app

EXPOSE 8080

HEALTHCHECK --interval=30s --timeout=5s --start-period=60s --retries=3 \
    CMD curl --fail --silent "http://127.0.0.1:${PORT:-8080}/health" || exit 1

ENTRYPOINT ["/usr/local/bin/container-entrypoint"]
