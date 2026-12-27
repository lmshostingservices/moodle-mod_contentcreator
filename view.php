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
 * Content Creator v6.5.0 - View page
 *
 * @package    mod_contentcreator
 * @copyright  2025 AI Grader
 * @license    http://www.gnu.org/copyleft/gpl.html GNU GPL v3 or later
 */

require('../../config.php');

$id = required_param('id', PARAM_INT);

$cm = get_coursemodule_from_id('contentcreator', $id, 0, false, MUST_EXIST);
$course = $DB->get_record('course', ['id' => $cm->course], '*', MUST_EXIST);
$contentcreator = $DB->get_record('contentcreator', ['id' => $cm->instance], '*', MUST_EXIST);

require_login($course, true, $cm);

$context = context_module::instance($cm->id);
require_capability('mod/contentcreator:view', $context);

// V16.4.0: a course restored from an older backup (or one the upgrade could not convert) turns its old
// three-part challenges into knowledge checks the first time it is opened. A failure leaves it as it was.
try {
    \mod_contentcreator\local\kc\legacy::convert($contentcreator);
} catch (\Throwable $e) {
    debugging('Content Creator could not convert this course\'s old activities: ' . $e->getMessage(), DEBUG_DEVELOPER);
}

$PAGE->set_url('/mod/contentcreator/view.php', ['id' => $id]);
// V13.94.3: The raw name was passed straight to set_title(). Activity names are plain text
// but may legitimately contain characters such as & or <, which then reached the page title
// unescaped. format_string() also applies the site's multilang filters, so a name using the
// {mlang} syntax now renders in the user's language instead of showing the markup.
$PAGE->set_title(format_string($contentcreator->name));
$PAGE->set_heading($course->fullname);
$PAGE->set_context($context);

// FIX-CC-COMPLETION-SPLIT (v13.12): Event trigger happens BEFORE the header (correct Moodle
// pattern). Completion tracking (update_state) happens AFTER the header once write_close()
// has been called explicitly — avoiding both the "set_module_viewed before header" and the
// "$SESSION->editedpages mutated after closed" debug warnings. See lib.php for full context.

// No remote web font is loaded: sending every learner's IP address to a third party
// without consent is a privacy problem and the request fails outright on firewalled
// sites. The stylesheets in styles/ declare a system font stack fallback instead.

// CSS cache-busting: use plugin version as ?ver= so every release forces browsers
// and CDNs to re-fetch the files. Plain-string paths have NO cache-busting and
// browsers serve stale cached copies even after the plugin is upgraded.
$cssver = get_config('mod_contentcreator', 'version');
// Stylesheet order is load-bearing and matches v13.65 exactly:
// tokens -> builder -> cards -> player5. cards.css deliberately loads AFTER builder.css,
// because dozens of declarations are ties on specificity between the two and cards.css is
// meant to win them. Reordering these (for example by folding cards.css into an earlier
// file) silently inverts around 63 declarations - icon sizes, header alignment, title
// weights and paddings - and visibly breaks the UI.
//
// They are also NOT served through a top-level styles.css. Moodle folds that into the theme's
// aggregated stylesheet, which is cached under $CFG->themerev and is not rebuilt when a
// plugin is upgraded, so a site that upgraded without purging caches would lose every design
// token while these sheets updated normally via ?ver=.
$PAGE->requires->css(new moodle_url('/mod/contentcreator/styles/tokens.css', ['ver' => $cssver]));
$PAGE->requires->css(new moodle_url('/mod/contentcreator/styles/builder.css', ['ver' => $cssver]));
$PAGE->requires->css(new moodle_url('/mod/contentcreator/styles/cards.css', ['ver' => $cssver]));
$PAGE->requires->css(new moodle_url('/mod/contentcreator/styles/player5.css', ['ver' => $cssver]));
// V16.0.0: the traditional player and its learning extras. Loaded last so it wins every tie.
$PAGE->requires->css(new moodle_url('/mod/contentcreator/styles/player16.css', ['ver' => $cssver]));

