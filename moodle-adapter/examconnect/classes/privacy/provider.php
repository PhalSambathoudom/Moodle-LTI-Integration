<?php
// This file is part of Moodle - http://moodle.org/
//
// Moodle is free software: you can redistribute it and/or modify
// it under the terms of the GNU General Public License as published by
// the Free Software Foundation, either version 3 of the License, or
// (at your option) any later version.

namespace local_examconnect\privacy;

use core_privacy\local\metadata\collection;
use core_privacy\local\request\approved_contextlist;
use core_privacy\local\request\approved_userlist;
use core_privacy\local\request\contextlist;
use core_privacy\local\request\userlist;
use core_privacy\local\request\writer;

/**
 * Privacy provider: answers are personal data stored per course.
 *
 * @package    local_examconnect
 * @license    http://www.gnu.org/copyleft/gpl.html GNU GPL v3 or later
 */
class provider implements
        \core_privacy\local\metadata\provider,
        \core_privacy\local\request\plugin\provider,
        \core_privacy\local\request\core_userlist_provider {

    public static function get_metadata(collection $collection): collection {
        $collection->add_database_table('local_examconnect_sub', [
            'userid' => 'privacy:metadata:local_examconnect_sub:userid',
            'payload' => 'privacy:metadata:local_examconnect_sub:payload',
            'timecreated' => 'privacy:metadata:local_examconnect_sub:timecreated',
        ], 'privacy:metadata:local_examconnect_sub');
        return $collection;
    }

    public static function get_contexts_for_userid(int $userid): contextlist {
        $list = new contextlist();
        $list->add_from_sql(
            "SELECT ctx.id FROM {context} ctx
               JOIN {local_examconnect_sub} s ON s.courseid = ctx.instanceid AND ctx.contextlevel = :lvl
              WHERE s.userid = :userid",
            ['lvl' => CONTEXT_COURSE, 'userid' => $userid]);
        return $list;
    }

    public static function get_users_in_context(userlist $userlist) {
        $context = $userlist->get_context();
        if ($context->contextlevel == CONTEXT_COURSE) {
            $userlist->add_from_sql('userid', "SELECT userid FROM {local_examconnect_sub} WHERE courseid = :c",
                ['c' => $context->instanceid]);
        }
    }

    public static function export_user_data(approved_contextlist $contextlist) {
        global $DB;
        $userid = $contextlist->get_user()->id;
        foreach ($contextlist->get_contexts() as $context) {
            if ($context->contextlevel != CONTEXT_COURSE) {
                continue;
            }
            $rows = $DB->get_records('local_examconnect_sub', ['courseid' => $context->instanceid, 'userid' => $userid]);
            $data = array_map(fn($r) => [
                'exam' => $r->examtitle,
                'attempt' => $r->attempt,
                'submitted' => \core_privacy\local\request\transform::datetime($r->timecreated),
                'files' => json_decode($r->payload, true),
            ], array_values($rows));
            writer::with_context($context)->export_data([get_string('submissions', 'local_examconnect')],
                (object)['submissions' => $data]);
        }
    }

    public static function delete_data_for_all_users_in_context(\context $context) {
        global $DB;
        if ($context->contextlevel == CONTEXT_COURSE) {
            $DB->delete_records('local_examconnect_sub', ['courseid' => $context->instanceid]);
        }
    }

    public static function delete_data_for_user(approved_contextlist $contextlist) {
        global $DB;
        $userid = $contextlist->get_user()->id;
        foreach ($contextlist->get_contexts() as $context) {
            if ($context->contextlevel == CONTEXT_COURSE) {
                $DB->delete_records('local_examconnect_sub', ['courseid' => $context->instanceid, 'userid' => $userid]);
            }
        }
    }

    public static function delete_data_for_users(approved_userlist $userlist) {
        global $DB;
        $context = $userlist->get_context();
        if ($context->contextlevel != CONTEXT_COURSE) {
            return;
        }
        [$in, $params] = $DB->get_in_or_equal($userlist->get_userids(), SQL_PARAMS_NAMED);
        $params['c'] = $context->instanceid;
        $DB->delete_records_select('local_examconnect_sub', "courseid = :c AND userid $in", $params);
    }
}
