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

use mod_contentcreator\local\kc\legacy;
use mod_contentcreator\local\kc\store;

/**
 * 16.4.0: removes browser print headers and footers that were pasted in with the source text.
 *
 * A web page printed to PDF carries a header ("5/5/26, 2:45 PM Excavator Operations Preparation") and a footer
 * (the page address and "7/49") on every page. Copying text out of such a PDF brings them along, and the
 * generator then wrote them into titles, card text, feedback and voiceover scripts: 143 times in the Harbourline
 * course alone (found live, 25 Dec 2026). The same patterns run in the builder (cc-state.js stripPrintJunk) so new
 * courses never get them.
 *
 * Voiceover scripts are left alone here: the player re-records a narration as soon as its script changes, which
 * costs credits, so pages whose narration still holds a header are listed for the teacher, who decides
 * (Jamie, 25 Dec 2026). clean_voice() is what the teacher's button runs.
 *
 * @package    mod_contentcreator
 * @copyright  2026 LMS-Labs
 * @license    http://www.gnu.org/copyleft/gpl.html GNU GPL v3 or later
 */
class printjunk {
    /** @var string A header (date, time, page title) and footer (address, then page n/m), anywhere in the text. */
    const HEADER = '~[ \t]*\d{1,2}/\d{1,2}/\d{2,4},\s*\d{1,2}:\d{2}(?:\s*[AaPp]\.?[Mm]\.?)?[ \t]+[^\n]{0,160}?\s*' .
        'https?://\S+(?:\s[a-z]{2,6}/\S*)?(?:\s+\d{1,4}\s*/\s*\d{1,4})?[ \t]*\n?~u';

    /** @var string The same header cut off at the end of a string (a shortened flip card, a clipped title). */
    const TAIL = '~\s*\d{1,2}/\d{1,2}/\d{2,4},\s*\d{1,2}:\d{2}(?:\s*[AaPp]\.?[Mm]\.?)?[ \t]+[^\n]{0,160}?\s*' .
        'https?://\S*(?:\s[a-z]{2,6}/\S*)?\s*$~u';

    /** @var string 16.4.2: ChatGPT document chrome: the title, the same title cut short with "(…", then "Document". */
    const CHATCHROME = '~(^|\s)(\S[^\n]{2,80}?)[ \t]*\n[ \t]*\2[ \t]*\((?:…|\.\.\.)[^\n]*\n[ \t]*Document\b[ \t]*~u';

    /** @var string 16.4.2: a stray ChatGPT file name ("ChatGPT-Prompt-VET (1)"). */
    const CHATFILE = '~[ \t]*\bChatGPT-[A-Za-z0-9][\w-]*(?: \(\d+\))?(?:\((?:…|\.\.\.))?~u';

    /** @var string 16.4.2: a PDF page number on a line of its own ("Page 3 of 12", "7/49", "Page 4"). */
    const PAGELINE = '~^[ \t]*(?:page[ \t]+)?\d{1,4}[ \t]*(?:/|of)[ \t]*\d{1,4}[ \t]*$|^[ \t]*page[ \t]+\d{1,4}[ \t]*$~imu';

    /** @var string Key in the manifest listing the pages whose narration still holds a header. */
    const VOICEKEY = 'printJunkVoice';

    /**
     * Remove print headers and footers from one string.
     *
     * @param string $s
     * @return string
     */
    public static function strip(string $s): string {
        $out = $s;
        if (strpos($out, '://') !== false && preg_match('~\d{1,2}:\d{2}~', $out)) {
            $out = (string)preg_replace(self::HEADER, ' ', $out);
            $out = (string)preg_replace(self::TAIL, '', $out);
        }
        if (strpos($out, 'ChatGPT-') !== false || preg_match('~\n[ \t]*Document\b~', $out)) {
            $out = (string)preg_replace(self::CHATCHROME, '$1', $out);
            if (strpos($out, 'ChatGPT-') !== false) {
                $out = (string)preg_replace(self::CHATFILE, '', $out);
                $out = (string)preg_replace('~(^|\n)[ \t]*Document[ \t]*(?=\n|$)~u', '$1', $out);
            }
        }
        if (preg_match('~\d~', $out) && strpos($out, "\n") !== false) {
            $out = (string)preg_replace(self::PAGELINE, '', $out);
        }
        if ($out === '' && $s !== '') {
            return $s;
        }
        if ($out === $s) {
            return $s;
        }
        $out = preg_replace('~[ \t]{2,}~', ' ', $out);
        return trim((string)preg_replace('~\n{3,}~', "\n\n", (string)$out));
    }

