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

namespace mod_contentcreator\local;

use mod_contentcreator\local\kc\store;

/**
 * The unit mapping of one activity: which pages teach, and which questions assess, each element, performance
 * criterion, knowledge evidence, performance evidence and foundation skill item. One structure feeds the
 * Mapping page, its CSV and its PDF, so the three can never disagree.
 *
 * Coverage comes from the activity itself (the pages' mappings and the Knowledge Check questions). The wording
 * of the unit's evidence and assessment conditions comes from the LMS Labs unit service when it can be reached,
 * kept for a week; when it cannot, codes are shown and the page says so.
 *
 * @package    mod_contentcreator
 * @copyright  2026 LMS Hosting Services
 * @license    http://www.gnu.org/copyleft/gpl.html GNU GPL v3 or later
 */
class mapping {
    /** @var string[] Evidence groups shown, in order. */
    const GROUPS = ['ke', 'pe', 'fs'];

    /**
     * Build the mapping.
     *
     * @param \stdClass $cc The activity record.
     * @param bool $fetch Whether the unit service may be called for wording not yet held.
     * @return array
     */
    public static function build(\stdClass $cc, bool $fetch = true): array {
        $manifest = store::manifest($cc);
        $ctx = (array)($manifest['context'] ?? []);
        $unitcode = strtoupper(trim((string)($ctx['unitCode'] ?? '')));
        $unit = $unitcode !== '' ? self::unit($unitcode, $fetch) : null;

        // Which pages carry each code.
        $pages = ['pc' => [], 'ke' => [], 'pe' => [], 'fs' => []];
        $topics = [];
        $seq = 0;
        foreach ((array)($manifest['topics'] ?? []) as $ti => $t) {
            if (!is_array($t)) {
                continue;
            }
            $ttitle = trim((string)($t['title'] ?? ''));
            $topics[(string)($t['id'] ?? '')] = $ttitle;
            foreach ((array)($t['sections'] ?? ($t['subtopics'] ?? [])) as $si => $s) {
                if (!is_array($s)) {
                    continue;
                }
                // The player numbers every page as a topic ("Topic 3 of 8"), so the mapping does too.
                $seq++;
                $page = self::untag((string)($s['title'] ?? ''));
                $where = ['topic' => $page !== '' ? $page : self::untag($ttitle), 'topicn' => $seq, 'page' => $page, 'pagen' => 0,
                    'slides' => 0];
                $cov = (array)($s['coversMappings'] ?? []);
                $codes = ['pc' => self::pc_codes($s)];
                foreach (self::GROUPS as $g) {
                    $codes[$g] = self::flat($cov[$g] ?? []);
                }
                foreach ($codes as $g => $list) {
                    foreach ($list as $code) {
                        $pages[$g][$code][] = $where;
                    }
                }
            }
        }

        // Which approved questions assess each criterion.
        $questions = [];
        foreach (store::questions((int)$cc->id, true) as $q) {
            foreach (array_filter(array_map('trim', explode(',', $q['pc']))) as $code) {
                $questions[$code][] = (string)$q['q']['type'];
            }
        }

        // Performance criteria: the unit's own list where known, then anything the pages claim.
        $pctext = [];
        foreach ((array)($ctx['selectedElement']['performanceCriteria'] ?? []) as $i => $txt) {
            $txt = trim(strip_tags(is_array($txt) ? (string)($txt['text'] ?? '') : (string)$txt));
            if (preg_match('/^(\d+\.\d+)\.?\s*(.*)$/s', $txt, $m)) {
                $pctext[$m[1]] = trim($m[2]);
            }
        }
        foreach (store::criteria($manifest) as $c) {
            if ($c['kind'] === 'pc' && !isset($pctext[$c['code']])) {
                $pctext[$c['code']] = preg_replace('/^\d+\.\d+\.?\s*/', '', $c['text']);
            }
        }
        uksort($pctext, 'strnatcmp');
        $pcs = [];
        foreach ($pctext as $code => $text) {
            $pcs[] = ['code' => $code, 'text' => $text, 'pages' => $pages['pc'][$code] ?? [],
                'questions' => $questions[$code] ?? []];
        }

        // Evidence and foundation skills: the unit's list where known, else the codes the pages carry.
        $groups = [];
        foreach (self::GROUPS as $g) {
            $rows = [];
            $known = $unit[$g] ?? [];
            foreach ($known as $code => $text) {
                $rows[$code] = ['code' => $code, 'text' => $text, 'pages' => $pages[$g][$code] ?? []];
            }
            foreach ($pages[$g] as $code => $where) {
                if (!isset($rows[$code])) {
                    $rows[$code] = ['code' => $code, 'text' => '', 'pages' => $where];
                }
            }
            uksort($rows, 'strnatcmp');
            $groups[$g] = array_values($rows);
        }

        $count = function (array $rows, string $key = 'pages'): array {
            $hit = count(array_filter($rows, function ($r) use ($key) {
                return !empty($r[$key]);
            }));
            return ['covered' => $hit, 'total' => count($rows), 'pct' => $rows ? (int)round($hit / count($rows) * 100) : 0];
        };
        $element = (array)($ctx['selectedElement'] ?? []);
        return [
            'unitcode' => $unitcode,
            'unittitle' => trim((string)($ctx['unitTitle'] ?? ($unit['title'] ?? ''))),
            'element' => isset($element['index']) ?
                ['n' => (int)$element['index'], 'title' => trim((string)($element['title'] ?? ''))] : null,
            'pcs' => $pcs,
            'groups' => $groups,
            'ac' => $unit['ac'] ?? [],
            'unitfound' => $unit !== null,
            'known' => ['ke' => !empty($unit['ke']), 'pe' => !empty($unit['pe']), 'fs' => !empty($unit['fs'])],
            'stats' => [
                'pc' => $count($pcs),
                'pcq' => $count($pcs, 'questions'),
                'ke' => $count($groups['ke']),
                'pe' => $count($groups['pe']),
                'fs' => $count($groups['fs']),
            ],
            'topics' => count($topics),
            'questions' => array_sum(array_map('count', $questions)),
        ];
    }

