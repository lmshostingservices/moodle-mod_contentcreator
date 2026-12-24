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

use mod_contentcreator\manifest_storage;

/**
 * Storage for the v16 learning extras: knowledge checks, glossary, notes and the settings
 * that shape the player.
 *
 * @package    mod_contentcreator
 * @copyright  2026 LMS-Labs
 * @license    http://www.gnu.org/copyleft/gpl.html GNU GPL v3 or later
 */
class store {
    /** @var int Most questions a teacher can ask for per criterion or topic. */
    // v16.3.67 FIX-CC-KC-MAXPER: raised 5 -> 20 (Jamie, 24 Dec 2026, screenshot of the step-3
    // panel capped at 5: "questions per performance criterion is limited to 5. why? make it 20").
    // No other reason for 5 was found in this file's history - not a billing limit (the credit
    // formula in builder.js's kcActivitiesCredits()/KcGenerator.plan() already scales off this
    // same count, no separate hardcoded cap there) and not a UI-overflow limit (the dropdown is a
    // plain <select>, not a fixed-width row of boxes). Raising it here is the one source of truth
    // both the client <select> (builder.js's perPcCount, same release) and the server clamp below
    // read from - never a second number invented in two places.
    const MAXPER = 20;

    /** @var int Longest note a learner can keep on one screen. */
    const MAXNOTE = 4000;

    /**
     * The settings every activity starts with.
     *
     * @return array
     */
    public static function defaults(): array {
        return [
            'enabled' => true,
            'types' => question::RECOMMENDED,
            'per' => 'pc',
            'defaultcount' => 1,
            'counts' => (object)[],
            'place' => 'topic',
            'passmark' => 80,
            // Tries at a topic's questions before the learner goes back through the topic (v16.0.18).
            'attempts' => 3,
            'shuffle' => true,
            'retrybank' => false,
            'hints' => true,
            'retry' => true,
            // A topic's check must be passed before the next topic opens (v16.0.3).
            'mastery' => false,
            // Learner experience switches.
            'linear' => true,
            'gatenarration' => true,
            'celebrate' => true,
            'quote' => true,
            'captions' => false,
            'glossary' => true,
            'notes' => true,
        ];
    }

    /**
     * The activity's settings, with defaults filled in.
     *
     * @param \stdClass $cc The contentcreator record.
     * @return array
     */
    public static function config(\stdClass $cc): array {
        $saved = json_decode((string)($cc->kcconfig ?? ''), true);
        $cfg = self::defaults();
        if (is_array($saved)) {
            foreach ($cfg as $k => $v) {
                if (array_key_exists($k, $saved)) {
                    $cfg[$k] = $saved[$k];
                }
            }
        }
        return self::clean_config($cfg);
    }

    /**
     * Bring settings sent by a browser back inside their allowed values.
     *
     * @param array $cfg
     * @return array
     */
    public static function clean_config(array $cfg): array {
        $d = self::defaults();
        $out = [];
        $out['enabled'] = !empty($cfg['enabled']);
        $types = array_values(array_intersect(question::TYPES, (array)($cfg['types'] ?? [])));
        $out['types'] = $types;
        $out['per'] = in_array($cfg['per'] ?? '', ['pc', 'topic'], true) ? $cfg['per'] : $d['per'];
        $out['defaultcount'] = max(0, min(self::MAXPER, (int)($cfg['defaultcount'] ?? 1)));
        $counts = [];
        foreach ((array)($cfg['counts'] ?? []) as $key => $n) {
            $key = clean_param((string)$key, PARAM_TEXT);
            if ($key !== '' && \core_text::strlen($key) <= 80) {
                $counts[$key] = max(0, min(self::MAXPER, (int)$n));
            }
        }
        $out['counts'] = (object)$counts;
        $out['place'] = in_array($cfg['place'] ?? '', ['topic', 'final', 'both'], true) ? $cfg['place'] : $d['place'];
        $out['passmark'] = max(0, min(100, (int)($cfg['passmark'] ?? 80)));
        $out['attempts'] = max(1, min(10, (int)($cfg['attempts'] ?? 3)));
        foreach (
            ['shuffle', 'retrybank', 'hints', 'retry', 'mastery', 'linear', 'gatenarration', 'celebrate', 'quote',
                'captions', 'glossary', 'notes'] as $k
        ) {
            $out[$k] = !empty($cfg[$k]);
        }
        return $out;
    }

