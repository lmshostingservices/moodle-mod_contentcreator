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

namespace mod_contentcreator;

use mod_contentcreator\local\voiceurl;

/**
 * Tests for the narration link stamp (16.4.48).
 *
 * @package    mod_contentcreator
 * @category   test
 * @copyright  2026 LMS Hosting Services
 * @license    http://www.gnu.org/copyleft/gpl.html GNU GPL v3 or later
 * @covers     \mod_contentcreator\local\voiceurl
 */
final class voiceurl_test extends \basic_testcase {
    /**
     * A narration link gets the stamp of its file; an old stamp is replaced; other links are left alone.
     */
    public function test_stamp(): void {
        $h = ['voiceover_1.4.ogg' => 'abcdef1234567890'];
        $base = 'https://x.test/pluginfile.php/5/mod_contentcreator/voiceovers/9/voiceover_1.4.ogg';
        $this->assertSame($base . '?v=abcdef12', voiceurl::stamp_url($base, $h));
        $this->assertSame($base . '?v=abcdef12', voiceurl::stamp_url($base . '?v=00000000', $h));
        $this->assertSame($base . '?forcedownload=1&v=abcdef12', voiceurl::stamp_url($base . '?v=00000000&forcedownload=1', $h));
        $this->assertSame('https://x.test/other.ogg', voiceurl::stamp_url('https://x.test/other.ogg', $h));
        $other = 'https://x.test/pluginfile.php/5/mod_contentcreator/voiceovers/9/voiceover_2.1.ogg';
        $this->assertSame($other, voiceurl::stamp_url($other, $h));
        $tree = voiceurl::stamp_tree(['topics' => [['sections' => [['voiceoverUrl' => $base, 'title' => $base]]]]], $h);
        $this->assertSame($base . '?v=abcdef12', $tree['topics'][0]['sections'][0]['voiceoverUrl']);
        $this->assertSame($base, $tree['topics'][0]['sections'][0]['title']);
    }
}
