#!/usr/bin/env bash
# Run as your normal WSL/Linux account, not root. Creates configs, does not start servers.
set -euo pipefail
umask 077
root="$HOME/.schoolnest-redis"
if [[ -e "$root" || -L "$root" ]]; then
  echo "Existing $root detected. Refusing to overwrite configuration or data." >&2
  exit 1
fi
command -v redis-server >/dev/null
command -v openssl >/dev/null
mkdir -m 700 "$root"
for environment in dev test; do
  dir="$root/$environment"
  mkdir -m 700 "$dir"
  port=6381
  memory=128mb
  if [[ "$environment" == test ]]; then port=6382; memory=64mb; fi
  password="$(openssl rand -hex 32)"
  # Secret resides in private files only. Do not paste it into chat or command history.
  printf '%s\n' "$password" > "$dir/password"
  cat > "$dir/redis.conf" <<CONFIG
bind 127.0.0.1
protected-mode yes
port $port
databases 1
requirepass $password
maxmemory $memory
maxmemory-policy noeviction
appendonly yes
appendfsync everysec
save ""
dir "$dir"
daemonize yes
pidfile "$dir/redis.pid"
logfile "$dir/redis.log"
CONFIG
  chmod 600 "$dir/password" "$dir/redis.conf"
done
unset password
echo "Created private development (6381) and test (6382) configurations. No servers started."
