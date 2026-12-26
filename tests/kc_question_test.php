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

use mod_contentcreator\local\kc\question;

/**
 * Server-side marking of knowledge check questions (v16).
 *
 * @package    mod_contentcreator
 * @copyright  2026 LMS Hosting Services
 * @license    http://www.gnu.org/copyleft/gpl.html GNU GPL v3 or later
 * @covers     \mod_contentcreator\local\kc\question
 */
final class kc_question_test extends \basic_testcase {
    /**
     * A single-answer question is marked right and wrong, and the learner copy holds no key.
     */
    public function test_single(): void {
        $q = question::repair(['type' => 'single', 'prompt' => 'Which ID?', 'options' => [
            ['id' => 'a', 'text' => 'Passport', 'correct' => true],
            ['id' => 'b', 'text' => 'Student card', 'correct' => false],
            ['id' => 'c', 'text' => 'Screenshot', 'correct' => false],
        ]]);
        $this->assertNotNull($q);
        $this->assertSame(1.0, (float)question::score($q, ['ids' => ['a']])['fraction']);
        $this->assertSame(0.0, (float)question::score($q, ['ids' => ['b']])['fraction']);
        $this->assertStringNotContainsString('correct', json_encode(question::for_learner($q, 7)));
    }

    /**
     * True or false.
     */
    public function test_true_false(): void {
        $q = question::repair(['type' => 'true_false', 'prompt' => 'P', 'statement' => 'S', 'answer' => true]);
        $this->assertTrue(question::score($q, ['value' => true])['correct']);
        $this->assertFalse(question::score($q, ['value' => false])['correct']);
        $this->assertArrayNotHasKey('answer', question::for_learner($q, 1));
    }

    /**
     * Ordering earns a point for each step in its place, and never starts in the right order.
     */
    public function test_ordering(): void {
        $q = question::repair(['type' => 'ordering', 'prompt' => 'Order', 'steps' => [
            ['id' => 'a', 'text' => 'One'], ['id' => 'b', 'text' => 'Two'], ['id' => 'c', 'text' => 'Three'],
        ]]);
        $this->assertTrue(question::score($q, ['ids' => ['a', 'b', 'c']])['correct']);
        $part = question::score($q, ['ids' => ['a', 'c', 'b']]);
        $this->assertFalse($part['correct']);
        $this->assertEqualsWithDelta(1 / 3, (float)$part['fraction'], 0.001);
        $this->assertTrue((bool)$part['parts']['a']);
        for ($seed = 1; $seed < 20; $seed++) {
            $ids = array_column(question::for_learner($q, $seed)['steps'], 'id');
            $this->assertNotSame(['a', 'b', 'c'], $ids);
        }
    }

    /**
     * Choose all that apply earns a point for each right pick, loses one for each wrong pick.
     */
    public function test_multiple_partial_credit(): void {
        $q = question::repair(['type' => 'multiple', 'prompt' => 'P', 'options' => [
            ['id' => 'a', 'text' => 'A', 'correct' => true], ['id' => 'b', 'text' => 'B', 'correct' => true],
            ['id' => 'c', 'text' => 'C', 'correct' => false], ['id' => 'd', 'text' => 'D', 'correct' => false],
        ]]);
        $this->assertTrue(question::score($q, ['ids' => ['a', 'b']])['correct']);
        $half = question::score($q, ['ids' => ['a']]);
        $this->assertFalse($half['correct']);
        $this->assertEqualsWithDelta(0.5, (float)$half['fraction'], 0.001);
        $this->assertSame(0.0, (float)question::score($q, ['ids' => ['a', 'c', 'd']])['fraction']);
        $this->assertFalse(question::score($q, ['ids' => ['a', 'b', 'c']])['correct']);
    }

