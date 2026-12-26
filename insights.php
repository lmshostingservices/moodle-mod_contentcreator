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
 * Class insights for one Content Creator activity.
 *
 * @package    mod_contentcreator
 * @copyright  2026 LMS-Labs
 * @license    http://www.gnu.org/copyleft/gpl.html GNU GPL v3 or later
 */

require('../../config.php');

$id = required_param('id', PARAM_INT);
$download = optional_param('download', '', PARAM_ALPHA);
$cm = get_coursemodule_from_id('contentcreator', $id, 0, false, MUST_EXIST);
$course = $DB->get_record('course', ['id' => $cm->course], '*', MUST_EXIST);
$contentcreator = $DB->get_record('contentcreator', ['id' => $cm->instance], '*', MUST_EXIST);

require_login($course, true, $cm);
$context = context_module::instance($cm->id);
require_capability('mod/contentcreator:review', $context);

$url = new moodle_url('/mod/contentcreator/insights.php', ['id' => $cm->id]);
$PAGE->set_url($url);
$PAGE->set_title(format_string($contentcreator->name) . ': ' . get_string('ins_title', 'mod_contentcreator'));
$PAGE->set_heading($course->fullname);
$PAGE->set_context($context);
$PAGE->set_secondary_active_tab('contentcreatorinsights');
$PAGE->activityheader->disable();

// Send a learner back through a topic (one-shot flag read by view.php the next time they open the activity).
$sbuser = optional_param('sendback', 0, PARAM_INT);
$sbtopic = optional_param('topic', '', PARAM_ALPHANUMEXT);
if ($sbuser && $sbtopic !== '' && confirm_sesskey()) {
    require_capability('mod/contentcreator:review', $context);
    if (is_enrolled($context, $sbuser, '', true)) {
        $key = 'contentcreator_sendback_' . $cm->id;
        $now = array_filter(explode(',', (string)get_user_preferences($key, '', $sbuser)));
        $now[] = $sbtopic;
        set_user_preference($key, implode(',', array_unique($now)), $sbuser);
        redirect($url, get_string('ins_sentback', 'mod_contentcreator'), null, \core\output\notification::NOTIFY_SUCCESS);
    }
}

$groupid = groups_get_activity_group($cm, true) ?: 0;
$data = \mod_contentcreator\local\kc\insights::build($contentcreator, $cm, $context, (int)$groupid);
$str = function ($k, $a = null) {
    return get_string('ins_' . $k, 'mod_contentcreator', $a);
};
$statuses = ['ontrack' => '#357a32', 'inprogress' => '#0f6cbf', 'atrisk' => '#c4581b', 'review' => '#ca3120',
    'stuck' => '#ca3120', 'notstarted' => '#6a737b'];
$topictitles = [];
foreach ((array)(\mod_contentcreator\local\kc\store::manifest($contentcreator)['topics'] ?? []) as $t) {
    $topictitles[(string)($t['id'] ?? '')] = (string)($t['title'] ?? '');
}

if ($download === 'csv') {
    require_once($CFG->libdir . '/csvlib.class.php');
    $csv = new csv_export_writer();
    $csv->set_filename(clean_filename(format_string($contentcreator->name) . ' ' . $str('title')));
    $csv->add_data([$str('learner'), $str('progress'), $str('firsttry'), $str('lastactive'), $str('notmet'), $str('status')]);
    foreach ($data['learners'] as $l) {
        $csv->add_data([$l['name'], $l['progress'] . '%', $l['score'] === null ? '' : $l['score'] . '%',
            $l['last'] ? userdate($l['last'], get_string('strftimedatetimeshort', 'langconfig')) : '',
            implode(' ', $l['missed']), $str('status_' . $l['status'])]);
    }
    $csv->download_file();
    exit;
}

$cssver = get_config('mod_contentcreator', 'version');
$PAGE->requires->css(new moodle_url('/mod/contentcreator/styles/player16.css', ['ver' => $cssver]));
$PAGE->requires->js_call_amd('mod_contentcreator/cc-insights', 'init', ['cc16-insights-' . $cm->id]);

$fa = function ($name, $style = 'solid') {
    return html_writer::tag('i', '', ['class' => "fa-$style fa-$name", 'aria-hidden' => 'true']);
};
$n = count($data['learners']);

echo $OUTPUT->header();
echo $OUTPUT->heading($str('title'));
groups_print_activity_menu($cm, $url);

