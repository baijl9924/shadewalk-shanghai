#!/usr/bin/env bash
set -e
cd "$(dirname "$0")"
echo "=== 弄影漫游 ShadeWalk Shanghai — 离线一键启动 ==="
if ! command -v node >/dev/null 2>&1; then
  echo "[错误] 请先安装 Node.js 18+"
  exit 1
fi
if [ -f "dist/index.html" ]; then
  echo "[启动] 检测到预构建离线 dist/，访问 http://127.0.0.1:8083"
  node server/proxy.mjs
else
  npm install && npm run build
  node server/proxy.mjs
fi