    /**
     * Whether a manifest key holds narration (left for the teacher to clean).
     *
     * @param string $key
     * @return bool
     */
    protected static function is_voice_key(string $key): bool {
        return stripos($key, 'voiceover') !== false;
    }

    /**
     * Clean every string in a value, skipping or including narration.
     *
     * @param mixed $v
     * @param bool $voice true to clean narration only, false to clean everything but narration
     * @param int $n incremented for every string changed
     * @param bool $invoice true when inside a narration key
     * @return mixed
     */
    protected static function walk($v, bool $voice, int &$n, bool $invoice = false) {
        if (is_string($v)) {
            if ($invoice !== $voice) {
                return $v;
            }
            $c = self::strip($v);
            if ($c !== $v) {
                $n++;
            }
            return $c;
        }
        if (is_array($v)) {
            foreach ($v as $k => $x) {
                $v[$k] = self::walk($x, $voice, $n, $invoice || (is_string($k) && self::is_voice_key($k)));
            }
        }
        return $v;
    }

    /**
     * Whether any narration in a page still holds a header.
     *
     * @param array $s
     * @return bool
     */
    protected static function voice_dirty(array $s): bool {
        $n = 0;
        self::walk($s, true, $n);
        return $n > 0;
    }

    /**
     * Clean one course: its text, its converted questions and any question text. Narration is listed, not changed.
     *
     * @param \stdClass $cc The contentcreator record.
     * @return array ['strings' => int, 'questions' => int, 'voice' => int pages whose narration still needs it]
     */
    public static function clean(\stdClass $cc): array {
        global $DB;
        $result = ['strings' => 0, 'questions' => 0, 'voice' => 0];
        $manifest = store::manifest($cc);
        if (!$manifest || empty($manifest['topics'])) {
            return $result;
        }
        $n = 0;
        $cleaned = self::walk($manifest, false, $n);
        $voice = [];
        foreach ((array)$cleaned['topics'] as $t) {
            foreach ((array)($t['sections'] ?? []) as $s) {
                if (is_array($s) && !empty($s['id']) && self::voice_dirty($s)) {
                    $voice[] = (string)$s['id'];
                }
            }
        }
        $result['voice'] = count($voice);

        $tx = $DB->start_delegated_transaction();
        if ($n > 0 || $voice) {
            self::backup($cc);
            if ($voice) {
                $cleaned[self::VOICEKEY] = $voice;
            } else {
                unset($cleaned[self::VOICEKEY]);
            }
            self::save($cc, $cleaned);
        }
        $result['strings'] = $n;
        $result['questions'] = self::clean_questions($cc, $cleaned);
        $tx->allow_commit();
        return $result;
    }

    /**
     * Clean the knowledge check questions of a course. Converted Flip & Learn and Category Sort questions are
     * harvested again from the cleaned page, so a card cut short at a header reads as a whole sentence again.
     *
     * @param \stdClass $cc
     * @param array $manifest The cleaned manifest.
     * @return int How many questions changed.
     */
    protected static function clean_questions(\stdClass $cc, array $manifest): int {
        global $DB;
        $rebuilt = [];
        $sections = [];
        foreach ((array)$manifest['topics'] as $t) {
            foreach ((array)($t['sections'] ?? []) as $s) {
                if (is_array($s) && !empty($s['id'])) {
                    $sections[(string)$s['id']] = $s;
                }
            }
        }
        foreach ((array)($manifest['activitySettings']['legacyMap'] ?? []) as $sid => $entry) {
            if (!isset($sections[$sid])) {
                continue;
            }
            foreach (['flip' => 'flip_cards', 'sort' => 'category_sort'] as $key => $type) {
                $id = (int)($entry[$key] ?? 0);
                if ($id) {
                    $rebuilt[$id] = legacy::harvest_question($type, $sections[$sid]);
                }
            }
        }
        $changed = 0;
        $rows = $DB->get_records('contentcreator_kcq', ['contentcreatorid' => $cc->id], '', 'id, qtype, questionjson');
        foreach ($rows as $row) {
            $q = json_decode((string)$row->questionjson, true);
            if (!is_array($q)) {
                continue;
            }
            $new = $q;
            $fresh = $rebuilt[(int)$row->id] ?? null;
            if ($fresh && self::same_shape($q, $fresh)) {
                // Keep the question's own heading and settings; take the cleaned cards or items.
                foreach (['cards', 'items', 'categories'] as $k) {
                    if (isset($fresh[$k])) {
                        $new[$k] = $fresh[$k];
                    }
                }
            }
            $n = 0;
            $new = self::walk($new, false, $n);
            if ($new !== $q) {
                $DB->set_field('contentcreator_kcq', 'questionjson', json_encode($new), ['id' => $row->id]);
                $changed++;
            }
        }
        return $changed;
    }

