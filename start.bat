@echo off
chcp 65001 >nul
cd /d "%~dp0"
echo ============================================================
echo   弄影漫游 ShadeWalk Shanghai — 离线零依赖一键启动
echo ============================================================
where node >nul 2>nul
if errorlevel 1 (
  echo [错误] 未检测到 Node.js 18+，请先安装 Node.js: https://nodejs.org
  pause
  exit /b 1
)
if exist "dist\index.html" (
  echo [启动] 检测到预构建离线产物 dist/，零 npm install 秒开中...
  start "" "http://127.0.0.1:8083"
  node server\proxy.mjs
) else (
  echo [启动] 未检测到 dist/，正在执行本地构建...
  call npm install && call npm run build
  start "" "http://127.0.0.1:8083"
  node server\proxy.mjs
)
