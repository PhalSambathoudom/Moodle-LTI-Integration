<?php
// ExamConnect adapter test script (run on a TEST Moodle only — it creates courses and users).
//
//   php local/examconnect/../../<path>/cli_adapter_test.php --www=http://127.0.0.1:8080
//
// It sets up a course, users and the service account like the README, then calls the real
// web services over HTTP (exactly as the web exam tool does) and checks every rule.

define('CLI_SCRIPT', true);
require(getenv('MOODLE_DIR') . '/config.php');
require_once($CFG->dirroot . '/user/lib.php');
require_once($CFG->dirroot . '/course/lib.php');
require_once($CFG->dirroot . '/course/modlib.php');
require_once($CFG->libdir . '/enrollib.php');
require_once($CFG->dirroot . '/local/examconnect/lib.php');

$www = $CFG->wwwroot;
$CFG->noemailever = true;
\core\session\manager::set_user(get_admin());
$pass = 0; $fail = 0;
function check($ok, $name, $detail = '') {
    global $pass, $fail;
    if ($ok) { $pass++; echo "  ok   $name\n"; } else { $fail++; echo "  FAIL $name" . ($detail ? " — $detail" : '') . "\n"; }
}
function ws($token, $fn, $params) {
    global $www;
    $ch = curl_init("$www/webservice/rest/server.php");
    curl_setopt_array($ch, [CURLOPT_NOPROXY => "*", CURLOPT_POST => true, CURLOPT_RETURNTRANSFER => true,
        CURLOPT_POSTFIELDS => http_build_query(['wstoken' => $token, 'wsfunction' => $fn, 'moodlewsrestformat' => 'json'] + $params, '', '&')]);
    $r = json_decode(curl_exec($ch), true);
    curl_close($ch);
    return $r;
}
function errcode($r) { return is_array($r) && isset($r['errorcode']) ? $r['errorcode'] : null; }
$sfx = substr(md5(microtime()), 0, 6);

echo "== Setup (as in the README)\n";
set_config('enablewebservices', 1);
set_config('webserviceprotocols', 'rest');
$mk = function($u, $f, $l) { global $DB; if ($x = $DB->get_record('user', ['username' => $u])) return $x->id;
    return user_create_user((object)['username' => $u, 'password' => 'Pass#1234', 'firstname' => $f, 'lastname' => $l,
        'email' => "$u@example.com", 'auth' => 'manual', 'confirmed' => 1, 'mnethostid' => 1]); };
$c1 = create_course((object)['fullname' => "Adapter test $sfx", 'shortname' => "AT$sfx", 'category' => 1]);
$c2 = create_course((object)['fullname' => "Other $sfx", 'shortname' => "OT$sfx", 'category' => 1]);
$teacher = $mk("t$sfx", 'Tea', 'Cher'); $ntteacher = $mk("nt$sfx", 'Non', 'Editing');
$s1 = $mk("s1$sfx", 'Sok', 'Dara'); $s2 = $mk("s2$sfx", 'ចាន់', 'ធីតា'); $s3 = $mk("s3$sfx", 'Sus', 'Pended'); $s4 = $mk("s4$sfx", 'Not', 'Enrolled');
$manual = enrol_get_plugin('manual');
$inst = $DB->get_record('enrol', ['courseid' => $c1->id, 'enrol' => 'manual']);
$rid = fn($n) => $DB->get_field('role', 'id', ['shortname' => $n]);
$manual->enrol_user($inst, $teacher, $rid('editingteacher'));
$manual->enrol_user($inst, $ntteacher, $rid('teacher'));
foreach ([$s1, $s2] as $s) { $manual->enrol_user($inst, $s, $rid('student')); }
$manual->enrol_user($inst, $s3, $rid('student'), 0, 0, ENROL_USER_SUSPENDED);
$bot = $mk("examconnect_bot_$sfx", 'ExamConnect', 'Bot');
$botrole = $DB->get_field('role', 'id', ['shortname' => 'examconnectbot']) ?: create_role('ExamConnect bot', 'examconnectbot', '');
set_role_contextlevels($botrole, [CONTEXT_SYSTEM]);
$sys = context_system::instance();
assign_capability('webservice/rest:use', CAP_ALLOW, $botrole, $sys->id, true);
assign_capability('local/examconnect:submit', CAP_ALLOW, $botrole, $sys->id, true);
role_assign($botrole, $bot, $sys->id);
$service = $DB->get_record('external_services', ['shortname' => 'examconnect'], '*', MUST_EXIST);
$DB->insert_record('external_services_users', (object)['externalserviceid' => $service->id, 'userid' => $bot, 'timecreated' => time()]);
$token = \core_external\util::generate_token(EXTERNAL_TOKEN_PERMANENT, $service, $bot, $sys);
// A second token for a user who is authorised on the service but lacks the adapter permission.
$weak = $mk("weak_$sfx", 'Weak', 'Bot');
$weakrole = create_role("Weak $sfx", "weak$sfx", '');
set_role_contextlevels($weakrole, [CONTEXT_SYSTEM]);
assign_capability('webservice/rest:use', CAP_ALLOW, $weakrole, $sys->id, true);
role_assign($weakrole, $weak, $sys->id);
$DB->insert_record('external_services_users', (object)['externalserviceid' => $service->id, 'userid' => $weak, 'timecreated' => time()]);
$weaktoken = \core_external\util::generate_token(EXTERNAL_TOKEN_PERMANENT, $service, $weak, $sys);
accesslib_clear_all_caches(true);

