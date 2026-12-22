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
 * Knowledge checks, glossary and player settings for one Content Creator activity (teachers).
 *
 * @package    mod_contentcreator
 * @copyright  2026 LMS-Labs
 * @license    http://www.gnu.org/copyleft/gpl.html GNU GPL v3 or later
 */

require('../../config.php');

$id = required_param('id', PARAM_INT);
$cm = get_coursemodule_from_id('contentcreator', $id, 0, false, MUST_EXIST);
$course = $DB->get_record('course', ['id' => $cm->course], '*', MUST_EXIST);
$contentcreator = $DB->get_record('contentcreator', ['id' => $cm->instance], '*', MUST_EXIST);

require_login($course, true, $cm);
$context = context_module::instance($cm->id);
require_capability('mod/contentcreator:manage', $context);

$PAGE->set_url('/mod/contentcreator/checks.php', ['id' => $cm->id]);
$PAGE->set_title(format_string($contentcreator->name) . ': ' . get_string('p16t_pagetitle', 'mod_contentcreator'));
$PAGE->set_heading($course->fullname);
$PAGE->set_context($context);
$PAGE->set_secondary_active_tab('contentcreatorchecks');
$PAGE->activityheader->disable();

$cssver = get_config('mod_contentcreator', 'version');
$PAGE->requires->css(new moodle_url('/mod/contentcreator/styles/player16.css', ['ver' => $cssver]));

$strings = \mod_contentcreator\local\kc\strings::resolve(\mod_contentcreator\local\kc\strings::teacher_ids());
$player = \mod_contentcreator\local\kc\strings::resolve(\mod_contentcreator\local\kc\strings::player_ids());
$cfg = [
    'cmid' => (int)$cm->id,
    'strings' => $strings,
    'types' => array_map(function ($t) use ($player) {
        return ['id' => $t, 'name' => $player['type_' . $t], 'blurb' => $player['blurb_' . $t]];
    }, \mod_contentcreator\local\kc\question::TYPES),
    'recommended' => \mod_contentcreator\local\kc\question::RECOMMENDED,
    'playerStrings' => $player,
    'flow' => (bool)optional_param('flow', 0, PARAM_BOOL),
    'ajaxUrl' => (new moodle_url('/mod/contentcreator/ajax.php'))->out(false),
    'viewUrl' => (new moodle_url('/mod/contentcreator/view.php', ['id' => $cm->id]))->out(false),
    'insightsUrl' => has_capability('mod/contentcreator:review', $context)
        ? (new moodle_url('/mod/contentcreator/insights.php', ['id' => $cm->id]))->out(false) : '',
];
$PAGE->requires->js_call_amd('mod_contentcreator/cc-checks-admin', 'init', [$cm->id]);

echo $OUTPUT->header();
echo $OUTPUT->heading(get_string('p16t_pagetitle', 'mod_contentcreator'));
echo html_writer::tag(
    'script',
    json_encode($cfg, JSON_HEX_TAG | JSON_HEX_AMP | JSON_HEX_APOS | JSON_HEX_QUOT),
    ['type' => 'application/json', 'id' => 'cc16-admin-config-' . $cm->id]
);
echo html_writer::div(html_writer::div('', 'cc16-card'), 'cc16-admin', ['id' => 'cc16-admin-' . $cm->id]);
echo $OUTPUT->footer();
