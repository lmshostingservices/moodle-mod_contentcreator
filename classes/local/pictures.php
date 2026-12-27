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

/**
 * Square pictures for every slide and every text card, drawn on the server before anyone plays the course.
 *
 * 16.4.12 (Jamie, 25 Dec 2026, "we should be redrawing the images before the course plays"): the redraw runs as a
 * background task (cron), one picture at a time, instead of in a teacher's browser. Each request carries a one-time
 * reference, which the LMS Labs server treats as a first picture, so it costs the teacher nothing.
 *
 * @package    mod_contentcreator
 * @copyright  2026 LMS-Labs
 * @license    http://www.gnu.org/copyleft/gpl.html GNU GPL v3 or later
 */
class pictures {
    /** @var string The LMS Labs picture service. */
    const API = 'https://lms-labs.com/api/moodle/content-creator/generate-image';

    /** @var string Why the last draw() did not save a picture, for the task log. */
    public static $lasterror = '';

    /** @var string[] Card types that are never shown with a picture. */
    const NOPICTURE = ['decision-point', 'key-takeaways'];

    /**
     * A paragraph split into sentence beats, exactly as the player's splitIntoBeats() does.
     *
     * @param string $text
     * @return string[]
     */
    public static function beats(string $text): array {
        $raw = trim(preg_replace('/\s{2,}/u', ' ', preg_replace('/[\r\n]+/u', ' ', $text)));
        $parts = preg_split('/\.\s+(?=[A-Z\x{201C}\x{2018}"\'])/u', $raw);
        $beats = [];
        $n = count($parts);
        foreach ($parts as $i => $part) {
            $s = trim($part);
            if ($s === '') {
                continue;
            }
            if ($i < $n - 1 && !preg_match('/[.!?]$/u', $s)) {
                $s .= '.';
            }
            if (\core_text::strlen($s) > 12) {
                $beats[] = $s;
            }
        }
        if (count($beats) <= 1) {
            $exc = preg_split('/[!?]\s+(?=[A-Z])/u', $raw);
            if (count($exc) >= 2) {
                $beats = array_values(array_filter(array_map('trim', $exc), function ($p) {
                    return \core_text::strlen($p) > 12;
                }));
            }
        }
        return count($beats) >= 2 ? $beats : [$raw];
    }

    /**
     * The text cards a slide shows, in screen order (mirror of CcCardSlots.textParts()).
     *
     * @param array $card
     * @return string[]
     */
    public static function text_parts(array $card): array {
        $pick = function ($x) {
            if (is_string($x)) {
                return $x;
            }
            if (!is_array($x)) {
                return '';
            }
            $t = '';
            foreach (['text', 'content', 'description', 'detail', 'body', 'narrative'] as $f) {
                if (!empty($x[$f]) && is_string($x[$f])) {
                    $t = $x[$f];
                    break;
                }
            }
            $title = !empty($x['title']) && is_string($x['title']) ? $x['title'] . '. ' : '';
            return trim($title . $t);
        };
        $list = function ($arr) use ($pick) {
            return array_values(array_filter(array_map($pick, (array)$arr), function ($t) {
                return $t !== '';
            }));
        };
        $type = (string)($card['cardType'] ?? '');
        if ($type === 'mental-model' && !empty($card['steps']) && is_array($card['steps'])) {
            return $list($card['steps']);
        }
        if (
            !empty($card['sceneParts']) && is_array($card['sceneParts'])
                && in_array($type, ['hook-scenario', 'applied-scenario', ''], true)
        ) {
            return $list($card['sceneParts']);
        }
        if ($type === 'concept-explainer' && !empty($card['conceptInsights']) && is_array($card['conceptInsights'])) {
            return $list($card['conceptInsights']);
        }
        if (in_array($type, ['hook-scenario', 'applied-scenario', 'concept-explainer'], true)) {
            foreach (['content', 'bodyText', 'description'] as $f) {
                if (!empty($card[$f]) && is_string($card[$f])) {
                    return self::beats($card[$f]);
                }
            }
        }
        // 16.4.31: each mistake on a mistakes card is a text card with a picture of its own (as the player, up to four).
        if ($type === 'mistakes') {
            $items = (!empty($card['items']) && is_array($card['items'])) ? $card['items']
                : (array)($card['errorItems'] ?? $card['pitfallItems'] ?? []);
            $out = [];
            foreach (array_slice(array_values($items), 0, 4) as $item) {
                if (is_string($item)) {
                    $t = trim($item);
                } else if (is_array($item)) {
                    $m = (string)($item['mistake'] ?? $item['error'] ?? $item['pitfall'] ?? '');
                    $c = (string)($item['consequence'] ?? '');
                    $t = trim($m . ($m !== '' && $c !== '' ? '. ' : '') . $c);
                } else {
                    $t = '';
                }
                if ($t !== '') {
                    $out[] = $t;
                }
            }
            return $out;
        }
        return [];
    }

