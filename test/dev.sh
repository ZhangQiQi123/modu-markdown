#!/bin/bash
cd /home/user/Doubao/chats/38461867302767106/modu-markdown
bash test/stop.sh >/dev/null 2>&1
setsid node node_modules/electron/cli.js . "$@" --no-sandbox --disable-gpu --disable-gpu-sandbox --disable-software-rasterizer --disable-dev-shm-usage --remote-debugging-port=9334 > /tmp/app.log 2>&1 &
echo $! > /tmp/modu.pid
sleep 5
echo started
