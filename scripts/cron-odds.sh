#!/bin/zsh
# Fetch + de-vig World Cup odds (every 2 hours). launchd: com.prometheus.odds
export PATH="/opt/homebrew/bin:/usr/bin:/bin:/usr/sbin:/sbin"
cd /Users/oosterhouse/prometheus || exit 1
LOG=/tmp/prometheus-odds.log
echo "[$(date '+%Y-%m-%d %H:%M:%S')] odds start" >>"$LOG"
/opt/homebrew/bin/npm run odds >>"$LOG" 2>&1
echo "[$(date '+%Y-%m-%d %H:%M:%S')] odds end (exit $?)" >>"$LOG"
