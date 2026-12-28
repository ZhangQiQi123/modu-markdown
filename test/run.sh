#!/bin/bash
# 无头启动应用并截图
set -e
cd /home/user/Doubao/chats/38461867302767106/modu-markdown
pkill -f "electron .*modu" 2>/dev/null || true
export DISPLAY=:99
Xvfb :99 -screen 0 1440x900x24 >/tmp/xvfb.log 2>&1 &
sleep 1
node node_modules/electron/cli.js . "test/示例文档.md" --no-sandbox --disable-gpu --remote-debugging-port=9222 >/tmp/app.log 2>&1 &
APP_PID=$!
sleep 4
node test/shot.js "$1" "${2:-2500}" "$3" || true
kill $APP_PID 2>/dev/null || true
pkill -f "electron" 2>/dev/null || true
