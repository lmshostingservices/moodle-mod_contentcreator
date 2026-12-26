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
 * Knowledge check questions: the 20 question types shared with scormquiz.app.
 *
 * One class holds the whole model so the rules cannot drift apart: what a valid question is
 * (repair), what a learner is allowed to see before answering (for_learner), and how an answer
 * is marked (score). Marking happens here, on the server, and only here. The browser never
 * receives an answer key until the learner has submitted, so the first-try score the class
 * insights report shows is the learner's own work.
 *
 * @package    mod_contentcreator
 * @copyright  2026 LMS-Labs
 * @license    http://www.gnu.org/copyleft/gpl.html GNU GPL v3 or later
 */
class question {
    /** @var string[] The 21 question types, in the order teachers see them (flip_cards added in 16.4.0). */
    const TYPES = [
        'single', 'multiple', 'image_cards', 'true_false', 'multi_true_false', 'odd_one_out',
        'matching', 'category_sort', 'ordering', 'swipe', 'flip_cards',
        'fill_gap', 'drag_words', 'select_words', 'dropdown_gaps',
        'hotspot', 'label_diagram', 'slider',
        'risk_matrix', 'scenario', 'spot_mistake',
    ];

    /** @var string[] Types recommended when a teacher has not chosen. */
    const RECOMMENDED = [
        'single', 'multiple', 'true_false', 'matching', 'category_sort', 'ordering',
        'drag_words', 'swipe', 'scenario', 'spot_mistake', 'select_words',
    ];

    /** @var int Longest text kept in any one field. */
    const MAXTEXT = 1200;

    /**
     * Clean a text field: plain text only, trimmed and capped.
     *
     * @param mixed $value
     * @param int $max
     * @return string
     */
    protected static function text($value, int $max = self::MAXTEXT): string {
        $s = is_scalar($value) ? (string)$value : '';
        $s = trim(preg_replace('/\s+/u', ' ', strip_tags($s)));
        return \core_text::substr($s, 0, $max);
    }

    /**
     * Give every item a unique, safe id.
     *
     * @param array $items
     * @param string $prefix
     * @return array
     */
    protected static function ids(array $items, string $prefix): array {
        $seen = [];
        $out = [];
        $n = 0;
        foreach ($items as $item) {
            if (!is_array($item)) {
                continue;
            }
            $n++;
            $id = preg_replace('/[^a-zA-Z0-9_-]/', '', (string)($item['id'] ?? ''));
            if ($id === '') {
                $id = $prefix . $n;
            }
            while (isset($seen[$id])) {
                $id .= '_' . $n;
            }
            $seen[$id] = true;
            $item['id'] = $id;
            $out[] = $item;
        }
        return $out;
    }

    /**
     * Strip anything executable or external from a generated SVG diagram.
     *
     * Diagrams are drawn by the AI, so they are treated as hostile: no script, no event
     * handlers, no links, no external references, no embedded documents, no text.
     *
     * @param string $svg
     * @return string Empty when nothing usable is left.
     */
    public static function clean_svg(string $svg): string {
        $start = strpos($svg, '<svg');
        $end = strrpos($svg, '</svg>');
        if ($start === false || $end === false) {
            return '';
        }
        $s = substr($svg, $start, $end - $start + 6);
        $bad = 'script|foreignObject|iframe|object|embed|image|use|a|style|animate\w*|set|metadata|title|desc';
        $s = preg_replace('/<\s*(' . $bad . ')\b[\s\S]*?(<\/\s*\1\s*>|\/>)/i', '', $s);
        $s = preg_replace('/<\s*\/?\s*(' . $bad . ')\b[^>]*>/i', '', $s);
        $s = preg_replace('/\son\w+\s*=\s*("[^"]*"|\'[^\']*\'|[^\s>]+)/i', '', $s);
        $s = preg_replace('/\s(xlink:)?href\s*=\s*("[^"]*"|\'[^\']*\'|[^\s>]+)/i', '', $s);
        $s = preg_replace('/url\(\s*[\'"]?\s*(?!#)[^)]*\)/i', 'none', $s);
        $s = preg_replace('/<text\b[\s\S]*?<\/text>/i', '', $s);
        $s = preg_replace('/<!--[\s\S]*?-->|<!\[CDATA\[[\s\S]*?\]\]>|<!DOCTYPE[^>]*>|<\?[\s\S]*?\?>/i', '', $s);
        if (!preg_match('/viewBox=/i', $s)) {
            $s = preg_replace('/<svg/', '<svg viewBox="0 0 400 300"', $s, 1);
        }
        return strlen($s) > 60000 ? '' : $s;
    }

