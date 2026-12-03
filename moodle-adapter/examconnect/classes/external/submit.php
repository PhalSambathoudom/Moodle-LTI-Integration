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
use core_external\external_single_structure;
use core_external\external_value;

/**
 * local_examconnect_submit: store one student answer.
 *
 * @package    local_examconnect
 * @license    http://www.gnu.org/copyleft/gpl.html GNU GPL v3 or later
 */
class submit extends external_api {

    /** Max answer size in bytes. */
    const MAX_BYTES = 2 * 1024 * 1024;

    /** Max files in one answer. */
    const MAX_FILES = 50;

    /**
     * Parameters.
     * @return external_function_parameters
     */
    public static function execute_parameters(): external_function_parameters {
        return new external_function_parameters([
            'userid' => new external_value(PARAM_INT, 'Moodle user id (the LTI "sub" claim)'),
            'courseid' => new external_value(PARAM_INT, 'Course id (the LTI context id)'),
            'resourcelinkid' => new external_value(PARAM_RAW_TRIMMED, 'LTI resource link id'),
            'examtitle' => new external_value(PARAM_TEXT, 'Exam title'),
            'payload' => new external_value(PARAM_RAW, 'JSON list of {name, content}'),
        ]);
    }

    /**
     * Store the answer.
     *
     * @param int $userid
     * @param int $courseid
     * @param string $resourcelinkid
     * @param string $examtitle
     * @param string $payload
     * @return array
     */
    public static function execute(int $userid, int $courseid, string $resourcelinkid, string $examtitle, string $payload): array {
        global $DB, $CFG;
        require_once($CFG->dirroot . '/local/examconnect/lib.php');

        $params = self::validate_parameters(self::execute_parameters(), compact(
            'userid', 'courseid', 'resourcelinkid', 'examtitle', 'payload'));

        $context = \context_system::instance();
        self::validate_context($context);
        require_capability('local/examconnect:submit', $context);

        if (!$DB->record_exists('course', ['id' => $params['courseid']]) || $params['courseid'] == SITEID) {
            throw new \moodle_exception('err_unknowncourse', 'local_examconnect');
        }
        if (!$DB->record_exists('user', ['id' => $params['userid'], 'deleted' => 0])) {
            throw new \moodle_exception('err_unknownuser', 'local_examconnect');
        }
        $coursecontext = \context_course::instance($params['courseid']);
        if (!is_enrolled($coursecontext, $params['userid'], '', true)) {
            throw new \moodle_exception('err_notenrolled', 'local_examconnect');
        }
        // The answer must belong to an External tool activity of this course.
        $cm = ctype_digit($params['resourcelinkid'])
            ? get_coursemodule_from_instance('lti', (int)$params['resourcelinkid'], $params['courseid'], false, IGNORE_MISSING)
            : false;
        if (!$cm) {
            throw new \moodle_exception('err_noexam', 'local_examconnect');
        }
        if (strlen($params['payload']) > self::MAX_BYTES + 64 * 1024) {
            throw new \moodle_exception('err_toolarge', 'local_examconnect');
        }
        $files = json_decode($params['payload'], true);
        if (!is_array($files) || !$files || !array_is_list($files) || count($files) > self::MAX_FILES) {
            throw new \moodle_exception('err_badpayload', 'local_examconnect');
        }
        $names = [];
        $bytes = 0;
        foreach ($files as $f) {
            if (!is_array($f) || !isset($f['name'], $f['content']) || !is_string($f['content'])
                    || !local_examconnect_valid_name($f['name']) || isset($names[$f['name']])) {
                throw new \moodle_exception('err_badfile', 'local_examconnect');
            }
            $names[$f['name']] = true;
            $bytes += strlen($f['content']);
        }
        if ($bytes > self::MAX_BYTES) {
            throw new \moodle_exception('err_toolarge', 'local_examconnect');
        }

        $where = ['courseid' => $params['courseid'], 'userid' => $params['userid'],
            'resourcelinkid' => $params['resourcelinkid']];
        // Resubmitting can be turned off on "Exam files and tests".
        $exam = local_examconnect_read_exam($cm);
        if (empty($exam['settings']['allowresubmit']) && $DB->record_exists('local_examconnect_sub', $where)) {
            throw new \moodle_exception('err_alreadysubmitted', 'local_examconnect');
        }

        // Attempt numbers are unique per student and exam (database index); retry if two submits race.
        $now = time();
        for ($try = 0; ; $try++) {
            $attempt = 1 + (int)$DB->get_field('local_examconnect_sub', 'COALESCE(MAX(attempt), 0)', $where);
            try {
                $id = $DB->insert_record('local_examconnect_sub', (object)($where + [
                    'examtitle' => $params['examtitle'],
                    'attempt' => $attempt,
                    'payload' => json_encode(array_values($files)),
                    'timecreated' => $now,
                ]));
                break;
            } catch (\dml_write_exception $e) {
                if ($try >= 2) {
                    throw $e;
                }
            }
        }

        return ['id' => $id, 'attempt' => $attempt, 'timecreated' => $now];
    }

    /**
     * Return structure.
     * @return external_single_structure
     */
    public static function execute_returns(): external_single_structure {
        return new external_single_structure([
            'id' => new external_value(PARAM_INT, 'Submission id'),
            'attempt' => new external_value(PARAM_INT, 'Attempt number for this student and exam'),
            'timecreated' => new external_value(PARAM_INT, 'Time stored'),
        ]);
    }
}