    /**
     * A harvested question replaces stored cards or items only when it has the same ids, so a learner's recorded
     * answer still points at the same card or item.
     *
     * @param array $old
     * @param array $new
     * @return bool
     */
    protected static function same_shape(array $old, array $new): bool {
        foreach (['cards', 'items'] as $k) {
            if (isset($old[$k]) || isset($new[$k])) {
                $a = array_column((array)($old[$k] ?? []), 'id');
                $b = array_column((array)($new[$k] ?? []), 'id');
                if ($a !== $b) {
                    return false;
                }
            }
        }
        return true;
    }

    /**
     * The teacher's button: clean the narration of the listed pages. The player then records those narrations
     * again the next time each one plays, because the script changed.
     *
     * @param \stdClass $cc
     * @return int How many pages were cleaned.
     */
    public static function clean_voice(\stdClass $cc): int {
        $manifest = store::manifest($cc);
        $ids = array_map('strval', (array)($manifest[self::VOICEKEY] ?? []));
        if (!$ids) {
            return 0;
        }
        self::backup($cc);
        $done = 0;
        foreach ((array)$manifest['topics'] as $ti => $t) {
            foreach ((array)($t['sections'] ?? []) as $si => $s) {
                if (is_array($s) && in_array((string)($s['id'] ?? ''), $ids, true)) {
                    $n = 0;
                    $manifest['topics'][$ti]['sections'][$si] = self::walk($s, true, $n);
                    $done += $n > 0 ? 1 : 0;
                }
            }
        }
        unset($manifest[self::VOICEKEY]);
        self::save($cc, $manifest);
        return $done;
    }

    /**
     * Pages whose narration still holds a header.
     *
     * @param array $manifest
     * @return string[]
     */
    public static function voice_pending(array $manifest): array {
        return array_values(array_map('strval', (array)($manifest[self::VOICEKEY] ?? [])));
    }

    /**
     * Keep the course as it was before cleaning, in the activity's own file area, so the change can be undone.
     *
     * @param \stdClass $cc
     */
    protected static function backup(\stdClass $cc): void {
        $cm = get_coursemodule_from_instance('contentcreator', $cc->id, $cc->course, false, IGNORE_MISSING);
        if (!$cm || empty($cc->manifestjson)) {
            return;
        }
        $fs = get_file_storage();
        $fs->create_file_from_string([
            'contextid' => \context_module::instance($cm->id)->id,
            'component' => 'mod_contentcreator',
            'filearea' => 'printjunkbackup',
            'itemid' => 0,
            'filepath' => '/',
            'filename' => 'manifest-' . time() . '-' . random_string(6) . '.txt',
        ], (string)$cc->manifestjson);
    }

    /**
     * Save a manifest back to the course record.
     *
     * @param \stdClass $cc
     * @param array $manifest
     */
    protected static function save(\stdClass $cc, array $manifest): void {
        global $DB;
        $packed = \mod_contentcreator\manifest_storage::compress(json_encode($manifest));
        $DB->set_field('contentcreator', 'manifestjson', $packed, ['id' => $cc->id]);
        $cc->manifestjson = $packed;
    }
}
