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
 * Content Creator - how long a course really takes.
 *
 * v16.0.7: replaces the fixed formula (1 min a topic + 20 min a slide + 5 min an activity,
 * x1.3 with voiceover), which ignored the course and showed "~3 hrs 30 min" for a course
 * that takes an hour.
 *
 * Every learning slide is timed on its own and the times are added up:
 *   1. the real length of its voiceover clip(s), measured on the server from the stored
 *      files (view.php hands the lengths over by file name);
 *   2. otherwise its voiceover script at WORDS_PER_SECOND (Chirp's normal pace);
 *   3. otherwise, with no voiceover, its words at READING_WPM;
 * and never less than MIN_SLIDE_SECONDS, so a picture or tile slide is not counted as nothing.
 * Each activity adds ACTIVITY_SECONDS and each knowledge-check question QUESTION_SECONDS.
 *
 * Pure: no DOM, no Moodle. The caller supplies the text of a slide and the question counts,
 * so this can be tested in node and used by player5 and the cc16 shell alike.
 *
 * @module     mod_contentcreator/cc-time-estimate
 * @copyright  2026 LMS-Labs
 * @license    http://www.gnu.org/copyleft/gpl.html GNU GPL v3 or later
 */

define([], function() {
    'use strict';

    var WORDS_PER_SECOND = 2.5;
    var READING_WPM = 200;
    var MIN_SLIDE_SECONDS = 20;
    var ACTIVITY_SECONDS = 120;
    var QUESTION_SECONDS = 45;

    /**
     * @param {String} text
     * @return {Number}
     */
    var countWords = function(text) {
        var t = String(text || '').replace(/<[^>]*>/g, ' ').replace(/&nbsp;/g, ' ').trim();
        return t ? t.split(/\s+/).length : 0;
    };

    /**
     * File name at the end of a stored clip's URL, or '' for anything that is not a stored file
     * (a data: URL, the 'pregenerated' sentinel, nothing).
     *
     * @param {*} url
     * @return {String}
     */
    var fileOf = function(url) {
        if (typeof url !== 'string' || url.indexOf('http') !== 0) {
            return '';
        }
        var parts = url.split('?')[0].split('#')[0].split('/');
        var last = parts[parts.length - 1] || '';
        try {
            return decodeURIComponent(last);
        } catch (e) {
            return last;
        }
    };

    /**
     * Measured seconds of a section's narration, or 0 when any part of it is unmeasured.
     * A section carries one clip, or (per-card narration) one clip on each card.
     *
     * @param {Object} section
     * @param {Object} clips File name => seconds.
     * @return {Number}
     */
    var measuredSeconds = function(section, clips) {
        clips = clips || {};
        var own = fileOf(section.voiceoverUrl);
        if (own) {
            return clips[own] > 0 ? clips[own] : 0;
        }
        var cards = section.cards || [];
        var total = 0;
        var any = false;
        for (var i = 0; i < cards.length; i++) {
            var c = cards[i];
            if (!c || !c.voiceoverUrl) {
                continue;
            }
            var f = fileOf(c.voiceoverUrl);
            if (!f || !(clips[f] > 0)) {
                return 0;
            }
            total += clips[f];
            any = true;
        }
        return any ? total : 0;
    };

    /**
     * Seconds for one learning slide.
     *
     * @param {Object} section A manifest section.
     * @param {Object} o See estimate().
     * @return {{seconds: Number, measured: Boolean}}
     */
    var learningSeconds = function(section, o) {
        var secs = o.voiced ? measuredSeconds(section, o.clips) : 0;
        var measured = secs > 0;
        if (!measured) {
            var words = countWords(o.text ? o.text(section) : '');
            secs = o.voiced ? words / WORDS_PER_SECOND : words / READING_WPM * 60;
        }
        if (o.voiced && o.speed > 0) {
            secs = secs / o.speed;
        }
        return {seconds: Math.max(MIN_SLIDE_SECONDS, secs), measured: measured};
    };

    /**
     * Does the section end in something the learner does: the classic player's activity slide,
     * or the v16 player's decision-point card.
     *
     * @param {Object} s
     * @return {Boolean}
     */
    var hasActivity = function(s) {
        if (s.activity && s.activity.activityType) {
            return true;
        }
        return (s.cards || []).some(function(c) {
            return c && c.cardType === 'decision-point';
        });
    };

    /**
     * The whole course, topic by topic.
     *
     * @param {Array} topics manifest.topics
     * @param {Object} o
     * @param {Boolean} o.voiced The course has voiceover switched on.
     * @param {Object} [o.clips] Stored clip file name => seconds.
     * @param {Function} [o.text] section => the words of that slide (its voiceover script).
     * @param {Function} [o.questions] topicId => number of knowledge-check questions.
     * @param {Number} [o.finalQuestions] Questions in the final check.
     * @param {Number} [o.speed] Learner's narration speed (1 = normal).
     * @param {Function} [o.isDone] slideId => true when the learner has finished that slide.
     * @return {Object} {seconds, left, final, topics: [{id, seconds, left, slides, activities, questions, measured,
     *     sections: [{id, seconds, activity, measured}]}]}
     */
    var estimate = function(topics, o) {
        o = o || {};
        var out = {seconds: 0, left: 0, final: 0, topics: []};
        (topics || []).forEach(function(t) {
            var row = {id: t.id, seconds: 0, left: 0, slides: 0, activities: 0, questions: 0, measured: true};
            var sections = t.sections || t.subtopics || [];
            row.sections = [];
            sections.forEach(function(s) {
                var l = learningSeconds(s, o);
                var sec = {id: s.id, seconds: l.seconds, activity: false, measured: l.measured};
                row.slides++;
                row.seconds += l.seconds;
                row.measured = row.measured && (!o.voiced || l.measured);
                if (!(o.isDone && o.isDone(s.id + '_learning'))) {
                    row.left += l.seconds;
                }
                if (hasActivity(s)) {
                    sec.activity = true;
                    sec.seconds += ACTIVITY_SECONDS;
                    row.slides++;
                    row.activities++;
                    row.seconds += ACTIVITY_SECONDS;
                    if (!(o.isDone && o.isDone(s.id + '_activity'))) {
                        row.left += ACTIVITY_SECONDS;
                    }
                }
                row.sections.push(sec);
            });
            row.questions = o.questions ? (o.questions(t.id) || 0) : 0;
            row.seconds += row.questions * QUESTION_SECONDS;
            row.left += row.questions * QUESTION_SECONDS;
            row.measured = row.measured && sections.length > 0;
            out.seconds += row.seconds;
            out.left += row.left;
            out.topics.push(row);
        });
        out.final = (o.finalQuestions || 0) * QUESTION_SECONDS;
        out.seconds += out.final;
        out.left += out.final;
        return out;
    };

    /**
     * Minutes to show. A topic rounds to the nearest minute; a course total rounds to the
     * nearest 5 minutes once it is past 10, because "About 1 hr 5 min" reads truer than
     * "About 1 hr 3 min" for something that is an estimate either way. Never 0.
     *
     * @param {Number} seconds
     * @param {Boolean} [isTotal]
     * @return {Number}
     */
    var minutes = function(seconds, isTotal) {
        var m = Math.round((seconds || 0) / 60);
        if (isTotal && m > 10) {
            m = Math.round(m / 5) * 5;
        }
        return Math.max(1, m);
    };

    return {
        WORDS_PER_SECOND: WORDS_PER_SECOND,
        READING_WPM: READING_WPM,
        MIN_SLIDE_SECONDS: MIN_SLIDE_SECONDS,
        ACTIVITY_SECONDS: ACTIVITY_SECONDS,
        QUESTION_SECONDS: QUESTION_SECONDS,
        countWords: countWords,
        fileOf: fileOf,
        measuredSeconds: measuredSeconds,
        hasActivity: hasActivity,
        estimate: estimate,
        minutes: minutes
    };
});
