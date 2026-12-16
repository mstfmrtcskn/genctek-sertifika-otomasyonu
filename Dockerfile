FROM php:8.3-apache

LABEL maintainer="MEB GencTek" \
      description="T.C. Milli Egitim Bakanligi - GencTek Sertifika Otomasyonu"

# php:8.3-apache zaten pdo, pdo_sqlite, fileinfo, mbstring, curl ve core getimagesize icerir.
# C kaynak derlemesi yapmadan dusuk bellekli sunucularda saniyeler icinde kurulur.
RUN a2enmod rewrite headers expires \
    && printf '%s\n' \
        'ServerTokens Prod' \
        'ServerSignature Off' \
        'SetEnvIf X-Forwarded-Proto "https" HTTPS=on' \
        '<Directory /var/www/html>' \
        '    Options -Indexes +FollowSymLinks' \
        '    AllowOverride All' \
        '    Require all granted' \
        '</Directory>' \
        > /etc/apache2/conf-available/genctek.conf \
    && a2enconf genctek \
    && printf '%s\n' \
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
    CMD php -r 'exit(@file_get_contents("http://127.0.0.1/api/health.php") !== false ? 0 : 1);'

ENTRYPOINT ["/usr/local/bin/genctek-entrypoint.sh"]
CMD ["apache2-foreground"]
