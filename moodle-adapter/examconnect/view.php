<?php
// This file is part of Moodle - http://moodle.org/
//
// Moodle is free software: you can redistribute it and/or modify
// it under the terms of the GNU General Public License as published by
// the Free Software Foundation, either version 3 of the License, or
// (at your option) any later version.

/**
 * Show one submitted answer.
 *
 * @package    local_examconnect
 * @license    http://www.gnu.org/copyleft/gpl.html GNU GPL v3 or later
 */

require(__DIR__ . '/../../config.php');

$id = required_param('id', PARAM_INT);
$sub = $DB->get_record('local_examconnect_sub', ['id' => $id], '*', MUST_EXIST);
$course = get_course($sub->courseid);
require_login($course);
$context = context_course::instance($course->id);
require_capability('local/examconnect:viewsubmissions', $context);
$student = core_user::get_user($sub->userid, '*', MUST_EXIST);

$PAGE->set_url(new moodle_url('/local/examconnect/view.php', ['id' => $id]));
$PAGE->set_context($context);
$PAGE->set_pagelayout('incourse');
$PAGE->set_title(format_string($sub->examtitle));
$PAGE->set_heading($course->fullname);

echo $OUTPUT->header();
echo $OUTPUT->heading(format_string($sub->examtitle) . ' — ' . fullname($student));
echo html_writer::tag('p', get_string('attempt', 'local_examconnect') . ' ' . $sub->attempt . ' · ' . userdate($sub->timecreated));
echo html_writer::link(new moodle_url('/local/examconnect/index.php', ['courseid' => $course->id]),
    '« ' . get_string('submissions', 'local_examconnect'));

foreach (json_decode($sub->payload, true) ?: [] as $file) {
    echo $OUTPUT->heading(s($file['name']), 5, 'mt-4');
    echo html_writer::tag('pre', s($file['content']),
        ['class' => 'border rounded p-3 bg-light', 'style' => 'max-height:500px;overflow:auto']);
}

echo $OUTPUT->footer();
