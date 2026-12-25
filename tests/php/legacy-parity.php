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

/**
 * 16.4.0: the server's port of Flip & Learn and Category Sort must give exactly what player5.js gave.
 *
 * The fixture is a real page (Harbourline, PC 1.1) with the flip fronts and sort items the live player
 * rendered from it on 25 Dec 2026. Run by tests/js/test-legacy-conversion-parity.js.
 *
 * @package    mod_contentcreator
 * @copyright  2026 LMS-Labs
 * @license    http://www.gnu.org/copyleft/gpl.html GNU GPL v3 or later
 */

namespace {
    // phpcs:disable PSR1.Classes.ClassDeclaration.MultipleClasses
    if (!defined('MOODLE_INTERNAL')) {
        define('MOODLE_INTERNAL', true); // phpcs:ignore moodle.Files.MoodleInternal.MoodleInternalGlobalState
    }

    /**
     * Minimal stand-in for the one Moodle function the harvest uses, so this runs without Moodle.
     */
    class core_text {
        /**
         * Convert text between character sets.
         *
         * @param string $s text
         * @param string $from source character set
         * @param string $to target character set
         * @return string
         */
        public static function convert($s, $from, $to) {
            return mb_convert_encoding($s, strtoupper($to), strtoupper($from));
        }
    }
}

namespace mod_contentcreator\local\kc {
    require(__DIR__ . '/../../classes/local/kc/legacy.php');

    $d = json_decode(file_get_contents(__DIR__ . '/../fixtures/legacy-harbourline-1.1.json'), true);
    $gotflip = array_column(legacy::flip_items($d['section']), 'front');
    $gotsort = array_column(legacy::sort_items($d['section']), 'text');
    $wantflip = array_map(function ($s) {
        return preg_replace('/^Tap to reveal/', '', $s);
    }, $d['rendered']['flips']);
    $wantsort = $d['rendered']['sorts'];

    $flipok = $gotflip === $wantflip;
    $sortok = $gotsort === $wantsort;
    echo 'FLIP  ' . ($flipok ? 'MATCH' : 'DIFFER') . ' (' . count($gotflip) . ' vs ' . count($wantflip) . ")\n";
    echo 'SORT  ' . ($sortok ? 'MATCH (same items, same order)' : 'DIFFER') . ' (' . count($gotsort) . ' vs '
        . count($wantsort) . ")\n";
    if (!$flipok) {
        echo 'server: ' . json_encode($gotflip) . "\nplayer: " . json_encode($wantflip) . "\n";
    }
    if (!$sortok) {
        echo 'server: ' . json_encode($gotsort) . "\nplayer: " . json_encode($wantsort) . "\n";
    }
    exit(($flipok && $sortok) ? 0 : 1);
}
