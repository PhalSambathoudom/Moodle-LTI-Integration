<?php
// This file is part of Moodle - http://moodle.org/
//
// Moodle is free software: you can redistribute it and/or modify
// it under the terms of the GNU General Public License as published by
// the Free Software Foundation, either version 3 of the License, or
// (at your option) any later version.

/**
 * Teacher page inside Moodle: exam settings, starter files and self-check tests
 * for one exam activity. The web exam tool loads these when a student opens the exam.
 *
 * @package    local_examconnect
 * @license    http://www.gnu.org/copyleft/gpl.html GNU GPL v3 or later
 */

require(__DIR__ . '/../../config.php');
require_once(__DIR__ . '/lib.php');

$cmid = required_param('cmid', PARAM_INT);
[$course, $cm] = get_course_and_cm_from_cmid($cmid, 'lti');
require_login($course, false, $cm);
$context = context_module::instance($cm->id);
require_capability('local/examconnect:manageexam', $context);

$url = new moodle_url('/local/examconnect/exam.php', ['cmid' => $cmid]);
$PAGE->set_url($url);
$PAGE->set_context($context);
$PAGE->set_title(get_string('examsetup', 'local_examconnect') . ': ' . format_string($cm->name));
$PAGE->set_heading($course->fullname);
$PAGE->activityheader->disable();

$exam = local_examconnect_read_exam($cm);
$tests = $exam['tests'];
$form = new \local_examconnect\form\exam_form($url, ['testcount' => max(2, count($tests))]);
$cmurl = new moodle_url('/mod/lti/view.php', ['id' => $cmid]);

if ($form->is_cancelled()) {
    redirect($cmurl);
} else if ($data = $form->get_data()) {
    $settings = [
        'type' => $data->type === 'text' ? 'text' : 'web',
        'duration' => max(0, (int)$data->duration),
        'requireseb' => (int)!empty($data->requireseb),
        'allowresubmit' => (int)!empty($data->allowresubmit),
    ];
    $newtests = [];
    foreach ($data->testname ?? [] as $i => $name) {
        $code = trim($data->testcode[$i] ?? '');
        if (trim($name) !== '' && $code !== '') {
            $newtests[] = ['name' => trim($name), 'code' => $code];
        }
    }
    $record = $DB->get_record('local_examconnect_exam', ['cmid' => $cmid]);
    $row = (object)['cmid' => $cmid, 'settings' => json_encode($settings), 'tests' => json_encode($newtests),
        'timemodified' => time()];
    if ($record) {
        $row->id = $record->id;
        $DB->update_record('local_examconnect_exam', $row);
    } else {
        $DB->insert_record('local_examconnect_exam', $row);
    }
    file_save_draft_area_files($data->starterfiles, $context->id, 'local_examconnect', 'starterfiles', 0,
        \local_examconnect\form\exam_form::file_options());
    redirect($cmurl, get_string('examsaved', 'local_examconnect'), null, \core\output\notification::NOTIFY_SUCCESS);
}

$draftid = file_get_submitted_draft_itemid('starterfiles');
file_prepare_draft_area($draftid, $context->id, 'local_examconnect', 'starterfiles', 0,
    \local_examconnect\form\exam_form::file_options());
$defaults = ['cmid' => $cmid, 'starterfiles' => $draftid] + $exam['settings'];
foreach ($tests as $i => $t) {
    $defaults["testname[$i]"] = $t['name'];
    $defaults["testcode[$i]"] = $t['code'];
}
$form->set_data($defaults);

echo $OUTPUT->header();
echo $OUTPUT->heading(get_string('examsetup', 'local_examconnect') . ': ' . format_string($cm->name));
$form->display();
echo $OUTPUT->footer();