$canmanage = has_capability('mod/contentcreator:manage', $context);
if ($canmanage && !empty($contentcreator->manifestjson)) {
    // 16.4.62: a teacher opening the activity is what lets its pictures be redrawn in the background (free to the
    // teacher). Courses nobody opens are no longer redrawn.
    \mod_contentcreator\local\pictures::mark_teacher_open((int)$contentcreator->id);
    \mod_contentcreator\local\pictures::queue((int)$contentcreator->id);
}

// FIX-CC-NONEDITING-TEACHER (v13.91.4): "is this person course staff" is a different
// question from "can this person author content", and only the second one is
// mod/contentcreator:manage — its archetypes are editingteacher and manager.
//
// A non-editing teacher (archetype 'teacher') fails :manage, so isTeacher was false for them
// and player5 treated them as a learner: held on the "Preparing audio..." wait screen, the
// voiceover button disabled with "teacher must open this content first", no "Reset & retry
// audio" control, and no priority pre-generation. The player's own comments say what the
// flag is meant to mean -- "Teachers and editors must never be blocked by the voiceover wait
// screen" -- so the intent was staff all along.
//
// mod/contentcreator:review already carries exactly the right archetypes (teacher,
// editingteacher, manager). It was declared for the reporting UI and never used; this is the
// question it was defined to answer.
//
// :manage still gates authoring: the builder below, and $caneditslides. Only the staff-vs-
// learner question moves.
$canreview = has_capability('mod/contentcreator:review', $context);
$isstaff   = $canmanage || $canreview;

// Version 16.2.8: a learner's first visit to a course opens it the way Jamie wants it seen -- the
// theme's top band collapsed and the lesson menu (course index drawer) open. Done once per
// learner per activity, so it never overrides what they choose afterwards, and only for
// learners, so a teacher's own layout is left alone. Both are ordinary user preferences, so
// the page renders in that state from the first paint with no flash.
if (!$isstaff && !isguestuser()) {
    $seenkey = 'mod_contentcreator_firstview_' . $cm->id;
    if (!get_user_preferences($seenkey, 0)) {
        set_user_preference($seenkey, 1);
        set_user_preference('format_aicourse_herocollapsed', 1);
        set_user_preference('drawer-open-index', 1);
        $PAGE->add_body_class('aicourse-hero-collapsed');
    }
}

// Check whether the manifest exists and is locked (content has been generated).
// V7.1.3: Added backward compatibility for older manifests without a locked flag.
$islocked = false;
if (!empty($contentcreator->manifestjson)) {
    // FIX BUG-CC-DBWRITE (v11.48): decompress before json_decode (may be gz: compressed).
    $manifestdata = json_decode(\mod_contentcreator\manifest_storage::decompress($contentcreator->manifestjson), true);

    // Primary check: explicit locked flag.
    if (isset($manifestdata['locked']) && $manifestdata['locked'] === true) {
        $islocked = true;
    } else if (!empty($manifestdata['topics']) && is_array($manifestdata['topics'])) {
        // Backward compatibility fix (v7.1.3): older manifests may not carry a locked
        // property but still hold generated content. Checking for generated sections
        // prevents regeneration after an upgrade.
        foreach ($manifestdata['topics'] as $topic) {
            $sections = $topic['sections'] ?? $topic['subtopics'] ?? [];
            foreach ($sections as $section) {
                if (isset($section['generated']) && $section['generated'] === true) {
                    $islocked = true;
                    break 2;
                }
                if (!empty($section['content']) || !empty($section['slideHtml'])) {
                    $islocked = true;
                    break 2;
                }
            }
        }
    }
}

// Check for the edit mode parameter, which allows teachers to go back to the builder.
$editmode = optional_param('edit', 0, PARAM_INT);

