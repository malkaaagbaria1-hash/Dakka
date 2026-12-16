#!/usr/bin/env bash
# Dakka production server — one-time setup on a fresh Ubuntu 24.04 VPS.
# Usage (as root):  bash install.sh <domain> <admin-email>
#   e.g.            bash install.sh dakka.co.il owner@example.com
# Installs: Node.js 24, Caddy (automatic HTTPS / Let's Encrypt), firewall, fail2ban, automatic security updates,
# a locked-down systemd service, and daily encrypted-at-rest-ready backups with 14-day retention.
set -euo pipefail
DOMAIN="${1:?domain required}"; EMAIL="${2:--}"   # "-" = no email shared with Let's Encrypt
[[ $EUID -eq 0 ]] || { echo "Run as root"; exit 1; }
export DEBIAN_FRONTEND=noninteractive

echo "== packages"
apt-get update -y
apt-get install -y curl ca-certificates gnupg ufw fail2ban unattended-upgrades sqlite3 debian-keyring debian-archive-keyring apt-transport-https
# Node.js 24 (NodeSource official repository)
if ! command -v node >/dev/null || [[ "$(node -p 'process.versions.node.split(".")[0]')" -lt 24 ]]; then
  curl -fsSL https://deb.nodesource.com/setup_24.x | bash -
  apt-get install -y nodejs
fi
# Caddy (official repository)
if ! command -v caddy >/dev/null; then
  curl -1sLf 'https://dl.cloudsmith.io/public/caddy/stable/gpg.key' | gpg --dearmor -o /usr/share/keyrings/caddy-stable-archive-keyring.gpg
  curl -1sLf 'https://dl.cloudsmith.io/public/caddy/stable/debian.deb.txt' > /etc/apt/sources.list.d/caddy-stable.list
  apt-get update -y && apt-get install -y caddy
fi

echo "== user and folders"
id dakka >/dev/null 2>&1 || useradd --system --home /opt/dakka --shell /usr/sbin/nologin dakka
install -d -o dakka -g dakka -m 750 /opt/dakka /opt/dakka/releases /var/lib/dakka /var/lib/dakka/backups
install -d -o root -g dakka -m 750 /etc/dakka /etc/dakka/secrets
[[ -f /etc/dakka/env ]] || cat > /etc/dakka/env <<EOF
DAKKA_PUBLIC_ORIGIN=https://${DOMAIN}
DAKKA_DATA_DIR=/var/lib/dakka
DAKKA_SECRETS_DIR=/etc/dakka/secrets
DAKKA_PUSH_CONTACT=https://${DOMAIN}
PORT=4188
EOF
chmod 640 /etc/dakka/env; chown root:dakka /etc/dakka/env

echo "== service"
cat > /etc/systemd/system/dakka.service <<'EOF'
[Unit]
Description=Dakka delivery platform
After=network-online.target
Wants=network-online.target
[Service]
User=dakka
Group=dakka
EnvironmentFile=/etc/dakka/env
WorkingDirectory=/opt/dakka/current
ExecStart=/usr/bin/node local/server.cjs --pilot
Restart=always
RestartSec=3
NoNewPrivileges=true
ProtectSystem=strict
ProtectHome=true
PrivateTmp=true
ReadWritePaths=/var/lib/dakka
ProtectKernelTunables=true
ProtectControlGroups=true
RestrictSUIDSGID=true
LockPersonality=true
[Install]
WantedBy=multi-user.target
EOF

echo "== HTTPS reverse proxy"
GLOBAL=""; [[ "$EMAIL" != "-" ]] && GLOBAL="{
	email ${EMAIL}
}"
cat > /etc/caddy/Caddyfile <<EOF
$(echo -e "$GLOBAL")
${DOMAIN} {
	encode zstd gzip
	reverse_proxy 127.0.0.1:4188
	header -Server
}
EOF

echo "== backups (daily 03:15, keep 14)"
cat > /usr/local/bin/dakka-backup <<'EOF'
#!/usr/bin/env bash
set -euo pipefail
cd /opt/dakka/current
sudo -u dakka env DAKKA_DATA_DIR=/var/lib/dakka node local/pilot-admin.cjs backup
find /var/lib/dakka/backups -name 'dakka-*.sqlite' -mtime +14 -delete
EOF
chmod 750 /usr/local/bin/dakka-backup
cat > /etc/systemd/system/dakka-backup.service <<'EOF'
[Unit]
Description=Dakka database backup
[Service]
Type=oneshot
ExecStart=/usr/local/bin/dakka-backup
EOF
cat > /etc/systemd/system/dakka-backup.timer <<'EOF'
[Unit]
Description=Daily Dakka backup
[Timer]
OnCalendar=*-*-* 03:15:00
Persistent=true
[Install]
WantedBy=timers.target
EOF

echo "== activation helper used by deploy.ps1"
cat > /usr/local/bin/dakka-activate <<'EOF'
#!/usr/bin/env bash
# dakka-activate <release.tgz> : unpack, test, switch, restart, health-check, roll back on failure.
set -euo pipefail
TGZ="$1"; TS=$(date +%Y%m%d-%H%M%S); DIR=/opt/dakka/releases/$TS
install -d -o dakka -g dakka "$DIR"
tar -xzf "$TGZ" -C "$DIR" && chown -R dakka:dakka "$DIR"
for f in local/server.cjs local/pos.cjs local/notify.cjs local/apple.cjs functions/operations.js; do node --check "$DIR/$f"; done
PREV=""; [[ -L /opt/dakka/current && -d "$(readlink -f /opt/dakka/current)" ]] && PREV=$(readlink -f /opt/dakka/current)
[[ -d /var/lib/dakka ]] && /usr/local/bin/dakka-backup >/dev/null 2>&1 || true
ln -sfn "$DIR" /opt/dakka/current
systemctl restart dakka
for i in $(seq 1 30); do sleep 1; curl -fsS http://127.0.0.1:4188/healthz >/dev/null 2>&1 && { echo "OK $TS"; ls -1dt /opt/dakka/releases/* | tail -n +6 | xargs -r rm -rf; exit 0; }; done
echo "Health check failed - rolling back"; journalctl -u dakka -n 15 --no-pager; if [[ -n "$PREV" ]]; then ln -sfn "$PREV" /opt/dakka/current; systemctl restart dakka; fi; exit 1
EOF
chmod 750 /usr/local/bin/dakka-activate

echo "== SSH: key only (password login disabled once a key is installed)"
if [[ -s /root/.ssh/authorized_keys ]]; then
  printf 'PasswordAuthentication no\nKbdInteractiveAuthentication no\nPermitRootLogin prohibit-password\n' > /etc/ssh/sshd_config.d/10-dakka.conf
  sshd -t && systemctl reload ssh
fi

echo "== firewall, fail2ban, automatic security updates"
ufw allow OpenSSH; ufw allow 80/tcp; ufw allow 443/tcp; ufw --force enable
systemctl enable --now fail2ban
dpkg-reconfigure -f noninteractive unattended-upgrades
systemctl daemon-reload
systemctl enable dakka dakka-backup.timer
systemctl start dakka-backup.timer
systemctl restart caddy
echo
echo "Server ready. Next, from Windows:  .\\deploy\\deploy.ps1 -Server root@<server-ip>"
echo "Make sure DNS: ${DOMAIN}  A  <this server's IP>  before HTTPS can be issued."
