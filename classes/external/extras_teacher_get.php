<?php
// This file is part of Moodle - http://moodle.org/
//
// Moodle is free software: you can redistribute it and/or modify
// it under the terms of the GNU General Public License as published by
// the Free Software Foundation, either version 3 of the License, or
// (at your option) any later version.
//
// Moodle is distributed in the hope that it will be useful,
// but WITHOUT ANY WARRANTY; without even the implied warranty of
// MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE.  See the
// GNU General Public License for more details.
//
// You should have received a copy of the GNU General Public License
// along with Moodle.  If not, see <http://www.gnu.org/licenses/>.

namespace mod_contentcreator\external;

use core_external\external_api;
use core_external\external_function_parameters;
use core_external\external_single_structure;
use core_external\external_value;
use mod_contentcreator\local\kc\store;

/**
 * Knowledge check settings, every question with its answer, the glossary and the criteria, for a teacher.
 *
 * @package    mod_contentcreator
 * @copyright  2026 LMS-Labs
 * @license    http://www.gnu.org/copyleft/gpl.html GNU GPL v3 or later
 */
class extras_teacher_get extends external_api {
    /**
     * Describes the parameters.
     *
     * @return external_function_parameters
     */
    public static function execute_parameters(): external_function_parameters {
        return new external_function_parameters([
            'cmid' => new external_value(PARAM_INT, 'Course module id'),
        ]);
    }

    /**
     * Knowledge check settings, every question with its answer, the glossary and the criteria, for a teacher.
     *
     * @param int $cmid Course module id
     * @return array
     */
    public static function execute(int $cmid): array {
        global $DB, $USER;
        $params = self::validate_parameters(self::execute_parameters(), ['cmid' => $cmid]);
        $cm = get_coursemodule_from_id('contentcreator', $params['cmid'], 0, false, MUST_EXIST);
        $context = \context_module::instance($cm->id);
        self::validate_context($context);
        require_capability('mod/contentcreator:manage', $context);
        $cc = $DB->get_record('contentcreator', ['id' => $cm->instance], '*', MUST_EXIST);
        $manifest = store::manifest($cc);
        $questions = [];
        foreach (store::questions((int)$cc->id) as $e) {
            $questions[] = ['id' => $e['id'], 'topicid' => $e['topicid'], 'pc' => $e['pc'], 'approved' => $e['approved'],
                'question' => $e['q'], 'issues' => $e['issues']];
        }
        $saved = json_decode((string)($cc->glossaryjson ?? ''), true);
        // V16.3.57 FIX-CC-ACTIVITIES-FLOW: the type catalogue (id, name, blurb) and the
        // recommended defaults used to be assembled only in checks.php's own page bootstrap,
        // so only that page could show a type picker. The builder wizard needs the exact same
        // list to let a teacher choose activities settings BEFORE generation, so it is included
        // here too - one source for both, nothing duplicated or able to drift apart.
        $strings = \mod_contentcreator\local\kc\strings::resolve(\mod_contentcreator\local\kc\strings::player_ids());
        $types = array_map(function ($t) use ($strings) {
            return ['id' => $t, 'name' => $strings['type_' . $t], 'blurb' => $strings['blurb_' . $t]];
        }, \mod_contentcreator\local\kc\question::TYPES);
        return ['json' => json_encode([
            'config' => store::config($cc),
            // V16.3.87 FIX-CC-KC-REOPEN-SILENT (bible AY, Jamie 25 Dec 2026): whether this
            // course has EVER had activity settings explicitly saved (kcconfig is non-empty),
            // as distinct from store::config()'s own defaults-filled-in result, which looks
            // identical whether a teacher chose those values or the course simply predates the
            // activities feature. Lets the builder tell a genuine legacy course (never
            // configured) from one where a teacher deliberately left activities off.
            // 16.4.57 (route test, 26 Dec 2026): a course generated tonight with knowledge checks chosen in
            // step 3 had 10 questions but no saved kcconfig, so the builder told the teacher it "was built
            // before knowledge check activities were added". A course with questions has been configured.
            'configured' => !empty($cc->kcconfig) || !empty($questions),
            // 16.4.0: the one ceiling for questions per row. The teacher page and the builder
            // read it from here, so no client ever carries its own copy of the number.
            'maxper' => store::MAXPER,
            'questions' => $questions,
            'glossary' => store::glossary($cc, $manifest),
            'glossarycustom' => is_array($saved) && !empty($saved['terms']),
            'criteria' => store::criteria($manifest),
            'topics' => array_map(function ($t) use ($manifest) {
                $t['text'] = store::topic_text($manifest, $t['id']);
                return $t;
            }, store::topics($manifest)),
            'language' => (string)($manifest['context']['language'] ?? ($manifest['language'] ?? 'en-AU')),
            'title' => (string)($manifest['title'] ?? $cc->name),
            'types' => $types,
            'recommended' => \mod_contentcreator\local\kc\question::RECOMMENDED,
        ])];
    }

    /**
     * Describes the return value.
     *
     * @return external_single_structure
     */
    public static function execute_returns(): external_single_structure {
        return new external_single_structure([
            'json' => new external_value(
                PARAM_RAW, // Pipeline-ignore: PARAM_RAW - JSON, decoded and validated in the plugin before use.
                'Result as JSON'
            ),
        ]);
    }
}
