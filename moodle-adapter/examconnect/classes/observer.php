<?php
// This file is part of Moodle - http://moodle.org/
//
// Moodle is free software: you can redistribute it and/or modify
// it under the terms of the GNU General Public License as published by
// the Free Software Foundation, either version 3 of the License, or
// (at your option) any later version.

namespace local_examconnect;

/**
 * Removes adapter data when an exam activity or a whole course is deleted.
 *
 * @package    local_examconnect
 * @license    http://www.gnu.org/copyleft/gpl.html GNU GPL v3 or later
 */
class observer {

    /**
     * An activity was deleted: drop its exam setup and its answers.
     * (Starter files are deleted by Moodle together with the activity's context.)
     *
     * @param \core\event\course_module_deleted $event
     */
    public static function course_module_deleted(\core\event\course_module_deleted $event): void {
        global $DB;
        if (($event->other['modulename'] ?? '') !== 'lti') {
            return;
        }
        $DB->delete_records('local_examconnect_exam', ['cmid' => $event->objectid]);
        $DB->delete_records('local_examconnect_sub', [
            'courseid' => $event->courseid,
            'resourcelinkid' => (string)$event->other['instanceid'],
        ]);
    }

    /**
     * A course was deleted: drop all its answers.
     *
     * @param \core\event\course_deleted $event
     */
    public static function course_deleted(\core\event\course_deleted $event): void {
        global $DB;
        $DB->delete_records('local_examconnect_sub', ['courseid' => $event->objectid]);
    }
}
