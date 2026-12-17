#!/usr/bin/env bash
set -Eeuo pipefail

backend_pid=
nginx_pid=

stop_children() {
    for pid in "$backend_pid" "$nginx_pid"; do
        if [[ -n "$pid" ]]; then
            kill -TERM "$pid" 2>/dev/null || true
        fi
    done

    for pid in "$backend_pid" "$nginx_pid"; do
        if [[ -n "$pid" ]]; then
            wait "$pid" 2>/dev/null || true
        fi
    done
}

handle_shutdown() {
    trap - TERM INT
    stop_children
    exit 0
}

trap handle_shutdown TERM INT

port=${PORT:-8080}
if [[ ! "$port" =~ ^[0-9]{1,5}$ ]] || ((10#$port < 1 || 10#$port > 65535)); then
    echo "PORT must be an integer between 1 and 65535" >&2
    exit 64
fi

export PORT=$((10#$port))
mkdir -p /tmp/nginx/client_temp /tmp/nginx/proxy_temp /tmp/nginx/fastcgi_temp \
    /tmp/nginx/uwsgi_temp /tmp/nginx/scgi_temp

envsubst '${PORT}' < /etc/nginx/nginx.conf.template > /tmp/nginx.conf

java -jar /app/app.jar &
backend_pid=$!

nginx -c /tmp/nginx.conf -g 'daemon off;' &
nginx_pid=$!

set +e
wait -n "$backend_pid" "$nginx_pid"
status=$?
set -e

stop_children

if [[ "$status" -eq 0 ]]; then
    echo "A supervised process exited unexpectedly" >&2
    status=1
fi

exit "$status"