    /**
     * Number of [[n]] gap markers in a passage.
     *
     * @param string $passage
     * @return int
     */
    protected static function gaps(string $passage): int {
        return preg_match_all('/\[\[\d+\]\]/', $passage);
    }

    /**
     * Fix what can be fixed, and reject a question that cannot be marked reliably.
     *
     * @param array $q A question as the generator or a teacher wrote it.
     * @return array|null The repaired question, or null when it is unusable.
     */
    public static function repair(array $q): ?array {
        $type = (string)($q['type'] ?? '');
        if (!in_array($type, self::TYPES, true)) {
            return null;
        }
        $c = [
            'type' => $type,
            'prompt' => self::text($q['prompt'] ?? ''),
            'hint' => self::text($q['hint'] ?? '', 400),
            'feedbackCorrect' => self::text($q['feedbackCorrect'] ?? '', 600),
            'feedbackIncorrect' => self::text($q['feedbackIncorrect'] ?? '', 600),
            'mapping' => array_values(array_filter(array_map(function ($m) {
                return self::text($m, 40);
            }, is_array($q['mapping'] ?? null) ? $q['mapping'] : []))),
        ];
        if ($c['prompt'] === '') {
            return null;
        }
        $opt = function ($o) {
            // The reason says why this option is right or wrong; shown after the answer (v16.0.5).
            return ['id' => $o['id'], 'text' => self::text($o['text'] ?? ''), 'correct' => !empty($o['correct']),
                'reason' => self::text($o['reason'] ?? '', 300)];
        };
        switch ($type) {
            case 'single':
            case 'odd_one_out':
            case 'spot_mistake':
                $c['options'] = array_map($opt, self::ids((array)($q['options'] ?? []), 'o'));
                $right = count(array_filter($c['options'], function ($o) {
                    return $o['correct'];
                }));
                // What the other options share (odd one out) and the corrected step (spot the mistake).
                $c['shared'] = self::text($q['shared'] ?? '', 300);
                $c['fix'] = self::text($q['fix'] ?? '', 300);
                return ($right === 1 && count($c['options']) >= 2) ? $c : null;
            case 'multiple':
                $c['options'] = array_map($opt, self::ids((array)($q['options'] ?? []), 'o'));
                $right = count(array_filter($c['options'], function ($o) {
                    return $o['correct'];
                }));
                return ($right >= 1 && count($c['options']) >= 3) ? $c : null;
            case 'image_cards':
                $c['options'] = array_slice(array_map(function ($o) {
                    return ['id' => $o['id'], 'caption' => self::text($o['caption'] ?? ($o['text'] ?? ''), 160),
                        'alt' => self::text($o['alt'] ?? '', 200), 'image' => self::text($o['image'] ?? '', 500),
                        'correct' => !empty($o['correct']), 'reason' => self::text($o['reason'] ?? '', 300)];
                }, self::ids((array)($q['options'] ?? []), 'o')), 0, 4);
                $right = count(array_filter($c['options'], function ($o) {
                    return $o['correct'];
                }));
                return (count($c['options']) >= 2 && $right === 1) ? $c : null;
            case 'true_false':
                $c['statement'] = self::text($q['statement'] ?? $c['prompt']);
                $c['answer'] = !empty($q['answer']) && $q['answer'] !== 'false';
                return $c;
            case 'multi_true_false':
                $c['statements'] = array_map(function ($s) {
                    return ['id' => $s['id'], 'text' => self::text($s['text'] ?? ''),
                        'answer' => !empty($s['answer']) && $s['answer'] !== 'false'];
                }, self::ids((array)($q['statements'] ?? []), 's'));
                return count($c['statements']) >= 2 ? $c : null;
            case 'matching':
                $c['pairs'] = array_map(function ($p) {
                    return ['id' => $p['id'], 'left' => self::text($p['left'] ?? '', 300),
                        'right' => self::text($p['right'] ?? '', 300)];
                }, self::ids((array)($q['pairs'] ?? []), 'p'));
                $rights = array_unique(array_map(function ($p) {
                    return \core_text::strtolower($p['right']);
                }, $c['pairs']));
                return (count($c['pairs']) >= 2 && count($rights) === count($c['pairs'])) ? $c : null;
            case 'category_sort':
                $c['categories'] = array_map(function ($x) {
                    $cat = ['id' => $x['id'], 'name' => self::text($x['name'] ?? '', 120)];
                    // 16.4.0: a group converted from the old Do's / Don'ts activity keeps its tone, so it is drawn with
                    // the same green tick or red cross the old activity had. Other sorts have no tone.
                    if (in_array($x['tone'] ?? '', ['good', 'bad'], true)) {
                        $cat['tone'] = $x['tone'];
                    }
                    return $cat;
                }, self::ids((array)($q['categories'] ?? []), 'c'));
                $catids = array_column($c['categories'], 'id');
                $c['items'] = array_values(array_filter(array_map(function ($i) {
                    return ['id' => $i['id'], 'text' => self::text($i['text'] ?? '', 300),
                        'categoryId' => (string)($i['categoryId'] ?? '')];
                }, self::ids((array)($q['items'] ?? []), 'i')), function ($i) use ($catids) {
                    return in_array($i['categoryId'], $catids, true);
                }));
                return (count($c['categories']) >= 2 && count($c['items']) >= 2) ? $c : null;
            case 'ordering':
                $c['steps'] = array_map(function ($s) {
                    return ['id' => $s['id'], 'text' => self::text($s['text'] ?? '', 300)];
                }, self::ids((array)($q['steps'] ?? []), 's'));
                return count($c['steps']) >= 3 ? $c : null;
            case 'fill_gap':
            case 'drag_words':
            case 'dropdown_gaps':
                $c['passage'] = self::text($q['passage'] ?? '', 2000);
                $c['gaps'] = array_values(array_map(function ($g) use ($type) {
                    $out = ['answer' => self::text($g['answer'] ?? '', 120)];
                    if ($type === 'fill_gap') {
                        $out['alternatives'] = array_values(array_filter(array_map(function ($a) {
                            return self::text($a, 120);
                        }, (array)($g['alternatives'] ?? []))));
                    }
                    if ($type === 'dropdown_gaps') {
                        // 16.4.48: a choice that repeats the answer, or another choice, is dropped.
                        $seen = [self::norm($out['answer'])];
                        $out['distractors'] = [];
                        foreach ((array)($g['distractors'] ?? []) as $a) {
                            $a = self::text($a, 120);
                            if ($a !== '' && !in_array(self::norm($a), $seen, true)) {
                                $seen[] = self::norm($a);
                                $out['distractors'][] = $a;
                            }
                        }
                    }
                    return $out;
                }, array_filter((array)($q['gaps'] ?? []), 'is_array')));
                if ($type === 'drag_words') {
                    // 16.4.48: a distractor that is also an answer would be a second right word: dropped.
                    $answers = array_map(function ($g) {
                        return self::norm($g['answer']);
                    }, $c['gaps']);
                    $c['distractors'] = array_values(array_filter(array_map(function ($a) {
                        return self::text($a, 120);
                    }, (array)($q['distractors'] ?? [])), function ($a) use ($answers) {
                        return $a !== '' && !in_array(self::norm($a), $answers, true);
                    }));
                }
                $n = self::gaps($c['passage']);
                return ($n > 0 && $n === count($c['gaps'])) ? $c : null;
            case 'select_words':
                $c['passage'] = self::text($q['passage'] ?? '', 2000);
                return preg_match('/\*\*(.+?)\*\*/', $c['passage']) ? $c : null;
            case 'hotspot':
            case 'label_diagram':
                $d = (array)($q['diagram'] ?? []);
                $svg = self::clean_svg((string)($d['svg'] ?? ''));
                if ($svg === '') {
                    return null;
                }
                $targets = array_map(function ($t) {
                    return ['id' => $t['id'], 'label' => self::text($t['label'] ?? '', 120),
                        'x' => max(2, min(98, (float)($t['x'] ?? 50))), 'y' => max(2, min(98, (float)($t['y'] ?? 50)))];
                }, self::ids((array)($d['targets'] ?? []), 't'));
                $c['diagram'] = ['svg' => $svg, 'targets' => $targets];
                if ($type === 'hotspot') {
                    $c['correctTargetId'] = (string)($q['correctTargetId'] ?? '');
                    if (!in_array($c['correctTargetId'], array_column($targets, 'id'), true)) {
                        return null;
                    }
                }
                return count($targets) >= 2 ? $c : null;
            case 'slider':
                $c['min'] = (float)($q['min'] ?? 0);
                $c['max'] = (float)($q['max'] ?? 0);
                if (!($c['max'] > $c['min'])) {
                    return null;
                }
                $c['step'] = ((float)($q['step'] ?? 1)) > 0 ? (float)$q['step'] : 1;
                $c['answer'] = max($c['min'], min($c['max'], (float)($q['answer'] ?? $c['min'])));
                $c['tolerance'] = max(0, (float)($q['tolerance'] ?? 0));
                $c['unit'] = self::text($q['unit'] ?? '', 30);
                return $c;
            case 'scenario':
                $c['options'] = array_map(function ($o) {
                    $score = (float)($o['score'] ?? 0);
                    $score = $score >= 1 ? 1 : ($score >= 0.5 ? 0.5 : 0);
                    return ['id' => $o['id'], 'text' => self::text($o['text'] ?? ''),
                        'outcome' => self::text($o['outcome'] ?? '', 600), 'score' => $score];
                }, self::ids((array)($q['options'] ?? []), 'o'));
                $best = array_filter($c['options'], function ($o) {
                    return $o['score'] == 1;
                });
                return (count($best) >= 1 && count($c['options']) >= 2) ? $c : null;
            case 'risk_matrix':
                $c['hazard'] = self::text($q['hazard'] ?? '', 400);
                // What could happen because of the hazard: the risk the learner rates (v16.0.5).
                $c['risk'] = self::text($q['risk'] ?? '', 400);
                $c['likelihood'] = (int)max(1, min(5, round((float)($q['likelihood'] ?? 3))));
                $c['consequence'] = (int)max(1, min(5, round((float)($q['consequence'] ?? 3))));
                return $c;
            case 'swipe':
                $c['leftLabel'] = self::text($q['leftLabel'] ?? '', 40) ?: 'No';
                $c['rightLabel'] = self::text($q['rightLabel'] ?? '', 40) ?: 'Yes';
                $c['cards'] = array_map(function ($k) {
                    return ['id' => $k['id'], 'text' => self::text($k['text'] ?? '', 300),
                        'side' => (($k['side'] ?? '') === 'left') ? 'left' : 'right'];
                }, self::ids((array)($q['cards'] ?? []), 'k'));
                return count($c['cards']) >= 2 ? $c : null;
            case 'flip_cards':
                // 16.4.0 (Jamie, 25 Dec 2026): the old Flip & Learn as a knowledge-check type. The front is a
                // term or prompt, the back what it means; a point for every card the learner opens.
                $c['cards'] = array_values(array_filter(array_map(function ($k) {
                    return ['id' => $k['id'], 'front' => self::text($k['front'] ?? '', 200),
                        'back' => self::text($k['back'] ?? '', 600)];
                }, self::ids((array)($q['cards'] ?? []), 'f')), function ($k) {
                    return $k['front'] !== '' && $k['back'] !== '';
                }));
                return count($c['cards']) >= 2 ? $c : null;
        }
        return null;
    }

