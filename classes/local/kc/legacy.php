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

namespace mod_contentcreator\local\kc;

/**
 * 16.4.0: turns an older course's three-part challenge into its knowledge checks.
 *
 * Before 16.4.0 every PC page could end with a challenge built from its decision-point card: a quiz,
 * then Flip & Learn and Category Sort harvested from the page's own cards. Knowledge checks now sit
 * after each PC page, so that challenge becomes the PC's check (Jamie, 25 Dec 2026):
 *
 * - each quiz question becomes a single-choice question;
 * - Flip & Learn becomes a Flip cards question;
 * - Category Sort becomes a Category Sort question;
 * - learners keep their results: quiz answers recorded by the server carry over exactly; a learner who
 *   passed the challenge has Flip cards at full points (the challenge could not be passed without
 *   opening every card) and Category Sort marked "carried over" (its answers were never stored).
 *
 * Nothing is deleted. The decision-point cards stay in the manifest and are only no longer shown;
 * the conversion is recorded in activitySettings so it never runs twice and can be undone (revert()).
 * The Flip & Learn and Category Sort harvest mirrors player5.js (renderSlideView, v15.3.18) exactly,
 * including its caps and seeded shuffle, so a learner meets the same cards they would have met.
 *
 * @package    mod_contentcreator
 * @copyright  2026 LMS Hosting Services
 * @license    http://www.gnu.org/copyleft/gpl.html GNU GPL v3 or later
 */
class legacy {
    /** @var int Flip cards kept from one page (player5.js CC_MAX_FLIP_CARDS). */
    const MAX_FLIP = 9;

    /** @var int Sort items kept from one page (player5.js CC_MAX_SORT_ITEMS). */
    const MAX_SORT = 6;

    /** @var string The marker written into a carried-over attempt's response. */
    const CARRIED = 'carriedover';

    /**
     * Whether a course still needs converting.
     *
     * @param array $manifest
     * @return bool
     */
    public static function needs_conversion(array $manifest): bool {
        if (empty($manifest['topics'])) {
            return false;
        }
        $settings = (array)($manifest['activitySettings'] ?? []);
        if (!empty($settings['legacyConverted'])) {
            return false;
        }
        if (array_key_exists('enabled', $settings) && $settings['enabled'] === false) {
            return false;
        }
        foreach ((array)$manifest['topics'] as $t) {
            foreach ((array)($t['sections'] ?? []) as $s) {
                if (self::decision_point((array)$s)) {
                    return true;
                }
            }
        }
        return false;
    }

