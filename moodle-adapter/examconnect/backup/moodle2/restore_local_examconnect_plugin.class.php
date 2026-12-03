<?php
// This file is part of Moodle - http://moodle.org/
//
// Moodle is free software: you can redistribute it and/or modify
// it under the terms of the GNU General Public License as published by
// the Free Software Foundation, either version 3 of the License, or
// (at your option) any later version.

/**
 * Restore the exam setup of an External tool activity (also used by "Duplicate").
 *
 * @package    local_examconnect
 * @license    http://www.gnu.org/copyleft/gpl.html GNU GPL v3 or later
 */

defined('MOODLE_INTERNAL') || die();

/**
 * Restore plugin for local_examconnect at module level.
 */
class restore_local_examconnect_plugin extends restore_local_plugin {

    /**
     * Paths handled at module level.
     * @return restore_path_element[]
     */
    protected function define_module_plugin_structure() {
        return [new restore_path_element('examconnect_exam', $this->get_pathfor('/exam'))];
    }

    /**
     * Creates the exam setup for the new activity.
     * @param array|stdClass $data
     */
    public function process_examconnect_exam($data) {
        global $DB;
        $data = (object)$data;
        $cmid = $this->task->get_moduleid();
        if ($DB->record_exists('local_examconnect_exam', ['cmid' => $cmid])) {
            return;
        }
        $DB->insert_record('local_examconnect_exam', (object)[
            'cmid' => $cmid,
            'settings' => $data->settings,
            'tests' => $data->tests,
            'timemodified' => time(),
        ]);
    }

    /**
     * Brings the starter files across, once the new activity and its context exist.
     */
    public function after_restore_module() {
        $this->add_related_files('local_examconnect', 'starterfiles', null);
    }
}
