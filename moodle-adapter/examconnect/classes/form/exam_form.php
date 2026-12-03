<?php
// This file is part of Moodle - http://moodle.org/
//
// Moodle is free software: you can redistribute it and/or modify
// it under the terms of the GNU General Public License as published by
// the Free Software Foundation, either version 3 of the License, or
// (at your option) any later version.

namespace local_examconnect\form;

defined('MOODLE_INTERNAL') || die();

require_once($CFG->libdir . '/formslib.php');

/**
 * Teacher form on the exam activity: settings, starter files, self-check tests.
 *
 * @package    local_examconnect
 * @license    http://www.gnu.org/copyleft/gpl.html GNU GPL v3 or later
 */
class exam_form extends \moodleform {

    /**
     * Form definition.
     */
    protected function definition() {
        $mform = $this->_form;
        $testcount = $this->_customdata['testcount'] ?? 2;

        $mform->addElement('hidden', 'cmid');
        $mform->setType('cmid', PARAM_INT);

        $mform->addElement('static', 'where', '', get_string('examsetup_intro', 'local_examconnect'));

        $mform->addElement('header', 'hdrsettings', get_string('examsettings', 'local_examconnect'));
        $mform->addElement('select', 'type', get_string('examtype', 'local_examconnect'), [
            'web' => get_string('examtype_web', 'local_examconnect'),
            'text' => get_string('examtype_text', 'local_examconnect'),
        ]);
        $mform->addElement('text', 'duration', get_string('duration', 'local_examconnect'), ['size' => 5]);
        $mform->setType('duration', PARAM_INT);
        $mform->addHelpButton('duration', 'duration', 'local_examconnect');
        $mform->addElement('advcheckbox', 'requireseb', get_string('requireseb', 'local_examconnect'));
        $mform->addElement('advcheckbox', 'allowresubmit', get_string('allowresubmit', 'local_examconnect'));

        $mform->addElement('header', 'hdrfiles', get_string('starterfiles', 'local_examconnect'));
        $mform->setExpanded('hdrfiles');
        $mform->addElement('static', 'fileshelp', '', get_string('starterfiles_help', 'local_examconnect'));
        $mform->addElement('filemanager', 'starterfiles', get_string('starterfiles', 'local_examconnect'), null,
            self::file_options());
        $mform->hideIf('starterfiles', 'type', 'eq', 'text');

        $mform->addElement('header', 'hdrtests', get_string('tests', 'local_examconnect'));
        $mform->setExpanded('hdrtests');
        $mform->addElement('static', 'testshelp', '', get_string('tests_help', 'local_examconnect'));
        $repeat = [
            $mform->createElement('text', 'testname', get_string('testname', 'local_examconnect'), ['size' => 60]),
            $mform->createElement('textarea', 'testcode', get_string('testcode', 'local_examconnect'),
                ['rows' => 4, 'cols' => 70, 'style' => 'font-family:monospace']),
        ];
        $this->repeat_elements($repeat, $testcount, [
            'testname' => ['type' => PARAM_TEXT],
            'testcode' => ['type' => PARAM_RAW],
        ], 'testrepeats', 'addtests', 1, get_string('addtest', 'local_examconnect'), true);

        $this->add_action_buttons();
    }

    /**
     * File manager options for starter files.
     * @return array
     */
    public static function file_options(): array {
        return ['subdirs' => 1, 'maxfiles' => 50, 'maxbytes' => 512 * 1024, 'accepted_types' => '*'];
    }
}
