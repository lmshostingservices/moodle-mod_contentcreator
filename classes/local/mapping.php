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
            return implode('; ', array_map([self::class, 'place'], $pages));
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
}
