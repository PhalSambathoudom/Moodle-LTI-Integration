FROM moodlehq/moodle-php-apache:8.3

# Install additional packages
RUN apt-get clean && rm -rf /var/lib/apt/lists/* && \
    apt-get update --fix-missing && \
    apt-get install -y --no-install-recommends --fix-missing \
    git \
    curl \
    unzip \
    default-mysql-client && \
    rm -rf /var/lib/apt/lists/*

# PHP configuration for Moodle
RUN { \
    echo 'memory_limit = 512M'; \
    echo 'upload_max_filesize = 100M'; \
    echo 'post_max_size = 100M'; \
    echo 'max_execution_time = 300'; \
    echo 'max_input_vars = 5000'; \
    } > /usr/local/etc/php/conf.d/moodle.ini

# Download Moodle
WORKDIR /var/www/html
RUN git clone --depth=1 --branch=MOODLE_405_STABLE https://github.com/moodle/moodle.git /var/www/html \
    && chown -R www-data:www-data /var/www/html

# Create directory for Moodle data
RUN mkdir -p /var/www/moodledata && chown -R www-data:www-data /var/www/moodledata

# Download and install CodeRunner plugin from GitHub
RUN cd /var/www/html/question/type && \
    git clone --depth=1 --branch=master https://github.com/trampgeek/moodle-qtype_coderunner.git coderunner && \
    chown -R www-data:www-data /var/www/html/question/type/coderunner

# Download and install adaptive_adapted_for_coderunner behaviour
RUN cd /var/www/html/question/behaviour && \
    git clone --depth=1 --branch=master https://github.com/trampgeek/moodle-qbehaviour_adaptive_adapted_for_coderunner.git adaptive_adapted_for_coderunner && \
    chown -R www-data:www-data /var/www/html/question/behaviour/adaptive_adapted_for_coderunner

# Copy entrypoint script
COPY docker-entrypoint.sh /usr/local/bin/
RUN chmod +x /usr/local/bin/docker-entrypoint.sh

EXPOSE 80

ENTRYPOINT ["/usr/local/bin/docker-entrypoint.sh"]