$mklti = function($course, $name) {
    $mi = (object)['modulename' => 'lti', 'course' => $course->id, 'section' => 0, 'visible' => 1, 'name' => $name,
        'typeid' => 0, 'toolurl' => 'http://127.0.0.1:3000/lti/launch', 'launchcontainer' => 3, 'grade' => 0,
        'introeditor' => ['text' => 'Instructions', 'format' => 1, 'itemid' => 0], 'cmidnumber' => '', 'icon' => '', 'secureicon' => ''];
    return create_module($mi);
};
$e1 = $mklti($c1, 'Exam one');
$e2 = $mklti($c1, 'Exam no resubmit');
$eo = $mklti($c2, 'Other course exam');
// Teacher saves "Exam files and tests" (same storage as exam.php).
$saveexam = function($cmid, $settings, $tests, $files) {
    global $DB;
    $DB->insert_record('local_examconnect_exam', (object)['cmid' => $cmid, 'settings' => json_encode($settings), 'tests' => json_encode($tests), 'timemodified' => time()]);
    $ctx = context_module::instance($cmid);
    $fs = get_file_storage();
    foreach ($files as $path => $content) {
        $dir = dirname('/' . $path); $dir = $dir === '/' ? '/' : $dir . '/';
        $fs->create_file_from_string(['contextid' => $ctx->id, 'component' => 'local_examconnect', 'filearea' => 'starterfiles',
            'itemid' => 0, 'filepath' => $dir, 'filename' => basename($path)], $content);
    }
};
$saveexam($e1->coursemodule, ['type' => 'web', 'duration' => 30, 'requireseb' => 0, 'allowresubmit' => 1],
    [['name' => 'has h1', 'code' => 'return !!doc.querySelector("h1")']],
    ['index.html' => '<h1>x</h1>', 'css/my style.css' => 'h1{}', 'ក្រុម.js' => '//', 'logo.png' => "\x89PNG\x00\x01binary", 'big.txt' => str_repeat('a', 600 * 1024)]);
$saveexam($e2->coursemodule, ['type' => 'text', 'duration' => 0, 'requireseb' => 1, 'allowresubmit' => 0], [], []);
echo "   course $c1->id, exam ids {$e1->instance}/{$e2->instance}, other course exam {$eo->instance}\n";

echo "== ping and tokens\n";
$r = ws($token, 'local_examconnect_ping', []);
check(!empty($r['ok']) && $r['site'] === $www, 'ping works and reports wwwroot', json_encode($r));
check(errcode(ws('nope', 'local_examconnect_ping', [])) === 'invalidtoken', 'wrong token refused');
$r = ws($weaktoken, 'local_examconnect_submit', ['userid' => $s1, 'courseid' => $c1->id, 'resourcelinkid' => $e1->instance, 'examtitle' => 'x', 'payload' => '[{"name":"a","content":"b"}]']);
check(in_array(errcode($r), ['nopermissions', 'accessexception', 'required_capability_exception']), 'token without local/examconnect:submit refused', json_encode($r));
$r = ws($weaktoken, 'local_examconnect_get_exam', ['courseid' => $c1->id, 'resourcelinkid' => $e1->instance]);
check(errcode($r) !== null, 'token without permission cannot read exams');

