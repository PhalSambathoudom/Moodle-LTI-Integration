<?php
// This file is part of Moodle - http://moodle.org/
//
// Moodle is free software: you can redistribute it and/or modify
// it under the terms of the GNU General Public License as published by
// the Free Software Foundation, either version 3 of the License, or
// (at your option) any later version.

/**
 * Admin settings.
 *
 * @package    local_examconnect
 * @license    http://www.gnu.org/copyleft/gpl.html GNU GPL v3 or later
 */

defined('MOODLE_INTERNAL') || die();

if ($hassiteconfig) {
    $settings = new admin_settingpage('local_examconnect', get_string('pluginname', 'local_examconnect'));
    $settings->add(new admin_setting_configtext('local_examconnect/toolurl',
        get_string('toolurl', 'local_examconnect'), get_string('toolurl_desc', 'local_examconnect'), '', PARAM_URL));
    $ADMIN->add('localplugins', $settings);
}