    /**
     * Split a select_words passage into tokens, marking which ones are answers.
     *
     * @param string $passage
     * @return array List of ['text' => string, 'correct' => bool].
     */
    public static function tokens(string $passage): array {
        $out = [];
        $plain = function (string $s) use (&$out) {
            foreach (preg_split('/\s+/u', $s, -1, PREG_SPLIT_NO_EMPTY) as $w) {
                $out[] = ['text' => $w, 'correct' => false];
            }
        };
        $last = 0;
        if (preg_match_all('/\*\*(.+?)\*\*/u', $passage, $m, PREG_OFFSET_CAPTURE)) {
            foreach ($m[0] as $i => $whole) {
                $plain(substr($passage, $last, $whole[1] - $last));
                $out[] = ['text' => $m[1][$i][0], 'correct' => true];
                $last = $whole[1] + strlen($whole[0]);
            }
        }
        $plain(substr($passage, $last));
        return $out;
    }

    /**
     * Deterministic shuffle, so a learner sees the same order on a reload.
     *
     * @param array $items
     * @param int $seed
     * @return array
     */
    public static function shuffle(array $items, int $seed): array {
        $items = array_values($items);
        $s = $seed % 233280;
        for ($i = count($items) - 1; $i > 0; $i--) {
            $s = ($s * 9301 + 49297) % 233280;
            $j = (int)floor($s / 233280 * ($i + 1));
            $t = $items[$i];
            $items[$i] = $items[$j];
            $items[$j] = $t;
        }
        return $items;
    }