    /**
     * Is this picture one of the new landscape ones?
     *
     * @param mixed $pic
     * @return bool
     */
    protected static function wide($pic): bool {
        // 16.4.13 (Jamie, 25 Dec 2026, 20:22): pictures are square now; an earlier landscape picture is redrawn.
        // 16.4.49: a picture the teacher removed or chose (uploaded, gallery, redrawn with instructions) is kept.
        if (is_array($pic) && (!empty($pic['removed']) || !empty($pic['chosen']))) {
            return true;
        }
        return is_array($pic) && !empty($pic['url']) && !empty($pic['square']);
    }

    /**
     * Every picture the course still needs, in reading order.
     *
     * @param array $manifest
     * @return array[] Each job: t, s (topic and section index), k (slide), side ('good', 'bad' or ''), part (or -1).
     */
    public static function todo(array $manifest): array {
        $jobs = [];
        foreach ((array)($manifest['topics'] ?? []) as $t => $topic) {
            foreach ((array)($topic['sections'] ?? []) as $s => $section) {
                if (
                    !is_array($section) || ($section['slideType'] ?? '') === 'activity'
                        || empty($section['cards']) || empty($section['id'])
                ) {
                    continue;
                }
                foreach ((array)$section['cards'] as $k => $card) {
                    if (!is_array($card) || !empty($card['failed']) || in_array($card['cardType'] ?? '', self::NOPICTURE, true)) {
                        continue;
                    }
                    if (!empty($card['goodItems']) && !empty($card['badItems'])) {
                        if (!self::wide($card['image'] ?? null)) {
                            $jobs[] = ['t' => $t, 's' => $s, 'k' => $k, 'side' => 'good', 'part' => -1];
                        }
                        if (!self::wide($card['imageBad'] ?? null)) {
                            $jobs[] = ['t' => $t, 's' => $s, 'k' => $k, 'side' => 'bad', 'part' => -1];
                        }
                        continue;
                    }
                    $parts = self::text_parts($card);
                    if (count($parts) >= 2) {
                        foreach ($parts as $i => $unused) {
                            if (!self::wide($card['partImages'][$i] ?? null)) {
                                $jobs[] = ['t' => $t, 's' => $s, 'k' => $k, 'side' => '', 'part' => $i];
                            }
                        }
                    } else if (!self::wide($card['image'] ?? null)) {
                        $jobs[] = ['t' => $t, 's' => $s, 'k' => $k, 'side' => '', 'part' => -1];
                    }
                }
            }
        }
        return $jobs;
    }

    /**
     * Keep pictures the server has drawn when a browser saves an older copy of the course (one loaded before they
     * arrived). A picture is only kept while the words it was drawn for are unchanged.
     *
     * @param array $incoming The manifest being saved.
     * @param array $stored The manifest in the database.
     * @return array The manifest to save.
     */
    public static function keep(array $incoming, array $stored): array {
        $old = [];
        foreach ((array)($stored['topics'] ?? []) as $topic) {
            foreach ((array)($topic['sections'] ?? []) as $section) {
                if (is_array($section) && !empty($section['id']) && !empty($section['cards'])) {
                    $old[(string)$section['id']] = (array)$section['cards'];
                }
            }
        }
        if (!$old || empty($incoming['topics']) || !is_array($incoming['topics'])) {
            return $incoming;
        }
        foreach ($incoming['topics'] as $t => $topic) {
            if (empty($topic['sections']) || !is_array($topic['sections'])) {
                continue;
            }
            foreach ($topic['sections'] as $s => $section) {
                $id = is_array($section) ? (string)($section['id'] ?? '') : '';
                if ($id === '' || empty($old[$id]) || empty($section['cards']) || !is_array($section['cards'])) {
                    continue;
                }
                foreach ($section['cards'] as $k => $card) {
                    $was = $old[$id][$k] ?? null;
                    if (!is_array($card) || !is_array($was)) {
                        continue;
                    }
                    $sametitle = (string)($card['title'] ?? '') === (string)($was['title'] ?? '');
                    foreach (['image', 'imageBad'] as $f) {
                        if ($sametitle && self::wide($was[$f] ?? null) && !self::wide($card[$f] ?? null)) {
                            $card[$f] = $was[$f];
                        }
                    }
                    if (!empty($was['partImages']) && self::text_parts($card) === self::text_parts($was)) {
                        $now = is_array($card['partImages'] ?? null) ? $card['partImages'] : [];
                        foreach ((array)$was['partImages'] as $i => $pic) {
                            if (self::wide($pic) && !self::wide($now[$i] ?? null)) {
                                $now[$i] = $pic;
                            }
                        }
                        ksort($now);
                        $card['partImages'] = $now;
                    }
                    $incoming['topics'][$t]['sections'][$s]['cards'][$k] = $card;
                }
            }
        }
        return $incoming;
    }

