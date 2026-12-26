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
 * Backup steps for mod_contentcreator.
 *
 * @package    mod_contentcreator
 * @copyright  2025 AI Grader
 * @license    http://www.gnu.org/copyleft/gpl.html GNU GPL v3 or later
 */

/**
 * Defines the complete contentcreator structure for backup, with file and id annotations.
 *
 * @package    mod_contentcreator
 * @copyright  2025 AI Grader
 * @license    http://www.gnu.org/copyleft/gpl.html GNU GPL v3 or later
 */
class backup_contentcreator_activity_structure_step extends backup_activity_structure_step {
    /**
     * Define the structure of the contentcreator.xml file.
     *
     * @return backup_nested_element The prepared activity structure.
     */
    protected function define_structure() {

        $userinfo = $this->get_setting_value('userinfo');

        $contentcreator = new backup_nested_element(
            'contentcreator',
            ['id'],
            [
                'name',
                'intro',
                'introformat',
                'manifestjson',
                'manifestversion',
                'completionviewallslides',
                'kcconfig',
                'glossaryjson',
                'logoitems',
                'completionallactivities',
                'timecreated',
                'timemodified',
            ]
        );

        $attempts = new backup_nested_element('attempts');
        $attempt = new backup_nested_element(
            'attempt',
            ['id'],
            [
                'contentcreatorid',
                'userid',
                'score',
                'maxscore',
                'completed',
                'responses',
                'attemptdata',
                'timecreated',
                'timemodified',
            ]
        );

        $progresses = new backup_nested_element('progresses');
        $progress = new backup_nested_element(
            'progress',
            ['id'],
            [
                'cmid',
                'userid',
                'progress',
                'timecreated',
                'timemodified',
            ]
        );

        // V15.5.0: The server-side completion evidence. Without this a course copy
        // taken with user data would restore learners' progress but not the evidence
        // their completion now rests on, and every one of them would be marked
        // incomplete in the copy.
        $evidences = new backup_nested_element('evidences');
        $evidence = new backup_nested_element(
            'evidence',
            ['id'],
            [
                'cmid',
                'userid',
                'sectionkey',
                'viewed',
                'questiontotal',
                'questionsanswered',
                'questionscorrect',
                'answermask',
                'timecreated',
                'timemodified',
            ]
        );

        $checklists = new backup_nested_element('checklists');
        $checklist = new backup_nested_element(
            'checklist',
            ['id'],
            [
                'cmid',
                'userid',
                'topicid',
                'complete',
                'timecreated',
                'timemodified',
            ]
        );

        // V16.0.0: knowledge check questions belong to the activity (always backed up); answers,
        // notes and glossary lookups are user data.
        $kcqs = new backup_nested_element('kcquestions');
        $kcq = new backup_nested_element('kcquestion', ['id'], ['topicid', 'pccodes', 'qtype', 'questionjson', 'sortorder',
            'approved', 'timecreated', 'timemodified']);
        $kcattempts = new backup_nested_element('kcattempts');
        $kcattempt = new backup_nested_element('kcattempt', ['id'], ['questionid', 'userid', 'attempt', 'fraction', 'response',
            'timecreated']);
        $notes = new backup_nested_element('notes');
        $note = new backup_nested_element('note', ['id'], ['userid', 'screenkey', 'screentitle', 'note', 'bookmarked',
            'timecreated', 'timemodified']);
        $glossviews = new backup_nested_element('glossviews');
        $glossview = new backup_nested_element('glossview', ['id'], ['userid', 'term', 'timecreated']);
        $contentcreator->add_child($kcqs);
        $kcqs->add_child($kcq);
        $contentcreator->add_child($kcattempts);
        $kcattempts->add_child($kcattempt);
        $contentcreator->add_child($notes);
        $notes->add_child($note);
        $contentcreator->add_child($glossviews);
        $glossviews->add_child($glossview);
        $kcq->set_source_table('contentcreator_kcq', ['contentcreatorid' => backup::VAR_PARENTID], 'id ASC');
        if ($userinfo) {
            $kcattempt->set_source_table('contentcreator_kcattempt', ['contentcreatorid' => backup::VAR_ACTIVITYID]);
            $note->set_source_table('contentcreator_notes', ['contentcreatorid' => backup::VAR_ACTIVITYID]);
            $glossview->set_source_table('contentcreator_glossview', ['contentcreatorid' => backup::VAR_ACTIVITYID]);
        }
        $kcattempt->annotate_ids('user', 'userid');
        $note->annotate_ids('user', 'userid');
        $glossview->annotate_ids('user', 'userid');

        $contentcreator->add_child($attempts);
        $attempts->add_child($attempt);
        $contentcreator->add_child($progresses);
        $progresses->add_child($progress);
        $contentcreator->add_child($checklists);
        $checklists->add_child($checklist);
        $contentcreator->add_child($evidences);
        $evidences->add_child($evidence);

        $contentcreator->set_source_table('contentcreator', ['id' => backup::VAR_ACTIVITYID]);

        if ($userinfo) {
            $attempt->set_source_table('contentcreator_attempts', ['contentcreatorid' => backup::VAR_PARENTID]);

            // Progress and checklist rows are keyed by cmid rather than by instance id,
            // so they are reached through course_modules.instance.
            $progress->set_source_sql(
                '
                SELECT cp.*
                  FROM {contentcreator_progress} cp
                  JOIN {course_modules} cm ON cm.id = cp.cmid
                 WHERE cm.instance = ?',
                [backup::VAR_PARENTID]
            );

            $checklist->set_source_sql(
                '
                SELECT cc.*
                  FROM {contentcreator_checklist} cc
                  JOIN {course_modules} cm ON cm.id = cc.cmid
                 WHERE cm.instance = ?',
                [backup::VAR_PARENTID]
            );

            $evidence->set_source_sql(
                '
                SELECT ce.*
                  FROM {contentcreator_evidence} ce
                  JOIN {course_modules} cm ON cm.id = ce.cmid
                 WHERE cm.instance = ?',
                [backup::VAR_PARENTID]
            );
        }

        $attempt->annotate_ids('user', 'userid');
        $progress->annotate_ids('user', 'userid');
        $checklist->annotate_ids('user', 'userid');
        $evidence->annotate_ids('user', 'userid');

        $contentcreator->annotate_files('mod_contentcreator', 'intro', null);

        // Generated voiceover audio. The itemid of these files is the cmid, not the id
        // of any annotated element, so they are annotated with a null itemid here and
        // the itemid is remapped explicitly by the restore step.
        $contentcreator->annotate_files('mod_contentcreator', 'voiceovers', null);
        $contentcreator->annotate_files('mod_contentcreator', 'clientlogo', null);
        $contentcreator->annotate_files('mod_contentcreator', 'menulogo', null);

        return $this->prepare_activity_structure($contentcreator);
    }
}