    /**
     * Save the activity's settings.
     *
     * @param \stdClass $cc
     * @param array $cfg
     * @return array The settings as saved.
     */
    public static function save_config(\stdClass $cc, array $cfg): array {
        global $DB;
        $clean = self::clean_config($cfg);
        $DB->set_field('contentcreator', 'kcconfig', json_encode($clean), ['id' => $cc->id]);
        $cc->kcconfig = json_encode($clean);
        return $clean;
    }

    /**
     * The decoded manifest, or an empty one.
     *
     * @param \stdClass $cc
     * @return array
     */
    public static function manifest(\stdClass $cc): array {
        if (empty($cc->manifestjson)) {
            return [];
        }
        $m = json_decode(manifest_storage::decompress($cc->manifestjson), true);
        return is_array($m) ? $m : [];
    }

    /**
     * Topics in the manifest: id, title and the criteria their sections cover.
     *
     * @param array $manifest
     * @return array List of ['id', 'title', 'sections' => [['id', 'title', 'codes']]].
     */
    public static function topics(array $manifest): array {
        $out = [];
        foreach ((array)($manifest['topics'] ?? []) as $ti => $t) {
            if (!is_array($t)) {
                continue;
            }
            $sections = [];
            foreach ((array)($t['sections'] ?? ($t['subtopics'] ?? [])) as $s) {
                if (!is_array($s)) {
                    continue;
                }
                $sections[] = ['id' => (string)($s['id'] ?? ''), 'title' => (string)($s['title'] ?? ''),
                    'codes' => self::section_codes($s)];
            }
            $out[] = ['id' => (string)($t['id'] ?? ('t' . ($ti + 1))), 'title' => (string)($t['title'] ?? ''),
                'sections' => $sections];
        }
        return $out;
    }

    /**
     * The words of a topic's cards, for writing questions from. Ids, links and media are left out.
     *
     * @param array $manifest
     * @param string $topicid Empty for every topic.
     * @param int $max Longest text returned.
     * @return string
     */
    public static function topic_text(array $manifest, string $topicid = '', int $max = 14000): string {
        $skip = ['id', 'slideId', 'billingKey', 'image', 'imageUrl', 'imagePrompt', 'audio', 'audioUrl', 'voiceover',
            'voiceoverUrl', 'icon', 'color', 'cardType', 'schemaVersion', 'generated', 'sourceHash', 'url', 'src'];
        $out = [];
        $walk = function ($node, $key = '') use (&$walk, &$out, $skip) {
            if (is_array($node)) {
                foreach ($node as $k => $v) {
                    if (is_string($k) && in_array($k, $skip, true)) {
                        continue;
                    }
                    $walk($v, (string)$k);
                }
                return;
            }
            if (is_string($node)) {
                $t = trim(strip_tags($node));
                if (\core_text::strlen($t) > 3 && !preg_match('#^(https?:|data:|/)#', $t)) {
                    $out[] = $t;
                }
            }
        };
        foreach ((array)($manifest['topics'] ?? []) as $t) {
            if ($topicid !== '' && (string)($t['id'] ?? '') !== $topicid) {
                continue;
            }
            $out[] = '## ' . (string)($t['title'] ?? '');
            foreach ((array)($t['sections'] ?? []) as $sec) {
                $out[] = '### ' . (string)($sec['title'] ?? '');
                $walk($sec['cards'] ?? $sec);
            }
        }
        $text = implode("\n", array_unique($out));
        return \core_text::substr($text, 0, $max);
    }

    /**
     * Performance criteria codes a section says it covers.
     *
     * @param array $s
     * @return string[]
     */
    protected static function section_codes(array $s): array {
        $codes = [];
        foreach (['pcNumber'] as $k) {
            if (!empty($s[$k]) && is_scalar($s[$k])) {
                $codes[] = (string)$s[$k];
            }
        }
        if (!empty($s['pcMapping']['pcNumber'])) {
            $codes[] = (string)$s['pcMapping']['pcNumber'];
        }
        foreach ((array)($s['performanceCriteria'] ?? []) as $c) {
            if (is_scalar($c)) {
                $codes[] = (string)$c;
            } else if (is_array($c) && !empty($c['code'])) {
                $codes[] = (string)$c['code'];
            }
        }
        foreach ((array)($s['mappings'] ?? []) as $c) {
            if (is_scalar($c) && preg_match('/^(PC\s*)?\d+(\.\d+)+$/i', trim((string)$c))) {
                $codes[] = (string)$c;
            }
        }
        $codes = array_map(function ($c) {
            return preg_replace('/^PC\s*/i', '', trim($c));
        }, $codes);
        return array_values(array_unique(array_filter($codes, function ($c) {
            return preg_match('/^\d+(\.\d+)+$/', $c);
        })));
    }

