#!/bin/zsh
# Daily: refresh news + run reasoning-model enrichment. launchd: com.prometheus.daily
export PATH="/opt/homebrew/bin:/usr/bin:/bin:/usr/sbin:/sbin"
cd /Users/oosterhouse/prometheus || exit 1
LOG=/tmp/prometheus-daily.log
echo "[$(date '+%Y-%m-%d %H:%M:%S')] daily start" >>"$LOG"
/opt/homebrew/bin/npm run daily >>"$LOG" 2>&1
echo "[$(date '+%Y-%m-%d %H:%M:%S')] daily end (exit $?)" >>"$LOG"
