#!/bin/bash
set -euo pipefail

validate_password() {
  local name="$1"
  local value="$2"
  local byte_count

  if (( ${#value} < 12 )) \
    || [[ ! "$value" =~ [A-Z] ]] \
    || [[ ! "$value" =~ [a-z] ]] \
    || [[ ! "$value" =~ [0-9] ]] \
    || [[ ! "$value" =~ [^A-Za-z0-9] ]] \
    || [[ "$value" =~ [[:space:]] ]]; then
    echo "$name must be at least 12 characters, include uppercase, lowercase, a digit, and a symbol, and contain no whitespace." >&2
    exit 1
  fi

  byte_count=$(LC_ALL=C printf '%s' "$value" | wc -c | tr -d ' ')
  if (( byte_count > 72 )); then
    echo "$name must not exceed 72 UTF-8 bytes." >&2
    exit 1
  fi
}

for key in \
  ADMIN_PASSWORD \
  SEED_BROKER_1_PASSWORD \
  SEED_BROKER_2_PASSWORD \
  SEED_BROKER_3_PASSWORD \
  SEED_BUYER_PASSWORD \
  SEED_SELLER_PASSWORD \
  SEED_PARTNER_PASSWORD
do
  if [[ -z "${!key:-}" ]]; then
    echo "Missing required seed credential: $key" >&2
    exit 1
  fi
  validate_password "$key" "${!key}"
done

seed_passwords=(
  "$ADMIN_PASSWORD"
  "$SEED_BROKER_1_PASSWORD"
  "$SEED_BROKER_2_PASSWORD"
  "$SEED_BROKER_3_PASSWORD"
  "$SEED_BUYER_PASSWORD"
  "$SEED_SELLER_PASSWORD"
  "$SEED_PARTNER_PASSWORD"
)
if (( $(printf '%s\n' "${seed_passwords[@]}" | LC_ALL=C sort -u | wc -l) != ${#seed_passwords[@]} )); then
  echo "Seed account passwords must be unique." >&2
  exit 1
fi

DB_PASS=$(openssl rand -base64 24 | tr -d '/+=' | head -c 24)
JWT=$(openssl rand -hex 32)

mysql -e "CREATE DATABASE IF NOT EXISTS comprix CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;"
mysql -e "CREATE USER IF NOT EXISTS 'comprix'@'127.0.0.1' IDENTIFIED BY '${DB_PASS}';"
mysql -e "CREATE USER IF NOT EXISTS 'comprix'@'localhost' IDENTIFIED BY '${DB_PASS}';" || true
# If user exists, reset password (idempotent redeploy)
mysql -e "ALTER USER 'comprix'@'127.0.0.1' IDENTIFIED BY '${DB_PASS}';" || true
mysql -e "ALTER USER 'comprix'@'localhost' IDENTIFIED BY '${DB_PASS}';" || true
mysql -e "GRANT ALL PRIVILEGES ON comprix.* TO 'comprix'@'127.0.0.1'; GRANT ALL PRIVILEGES ON comprix.* TO 'comprix'@'localhost'; FLUSH PRIVILEGES;"

echo "=== databases (deployflow must remain) ==="
mysql -N -e "SHOW DATABASES;"

umask 077
cat > /opt/scu-broker/apps/api/.env <<EOF
PORT=3010
NODE_ENV=production
DB_HOST=127.0.0.1
DB_PORT=3306
DB_NAME=comprix
DB_USER=comprix
DB_PASSWORD=${DB_PASS}
JWT_SECRET=${JWT}
JWT_EXPIRES_IN=7d
UPLOAD_DIR=/opt/scu-broker/uploads
OSS_BUCKET=admin-prod-files
OSS_REGION=oss-cn-shanghai
OSS_UPLOAD_PREFIX=prod
OSS_CREDENTIAL_MODE=ecs_ram_role
OSS_ECS_ROLE_NAME=${OSS_ECS_ROLE_NAME:-}
PUBLIC_PATH_PREFIX=/scu
SMS_ENABLED=false
ADMIN_PHONE=13800000000
ADMIN_PASSWORD=${ADMIN_PASSWORD}
ADMIN_NAME=管理员
SEED_BROKER_1_PASSWORD=${SEED_BROKER_1_PASSWORD}
SEED_BROKER_2_PASSWORD=${SEED_BROKER_2_PASSWORD}
SEED_BROKER_3_PASSWORD=${SEED_BROKER_3_PASSWORD}
SEED_BUYER_PASSWORD=${SEED_BUYER_PASSWORD}
SEED_SELLER_PASSWORD=${SEED_SELLER_PASSWORD}
SEED_PARTNER_PASSWORD=${SEED_PARTNER_PASSWORD}
SMTP_HOST=
SMTP_PORT=465
SMTP_USER=
SMTP_PASS=
SMTP_FROM=noreply@comprix.local
EOF
chmod 600 /opt/scu-broker/apps/api/.env
mkdir -p /opt/scu-broker/uploads

cd /opt/scu-broker/apps/api
npm install --omit=dev --no-fund --no-audit
echo "npm done"
du -sh node_modules
df -h /
free -h