    /**
     * The criteria the activity can be assessed against.
     *
     * Performance criteria when the manifest has them (VET units), otherwise one entry per topic.
     *
     * @param array $manifest
     * @return array List of ['code', 'text', 'topicid', 'kind' => 'pc'|'topic'].
     */
    public static function criteria(array $manifest): array {
        $texts = self::pc_texts($manifest);
        $out = [];
        $seen = [];
        foreach (self::topics($manifest) as $t) {
            foreach ($t['sections'] as $s) {
                foreach ($s['codes'] as $code) {
                    if (isset($seen[$code])) {
                        continue;
                    }
                    $seen[$code] = true;
                    $out[] = ['code' => $code, 'text' => $texts[$code] ?? $s['title'], 'topicid' => $t['id'], 'kind' => 'pc'];
                }
            }
        }
        // Criteria in the unit that no section claims still count: they are what a gap is.
        foreach ($texts as $code => $text) {
            if (!isset($seen[$code])) {
                $out[] = ['code' => $code, 'text' => $text, 'topicid' => '', 'kind' => 'pc'];
                $seen[$code] = true;
            }
        }
        if (!$out) {
            foreach (self::topics($manifest) as $i => $t) {
                $out[] = ['code' => 'T' . ($i + 1), 'text' => $t['title'], 'topicid' => $t['id'], 'kind' => 'topic'];
            }
        }
        usort($out, function ($a, $b) {
            return strnatcmp($a['code'], $b['code']);
        });
        return $out;
    }

    /**
     * Performance criteria wording from the unit data held in the manifest, when present.
     *
     * @param array $manifest
     * @return array Code => text.
     */
    protected static function pc_texts(array $manifest): array {
        $out = [];
        $walk = function ($node) use (&$walk, &$out) {
            if (!is_array($node)) {
                return;
            }
            $code = $node['code'] ?? ($node['number'] ?? ($node['pcNumber'] ?? null));
            $text = $node['text'] ?? ($node['description'] ?? ($node['officialPC'] ?? ($node['title'] ?? null)));
            if (is_scalar($code) && is_scalar($text) && preg_match('/^(PC\s*)?\d+\.\d+$/i', trim((string)$code))) {
                $out[preg_replace('/^PC\s*/i', '', trim((string)$code))] = trim(strip_tags((string)$text));
            }
            foreach ($node as $child) {
                if (is_array($child)) {
                    $walk($child);
                }
            }
        };
        $walk($manifest['criteria'] ?? []);
        foreach ((array)($manifest['topics'] ?? []) as $t) {
            foreach ((array)($t['sections'] ?? []) as $s) {
                if (!empty($s['pcMapping']['pcNumber']) && !empty($s['pcMapping']['officialPC'])) {
                    $code = preg_replace('/^PC\s*/i', '', trim((string)$s['pcMapping']['pcNumber']));
                    if (!isset($out[$code])) {
                        $out[$code] = trim(strip_tags((string)$s['pcMapping']['officialPC']));
                    }
                }
            }
        }
        return $out;
    }

    /**
     * All questions of an activity, decoded and repaired.
     *
     * @param int $ccid
     * @param bool $approvedonly
     * @return array Question id => ['id', 'topicid', 'pc', 'q' => question, 'approved'].
     */
    public static function questions(int $ccid, bool $approvedonly = false): array {
        global $DB;
        $params = ['contentcreatorid' => $ccid];
        if ($approvedonly) {
            $params['approved'] = 1;
        }
        $out = [];
        foreach ($DB->get_records('contentcreator_kcq', $params, 'sortorder, id') as $r) {
            $q = question::repair((array)json_decode($r->questionjson, true));
            if (!$q) {
                continue;
            }
            $out[$r->id] = ['id' => (int)$r->id, 'topicid' => (string)$r->topicid, 'pc' => (string)$r->pccodes,
                'q' => $q, 'approved' => (int)$r->approved, 'issues' => quality::check($q)];
        }
        return $out;
    }

