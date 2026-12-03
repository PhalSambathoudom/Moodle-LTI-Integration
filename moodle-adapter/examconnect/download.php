<?php
// This file is part of Moodle - http://moodle.org/
//
// Moodle is free software: you can redistribute it and/or modify
// it under the terms of the GNU General Public License as published by
// the Free Software Foundation, either version 3 of the License, or
// (at your option) any later version.

/**
 * Download every student's latest answer for one exam as a zip
 * (one folder per student), ready to hand to the AI grader.
 *
 * @package    local_examconnect
 * @license    http://www.gnu.org/copyleft/gpl.html GNU GPL v3 or later
 */

require(__DIR__ . '/../../config.php');
require_once(__DIR__ . '/lib.php');

$courseid = required_param('courseid', PARAM_INT);
$rl = required_param('rl', PARAM_RAW_TRIMMED);
require_sesskey();
$course = get_course($courseid);
require_login($course);
$context = context_course::instance($course->id);
require_capability('local/examconnect:viewsubmissions', $context);

$rows = local_examconnect_latest($courseid, $rl);
if (!$rows) {
    throw new moodle_exception('nosubmissions', 'local_examconnect');
}

$files = [];
$title = '';
foreach ($rows as $row) {
    $title = $row->examtitle;
    $folder = clean_filename(fullname($row) . '_' . $row->username);
    foreach (json_decode($row->payload, true) ?: [] as $f) {
        $files[$folder . '/' . $f['name']] = [$f['content']];
    }
}

$cm = get_coursemodule_from_instance('lti', (int)$rl, $courseid, false, IGNORE_MISSING);
if ($cm) {
    $title = $cm->name;
}
$zipname = clean_filename($title . '_answers.zip');
$tempzip = make_request_directory() . '/' . $zipname;
$packer = get_file_packer('application/zip');
$packer->archive_to_pathname($files, $tempzip);
send_temp_file($tempzip, $zipname);
