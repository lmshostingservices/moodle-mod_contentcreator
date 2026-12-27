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
     * A card whose title is an empty string takes the slide's title (16.4.51: every picture failed with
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

    /**
     * 16.4.62: only activities a teacher opened recently are redrawn, and only while the site setting is on.
     *
     * @covers \mod_contentcreator\local\pictures::active
     */
    public function test_redraw_only_for_recently_opened_activities(): void {
        $this->resetAfterTest();
        $this->assertTrue(pictures::enabled());
        $this->assertFalse(pictures::active(42));
        pictures::mark_teacher_open(42);
        $this->assertTrue(pictures::active(42));
        $this->assertFalse(pictures::active(43));
        set_config('teacheropens', json_encode([42 => time() - 15 * DAYSECS]), 'mod_contentcreator');
        $this->assertFalse(pictures::active(42));
        set_config('bgpictures', 0, 'mod_contentcreator');
        $this->assertFalse(pictures::enabled());
    }

    /**
     * 16.4.62: queueing a dormant activity adds no task.
     *
     * @covers \mod_contentcreator\local\pictures::queue
     */
    public function test_queue_skips_dormant_activity(): void {
        global $DB;
        $this->resetAfterTest();
        pictures::queue(77);
        $this->assertEquals(0, $DB->count_records('task_adhoc', ['classname' => '\\mod_contentcreator\\task\\redraw_pictures']));
        pictures::mark_teacher_open(77);
        pictures::queue(77);
        $this->assertEquals(1, $DB->count_records('task_adhoc', ['classname' => '\\mod_contentcreator\\task\\redraw_pictures']));
    }
}
