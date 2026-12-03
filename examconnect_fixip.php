<?php
// Changes the laptop IP inside Moodle's database (ExamConnect demo).
// Usage (inside the Moodle container, from the Moodle root):
//   php examconnect_fixip.php OLD_IP NEW_IP
define('CLI_SCRIPT', true);
require(__DIR__ . '/config.php');
require_once($CFG->libdir . '/adminlib.php');

$old = $argv[1] ?? '';
$new = $argv[2] ?? '';
if ($old === '' || $new === '') {
    echo "Usage: php examconnect_fixip.php OLD_IP NEW_IP\n";
    exit(1);
}

echo "Moodle wwwroot is now: {$CFG->wwwroot}\n";

// 1. Site settings and plugin settings (e.g. Adapter's 'Web exam tool URL').
//    db_replace() skips these tables, so we do them ourselves.
$like = $DB->sql_like('value', ':v');
foreach ($DB->get_records_select('config', $like, ['v' => "%$old%"]) as $r) {
    set_config($r->name, str_replace($old, $new, $r->value));
    echo "  setting updated: {$r->name}\n";
}
foreach ($DB->get_records_select('config_plugins', $like, ['v' => "%$old%"]) as $r) {
    set_config($r->name, str_replace($old, $new, $r->value), $r->plugin);
    echo "  plugin setting updated: {$r->plugin} / {$r->name}\n";
}

// 2. Everything else (External tool URLs, LTI keys/login URLs, course content).
echo "Replacing $old -> $new in the rest of the database (can take a minute)...\n";
db_replace($old, $new);

// 3. cURL blocked hosts: remove any entry that would block the new IP.
$blocked = (string)get_config('core', 'curlsecurityblockedhosts');
$keep = [];
foreach (preg_split('/\R/', $blocked) as $line) {
    $t = trim($line);
    if ($t !== '' && preg_match('/^[0-9.\/\-]+$/', $t) && address_in_subnet($new, $t)) {
        echo "  removed from cURL blocked hosts: $t\n";
        continue;
    }
    $keep[] = $line;
}
set_config('curlsecurityblockedhosts', implode("\n", $keep));

$ports = trim((string)get_config('core', 'curlsecurityallowedport'));
echo "cURL allowed ports: " . ($ports === '' ? '(any)' : str_replace("\n", ', ', $ports)) . "\n";

purge_all_caches();
echo "Moodle database: DONE\n";
