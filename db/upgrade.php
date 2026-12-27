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
 * Upgrade script for Content Creator.
 *
 * Only releases that actually change the database schema or migrate data need a
 * step here. The long run of savepoint-only blocks that used to cover every
 * JavaScript, CSS and prompt release has been removed: a site sitting at any of
 * those intermediate versions simply falls through to the next real step and is
 * carried to the final savepoint, which always matches $plugin->version.
 *
 * @package    mod_contentcreator
 * @copyright  2025 AI Grader
 * @license    http://www.gnu.org/copyleft/gpl.html GNU GPL v3 or later
 */

/**
 * Upgrade the mod_contentcreator plugin.
 *
 * @param int $oldversion The old version of the plugin.
 * @return bool Always returns true.
 */
function xmldb_contentcreator_upgrade($oldversion) {
    global $DB;

    $dbman = $DB->get_manager();

    // Release 7.8.4: widen manifestjson from TEXT to LONGTEXT.
    if ($oldversion < 2026011600) {
        $table = new xmldb_table('contentcreator');
        $field = new xmldb_field('manifestjson', XMLDB_TYPE_TEXT, 'big', null, null, null, null, 'intro');
        if ($dbman->field_exists($table, $field)) {
            $dbman->change_field_precision($table, $field);
        }
        upgrade_mod_savepoint(true, 2026011600, 'contentcreator');
    }

    // Release 9.78: create the contentcreator_checklist table.
    if ($oldversion < 2026031700) {
        $table = new xmldb_table('contentcreator_checklist');
        if (!$dbman->table_exists($table)) {
            $table->add_field('id', XMLDB_TYPE_INTEGER, '10', null, XMLDB_NOTNULL, XMLDB_SEQUENCE, null);
            $table->add_field('cmid', XMLDB_TYPE_INTEGER, '10', null, XMLDB_NOTNULL, null, null);
            $table->add_field('userid', XMLDB_TYPE_INTEGER, '10', null, XMLDB_NOTNULL, null, null);
            $table->add_field('topicid', XMLDB_TYPE_CHAR, '255', null, null, null, null);
            $table->add_field('complete', XMLDB_TYPE_INTEGER, '1', null, XMLDB_NOTNULL, null, '0');
            $table->add_field('timecreated', XMLDB_TYPE_INTEGER, '10', null, XMLDB_NOTNULL, null, null);
            $table->add_field('timemodified', XMLDB_TYPE_INTEGER, '10', null, XMLDB_NOTNULL, null, null);
            $table->add_key('primary', XMLDB_KEY_PRIMARY, ['id']);
            $table->add_key('userid', XMLDB_KEY_FOREIGN, ['userid'], 'user', ['id']);
            $table->add_index('cmid_userid_topicid', XMLDB_INDEX_UNIQUE, ['cmid', 'userid', 'topicid']);
            $dbman->create_table($table);
        }
        upgrade_mod_savepoint(true, 2026031700, 'contentcreator');
    }

    // Release 11.05: make contentcreator_attempts (contentcreatorid, userid) unique.
    // Deduplicate any existing rows first (keep the newest per user and activity),
    // then drop the old non-unique index and create a unique one.
    if ($oldversion < 2026032104) {
        $table = new xmldb_table('contentcreator_attempts');

        // Step 1: remove duplicate rows, keeping the one with the highest id per pair.
        // V13.90.1: get_records_sql() keys the returned array by the FIRST column, and
        // contentcreatorid is not unique across a grouped result. One activity with
        // duplicate attempts for two different users produced two rows with the same key
        // and the second silently overwrote the first, so only one user's duplicates were
        // deleted - then add_index() below hit "Duplicate entry" and threw a
        // dml_exception out of the upgrade, leaving the site stuck in maintenance mode.
        // The keepid column is MAX(id) and therefore unique, so it goes first.
        $dupes = $DB->get_records_sql(
            "SELECT MAX(id) AS keepid, contentcreatorid, userid, COUNT(*) AS cnt
               FROM {contentcreator_attempts}
           GROUP BY contentcreatorid, userid
             HAVING COUNT(*) > 1"
        );
        foreach ($dupes as $dupe) {
            $DB->delete_records_select(
                'contentcreator_attempts',
                'contentcreatorid = :cid AND userid = :uid AND id <> :keepid',
                ['cid' => $dupe->contentcreatorid, 'uid' => $dupe->userid, 'keepid' => $dupe->keepid]
            );
        }

        // Step 2: drop the old non-unique index and create the unique one.
        $oldindex = new xmldb_index('user_activity', XMLDB_INDEX_NOTUNIQUE, ['contentcreatorid', 'userid']);
        if ($dbman->index_exists($table, $oldindex)) {
            $dbman->drop_index($table, $oldindex);
        }
        $newindex = new xmldb_index('user_activity', XMLDB_INDEX_UNIQUE, ['contentcreatorid', 'userid']);
        if (!$dbman->index_exists($table, $newindex)) {
            $dbman->add_index($table, $newindex);
        }

        upgrade_mod_savepoint(true, 2026032104, 'contentcreator');
    }

    // Release 11.10: add the completionallactivities column.
    if ($oldversion < 2026032109) {
        $table = new xmldb_table('contentcreator');
        $field = new xmldb_field(
            'completionallactivities',
            XMLDB_TYPE_INTEGER,
            '1',
            null,
            XMLDB_NOTNULL,
            null,
            '0',
            'completionviewallslides'
        );
        if (!$dbman->field_exists($table, $field)) {
            $dbman->add_field($table, $field);
        }
        upgrade_mod_savepoint(true, 2026032109, 'contentcreator');
    }

    // Release 13.66: drop the dead requirefullscore column. It was declared in
    // install.xml but never added by an upgrade step and never read by any code,
    // so fresh installs and upgraded sites had diverged. Dropping it on both
    // sides converges the schema.
    if ($oldversion < 2026081800) {
        $table = new xmldb_table('contentcreator');
        $field = new xmldb_field('requirefullscore');
        if ($dbman->field_exists($table, $field)) {
            $dbman->drop_field($table, $field);
        }
        upgrade_mod_savepoint(true, 2026081800, 'contentcreator');
    }

    // Release 13.66: add the cmid foreign keys declared in install.xml. Fresh
    // installs get them from the XMLDB definition, so without this step an
    // upgraded site is missing both indexes and reports a schema mismatch under
    // Site administration > Development > XMLDB check.
    if ($oldversion < 2026081801) {
        foreach (['contentcreator_checklist', 'contentcreator_progress'] as $tablename) {
            $table = new xmldb_table($tablename);
            $index = new xmldb_index('cmid', XMLDB_INDEX_NOTUNIQUE, ['cmid']);
            if (!$dbman->index_exists($table, $index)) {
                $key = new xmldb_key('cmid', XMLDB_KEY_FOREIGN, ['cmid'], 'course_modules', ['id']);
                $dbman->add_key($table, $key);
            }
        }
        upgrade_mod_savepoint(true, 2026081801, 'contentcreator');
    }

    // Release 13.86: the moodle/course:manageactivities fallback has been removed from
    // every authoring endpoint, so mod/contentcreator:manage is now the real gate and a
    // CAP_PROHIBIT on it denies, as it always should have.
    //
    // The fallback existed for a genuine reason: a role cloned from the editingteacher
    // archetype BEFORE this plugin was installed does not inherit the plugin's
    // capabilities, so those teachers would lose access the moment the fallback went.
    // This grants :manage to every role that already holds moodle/course:manageactivities
    // and does not yet have an explicit setting for :manage, which is exactly the set the
    // fallback was covering. Roles that were deliberately set to prevent or prohibit are
    // left alone.
    if ($oldversion < 2026082402) {
        $syscontext = context_system::instance();
        // V13.90 SECURITY FIX: This query used to have no contextid filter, so a role
        // granted moodle/course:manageactivities as a COURSE-LEVEL OVERRIDE in a single
        // course was picked up here and then granted mod/contentcreator:manage at SYSTEM
        // context - site-wide authoring rights from a one-course override. Only roles
        // that hold the capability as a system-level definition are in the set the old
        // manageactivities fallback actually covered, so only those are granted.
        $manageroles = $DB->get_fieldset_sql(
            "SELECT DISTINCT roleid
               FROM {role_capabilities}
              WHERE capability = :cap
                AND permission = :allow
                AND contextid = :syscontextid",
            [
                'cap' => 'moodle/course:manageactivities',
                'allow' => CAP_ALLOW,
                'syscontextid' => $syscontext->id,
            ]
        );

        $registered = $DB->record_exists('capabilities', ['name' => 'mod/contentcreator:manage']);
        if (!empty($manageroles) && !$registered) {
            // This migration needs the new definition before Moodle's normal
            // post-upgrade capability registration, including for custom roles.
            // The table is read rather than get_capability_info(), whose cached
            // list can still describe the site as it was before this upgrade.
            update_capabilities('mod_contentcreator');
        }

        foreach ($manageroles as $roleid) {
            // V13.90.1: This lookup must be context-scoped too. Without the contextid
            // condition, a single course-level override of :manage anywhere on the site
            // counted as "already decided" and suppressed the SYSTEM-level grant - so a
            // trainer role that was set to Prevent in one course lost authoring rights in
            // every course, which is the exact population this step exists to protect.
            // Using record_exists() also avoids get_record()'s "found more than one record"
            // error when a role carries :manage overrides in several courses.
            $existing = $DB->record_exists(
                'role_capabilities',
                [
                    'roleid' => $roleid,
                    'capability' => 'mod/contentcreator:manage',
                    'contextid' => $syscontext->id,
                ]
            );
            if ($existing) {
                // The site has already made a deliberate decision for this role.
                continue;
            }
            assign_capability('mod/contentcreator:manage', CAP_ALLOW, $roleid, $syscontext->id, true);
        }

        if (!empty($manageroles)) {
            upgrade_log(
                UPGRADE_LOG_NORMAL,
                'mod_contentcreator',
                'Granted mod/contentcreator:manage to ' . count($manageroles) .
                ' role(s) that already hold moodle/course:manageactivities, replacing the ' .
                'capability fallback removed in 13.86.'
            );
        }

        upgrade_mod_savepoint(true, 2026082402, 'contentcreator');
    }

    if ($oldversion < 2026090511) {
        // The rate-limit ceilings were sized for one audio clip per section.  (v15.4.3)
        //
        // Per-card narration (v15.4.0) and three-question decision points changed the
        // arithmetic underneath them and nothing re-sized the buckets. One section now
        // costs about six card clips plus twelve quiz-feedback clips - eighteen calls where
        // it used to cost two - so an eight-subtopic pack needs around 144, against a
        // `voice` ceiling of 100 per hour. A single ordinary build could not finish, and
        // reported it as sixty "too many requests" errors rather than as one clear message.
        //
        // Only a value that is still exactly the old default is moved. A site that chose
        // its own number chose it deliberately and is left alone.
        $rebaselined = [
            'ratelimitgenerate' => [60, 600],
            'ratelimitvendor' => [200, 1500],
            'ratelimitvendorread' => [600, 3000],
            'ratelimitvoice' => [100, 2500],
            'sitelimitvoice' => [2000, 40000],
            'sitelimitgenerate' => [1000, 10000],
        ];
        $moved = [];
        foreach ($rebaselined as $name => $values) {
            [$olddefault, $newdefault] = $values;
            $current = get_config('mod_contentcreator', $name);
            // Unset is left unset: the call site's own default already carries the new
            // number, so writing one here would only turn an inherited value into a
            // pinned one.
            if ($current === false || $current === '' || !is_numeric($current)) {
                continue;
            }
            if ((int)$current !== $olddefault) {
                continue;
            }
            set_config($name, $newdefault, 'mod_contentcreator');
            $moved[] = $name . ' ' . $olddefault . ' -> ' . $newdefault;
        }
        if (!empty($moved)) {
            upgrade_log(
                UPGRADE_LOG_NORMAL,
                'mod_contentcreator',
                'Raised rate-limit ceilings left at their pre-15.4.3 defaults, which were '
                    . 'below the cost of a single build once narration moved to one clip per '
                    . 'card: ' . implode('; ', $moved) . '.'
            );
        }

        upgrade_mod_savepoint(true, 2026090511, 'contentcreator');
    }

    if ($oldversion < 2026091800) {
        // V15.5.0 FIX-CC-COMPLETION-FORGEABLE.
        //
        // Completion was asserted by the browser. save_attempt took a `completed`
        // parameter straight from the client, wrote it to contentcreator_attempts and
        // called completion_info::update_state() on it. One web service call marked a
        // compliance module complete without a single slide being opened, and
        // record_section_view - the endpoint that was supposed to be the evidence -
        // validated its arguments and returned success without writing anything at all.
        //
        // This table is the evidence. Only the plugin's own endpoints write to it, and
        // only after checking the claim against the manifest stored on the server.
        $table = new xmldb_table('contentcreator_evidence');
        $table->add_field('id', XMLDB_TYPE_INTEGER, '10', null, XMLDB_NOTNULL, XMLDB_SEQUENCE, null);
        $table->add_field('cmid', XMLDB_TYPE_INTEGER, '10', null, XMLDB_NOTNULL, null, null);
        $table->add_field('userid', XMLDB_TYPE_INTEGER, '10', null, XMLDB_NOTNULL, null, null);
        $table->add_field('sectionkey', XMLDB_TYPE_CHAR, '255', null, XMLDB_NOTNULL, null, null);
        $table->add_field('viewed', XMLDB_TYPE_INTEGER, '1', null, XMLDB_NOTNULL, null, '0');
        $table->add_field('questiontotal', XMLDB_TYPE_INTEGER, '4', null, XMLDB_NOTNULL, null, '0');
        $table->add_field('questionsanswered', XMLDB_TYPE_INTEGER, '4', null, XMLDB_NOTNULL, null, '0');
        $table->add_field('questionscorrect', XMLDB_TYPE_INTEGER, '4', null, XMLDB_NOTNULL, null, '0');
        $table->add_field('answermask', XMLDB_TYPE_TEXT, null, null, null, null, null);
        $table->add_field('timecreated', XMLDB_TYPE_INTEGER, '10', null, XMLDB_NOTNULL, null, null);
        $table->add_field('timemodified', XMLDB_TYPE_INTEGER, '10', null, XMLDB_NOTNULL, null, null);
        $table->add_key('primary', XMLDB_KEY_PRIMARY, ['id']);
        $table->add_key('userid', XMLDB_KEY_FOREIGN, ['userid'], 'user', ['id']);
        $table->add_key('cmid', XMLDB_KEY_FOREIGN, ['cmid'], 'course_modules', ['id']);
        $table->add_index(
            'cmid_userid_sectionkey',
            XMLDB_INDEX_UNIQUE,
            ['cmid', 'userid', 'sectionkey']
        );
        $table->add_index('cmid_userid', XMLDB_INDEX_NOTUNIQUE, ['cmid', 'userid']);

        if (!$dbman->table_exists($table)) {
            $dbman->create_table($table);
        }

        // Learners who already hold a completion keep it. The evidence table starts
        // empty, so recomputing from it would revoke every completion on the site the
        // moment this upgrade ran - including completions a learner genuinely earned
        // under the old code, and including ones an RTO has already reported. The
        // sticky rule in \mod_contentcreator\evidence::is_complete() reads the existing
        // contentcreator_attempts.completed flag first for exactly this reason. From
        // here on, a NEW completion has to be earned against this table.
        upgrade_log(
            UPGRADE_LOG_NORMAL,
            'mod_contentcreator',
            'Added contentcreator_evidence. Completion is now computed on the server from '
                . 'section views and challenge answers the server itself recorded, rather '
                . 'than from a flag the browser sent. Existing completions are preserved.'
        );

        upgrade_mod_savepoint(true, 2026091800, 'contentcreator');
    }

    if ($oldversion < 2026091900) {
        // V15.6.0 FIX-CC-LEARNER-CREDIT-SPEND.
        //
        // mod/contentcreator:generateondemand no longer lists student among its archetypes,
        // but an archetype default is only applied when a capability is FIRST installed. On
        // every existing site the student role already carries the grant from v13.85, and
        // removing it from db/access.php does not take it away.
        //
        // So it is taken away here. The gate in \mod_contentcreator\ondemand already
        // refuses any caller who is not staff, whatever the role says, so this is not what
        // stops a learner spending credits - that is already handled. This is about the
        // Define Roles screen telling the truth: leaving the grant in place would show
        // administrators a permission their learners appear to hold and cannot use.
        //
        // Only roles with the student ARCHETYPE are touched. A custom role that an
        // administrator deliberately granted this to is left alone - it will simply find
        // the capability has no effect unless that role is also staff.
        $studentroles = $DB->get_records('role', ['archetype' => 'student'], '', 'id, shortname');
        // Moodle registers new capability definitions after the module upgrade.
        // Older sites may not have this capability in the database yet.
        $capabilityexists = get_capability_info('mod/contentcreator:generateondemand', false);
        $revoked = [];
        foreach ($studentroles as $role) {
            if ($capabilityexists) {
                unassign_capability('mod/contentcreator:generateondemand', $role->id);
            } else {
                // Also remove orphaned grants, without requiring a capability definition.
                $DB->delete_records('role_capabilities', [
                    'capability' => 'mod/contentcreator:generateondemand',
                    'roleid' => $role->id,
                ]);
                accesslib_clear_role_cache($role->id);
            }
            $revoked[] = $role->shortname;
        }
        if (!empty($revoked)) {
            upgrade_log(
                UPGRADE_LOG_NORMAL,
                'mod_contentcreator',
                'Revoked mod/contentcreator:generateondemand from the student role(s): '
                    . implode(', ', $revoked) . '. Learners can no longer originate a call '
                    . 'that spends site credits; everything already generated still plays.'
            );
        }

        // The site-level switch added in v15.5.0 is gone. Its stored value would otherwise
        // sit in the config table forever, and a future reader could mistake it for a live
        // setting.
        unset_config('learnerondemand', 'mod_contentcreator');

        upgrade_mod_savepoint(true, 2026091900, 'contentcreator');
    }

    if ($oldversion < 2026102200) {
        upgrade_mod_savepoint(true, 2026102200, 'contentcreator');
    }

    if ($oldversion < 2026121200) {
        // V16.0.0: the new player. Knowledge checks with 20 question types, learner notes and
        // bookmarks, the glossary, and what the class insights report reads.
        $table = new xmldb_table('contentcreator');
        $field = new xmldb_field('kcconfig', XMLDB_TYPE_TEXT, null, null, null, null, null, 'completionviewallslides');
        if (!$dbman->field_exists($table, $field)) {
            $dbman->add_field($table, $field);
        }
        $field = new xmldb_field('glossaryjson', XMLDB_TYPE_TEXT, null, null, null, null, null, 'kcconfig');
        if (!$dbman->field_exists($table, $field)) {
            $dbman->add_field($table, $field);
        }

        $table = new xmldb_table('contentcreator_kcq');
        $table->add_field('id', XMLDB_TYPE_INTEGER, '10', null, XMLDB_NOTNULL, XMLDB_SEQUENCE, null);
        $table->add_field('contentcreatorid', XMLDB_TYPE_INTEGER, '10', null, XMLDB_NOTNULL, null, null);
        $table->add_field('topicid', XMLDB_TYPE_CHAR, '255', null, null, null, null);
        $table->add_field('pccodes', XMLDB_TYPE_CHAR, '255', null, null, null, null);
        $table->add_field('qtype', XMLDB_TYPE_CHAR, '30', null, XMLDB_NOTNULL, null, null);
        $table->add_field('questionjson', XMLDB_TYPE_TEXT, null, null, XMLDB_NOTNULL, null, null);
        $table->add_field('sortorder', XMLDB_TYPE_INTEGER, '10', null, XMLDB_NOTNULL, null, '0');
        $table->add_field('approved', XMLDB_TYPE_INTEGER, '1', null, XMLDB_NOTNULL, null, '1');
        $table->add_field('timecreated', XMLDB_TYPE_INTEGER, '10', null, XMLDB_NOTNULL, null, null);
        $table->add_field('timemodified', XMLDB_TYPE_INTEGER, '10', null, XMLDB_NOTNULL, null, null);
        $table->add_key('primary', XMLDB_KEY_PRIMARY, ['id']);
        $table->add_key('contentcreatorid', XMLDB_KEY_FOREIGN, ['contentcreatorid'], 'contentcreator', ['id']);
        $table->add_index('cc_topic', XMLDB_INDEX_NOTUNIQUE, ['contentcreatorid', 'topicid']);
        if (!$dbman->table_exists($table)) {
            $dbman->create_table($table);
        }

        $table = new xmldb_table('contentcreator_kcattempt');
        $table->add_field('id', XMLDB_TYPE_INTEGER, '10', null, XMLDB_NOTNULL, XMLDB_SEQUENCE, null);
        $table->add_field('contentcreatorid', XMLDB_TYPE_INTEGER, '10', null, XMLDB_NOTNULL, null, null);
        $table->add_field('questionid', XMLDB_TYPE_INTEGER, '10', null, XMLDB_NOTNULL, null, null);
        $table->add_field('userid', XMLDB_TYPE_INTEGER, '10', null, XMLDB_NOTNULL, null, null);
        $table->add_field('attempt', XMLDB_TYPE_INTEGER, '4', null, XMLDB_NOTNULL, null, '1');
        $table->add_field('fraction', XMLDB_TYPE_NUMBER, '10, 5', null, XMLDB_NOTNULL, null, '0');
        $table->add_field('response', XMLDB_TYPE_TEXT, null, null, null, null, null);
        $table->add_field('timecreated', XMLDB_TYPE_INTEGER, '10', null, XMLDB_NOTNULL, null, null);
        $table->add_key('primary', XMLDB_KEY_PRIMARY, ['id']);
        $table->add_key('contentcreatorid', XMLDB_KEY_FOREIGN, ['contentcreatorid'], 'contentcreator', ['id']);
        $table->add_key('questionid', XMLDB_KEY_FOREIGN, ['questionid'], 'contentcreator_kcq', ['id']);
        $table->add_key('userid', XMLDB_KEY_FOREIGN, ['userid'], 'user', ['id']);
        $table->add_index('cc_user', XMLDB_INDEX_NOTUNIQUE, ['contentcreatorid', 'userid']);
        if (!$dbman->table_exists($table)) {
            $dbman->create_table($table);
        }

        $table = new xmldb_table('contentcreator_notes');
        $table->add_field('id', XMLDB_TYPE_INTEGER, '10', null, XMLDB_NOTNULL, XMLDB_SEQUENCE, null);
        $table->add_field('contentcreatorid', XMLDB_TYPE_INTEGER, '10', null, XMLDB_NOTNULL, null, null);
        $table->add_field('userid', XMLDB_TYPE_INTEGER, '10', null, XMLDB_NOTNULL, null, null);
        $table->add_field('screenkey', XMLDB_TYPE_CHAR, '255', null, XMLDB_NOTNULL, null, null);
        $table->add_field('screentitle', XMLDB_TYPE_CHAR, '255', null, null, null, null);
        $table->add_field('note', XMLDB_TYPE_TEXT, null, null, null, null, null);
        $table->add_field('bookmarked', XMLDB_TYPE_INTEGER, '1', null, XMLDB_NOTNULL, null, '0');
        $table->add_field('timecreated', XMLDB_TYPE_INTEGER, '10', null, XMLDB_NOTNULL, null, null);
        $table->add_field('timemodified', XMLDB_TYPE_INTEGER, '10', null, XMLDB_NOTNULL, null, null);
        $table->add_key('primary', XMLDB_KEY_PRIMARY, ['id']);
        $table->add_key('contentcreatorid', XMLDB_KEY_FOREIGN, ['contentcreatorid'], 'contentcreator', ['id']);
        $table->add_key('userid', XMLDB_KEY_FOREIGN, ['userid'], 'user', ['id']);
        $table->add_index('cc_user_screen', XMLDB_INDEX_UNIQUE, ['contentcreatorid', 'userid', 'screenkey']);
        if (!$dbman->table_exists($table)) {
            $dbman->create_table($table);
        }

        $table = new xmldb_table('contentcreator_glossview');
        $table->add_field('id', XMLDB_TYPE_INTEGER, '10', null, XMLDB_NOTNULL, XMLDB_SEQUENCE, null);
        $table->add_field('contentcreatorid', XMLDB_TYPE_INTEGER, '10', null, XMLDB_NOTNULL, null, null);
        $table->add_field('userid', XMLDB_TYPE_INTEGER, '10', null, XMLDB_NOTNULL, null, null);
        $table->add_field('term', XMLDB_TYPE_CHAR, '255', null, XMLDB_NOTNULL, null, null);
        $table->add_field('timecreated', XMLDB_TYPE_INTEGER, '10', null, XMLDB_NOTNULL, null, null);
        $table->add_key('primary', XMLDB_KEY_PRIMARY, ['id']);
        $table->add_key('contentcreatorid', XMLDB_KEY_FOREIGN, ['contentcreatorid'], 'contentcreator', ['id']);
        $table->add_key('userid', XMLDB_KEY_FOREIGN, ['userid'], 'user', ['id']);
        $table->add_index('cc_user_term', XMLDB_INDEX_UNIQUE, ['contentcreatorid', 'userid', 'term']);
        if (!$dbman->table_exists($table)) {
            $dbman->create_table($table);
        }

        upgrade_mod_savepoint(true, 2026121200, 'contentcreator');
    }

    if ($oldversion < 2026122000) {
        // V16.3.0: where the client logo is shown in pictures.
        $table = new xmldb_table('contentcreator');
        $field = new xmldb_field('logoitems', XMLDB_TYPE_CHAR, '100', null, null, null, null, 'glossaryjson');
        if (!$dbman->field_exists($table, $field)) {
            $dbman->add_field($table, $field);
        }
        upgrade_mod_savepoint(true, 2026122000, 'contentcreator');
    }

    if ($oldversion < 2026122513) {
        // V16.4.0: an older course's three-part challenge (quiz, Flip & Learn, Category Sort) becomes the
        // knowledge check after each PC, and learners keep their results. Nothing is deleted and a course
        // that fails to convert is left exactly as it was (it is tried again when it is next opened).
        $rs = $DB->get_recordset('contentcreator', null, 'id', 'id, course, manifestjson, kcconfig');
        foreach ($rs as $cc) {
            try {
                $out = \mod_contentcreator\local\kc\legacy::convert($cc);
                if ($out['converted']) {
                    mtrace('mod_contentcreator: converted activity ' . $cc->id . ' (' . $out['questions'] .
                        ' questions, ' . $out['attempts'] . ' results carried over)');
                }
            } catch (\Throwable $e) {
                mtrace('mod_contentcreator: activity ' . $cc->id . ' not converted: ' . $e->getMessage());
            }
        }
        $rs->close();
        upgrade_mod_savepoint(true, 2026122513, 'contentcreator');
    }

    if ($oldversion < 2026122514) {
        // V16.4.0: converted Flip & Learn and Category Sort questions are headed by the activity name alone,
        // not "Flip & Learn: <page title>", which read as a huge heading. Only questions still carrying that
        // first wording are changed.
        $n = \mod_contentcreator\local\kc\legacy::shorten_old_prompts();
        mtrace('mod_contentcreator: shortened ' . $n . ' converted question headings');
        upgrade_mod_savepoint(true, 2026122514, 'contentcreator');
    }

    if ($oldversion < 2026122515) {
        // V16.4.0: remove browser print headers that were pasted in with the source text ("5/5/26, 2:45 PM ..."
        // and the page address with "7/49") from course text and knowledge check questions. The course is backed
        // up first. Voiceover scripts are listed for the teacher rather than changed, because changing one makes
        // the player record that narration again, which costs credits.
        $rs = $DB->get_recordset('contentcreator', null, 'id', 'id, course, manifestjson, kcconfig');
        foreach ($rs as $cc) {
            try {
                $out = \mod_contentcreator\local\printjunk::clean($cc);
                if ($out['strings'] || $out['questions'] || $out['voice']) {
                    mtrace('mod_contentcreator: activity ' . $cc->id . ': removed pasted print headers from ' .
                        $out['strings'] . ' texts and ' . $out['questions'] . ' questions; ' . $out['voice'] .
                        ' narrations left for the teacher');
                }
            } catch (\Throwable $e) {
                mtrace('mod_contentcreator: activity ' . $cc->id . ' not cleaned: ' . $e->getMessage());
            }
        }
        $rs->close();
        upgrade_mod_savepoint(true, 2026122515, 'contentcreator');
    }

    if ($oldversion < 2026122517) {
        // V16.4.0: converted Category Sort questions get the old activity's look back: a green tick on the
        // first group (Do's) and a red cross on the second (Don'ts).
        $n = \mod_contentcreator\local\kc\legacy::add_sort_tones();
        mtrace('mod_contentcreator: coloured ' . $n . ' converted Category Sort questions');
        upgrade_mod_savepoint(true, 2026122517, 'contentcreator');
    }

    if ($oldversion < 2026122519) {
        // V16.4.2: clean again with the new patterns: ChatGPT's document chrome ("ChatGPT-Prompt-VET (1)", the same
        // title cut short, then "Document") and PDF page numbers on a line of their own. Backed up first; narration
        // is listed for the teacher's button, as before.
        $rs = $DB->get_recordset('contentcreator', null, 'id', 'id, course, manifestjson, kcconfig');
        foreach ($rs as $cc) {
            try {
                $out = \mod_contentcreator\local\printjunk::clean($cc);
                if ($out['strings'] || $out['questions'] || $out['voice']) {
                    mtrace('mod_contentcreator: activity ' . $cc->id . ': cleaned ' . $out['strings'] . ' texts and ' .
                        $out['questions'] . ' questions; ' . $out['voice'] . ' narrations left for the teacher');
                }
            } catch (\Throwable $e) {
                mtrace('mod_contentcreator: activity ' . $cc->id . ' not cleaned: ' . $e->getMessage());
            }
        }
        $rs->close();
        upgrade_mod_savepoint(true, 2026122519, 'contentcreator');
    }

    if ($oldversion < 2026122529) {
        // V16.4.12 (Jamie, 25 Dec 2026): every course's pictures are redrawn in landscape, one per text card, in the
        // background (cron) before anyone plays the course, not in a teacher's browser. Free to the teacher.
        $rs = $DB->get_recordset('contentcreator', null, 'id', 'id, manifestjson');
        foreach ($rs as $cc) {
            if (empty($cc->manifestjson)) {
                continue;
            }
            $manifest = json_decode(\mod_contentcreator\manifest_storage::decompress((string)$cc->manifestjson), true);
            if (is_array($manifest) && \mod_contentcreator\local\pictures::todo($manifest)) {
                \mod_contentcreator\local\pictures::queue((int)$cc->id);
                mtrace('mod_contentcreator: activity ' . $cc->id . ': pictures queued for redrawing');
            }
        }
        $rs->close();
        upgrade_mod_savepoint(true, 2026122529, 'contentcreator');
    }

    if ($oldversion < 2026122531) {
        // V16.4.13 (Jamie, 25 Dec 2026): pictures are square. Every course is queued again to redraw them (landscape
        // pictures from 16.4.12 included), in the background, free to the teacher.
        $rs = $DB->get_recordset('contentcreator', null, 'id', 'id, manifestjson');
        foreach ($rs as $cc) {
            if (empty($cc->manifestjson)) {
                continue;
            }
            $manifest = json_decode(\mod_contentcreator\manifest_storage::decompress((string)$cc->manifestjson), true);
            if (is_array($manifest) && \mod_contentcreator\local\pictures::todo($manifest)) {
                \mod_contentcreator\local\pictures::queue((int)$cc->id);
            }
        }
        $rs->close();
        upgrade_mod_savepoint(true, 2026122531, 'contentcreator');
    }

    if ($oldversion < 2026122534) {
        // V16.4.16: the background redraw could not find the site's LMS Labs key before 16.4.15 and pushed each course
        // back an hour. Clear those runs and queue every course again, due now.
        $DB->delete_records('task_adhoc', ['classname' => '\\mod_contentcreator\\task\\redraw_pictures']);
        $rs = $DB->get_recordset('contentcreator', null, 'id', 'id, manifestjson');
        foreach ($rs as $cc) {
            if (empty($cc->manifestjson)) {
                continue;
            }
            $manifest = json_decode(\mod_contentcreator\manifest_storage::decompress((string)$cc->manifestjson), true);
            if (is_array($manifest) && \mod_contentcreator\local\pictures::todo($manifest)) {
                \mod_contentcreator\local\pictures::queue((int)$cc->id);
            }
        }
        $rs->close();
        upgrade_mod_savepoint(true, 2026122534, 'contentcreator');
    }

    if ($oldversion < 2026122615) {
        // V16.4.44 (audit, 26 Dec 2026): 16.4.31 gave each mistake on a mistakes slide a picture of its own, but no course
        // was queued for them, so existing courses kept one picture per mistakes slide (Harbourline: 0 of 8 mistakes
        // cards had any while every other card type had all of its own). Queue every course that still needs pictures.
        $rs = $DB->get_recordset('contentcreator', null, 'id', 'id, manifestjson');
        foreach ($rs as $cc) {
            if (empty($cc->manifestjson)) {
                continue;
            }
            $manifest = json_decode(\mod_contentcreator\manifest_storage::decompress((string)$cc->manifestjson), true);
            if (is_array($manifest) && \mod_contentcreator\local\pictures::todo($manifest)) {
                \mod_contentcreator\local\pictures::queue((int)$cc->id);
            }
        }
        $rs->close();
        upgrade_mod_savepoint(true, 2026122615, 'contentcreator');
    }

    if ($oldversion < 2026122621) {
        // V16.4.50 (Jamie, 26 Dec 2026): the classic scrolling player switch is removed; drop any saved value.
        unset_config('legacyplayer', 'mod_contentcreator');
        upgrade_mod_savepoint(true, 2026122621, 'contentcreator');
    }

    if ($oldversion < 2026122704) {
        // V16.4.62 (Jamie, 27 Dec 2026, ~$500 of picture charges): earlier upgrades queued every activity on the site
        // for a full picture redraw, dormant ones included. Clear that queue; an activity is queued again only when a
        // teacher opens or saves it (see \mod_contentcreator\local\pictures::active()).
        $DB->delete_records('task_adhoc', ['classname' => '\\mod_contentcreator\\task\\redraw_pictures']);
        upgrade_mod_savepoint(true, 2026122704, 'contentcreator');
    }

    return true;
}
