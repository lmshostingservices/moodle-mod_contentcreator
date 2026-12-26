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
 * The class insights report: where a class is up to, how it scores per criterion, the hardest
 * questions, where learners stop and who needs a nudge.
 *
 * Scores are first tries only: a learner may try a question again, but the first answer is the
 * honest measure of what was understood.
 *
 * @package    mod_contentcreator
 * @copyright  2026 LMS-Labs
 * @license    http://www.gnu.org/copyleft/gpl.html GNU GPL v3 or later
 */
class insights {
    /** @var int Days without activity before an unfinished learner is flagged. */
    const INACTIVEDAYS = 8;

    /** @var int Tries at one topic, without passing it, before the trainer is told. */
    const STUCKTRIES = 3;

    /**
     * Build the report.
     *
     * @param \stdClass $cc The activity record.
     * @param \cm_info|\stdClass $cm
     * @param \context_module $context
     * @param int $groupid 0 for everyone the teacher can see.
     * @return array
     */
    public static function build(\stdClass $cc, $cm, \context_module $context, int $groupid): array {
        global $DB;
        $cfg = store::config($cc);
        $manifest = store::manifest($cc);
        $pass = (int)$cfg['passmark'];

        // Screens in the order the player shows them (learning slide, then activity slide).
        $screens = [];
        foreach ((array)($manifest['topics'] ?? []) as $t) {
            foreach ((array)($t['sections'] ?? []) as $s) {
                $sid = (string)($s['id'] ?? '');
                $screens[] = ['key' => $sid . '_learning', 'title' => (string)($s['title'] ?? '')];
                if (!empty($s['activity']['activityType'])) {
                    $screens[] = ['key' => $sid . '_activity', 'title' => (string)($s['title'] ?? '')];
                }
            }
        }

        // Learners: people who can view, without the staff who review.
        $users = get_enrolled_users($context, 'mod/contentcreator:view', $groupid, 'u.*', 'u.lastname, u.firstname');
        foreach ($users as $id => $u) {
            if (has_capability('mod/contentcreator:review', $context, $u)) {
                unset($users[$id]);
            }
        }
        $userids = array_keys($users);

        $progress = [];
        $lastactive = [];
        if ($userids) {
            [$in, $params] = $DB->get_in_or_equal($userids, SQL_PARAMS_NAMED);
            $params['cmid'] = $cm->id;
            foreach ($DB->get_records_select('contentcreator_progress', "cmid = :cmid AND userid $in", $params) as $p) {
                $data = json_decode((string)$p->progress, true);
                $done = [];
                foreach ((array)($data['sections'] ?? []) as $k => $v) {
                    if (!empty($v['complete'])) {
                        $done[$k] = true;
                    }
                }
                $progress[$p->userid] = $done;
                $lastactive[$p->userid] = max($lastactive[$p->userid] ?? 0, (int)$p->timemodified);
            }
        }

        // Questions and first tries.
        $questions = store::questions((int)$cc->id, true);
        $first = [];
        $latest = [];
        $tries = [];
        $carried = [];
        $wrongs = [];
        if ($userids && $questions) {
            [$in, $params] = $DB->get_in_or_equal($userids, SQL_PARAMS_NAMED);
            $params['ccid'] = $cc->id;
            $rs = $DB->get_recordset_select(
                'contentcreator_kcattempt',
                "contentcreatorid = :ccid AND userid $in",
                $params,
                'timecreated ASC',
                'id, questionid, userid, attempt, fraction, response, timecreated'
            );
            foreach ($rs as $a) {
                $lastactive[$a->userid] = max($lastactive[$a->userid] ?? 0, (int)$a->timecreated);
                // 16.4.0: results carried over from an older course's challenge are labelled as such.
                if (strpos((string)$a->response, '"' . legacy::CARRIED . '"') !== false) {
                    $carried[$a->userid] = ($carried[$a->userid] ?? 0) + 1;
                }
                if (isset($questions[$a->questionid])) {
                    $latest[$a->userid][$a->questionid] = (float)$a->fraction;
                    $tries[$a->userid][$a->questionid] = max($tries[$a->userid][$a->questionid] ?? 0, (int)$a->attempt);
                }
                if ((int)$a->attempt !== 1 || !isset($questions[$a->questionid])) {
                    continue;
                }
                $first[$a->userid][$a->questionid] = (float)$a->fraction;
                if ((float)$a->fraction < 1) {
                    $label = self::answer_label($questions[$a->questionid]['q'], (array)json_decode((string)$a->response, true));
                    if ($label !== '') {
                        $wrongs[$a->questionid][$label] = ($wrongs[$a->questionid][$label] ?? 0) + 1;
                    }
                }
            }
            $rs->close();
        }

        // Per learner.
        $learners = [];
        $now = time();
        foreach ($users as $u) {
            $done = $progress[$u->id] ?? [];
            $count = 0;
            foreach ($screens as $s) {
                if (isset($done[$s['key']])) {
                    $count++;
                }
            }
            $pct = $screens ? (int)round($count / count($screens) * 100) : 0;
            $mine = $first[$u->id] ?? [];
            $score = $mine ? (int)round(array_sum($mine) / count($mine) * 100) : null;
            $missed = [];
            foreach ($mine as $qid => $f) {
                if ($f < 1) {
                    foreach (array_filter(explode(',', $questions[$qid]['pc'])) as $code) {
                        $missed[$code] = true;
                    }
                }
            }
            $missed = array_keys($missed);
            natsort($missed);
            $last = $lastactive[$u->id] ?? 0;
            $days = $last ? (int)floor(($now - $last) / DAYSECS) : null;
            // With "must pass each topic" on (v16.0.3), a learner who has used all the tries the
            // teacher allows (default three) without passing it is flagged for the trainer.
            $stuck = [];
            $stucktries = max(1, (int)($cfg['attempts'] ?? self::STUCKTRIES));
            if (!empty($cfg['mastery'])) {
                $bytopic = [];
                foreach ($latest[$u->id] ?? [] as $qid => $f) {
                    $tid = (string)$questions[$qid]['topicid'];
                    if ($tid === '') {
                        continue;
                    }
                    $bytopic[$tid]['f'][] = $f;
                    $bytopic[$tid]['n'] = max($bytopic[$tid]['n'] ?? 0, $tries[$u->id][$qid] ?? 1);
                }
                foreach ($bytopic as $tid => $v) {
                    if ($v['n'] >= $stucktries && array_sum($v['f']) / count($v['f']) * 100 < $pass) {
                        $stuck[] = ['topicid' => $tid, 'tries' => $v['n']];
                    }
                }
            }
            if (!$count && !$mine) {
                $status = 'notstarted';
            } else if ($stuck) {
                $status = 'stuck';
            } else if ($pct >= 100) {
                $status = ($score === null || $score >= $pass) ? 'ontrack' : 'review';
            } else if (($days !== null && $days >= self::INACTIVEDAYS) || ($score !== null && $score < 60)) {
                $status = 'atrisk';
            } else {
                $status = 'inprogress';
            }
            $learners[] = ['id' => (int)$u->id, 'name' => fullname($u), 'user' => $u, 'progress' => $pct, 'score' => $score,
                'days' => $days, 'last' => $last, 'missed' => array_values($missed), 'status' => $status, 'stuck' => $stuck,
                'carried' => (int)($carried[$u->id] ?? 0)];
        }

        // Per criterion.
        $criteria = store::criteria($manifest);
        $percrit = [];
        foreach ($first as $uid => $answers) {
            foreach ($answers as $qid => $f) {
                foreach (array_filter(explode(',', $questions[$qid]['pc'])) as $code) {
                    $percrit[$code][] = $f;
                }
                if ($questions[$qid]['topicid'] !== '') {
                    $percrit['topic:' . $questions[$qid]['topicid']][] = $f;
                }
            }
        }
        $critrows = [];
        foreach ($criteria as $c) {
            $key = $c['kind'] === 'pc' ? $c['code'] : 'topic:' . $c['topicid'];
            $vals = $percrit[$key] ?? [];
            $critrows[] = ['code' => $c['code'], 'text' => $c['text'], 'kind' => $c['kind'],
                'score' => $vals ? (int)round(array_sum($vals) / count($vals) * 100) : null, 'n' => count($vals),
                'questions' => count(array_filter($questions, function ($q) use ($c) {
                    return $c['kind'] === 'pc' ? in_array($c['code'], explode(',', $q['pc']), true)
                        : $q['topicid'] === $c['topicid'];
                }))];
        }
        // 16.4.49: only criteria below the pass mark can be flagged as weakest (one scored criterion at 100%
        // was flagged).
        $scored = array_filter($critrows, function ($r) use ($pass) {
            return $r['score'] !== null && $r['score'] < $pass;
        });
        usort($scored, function ($a, $b) {
            return $a['score'] <=> $b['score'];
        });
        $weakest = array_slice(array_column($scored, 'code'), 0, 3);

        // Hardest questions.
        $hard = [];
        foreach ($questions as $qid => $e) {
            $vals = [];
            foreach ($first as $answers) {
                if (isset($answers[$qid])) {
                    $vals[] = $answers[$qid];
                }
            }
            if (count($vals) < 1) {
                continue;
            }
            $common = '';
            if (!empty($wrongs[$qid])) {
                arsort($wrongs[$qid]);
                $common = (string)array_key_first($wrongs[$qid]);
            }
            $right = count(array_filter($vals, function ($v) {
                return $v >= 1;
            }));
            if ($right === count($vals)) {
                // 16.4.49: a question everyone got right first time is not one of the hardest.
                continue;
            }
            $hard[] = ['id' => $qid, 'prompt' => $e['q']['prompt'], 'type' => $e['q']['type'], 'pc' => $e['pc'],
                'score' => (int)round(count(array_filter($vals, function ($v) {
                    return $v >= 1;
                })) / count($vals) * 100), 'n' => count($vals), 'common' => $common];
        }
        usort($hard, function ($a, $b) {
            return $a['score'] <=> $b['score'];
        });

        // Where learners stop.
        $funnel = [];
        foreach ($screens as $i => $s) {
            $n = 0;
            foreach ($learners as $l) {
                if (isset(($progress[$l['id']] ?? [])[$s['key']])) {
                    $n++;
                }
            }
            $funnel[] = ['title' => $s['title'], 'pct' => $learners ? (int)round($n / count($learners) * 100) : 0];
        }
        $drop = ['index' => -1, 'size' => 0];
        foreach ($funnel as $i => $f) {
            $prev = $i ? $funnel[$i - 1]['pct'] : 100;
            if ($prev - $f['pct'] > $drop['size']) {
                $drop = ['index' => $i, 'size' => $prev - $f['pct']];
            }
        }

        // Extras.
        $terms = [];
        $notes = 0;
        $bookmarks = [];
        if ($userids) {
            [$in, $params] = $DB->get_in_or_equal($userids, SQL_PARAMS_NAMED);
            $params['ccid'] = $cc->id;
            $terms = $DB->get_records_sql("SELECT term, COUNT(1) AS n FROM {contentcreator_glossview}
                WHERE contentcreatorid = :ccid AND userid $in GROUP BY term ORDER BY n DESC, term", $params, 0, 8);
            $notes = $DB->count_records_select('contentcreator_notes', "contentcreatorid = :ccid AND userid $in
                AND note IS NOT NULL AND note <> ''", $params);
            $bookmarks = $DB->get_records_sql("SELECT screentitle, COUNT(1) AS n FROM {contentcreator_notes}
                WHERE contentcreatorid = :ccid AND userid $in AND bookmarked = 1
             GROUP BY screentitle ORDER BY n DESC", $params, 0, 1);
        }

        $done = count(array_filter($learners, function ($l) {
            return $l['progress'] >= 100;
        }));
        $scores = array_filter(array_column($learners, 'score'), function ($s) {
            return $s !== null;
        });
        return [
            'passmark' => $pass,
            'answered' => !empty($first),
            'learners' => $learners,
            'completed' => $done,
            'average' => $scores ? (int)round(array_sum($scores) / count($scores)) : null,
            'attention' => count(array_filter($learners, function ($l) {
                return in_array($l['status'], ['atrisk', 'review', 'stuck'], true);
            })),
            'criteria' => $critrows,
            'weakest' => $weakest,
            'hard' => array_slice($hard, 0, 5),
            'funnel' => $funnel,
            'drop' => $drop,
            'terms' => array_values($terms),
            'notes' => $notes,
            'bookmark' => $bookmarks ? reset($bookmarks)->screentitle : '',
            'questions' => count($questions),
        ];
    }

    /**
     * A wrong answer in words, so a teacher can see the misconception.
     *
     * @param array $q
     * @param array $r
     * @return string
     */
    protected static function answer_label(array $q, array $r): string {
        $ids = array_map('strval', (array)($r['ids'] ?? []));
        switch ($q['type']) {
            case 'single':
            case 'odd_one_out':
            case 'spot_mistake':
            case 'scenario':
            case 'multiple':
                $out = [];
                foreach ($q['options'] as $o) {
                    if (in_array($o['id'], $ids, true)) {
                        $out[] = $o['text'];
                    }
                }
                return implode(' + ', $out);
            case 'image_cards':
                foreach ($q['options'] as $o) {
                    if (in_array($o['id'], $ids, true)) {
                        return $o['caption'];
                    }
                }
                return '';
            case 'true_false':
                return isset($r['value']) ? get_string($r['value'] ? 'p16_qtrue' : 'p16_qfalse', 'mod_contentcreator') : '';
            case 'fill_gap':
            case 'drag_words':
            case 'dropdown_gaps':
                return implode(' / ', array_map('strval', (array)($r['texts'] ?? [])));
            case 'slider':
                return isset($r['value']) ? (string)$r['value'] . ' ' . $q['unit'] : '';
            case 'risk_matrix':
                return isset($r['likelihood']) ? $r['likelihood'] . ' x ' . ($r['consequence'] ?? '') : '';
        }
        return '';
    }
}