    /**
     * What a learner may see before answering: the question without its answer key.
     *
     * @param array $q A repaired question.
     * @param int $seed Shuffle seed (question id plus user id).
     * @return array
     */
    public static function for_learner(array $q, int $seed): array {
        $c = ['type' => $q['type'], 'prompt' => $q['prompt'], 'hint' => $q['hint'] ?? ''];
        switch ($q['type']) {
            case 'single':
            case 'multiple':
            case 'odd_one_out':
                $c['options'] = self::shuffle(array_map(function ($o) {
                    return ['id' => $o['id'], 'text' => $o['text']];
                }, $q['options']), $seed);
                if ($q['type'] === 'multiple') {
                    $c['selectCount'] = count(array_filter($q['options'], function ($o) {
                        return $o['correct'];
                    }));
                }
                break;
            case 'spot_mistake':
                // The steps of a procedure keep their order: the order is the point.
                $c['options'] = array_map(function ($o) {
                    return ['id' => $o['id'], 'text' => $o['text']];
                }, $q['options']);
                break;
            case 'image_cards':
                $c['options'] = self::shuffle(array_map(function ($o) {
                    return ['id' => $o['id'], 'caption' => $o['caption'], 'alt' => $o['alt'], 'image' => $o['image']];
                }, $q['options']), $seed);
                break;
            case 'true_false':
                $c['statement'] = $q['statement'];
                break;
            case 'multi_true_false':
                $c['statements'] = array_map(function ($s) {
                    return ['id' => $s['id'], 'text' => $s['text']];
                }, $q['statements']);
                break;
            case 'matching':
                $c['lefts'] = array_map(function ($p) {
                    return ['id' => $p['id'], 'text' => $p['left']];
                }, $q['pairs']);
                $c['rights'] = self::shuffle(array_map(function ($p) {
                    return ['id' => $p['id'], 'text' => $p['right']];
                }, $q['pairs']), $seed);
                break;
            case 'category_sort':
                $c['categories'] = $q['categories'];
                $c['items'] = self::shuffle(array_map(function ($i) {
                    return ['id' => $i['id'], 'text' => $i['text']];
                }, $q['items']), $seed);
                break;
            case 'ordering':
                $steps = $q['steps'];
                $shuffled = self::shuffle($steps, $seed);
                // Never hand out the answer as the starting order.
                if (array_column($shuffled, 'id') === array_column($steps, 'id')) {
                    $shuffled[] = array_shift($shuffled);
                }
                $c['steps'] = $shuffled;
                break;
            case 'fill_gap':
                $c['passage'] = $q['passage'];
                $c['gapCount'] = count($q['gaps']);
                break;
            case 'drag_words':
                $c['passage'] = $q['passage'];
                $c['gapCount'] = count($q['gaps']);
                $c['bank'] = self::shuffle(array_merge(array_column($q['gaps'], 'answer'), $q['distractors'] ?? []), $seed);
                break;
            case 'dropdown_gaps':
                $c['passage'] = $q['passage'];
                $c['choices'] = [];
                foreach ($q['gaps'] as $i => $g) {
                    $c['choices'][] = self::shuffle(array_merge([$g['answer']], $g['distractors'] ?? []), $seed + $i);
                }
                break;
            case 'select_words':
                $toks = self::tokens($q['passage']);
                $c['tokens'] = array_map(function ($t) {
                    return $t['text'];
                }, $toks);
                // 16.4.45: how many to pick (never which), so the learner knows when they are done.
                $c['pick'] = count(array_filter($toks, function ($t) {
                    return $t['correct'];
                }));
                break;
            case 'hotspot':
                $c['diagram'] = ['svg' => $q['diagram']['svg'], 'targets' => array_map(function ($t) {
                    return ['id' => $t['id'], 'x' => $t['x'], 'y' => $t['y']];
                }, $q['diagram']['targets'])];
                break;
            case 'label_diagram':
                $c['diagram'] = ['svg' => $q['diagram']['svg'], 'targets' => array_map(function ($t) {
                    return ['id' => $t['id'], 'x' => $t['x'], 'y' => $t['y']];
                }, $q['diagram']['targets'])];
                // Labels carry opaque ids so the answer cannot be read from them.
                $c['labels'] = self::shuffle(array_map(function ($t) {
                    return ['id' => $t['id'], 'text' => $t['label']];
                }, $q['diagram']['targets']), $seed);
                break;
            case 'slider':
                foreach (['min', 'max', 'step', 'unit'] as $k) {
                    $c[$k] = $q[$k];
                }
                break;
            case 'scenario':
                $c['options'] = self::shuffle(array_map(function ($o) {
                    return ['id' => $o['id'], 'text' => $o['text']];
                }, $q['options']), $seed);
                break;
            case 'risk_matrix':
                $c['hazard'] = $q['hazard'];
                $c['risk'] = $q['risk'] ?? '';
                break;
            case 'swipe':
                $c['leftLabel'] = $q['leftLabel'];
                $c['rightLabel'] = $q['rightLabel'];
                $c['cards'] = self::shuffle(array_map(function ($k) {
                    return ['id' => $k['id'], 'text' => $k['text']];
                }, $q['cards']), $seed);
                break;
            case 'flip_cards':
                // Nothing to hide: the back of each card is what the learner opens it to read.
                $c['cards'] = $q['cards'];
                break;
        }
        return $c;
    }

