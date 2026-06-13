#!/bin/zsh
# Runs a full Prometheus sync (fixtures, results, news, gpt-5-nano analyses).
# Invoked hourly by the launchd agent com.prometheus.sync.
export PATH="/opt/homebrew/bin:/usr/bin:/bin:/usr/sbin:/sbin"
cd /Users/oosterhouse/prometheus || exit 1

LOG=/tmp/prometheus-sync.log
echo "[$(date '+%Y-%m-%d %H:%M:%S')] sync start" >>"$LOG"
/opt/homebrew/bin/npm run sync >>"$LOG" 2>&1
echo "[$(date '+%Y-%m-%d %H:%M:%S')] sync end (exit $?)" >>"$LOG"
