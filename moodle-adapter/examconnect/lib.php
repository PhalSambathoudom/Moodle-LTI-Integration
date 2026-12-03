<?php
// This file is part of Moodle - http://moodle.org/
//
// Moodle is free software: you can redistribute it and/or modify
// it under the terms of the GNU General Public License as published by
// the Free Software Foundation, either version 3 of the License, or
// (at your option) any later version.

/**
 * Library callbacks.
 *
 * @package    local_examconnect
 * @license    http://www.gnu.org/copyleft/gpl.html GNU GPL v3 or later
 */

/**
 * Adds "Web exam submissions" to the course "More" menu for teachers.
 *
 * @param navigation_node $navigation
 * @param stdClass $course
 * @param context_course $context
 */
function local_examconnect_extend_navigation_course(navigation_node $navigation, stdClass $course, context_course $context) {
    if (has_capability('local/examconnect:viewsubmissions', $context)) {
        $navigation->add(
            get_string('submissions', 'local_examconnect'),
            new moodle_url('/local/examconnect/index.php', ['courseid' => $course->id]),
            navigation_node::TYPE_SETTING,
            null,
            'local_examconnect_submissions',
            new pix_icon('i/report', '')
        );
    }
}

/**
 * Latest attempt per student for one exam in a course.
 *
 * @param int $courseid
 * @param string $resourcelinkid
 * @return array of records joined with user name fields
 */
function local_examconnect_latest(int $courseid, string $resourcelinkid): array {
    global $DB;
    $userfields = \core_user\fields::for_name()->get_sql('u', false, '', 'studentid', false)->selects;
    $sql = "SELECT s.*, u.username, $userfields
              FROM {local_examconnect_sub} s
              JOIN {user} u ON u.id = s.userid
             WHERE s.courseid = :courseid AND s.resourcelinkid = :rl
               AND s.attempt = (SELECT MAX(s2.attempt) FROM {local_examconnect_sub} s2
                                 WHERE s2.courseid = s.courseid AND s2.userid = s.userid
                                   AND s2.resourcelinkid = s.resourcelinkid)
          ORDER BY u.lastname, u.firstname";
    return $DB->get_records_sql($sql, ['courseid' => $courseid, 'rl' => $resourcelinkid]);
}

/**
 * Default exam settings when a teacher has not saved the exam page yet.
 *
 * @return array
 */
function local_examconnect_default_settings(): array {
    return ['type' => 'web', 'duration' => 0, 'requireseb' => 0, 'allowresubmit' => 1];
}

/**
 * Is this course module an External tool activity that uses our web exam tool?
 * If the admin set "Web exam tool URL", only activities of that tool count.
 *
 * @param cm_info|stdClass $cm
 * @return bool
 */
function local_examconnect_is_exam_cm($cm): bool {
    global $DB;
    if ($cm->modname !== 'lti') {
        return false;
    }
    $toolurl = trim((string)get_config('local_examconnect', 'toolurl'));
    if ($toolurl === '') {
        return true;
    }
    $lti = $DB->get_record('lti', ['id' => $cm->instance], 'id, typeid, toolurl', IGNORE_MISSING);
    if (!$lti) {
        return false;
    }
    $urls = [$lti->toolurl];
    if ($lti->typeid) {
        $urls[] = (string)$DB->get_field('lti_types', 'baseurl', ['id' => $lti->typeid]);
    }
    foreach ($urls as $u) {
        if ($u !== '' && strpos($u, $toolurl) === 0) {
            return true;
        }
    }
    return false;
}

/**
 * The exam a teacher set up on an activity: settings, tests and starter files (text files only).
 *
 * @param cm_info|stdClass $cm
 * @return array
 */
function local_examconnect_read_exam($cm): array {
    global $DB;
    $record = $DB->get_record('local_examconnect_exam', ['cmid' => $cm->id]);
    $settings = array_merge(local_examconnect_default_settings(),
        $record ? (json_decode($record->settings, true) ?: []) : []);
    $tests = $record ? (json_decode($record->tests, true) ?: []) : [];

    $files = [];
    $context = context_module::instance($cm->id);
    $fs = get_file_storage();
    foreach ($fs->get_area_files($context->id, 'local_examconnect', 'starterfiles', 0, 'filepath, filename', false) as $file) {
        if ($file->get_filesize() > 512 * 1024) {
            continue;
        }
        $content = $file->get_content();
        if (strpos($content, "\0") !== false || !mb_check_encoding($content, 'UTF-8')) {
            continue; // Not a text file (e.g. an image).
        }
        $files[] = ['name' => ltrim($file->get_filepath(), '/') . $file->get_filename(), 'content' => $content];
    }
    return ['configured' => (bool)$record || !empty($files), 'settings' => $settings, 'tests' => $tests, 'files' => $files];
}

/**
 * Adds "Exam files and tests" to the exam activity's More menu for teachers.
 *
 * @param settings_navigation $settingsnav
 * @param context $context
 */
function local_examconnect_extend_settings_navigation(settings_navigation $settingsnav, context $context) {
    global $PAGE;
    if ($context->contextlevel != CONTEXT_MODULE || !$PAGE->cm) {
        return;
    }
    if (!local_examconnect_is_exam_cm($PAGE->cm) || !has_capability('local/examconnect:manageexam', $context)) {
        return;
    }
    $modulesettings = $settingsnav->find('modulesettings', navigation_node::TYPE_SETTING);
    if ($modulesettings) {
        $modulesettings->add(
            get_string('examsetup', 'local_examconnect'),
            new moodle_url('/local/examconnect/exam.php', ['cmid' => $PAGE->cm->id]),
            navigation_node::TYPE_SETTING,
            null,
            'local_examconnect_examsetup',
            new pix_icon('i/settings', '')
        );
    }
}

/**
 * File name rule shared with the web exam tool: letters in any language, digits, spaces,
 * folders with "/"; no "..", no leading "/", no backslash or characters Windows can't store.
 *
 * @param mixed $name
 * @return bool
 */
function local_examconnect_valid_name($name): bool {
    if (!is_string($name) || $name === '' || core_text::strlen($name) > 200 || !mb_check_encoding($name, 'UTF-8')) {
        return false;
    }
    if (preg_match('~[\x00-\x1f\x7f\\\\:*?"<>|]~', $name) || $name[0] === '/') {
        return false;
    }
    foreach (explode('/', $name) as $segment) {
        if ($segment === '' || $segment === '.' || $segment === '..' || preg_match('~[ .]$|^ ~', $segment)) {
            return false;
        }
    }
    return true;
}
