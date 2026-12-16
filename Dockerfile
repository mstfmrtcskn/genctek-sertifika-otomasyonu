FROM php:8.3-apache

LABEL maintainer="MEB GencTek" \
      description="T.C. Milli Egitim Bakanligi - GencTek Sertifika Otomasyonu"

RUN apt-get update && apt-get install -y --no-install-recommends \
        libsqlite3-dev \
        libpng-dev \
        libjpeg62-turbo-dev \
        libwebp-dev \
        libfreetype6-dev \
        libonig-dev \
        curl \
    && docker-php-ext-configure gd --with-freetype --with-jpeg --with-webp \
    && docker-php-ext-install -j"$(nproc)" pdo pdo_sqlite pdo_mysql gd mbstring fileinfo \
    && a2enmod rewrite headers expires \
    && rm -rf /var/lib/apt/lists/*

# Apache reverse-proxy (Traefik / Dokploy) ve guvenlik ayarlari
RUN printf '%s\n' \
    'ServerTokens Prod' \
    'ServerSignature Off' \
    'SetEnvIf X-Forwarded-Proto "https" HTTPS=on' \
    '<Directory /var/www/html>' \
    '    Options -Indexes +FollowSymLinks' \
    '    AllowOverride All' \
    '    Require all granted' \
    '</Directory>' \
    > /etc/apache2/conf-available/genctek.conf \
    && a2enconf genctek

# PHP uretim yapilandirmasi
RUN printf '%s\n' \
    'expose_php = Off' \
    'display_errors = Off' \
    'log_errors = On' \
    'upload_max_filesize = 25M' \
    'post_max_size = 30M' \
    'memory_limit = 256M' \
    'max_execution_time = 60' \
    'date.timezone = Europe/Istanbul' \
    > /usr/local/etc/php/conf.d/genctek.ini

WORKDIR /var/www/html
COPY . /var/www/html/
COPY docker/entrypoint.sh /usr/local/bin/genctek-entrypoint.sh
RUN chmod +x /usr/local/bin/genctek-entrypoint.sh \
    && rm -rf /var/www/html/docker /var/www/html/.git

ENV APP_ENV=production \
    APP_DEBUG=false \
    APP_TIMEZONE=Europe/Istanbul \
    TRUST_PROXY_HEADERS=true \
    DB_DRIVER=sqlite \
    DB_SQLITE_PATH=storage/data/genctek_sertifika.sqlite

EXPOSE 80

HEALTHCHECK --interval=30s --timeout=5s --start-period=15s --retries=3 \
    CMD curl -fsS http://127.0.0.1/api/health.php || exit 1

ENTRYPOINT ["/usr/local/bin/genctek-entrypoint.sh"]
CMD ["apache2-foreground"]
