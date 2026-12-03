#!/bin/bash
set -e

# Wait for MySQL to be ready
echo "Waiting for MySQL..."
until mysql -h"${MOODLE_DATABASE_HOST}" -u"${MOODLE_DATABASE_USER}" -p"${MOODLE_DATABASE_PASSWORD}" --skip-ssl -e "SELECT 1" >/dev/null 2>&1; do
  sleep 2
done
echo "MySQL is ready!"

# Create and configure moodledata if needed
if [ ! -d "/var/www/moodledata" ]; then
    mkdir -p /var/www/moodledata
fi
chown -R www-data:www-data /var/www/moodledata
chmod 777 /var/www/moodledata

# Create config.php if it does not exist
if [ ! -f "/var/www/html/config.php" ]; then
    echo "Creating Moodle config.php..."
    cat > /var/www/html/config.php <<EOF
<?php
unset(\$CFG);
global \$CFG;
\$CFG = new stdClass();

\$CFG->dbtype    = 'mysqli';
\$CFG->dblibrary = 'native';
\$CFG->dbhost    = '${MOODLE_DATABASE_HOST}';
\$CFG->dbname    = '${MOODLE_DATABASE_NAME}';
\$CFG->dbuser    = '${MOODLE_DATABASE_USER}';
\$CFG->dbpass    = '${MOODLE_DATABASE_PASSWORD}';
\$CFG->prefix    = 'mdl_';
\$CFG->dboptions = array(
    'dbpersist' => false,
    'dbsocket'  => false,
    'dbport'    => '',
);

\$CFG->wwwroot   = 'http://localhost:8080';
\$CFG->dataroot  = '/var/www/moodledata';
\$CFG->directorypermissions = 02777;
\$CFG->admin = 'admin';

require_once(__DIR__ . '/lib/setup.php');
EOF
    chown www-data:www-data /var/www/html/config.php

    echo "Installing Moodle..."
    cd /var/www/html
    php admin/cli/install_database.php \
        --agree-license \
        --adminuser=admin \
        --adminpass=ChangeMe123! \
        --adminemail=admin@example.com \
        --fullname="Moodle CodeRunner Dev" \
        --shortname="MoodleDev"

    echo "Moodle installation complete!"

    # Install plugins (notably CodeRunner)
    echo "Installing Moodle plugins (CodeRunner)..."
    cd /var/www/html
    php admin/cli/upgrade.php --non-interactive
    echo "Plugins installation complete!"

    # Configure Jobe AFTER plugin installation
    echo "Configuring Jobe server for CodeRunner..."
    mysql -h"${MOODLE_DATABASE_HOST}" -u"${MOODLE_DATABASE_USER}" -p"${MOODLE_DATABASE_PASSWORD}" \
        "${MOODLE_DATABASE_NAME}" --skip-ssl <<EOSQL
        UPDATE mdl_config_plugins SET value='http://jobe:80'
        WHERE plugin='qtype_coderunner' AND name='jobe_host';

        UPDATE mdl_config_plugins SET value='1'
        WHERE plugin='qtype_coderunner' AND name='jobesandbox_enabled';
EOSQL
    echo "Jobe server configured!"
fi

# ============================================
# Configuration for local Jobe
# ============================================
echo "Configuring Moodle for local Jobe server..."

# 1. Add cURL configuration to config.php if not already present
if ! grep -q "curlsecurityblockedhosts" /var/www/html/config.php; then
    echo "Adding cURL security configuration to config.php..."
    # Insert before the require_once line
    sed -i "/require_once(__DIR__ . '\/lib\/setup.php');/i \\
// Configuration to allow connection to the local Jobe server\\
\\\$CFG->curlsecurityblockedhosts = '';\\
\\\$CFG->curlsecurityallowedport = '80:443,4000:4999';\\
" /var/www/html/config.php
fi

# 2. Patch curl_security_helper.php to disable URL blocking
if [ -f "/var/www/html/lib/classes/files/curl_security_helper.php" ]; then
    if ! grep -q "PATCH: Disable cURL security" /var/www/html/lib/classes/files/curl_security_helper.php; then
        echo "Patching curl_security_helper.php to allow local Jobe server..."
        # Backup the original file
        cp /var/www/html/lib/classes/files/curl_security_helper.php \
           /var/www/html/lib/classes/files/curl_security_helper.php.backup

        # Replace the is_enabled() function to return false
        sed -i '/public function is_enabled() {/!b;n;c\        return false; \/\/ PATCH: Disable cURL security for local Jobe' \
            /var/www/html/lib/classes/files/curl_security_helper.php
    fi
fi

# 3. Configure Jobe server in the database (if Moodle is already installed)
if mysql -h"${MOODLE_DATABASE_HOST}" -u"${MOODLE_DATABASE_USER}" -p"${MOODLE_DATABASE_PASSWORD}" \
   "${MOODLE_DATABASE_NAME}" --skip-ssl -e "SELECT 1 FROM mdl_config LIMIT 1" >/dev/null 2>&1; then
    echo "Configuring Jobe server in database..."
    mysql -h"${MOODLE_DATABASE_HOST}" -u"${MOODLE_DATABASE_USER}" -p"${MOODLE_DATABASE_PASSWORD}" \
        "${MOODLE_DATABASE_NAME}" --skip-ssl <<EOSQL
        INSERT INTO mdl_config_plugins (plugin, name, value)
        VALUES ('qtype_coderunner', 'jobe_host', 'http://jobe:80')
        ON DUPLICATE KEY UPDATE value='http://jobe:80';

        INSERT INTO mdl_config_plugins (plugin, name, value)
        VALUES ('qtype_coderunner', 'jobesandbox_enabled', '1')
        ON DUPLICATE KEY UPDATE value='1';

        INSERT INTO mdl_config_plugins (plugin, name, value)
        VALUES ('qtype_coderunner', 'jobe_apikey', '')
        ON DUPLICATE KEY UPDATE value='';
EOSQL
    echo "Jobe server configured for CodeRunner!"
fi

echo "Jobe configuration complete!"

# Start Apache
echo "Starting Apache..."
exec apache2-foreground