// 16.4.40 (Jamie, 26 Dec 2026): MDS Premium redesign - colour, rounded cards, rings, animated bars.
$o = '<div class="cc16-admin cc16-ins" id="cc16-insights-' . $cm->id . '">';
$o .= '<div class="cc16-ins-head cc16-ins-hero"><span class="cc16-ins-hero-ic">' . $fa('chart-simple') . '</span>' .
    '<p class="cc16-lead cc16-grow">' . s($str('lead')) . '</p>' .
    html_writer::link(
        new moodle_url($url, ['download' => 'csv']),
        $fa('file-csv') . ' ' . s($str('downloadcsv')),
        ['class' => 'cc16-btn cc16-btn--secondary']
    ) . '</div>';

if (!$n) {
    $o .= '<section class="cc16-card"><div class="cc16-empty">' . $fa('users') . s($str('nolearners')) . '</div></section></div>';
    echo $o;
    echo $OUTPUT->footer();
    exit;
}

// Headline figures.
$donepct = (int)round($data['completed'] / $n * 100);
$avgok = $data['average'] !== null && $data['average'] >= $data['passmark'];
// Each tile: label, value, note, delta class, icon, tone, ring percentage (null shows the icon tile).
$kpis = [
    [$str('completed'), $str('nofm', (object)['n' => $data['completed'], 'm' => $n]),
        $str('pctofclass', $donepct), $donepct ? 'is-up' : '', 'arrow-trend-up', 'green', $donepct],
    [$str('average'), $data['average'] === null ? '-' : $data['average'] . '%', $str('passmarkis', $data['passmark']),
        $avgok ? 'is-up' : 'is-down', 'bullseye', $avgok || $data['average'] === null ? 'blue' : 'amber',
        $data['average'] === null ? null : (int)$data['average']],
    [$str('questions'), (string)$data['questions'], $str('firsttryonly'), '', 'list-check', 'purple', null],
    [$str('attention'), (string)$data['attention'], $str('attentionhelp', \mod_contentcreator\local\kc\insights::INACTIVEDAYS),
        $data['attention'] ? 'is-down' : '', 'user-clock', $data['attention'] ? 'red' : 'teal', null],
];
$o .= '<div class="cc16-kpis">';
foreach ($kpis as $i => $k) {
    $visual = $k[6] === null ? '<span class="cc16-ins-ic">' . $fa($k[4]) . '</span>' :
        '<span class="cc16-ins-ring" style="--p:' . max(0, min(100, $k[6])) . '"><i>' . $k[6] . '%</i></span>';
    $o .= '<section class="cc16-card cc16-kpi cc16-ins-' . $k[5] . '" style="animation-delay:' . ($i * 80) . 'ms">' . $visual .
        '<div class="cc16-grow"><div class="cc16-lx-eyebrow">' . s($k[0]) . '</div><div class="cc16-stat" data-count="1">' .
        s($k[1]) . '</div><div class="cc16-delta ' . $k[3] . '">' . s($k[2]) . '</div></div></section>';
}
$o .= '</div>';

// Criteria and hardest questions.
$o .= '<div class="cc16-ins2"><div class="cc16-stack"><section class="cc16-card"><header><div class="cc16-grow"><h2>' .
    s($str('criteria')) . '</h2><p>' .
    s($str('criteriahelp')) . '</p></div></header><div class="cc16-pcbars">';
$nomap = 0;
foreach ($data['criteria'] as $c) {
    $v = $c['score'];
    if (!$c['questions']) {
        $nomap++;
    }
    $band = $v === null ? 'is-none' : ($v >= $data['passmark'] ? 'is-pass' : ($v >= 65 ? 'is-close' : 'is-low'));
    $flag = in_array($c['code'], $data['weakest'], true) ? ' ' . $fa('flag') : '';
    $o .= '<div class="cc16-pcbar ' . $band . '" title="' . s($c['text']) . '"><code>' . ($c['kind'] === 'pc' ? 'PC ' : '') .
        s($c['code']) . '</code><span class="cc16-desc">' . s(!$c['questions'] ? $str('noquestions') : $c['text']) . '</span>' .
        '<div class="cc16-tr"><i style="width:' . (int)$v . '%"></i><span class="cc16-mark" style="left:' .
        (int)$data['passmark'] . '%"></span></div><b>' . ($v === null ? '-' : $v . '%') . $flag . '</b></div>';
}
$o .= '</div><div class="cc16-legend"><span><i class="is-pass"></i>' . s($str('legendpass')) . '</span><span>' .
    '<i class="is-close"></i>' . s($str('legendclose')) . '</span><span><i class="is-low"></i>' .
    s($str('legendlow')) . '</span></div>';
