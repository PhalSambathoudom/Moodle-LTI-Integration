<?php
// This file is part of Moodle - http://moodle.org/
//
// Moodle is free software: you can redistribute it and/or modify
// it under the terms of the GNU General Public License as published by
// the Free Software Foundation, either version 3 of the License, or
// (at your option) any later version.

/**
 * Upgrade steps.
 *
 * @package    local_examconnect
 * @license    http://www.gnu.org/copyleft/gpl.html GNU GPL v3 or later
 */

/**
 * Upgrade the plugin.
 *
 * @param int $oldversion
 * @return bool
 */
function xmldb_local_examconnect_upgrade($oldversion) {
    global $DB;
    $dbman = $DB->get_manager();

    if ($oldversion < 2026112500) {
        $table = new xmldb_table('local_examconnect_exam');
        $table->add_field('id', XMLDB_TYPE_INTEGER, '10', null, XMLDB_NOTNULL, XMLDB_SEQUENCE, null);
        $table->add_field('cmid', XMLDB_TYPE_INTEGER, '10', null, XMLDB_NOTNULL, null, null);
        $table->add_field('settings', XMLDB_TYPE_TEXT, null, null, XMLDB_NOTNULL, null, null);
        $table->add_field('tests', XMLDB_TYPE_TEXT, null, null, XMLDB_NOTNULL, null, null);
        $table->add_field('timemodified', XMLDB_TYPE_INTEGER, '10', null, XMLDB_NOTNULL, null, '0');
        $table->add_key('primary', XMLDB_KEY_PRIMARY, ['id']);
        $table->add_key('cmid', XMLDB_KEY_FOREIGN_UNIQUE, ['cmid'], 'course_modules', ['id']);
        if (!$dbman->table_exists($table)) {
            $dbman->create_table($table);
        }
        upgrade_plugin_savepoint(true, 2026112500, 'local', 'examconnect');
    }
    if ($oldversion < 2026112600) {
        // Attempt numbers become unique per student and exam.
        $table = new xmldb_table('local_examconnect_sub');
        $index = new xmldb_index('attempt_uq', XMLDB_INDEX_UNIQUE, ['courseid', 'resourcelinkid', 'userid', 'attempt']);
        if (!$dbman->index_exists($table, $index)) {
            // Renumber any duplicates left by earlier versions before adding the index.
            $rs = $DB->get_recordset('local_examconnect_sub', null, 'courseid, resourcelinkid, userid, timecreated, id', 'id, courseid, resourcelinkid, userid');
            $key = null;
            $n = 0;
            foreach ($rs as $r) {
                $k = $r->courseid . '|' . $r->resourcelinkid . '|' . $r->userid;
                $n = ($k === $key) ? $n + 1 : 1;
                $key = $k;
                $DB->set_field('local_examconnect_sub', 'attempt', $n, ['id' => $r->id]);
            }
            $rs->close();
            $dbman->add_index($table, $index);
        }
        upgrade_plugin_savepoint(true, 2026112600, 'local', 'examconnect');
    }

    return true;
}