    /**
     * Quality gates catch the faults spot checks found.
     */
    public function test_quality_gates(): void {
        $bad = question::repair(['type' => 'single', 'prompt' => 'Which is a harness?', 'feedbackCorrect' => 'Yes',
            'feedbackIncorrect' => 'No', 'options' => [
                ['id' => 'a', 'text' => 'A harness', 'correct' => true], ['id' => 'b', 'text' => 'All of the above'],
            ]]);
        $codes = array_column(\mod_contentcreator\local\kc\quality::check($bad), 'code');
        $this->assertContains('allabove', $codes);
        $risk = question::repair(['type' => 'risk_matrix', 'prompt' => 'Rate', 'hazard' => 'Slurring regular',
            'risk' => 'Harm to the patron', 'likelihood' => 4, 'consequence' => 4, 'feedbackCorrect' => 'That is a low risk.',
            'feedbackIncorrect' => 'It is high risk.']);
        $this->assertContains('ratingmismatch', array_column(\mod_contentcreator\local\kc\quality::check($risk), 'code'));
        $noriskq = question::repair(['type' => 'risk_matrix', 'prompt' => 'Rate', 'hazard' => 'H', 'feedbackCorrect' => 'x',
            'feedbackIncorrect' => 'y']);
        $this->assertContains('norisk', array_column(\mod_contentcreator\local\kc\quality::check($noriskq), 'code'));
        $pic = question::repair(['type' => 'hotspot', 'prompt' => 'P', 'diagram' => ['svg' => '<svg viewBox="0 0 4 3"></svg>',
            'targets' => [['id' => 't1', 'x' => 1, 'y' => 1], ['id' => 't2', 'x' => 2, 'y' => 2]]], 'correctTargetId' => 't1',
            'feedbackCorrect' => 'x', 'feedbackIncorrect' => 'y']);
        $this->assertContains('needspicture', array_column(\mod_contentcreator\local\kc\quality::check($pic), 'code'));
        // 16.4.49: a reason on every option is feedback; with no reasons and no feedback it is still flagged.
        $reasons = question::repair(['type' => 'single', 'prompt' => 'Which is a harness?', 'options' => [
            ['id' => 'a', 'text' => 'A full body harness', 'correct' => true, 'reason' => 'It spreads the load.'],
            ['id' => 'b', 'text' => 'A lanyard', 'reason' => 'A lanyard connects, it does not hold you.'],
        ]]);
        $this->assertNotContains('nofeedback', array_column(\mod_contentcreator\local\kc\quality::check($reasons), 'code'));
        $none = question::repair(['type' => 'single', 'prompt' => 'Which is a harness?', 'options' => [
            ['id' => 'a', 'text' => 'A full body harness', 'correct' => true], ['id' => 'b', 'text' => 'A lanyard'],
        ]]);
        $this->assertContains('nofeedback', array_column(\mod_contentcreator\local\kc\quality::check($none), 'code'));
    }

    /**
     * Risk matrix marks the exact cell.
     */
    public function test_risk_matrix(): void {
        $q = question::repair(['type' => 'risk_matrix', 'prompt' => 'Rate', 'hazard' => 'H', 'likelihood' => 4,
            'consequence' => 5]);
        $this->assertTrue(question::score($q, ['likelihood' => 4, 'consequence' => 5])['correct']);
        $this->assertFalse(question::score($q, ['likelihood' => 1, 'consequence' => 4])['correct']);
    }

    /**
     * An unknown type or an empty question is rejected rather than stored.
     */
    public function test_repair_rejects_junk(): void {
        $this->assertNull(question::repair(['type' => 'nonsense', 'prompt' => 'x']));
        $this->assertNull(question::repair(['type' => 'single', 'prompt' => '', 'options' => []]));
    }

    /**
     * Every type in the catalogue is known to the marker.
     */
    public function test_twentyone_types(): void {
        $this->assertCount(21, question::TYPES);
        $this->assertContains('flip_cards', question::TYPES);
    }

    /**
     * 16.4.48: a typed answer forgives two swapped letters; distractors never repeat an answer.
     */
    public function test_slips_and_distractors(): void {
        $q = question::repair(['type' => 'fill_gap', 'prompt' => 'Type the word.', 'passage' => 'The [[1]] plate.',
            'gaps' => [['answer' => 'compliance']]]);
        $this->assertEquals(1, question::score($q, ['texts' => ['complaince']])['points']);
        $this->assertEquals(1, question::score($q, ['texts' => ['complianec']])['points']);
        $this->assertEquals(0, question::score($q, ['texts' => ['complaicne']])['points']);
        $d = question::repair(['type' => 'drag_words', 'prompt' => 'Drag the words.', 'passage' => 'A [[1]] then [[2]].',
            'gaps' => [['answer' => 'access'], ['answer' => 'review']], 'distractors' => ['Access', 'skip', ' review ']]);
        $this->assertSame(['skip'], $d['distractors']);
        $g = question::repair(['type' => 'dropdown_gaps', 'prompt' => 'Choose.', 'passage' => 'Mark an [[1]] zone.',
            'gaps' => [['answer' => 'exclusion', 'distractors' => ['Exclusion', 'parking', 'Parking']]]]);
        $this->assertSame(['parking'], $g['gaps'][0]['distractors']);
        $only = question::repair(['type' => 'dropdown_gaps', 'prompt' => 'Choose.', 'passage' => 'Mark an [[1]] zone.',
            'gaps' => [['answer' => 'exclusion', 'distractors' => ['exclusion']]]]);
        $this->assertContains('dropnochoice', array_column(\mod_contentcreator\local\kc\quality::check($only), 'code'));
    }
}