if ($nomap) {
    $o .= '<div class="cc16-alert cc16-alert--warning" style="margin-top:12px">' . $fa('triangle-exclamation') . '<div><b>' .
        s($str('unmapped', $nomap)) . '</b>' . s($str('unmappedhelp')) . '</div></div>';
}
$o .= '</section>';
$hardo = '<section class="cc16-card"><header><div class="cc16-grow"><h2>' . s($str('hardest')) . '</h2><p>' .
    s($str('hardesthelp')) . '</p></div></header>';
if ($data['hard']) {
    $hardo .= '<div class="cc16-hq">';
    foreach ($data['hard'] as $h) {
        $hband = $h['score'] >= $data['passmark'] ? 'is-pass' : ($h['score'] >= 65 ? 'is-close' : 'is-low');
        $hardo .= '<div class="cc16-hq-item ' . $hband . '"><div class="cc16-hq-top"><span class="cc16-ins-ring cc16-hq-ring" ' .
            'style="--p:' . (int)$h['score'] . '"><i>' . (int)$h['score'] . '%</i></span><b>' . s($h['prompt']) .
            '</b><span class="cc16-badge">' . s(get_string('p16_type_' . $h['type'], 'mod_contentcreator')) . '</span></div>' .
            '<p>' . ($h['pc'] ? 'PC ' . s(str_replace(',', ', ', $h['pc'])) . ' &middot; ' : '') .
            s($str('nanswers', $h['n'])) .
            ($h['common'] !== '' ? '<br>' . s($str('commonwrong')) . ' <b>' . s($h['common']) . '</b>' : '') .
            '</p></div>';
    }
    $hardo .= '</div>';
} else {
    $hardo .= '<div class="cc16-empty">' . $fa('clipboard-question') . s($str($data['answered'] ? 'nomisses' : 'noanswers')) .
        '</div>';
}
$hardo .= '</section>';
$o .= '<section class="cc16-card"><header><div class="cc16-grow"><h2>' . s($str('lookedup')) . '</h2><p>' .
    s($str('lookeduphelp')) . '</p></div></header>';
if ($data['terms']) {
    $o .= '<div class="cc16-taglist">';
    foreach ($data['terms'] as $t) {
        $o .= '<span>' . s($t->term) . ' <b>' . (int)$t->n . '</b></span>';
    }
    $o .= '</div>';
} else {
    $o .= '<p class="cc16-small">' . s($str('nolookups')) . '</p>';
}
$o .= '<div class="cc16-sum-row" style="margin-top:12px"><span>' . s($str('noteswritten')) . '</span><span>' . (int)$data['notes'] .
    '</span></div><div class="cc16-sum-row" style="border:0"><span>' . s($str('mostbookmarked')) . '</span><span>' .
    s($data['bookmark'] ?: '-') . '</span></div></section></div>' . $hardo . '</div>';

// Where learners stop.
if ($data['funnel']) {
    $o .= '<section class="cc16-card"><header><div class="cc16-grow"><h2>' . s($str('wherestop')) . '</h2><p>' .
        s($str('wherestophelp')) . '</p></div></header><div class="cc16-funnel" role="img" aria-label="' .
        s($str('wherestop')) . '">';
    foreach ($data['funnel'] as $i => $f) {
        $o .= '<div title="' . s(($i + 1) . '. ' . $f['title'] . ': ' . $f['pct'] . '%') . '"><small>' . $f['pct'] .
            '%</small><i class="' .
            ($i === $data['drop']['index'] ? 'is-drop' : '') . '" style="height:' . max(2, $f['pct'] * 1.4) . 'px"></i></div>';
    }
    $o .= '</div><div class="cc16-funnel-x">';
    foreach ($data['funnel'] as $i => $f) {
        $o .= count($data['funnel']) <= 12 ? '<span title="' . s($f['title']) . '">' . s(shorten_text($f['title'], 28)) . '</span>'
            : '<span>' . ($i + 1) . '</span>';
    }
    $o .= '</div>';
    if ($data['drop']['index'] >= 0 && $data['drop']['size'] > 0) {
        $o .= '<div class="cc16-alert cc16-alert--info" style="margin-top:12px">' . $fa('lightbulb') . '<div><b>' .
            s($str('biggestdrop', (object)['n' => $data['drop']['index'] + 1,
                't' => $data['funnel'][$data['drop']['index']]['title']])) . '</b>' .
            s($str('biggestdrophelp', $data['drop']['size'])) . '</div></div>';
    }
    $o .= '</section>';
}

