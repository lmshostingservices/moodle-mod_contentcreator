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
 * Mapping: how this activity covers the unit (16.4.49, Jamie 26 Dec 2026), with a CSV and a branded PDF.
 *
 * @package    mod_contentcreator
 * @copyright  2026 LMS Hosting Services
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

$url = new moodle_url('/mod/contentcreator/mapping.php', ['id' => $cm->id]);
$PAGE->set_url($url);
$PAGE->set_title(format_string($contentcreator->name) . ': ' . get_string('map_title', 'mod_contentcreator'));
$PAGE->set_heading($course->fullname);
$PAGE->set_context($context);
$PAGE->set_secondary_active_tab('contentcreatormapping');
$PAGE->activityheader->disable();

$map = \mod_contentcreator\local\mapping::build($contentcreator);
$str = function ($k, $a = null) {
    return get_string('map_' . $k, 'mod_contentcreator', $a);
};
$name = format_string($contentcreator->name, true, ['context' => $context]);
$brand = (string)get_config('theme_' . $PAGE->theme->name, 'brandcolor');
$brand = preg_match('/^#[0-9a-fA-F]{6}$/', $brand) ? $brand : '#0f6cbf';

if ($download === 'csv') {
    require_once($CFG->libdir . '/csvlib.class.php');
    $csv = new csv_export_writer();
    $csv->set_filename(clean_filename($name . ' ' . $str('title')));
    foreach (\mod_contentcreator\local\mapping::csv_rows($map) as $row) {
        $csv->add_data($row);
    }
    $csv->download_file();
    exit;
}

