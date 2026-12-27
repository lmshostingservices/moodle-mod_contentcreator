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

use mod_contentcreator\local\picture_words;

/**
 * Industry word meanings sent with slide pictures.
 *
 * @package    mod_contentcreator
 * @copyright  2026 LMS-Labs
 * @license    http://www.gnu.org/copyleft/gpl.html GNU GPL v3 or later
 * @covers     \mod_contentcreator\local\picture_words
 */
final class picture_words_test extends \advanced_testcase {
    /**
     * A beauty course that mentions a mask is told it is a skincare mask, not PPE.
     */
    public function test_beauty_mask_is_skincare(): void {
        $p = picture_words::apply([
            'industry' => 'Beauty & Personal Care',
            'unitCode' => 'SHBBNLS007',
            'slideTitle' => 'Match service and finish',
            'slideDescription' => 'Offer a longer booking if the client wants the deluxe exfoliation and mask stages.',
            'requirements' => '',
        ]);
        $this->assertStringContainsString('skincare face mask', $p['requirements']);
        $this->assertStringContainsString('no face shield', $p['requirements']);
    }

    /**
     * Requirements sent as a list keep their items and gain the note at the end.
     */
    public function test_list_requirements_keep_items(): void {
        $p = picture_words::apply([
            'subIndustry' => 'Beauty Therapy',
            'slideTitle' => 'Polish',
            'requirements' => ['Apply two coats'],
        ]);
        $this->assertSame('Apply two coats', $p['requirements'][0]);
        $this->assertStringContainsString('nail polish', $p['requirements'][1]);
    }

    /**
     * Another industry gets only the camera rule: a mask on a mine site is protective equipment.
     */
    public function test_other_industry_unchanged(): void {
        $in = ['industry' => 'Mining', 'slideTitle' => 'Dust control', 'slideDescription' => 'Wear a P2 mask.',
            'requirements' => ''];
        $out = picture_words::apply($in);
        $this->assertSame(picture_words::CAMERA_RULE, $out['requirements']);
        $this->assertStringNotContainsString('skincare', $out['requirements']);
    }

    /**
     * Every picture asks for props held naturally, with an over-the-shoulder view when a document matters.
     */
    public function test_camera_rule_always_sent(): void {
        $p = picture_words::apply(['industry' => 'Transport', 'slideTitle' => 'Pre-start checklist',
            'requirements' => ['Show the driver']]);
        $this->assertSame('Show the driver', $p['requirements'][0]);
        $this->assertStringContainsString('over the shoulder', $p['requirements'][1]);
        $this->assertStringContainsString('never turned to face the camera', $p['requirements'][1]);
        $this->assertStringContainsString('No vignette', $p['requirements'][1]);
        $this->assertStringContainsString('same brightness right out to all four edges', $p['requirements'][1]);
        $this->assertStringContainsString('Nobody wears a hard hat', $p['requirements'][1]);
        $this->assertStringContainsString('never on the sides of a hard hat', $p['requirements'][1]);
    }
}
