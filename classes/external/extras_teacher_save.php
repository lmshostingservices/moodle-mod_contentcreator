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
 * Save knowledge check settings, questions and the glossary.
 *
 * @package    mod_contentcreator
 * @copyright  2026 LMS-Labs
 * @license    http://www.gnu.org/copyleft/gpl.html GNU GPL v3 or later
 */
class extras_teacher_save extends external_api {
    /**
     * Describes the parameters.
     *
     * @return external_function_parameters
     */
    public static function execute_parameters(): external_function_parameters {
        return new external_function_parameters([
            'cmid' => new external_value(PARAM_INT, 'Course module id'),
            'config' => new external_value(
                PARAM_RAW, // Pipeline-ignore: PARAM_RAW - JSON, decoded and validated in the plugin before use.
                'Settings as JSON, or empty',
                VALUE_DEFAULT,
                ''
            ),
            'questions' => new external_value(
                PARAM_RAW, // Pipeline-ignore: PARAM_RAW - JSON, decoded and validated in the plugin before use.
                'Questions as JSON, or empty',
                VALUE_DEFAULT,
                ''
            ),
            'glossary' => new external_value(
                PARAM_RAW, // Pipeline-ignore: PARAM_RAW - JSON, decoded and validated in the plugin before use.
                'Glossary terms as JSON, or empty',
                VALUE_DEFAULT,
                ''
            ),
            'replaceall' => new external_value(PARAM_BOOL, 'Delete questions not in the list', VALUE_DEFAULT, false),
        ]);
    }

    /**
     * Save knowledge check settings, questions and the glossary.
     *
     * @param int $cmid Course module id
     * @param string $config Settings as JSON, or empty
     * @param string $questions Questions as JSON, or empty
     * @param string $glossary Glossary terms as JSON, or empty
     * @param bool $replaceall Delete questions not in the list
     * @return array
     */
    public static function execute(int $cmid, string $config, string $questions, string $glossary, bool $replaceall): array {
        global $DB, $USER;
        $params = self::validate_parameters(self::execute_parameters(), [
            'cmid' => $cmid, 'config' => $config, 'questions' => $questions, 'glossary' => $glossary, 'replaceall' => $replaceall,
        ]);
        $cm = get_coursemodule_from_id('contentcreator', $params['cmid'], 0, false, MUST_EXIST);
        $context = \context_module::instance($cm->id);
        self::validate_context($context);
        require_capability('mod/contentcreator:manage', $context);
        $cc = $DB->get_record('contentcreator', ['id' => $cm->instance], '*', MUST_EXIST);
        $out = [];
        if ($params['config'] !== '') {
            $cfg = json_decode($params['config'], true);
            if (is_array($cfg)) {
                $out['config'] = store::save_config($cc, $cfg);
            }
        }
        if ($params['questions'] !== '') {
            $qs = json_decode($params['questions'], true);
            if (is_array($qs)) {
                $out['saved'] = store::save_questions($cc, $qs, (bool)$params['replaceall']);
            }
        }
        if ($params['glossary'] !== '') {
            $terms = json_decode($params['glossary'], true);
            if (is_array($terms)) {
                $out['glossary'] = store::save_glossary($cc, $terms);
            }
        }
        return ['json' => json_encode($out)];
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
