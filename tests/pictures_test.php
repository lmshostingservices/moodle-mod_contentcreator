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

use mod_contentcreator\local\pictures;

/**
 * Tests for the background picture requests.
 *
 * @package    mod_contentcreator
 * @copyright  2026 LMS Hosting Services
 * @license    http://www.gnu.org/copyleft/gpl.html GNU GPL v3 or later
 * @covers     \mod_contentcreator\local\pictures
 */
final class pictures_test extends \advanced_testcase {
    /**
     * A card whose title is an empty string takes the slide's title (16.4.51: every Casey picture failed with
     * "slide has no title" because ?? does not skip an empty string).
     */
    public function test_request_uses_slide_title_when_card_title_is_empty(): void {
        $this->resetAfterTest();
        $manifest = ['topics' => [['sections' => [[
            'id' => '1.2',
            'title' => 'Discuss requirements with the client',
            'cards' => [['cardType' => 'hook-scenario', 'title' => '', 'sceneParts' => [
                ['title' => 'The setting', 'content' => 'A client arrives for a pedicure.'],
                ['title' => 'The details', 'content' => 'She mentions sore feet.'],
            ]]],
        ]]]]];
        $data = pictures::request($manifest, ['t' => 0, 's' => 0, 'k' => 0, 'side' => '', 'part' => 0], 1);
        $this->assertNotNull($data);
        $this->assertSame('Discuss requirements with the client', $data['slideTitle']);

        $manifest['topics'][0]['sections'][0]['title'] = '';
        $this->assertNull(pictures::request($manifest, ['t' => 0, 's' => 0, 'k' => 0, 'side' => '', 'part' => 0], 1));
    }
}