    /**
     * A title without a leading criterion number ("1.3. Identify hazards" becomes "Identify hazards").
     *
     * @param string $t
     * @return string
     */
    protected static function untag(string $t): string {
        return trim(preg_replace('/^(PC\s*)?\d+(\.\d+)*\.?\s+/i', '', trim($t)));
    }

    /**
     * How a place in the activity reads: "Topic 2 · Obtain work requirements · 6 slides", or with a page number
     * when the topic has several pages.
     *
     * @param array $p A place from build().
     * @return string
     */
    public static function place(array $p): string {
        $out = get_string('map_topicn', 'mod_contentcreator', $p['topicn']) . ($p['pagen'] ? '.' . $p['pagen'] : '') . ' · ' .
            ($p['pagen'] && $p['page'] !== '' ? $p['page'] : $p['topic']);
        if (!empty($p['slides'])) {
            $out .= ' · ' . get_string('map_nslides', 'mod_contentcreator', $p['slides']);
        }
        return $out;
    }

    /**
     * The performance criteria codes a page is mapped to.
     *
     * @param array $s The page.
     * @return string[]
     */
    protected static function pc_codes(array $s): array {
        $out = [];
        $add = function ($v) use (&$out) {
            $v = preg_replace('/^PC\s*/i', '', trim((string)$v));
            if (preg_match('/^\d+\.\d+$/', $v) && !in_array($v, $out, true)) {
                $out[] = $v;
            }
        };
        $add($s['pcNumber'] ?? '');
        $add($s['pcMapping']['pcNumber'] ?? '');
        foreach ((array)($s['mappings'] ?? []) as $m) {
            $add(is_array($m) ? ($m['code'] ?? ($m['pcNumber'] ?? '')) : $m);
        }
        foreach (self::flat($s['coversMappings']['pc'] ?? []) as $c) {
            $add($c);
        }
        return $out;
    }

    /**
     * Codes from a mapping list of strings or objects.
     *
     * @param mixed $list
     * @return string[]
     */
    protected static function flat($list): array {
        $out = [];
        foreach ((array)$list as $x) {
            $v = trim((string)(is_array($x) ? ($x['code'] ?? ($x['id'] ?? ($x['number'] ?? ''))) : $x));
            if ($v !== '' && !in_array($v, $out, true)) {
                $out[] = $v;
            }
        }
        return $out;
    }