    /** @var int 16.4.62: the background redraw only works on activities a teacher opened within this many days. */
    const ACTIVEDAYS = 14;

    /**
     * 16.4.62 (Jamie, 27 Dec 2026, ~$500 of picture charges): is the background redraw switched on for this site?
     * On by default; an administrator can switch it off on the plugin settings page.
     *
     * @return bool
     */
    public static function enabled(): bool {
        $v = get_config('mod_contentcreator', 'bgpictures');
        return $v === false || $v === null || (string)$v !== '0';
    }

    /**
     * 16.4.62: note that a teacher opened (or saved) this activity, so its pictures may be redrawn in the background.
     * Before this, upgrades queued every activity on the site, so dormant courses nobody opens were redrawn in full.
     *
     * @param int $ccid
     */
    public static function mark_teacher_open(int $ccid): void {
        $all = json_decode((string)get_config('mod_contentcreator', 'teacheropens'), true);
        $all = is_array($all) ? $all : [];
        $now = time();
        if (!empty($all[$ccid]) && $now - (int)$all[$ccid] < HOURSECS) {
            return;
        }
        $all[$ccid] = $now;
        arsort($all);
        set_config('teacheropens', json_encode(array_slice($all, 0, 300, true)), 'mod_contentcreator');
    }

    /**
     * 16.4.62: has a teacher opened this activity recently enough for its pictures to be redrawn?
     *
     * @param int $ccid
     * @return bool
     */
    public static function active(int $ccid): bool {
        $all = json_decode((string)get_config('mod_contentcreator', 'teacheropens'), true);
        return is_array($all) && !empty($all[$ccid]) && time() - (int)$all[$ccid] < self::ACTIVEDAYS * DAYSECS;
    }

    /**
     * Queue the background redraw for one activity (once: a duplicate request is ignored).
     *
     * @param int $ccid The contentcreator instance id.
     */
    public static function queue(int $ccid): void {
        if (!self::enabled() || !self::active($ccid)) {
            return;
        }
        $task = new \mod_contentcreator\task\redraw_pictures();
        $task->set_custom_data(['ccid' => $ccid]);
        \core\task\manager::queue_adhoc_task($task, true);
    }

    /**
     * Queue the redraw if the saved course still needs pictures.
     *
     * @param int $ccid
     * @param array $manifest
     */
    public static function queue_if_needed(int $ccid, array $manifest): void {
        if (self::todo($manifest)) {
            self::queue($ccid);
        }
    }

    /**
     * The billing key the picture is booked under: the section's own, or a stable one for older courses.
     *
     * @param array $section
     * @param int $cmid
     * @return string
     */
    protected static function billing_key(array $section, int $cmid): string {
        if (!empty($section['billingKey'])) {
            return preg_replace('/[^a-zA-Z0-9_]/', '', (string)$section['billingKey']);
        }
        $id = str_replace('-', '_', preg_replace('/[^a-zA-Z0-9_-]/', '', (string)($section['id'] ?? '')));
        return $id === '' ? '' : 'cc_legacy_' . $cmid . '_' . $id;
    }