    /**
     * Normalise a typed answer for comparison.
     *
     * @param string $s
     * @return string
     */
    protected static function norm(string $s): string {
        $s = \core_text::strtolower(trim(preg_replace('/\s+/u', ' ', $s)));
        return preg_replace('/[.!?,;:]+$/u', '', $s);
    }

    /**
     * A typed word is accepted with one slip on longer words ("hierachy" for "hierarchy").
     *
     * @param string $a
     * @param string $b
     * @return bool
     */
    protected static function close_enough(string $a, string $b): bool {
        $a = self::norm($a);
        $b = self::norm($b);
        if ($a === $b) {
            return true;
        }
        if (\core_text::strlen($b) < 6 || $a === '') {
            return false;
        }
        if (levenshtein($a, $b) <= 1) {
            return true;
        }
        // 16.4.48: two letters swapped ("complaince" for "compliance") is one slip too.
        $x = preg_split('//u', $a, -1, PREG_SPLIT_NO_EMPTY);
        $y = preg_split('//u', $b, -1, PREG_SPLIT_NO_EMPTY);
        if (count($x) !== count($y)) {
            return false;
        }
        $diff = [];
        foreach ($x as $i => $ch) {
            if ($ch !== $y[$i]) {
                $diff[] = $i;
            }
        }
        return count($diff) === 2 && $diff[1] === $diff[0] + 1 && $x[$diff[0]] === $y[$diff[1]] &&
            $x[$diff[1]] === $y[$diff[0]];
    }