    /**
     * Convert one course, if it needs it. Safe to call on every page view and from upgrade.
     *
     * @param \stdClass $cc The contentcreator record (manifestjson and kcconfig are read and updated).
     * @return array Summary: ['converted' => bool, 'questions' => int, 'attempts' => int].
     */
    public static function convert(\stdClass $cc): array {
        global $DB;
        $manifest = store::manifest($cc);
        if (!self::needs_conversion($manifest)) {
            return ['converted' => false, 'questions' => 0, 'attempts' => 0];
        }
        $cm = get_coursemodule_from_instance('contentcreator', $cc->id, $cc->course, false, IGNORE_MISSING);
        $cmid = $cm ? (int)$cm->id : 0;
        $topics = store::topics($manifest);
        $codes = [];
        foreach ($topics as $t) {
            foreach ($t['sections'] as $s) {
                $codes[$s['id']] = $s['codes'][0] ?? '';
            }
        }

        $tx = $DB->start_delegated_transaction();
        $map = [];
        $made = 0;
        $order = (int)$DB->get_field_sql(
            'SELECT COALESCE(MAX(sortorder), -1) FROM {contentcreator_kcq} WHERE contentcreatorid = ?',
            [$cc->id]
        ) + 1;
        $anypc = false;
        foreach ((array)$manifest['topics'] as $ti => $t) {
            $tid = (string)($t['id'] ?? ('t' . ($ti + 1)));
            foreach ((array)($t['sections'] ?? []) as $s) {
                $s = (array)$s;
                $dp = self::decision_point($s);
                $sid = (string)($s['id'] ?? '');
                if (!$dp || $sid === '') {
                    continue;
                }
                $pc = $codes[$sid] ?? '';
                $anypc = $anypc || $pc !== '';
                $entry = ['quiz' => [], 'flip' => 0, 'sort' => 0];
                foreach (self::quiz_questions($dp) as $qi => $q) {
                    $id = self::insert($cc, $q, $tid, $pc, $order++);
                    if ($id) {
                        $entry['quiz'][$qi] = $id;
                        $made++;
                    }
                }
                $flip = self::flip_items($s);
                if (count($flip) >= 2) {
                    $entry['flip'] = self::insert($cc, self::flip_question($flip, $s), $tid, $pc, $order++);
                    $made += $entry['flip'] ? 1 : 0;
                }
                $sort = self::sort_items($s);
                if (count($sort) >= 4) {
                    $entry['sort'] = self::insert($cc, self::sort_question($sort, $s), $tid, $pc, $order++);
                    $made += $entry['sort'] ? 1 : 0;
                }
                $map[$sid] = $entry;
            }
        }

        $attempts = $cmid ? self::carry_results($cc, $cmid, $map) : 0;

        // The checks must be on and placed after each PC page, with the types now in use selected.
        $cfg = store::config($cc);
        $cfg['enabled'] = true;
        $cfg['types'] = array_values(array_unique(array_merge($cfg['types'], ['single', 'flip_cards', 'category_sort'])));
        if (empty($cc->kcconfig)) {
            // A course that never had checks configured gets the placement the challenge had.
            $cfg['place'] = 'topic';
            $cfg['per'] = $anypc ? 'pc' : 'topic';
        }
        store::save_config($cc, $cfg);

        // Hide the old challenge and record what was made, so this never runs twice and can be undone.
        $settings = (array)($manifest['activitySettings'] ?? []);
        $settings['enabledBeforeConversion'] = array_key_exists('enabled', $settings) ? $settings['enabled'] : true;
        $settings['enabled'] = false;
        $settings['legacyConverted'] = time();
        $settings['legacyMap'] = $map;
        $manifest['activitySettings'] = $settings;
        $json = json_encode($manifest);
        $DB->set_field('contentcreator', 'manifestjson', \mod_contentcreator\manifest_storage::compress($json), ['id' => $cc->id]);
        $cc->manifestjson = \mod_contentcreator\manifest_storage::compress($json);
        $tx->allow_commit();
        return ['converted' => true, 'questions' => $made, 'attempts' => $attempts];
    }

    /**
     * Undo a conversion: the converted questions and their attempts go, the old challenge comes back.
     *
     * @param \stdClass $cc
     * @return bool True when something was undone.
     */
    public static function revert(\stdClass $cc): bool {
        global $DB;
        $manifest = store::manifest($cc);
        $settings = (array)($manifest['activitySettings'] ?? []);
        if (empty($settings['legacyConverted'])) {
            return false;
        }
        $ids = [];
        foreach ((array)($settings['legacyMap'] ?? []) as $entry) {
            $quiz = array_values((array)($entry['quiz'] ?? []));
            $ids = array_merge($ids, $quiz, [(int)($entry['flip'] ?? 0), (int)($entry['sort'] ?? 0)]);
        }
        $ids = array_values(array_filter(array_map('intval', $ids)));
        $tx = $DB->start_delegated_transaction();
        if ($ids) {
            [$in, $p] = $DB->get_in_or_equal($ids);
            $DB->delete_records_select('contentcreator_kcattempt', "questionid $in", $p);
            $DB->delete_records_select('contentcreator_kcq', "id $in", $p);
        }
        $settings['enabled'] = $settings['enabledBeforeConversion'] ?? true;
        unset($settings['enabledBeforeConversion'], $settings['legacyConverted'], $settings['legacyMap']);
        $manifest['activitySettings'] = $settings;
        $packed = \mod_contentcreator\manifest_storage::compress(json_encode($manifest));
        $DB->set_field('contentcreator', 'manifestjson', $packed, ['id' => $cc->id]);
        $tx->allow_commit();
        return true;
    }

