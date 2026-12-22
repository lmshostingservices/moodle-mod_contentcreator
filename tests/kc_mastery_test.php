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

use mod_contentcreator\local\kc\insights;
use mod_contentcreator\local\kc\store;

/**
 * "Must pass each topic to move on" (v16.0.3).
 *
 * @package    mod_contentcreator
 * @copyright  2026 LMS Hosting Services
 * @license    http://www.gnu.org/copyleft/gpl.html GNU GPL v3 or later
 * @covers     \mod_contentcreator\local\kc\store
 * @covers     \mod_contentcreator\local\kc\insights
 */
final class kc_mastery_test extends \advanced_testcase {
    /**
     * An activity with one topic and one true-or-false question for it, and an enrolled learner.
     *
     * @param bool $mastery
     * @return array [record, cm, learner, question id]
     */
    protected function setup_activity(bool $mastery): array {
        global $DB;
        $this->resetAfterTest();
        $course = $this->getDataGenerator()->create_course();
        $cc = $this->getDataGenerator()->create_module('contentcreator', ['course' => $course->id]);
        $cm = get_coursemodule_from_instance('contentcreator', $cc->id);
        $learner = $this->getDataGenerator()->create_and_enrol($course, 'student');
        $record = $DB->get_record('contentcreator', ['id' => $cc->id]);
        $manifest = ['topics' => [['id' => 't1', 'title' => 'Proof of age', 'sections' => [['id' => 's1', 'title' => 'ID']]]]];
        $record->manifestjson = manifest_storage::compress(json_encode($manifest));
        $DB->update_record('contentcreator', $record);
        store::save_config($record, array_merge(store::defaults(), ['mastery' => $mastery, 'retry' => false]));
        $question = ['type' => 'true_false', 'prompt' => 'Check it', 'statement' => 'A photo of an ID is proof of age.',
            'answer' => false, 'feedbackCorrect' => 'Right: a photo alone is not proof of age.',
            'feedbackIncorrect' => 'Look again: proof of age needs an approved document.'];
        store::save_questions($record, [['topicid' => 't1', 'pc' => '1.2', 'approved' => 1, 'question' => $question]], true);
        $qid = (int)$DB->get_field('contentcreator_kcq', 'id', ['contentcreatorid' => $record->id]);
        return [$record, $cm, $learner, $qid];
    }

    /**
     * The setting is off by default and survives cleaning.
     */
    public function test_setting(): void {
        $this->assertFalse(store::defaults()['mastery']);
        $this->assertTrue(store::clean_config(['mastery' => 1])['mastery']);
        $this->assertFalse(store::clean_config([])['mastery']);
    }

    /**
     * Going over a topic again, a learner can answer again even when another try is off, and the
     * latest answer is reported to the player while the first stays what reports score.
     */
    public function test_answer_again(): void {
        [$cc, , $learner, $qid] = $this->setup_activity(true);
        $wrong = store::submit($cc, $learner->id, $qid, ['value' => true]);
        $this->assertFalse($wrong['correct']);
        $right = store::submit($cc, $learner->id, $qid, ['value' => false]);
        $this->assertTrue($right['correct']);
        $this->assertSame(2, $right['attempt']);
        $payload = store::learner_payload($cc, $learner->id);
        $attempt = $payload['questions'][0]['attempt'];
        $this->assertEquals(0.0, $attempt['first']);
        $this->assertEquals(1.0, $attempt['last']);
        $this->assertSame(2, $attempt['count']);
    }

    /**
     * Without the setting, and with the per-question retry button off, the results screen's Try again
     * still saves a new answer (16.3.7), and the first try stays what reports score.
     */
    public function test_answer_again_without_setting(): void {
        [$cc, , $learner, $qid] = $this->setup_activity(false);
        store::submit($cc, $learner->id, $qid, ['value' => true]);
        $again = store::submit($cc, $learner->id, $qid, ['value' => false]);
        $this->assertTrue($again['correct']);
        $this->assertSame(2, $again['attempt']);
        $attempt = store::learner_payload($cc, $learner->id)['questions'][0]['attempt'];
        $this->assertEquals(0.0, $attempt['first']);
        $this->assertEquals(1.0, $attempt['last']);
        $this->assertSame(2, $attempt['count']);
    }

    /**
     * Three tries at a topic without passing flags the learner for the trainer; passing clears it.
     */
    public function test_stuck_in_insights(): void {
        [$cc, $cm, $learner, $qid] = $this->setup_activity(true);
        $context = \context_module::instance($cm->id);
        for ($i = 0; $i < 3; $i++) {
            store::submit($cc, $learner->id, $qid, ['value' => true]);
        }
        $row = insights::build($cc, $cm, $context, 0)['learners'][0];
        $this->assertSame('stuck', $row['status']);
        $this->assertSame([['topicid' => 't1', 'tries' => 3]], $row['stuck']);
        store::submit($cc, $learner->id, $qid, ['value' => false]);
        $row = insights::build($cc, $cm, $context, 0)['learners'][0];
        $this->assertNotSame('stuck', $row['status']);
        $this->assertSame([], $row['stuck']);
    }
}
