<?php
// This file is part of Moodle - http://moodle.org/
//
// Moodle is free software: you can redistribute it and/or modify
// it under the terms of the GNU General Public License as published by
// the Free Software Foundation, either version 3 of the License, or
// (at your option) any later version.

/**
 * Teacher view: answers received from the web exam tool, per exam.
 *
 * @package    local_examconnect
 * @license    http://www.gnu.org/copyleft/gpl.html GNU GPL v3 or later
 */

require(__DIR__ . '/../../config.php');
require_once(__DIR__ . '/lib.php');

$courseid = required_param('courseid', PARAM_INT);
$course = get_course($courseid);
require_login($course);
$context = context_course::instance($course->id);
require_capability('local/examconnect:viewsubmissions', $context);

$url = new moodle_url('/local/examconnect/index.php', ['courseid' => $courseid]);
$PAGE->set_url($url);
$PAGE->set_context($context);
$PAGE->set_pagelayout('incourse');
$PAGE->set_title(get_string('submissions', 'local_examconnect'));
$PAGE->set_heading($course->fullname);

echo $OUTPUT->header();
echo $OUTPUT->heading(get_string('submissions', 'local_examconnect'));

$exams = $DB->get_records_sql(
    "SELECT resourcelinkid, MAX(examtitle) AS examtitle, COUNT(DISTINCT userid) AS students, MAX(timecreated) AS lastsub
       FROM {local_examconnect_sub}
      WHERE courseid = :courseid
   GROUP BY resourcelinkid
   ORDER BY MAX(timecreated) DESC",
    ['courseid' => $courseid]
);

if (!$exams) {
    echo $OUTPUT->notification(get_string('nosubmissions', 'local_examconnect'), 'info');
    echo $OUTPUT->footer();
    exit;
}

foreach ($exams as $exam) {
    // Use the activity's current name (it may have been renamed after the first submission).
    $cm = get_coursemodule_from_instance('lti', (int)$exam->resourcelinkid, $courseid, false, IGNORE_MISSING);
    $title = $cm ? $cm->name : $exam->examtitle;
    echo html_writer::start_div('mb-5');
    echo $OUTPUT->heading(format_string($title) . ' — ' .
        get_string('studentcount', 'local_examconnect', $exam->students), 4);
    $zipurl = new moodle_url('/local/examconnect/download.php',
        ['courseid' => $courseid, 'rl' => $exam->resourcelinkid, 'sesskey' => sesskey()]);
    echo $OUTPUT->single_button($zipurl, get_string('downloadall', 'local_examconnect'), 'get');

    $table = new html_table();
    $table->head = [
        get_string('fullname'),
        get_string('attempt', 'local_examconnect'),
        get_string('submitted', 'local_examconnect'),
        get_string('files', 'local_examconnect'),
        '',
    ];
    foreach (local_examconnect_latest($courseid, $exam->resourcelinkid) as $row) {
        $files = json_decode($row->payload, true) ?: [];
        $table->data[] = [
            fullname($row),
            $row->attempt,
            userdate($row->timecreated),
            s(implode(', ', array_column($files, 'name'))),
            html_writer::link(new moodle_url('/local/examconnect/view.php', ['id' => $row->id]),
                get_string('view')),
        ];
    }
    echo html_writer::table($table);
    echo html_writer::end_div();
}

echo $OUTPUT->footer();