    /**
     * The ids of every question a conversion made, for completion and reports.
     *
     * @param array $manifest
     * @return int[]
     */
    public static function converted_ids(array $manifest): array {
        $ids = [];
        foreach ((array)($manifest['activitySettings']['legacyMap'] ?? []) as $entry) {
            $quiz = array_values((array)($entry['quiz'] ?? []));
            $ids = array_merge($ids, $quiz, [(int)($entry['flip'] ?? 0), (int)($entry['sort'] ?? 0)]);
        }
        return array_values(array_filter(array_map('intval', $ids)));
    }

    /**
     * The first decision-point card of a section (the one the player rendered), or null.
     *
     * @param array $s
     * @return array|null
     */
    protected static function decision_point(array $s): ?array {
        foreach ((array)($s['cards'] ?? []) as $c) {
            if (is_array($c) && ($c['cardType'] ?? '') === 'decision-point') {
                return $c;
            }
        }
        return null;
    }

    /**
     * The quiz as knowledge-check single-choice questions, in the order the learner met them.
     *
     * @param array $dp The decision-point card.
     * @return array
     */
    protected static function quiz_questions(array $dp): array {
        $list = (is_array($dp['questions'] ?? null) && !empty($dp['questions'])) ? $dp['questions'] :
            (!empty($dp['question']) ? [['question' => $dp['question'], 'options' => $dp['options'] ?? []]] : []);
        $out = [];
        foreach ($list as $qi => $q) {
            if (!is_array($q)) {
                continue;
            }
            $opts = array_values(array_filter((array)($q['options'] ?? []), 'is_array'));
            $right = \mod_contentcreator\evidence::correct_index($opts, $q);
            $options = [];
            foreach ($opts as $i => $o) {
                $options[] = [
                    'id' => chr(97 + $i),
                    'text' => (string)($o['text'] ?? ''),
                    'correct' => $i === $right,
                    'reason' => (string)($o['feedback'] ?? ($o['explanation'] ?? ($o['reason'] ?? ''))),
                ];
            }
            $out[$qi] = [
                'type' => 'single',
                'prompt' => (string)($q['question'] ?? ''),
                'hint' => '',
                'feedbackCorrect' => (string)($q['feedbackCorrect'] ?? ''),
                'feedbackIncorrect' => (string)($q['feedbackIncorrect'] ?? ''),
                'mapping' => [],
                'options' => $options,
            ];
        }
        return $out;
    }

    /**
     * The page's cards in the order player5 renders them: key-takeaways dropped, decision-point last.
     *
     * @param array $s
     * @return array
     */
    protected static function render_cards(array $s): array {
        $cards = array_values(array_filter((array)($s['cards'] ?? []), function ($c) {
            return is_array($c) && ($c['cardType'] ?? '') !== 'key-takeaways';
        }));
        $dp = array_values(array_filter($cards, function ($c) {
            return ($c['cardType'] ?? '') === 'decision-point';
        }));
        $rest = array_values(array_filter($cards, function ($c) {
            return ($c['cardType'] ?? '') !== 'decision-point';
        }));
        return array_merge($rest, $dp);
    }

    /**
     * player5.js _flipBack(): the first sentence, plus following ones while the whole stays at or under 24 words.
     *
     * @param mixed $text
     * @return string
     */
    protected static function flip_back($text): string {
        $t = trim(is_string($text) ? $text : '');
        if ($t === '') {
            return '';
        }
        if (!preg_match_all('/[^.!?]+[.!?]+["\'\x{2019}\x{201D})]*\s*/u', $t, $m) || empty($m[0])) {
            return $t;
        }
        $count = function (string $s): int {
            return count(array_filter(preg_split('/\s+/u', trim($s))));
        };
        $first = trim($m[0][0]);
        if ($count($first) > 45) {
            return $t;
        }
        $out = $first;
        for ($i = 1; $i < count($m[0]); $i++) {
            $next = trim($m[0][$i]);
            if ($next === '') {
                continue;
            }
            if ($count($out) + $count($next) > 24) {
                break;
            }
            $out .= ' ' . $next;
        }
        return $out;
    }

    /**
     * A plain string field, or ''.
     *
     * @param mixed $v
     * @return string
     */
    protected static function str($v): string {
        return is_string($v) ? trim($v) : '';
    }

