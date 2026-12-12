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
 * Record that the current learner opened a glossary term.
 *
 * @package    mod_contentcreator
 * @copyright  2026 LMS-Labs
 * @license    http://www.gnu.org/copyleft/gpl.html GNU GPL v3 or later
 */
class extras_log_term extends external_api {
    /**
     * Describes the parameters.
     *
     * @return external_function_parameters
     */
    public static function execute_parameters(): external_function_parameters {
        return new external_function_parameters([
            'cmid' => new external_value(PARAM_INT, 'Course module id'),
            'term' => new external_value(PARAM_TEXT, 'Term'),
        ]);
    }

    /**
     * Record that the current learner opened a glossary term.
     *
     * @param int $cmid Course module id
     * @param string $term Term
     * @return array
     */
    public static function execute(int $cmid, string $term): array {
        global $DB, $USER;
        $params = self::validate_parameters(self::execute_parameters(), ['cmid' => $cmid, 'term' => $term]);
        $cm = get_coursemodule_from_id('contentcreator', $params['cmid'], 0, false, MUST_EXIST);
        $context = \context_module::instance($cm->id);
        self::validate_context($context);
        require_capability('mod/contentcreator:view', $context);
        $cc = $DB->get_record('contentcreator', ['id' => $cm->instance], '*', MUST_EXIST);
        store::log_term($cc, (int)$USER->id, $params['term']);
        return ['ok' => true];
    }

    /**
     * Describes the return value.
     *
     * @return external_single_structure
     */
    public static function execute_returns(): external_single_structure {
        return new external_single_structure([
            'ok' => new external_value(PARAM_BOOL, 'Recorded'),
        ]);
    }
}
