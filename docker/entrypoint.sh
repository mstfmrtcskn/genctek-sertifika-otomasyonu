#!/bin/sh
set -eu

APP_DIR="/var/www/html"

# Kalici volume baglandiginda eksik dizinleri ve .htaccess guvenlik kurallarini garantiye al
mkdir -p \
    "${APP_DIR}/storage/data" \
    "${APP_DIR}/storage/templates" \
    "${APP_DIR}/storage/fonts" \
    "${APP_DIR}/uploads/branding" \
    "${APP_DIR}/uploads/imports" \
    "${APP_DIR}/uploads/signatures" \
    "${APP_DIR}/uploads/templates"

if [ ! -f "${APP_DIR}/storage/.htaccess" ]; then
    cat > "${APP_DIR}/storage/.htaccess" <<'EOF'
<IfModule mod_authz_core.c>
    Require all denied
</IfModule>
<IfModule !mod_authz_core.c>
    Order allow,deny
    Deny from all
</IfModule>
EOF
fi

if [ ! -f "${APP_DIR}/uploads/.htaccess" ]; then
    cat > "${APP_DIR}/uploads/.htaccess" <<'EOF'
Options -Indexes
<FilesMatch "\.(php|phtml|php[0-9]|phar|cgi|pl|py|sh|exe)$">
    <IfModule mod_authz_core.c>
        Require all denied
    </IfModule>
    <IfModule !mod_authz_core.c>
        Order allow,deny
        Deny from all
    </IfModule>
</FilesMatch>
EOF
fi

chown -R www-data:www-data "${APP_DIR}/storage" "${APP_DIR}/uploads" "${APP_DIR}/database"

# Veritabani semasi ve ilk yonetici kurulumunu idempotent ve guvenli sekilde calistir
ADMIN_USER="${INITIAL_ADMIN_USER:-admin}"
ADMIN_EMAIL="${INITIAL_ADMIN_EMAIL:-admin@genctek.meb.gov.tr}"
ADMIN_NAME="${INITIAL_ADMIN_NAME:-GençTek Sistem Yöneticisi}"
ADMIN_PASS="${INITIAL_ADMIN_PASS:-}"

if [ -n "${ADMIN_PASS}" ]; then
    su -s /bin/sh www-data -c 'exec php /var/www/html/database/install.php "$@"' -- \
        "--admin-user=${ADMIN_USER}" \
        "--admin-email=${ADMIN_EMAIL}" \
        "--admin-name=${ADMIN_NAME}" \
        "--admin-pass=${ADMIN_PASS}"
else
    su -s /bin/sh www-data -c 'exec php /var/www/html/database/install.php "$@"' -- \
        "--admin-user=${ADMIN_USER}" \
        "--admin-email=${ADMIN_EMAIL}" \
        "--admin-name=${ADMIN_NAME}"
fi

exec "$@"
