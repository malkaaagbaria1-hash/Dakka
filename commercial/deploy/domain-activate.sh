#!/bin/bash
# Activates the official domain once its DNS points at this server, then turns itself off.
# Run by dakka-domain.timer every 5 minutes. Safe to run repeatedly. Never touches the sslip.io sites.
# Caddy obtains and auto-renews the Let's Encrypt certificate itself.
set -u
DOMAIN=${DAKKA_DOMAIN:-dakka.co.il}
IP=${DAKKA_IP:-188.191.147.129}
CADDY=/etc/caddy/Caddyfile
LOG=/var/log/dakka-domain.log
log(){ echo "$(date -Is) $*" >> "$LOG"; }
resolves(){ # ask public resolvers directly, so a stale local cache cannot fool us
  for r in 1.1.1.1 8.8.8.8; do
    [ "$(python3 - "$1" "$r" <<'PY' 2>/dev/null
import socket,struct,random,sys
name,server=sys.argv[1],sys.argv[2]
q=struct.pack('>HHHHHH',random.randint(0,65535),0x0100,1,0,0,0)+b''.join(bytes([len(p)])+p.encode() for p in name.split('.'))+b'\0'+struct.pack('>HH',1,1)
s=socket.socket(socket.AF_INET,socket.SOCK_DGRAM);s.settimeout(4);s.sendto(q,(server,53));d=s.recv(1500)
def skip(i):
    while True:
        if d[i]==0:return i+1
        if d[i]&0xC0==0xC0:return i+2
        i+=d[i]+1
an=struct.unpack('>H',d[6:8])[0];i=skip(12)+4;ips=[]
for _ in range(an):
    i=skip(i);t,c,ttl,l=struct.unpack('>HHIH',d[i:i+10]);i+=10
    if t==1:ips.append('.'.join(map(str,d[i:i+4])))
    i+=l
print(' '.join(sorted(set(ips))))
PY
)" = "$IP" ] || return 1
  done
}
changed=0
cp -n "$CADDY" "$CADDY.before-domain" 2>/dev/null
if ! grep -q "^$DOMAIN {" "$CADDY"; then
  if resolves "$DOMAIN"; then
    printf '\n%s {\n\tencode zstd gzip\n\treverse_proxy 127.0.0.1:4188\n\theader -Server\n}\n' "$DOMAIN" >> "$CADDY"; changed=1; log "added $DOMAIN"
  else log "waiting: $DOMAIN does not resolve to $IP yet"; fi
fi
if grep -q "^$DOMAIN {" "$CADDY" && ! grep -q "^www.$DOMAIN {" "$CADDY"; then
  if resolves "www.$DOMAIN"; then
    printf '\nwww.%s {\n\tredir https://%s{uri} permanent\n}\n' "$DOMAIN" "$DOMAIN" >> "$CADDY"; changed=1; log "added www.$DOMAIN redirect"
  else log "waiting: www.$DOMAIN does not resolve to $IP yet"; fi
fi
if [ $changed = 1 ]; then
  if caddy validate --config "$CADDY" --adapter caddyfile >/dev/null 2>&1; then systemctl reload caddy; log "caddy reloaded"
  else cp "$CADDY.before-domain" "$CADDY"; systemctl reload caddy; log "INVALID config, restored"; exit 1; fi
fi
if grep -q "^www.$DOMAIN {" "$CADDY"; then
  for i in $(seq 1 36); do curl -fsS --max-time 8 "https://$DOMAIN/healthz" >/dev/null 2>&1 && break; sleep 5; done
  if curl -fsS --max-time 8 "https://$DOMAIN/healthz" >/dev/null 2>&1 && [ "$(curl -s -o /dev/null -w '%{http_code} %{redirect_url}' "https://www.$DOMAIN/x")" = "301 https://$DOMAIN/x" ]; then
    log "ACTIVE: https://$DOMAIN with valid certificate; www redirects"; systemctl disable --now dakka-domain.timer >/dev/null 2>&1
  else log "certificate not ready yet, will retry"; fi
fi
