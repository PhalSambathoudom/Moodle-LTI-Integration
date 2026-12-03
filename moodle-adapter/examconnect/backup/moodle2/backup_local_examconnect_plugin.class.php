<?php
// This file is part of Moodle - http://moodle.org/
//
// Moodle is free software: you can redistribute it and/or modify
// it under the terms of the GNU General Public License as published by
// the Free Software Foundation, either version 3 of the License, or
// (at your option) any later version.

/**
 * Backup: the exam setup (settings, tests, starter files) travels with the activity,
 * so course backups, imports and "Duplicate" keep it. Student answers are not included.
 *
 * @package    local_examconnect
 * @license    http://www.gnu.org/copyleft/gpl.html GNU GPL v3 or later
 */

defined('MOODLE_INTERNAL') || die();

/**
 * Backup plugin for local_examconnect at module level.
 */
class backup_local_examconnect_plugin extends backup_local_plugin {

    /**
     * Exam setup of an External tool activity.
     * @return backup_plugin_element
     */
    protected function define_module_plugin_structure() {
        $plugin = $this->get_plugin_element();
        $wrapper = new backup_nested_element($this->get_recommended_name());
        $exam = new backup_nested_element('exam', ['id'], ['settings', 'tests', 'timemodified']);
        $plugin->add_child($wrapper);
        $wrapper->add_child($exam);
        $exam->set_source_table('local_examconnect_exam', ['cmid' => backup::VAR_MODID]);
        $exam->annotate_files('local_examconnect', 'starterfiles', null);
        return $plugin;
    }
}