    /**
     * Replace or add questions. Each entry: id (0 for new), topicid, pc, approved, question.
     *
     * @param \stdClass $cc
     * @param array $entries
     * @param bool $replaceall Delete questions not in the list.
     * @return int Number saved.
     */
    public static function save_questions(\stdClass $cc, array $entries, bool $replaceall): int {
        global $DB;
        $now = time();
        $keep = [];
        $saved = 0;
        $order = 0;
        $tx = $DB->start_delegated_transaction();
        foreach ($entries as $e) {
            $q = question::repair((array)($e['question'] ?? []));
            if (!$q) {
                continue;
            }
            $issues = quality::check($q);
            $pcs = implode(',', array_slice(array_values(array_unique(array_filter(array_map(function ($c) {
                return preg_replace('/[^A-Za-z0-9.]/', '', (string)$c);
            }, array_merge((array)($q['mapping'] ?? []), explode(',', (string)($e['pc'] ?? ''))))))), 0, 8));
            $rec = (object)[
                'contentcreatorid' => $cc->id,
                'topicid' => clean_param((string)($e['topicid'] ?? ''), PARAM_TEXT),
                'pccodes' => \core_text::substr($pcs, 0, 255),
                'qtype' => $q['type'],
                'questionjson' => json_encode($q),
                'sortorder' => $order++,
                // A question that fails a quality gate is approved only when the teacher knowingly overrides it.
                'approved' => (empty($e['approved']) || (quality::blocks($issues) && empty($e['override']))) ? 0 : 1,
                'timemodified' => $now,
            ];
            $id = (int)($e['id'] ?? 0);
            if ($id && $DB->record_exists('contentcreator_kcq', ['id' => $id, 'contentcreatorid' => $cc->id])) {
                $rec->id = $id;
                $DB->update_record('contentcreator_kcq', $rec);
            } else {
                $rec->timecreated = $now;
                $id = $DB->insert_record('contentcreator_kcq', $rec);
            }
            $keep[] = $id;
            $saved++;
        }
        if ($replaceall) {
            $existing = $DB->get_fieldset_select('contentcreator_kcq', 'id', 'contentcreatorid = ?', [$cc->id]);
            $gone = array_diff($existing, $keep);
            if ($gone) {
                [$in, $p] = $DB->get_in_or_equal($gone);
                $DB->delete_records_select('contentcreator_kcattempt', "questionid $in", $p);
                $DB->delete_records_select('contentcreator_kcq', "id $in", $p);
            }
        }
        $tx->allow_commit();
        return $saved;
    }

    /**
     * The glossary: the teacher's own when saved, otherwise built from the cards' key terms.
     *
     * @param \stdClass $cc
     * @param array|null $manifest
     * @return array List of ['term', 'expansion', 'definition', 'example'].
     */
    public static function glossary(\stdClass $cc, ?array $manifest = null): array {
        $saved = json_decode((string)($cc->glossaryjson ?? ''), true);
        if (is_array($saved) && isset($saved['terms']) && is_array($saved['terms'])) {
            return self::clean_glossary($saved['terms']);
        }
        $manifest = $manifest ?? self::manifest($cc);
        $terms = [];
        $walk = function ($node) use (&$walk, &$terms) {
            if (!is_array($node)) {
                return;
            }
            if (isset($node['keyTerms']) && is_array($node['keyTerms'])) {
                foreach ($node['keyTerms'] as $k) {
                    if (is_array($k) && !empty($k['term']) && !empty($k['definition'])) {
                        $terms[] = ['term' => $k['term'], 'definition' => $k['definition']];
                    }
                }
            }
            foreach ($node as $child) {
                if (is_array($child)) {
                    $walk($child);
                }
            }
        };
        $walk($manifest['topics'] ?? []);
        return self::clean_glossary($terms);
    }

    /**
     * Clean and de-duplicate glossary terms.
     *
     * @param array $terms
     * @return array
     */
    public static function clean_glossary(array $terms): array {
        $out = [];
        $seen = [];
        foreach ($terms as $t) {
            if (!is_array($t)) {
                continue;
            }
            $term = trim(strip_tags((string)($t['term'] ?? '')));
            $def = trim(strip_tags((string)($t['definition'] ?? '')));
            $key = \core_text::strtolower($term);
            if ($term === '' || $def === '' || isset($seen[$key]) || \core_text::strlen($term) > 80) {
                continue;
            }
            $seen[$key] = true;
            $out[] = [
                'term' => $term,
                'expansion' => \core_text::substr(trim(strip_tags((string)($t['expansion'] ?? ''))), 0, 160),
                'definition' => \core_text::substr($def, 0, 800),
                'example' => \core_text::substr(trim(strip_tags((string)($t['example'] ?? ''))), 0, 400),
            ];
            if (count($out) >= 300) {
                break;
            }
        }
        usort($out, function ($a, $b) {
            return strcasecmp($a['term'], $b['term']);
        });
        return $out;
    }

