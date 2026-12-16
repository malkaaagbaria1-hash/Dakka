#!/bin/bash
# Dakka health monitor (systemd timer, every 5 min). Writes /var/lib/dakka/monitor.json for the admin panel,
# logs problems to /var/log/dakka-monitor.log and restarts a service whose health check fails twice in a row.
set -u
OUT=/var/lib/dakka/monitor.json; LOG=/var/log/dakka-monitor.log; STATE=/var/lib/dakka/.monitor-fails
checks=(); bad=0
add(){ # name ok detail (control characters stripped so the JSON stays valid)
  set -- "$1" "$2" "$(printf %s "$3" | tr -d "\000-\037\"\\\\")"
  checks+=("{\"name\":\"$1\",\"ok\":$2,\"detail\":\"$3\"}"); [ "$2" = true ] || { bad=1; echo "$(date -Is) FAIL $1: $3" >> "$LOG"; }
}
health(){ # service port
  if curl -fsS --max-time 5 "http://127.0.0.1:$2/healthz" >/dev/null 2>&1; then add "$1" true "ok"; sed -i "/^$1$/d" "$STATE" 2>/dev/null
  else
    echo "$1" >> "$STATE"
    if [ "$(grep -c "^$1$" "$STATE")" -ge 2 ]; then systemctl restart "$1"; sed -i "/^$1$/d" "$STATE"; add "$1" false "not responding - restarted"
    else add "$1" false "not responding"; fi
  fi
}
touch "$STATE"
health dakka 4188
systemctl is-active --quiet dakka-staging && health dakka-staging 4190
systemctl is-active --quiet caddy && add caddy true ok || add caddy false "inactive"
disk=$(df --output=pcent / | tail -1 | tr -dc 0-9); [ "$disk" -lt 85 ] && add disk true "${disk}% used" || add disk false "${disk}% used"
mem=$(awk '/MemAvailable/{print int($2/1024)}' /proc/meminfo); [ "$mem" -gt 150 ] && add memory true "${mem} MB free" || add memory false "${mem} MB free"
last=$(ls -t /var/lib/dakka/backups/dakka-*.sqlite 2>/dev/null | head -1)
if [ -n "$last" ]; then age=$(( ($(date +%s) - $(stat -c %Y "$last")) / 3600 )); [ "$age" -le 26 ] && add backup true "${age}h ago" || add backup false "${age}h ago"
else add backup false "no backup found"; fi
for h in $(grep -oE '^[a-z0-9.-]+\.[a-z]{2,} \{' /etc/caddy/Caddyfile | cut -d' ' -f1 | grep -v '^www\.'); do
  end=$(echo | timeout 8 openssl s_client -servername "$h" -connect 127.0.0.1:443 2>/dev/null | openssl x509 -noout -enddate 2>/dev/null | cut -d= -f2)
  if [ -n "$end" ]; then d=$(( ($(date -d "$end" +%s) - $(date +%s)) / 86400 )); [ "$d" -ge 14 ] && add "tls $h" true "${d} days" || add "tls $h" false "${d} days left"
  else add "tls $h" false "no certificate"; fi
done
bans=$(fail2ban-client status sshd 2>/dev/null | awk -F: '/Currently banned/{gsub(/[ \t]/,"",$2);print $2}'); add fail2ban true "${bans:-0} IPs blocked now"
ok=$([ $bad = 0 ] && echo true || echo false)
(IFS=,; echo "{\"at\":$(date +%s)000,\"ok\":$ok,\"checks\":[${checks[*]}]}") > "$OUT.tmp" && chown dakka:dakka "$OUT.tmp" && mv "$OUT.tmp" "$OUT"
