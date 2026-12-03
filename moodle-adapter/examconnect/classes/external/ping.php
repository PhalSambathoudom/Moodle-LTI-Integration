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
 * local_examconnect_ping: check that the token and permissions work.
 *
 * @package    local_examconnect
 * @license    http://www.gnu.org/copyleft/gpl.html GNU GPL v3 or later
 */
class ping extends external_api {

    /**
     * Parameters.
     * @return external_function_parameters
     */
    public static function execute_parameters(): external_function_parameters {
        return new external_function_parameters([]);
    }

    /**
     * Ping.
     * @return array
     */
    public static function execute(): array {
        global $USER, $CFG;
        $context = \context_system::instance();
        self::validate_context($context);
        require_capability('local/examconnect:submit', $context);
        $plugin = \core_plugin_manager::instance()->get_plugin_info('local_examconnect');
        return [
            'ok' => true,
            'site' => $CFG->wwwroot,
            'adapterversion' => (string)($plugin->release ?? ''),
            'username' => $USER->username,
        ];
    }

    /**
     * Return structure.
     * @return external_single_structure
     */
    public static function execute_returns(): external_single_structure {
        return new external_single_structure([
            'ok' => new external_value(PARAM_BOOL, 'Connection works'),
            'site' => new external_value(PARAM_URL, 'Moodle URL'),
            'adapterversion' => new external_value(PARAM_TEXT, 'Adapter release'),
            'username' => new external_value(PARAM_USERNAME, 'Service account'),
        ]);
    }
}
