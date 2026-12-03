<?php
// This file is part of Moodle - http://moodle.org/
//
// Moodle is free software: you can redistribute it and/or modify
// it under the terms of the GNU General Public License as published by
// the Free Software Foundation, either version 3 of the License, or
// (at your option) any later version.

namespace local_examconnect\external;

use core_external\external_api;
use core_external\external_function_parameters;
use core_external\external_multiple_structure;
use core_external\external_single_structure;
use core_external\external_value;

/**
 * local_examconnect_get_exam: the exam the teacher set up in Moodle, for the web exam tool.
 *
 * @package    local_examconnect
 * @license    http://www.gnu.org/copyleft/gpl.html GNU GPL v3 or later
 */
class get_exam extends external_api {

    /**
     * Parameters.
     * @return external_function_parameters
     */
    public static function execute_parameters(): external_function_parameters {
        return new external_function_parameters([
            'courseid' => new external_value(PARAM_INT, 'Course id (the LTI context id)'),
            'resourcelinkid' => new external_value(PARAM_INT, 'LTI resource link id (the External tool activity instance id)'),
            'userid' => new external_value(PARAM_INT, 'Student (LTI "sub"); 0 = none. Used to report earlier attempts.',
                VALUE_DEFAULT, 0),
        ]);
    }

    /**
     * Read the exam.
     *
     * @param int $courseid
     * @param int $resourcelinkid
     * @return array
     */
    public static function execute(int $courseid, int $resourcelinkid, int $userid = 0): array {
        global $CFG, $DB;
        require_once($CFG->dirroot . '/local/examconnect/lib.php');

        $params = self::validate_parameters(self::execute_parameters(), compact('courseid', 'resourcelinkid', 'userid'));
        $context = \context_system::instance();
        self::validate_context($context);
        require_capability('local/examconnect:submit', $context);

        $cm = get_coursemodule_from_instance('lti', $params['resourcelinkid'], $params['courseid'], false, IGNORE_MISSING);
        if (!$cm) {
            throw new \moodle_exception('err_noexam', 'local_examconnect');
        }
        $exam = local_examconnect_read_exam($cm);
        $attempts = 0;
        $last = 0;
        if ($params['userid']) {
            $where = ['courseid' => $params['courseid'], 'userid' => $params['userid'],
                'resourcelinkid' => (string)$params['resourcelinkid']];
            $attempts = $DB->count_records('local_examconnect_sub', $where);
            $last = $attempts ? (int)$DB->get_field('local_examconnect_sub', 'MAX(timecreated)', $where) : 0;
        }
        return [
            'attempts' => $attempts,
            'lastsubmitted' => $last,
            'configured' => $exam['configured'],
            'type' => $exam['settings']['type'],
            'duration' => (int)$exam['settings']['duration'],
            'requireseb' => (bool)$exam['settings']['requireseb'],
            'allowresubmit' => (bool)$exam['settings']['allowresubmit'],
            'files' => $exam['files'],
            'tests' => $exam['tests'],
            'setupurl' => (new \moodle_url('/local/examconnect/exam.php', ['cmid' => $cm->id]))->out(false),
        ];
    }

    /**
     * Return structure.
     * @return external_single_structure
     */
    public static function execute_returns(): external_single_structure {
        return new external_single_structure([
            'attempts' => new external_value(PARAM_INT, 'How many times this student has submitted'),
            'lastsubmitted' => new external_value(PARAM_INT, 'Time of the student\'s last submission, 0 = never'),
            'configured' => new external_value(PARAM_BOOL, 'Teacher has saved exam settings or files'),
            'type' => new external_value(PARAM_ALPHA, 'web or text'),
            'duration' => new external_value(PARAM_INT, 'Time limit in minutes, 0 = none'),
            'requireseb' => new external_value(PARAM_BOOL, 'Safe Exam Browser required'),
            'allowresubmit' => new external_value(PARAM_BOOL, 'Students may submit again'),
            'files' => new external_multiple_structure(new external_single_structure([
                'name' => new external_value(PARAM_RAW, 'File path'),
                'content' => new external_value(PARAM_RAW, 'File content'),
            ])),
            'tests' => new external_multiple_structure(new external_single_structure([
                'name' => new external_value(PARAM_TEXT, 'What the test checks'),
                'code' => new external_value(PARAM_RAW, 'JavaScript returning true to pass'),
            ])),
            'setupurl' => new external_value(PARAM_URL, 'Teacher page for this exam in Moodle'),
        ]);
    }
}