    /**
     * The unit's evidence wording from the LMS Labs unit service, kept for a week (a failed lookup for an hour).
     *
     * @param string $code Unit code.
     * @param bool $fetch Whether the service may be called.
     * @return array|null ['title', 'ke' => code => text, 'pe', 'fs', 'ac' => text[]] or null.
     */
    public static function unit(string $code, bool $fetch = true): ?array {
        $cache = \cache::make_from_params(\cache_store::MODE_APPLICATION, 'mod_contentcreator', 'mappingunit');
        $key = preg_replace('/[^A-Z0-9]/', '', $code);
        $hit = $cache->get($key);
        if (is_array($hit) && (!empty($hit['ok']) || (time() - (int)($hit['at'] ?? 0)) < HOURSECS)) {
            return !empty($hit['ok']) ? $hit['unit'] : null;
        }
        if (!$fetch) {
            return null;
        }
        $unit = null;
        try {
            $curl = new \curl();
            $curl->setopt(['CURLOPT_TIMEOUT' => 4, 'CURLOPT_CONNECTTIMEOUT' => 3]);
            $curl->setHeader(['Accept: application/json']);
            $body = $curl->get('https://lms-labs.com/api/tga/unit/' . rawurlencode($key));
            $data = json_decode((string)$body, true);
            $u = is_array($data) ? ($data['data'] ?? ($data['unit'] ?? null)) : null;
            if (!empty($data['success']) && is_array($u)) {
                $unit = self::parse_unit($u);
            }
        } catch (\Throwable $e) {
            $unit = null;
        }
        $cache->set($key, ['ok' => $unit !== null, 'unit' => $unit, 'at' => time()]);
        return $unit;
    }

    /**
     * Normalise the unit service's reply.
     *
     * @param array $u
     * @return array
     */
    public static function parse_unit(array $u): array {
        $text = function ($item): string {
            if (is_array($item)) {
                $item = $item['text'] ?? ($item['description'] ?? ($item['requirement'] ??
                    ($item['title'] ?? ($item['name'] ?? ''))));
            }
            return trim(preg_replace('/\s+/', ' ', strip_tags((string)$item)));
        };
        $list = function ($items, string $prefix) use ($text): array {
            $out = [];
            $n = 0;
            foreach ((array)$items as $item) {
                $t = $text($item);
                if ($t === '') {
                    continue;
                }
                $n++;
                $code = is_array($item) ? trim((string)($item['code'] ?? ($item['id'] ?? ($item['number'] ?? '')))) : '';
                if ($code === '' || ctype_digit($code)) {
                    $code = $prefix . ($code !== '' ? $code : $n);
                }
                $out[$code] = $t;
            }
            return $out;
        };
        $ac = [];
        foreach ((array)($u['assessmentConditions'] ?? []) as $item) {
            $t = $text($item);
            if ($t !== '') {
                $ac[] = $t;
            }
        }
        return [
            'title' => $text($u['title'] ?? ''),
            'ke' => $list($u['knowledgeEvidence'] ?? [], 'KE'),
            'pe' => $list($u['performanceEvidence'] ?? [], 'PE'),
            'fs' => $list($u['foundationSkills'] ?? [], 'FS'),
            'ac' => $ac,
        ];
    }

    /**
     * Rows for the CSV: one per item, with where it is taught and assessed.
     *
     * @param array $map From build().
     * @return array List of rows; the first is the header.
     */
    public static function csv_rows(array $map): array {
        $s = function ($k) {
            return get_string('map_' . $k, 'mod_contentcreator');
        };
        $where = function (array $pages): string {
            // A plain dash: Excel can mangle the middle dot in a CSV.
            return str_replace(' · ', ' - ', implode('; ', array_map([self::class, 'place'], $pages)));
        };
        $rows = [[$s('colgroup'), $s('colcode'), $s('coltext'), $s('colpages'), $s('colquestions'), $s('colstatus')]];
        foreach ($map['pcs'] as $r) {
            $rows[] = [$s('pcs'), 'PC ' . $r['code'], $r['text'], $where($r['pages']), count($r['questions']),
                $r['pages'] ? $s('covered') : $s('gap')];
        }
        foreach (self::GROUPS as $g) {
            foreach ($map['groups'][$g] as $r) {
                $rows[] = [$s($g), $r['code'], $r['text'], $where($r['pages']), '', $r['pages'] ? $s('covered') : $s('gap')];
            }
        }
        foreach ($map['ac'] as $i => $t) {
            $rows[] = [$s('ac'), 'AC' . ($i + 1), $t, '', '', $s('acconfirm')];
        }
        return $rows;
    }

