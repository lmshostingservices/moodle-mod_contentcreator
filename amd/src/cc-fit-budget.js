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
 * Content Creator - fit budget audit for saved cards.
 *
 * v16.0.18: new courses are written to a word range per card field (prompts.js, CC_FIELD_SPECS).
 * Old courses were never measured against it, so a card can be far over what the slide shows.
 * This module measures a saved section against those same ranges and says which cards are over,
 * so a teacher-triggered refresh can rewrite only those. It changes nothing itself.
 *
 * @module     mod_contentcreator/cc-fit-budget
 * @copyright  2026 LMS-Labs
 * @license    http://www.gnu.org/copyleft/gpl.html GNU GPL v3 or later
 */
define([], function() {
    'use strict';

    /** A field may run this far over its ceiling before the card counts as over budget. */
    var TOLERANCE = 1.15;

    var words = function(v) {
        return String((v === null || v === undefined) ? '' : v).trim().split(/\s+/).filter(Boolean).length;
    };

    /**
     * Read every value at a spec path such as "sceneParts[].text" or "keyInfo".
     *
     * @param {Object} card Saved card.
     * @param {Object} spec Field spec ({path, alias}).
     * @return {Array} The text values found.
     */
    var values = function(card, spec) {
        var paths = [spec.path].concat(spec.alias || []);
        for (var p = 0; p < paths.length; p++) {
            var parts = paths[p].split('[]');
            var head = parts[0];
            var tail = (parts[1] || '').replace(/^\./, '');
            var base = card[head];
            if (base === undefined || base === null) {
                continue;
            }
            if (parts.length === 1) {
                return [base];
            }
            if (!Array.isArray(base)) {
                continue;
            }
            return base.map(function(it) {
                return tail ? (it ? it[tail] : '') : it;
            });
        }
        return [];
    };

    /**
     * Measure one card.
     *
     * @param {Object} specs The route's specs by card type (Prompts.getFieldSpecs(mode)).
     * @param {Object} card Saved card.
     * @return {Object} {cardType, over: [{label, n, words, max}], short: [...]}
     */
    var auditCard = function(specs, card) {
        var out = {cardType: card.cardType, over: [], short: []};
        var list = (specs && specs[card.cardType]) || [];
        list.forEach(function(spec) {
            values(card, spec).forEach(function(v, n) {
                var w = words(v);
                if (!w) {
                    return;
                }
                if (spec.max && w > Math.ceil(spec.max * TOLERANCE)) {
                    out.over.push({label: spec.label || spec.path, n: n + 1, words: w, max: spec.max});
                } else if (spec.min && w < spec.min) {
                    out.short.push({label: spec.label || spec.path, n: n + 1, words: w, min: spec.min});
                }
            });
        });
        return out;
    };

    /**
     * Measure a whole course.
     *
     * @param {Object} specs Route specs.
     * @param {Array} topics Manifest topics.
     * @return {Object} {over, short, cards, list: [{topicId, sectionId, cardIndex, ...audit}]}
     */
    var auditCourse = function(specs, topics) {
        var res = {over: 0, short: 0, cards: 0, list: []};
        (topics || []).forEach(function(t) {
            (t.sections || []).forEach(function(s) {
                (s.cards || []).forEach(function(c, i) {
                    var a = auditCard(specs, c);
                    res.cards++;
                    if (a.over.length) {
                        res.over++;
                    }
                    if (a.short.length) {
                        res.short++;
                    }
                    if (a.over.length || a.short.length) {
                        a.topicId = t.id;
                        a.sectionId = s.id;
                        a.cardIndex = i;
                        res.list.push(a);
                    }
                });
            });
        });
        return res;
    };

    return {auditCard: auditCard, auditCourse: auditCourse, words: words, TOLERANCE: TOLERANCE};
});