// SECURITY: no vendor credentials are ever emitted to the browser. Every call to the
// vendor API is made server-side by ajax.php, which injects the site id and API key
// itself and only accepts an allowlisted endpoint key from the client.
if ($canmanage && (!$islocked || $editmode)) {
    // Show the builder for teachers when there is no content, or when in edit mode.
    // V15.4.31: see ajax.php - "0" is falsy, so ?: 1 made the kill switch inert.
    $rawenablevoice = get_config('mod_contentcreator', 'enablevoice');
    $enablevoice = ($rawenablevoice === false || $rawenablevoice === '') ? 1 : (int)$rawenablevoice;
    $voicelanguage = get_config('mod_contentcreator', 'voicelanguage') ?: 'en-AU';
    // V15.1.5: Site pronunciation list, applied to narration only. See cc-state.js.
    $pronunciations = (string)(get_config('mod_contentcreator', 'pronunciations') ?: '');

    $PAGE->requires->js_call_amd(
        'mod_contentcreator/builder',
        'init',
        [[
            'cmid' => $cm->id,
            'enableVoice' => (bool)$enablevoice,
            'voiceLanguage' => $voicelanguage,
            'pronunciations' => $pronunciations,
            // Bring your own AI: which work runs on the site's own AI, so the builder shows no credit prices for it.
            'ownAi' => \mod_contentcreator\byok::state(),
        ]]
    );
} else {
    // Show the player for students, and for teachers when content is locked and edit mode is off.
    $requirefocus = get_config('mod_contentcreator', 'requirefocus') ?: 0;
    // V15.1.5: The player re-derives narration for staleness checks and on-demand speech,
    // so it needs the same list the builder used or the two would disagree on every hash.
    $pronunciations = (string)(get_config('mod_contentcreator', 'pronunciations') ?: '');

    // Only show the Edit button when Moodle's edit mode is on, the top right toggle (v6.5.3).
    // V11.12 FIX: $PAGE->user_is_editing() returns false on mod/xxx/view.php pages because
    // the activity page never calls $PAGE->set_editing(). The Moodle editing toggle sets
    // $USER->editing globally, so check that instead.
    $caneditslides = $canmanage && !empty($USER->editing);

    $PAGE->requires->js_call_amd(
        'mod_contentcreator/player5',
        'init',
        [[
            'cmid' => $cm->id,
            'canEdit' => $caneditslides,
            'isTeacher' => (bool)$isstaff,
            'requireFocus' => (bool)$requirefocus,
            'pronunciations' => $pronunciations,
            // V15.1.8: The pronunciation list applies only to this language's narration.
            'voiceLanguage' => get_config('mod_contentcreator', 'voicelanguage') ?: 'en-AU',
            'courseUrl' => (new moodle_url('/course/view.php', ['id' => $cm->course]))->out(false),
            'ownAi' => \mod_contentcreator\byok::state(),
        ]]
    );
}

// FIX-CC-COMPLETION-SPLIT (v13.12): Event trigger only — no write_close() inside,
// so $OUTPUT->header() can still write $SESSION->editedpages safely.
contentcreator_view($contentcreator, $course, $cm, $context);

echo $OUTPUT->header();

// FIX-CC-COMPLETION-SPLIT (v13.12): Completion tracking AFTER header.
// $OUTPUT->header() has already written all session data (editedpages, etc.).
// We now close the session ourselves and call update_state() directly.
// The update_state() call has NO is_header_printed() check, so no DEBUG_DEVELOPER warning fires.
// Deliberately NOT set_module_viewed() here — it would trigger either the
// "before header" or "session mutation" warning. This approach produces neither.
\core\session\manager::write_close();
$completion = new completion_info($course);
$completion->update_state($cm, COMPLETION_VIEWED);