    /**
     * The Flip & Learn cards, as player5.js harvests them.
     *
     * @param array $s
     * @return array List of ['front', 'back'].
     */
    public static function flip_items(array $s): array {
        $out = [];
        $push = function ($front, $back) use (&$out) {
            if ($front !== '' && $back !== '') {
                $out[] = ['front' => $front, 'back' => $back];
            }
        };
        foreach (self::render_cards($s) as $c) {
            $type = (string)($c['cardType'] ?? '');
            if ($type === 'concept-explainer' && !empty($c['conceptInsights'])) {
                foreach ((array)$c['conceptInsights'] as $ins) {
                    $ins = (array)$ins;
                    $back = self::flip_back($ins['text'] ?? ($ins['content'] ?? ($ins['description'] ?? '')));
                    $push((string)($ins['title'] ?? ''), $back);
                }
            }
            if ($type === 'mental-model' && !empty($c['steps'])) {
                foreach ((array)$c['steps'] as $st) {
                    $st = (array)$st;
                    $back = self::flip_back($st['detail'] ?? ($st['text'] ?? ($st['description'] ?? '')));
                    $push((string)($st['step'] ?? ($st['title'] ?? '')), $back);
                }
            }
            if ($type === 'mistakes' && !empty($c['items'])) {
                foreach ((array)$c['items'] as $mi) {
                    $mi = (array)$mi;
                    $back = self::flip_back($mi['consequence'] ?? ($mi['text'] ?? ($mi['description'] ?? '')));
                    $push((string)($mi['mistake'] ?? ($mi['title'] ?? '')), $back);
                }
            }
            if (!empty($c['keyTerms']) && preg_match('/^(key-concepts|foundations|subtopic|concept-anchor)$/', $type)) {
                foreach ((array)$c['keyTerms'] as $kt) {
                    if (is_string($kt)) {
                        continue;
                    }
                    $kt = (array)$kt;
                    $push((string)($kt['term'] ?? ($kt['title'] ?? '')), (string)($kt['definition'] ?? ($kt['text'] ?? '')));
                }
            }
            if ($type === 'ethics-considerations' && !empty($c['considerations'])) {
                foreach ((array)$c['considerations'] as $ec) {
                    if (!is_array($ec)) {
                        continue;
                    }
                    $front = self::str($ec['dimension'] ?? null)
                        ?: (self::str($ec['title'] ?? null) ?: self::str($ec['term'] ?? null));
                    $body = self::str($ec['description'] ?? null) ?: self::str($ec['text'] ?? null);
                    $push($front, $body !== '' ? self::flip_back($body) : '');
                }
            }
            if ($type === 'theoretical-framework' && !empty($c['frameworks'])) {
                foreach ((array)$c['frameworks'] as $fw) {
                    if (!is_array($fw)) {
                        continue;
                    }
                    $front = self::str($fw['name'] ?? null) ?: self::str($fw['title'] ?? null);
                    $body = self::str($fw['principle'] ?? null) ?: self::str($fw['text'] ?? null);
                    $push($front, $body !== '' ? self::flip_back($body) : '');
                }
            }
        }
        return array_slice($out, 0, self::MAX_FLIP);
    }

