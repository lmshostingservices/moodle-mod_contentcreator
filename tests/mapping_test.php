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

use mod_contentcreator\local\mapping;

/**
 * Tests for the unit mapping.
 *
 * @package    mod_contentcreator
 * @copyright  2026 LMS Hosting Services
 * @license    http://www.gnu.org/copyleft/gpl.html GNU GPL v3 or later
 * @covers     \mod_contentcreator\local\mapping
 */
final class mapping_test extends \advanced_testcase {
    /**
     * The unit service's reply becomes code => text lists, whatever shape each item has.
     */
    public function test_parse_unit(): void {
        $u = mapping::parse_unit([
            'title' => 'Conduct excavator operations',
            'knowledgeEvidence' => [
                'Site plans and drawings',
                ['text' => 'Underground services'],
                ['code' => 'KE7', 'text' => 'Ground types'],
            ],
            'performanceEvidence' => [['description' => 'Plan two excavations']],
            'foundationSkills' => [],
            'assessmentConditions' => ['A workplace or simulated environment', ''],
        ]);
        $this->assertSame('Conduct excavator operations', $u['title']);
        $this->assertSame(['KE1' => 'Site plans and drawings', 'KE2' => 'Underground services', 'KE7' => 'Ground types'], $u['ke']);
        $this->assertSame(['PE1' => 'Plan two excavations'], $u['pe']);
        $this->assertSame([], $u['fs']);
        $this->assertSame(['A workplace or simulated environment'], $u['ac']);
    }

    /**
     * The CSV has one row per item, a header first, and says where each is taught.
     */
    public function test_csv_rows(): void {
        $page = ['topic' => 'Plans', 'topicn' => 1, 'page' => 'Read the drawings', 'pagen' => 2, 'slides' => 6];
        $rows = mapping::csv_rows([
            'pcs' => [
                ['code' => '1.1', 'text' => 'Access documentation', 'pages' => [$page], 'questions' => ['single', 'flip_cards']],
                ['code' => '1.2', 'text' => 'Confirm requirements', 'pages' => [], 'questions' => []],
            ],
            'groups' => ['ke' => [['code' => 'KE1', 'text' => '', 'pages' => [$page]]], 'pe' => [], 'fs' => []],
            'ac' => ['Simulated environment'],
        ]);
        $this->assertCount(5, $rows);
        $this->assertSame('PC 1.1', $rows[1][1]);
        $this->assertSame('Topic 1.2 · Read the drawings · 6 slides', $rows[1][3]);
        $one = ['topic' => 'Plans', 'topicn' => 3, 'page' => 'Plans', 'pagen' => 0, 'slides' => 0];
        $this->assertSame('Topic 3 · Plans', mapping::place($one));
        $this->assertSame(2, $rows[1][4]);
        $this->assertSame(get_string('map_gap', 'mod_contentcreator'), $rows[2][5]);
        $this->assertSame('KE1', $rows[3][1]);
        $this->assertSame('AC1', $rows[4][1]);
    }
}
