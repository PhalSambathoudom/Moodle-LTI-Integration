<?php
// This file is part of Moodle - http://moodle.org/
//
// Moodle is free software: you can redistribute it and/or modify
// it under the terms of the GNU General Public License as published by
// the Free Software Foundation, either version 3 of the License, or
// (at your option) any later version.

/**
 * English strings.
 *
 * @package    local_examconnect
 * @license    http://www.gnu.org/copyleft/gpl.html GNU GPL v3 or later
 */

defined('MOODLE_INTERNAL') || die();

$string['pluginname'] = 'ExamConnect adapter';
$string['examconnect:submit'] = 'Send answers from the web exam tool (service account only)';
$string['examconnect:manageexam'] = 'Set up web exam files, tests and settings';
$string['examconnect:viewsubmissions'] = 'View answers from the web exam tool';
$string['submissions'] = 'Web exam submissions';
$string['nosubmissions'] = 'No answers have been submitted from the web exam tool in this course yet.';
$string['studentcount'] = '{$a} student(s)';
$string['downloadall'] = 'Download all answers (zip)';
$string['attempt'] = 'Attempt';
$string['submitted'] = 'Submitted';
$string['files'] = 'Files';
$string['err_unknowncourse'] = 'The course of this exam was not found in Moodle.';
$string['err_unknownuser'] = 'This student account was not found in Moodle.';
$string['err_notenrolled'] = 'This student is not enrolled in the course of this exam.';
$string['err_toolarge'] = 'The answer is larger than 2 MB.';
$string['err_badpayload'] = 'The answer sent by the exam tool is empty, has too many files, or is not valid.';
$string['err_badfile'] = 'The answer contains a file with an invalid or repeated name.';
$string['err_alreadysubmitted'] = 'You already submitted this exam, and resubmitting is turned off.';
$string['privacy:metadata:local_examconnect_sub'] = 'Answers that students submit in the external web exam tool.';
$string['privacy:metadata:local_examconnect_sub:userid'] = 'The student who submitted.';
$string['privacy:metadata:local_examconnect_sub:payload'] = 'The submitted files.';
$string['privacy:metadata:local_examconnect_sub:timecreated'] = 'When the answer was submitted.';
$string['examsetup'] = 'Exam files and tests';
$string['examsetup_intro'] = 'The exam is created here in Moodle. The activity name is the exam title and the activity description is the instructions students see. Our web exam tool only loads this exam and hosts it when a student opens the activity.';
$string['examsettings'] = 'Exam settings';
$string['examtype'] = 'Exam type';
$string['examtype_web'] = 'Code exam (HTML + CSS + JS files)';
$string['examtype_text'] = 'Text answer';
$string['duration'] = 'Time limit (minutes)';
$string['duration_help'] = '0 means no time limit. Students see a countdown.';
$string['requireseb'] = 'Require Safe Exam Browser';
$string['allowresubmit'] = 'Allow resubmitting (the latest answer counts)';
$string['starterfiles'] = 'Starter files';
$string['starterfiles_help'] = 'Upload the files students start from, for example index.html, style.css and script.js. Text files only. If you upload none, students start from blank index.html, style.css and script.js.';
$string['tests'] = 'Self-check tests';
$string['tests_help'] = 'Students run these in their own browser with the Check button. They are for self-checking, not grading. Write JavaScript that returns true to pass: <code>doc</code> is the student\'s page and <code>win</code> its window. Example: <code>return doc.querySelector(\'h1\') !== null;</code>';
$string['testname'] = 'Test {no}: what it checks';
$string['testcode'] = 'Test {no}: code';
$string['addtest'] = 'Add another test';
$string['examsaved'] = 'Exam saved. Students get it the next time they open the activity.';
$string['err_noexam'] = 'This exam activity was not found in Moodle.';
$string['toolurl'] = 'Web exam tool URL';
$string['toolurl_desc'] = 'Optional. For example http://172.23.4.208:3000. If set, "Exam files and tests" only appears on External tool activities of this tool. If empty, it appears on every External tool activity.';