    /**
     * The Category Sort items, as player5.js harvests, shuffles and caps them.
     *
     * @param array $s
     * @return array List of ['text', 'category' => 'good'|'bad'].
     */
    public static function sort_items(array $s): array {
        $items = [];
        foreach (self::render_cards($s) as $c) {
            $type = (string)($c['cardType'] ?? '');
            if (!in_array($type, ['competency-summary', 'key-takeaways', 'boundaries', 'decision-point'], true)) {
                continue;
            }
            foreach ((array)($c['goodItems'] ?? []) as $gi) {
                $g = is_string($gi) ? [] : (array)$gi;
                $t = is_string($gi) ? $gi : (string)($g['text'] ?? ($g['behaviour'] ?? ($g['criterion'] ?? '')));
                if ($t !== '') {
                    $items[] = ['text' => $t, 'category' => 'good'];
                }
            }
            foreach ((array)($c['badItems'] ?? []) as $bi) {
                $t = is_string($bi) ? $bi : (string)(((array)$bi)['text'] ?? '');
                if ($t !== '') {
                    $items[] = ['text' => $t, 'category' => 'bad'];
                }
            }
        }
        // The seeded shuffle: the seed is the sum of the section id's character codes (UTF-16, as in JS).
        $seed = 0;
        $sid = (string)($s['id'] ?? '');
        foreach (self::utf16_units($sid) as $u) {
            $seed += $u;
        }
        if (count($items) > 1) {
            for ($j = count($items) - 1; $j > 0; $j--) {
                $seed = ($seed * 9301 + 49297) % 233280;
                $k = $seed % ($j + 1);
                [$items[$j], $items[$k]] = [$items[$k], $items[$j]];
            }
        }
        if (count($items) > self::MAX_SORT) {
            $good = array_values(array_filter($items, function ($i) {
                return $i['category'] === 'good';
            }));
            $bad = array_values(array_filter($items, function ($i) {
                return $i['category'] !== 'good';
            }));
            $half = intdiv(self::MAX_SORT, 2);
            $keepgood = array_slice($good, 0, min($half, count($good)));
            $keepbad = array_slice($bad, 0, self::MAX_SORT - count($keepgood));
            if (count($keepgood) + count($keepbad) < self::MAX_SORT) {
                $keepgood = array_slice($good, 0, self::MAX_SORT - count($keepbad));
            }
            $items = array_merge($keepgood, $keepbad);
            for ($j = count($items) - 1; $j > 0; $j--) {
                $seed = ($seed * 9301 + 49297) % 233280;
                $k = $seed % ($j + 1);
                [$items[$j], $items[$k]] = [$items[$k], $items[$j]];
            }
        }
        return $items;
    }

    /**
     * A string's UTF-16 code units, which is what JavaScript's charCodeAt() walks.
     *
     * @param string $s
     * @return int[]
     */
    protected static function utf16_units(string $s): array {
        $bytes = \core_text::convert($s, 'utf-8', 'utf-16be');
        $out = [];
        for ($i = 0; $i + 1 < strlen($bytes); $i += 2) {
            $out[] = (ord($bytes[$i]) << 8) | ord($bytes[$i + 1]);
        }
        return $out;
    }

    /**
     * The Flip cards question for a page.
     *
     * @param array $flip
     * @param array $s
     * @return array
     */
    protected static function flip_question(array $flip, array $s): array {
        $cards = [];
        foreach ($flip as $i => $f) {
            $cards[] = ['id' => 'f' . ($i + 1), 'front' => $f['front'], 'back' => $f['back']];
        }
        return [
            'type' => 'flip_cards',
            'prompt' => get_string('cclabel_flipAndLearn', 'mod_contentcreator'),
            'hint' => '', 'feedbackCorrect' => '', 'feedbackIncorrect' => '', 'mapping' => [],
            'cards' => $cards,
        ];
    }

    /**
     * 16.4.0: give converted Category Sort questions their good / bad tone (green tick, red cross), as the old
     * activity drew them. For courses converted before the tone was stored. Only questions the conversion made.
     *
     * @return int How many questions were changed.
     */
    public static function add_sort_tones(): int {
        global $DB;
        $n = 0;
        $rs = $DB->get_recordset('contentcreator', null, 'id', 'id, course, manifestjson, kcconfig');
        foreach ($rs as $cc) {
            $manifest = store::manifest($cc);
            foreach ((array)($manifest['activitySettings']['legacyMap'] ?? []) as $entry) {
                $id = (int)($entry['sort'] ?? 0);
                $where = ['id' => $id, 'contentcreatorid' => $cc->id];
                $row = $id ? $DB->get_record('contentcreator_kcq', $where, 'id, questionjson') : null;
                $q = $row ? json_decode((string)$row->questionjson, true) : null;
                if (!is_array($q) || count((array)($q['categories'] ?? [])) !== 2 || !empty($q['categories'][0]['tone'])) {
                    continue;
                }
                $q['categories'][0]['tone'] = 'good';
                $q['categories'][1]['tone'] = 'bad';
                $DB->set_field('contentcreator_kcq', 'questionjson', json_encode($q), ['id' => $row->id]);
                $n++;
            }
        }
        $rs->close();
        return $n;
    }