    /**
     * The request for one picture, as the player builds it.
     *
     * @param array $manifest
     * @param array $job
     * @param int $cmid
     * @return array|null
     */
    public static function request(array $manifest, array $job, int $cmid): ?array {
        $section = $manifest['topics'][$job['t']]['sections'][$job['s']] ?? null;
        $card = is_array($section) ? ($section['cards'][$job['k']] ?? null) : null;
        if (!is_array($card)) {
            return null;
        }
        $context = is_array($manifest['context'] ?? null) ? $manifest['context'] : [];
        $text = function ($x) {
            if (is_string($x)) {
                return $x;
            }
            foreach (['text', 'behaviour', 'criterion', 'title', 'content', 'description'] as $f) {
                if (is_array($x) && !empty($x[$f]) && is_string($x[$f])) {
                    return $x[$f];
                }
            }
            return '';
        };
        $join = function ($arr) use ($text) {
            return trim(implode(' ', array_filter(array_map($text, (array)$arr))));
        };
        $panels = !empty($card['sceneParts']) ? $card['sceneParts'] : ($card['keyPoints'] ?? []);
        $body = $join($panels);
        if ($job['side'] === 'good') {
            $body = 'Showing the right way: ' . $join($card['goodItems'] ?? []);
        } else if ($job['side'] === 'bad') {
            $body = 'Showing the wrong way, the mistake to avoid: ' . $join($card['badItems'] ?? []);
        }
        if ($body === '') {
            foreach (['bodyText', 'content', 'keyTakeaway', 'description'] as $f) {
                if (!empty($card[$f]) && is_string($card[$f])) {
                    $body = $card[$f];
                    break;
                }
            }
        }
        if ($job['part'] >= 0) {
            $parts = self::text_parts($card);
            $body = 'This picture shows only this point: ' . ($parts[$job['part']] ?? $body);
        }
        // 16.4.51 (26 Dec 2026): older cards carry an empty title (""), and ?? does not skip an empty
        // string, so the slide's own title was never reached and every picture failed with "slide has no title".
        $title = '';
        foreach ([$card['title'] ?? '', $card['heading'] ?? '', $section['title'] ?? '', $section['heading'] ?? ''] as $cand) {
            if (is_string($cand) && trim($cand) !== '') {
                $title = trim($cand);
                break;
            }
        }
        if ($title === '') {
            return null;
        }
        $ref = (string)($section['id'] ?? '') . '-c' . $job['k'] . ($job['side'] === 'bad' ? '-b' : '') .
            ($job['part'] >= 0 ? '-p' . $job['part'] : '') . '-s' . base_convert((string)(time() % 2176782336), 10, 36) .
            random_string(2);
        $str = function ($v) {
            return is_string($v) ? $v : '';
        };
        // 16.4.52: the course industry's meaning of words such as "mask" (a skincare treatment in beauty, not PPE).
        return picture_words::apply([
            'slideTitle' => $title,
            'slideDescription' => \core_text::substr($body, 0, 500),
            'topicTitle' => $str($context['unitTitle'] ?? '') ?: $str($section['title'] ?? ''),
            'unitCode' => $str($context['unitCode'] ?? ''),
            'unitTitle' => $str($context['unitTitle'] ?? ''),
            'industry' => $str($context['industry'] ?? ''),
            'subIndustry' => $str($context['subIndustry'] ?? '') ?: $str($context['industrySector'] ?? ''),
            'workplace' => $str($context['workplace'] ?? ''),
            'jobRole' => $str($context['jobRole'] ?? '') ?: $str($context['jobTitle'] ?? ''),
            'country' => $str($context['country'] ?? '') ?: (get_config('mod_contentcreator', 'country') ?: 'Australia'),
            'state' => $str($context['state'] ?? ''),
            'requirements' => '',
            'route' => $str($context['route'] ?? '') ?: ($str($manifest['mode'] ?? '') ?: 'vet'),
            'scenarioContext' => \core_text::substr($title . '. ' . $body, 0, 600),
            'aspectRatio' => '1:1',
            'subtopicKey' => self::billing_key($section, $cmid),
            'sectionId' => preg_replace('/[^a-zA-Z0-9_\-]/', '', $ref),
        ]);
    }

