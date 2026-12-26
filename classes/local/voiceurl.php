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
 * 16.4.48: narration links carry a stamp of the file they point at.
 *
 * A re-recorded clip keeps its file name (voiceover_<section>.ogg), so the link never changed. A web server or proxy
 * that cached an answer for that link kept serving it: on moodle.cbplugins.com nginx kept answering one clip with a
 * cached "503 Service Temporarily Unavailable" while the file itself was fine (26 Dec 2026), so that topic had no
 * voice. With ?v=<first 8 characters of the file's content hash> the link changes whenever the audio does, and a
 * stale answer for the old link is never used.
 *
 * @package    mod_contentcreator
 * @copyright  2026 LMS Hosting Services
 * @license    http://www.gnu.org/copyleft/gpl.html GNU GPL v3 or later
 */
class voiceurl {
    /** @var string The narration file area. */
    const AREA = 'voiceovers';

    /**
     * Stamp one narration link, replacing any stamp it already has.
     *
     * @param string $url The link.
     * @param array $hashes File name to content hash, for the activity's narration files.
     * @return string The link with ?v= (or &v=) set, or unchanged when it is not one of these files.
     */
    public static function stamp_url(string $url, array $hashes): string {
        if (strpos($url, '/mod_contentcreator/' . self::AREA . '/') === false) {
            return $url;
        }
        $clean = preg_replace('/([?&])v=[0-9a-f]{8}(&|$)/', '$1', $url);
        $clean = rtrim($clean, '?&');
        $name = rawurldecode(basename((string)parse_url($clean, PHP_URL_PATH)));
        if (!isset($hashes[$name])) {
            return $clean;
        }
        return $clean . (strpos($clean, '?') === false ? '?' : '&') . 'v=' . substr($hashes[$name], 0, 8);
    }

    /**
     * Stamp every narration link in a manifest.
     *
     * @param mixed $node The decoded manifest, or part of it.
     * @param array $hashes File name to content hash.
     * @return mixed The same structure with narration links stamped.
     */
    public static function stamp_tree($node, array $hashes) {
        if (!is_array($node)) {
            return $node;
        }
        foreach ($node as $k => $v) {
            if (is_string($v) && is_string($k) && stripos($k, 'voiceoverurl') !== false) {
                $node[$k] = self::stamp_url($v, $hashes);
            } else if (is_array($v)) {
                $node[$k] = self::stamp_tree($v, $hashes);
            }
        }
        return $node;
    }

    /**
     * File name to content hash for an activity's narration files.
     *
     * @param \context $context The activity context.
     * @param int $cmid The course module id (the file item id).
     * @return array
     */
    public static function hashes(\context $context, int $cmid): array {
        $out = [];
        $files = get_file_storage()->get_area_files($context->id, 'mod_contentcreator', self::AREA, $cmid, 'id', false);
        foreach ($files as $f) {
            $out[$f->get_filename()] = $f->get_contenthash();
        }
        return $out;
    }
}