    /**
     * The Flip & Learn or Category Sort question for one page, harvested exactly as the conversion does. Used by
     * printjunk to rebuild a converted question from a cleaned page.
     *
     * @param string $type 'flip_cards' or 'category_sort'
     * @param array $s The page (section).
     * @return array|null The question, or null when the page has too few cards or items.
     */
    public static function harvest_question(string $type, array $s): ?array {
        if ($type === 'flip_cards') {
            $flip = self::flip_items($s);
            return count($flip) >= 2 ? self::flip_question($flip, $s) : null;
        }
        $sort = self::sort_items($s);
        return count($sort) >= 4 ? self::sort_question($sort, $s) : null;
    }

    /**
     * 16.4.0 (Jamie, 25 Dec 2026): converted Flip cards and Category sort questions are headed by the activity name
     * alone. The first conversion added the page title ("Flip & Learn: 1.2 Obtain ...") and it read as a huge heading.
     * Rewrites only converted questions whose text still has that prefix.
     *
     * @return int how many questions were changed
     */
    public static function shorten_old_prompts(): int {
        global $DB;
        $old = [
            'flip_cards' => [get_string('cclabel_flipAndLearn', 'mod_contentcreator') . ': ', 'cclabel_flipAndLearn'],
            'category_sort' => [get_string('cclabel_categorySort', 'mod_contentcreator') . ': ', 'cclabel_categorySort'],
        ];
        $n = 0;
        foreach ($old as $type => [$prefix, $key]) {
            $rows = $DB->get_records('contentcreator_kcq', ['qtype' => $type], '', 'id, questionjson');
            foreach ($rows as $row) {
                $q = json_decode((string)$row->questionjson, true);
                if (!is_array($q) || strpos((string)($q['prompt'] ?? ''), $prefix) !== 0) {
                    continue;
                }
                $q['prompt'] = get_string($key, 'mod_contentcreator');
                $DB->set_field('contentcreator_kcq', 'questionjson', json_encode($q), ['id' => $row->id]);
                $n++;
            }
        }
        return $n;
    }

    /**
     * The Category Sort question for a page, with the page's own pair of headings.
     *
     * @param array $sort
     * @param array $s
     * @return array
     */
    protected static function sort_question(array $sort, array $s): array {
        $keys = [
            'dos-donts' => ['dos_donts_pos', 'dos_donts_neg'], 'safe-unsafe' => ['safe_pos', 'safe_neg'],
            'great-poor-service' => ['service_pos', 'service_neg'], 'compliant-noncompliant' => ['compliant_pos', 'compliant_neg'],
            'above-below-line' => ['aboveTheLine', 'belowTheLine'],
            'professional-unprofessional' => ['professional_pos', 'professional_neg'],
            'effective-ineffective' => ['effective_pos', 'effective_neg'], 'best-avoid' => ['best_pos', 'best_neg'],
            'correct-incorrect' => ['correct_pos', 'correct_neg'], 'tick-cross' => ['correct_pos', 'correct_neg'],
            'acceptable-unacceptable' => ['acceptable_pos', 'acceptable_neg'],
        ];
        $ct = (string)($s['contrastType'] ?? ($s['contrastPairType'] ?? ''));
        $pair = $keys[$ct] ?? $keys['dos-donts'];
        $items = [];
        foreach ($sort as $i => $it) {
            $items[] = ['id' => 'i' . ($i + 1), 'text' => $it['text'], 'categoryId' => $it['category'] === 'good' ? 'c1' : 'c2'];
        }
        return [
            'type' => 'category_sort',
            'prompt' => get_string('cclabel_categorySort', 'mod_contentcreator'),
            'hint' => '', 'feedbackCorrect' => '', 'feedbackIncorrect' => '', 'mapping' => [],
            'categories' => [
                ['id' => 'c1', 'name' => get_string('cclabel_' . $pair[0], 'mod_contentcreator'), 'tone' => 'good'],
                ['id' => 'c2', 'name' => get_string('cclabel_' . $pair[1], 'mod_contentcreator'), 'tone' => 'bad'],
            ],
            'items' => $items,
        ];
    }