    /**
     * Draw one picture and store it on the course. Reads the course fresh before writing, so nothing a teacher
     * saved in the meantime is lost.
     *
     * @param \stdClass $cc The contentcreator record.
     * @param \stdClass $cm
     * @param array $job
     * @return bool True when the picture was drawn and saved.
     */
    public static function draw(\stdClass $cc, \stdClass $cm, array $job): bool {
        global $DB;
        $context = \context_module::instance($cm->id);
        $manifest = json_decode(\mod_contentcreator\manifest_storage::decompress((string)$cc->manifestjson), true);
        self::$lasterror = '';
        if (!is_array($manifest)) {
            self::$lasterror = 'course data unreadable';
            return false;
        }
        $data = self::request($manifest, $job, (int)$cm->id);
        if ($data === null) {
            self::$lasterror = 'slide has no title';
            return false;
        }
        $byok = \mod_contentcreator\byok::uses('image');
        if ($byok) {
            $result = \mod_contentcreator\byok::image($data, $context);
        } else {
            // The site's LMS Labs key is kept by local_aiconfig (Central Config); ajax.php loads its library first, and
            // a background task must do the same or it finds no key.
            global $CFG;
            $aiconfiglib = $CFG->dirroot . '/local/aiconfig/lib.php';
            if (file_exists($aiconfiglib)) {
                require_once($aiconfiglib);
            }
            $siteid = function_exists('local_aiconfig_get_siteid') ? local_aiconfig_get_siteid('mod_contentcreator')
                : trim((string)get_config('mod_contentcreator', 'siteid'));
            $apikey = function_exists('local_aiconfig_get_apikey') ? local_aiconfig_get_apikey('mod_contentcreator')
                : trim((string)get_config('mod_contentcreator', 'apikey'));
            if ($siteid === '' || $apikey === '') {
                self::$lasterror = 'no LMS Labs site ID or API key';
                return false;
            }
            $payload = ['siteId' => $siteid, 'apiKey' => $apikey] + $data;
            $logo = \mod_contentcreator\local\clientlogo::payload((int)$cm->id);
            if ($logo !== null) {
                $payload['clientLogo'] = $logo;
            }
            $result = self::call($payload);
        }
        $url = $result['images'][0]['url'] ?? '';
        if (empty($result['success']) || !is_string($url) || $url === '') {
            self::$lasterror = 'picture service: ' . (string)($result['error'] ?? 'no picture returned');
            return false;
        }
        $pic = [
            'url' => $url,
            'prompt' => (string)($result['images'][0]['prompt'] ?? $data['slideTitle']),
            'generatedAt' => gmdate('c'),
            'square' => true,
        ];
        // Write onto the course as it is now, not as it was when the picture was asked for.
        $fresh = $DB->get_record('contentcreator', ['id' => $cc->id], 'id, manifestjson');
        $now = $fresh ? json_decode(\mod_contentcreator\manifest_storage::decompress((string)$fresh->manifestjson), true) : null;
        if (!is_array($now) || !isset($now['topics'][$job['t']]['sections'][$job['s']]['cards'][$job['k']])) {
            self::$lasterror = 'slide no longer exists';
            return false;
        }
        $card = &$now['topics'][$job['t']]['sections'][$job['s']]['cards'][$job['k']];
        $then = $manifest['topics'][$job['t']]['sections'][$job['s']]['cards'][$job['k']];
        if (self::text_parts($card) !== self::text_parts($then) || ($card['title'] ?? '') !== ($then['title'] ?? '')) {
            // The words changed while it was being drawn; the next run draws it for the new words.
            self::$lasterror = 'slide text changed while drawing';
            return false;
        }
        // 16.4.49: never draw over a picture the teacher chose or removed while this one was being drawn.
        $mine = $job['part'] >= 0 ? ($card['partImages'][$job['part']] ?? null) :
            ($job['side'] === 'bad' ? ($card['imageBad'] ?? null) : ($card['image'] ?? null));
        if (is_array($mine) && (!empty($mine['chosen']) || !empty($mine['removed']))) {
            unset($card);
            self::$lasterror = 'teacher chose this picture';
            return true;
        }
        if ($job['part'] >= 0) {
            if (!isset($card['partImages']) || !is_array($card['partImages'])) {
                $card['partImages'] = [];
            }
            $card['partImages'][$job['part']] = $pic;
            ksort($card['partImages']);
        } else if ($job['side'] === 'bad') {
            $card['imageBad'] = $pic;
        } else {
            $card['image'] = $pic;
        }
        unset($card);
        $json = json_encode($now, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
        $packed = \mod_contentcreator\manifest_storage::compress($json);
        $DB->set_field('contentcreator', 'manifestjson', $packed, ['id' => $cc->id]);
        $cc->manifestjson = $packed;
        return true;
    }

    /**
     * Ask the LMS Labs picture service for one picture.
     *
     * @param array $payload
     * @return array The service's answer, or success => false.
     */
    protected static function call(array $payload): array {
        $curl = new \curl();
        $curl->setopt(['CURLOPT_TIMEOUT' => 180, 'CURLOPT_RETURNTRANSFER' => true, 'CURLOPT_SSL_VERIFYPEER' => true]);
        $curl->setHeader(['Content-Type: application/json', 'Accept: application/json']);
        $response = $curl->post(self::API, json_encode($payload));
        $info = $curl->get_info();
        $code = (int)($info['http_code'] ?? 0);
        $data = json_decode((string)$response, true);
        if ($code < 200 || $code >= 300 || !is_array($data)) {
            return ['success' => false, 'error' => is_array($data) ? (string)($data['error'] ?? $code) : (string)$code];
        }
        return $data;
    }
}