if ($download === 'pdf') {
    require_once($CFG->libdir . '/pdflib.php');
    // The client's logo when the activity has one, otherwise the site's.
    $logopath = '';
    $files = get_file_storage()->get_area_files(
        $context->id,
        'mod_contentcreator',
        \mod_contentcreator\local\clientlogo::FILEAREA,
        0,
        'id',
        false
    );
    $file = reset($files);
    if ($file && $file->is_valid_image()) {
        $png = $file->resize_image(400, 160);
        if (is_string($png) && $png !== '') {
            $logopath = make_request_directory() . '/logo.png';
            file_put_contents($logopath, $png);
        }
    }
    if ($logopath === '') {
        foreach (['logo', 'logocompact'] as $area) {
            $lf = get_file_storage()->get_area_files(context_system::instance()->id, 'core_admin', $area, 0, 'id', false);
            $sitefile = reset($lf);
            if ($sitefile && $sitefile->is_valid_image()) {
                $png = $sitefile->resize_image(400, 160);
                if (is_string($png) && $png !== '') {
                    $logopath = make_request_directory() . '/logo.png';
                    file_put_contents($logopath, $png);
                    break;
                }
            }
        }
    }
    $pdf = new pdf('L', 'mm', 'A4');
    $pdf->SetCreator('LMS Labs Content Creator');
    $pdf->SetTitle($name . ' - ' . $str('title'));
    $pdf->setPrintHeader(false);
    $pdf->setPrintFooter(true);
    $pdf->setFooterFont(['helvetica', '', 8]);
    $pdf->SetMargins(14, 14, 14);
    $pdf->SetAutoPageBreak(true, 16);
    $pdf->AddPage();
    [$r, $g, $b] = sscanf($brand, '#%02x%02x%02x');
    // Brand band.
    $pdf->SetFillColor($r, $g, $b);
    $pdf->Rect(0, 0, 297, 6, 'F');
    $y = 12;
    if ($logopath !== '') {
        $pdf->Image($logopath, 14, $y, 0, 16, 'PNG');
    }
    $pdf->SetFont('helvetica', 'B', 18);
    $pdf->SetTextColor(29, 33, 37);
    $pdf->SetXY(14, $y + 20);
    $pdf->Cell(0, 9, $str('pdfheading'), 0, 1);
    $pdf->SetFont('helvetica', '', 11);
    $pdf->SetTextColor(73, 80, 87);
    $sub = $name . ($map['unitcode'] ? ' · ' . $map['unitcode'] . ' ' . $map['unittitle'] : '');
    $pdf->MultiCell(0, 6, $sub, 0, 'L');
    if ($map['element']) {
        $pdf->MultiCell(0, 6, $str('elementn', $map['element']['n']) . ': ' . $map['element']['title'], 0, 'L');
    }
    $pdf->SetFont('helvetica', '', 9);
    $pdf->Cell(0, 6, $str('pdfgenerated', userdate(time(), get_string('strftimedatefullshort', 'langconfig'))), 0, 1);
    $pdf->Ln(2);

    $e = function ($t) {
        return htmlspecialchars((string)$t, ENT_QUOTES, 'UTF-8');
    };
    $pages = function (array $list) use ($e): string {
        if (!$list) {
            return '<span style="color:#8a5200">-</span>';
        }
        return implode('<br>', array_map(function ($p) use ($e) {
            return $e(\mod_contentcreator\local\mapping::place($p));
        }, $list));
    };
    $status = function (bool $ok) use ($str): string {
        return $ok ? '<span style="color:#1e6b1e;font-weight:bold">' . $str('covered') . '</span>' :
            '<span style="color:#8a5200;font-weight:bold">' . $str('gap') . '</span>';
    };
    // Summary.
    $st = $map['stats'];
    $html = '<table cellpadding="6" cellspacing="0" border="0"><tr>';
    foreach ([['pc', 'pcs'], ['pcq', 'pcsassessed'], ['ke', 'ke'], ['pe', 'pe'], ['fs', 'fs']] as $k) {
        $known = !isset($map['known'][$k[0]]) || $map['known'][$k[0]];
        $value = $known ? $st[$k[0]]['covered'] . ' / ' . $st[$k[0]]['total'] : $str('nmapped', $st[$k[0]]['covered']);
        $html .= '<td style="background-color:#f4f6f8;border-left:3px solid ' . $brand . '"><b style="font-size:16pt">' .
            $e($value) . '</b><br><span style="font-size:8pt;color:#495057">' .
            $e($str('tile_' . $k[1])) . '</span></td><td width="6"></td>';
    }
    $html .= '</tr></table>';
    $pdf->writeHTML($html, true, false, true, false, '');
    $pdf->Ln(2);
    $head = function (array $cols, array $widths) use ($brand, $e): string {
        $h = '<tr style="background-color:' . $brand . ';color:#ffffff;font-weight:bold">';
        foreach ($cols as $i => $c) {
            $h .= '<td width="' . $widths[$i] . '%">' . $e($c) . '</td>';
        }
        return $h . '</tr>';
    };
    $section = function (string $title, string $rows) use ($pdf, $e) {
        $pdf->SetFont('helvetica', 'B', 13);
        $pdf->SetTextColor(29, 33, 37);
        $pdf->Cell(0, 8, $title, 0, 1);
        $pdf->SetFont('helvetica', '', 9);
        $pdf->writeHTML('<table cellpadding="5" cellspacing="0" border="0.2" style="border-color:#dee2e6">' . $rows .
            '</table>', true, false, true, false, '');
        $pdf->Ln(3);
    };
    $w = [8, 40, 32, 10, 10];
    $rows = $head([$str('colcode'), $str('coltext'), $str('colpages'), $str('colquestions'), $str('colstatus')], $w);
    foreach ($map['pcs'] as $i => $p) {
        $rows .= '<tr nobr="true"' . ($i % 2 ? ' style="background-color:#f8f9fa"' : '') . '><td width="8%"><b>PC ' .
            $e($p['code']) . '</b></td><td width="40%">' . $e($p['text']) . '</td><td width="32%">' . $pages($p['pages']) .
            '</td><td width="10%">' . count($p['questions']) . '</td><td width="10%">' . $status(!empty($p['pages'])) .
            '</td></tr>';
    }
    $section($str('pcs'), $rows);
    foreach (\mod_contentcreator\local\mapping::GROUPS as $grp) {
        if (!$map['groups'][$grp]) {
            continue;
        }
        $rows = $head([$str('colcode'), $str('coltext'), $str('colpages'), $str('colstatus')], [8, 50, 32, 10]);
        foreach ($map['groups'][$grp] as $i => $p) {
            $rows .= '<tr nobr="true"' . ($i % 2 ? ' style="background-color:#f8f9fa"' : '') . '><td width="8%"><b>' .
                $e($p['code']) . '</b></td><td width="50%">' . ($p['text'] !== '' ? $e($p['text']) :
                '<i style="color:#6a737b">' . $e($str('notext')) . '</i>') . '</td><td width="32%">' . $pages($p['pages']) .
                '</td><td width="10%">' . $status(!empty($p['pages'])) . '</td></tr>';
        }
        $section($str($grp), $rows);
    }
    if ($map['ac']) {
        $rows = $head([$str('colcode'), $str('coltext'), $str('colstatus')], [8, 72, 20]);
        foreach ($map['ac'] as $i => $t) {
            $rows .= '<tr nobr="true"><td width="8%"><b>AC' . ($i + 1) . '</b></td><td width="72%">' . $e($t) .
                '</td><td width="20%" style="color:#495057">' . $e($str('acconfirm')) . '</td></tr>';
        }
        $section($str('ac'), $rows);
    }
    $pdf->Output(clean_filename($name . ' ' . $str('title')) . '.pdf', 'D');
    exit;
}