    /**
     * Points available for a question: one per scorable part.
     *
     * @param array $q
     * @return int
     */
    public static function max_points(array $q): int {
        switch ($q['type']) {
            case 'multi_true_false':
                return count($q['statements']);
            case 'matching':
                return count($q['pairs']);
            case 'category_sort':
                return count($q['items']);
            case 'fill_gap':
            case 'drag_words':
            case 'dropdown_gaps':
                return count($q['gaps']);
            case 'label_diagram':
                return count($q['diagram']['targets']);
            case 'swipe':
            case 'flip_cards':
                return count($q['cards']);
            case 'multiple':
                // One point for each right option, so picking some of them earns some credit (v16.0.5).
                return max(1, count(array_filter($q['options'], function ($o) {
                    return $o['correct'];
                })));
            case 'ordering':
                return count($q['steps']);
            case 'select_words':
                return max(1, count(array_filter(self::tokens($q['passage']), function ($t) {
                    return $t['correct'];
                })));
        }
        return 1;
    }

    /**
     * Mark a learner's answer.
     *
     * Response shapes (sent by the player): choice {ids: [...]}, bool {value: true|false},
     * map {map: {id: id}}, order {ids: [...]}, texts {texts: [...]}, indexes {indexes: [...]},
     * number {value: n}, cell {likelihood: n, consequence: n}.
     *
     * @param array $q A repaired question with its answer key.
     * @param array $r The learner's answer.
     * @return array ['points', 'max', 'fraction', 'correct', 'parts'].
     */
    public static function score(array $q, array $r): array {
        $max = self::max_points($q);
        $parts = [];
        $points = 0;
        $ids = array_values(array_map('strval', (array)($r['ids'] ?? [])));
        $map = is_array($r['map'] ?? null) ? $r['map'] : [];
        switch ($q['type']) {
            case 'single':
            case 'image_cards':
            case 'odd_one_out':
            case 'spot_mistake':
            case 'hotspot':
                if ($q['type'] === 'hotspot') {
                    $correctid = $q['correctTargetId'];
                } else {
                    $correctid = '';
                    foreach ($q['options'] as $o) {
                        if ($o['correct']) {
                            $correctid = $o['id'];
                        }
                    }
                }
                foreach ($ids as $id) {
                    $parts[$id] = ($id === $correctid);
                }
                $points = (count($ids) === 1 && $ids[0] === $correctid) ? 1 : 0;
                break;
            case 'scenario':
                foreach ($q['options'] as $o) {
                    if (isset($ids[0]) && $o['id'] === $ids[0]) {
                        $points = $o['score'];
                        $parts[$o['id']] = ($o['score'] == 1);
                    }
                }
                break;
            case 'multiple':
                // A point for each right option picked, less one for each wrong pick, never below zero.
                $wrong = 0;
                foreach ($q['options'] as $o) {
                    $chose = in_array($o['id'], $ids, true);
                    if ($chose || $o['correct']) {
                        $parts[$o['id']] = ($chose === $o['correct']);
                    }
                    if ($chose && $o['correct']) {
                        $points++;
                    } else if ($chose) {
                        $wrong++;
                    }
                }
                $points = max(0, $points - $wrong);
                break;
            case 'true_false':
                $v = array_key_exists('value', $r) && $r['value'] !== null ? (bool)$r['value'] : null;
                $points = ($v === $q['answer']) ? 1 : 0;
                break;
            case 'multi_true_false':
                foreach ($q['statements'] as $s) {
                    $parts[$s['id']] = (($map[$s['id']] ?? '') === ($s['answer'] ? 'true' : 'false'));
                    $points += $parts[$s['id']] ? 1 : 0;
                }
                break;
            case 'matching':
                foreach ($q['pairs'] as $p) {
                    $parts[$p['id']] = (($map[$p['id']] ?? '') === $p['id']);
                    $points += $parts[$p['id']] ? 1 : 0;
                }
                break;
            case 'category_sort':
                foreach ($q['items'] as $i) {
                    $parts[$i['id']] = (($map[$i['id']] ?? '') === $i['categoryId']);
                    $points += $parts[$i['id']] ? 1 : 0;
                }
                break;
            case 'label_diagram':
                foreach ($q['diagram']['targets'] as $t) {
                    $parts[$t['id']] = (($map[$t['id']] ?? '') === $t['id']);
                    $points += $parts[$t['id']] ? 1 : 0;
                }
                break;
            case 'swipe':
                foreach ($q['cards'] as $k) {
                    $parts[$k['id']] = (($map[$k['id']] ?? '') === $k['side']);
                    $points += $parts[$k['id']] ? 1 : 0;
                }
                break;
            case 'flip_cards':
                // A point for each card opened; ids that are not cards of this question count for nothing.
                foreach ($q['cards'] as $k) {
                    $parts[$k['id']] = in_array($k['id'], $ids, true);
                    $points += $parts[$k['id']] ? 1 : 0;
                }
                break;
            case 'ordering':
                // A point for every step in its right place, so one slip does not lose the lot (v16.0.5).
                $correct = array_column($q['steps'], 'id');
                foreach ($ids as $i => $id) {
                    $parts[$id] = (($correct[$i] ?? null) === $id);
                    $points += $parts[$id] ? 1 : 0;
                }
                break;
            case 'fill_gap':
            case 'drag_words':
            case 'dropdown_gaps':
                $texts = array_values((array)($r['texts'] ?? []));
                foreach ($q['gaps'] as $i => $g) {
                    $t = is_scalar($texts[$i] ?? null) ? (string)$texts[$i] : '';
                    if ($q['type'] === 'fill_gap') {
                        $ok = false;
                        foreach (array_merge([$g['answer']], $g['alternatives'] ?? []) as $a) {
                            $ok = $ok || self::close_enough($t, $a);
                        }
                    } else {
                        $ok = self::norm($t) === self::norm($g['answer']);
                    }
                    $parts[(string)$i] = $ok;
                    $points += $ok ? 1 : 0;
                }
                break;
            case 'select_words':
                $chosen = array_map('intval', (array)($r['indexes'] ?? []));
                $wrong = 0;
                foreach (self::tokens($q['passage']) as $i => $t) {
                    $picked = in_array($i, $chosen, true);
                    if ($picked || $t['correct']) {
                        $parts[(string)$i] = ($picked === $t['correct']);
                    }
                    if ($picked && $t['correct']) {
                        $points++;
                    } else if ($picked) {
                        $wrong++;
                    }
                }
                $points = max(0, $points - $wrong);
                break;
            case 'slider':
                $v = isset($r['value']) && is_numeric($r['value']) ? (float)$r['value'] : null;
                $points = ($v !== null && abs($v - $q['answer']) <= $q['tolerance'] + 1e-9) ? 1 : 0;
                break;
            case 'risk_matrix':
                // Rating risk is a judgement: any cell with the right rating scores in full; one step
                // out on one scale scores half (v16.0.5). Previously only the one exact cell scored.
                $l = (int)($r['likelihood'] ?? 0);
                $k = (int)($r['consequence'] ?? 0);
                $parts = ['likelihood' => $l === $q['likelihood'], 'consequence' => $k === $q['consequence']];
                if ($l < 1 || $l > 5 || $k < 1 || $k > 5) {
                    $points = 0;
                } else if (self::risk_band($l, $k) === self::risk_band($q['likelihood'], $q['consequence'])) {
                    $points = 1;
                } else if (abs($l - $q['likelihood']) + abs($k - $q['consequence']) === 1) {
                    $points = 0.5;
                } else {
                    $points = 0;
                }
                break;
        }
        $points = min($max, max(0, $points));
        return [
            'points' => $points,
            'max' => $max,
            'fraction' => $max ? round($points / $max, 5) : 0,
            'correct' => $points >= $max,
            'parts' => $parts,
        ];
    }

    /**
     * The rating band of a risk-matrix cell: likelihood times consequence, banded as the player shows it.
     *
     * @param int $likelihood 1 (rare) to 5 (almost certain).
     * @param int $consequence 1 (insignificant) to 5 (catastrophic).
     * @return string low, medium, high or extreme.
     */
    public static function risk_band(int $likelihood, int $consequence): string {
        $s = $likelihood * $consequence;
        return $s >= 15 ? 'extreme' : ($s >= 8 ? 'high' : ($s >= 4 ? 'medium' : 'low'));
    }
}
