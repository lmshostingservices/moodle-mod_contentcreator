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

/**
 * Content Creator - Custom completion rules
 *
 * @package    mod_contentcreator
 * @copyright  2025 AI Grader
 * @license    http://www.gnu.org/copyleft/gpl.html GNU GPL v3 or later
 */

namespace mod_contentcreator\completion;

use core_completion\activity_custom_completion;

/**
 * Custom completion rules for the Content Creator activity.
 *
 * @package    mod_contentcreator
 * @copyright  2025 AI Grader
 * @license    http://www.gnu.org/copyleft/gpl.html GNU GPL v3 or later
 */
class custom_completion extends activity_custom_completion {
    /**
     * Fetches the completion state for a given completion rule.
     *
     * @param string $rule The completion rule.
     * @return int The completion state.
     */
    public function get_state(string $rule): int {
        global $DB;

        $this->validate_rule($rule);

        $userid = $this->userid;
        $cm = $this->cm;

        if ($rule === 'completionviewallslides') {
            // V15.5.0 FIX-CC-COMPLETION-FORGEABLE: this read contentcreator_attempts
            // .completed, which ajax.php wrote from a POST parameter. The flag is now
            // consulted only as the sticky record of a completion earned before this
            // release - \mod_contentcreator\evidence::is_complete() checks it first -
            // and a new completion has to be supported by rows the server wrote itself.
            $attempt = $DB->get_record(
                'contentcreator_attempts',
                [
                    'contentcreatorid' => $cm->instance,
                    'userid' => $userid,
                ]
            );

            if ($attempt && $attempt->completed) {
                return COMPLETION_COMPLETE;
            }

            if (\mod_contentcreator\evidence::all_sections_viewed($cm, $userid)) {
                return COMPLETION_COMPLETE;
            }
            return COMPLETION_INCOMPLETE;
        }

        if ($rule === 'completionallactivities') {
            $instance = $DB->get_record('contentcreator', ['id' => $cm->instance], 'manifestjson', MUST_EXIST);
            // Version 11.48 FIX BUG-CC-DBWRITE: decompress before json_decode (may be gz: compressed).
            $manifest = json_decode(\mod_contentcreator\manifest_storage::decompress($instance->manifestjson ?? ''), true);
            if (!$manifest || empty($manifest['topics'])) {
                return COMPLETION_COMPLETE;
            }

            // Version 16.4.0: a course whose challenges became knowledge checks keeps the same rule on
            // the questions they became: every one answered with full marks at least once (carried-over
            // results count, as they record a challenge already passed).
            $activitysettings = $manifest['activitySettings'] ?? [];
            if (!empty($activitysettings['legacyConverted'])) {
                $ids = \mod_contentcreator\local\kc\legacy::converted_ids($manifest);
                if ($ids) {
                    [$in, $params] = $DB->get_in_or_equal($ids, SQL_PARAMS_NAMED);
                    $ids = $DB->get_fieldset_select('contentcreator_kcq', 'id', "id $in", $params);
                }
                if (!$ids) {
                    return COMPLETION_COMPLETE;
                }
                [$in, $params] = $DB->get_in_or_equal($ids, SQL_PARAMS_NAMED);
                $params['userid'] = $userid;
                $full = $DB->count_records_sql(
                    "SELECT COUNT(DISTINCT questionid) FROM {contentcreator_kcattempt}
                      WHERE userid = :userid AND questionid $in AND fraction >= 0.99999",
                    $params
                );
                return $full >= count($ids) ? COMPLETION_COMPLETE : COMPLETION_INCOMPLETE;
            }

            // Version 11.11: If activities are disabled, auto-complete — no challenges to track.
            if (isset($activitysettings['enabled']) && $activitysettings['enabled'] === false) {
                return COMPLETION_COMPLETE;
            }

            $challengesectionids = [];
            foreach ($manifest['topics'] as $topic) {
                foreach (($topic['sections'] ?? []) as $section) {
                    $sectionid = $section['id'] ?? '';
                    if (empty($sectionid)) {
                        continue;
                    }
                    $cards = $section['cards'] ?? [];
                    foreach ($cards as $card) {
                        if (($card['cardType'] ?? '') === 'decision-point') {
                            $challengesectionids[] = $sectionid . '_learning';
                            break;
                        }
                    }
                }
            }

            if (empty($challengesectionids)) {
                return COMPLETION_COMPLETE;
            }

            $progressrecord = $DB->get_record(
                'contentcreator_progress',
                [
                    'cmid' => $cm->id,
                    'userid' => $userid,
                ]
            );

            if (!$progressrecord || empty($progressrecord->progress)) {
                return COMPLETION_INCOMPLETE;
            }

            $progress = json_decode($progressrecord->progress, true);
            if (!$progress || empty($progress['sections'])) {
                return COMPLETION_INCOMPLETE;
            }

            foreach ($challengesectionids as $csid) {
                if (empty($progress['sections'][$csid]['challengeComplete'])) {
                    return COMPLETION_INCOMPLETE;
                }
            }

            return COMPLETION_COMPLETE;
        }

        return COMPLETION_INCOMPLETE;
    }

    /**
     * Fetch the list of custom completion rules that this module defines.
     *
     * @return array
     */
    public static function get_defined_custom_rules(): array {
        return ['completionviewallslides', 'completionallactivities'];
    }

    /**
     * Returns an associative array of the descriptions of custom completion rules.
     *
     * @return array
     */
    public function get_custom_rule_descriptions(): array {
        return [
            'completionviewallslides' => get_string('completionviewallslidesdesc', 'contentcreator'),
            'completionallactivities' => get_string('completionallactivitiesdesc', 'contentcreator'),
        ];
    }

    /**
     * Returns an array of all completion rules, in the order they should be displayed to users.
     *
     * @return array
     */
    public function get_sort_order(): array {
        return [
            'completionview',
            'completionviewallslides',
            'completionallactivities',
        ];
    }
}
