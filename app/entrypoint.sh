#!/bin/sh
set -e

# Run logrotate every 5s (demo cadence — 10k limit triggers fast).
# copytruncate mode: truncates original in place, Alloy keeps tailing same inode.
(while true; do
  logrotate --state /tmp/logrotate.state /etc/logrotate.d/pm2 2>/dev/null
  sleep 5
done) &

exec pm2-runtime ecosystem.config.js