    /**
     * Save the teacher's glossary. An empty list goes back to the cards' key terms.
     *
     * @param \stdClass $cc
     * @param array $terms
     * @return array
     */
    public static function save_glossary(\stdClass $cc, array $terms): array {
        global $DB;
        $clean = self::clean_glossary($terms);
        $value = $clean ? json_encode(['terms' => $clean]) : null;
        $DB->set_field('contentcreator', 'glossaryjson', $value, ['id' => $cc->id]);
        $cc->glossaryjson = $value;
        return self::glossary($cc);
    }

    /**
     * Everything the player needs for one learner.
     *
     * @param \stdClass $cc
     * @param int $userid
     * @return array
     */
    public static function learner_payload(\stdClass $cc, int $userid): array {
        global $DB;
        $cfg = self::config($cc);
        $manifest = self::manifest($cc);
        $attempts = [];
        foreach (
            $DB->get_records(
                'contentcreator_kcattempt',
                ['contentcreatorid' => $cc->id, 'userid' => $userid],
                'attempt ASC'
            ) as $a
        ) {
            $qid = (int)$a->questionid;
            if (!isset($attempts[$qid])) {
                $attempts[$qid] = ['first' => (float)$a->fraction, 'best' => (float)$a->fraction, 'count' => 0];
            }
            $attempts[$qid]['best'] = max($attempts[$qid]['best'], (float)$a->fraction);
            // The latest answer decides whether a topic is passed; reports keep the first (v16.0.3).
            $attempts[$qid]['last'] = (float)$a->fraction;
            $attempts[$qid]['count']++;
        }
        $questions = [];
        if ($cfg['enabled']) {
            foreach (self::questions((int)$cc->id, true) as $id => $e) {
                $seed = $cfg['shuffle'] ? ($id * 7919 + $userid) : $id;
                $learner = question::for_learner($e['q'], $seed);
                if (!$cfg['hints']) {
                    $learner['hint'] = '';
                }
                $row = ['id' => $id, 'topicid' => $e['topicid'], 'pc' => $e['pc'], 'question' => $learner,
                    'attempt' => $attempts[$id] ?? null];
                // A question already answered can be shown with its key, so review is possible.
                if (isset($attempts[$id])) {
                    $row['reveal'] = $e['q'];
                }
                $questions[] = $row;
            }
        }
        $notes = [];
        foreach ($DB->get_records('contentcreator_notes', ['contentcreatorid' => $cc->id, 'userid' => $userid]) as $n) {
            $notes[] = ['key' => $n->screenkey, 'title' => (string)$n->screentitle, 'note' => (string)$n->note,
                'bookmarked' => (int)$n->bookmarked, 'time' => (int)$n->timemodified];
        }
        $viewed = $DB->get_fieldset_select(
            'contentcreator_glossview',
            'term',
            'contentcreatorid = ? AND userid = ?',
            [$cc->id, $userid]
        );
        return [
            'config' => $cfg,
            'questions' => $questions,
            'glossary' => $cfg['glossary'] ? self::glossary($cc, $manifest) : [],
            'glossaryviewed' => array_values($viewed),
            'notes' => $notes,
            'criteria' => self::criteria($manifest),
        ];
    }

