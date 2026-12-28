#!/bin/bash
if [ -f /tmp/modu.pid ]; then
  kill "$(cat /tmp/modu.pid)" 2>/dev/null
  rm -f /tmp/modu.pid
fi
sleep 0.5
echo stopped
