#!/usr/bin/env bash
# OmniSearch search server — one-time setup on a fresh Ubuntu server (e.g. Oracle Cloud free VM).
# Usage:  bash install.sh
set -euo pipefail
cd "$(dirname "$0")"

read -rp "عنوان السيرفر (مثال: omni-name.duckdns.org): " DOMAIN
read -rp "إيميلك (ويكيبيديا بتطلبه كوسيلة تواصل): " CONTACT
[ -n "$DOMAIN" ] && [ -n "$CONTACT" ] || { echo "لازم العنوان والإيميل"; exit 1; }

if ! command -v docker >/dev/null; then
  echo "== بثبّت Docker"
  curl -fsSL https://get.docker.com | sudo sh
fi

echo "== بفتح المنافذ 80 و 443"
if command -v iptables >/dev/null; then
  for p in 80 443; do
    sudo iptables -C INPUT -p tcp --dport $p -j ACCEPT 2>/dev/null || sudo iptables -I INPUT 1 -p tcp --dport $p -j ACCEPT
  done
  if command -v netfilter-persistent >/dev/null; then sudo netfilter-persistent save; else sudo apt-get install -y iptables-persistent >/dev/null && sudo netfilter-persistent save; fi
fi
command -v ufw >/dev/null && sudo ufw allow 80,443/tcp >/dev/null 2>&1 || true

if [ ! -f .env ]; then
  KEY=$(openssl rand -hex 24); SECRET=$(openssl rand -hex 32)
  printf 'OMNI_DOMAIN=%s\nOMNI_KEY=%s\nSEARXNG_SECRET=%s\nOMNI_CONTACT=%s\n' "$DOMAIN" "$KEY" "$SECRET" "$CONTACT" > .env
  chmod 600 .env
fi
set -a; . ./.env; set +a

echo "== بشغّل السيرفر"
sudo docker compose up -d

echo "== بستنى الشهادة الأمنية وأجرّب"
for i in $(seq 1 30); do
  if curl -fsS "https://$OMNI_DOMAIN/omni-health" >/dev/null 2>&1; then break; fi; sleep 5
done
CODE=$(curl -s -o /tmp/omni_test.json -w '%{http_code}' -H "X-Omni-Key: $OMNI_KEY" "https://$OMNI_DOMAIN/search?q=test&format=json" || true)
if [ "$CODE" = "200" ]; then
  N=$(python3 -c "import json;print(len(json.load(open('/tmp/omni_test.json'))['results']))" 2>/dev/null || echo "?")
  echo; echo "✅ السيرفر شغّال. تجربة بحث رجّعت $N نتيجة."
else
  echo; echo "⚠️ السيرفر لسه مش بيرد (الكود: $CODE). اتأكد إن العنوان بيشاور على IP السيرفر وإن المنافذ 80 و 443 مفتوحة في إعدادات الشبكة."
fi
echo
echo "حط البيانات دي في تطبيق OmniSearch ← المصادر:"
echo "  عنوان السيرفر: https://$OMNI_DOMAIN"
echo "  المفتاح:       $OMNI_KEY"