$cssver = get_config('mod_contentcreator', 'version');
$PAGE->requires->css(new moodle_url('/mod/contentcreator/styles/player16.css', ['ver' => $cssver]));

$fa = function ($name, $style = 'solid') {
    return html_writer::tag('i', '', ['class' => "fa-$style fa-$name", 'aria-hidden' => 'true']);
};
$chips = function (array $list): string {
    if (!$list) {
        return '<span class="cc16-mt-none">-</span>';
    }
    $out = '';
    foreach (array_slice($list, 0, 4) as $p) {
        $label = \mod_contentcreator\local\mapping::place($p);
        $parts = explode(' · ', $label, 2);
        $out .= '<span class="cc16-mt-pg" title="' . s($label) . '"><b>' . s($parts[0]) . '</b> ' . s($parts[1] ?? '') . '</span>';
    }
    if (count($list) > 4) {
        $out .= '<span class="cc16-mt-more">+' . (count($list) - 4) . '</span>';
    }
    return $out;
};
$status = function (bool $ok) use ($fa, $str): string {
    return $ok ? '<span class="cc16-mt-st is-ok">' . $fa('circle-check') . ' ' . s($str('covered')) . '</span>' :
        '<span class="cc16-mt-st is-gap">' . $fa('triangle-exclamation') . ' ' . s($str('gap')) . '</span>';
};

echo $OUTPUT->header();
echo $OUTPUT->heading($str('title'));

$o = '<div class="cc16-admin cc16-ins cc16-mt" style="--mt-brand:' . s($brand) . '">';
$o .= '<div class="cc16-ins-head cc16-ins-hero"><span class="cc16-ins-hero-ic">' . $fa('sitemap') . '</span>' .
    '<div class="cc16-grow"><div class="cc16-lx-eyebrow">' . s($map['unitcode'] ?: $str('nounit')) . '</div>' .
    '<p class="cc16-lead">' . s($map['unittitle'] ?: $name) . ($map['element'] ? ' · ' . s($str('elementn', $map['element']['n'])) .
    ': ' . s($map['element']['title']) : '') . '</p></div>' .
    html_writer::link(
        new moodle_url($url, ['download' => 'csv']),
        $fa('file-csv') . ' ' . s($str('downloadcsv')),
        ['class' => 'cc16-btn cc16-btn--secondary']
    ) .
    html_writer::link(
        new moodle_url($url, ['download' => 'pdf']),
        $fa('file-pdf') . ' ' . s($str('downloadpdf')),
        ['class' => 'cc16-btn cc16-btn--primary']
    ) . '</div>';

$st = $map['stats'];
$tiles = [['pc', 'pcs', 'list-check', 'green'], ['pcq', 'pcsassessed', 'clipboard-check', 'blue'],
    ['ke', 'ke', 'book-open', 'purple'], ['pe', 'pe', 'person-digging', 'teal'], ['fs', 'fs', 'puzzle-piece', 'amber']];
$o .= '<div class="cc16-kpis cc16-mt-kpis">';
foreach ($tiles as $i => $t) {
    $s = $st[$t[0]];
    // Without the unit's own list only the codes the pages carry are known, so there is no honest denominator.
    $known = !isset($map['known'][$t[0]]) || $map['known'][$t[0]];
    $visual = $known ? '<span class="cc16-ins-ring" style="--p:' . $s['pct'] . '"><i>' . $s['pct'] . '%</i></span>' :
        '<span class="cc16-ins-ic">' . $fa($t[2]) . '</span>';
    $value = $known ? $s['covered'] . ' / ' . $s['total'] : $str('nmapped', $s['covered']);
    $o .= '<section class="cc16-card cc16-kpi cc16-ins-' . $t[3] . '" style="animation-delay:' . ($i * 70) . 'ms">' . $visual .
        '<div class="cc16-grow"><div class="cc16-lx-eyebrow">' . s($str('tile_' . $t[1])) . '</div><div class="cc16-stat">' .
        s($value) . '</div></div></section>';
}
$o .= '</div>';
if ($map['unitcode'] && !$map['unitfound']) {
    $o .= '<div class="cc16-alert cc16-alert--info">' . $fa('circle-info') . '<div>' . s($str('nowording')) . '</div></div>';
}