    /**
     * The mapping as a branded PDF: landscape A4, the logo and a band in the brand colour, the summary, then a table
     * per group.
     *
     * @param array $map From build().
     * @param string $name Activity name.
     * @param string $brand Brand colour as #rrggbb.
     * @param string $logopath Path to a PNG logo, or empty.
     * @param string $date Date the PDF was made, as shown.
     * @return string PDF bytes.
     */
    public static function pdf(array $map, string $name, string $brand, string $logopath, string $date): string {
        global $CFG;
        require_once($CFG->libdir . '/pdflib.php');
        $str = function ($k, $a = null) {
            return get_string('map_' . $k, 'mod_contentcreator', $a);
        };
        $pdf = new \pdf('L', 'mm', 'A4');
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
        $lines = [];
        if ($map['unitcode']) {
            $lines[] = $map['unitcode'] . ' ' . $map['unittitle'];
        }
        $element = $map['element'] ? $str('elementn', $map['element']['n']) . ': ' . $map['element']['title'] : '';
        if ($element !== '') {
            $lines[] = $element;
        }
        // The activity's own name, unless it only repeats the element.
        if (trim($name) !== '' && trim($name) !== $element) {
            array_unshift($lines, $name);
        }
        foreach ($lines as $line) {
            $pdf->MultiCell(0, 6, $line, 0, 'L');
        }
        $pdf->SetFont('helvetica', '', 9);
        $pdf->Cell(0, 6, $str('pdfgenerated', $date), 0, 1);
        $pdf->Ln(2);

        $e = function ($t) {
            return htmlspecialchars((string)$t, ENT_QUOTES, 'UTF-8');
        };
        $pages = function (array $list) use ($e): string {
            if (!$list) {
                return '<span style="color:#8a5200">-</span>';
            }
            return implode('<br>', array_map(function ($p) use ($e) {
                return $e(self::place($p));
            }, $list));
        };
        $status = function (bool $ok) use ($str): string {
            return $ok ? '<span style="color:#1e6b1e;font-weight:bold">' . $str('covered') . '</span>' :
                '<span style="color:#8a5200;font-weight:bold">' . $str('gap') . '</span>';
        };
        // Summary.
        $st = $map['stats'];
        $html = '<table cellpadding="8" cellspacing="0" border="0"><tr>';
        foreach ([['pc', 'pcs'], ['pcq', 'pcsassessed'], ['ke', 'ke'], ['pe', 'pe'], ['fs', 'fs']] as $k) {
            $known = !isset($map['known'][$k[0]]) || $map['known'][$k[0]];
            $value = $known ? $st[$k[0]]['covered'] . ' / ' . $st[$k[0]]['total'] : $str('nmapped', $st[$k[0]]['covered']);
            $html .= '<td width="19%" style="background-color:#f4f6f8;border-left:3px solid ' . $brand . '">' .
                '<b style="font-size:15pt">' .
                $e($value) . '</b><br><span style="font-size:8pt;color:#495057">' .
                $e($str('tile_' . $k[1])) . '</span></td><td width="1%"></td>';
        }
        $html .= '</tr></table>';
        $pdf->writeHTML($html, true, false, true, false, '');
        $pdf->Ln(2);
        $head = function (array $cols, array $widths) use ($brand, $e): string {
            $h = '<thead><tr style="background-color:' . $brand . ';color:#ffffff;font-weight:bold">';
            foreach ($cols as $i => $c) {
                $h .= '<td width="' . $widths[$i] . '%">' . $e($c) . '</td>';
            }
            return $h . '</tr></thead>';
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
        foreach (self::GROUPS as $grp) {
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
        return $pdf->Output('', 'S');
    }
}