// V16.0.0: the traditional player's page config. Left out (and the classic scrolling layout used)
// when the site has switched back, or when the builder rather than the player is on this page.
$showplayer = !($canmanage && (!$islocked || $editmode));
// V16.0.7: the real length of every voiceover clip, so the course time is the sum of its narration.
// A separate tag rather than a js_call_amd argument: a long course would pass Moodle's argument limit.
if ($showplayer) {
    echo html_writer::tag(
        'script',
        json_encode((object)\mod_contentcreator\local\clip_seconds::for_activity($context, (int)$cm->id), JSON_HEX_TAG),
        ['type' => 'application/json', 'id' => 'cc-clip-seconds-' . (int)$cm->id]
    );
}
if ($showplayer) {
    $logo = $OUTPUT->get_compact_logo_url(300, 96) ?: $OUTPUT->get_logo_url(300, 96);
    // 16.4.49: the activity's or the site's own menu logo comes first.
    $menulogo = \mod_contentcreator\local\menulogo::url($context);
    if ($menulogo) {
        $logo = new moodle_url($menulogo);
    }
    $brand = (string)get_config('theme_' . $PAGE->theme->name, 'brandcolor');
    // A teacher can send this learner back through a topic; the flag is read once, then cleared.
    $sbkey = 'contentcreator_sendback_' . $cm->id;
    $sendback = array_values(array_filter(explode(',', (string)get_user_preferences($sbkey, ''))));
    if ($sendback) {
        unset_user_preference($sbkey);
    }
    $shellcfg = [
        'cmid' => (int)$cm->id,
        'strings' => \mod_contentcreator\local\kc\strings::resolve(\mod_contentcreator\local\kc\strings::player_ids()),
        'logo' => $logo ? $logo->out(false) : '',
        'siteName' => format_string($SITE->shortname),
        'activityName' => format_string($contentcreator->name, true, ['context' => $context]),
        'courseUrl' => (new moodle_url('/course/view.php', ['id' => $course->id]))->out(false),
        'brandcolour' => preg_match('/^#[0-9a-fA-F]{6}$/', $brand) ? $brand : '',
        'isStaff' => (bool)$isstaff,
        'userid' => (int)$USER->id,
        // V16.3.71: "Welcome, {firstname}" on the welcome page (Jamie, 25 Dec 2026, 09:10).
        // Same pattern as activityName above: format_string() for safe output, empty string
        // (never a placeholder) when there is no real name to show, e.g. a guest.
        'userFirstName' => isloggedin() && !isguestuser() ? format_string($USER->firstname) : '',
        'sendBack' => $sendback,
        'canManage' => (bool)$canmanage,
        'canReview' => (bool)$canreview,
        'defaults' => \mod_contentcreator\local\kc\store::defaults(),
        'urls' => [
            'checks' => $canmanage ? (new moodle_url('/mod/contentcreator/checks.php', ['id' => $cm->id]))->out(false) : '',
            'insights' => $canreview ? (new moodle_url('/mod/contentcreator/insights.php', ['id' => $cm->id]))->out(false) : '',
            'mapping' => $canreview ? (new moodle_url('/mod/contentcreator/mapping.php', ['id' => $cm->id]))->out(false) : '',
            'builder' => $canmanage
                ? (new moodle_url('/mod/contentcreator/view.php', ['id' => $cm->id, 'edit' => 1]))->out(false) : '',
        ],
    ];
    echo html_writer::tag(
        'script',
        json_encode($shellcfg, JSON_HEX_TAG | JSON_HEX_AMP | JSON_HEX_APOS | JSON_HEX_QUOT),
        ['type' => 'application/json', 'id' => 'cc16-config-' . $cm->id]
    );
}

echo html_writer::div('', 'contentcreator-container', ['id' => 'contentcreator-app', 'data-cmid' => $cm->id]);

// Add Moodle's standard prev/next activity navigation links (v11.37) so students
// can move to the next activity in the course sequence without going back to the course page.
echo $OUTPUT->activity_navigation();

echo $OUTPUT->footer();
