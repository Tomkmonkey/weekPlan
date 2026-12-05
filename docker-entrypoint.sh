#!/bin/sh
set -e

# 允许宿主机挂载的 ./data 属于任意用户，启动时交给容器内的 node 用户。
mkdir -p "${DATA_DIR:-/data}"
chown -R node:node "${DATA_DIR:-/data}" 2>/dev/null || true

exec su-exec node "$@"