// Performance criteria.
$o .= '<section class="cc16-card cc16-mt-sec"><header><div class="cc16-grow"><h2>' . s($str('pcs')) . '</h2><p>' .
    s($str('pcshelp')) . '</p></div></header><div class="cc16-mt-wrap"><table class="cc16-mt-table"><thead><tr><th>' .
    s($str('colcode')) . '</th><th>' . s($str('coltext')) . '</th><th>' . s($str('colpages')) . '</th><th>' .
    s($str('colquestions')) . '</th><th>' . s($str('colstatus')) . '</th></tr></thead><tbody>';
foreach ($map['pcs'] as $p) {
    $types = array_count_values($p['questions']);
    $qn = '<b class="cc16-mt-qn">' . count($p['questions']) . '</b>';
    $qhtml = $p['questions'] ? $qn . implode('', array_map(function ($t, $n) {
        return '<span class="cc16-mt-qt">' . s(get_string('p16_type_' . $t, 'mod_contentcreator')) . ($n > 1 ? ' ×' . $n : '') .
            '</span>';
    }, array_keys($types), $types)) : '<span class="cc16-mt-none">-</span>';
    $o .= '<tr><td><span class="cc16-mt-code">PC ' . s($p['code']) . '</span></td><td class="cc16-mt-text">' . s($p['text']) .
        '</td><td>' . $chips($p['pages']) . '</td><td>' . $qhtml . '</td><td>' . $status(!empty($p['pages'])) . '</td></tr>';
}
$o .= '</tbody></table></div></section>';

// Evidence and foundation skills.
foreach (\mod_contentcreator\local\mapping::GROUPS as $grp) {
    $rows = $map['groups'][$grp];
    $o .= '<section class="cc16-card cc16-mt-sec cc16-mt-' . $grp . '"><header><div class="cc16-grow"><h2>' . s($str($grp)) .
        '</h2><p>' . s($str($grp . 'help')) . '</p></div></header>';
    if (!$rows) {
        $o .= '<div class="cc16-empty">' . $fa('circle-info') . s($str('nonemapped')) . '</div></section>';
        continue;
    }
    $o .= '<div class="cc16-mt-wrap"><table class="cc16-mt-table"><thead><tr><th>' . s($str('colcode')) . '</th><th>' .
        s($str('coltext')) . '</th><th>' . s($str('colpages')) . '</th><th>' . s($str('colstatus')) . '</th></tr></thead><tbody>';
    foreach ($rows as $p) {
        $o .= '<tr><td><span class="cc16-mt-code">' . s($p['code']) . '</span></td><td class="cc16-mt-text">' .
            ($p['text'] !== '' ? s($p['text']) : '<span class="cc16-mt-none">' . s($str('notext')) . '</span>') . '</td><td>' .
            $chips($p['pages']) . '</td><td>' . $status(!empty($p['pages'])) . '</td></tr>';
    }
    $o .= '</tbody></table></div></section>';
}

// Assessment conditions.
$o .= '<section class="cc16-card cc16-mt-sec"><header><div class="cc16-grow"><h2>' . s($str('ac')) . '</h2><p>' .
    s($str('achelp')) . '</p></div></header>';
if ($map['ac']) {
    $o .= '<ol class="cc16-mt-ac">';
    foreach ($map['ac'] as $t) {
        $o .= '<li><span>' . s($t) . '</span><span class="cc16-mt-st is-info">' . $fa('clipboard-list') . ' ' .
            s($str('acconfirm')) . '</span></li>';
    }
    $o .= '</ol>';
} else {
    $o .= '<div class="cc16-empty">' . $fa('circle-info') . s($str('noac')) . '</div>';
}
$o .= '</section></div>';
echo $o;
echo $OUTPUT->footer();
