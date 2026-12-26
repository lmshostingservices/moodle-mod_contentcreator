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
 * Automatic quality gates for knowledge check questions.
 *
 * Every question, written by the AI or by a teacher, runs through these rules when it is saved.
 * A "block" issue means the question is not fit to show learners: it is saved unapproved and
 * flagged "Needs your review". A "warn" issue is shown to the teacher but does not stop approval.
 *
 * @package    mod_contentcreator
 * @copyright  2026 LMS-Labs
 * @license    http://www.gnu.org/copyleft/gpl.html GNU GPL v3 or later
 */
class quality {
    /** @var string An issue that keeps a question from learners until a teacher fixes or approves it. */
    const BLOCK = 'block';

    /** @var string An issue the teacher is told about. */
    const WARN = 'warn';

    /**
     * Lower-case a text and strip it down to words, for comparing.
     *
     * @param string $s
     * @return string
     */
    protected static function plain(string $s): string {
        $s = \core_text::strtolower($s);
        return trim(preg_replace('/\s+/u', ' ', preg_replace('/[^\p{L}\p{N}]+/u', ' ', $s)));
    }

    /**
     * Whether a short answer is given away by the question's own wording.
     *
     * @param string $answer
     * @param string $prompt
     * @return bool
     */
    protected static function leaked(string $answer, string $prompt): bool {
        $a = self::plain($answer);
        return \core_text::strlen($a) >= 6 && str_contains(' ' . self::plain($prompt) . ' ', ' ' . $a . ' ');
    }