echo "== get_exam\n";
$r = ws($token, 'local_examconnect_get_exam', ['courseid' => $c1->id, 'resourcelinkid' => $e1->instance, 'userid' => $s1]);
$names = array_column($r['files'] ?? [], 'name');
check($r['configured'] === true && $r['duration'] === 30 && $r['allowresubmit'] === true, 'settings returned', json_encode($r));
check($names === ['ក្រុម.js', 'index.html', 'css/my style.css'] || count(array_intersect($names, ['index.html', 'css/my style.css', 'ក្រុម.js'])) === 3, 'text files returned, incl. folder and Khmer names', json_encode($names));
check(!in_array('logo.png', $names) && !in_array('big.txt', $names), 'binary and >512 KB files skipped');
check(count($r['tests']) === 1 && $r['attempts'] === 0 && $r['lastsubmitted'] === 0, 'tests and zero attempts');
check(str_contains($r['setupurl'], 'exam.php?cmid=' . $e1->coursemodule), 'setup URL points to the exam page');
$r = ws($token, 'local_examconnect_get_exam', ['courseid' => $c1->id, 'resourcelinkid' => $eo->instance]);
check(errcode($r) === 'err_noexam', 'exam of another course refused', json_encode($r));
$r = ws($token, 'local_examconnect_get_exam', ['courseid' => $c1->id, 'resourcelinkid' => 999999]);
check(errcode($r) === 'err_noexam', 'unknown exam refused');
$r = ws($token, 'local_examconnect_get_exam', ['courseid' => $c1->id, 'resourcelinkid' => $e1->instance]);
check(isset($r['attempts']) && $r['attempts'] === 0, 'userid is optional');

echo "== submit rules\n";
$payload = json_encode([['name' => 'index.html', 'content' => '<h1>answer</h1>'], ['name' => 'css/my style.css', 'content' => 'h1{color:red}'], ['name' => 'ក្រុម.js', 'content' => 'console.log("សួស្តី")']]);
$sub = fn($u, $rl, $p, $c = null) => ws($token, 'local_examconnect_submit', ['userid' => $u, 'courseid' => $c ?? $c1->id, 'resourcelinkid' => $rl, 'examtitle' => 'Exam one', 'payload' => $p]);
$r = $sub($s1, $e1->instance, $payload);
check(($r['attempt'] ?? 0) === 1, 'first submit = attempt 1', json_encode($r));
$r = $sub($s1, $e1->instance, $payload);
check(($r['attempt'] ?? 0) === 2, 'second submit = attempt 2');
$stored = json_decode($DB->get_field('local_examconnect_sub', 'payload', ['id' => $r['id']]), true);
check($stored[2]['content'] === 'console.log("សួស្តី")', 'unicode content stored intact');
check(errcode($sub($s4, $e1->instance, $payload)) === 'err_notenrolled', 'not enrolled student refused');
check(errcode($sub($s3, $e1->instance, $payload)) === 'err_notenrolled', 'suspended student refused');
check(errcode($sub(999999, $e1->instance, $payload)) === 'err_unknownuser', 'unknown user refused');
check(errcode($sub($s1, $eo->instance, $payload)) === 'err_noexam', 'exam from another course refused');
check(errcode($sub($s1, 'abc', $payload)) === 'err_noexam', 'non-numeric exam id refused');
check(errcode($sub($s1, $e1->instance, $payload, SITEID)) === 'err_unknowncourse', 'front page course refused');
foreach (['../x', '/abs', 'a\\b', 'c:x', 'a/../b', 'end.', 'x?y', ''] as $bad) {
    check(errcode($sub($s1, $e1->instance, json_encode([['name' => $bad, 'content' => 'x']]))) === 'err_badfile', "file name refused: \"$bad\"");
}
check(errcode($sub($s1, $e1->instance, json_encode([['name' => 'a.js', 'content' => '1'], ['name' => 'a.js', 'content' => '2']]))) === 'err_badfile', 'duplicate names refused');
check(errcode($sub($s1, $e1->instance, json_encode(array_map(fn($i) => ['name' => "f$i.js", 'content' => ''], range(1, 51))))) === 'err_badpayload', 'more than 50 files refused');
check(errcode($sub($s1, $e1->instance, json_encode([['name' => 'big.txt', 'content' => str_repeat('a', 2200000)]]))) === 'err_toolarge', '>2 MB refused');
$r = $sub($s2, $e1->instance, json_encode([['name' => 'ok.txt', 'content' => str_repeat('ក', 600000)]], JSON_UNESCAPED_UNICODE));
check(($r['attempt'] ?? 0) >= 1, '1.8 MB Khmer answer accepted', json_encode($r));
check(errcode($sub($s1, $e1->instance, '{"name":"x"}')) === 'err_badpayload', 'payload must be a list');
check(errcode($sub($s1, $e1->instance, 'not json')) === 'err_badpayload', 'payload must be JSON');