    /**
     * Mark and record an answer.
     *
     * @param \stdClass $cc
     * @param int $userid
     * @param int $qid
     * @param array $response
     * @return array Score, feedback and the question with its key for showing the answer.
     */
    public static function submit(\stdClass $cc, int $userid, int $qid, array $response): array {
        global $DB;
        $all = self::questions((int)$cc->id, true);
        if (!isset($all[$qid])) {
            throw new \moodle_exception('kcquestionmissing', 'mod_contentcreator');
        }
        $cfg = self::config($cc);
        $q = $all[$qid]['q'];
        $prior = $DB->count_records('contentcreator_kcattempt', ['contentcreatorid' => $cc->id, 'userid' => $userid,
            'questionid' => $qid]);
        // A learner going over a topic again answers its questions again, so the latest
        // answer can decide the topic. The first try is still what reports score, so a later
        // try never changes a report. (v16.3.7: the results screen's Try again was refused here
        // whenever the teacher had switched off the per-question retry button.)
        $score = question::score($q, $response);
        $DB->insert_record('contentcreator_kcattempt', (object)[
            'contentcreatorid' => $cc->id,
            'questionid' => $qid,
            'userid' => $userid,
            'attempt' => min(9999, $prior + 1),
            'fraction' => $score['fraction'],
            'response' => \core_text::substr(json_encode($response), 0, 20000),
            'timecreated' => time(),
        ]);
        return [
            'fraction' => (float)$score['fraction'],
            'correct' => (bool)$score['correct'],
            'points' => (float)$score['points'],
            'max' => (int)$score['max'],
            'parts' => $score['parts'],
            'feedback' => $score['correct'] ? $q['feedbackCorrect'] : $q['feedbackIncorrect'],
            'attempt' => $prior + 1,
            'reveal' => $q,
        ];
    }

    /**
     * Save a learner's note or bookmark for one screen. An empty note with no bookmark deletes it.
     *
     * @param \stdClass $cc
     * @param int $userid
     * @param string $key
     * @param string $title
     * @param string $note
     * @param bool $bookmarked
     * @return array
     */
    public static function save_note(
        \stdClass $cc,
        int $userid,
        string $key,
        string $title,
        string $note,
        bool $bookmarked
    ): array {
        global $DB;
        $key = \core_text::substr(clean_param($key, PARAM_TEXT), 0, 255);
        $title = \core_text::substr(clean_param($title, PARAM_TEXT), 0, 255);
        $note = \core_text::substr(clean_param($note, PARAM_TEXT), 0, self::MAXNOTE);
        $existing = $DB->get_record('contentcreator_notes', ['contentcreatorid' => $cc->id, 'userid' => $userid,
            'screenkey' => $key]);
        $now = time();
        if (trim($note) === '' && !$bookmarked) {
            if ($existing) {
                $DB->delete_records('contentcreator_notes', ['id' => $existing->id]);
            }
            return ['key' => $key, 'title' => $title, 'note' => '', 'bookmarked' => 0, 'time' => $now];
        }
        if ($existing) {
            $existing->note = $note;
            $existing->screentitle = $title;
            $existing->bookmarked = $bookmarked ? 1 : 0;
            $existing->timemodified = $now;
            $DB->update_record('contentcreator_notes', $existing);
        } else {
            $DB->insert_record('contentcreator_notes', (object)['contentcreatorid' => $cc->id, 'userid' => $userid,
                'screenkey' => $key, 'screentitle' => $title, 'note' => $note, 'bookmarked' => $bookmarked ? 1 : 0,
                'timecreated' => $now, 'timemodified' => $now]);
        }
        return ['key' => $key, 'title' => $title, 'note' => $note, 'bookmarked' => $bookmarked ? 1 : 0, 'time' => $now];
    }

    /**
     * Record that a learner opened a glossary term (once per term).
     *
     * @param \stdClass $cc
     * @param int $userid
     * @param string $term
     */
    public static function log_term(\stdClass $cc, int $userid, string $term): void {
        global $DB;
        $term = \core_text::substr(trim(clean_param($term, PARAM_TEXT)), 0, 255);
        if ($term === '') {
            return;
        }
        $known = array_map(function ($t) {
            return \core_text::strtolower($t['term']);
        }, self::glossary($cc));
        if (!in_array(\core_text::strtolower($term), $known, true)) {
            return;
        }
        if (
            !$DB->record_exists('contentcreator_glossview', ['contentcreatorid' => $cc->id, 'userid' => $userid,
                'term' => $term])
        ) {
            $DB->insert_record('contentcreator_glossview', (object)['contentcreatorid' => $cc->id, 'userid' => $userid,
                'term' => $term, 'timecreated' => time()]);
        }
    }

    /**
     * Remove everything v16 stored for an activity.
     *
     * @param int $ccid
     */
    public static function delete_activity(int $ccid): void {
        global $DB;
        $DB->delete_records('contentcreator_kcattempt', ['contentcreatorid' => $ccid]);
        $DB->delete_records('contentcreator_kcq', ['contentcreatorid' => $ccid]);
        $DB->delete_records('contentcreator_notes', ['contentcreatorid' => $ccid]);
        $DB->delete_records('contentcreator_glossview', ['contentcreatorid' => $ccid]);
    }
}