    /**
     * Run every gate over a repaired question.
     *
     * @param array $q A question as question::repair() returns it.
     * @return array List of ['code' => string, 'level' => block|warn].
     */
    public static function check(array $q): array {
        $out = [];
        $add = function (string $code, string $level = self::BLOCK) use (&$out) {
            $out[$code] = ['code' => $code, 'level' => $level];
        };
        $type = $q['type'] ?? '';
        $prompt = (string)($q['prompt'] ?? '');
        if (\core_text::strlen($prompt) > 400) {
            $add('promptlong', self::WARN);
        }
        // Types that need a real picture cannot be trusted to the AI's own drawing.
        if (in_array($type, ['hotspot', 'label_diagram'], true)) {
            $add('needspicture');
        }
        if ($type === 'image_cards') {
            foreach ($q['options'] as $o) {
                if ($o['image'] === '') {
                    $add('needspicture');
                }
            }
        }
        // 16.4.49: flip cards have no wrong answer, so there is nothing to give feedback on.
        $needfeedback = !in_array($type, ['scenario', 'flip_cards'], true);
        $fbright = trim((string)($q['feedbackCorrect'] ?? ''));
        $fbwrong = trim((string)($q['feedbackIncorrect'] ?? ''));
        // 16.4.49: a reason on every option is the feedback learners see (the player shows the chosen option's
        // reason), so a question written that way is not missing feedback.
        $opts = is_array($q['options'] ?? null) ? $q['options'] : [];
        $everyreason = count($opts) > 1 && count(array_filter($opts, function ($o) {
            return trim((string)($o['reason'] ?? '')) !== '';
        })) === count($opts);
        if ($needfeedback && !$everyreason && ($fbright === '' || $fbwrong === '')) {
            $add('nofeedback');
        }
        if (in_array($type, ['single', 'multiple', 'odd_one_out', 'spot_mistake', 'image_cards'], true)) {
            $texts = [];
            $longest = 0;
            foreach ($q['options'] as $o) {
                $t = $type === 'image_cards' ? $o['caption'] : $o['text'];
                $p = self::plain($t);
                if ($p === '') {
                    $add('emptyoption');
                }
                if (isset($texts[$p])) {
                    $add('dupoptions');
                }
                $texts[$p] = true;
                if (preg_match('/\b(all|none) of the above\b|\bboth (a|b|1|2)\b|\ball of these\b/i', $t)) {
                    $add('allabove');
                }
                if (str_word_count($t) > 16) {
                    $add('optionlong', self::WARN);
                }
                $longest = max($longest, \core_text::strlen($t));
            }
            if ($type === 'single') {
                foreach ($q['options'] as $o) {
                    if ($o['correct'] && self::leaked($o['text'], $prompt)) {
                        $add('answerinprompt');
                    }
                }
                $right = array_values(array_filter($q['options'], function ($o) {
                    return $o['correct'];
                }));
                if ($right && count($q['options']) >= 3) {
                    $len = \core_text::strlen($right[0]['text']);
                    $others = array_map(function ($o) {
                        return \core_text::strlen($o['text']);
                    }, array_filter($q['options'], function ($o) {
                        return !$o['correct'];
                    }));
                    if ($others && $len > 40 && $len >= 1.8 * max($others)) {
                        $add('longestgiveaway', self::WARN);
                    }
                }
            }
            if ($type === 'multiple') {
                $right = count(array_filter($q['options'], function ($o) {
                    return $o['correct'];
                }));
                if ($right < 2 || $right >= count($q['options'])) {
                    $add('multiplecount');
                }
                if (count($q['options']) < 4) {
                    $add('fewoptions', self::WARN);
                }
            }
            if ($type === 'odd_one_out' && ($q['shared'] ?? '') === '') {
                $add('noshared', self::WARN);
            }
            if ($type === 'spot_mistake') {
                if (($q['fix'] ?? '') === '') {
                    $add('nofix', self::WARN);
                }
                if (count($q['options']) < 4) {
                    $add('fewsteps', self::WARN);
                }
            }
            if (in_array($type, ['single', 'multiple'], true)) {
                $reasons = array_filter(array_column($q['options'], 'reason'));
                if (count($reasons) < count($q['options'])) {
                    $add('noreasons', self::WARN);
                }
            }
        }
        switch ($type) {
            case 'true_false':
                if (self::plain($q['statement']) === '' || preg_match('/\b(always|never|all|none|only)\b/i', $q['statement'])) {
                    $add('absolute', self::WARN);
                }
                break;
            case 'multi_true_false':
                $vals = array_unique(array_column($q['statements'], 'answer'));
                if (count($vals) < 2) {
                    $add('samesidestatements', self::WARN);
                }
                break;
            case 'matching':
                $lefts = array_map([self::class, 'plain'], array_column($q['pairs'], 'left'));
                if (count(array_unique($lefts)) < count($lefts) || in_array('', $lefts, true)) {
                    $add('dupoptions');
                }
                break;
            case 'category_sort':
                $used = array_count_values(array_column($q['items'], 'categoryId'));
                foreach ($q['categories'] as $c) {
                    if (empty($used[$c['id']])) {
                        $add('emptycategory');
                    }
                }
                break;
            case 'ordering':
                $steps = array_map([self::class, 'plain'], array_column($q['steps'], 'text'));
                if (count(array_unique($steps)) < count($steps)) {
                    $add('dupoptions');
                }
                foreach ($q['steps'] as $s) {
                    if (preg_match('/^\s*(step\s*)?\d+[\).:]/i', $s['text'])) {
                        $add('numberedsteps');
                    }
                }
                break;
            case 'select_words':
                // 16.4.45 (Jamie, 26 Dec 2026, "I don't even understand this activity type"): the sentence is already
                // whole, so a prompt that asks to complete or fill it in cannot be answered. The prompt must name what
                // to pick ("Select the three checks ...") and should say how many.
                if (preg_match('/\b(complete|completes|completing|fill|missing|blank)\b/i', $prompt)) {
                    $add('selectvague');
                }
                $n = count(array_filter(question::tokens($q['passage']), function ($t) {
                    return $t['correct'];
                }));
                $words = ['', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight'];
                if ($n > 0 && !preg_match('/\b(' . $n . '|' . ($words[$n] ?? $n) . ')\b/i', $prompt)) {
                    $add('selectcount', self::WARN);
                }
                break;
            case 'swipe':
                $sides = array_unique(array_column($q['cards'], 'side'));
                if (count($sides) < 2) {
                    $add('oneside');
                }
                break;
            case 'flip_cards':
                $fronts = array_map([self::class, 'plain'], array_column($q['cards'], 'front'));
                if (count(array_unique($fronts)) < count($fronts)) {
                    $add('dupoptions');
                }
                break;
            case 'drag_words':
                if (empty($q['distractors'])) {
                    $add('nodistractors', self::WARN);
                }
                break;
            case 'dropdown_gaps':
                // 16.4.48: a gap whose list holds only the answer gives it away.
                foreach ($q['gaps'] as $g) {
                    if (empty($g['distractors'])) {
                        $add('dropnochoice');
                        break;
                    }
                }
                break;
            case 'slider':
                $range = $q['max'] - $q['min'];
                if ($range > 0 && $q['tolerance'] > 0.25 * $range) {
                    $add('slidertolerance');
                }
                break;
            case 'scenario':
                foreach ($q['options'] as $o) {
                    if ($o['outcome'] === '') {
                        $add('nooutcome');
                    }
                }
                if (count($q['options']) < 3) {
                    $add('fewoptions', self::WARN);
                }
                break;
            case 'risk_matrix':
                if ($q['hazard'] === '' || ($q['risk'] ?? '') === '') {
                    $add('norisk');
                }
                $band = question::risk_band($q['likelihood'], $q['consequence']);
                $said = [];
                foreach (['feedbackCorrect', 'feedbackIncorrect'] as $f) {
                    if (preg_match_all('/\b(low|medium|high|extreme)\b[\s-]+(?:level\s+)?risk/i', (string)$q[$f], $m)) {
                        $said = array_merge($said, array_map('strtolower', $m[1]));
                    }
                }
                if (array_diff($said, [$band])) {
                    $add('ratingmismatch');
                }
                break;
        }
        return array_values($out);
    }

    /**
     * Whether any issue stops a question from reaching learners.
     *
     * @param array $issues Result of check().
     * @return bool
     */
    public static function blocks(array $issues): bool {
        foreach ($issues as $i) {
            if ($i['level'] === self::BLOCK) {
                return true;
            }
        }
        return false;
    }
}