// Learners.
$counts = array_count_values(array_column($data['learners'], 'status'));
$filters = ['all' => $n, 'attention' => $data['attention'], 'done' => $data['completed'],
    'notstarted' => $counts['notstarted'] ?? 0];
$o .= '<section class="cc16-card"><header><div class="cc16-grow"><h2>' . s($str('learners')) . '</h2><p>' .
    s($str('learnershelp')) .
    '</p></div></header><div class="cc16-tools"><div class="cc16-seg" role="group" aria-label="' . s($str('show')) . '">';
foreach ($filters as $k => $v) {
    $o .= '<button type="button" data-filter="' . $k . '" aria-pressed="' . ($k === 'all' ? 'true' : 'false') . '">' .
        s($str('filter_' . $k)) . ' <span class="cc16-count">' . (int)$v . '</span></button>';
}
$o .= '</div><div class="cc16-search">' . $fa('magnifying-glass') . '<input type="search" class="cc16-field" data-search="1" ' .
    'placeholder="' . s($str('search')) . '" aria-label="' . s($str('search')) . '"></div></div><div class="cc16-scroll-x">' .
    '<table class="cc16-ltab"><thead><tr>';
foreach (
    [['name', 'learner'], ['progress', 'progress'], ['score', 'firsttry'], ['days', 'lastactive'], ['', 'notmet'],
        ['', 'status']] as $h
) {
    $o .= '<th>' . ($h[0] ? '<button type="button" class="cc16-th-sort" data-sort="' . $h[0] . '">' .
        s($str($h[1])) . ' ' . $fa('sort') . '</button>' : s($str($h[1]))) . '</th>';
}
$o .= '</tr></thead><tbody>';
foreach ($data['learners'] as $l) {
    $att = in_array($l['status'], ['atrisk', 'review', 'stuck'], true) ? 1 : 0;
    $stuckhtml = '';
    foreach ($l['stuck'] as $x) {
        $stuckhtml .= '<small class="cc16-stuck">' . s($str('stucktopic', (object)['n' => $x['tries'],
            't' => $topictitles[$x['topicid']] ?? ''])) . '</small>' .
            '<form method="post" action="' . $url->out(false) . '" class="cc16-sendback">' .
            '<input type="hidden" name="sesskey" value="' . sesskey() . '">' .
            '<input type="hidden" name="sendback" value="' . (int)$l['user']->id . '">' .
            '<input type="hidden" name="topic" value="' . s($x['topicid']) . '">' .
            '<button type="submit" class="cc16-btn cc16-btn--sm">' . s($str('sendback')) . '</button></form>';
    }
    $o .= '<tr data-name="' . s(core_text::strtolower($l['name'])) . '" data-progress="' . $l['progress'] . '" data-score="' .
        ($l['score'] === null ? -1 : $l['score']) . '" data-days="' . ($l['days'] === null ? 9999 : $l['days']) .
        '" data-attention="' . $att . '" data-done="' . ($l['progress'] >= 100 ? 1 : 0) . '" data-notstarted="' .
        ($l['status'] === 'notstarted' ? 1 : 0) . '"><td><span class="cc16-who">' .
        $OUTPUT->user_picture($l['user'], ['size' => 32, 'courseid' => $course->id]) . s($l['name']) . '</span></td>' .
        '<td><span class="cc16-mini-prog"><span class="cc16-tr"><i style="width:' . $l['progress'] . '%"></i></span><span>' .
        $l['progress'] . '%</span></span></td><td>' . ($l['score'] === null ? '-' : $l['score'] . '%') .
        (!empty($l['carried']) ? '<small class="cc16-small cc16-carried">' . s($str('carried', $l['carried'])) . '</small>' : '') .
        '</td><td>' .
        s($l['days'] === null ? $str('never') : ($l['days'] === 0 ? $str('today') : $str('daysago', $l['days']))) . '</td><td>' .
        ($l['missed'] ? '<span class="cc16-miss">' . implode('', array_map(function ($m) {
            return '<span>' . s($m) . '</span>';
        }, array_slice($l['missed'], 0, 5))) . (count($l['missed']) > 5 ? '<span>+' . (count($l['missed']) - 5) . '</span>' : '') .
        '</span>' : '<span class="cc16-small">-</span>') . '</td><td><span class="cc16-badge cc16-status-badge" style="--sc:' .
        $statuses[$l['status']] . '">' . s($str('status_' . $l['status'])) . '</span>' . $stuckhtml . '</td></tr>';
}
$o .= '</tbody></table></div><div class="cc16-empty" data-empty="1" hidden>' . s($str('nomatch')) . '</div></section></div>';

echo $o;
echo $OUTPUT->footer();