echo "== resubmit turned off\n";
$text = json_encode([['name' => 'answer.txt', 'content' => 'my answer']]);
$r = $sub($s2, $e2->instance, $text);
check(($r['attempt'] ?? 0) === 1, 'first submit accepted', json_encode($r));
check(errcode($sub($s2, $e2->instance, $text)) === 'err_alreadysubmitted', 'second submit refused');
$r = ws($token, 'local_examconnect_get_exam', ['courseid' => $c1->id, 'resourcelinkid' => $e2->instance, 'userid' => $s2]);
check($r['attempts'] === 1 && $r['lastsubmitted'] > 0 && $r['allowresubmit'] === false && $r['requireseb'] === true && $r['type'] === 'text', 'get_exam reports the attempt and settings', json_encode($r));

echo "== parallel submits get unique attempt numbers\n";
$mh = curl_multi_init(); $hs = [];
for ($i = 0; $i < 6; $i++) {
    $ch = curl_init("$www/webservice/rest/server.php");
    curl_setopt_array($ch, [CURLOPT_NOPROXY => "*", CURLOPT_POST => true, CURLOPT_RETURNTRANSFER => true, CURLOPT_POSTFIELDS => http_build_query(['wstoken' => $token,
        'wsfunction' => 'local_examconnect_submit', 'moodlewsrestformat' => 'json', 'userid' => $s2, 'courseid' => $c1->id,
        'resourcelinkid' => $e1->instance, 'examtitle' => 'Exam one', 'payload' => $payload], '', '&')]);
    curl_multi_add_handle($mh, $ch); $hs[] = $ch;
}
do { curl_multi_exec($mh, $running); curl_multi_select($mh); } while ($running);
$attempts = []; $errors = [];
foreach ($hs as $ch) { $r = json_decode(curl_multi_getcontent($ch), true); isset($r['attempt']) ? $attempts[] = $r['attempt'] : $errors[] = $r; }
sort($attempts);
check(count($attempts) === 6 && $attempts === range($attempts[0], $attempts[0] + 5), 'six parallel submits → six unique, consecutive attempt numbers', json_encode([$attempts, $errors]));

echo "== duplicate activity keeps the exam setup (backup/restore)\n";
$newcm = duplicate_module($c1, get_fast_modinfo($c1)->get_cm($e1->coursemodule));
$copy = $DB->get_record('local_examconnect_exam', ['cmid' => $newcm->id]);
check((bool)$copy && json_decode($copy->settings, true)['duration'] === 30, 'settings and tests copied', json_encode($copy));
$copied = array_map(fn($f) => $f->get_filepath() . $f->get_filename(),
    array_values(get_file_storage()->get_area_files(context_module::instance($newcm->id)->id, 'local_examconnect', 'starterfiles', 0, 'filepath, filename', false)));
check(count($copied) === 5, 'starter files copied', json_encode($copied));
check($DB->count_records('local_examconnect_sub', ['resourcelinkid' => (string)$newcm->instance]) === 0, 'answers are not copied');

echo "== privacy provider\n";
$cl = \local_examconnect\privacy\provider::get_contexts_for_userid($s1);
check(in_array(context_course::instance($c1->id)->id, $cl->get_contextids()), 'student data found in the course context');
$ul = new \core_privacy\local\request\userlist(context_course::instance($c1->id), 'local_examconnect');
\local_examconnect\privacy\provider::get_users_in_context($ul);
check(count(array_intersect($ul->get_userids(), [$s1, $s2])) === 2, 'users in context listed');
\local_examconnect\privacy\provider::delete_data_for_user(new \core_privacy\local\request\approved_contextlist(core_user::get_user($s1), 'local_examconnect', [context_course::instance($c1->id)->id]));
check($DB->count_records('local_examconnect_sub', ['userid' => $s1]) === 0 && $DB->count_records('local_examconnect_sub', ['userid' => $s2]) > 0, 'delete for one user removes only theirs');
$r = $sub($s1, $e1->instance, $payload);
check(($r['attempt'] ?? 0) === 1, 'numbering restarts after deletion');

echo "== deleting an activity or course cleans up\n";
course_delete_module($e1->coursemodule);
check(!$DB->record_exists('local_examconnect_exam', ['cmid' => $e1->coursemodule]), 'exam setup removed with the activity');
check(!$DB->record_exists('local_examconnect_sub', ['courseid' => $c1->id, 'resourcelinkid' => (string)$e1->instance]), 'its answers removed');
check($DB->record_exists('local_examconnect_sub', ['courseid' => $c1->id, 'resourcelinkid' => (string)$e2->instance]), 'answers of other exams kept');
delete_course($c1, false);
check(!$DB->record_exists('local_examconnect_sub', ['courseid' => $c1->id]), 'course deletion removes its answers');

echo "\nRESULT: $pass passed, $fail failed\n";
file_put_contents('/tmp/adapter_test_ids.json', json_encode(['course' => $c2->id]));
exit($fail ? 1 : 0);