    /**
     * Store one converted question, approved (it was already live in the course).
     *
     * @param \stdClass $cc
     * @param array $q
     * @param string $topicid
     * @param string $pc
     * @param int $order
     * @return int The new question id, or 0 when the question could not be kept.
     */
    protected static function insert(\stdClass $cc, array $q, string $topicid, string $pc, int $order): int {
        global $DB;
        if ($pc !== '') {
            $q['mapping'] = [$pc];
        }
        $clean = question::repair($q);
        if (!$clean) {
            return 0;
        }
        $now = time();
        return (int)$DB->insert_record('contentcreator_kcq', (object)[
            'contentcreatorid' => $cc->id,
            'topicid' => \core_text::substr($topicid, 0, 255),
            'pccodes' => $pc,
            'qtype' => $clean['type'],
            'questionjson' => json_encode($clean),
            'sortorder' => $order,
            'approved' => 1,
            'timecreated' => $now,
            'timemodified' => $now,
        ]);
    }

    /**
     * Carry every learner's challenge results over to the new questions.
     *
     * @param \stdClass $cc
     * @param int $cmid
     * @param array $map Section id => ['quiz' => [index => qid], 'flip' => qid, 'sort' => qid].
     * @return int Attempts written.
     */
    protected static function carry_results(\stdClass $cc, int $cmid, array $map): int {
        global $DB;
        $written = 0;
        $passed = [];
        foreach ($DB->get_records('contentcreator_progress', ['cmid' => $cmid], '', 'id, userid, progress') as $p) {
            $prog = json_decode((string)$p->progress, true);
            foreach ((array)($prog['sections'] ?? []) as $key => $state) {
                if (!empty($state['challengeComplete'])) {
                    $sid = preg_replace('/_(learning|activity)$/', '', (string)$key);
                    $passed[(int)$p->userid][$sid] = true;
                }
            }
        }
        $answers = [];
        $fields = 'id, userid, sectionkey, answermask, timemodified';
        foreach ($DB->get_records('contentcreator_evidence', ['cmid' => $cmid], '', $fields) as $e) {
            $mask = json_decode((string)$e->answermask, true);
            if (is_array($mask)) {
                $sid = preg_replace('/_(learning|activity)$/', '', (string)$e->sectionkey);
                $answers[(int)$e->userid][$sid] = ['mask' => $mask, 'time' => (int)$e->timemodified];
            }
        }
        $users = array_unique(array_merge(array_keys($passed), array_keys($answers)));
        $now = time();
        $add = function (int $qid, int $userid, float $fraction, array $response, int $time) use ($DB, $cc, &$written) {
            if (!$qid || $DB->record_exists('contentcreator_kcattempt', ['questionid' => $qid, 'userid' => $userid])) {
                return;
            }
            $DB->insert_record('contentcreator_kcattempt', (object)[
                'contentcreatorid' => $cc->id, 'questionid' => $qid, 'userid' => $userid, 'attempt' => 1,
                'fraction' => $fraction, 'response' => json_encode($response), 'timecreated' => $time,
            ]);
            $written++;
        };
        foreach ($users as $userid) {
            foreach ($map as $sid => $entry) {
                $ok = !empty($passed[$userid][$sid]);
                $ans = $answers[$userid][$sid] ?? null;
                $time = $ans ? ($ans['time'] ?: $now) : $now;
                foreach ($entry['quiz'] as $qi => $qid) {
                    if ($ans && array_key_exists((string)$qi, $ans['mask'])) {
                        // The learner's own recorded answer to this question, exactly.
                        $frac = (int)$ans['mask'][(string)$qi] === 1 ? 1.0 : 0.0;
                        $add((int)$qid, $userid, $frac, [self::CARRIED => 'quiz'], $time);
                    } else if ($ok) {
                        // Passed the challenge, but this answer predates server records.
                        $add((int)$qid, $userid, 1.0, [self::CARRIED => 'passed'], $time);
                    }
                }
                if ($ok) {
                    $add((int)$entry['flip'], $userid, 1.0, [self::CARRIED => 'passed'], $time);
                    $add((int)$entry['sort'], $userid, 1.0, [self::CARRIED => 'passed'], $time);
                }
            }
        }
        return $written;
    }
}
