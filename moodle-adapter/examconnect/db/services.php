<?php
// This file is part of Moodle - http://moodle.org/
//
// Moodle is free software: you can redistribute it and/or modify
// it under the terms of the GNU General Public License as published by
// the Free Software Foundation, either version 3 of the License, or
// (at your option) any later version.

/**
 * Web service functions and the pre-built "ExamConnect" service.
 *
 * @package    local_examconnect
 * @license    http://www.gnu.org/copyleft/gpl.html GNU GPL v3 or later
 */

defined('MOODLE_INTERNAL') || die();

$functions = [
    'local_examconnect_submit' => [
        'classname' => \local_examconnect\external\submit::class,
        'description' => 'Store a student answer sent by the external web exam tool.',
        'type' => 'write',
        'capabilities' => 'local/examconnect:submit',
    ],
    'local_examconnect_get_exam' => [
        'classname' => \local_examconnect\external\get_exam::class,
        'description' => 'Give the web exam tool the exam a teacher set up in Moodle (settings, starter files, tests).',
        'type' => 'read',
        'capabilities' => 'local/examconnect:submit',
    ],
    'local_examconnect_ping' => [
        'classname' => \local_examconnect\external\ping::class,
        'description' => 'Connection test for the external web exam tool.',
        'type' => 'read',
        'capabilities' => 'local/examconnect:submit',
    ],
];

$services = [
    'ExamConnect' => [
        'shortname' => 'examconnect',
        'functions' => ['local_examconnect_submit', 'local_examconnect_get_exam', 'local_examconnect_ping'],
        'restrictedusers' => 1,
        'enabled' => 1,
        'downloadfiles' => 0,
        'uploadfiles' => 0,
    ],
];
