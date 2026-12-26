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
 * Content Creator  -  Card slot renderer functions.
 *
 * Extracted from player5.js (v9.83 Phase-4) to reduce the monolithic player
 * file size.  Contains 24 card-slot render functions that generate the HTML
 * for each card-type slide component.
 *
 * Usage:
 *   CcCardSlots.init({ getLabel, escapeHtml, fixGrammar, getIcon,
 *                      resolveScenePartIcon, formatTextWithDocLinks });
 *   var html = CcCardSlots.renderPerformanceAnchor(section);
 *
 * The module is a singleton: call init() once before any render method.
 *
 * @module     mod_contentcreator/cc-card-slots
 * @package    mod_contentcreator
 * @copyright  2025 AI Grader
 * @license    http://www.gnu.org/copyleft/gpl.html GNU GPL v3 or later
 */
define(['mod_contentcreator/cc-state'], function(CcState) {
    'use strict';

    // v15.3.10 declared hasIcon and usesNumberedSteps here because the mental-model
    // renderer honoured a stored step icon. v15.3.18 removed that branch - the steps are
    // numbered unconditionally - so nothing in this module calls either any more, and they
    // are gone rather than left as two names that look like they are doing something.
    // player5.js still passes them into init(); an unread key in that object is harmless
    // and removing it there would be a change to the module boundary for no gain.
    var getLabel, escapeHtml, fixGrammar, getIcon,
        resolveScenePartIcon, formatTextWithDocLinks;

    /**
     * v15.3.13: the score a Challenge has to reach to count as complete.
     *
     * This number is stated to the learner on the challenge start screen AND enforced by
     * player5's _showChallengeComplete, which records `challengeComplete` for Moodle
     * completion tracking. Those two lived apart - the screen did not exist and the
     * enforcement was a bare `pct === 100` - which is the shape of defect that has cost
     * this plugin the most: one half of a contract moves and the other half is discovered
     * by a user. The lang string `completionallactivities` ("Student must complete all
     * activities at 100%") is the third copy; it is the setting label a teacher reads in
     * the module form, so it stays a lang string, but tests/js/test-challenge-start.js
     * asserts it still says the same number as this constant.
     *
     * Change it here and the start screen, the pass check and the test all move together.
     */
    var CC_CHALLENGE_PASS_PCT = 100;

    /**
     * Inject helper functions from player5.js scope.
     * Must be called before any render* method.
     * @param {Object} helpers
     */
    /**
     * v12.33 FIX-DP-SHUFFLE: Fisher-Yates shuffle  -  returns a new array so the
     * original card data is never mutated.  Used to randomise decision-point
     * option order so the correct answer is not always Option B.
     */
    function shuffleOptions(arr) {
        // v15.5.0 FIX-CC-ANSWER-IN-DOM: the option's position in the MANIFEST has to
        // survive the shuffle, because that is the only identifier the server can grade
        // against. Display order is deliberately not manifest order - that is the whole
        // point of shuffling - so the rendered index is no use for grading, and sending
        // the option's text instead would put the answer back on the wire.
        //
        // Copied rather than annotated in place: these objects are the manifest's own
        // and a teacher re-rendering the same card must not accumulate bookkeeping on it.
        var a = (arr || []).map(function(opt, i) {
            var copy = (opt && typeof opt === 'object') ? Object.assign({}, opt) : {text: String(opt || '')};
            copy._ccIndex = i;
            return copy;
        });
        for (var i = a.length - 1; i > 0; i--) {
            var j = Math.floor(Math.random() * (i + 1));
            var tmp = a[i]; a[i] = a[j]; a[j] = tmp;
        }
        return a;
    }

    // v13.94.3: getLabel() ends `return labels[key] || UI_LABELS['en'][key] || key`, so
    // it never returns a falsy value and `getLabel('x') || 'Fallback'` is dead code (see
    // the TOPICSTEXT_HEADINGS note below). Call it directly. _lbl() exists only for the
    // handful of strings that carry runtime values, which cannot be built by
    // concatenating translated fragments: word order differs by language, so the whole
    // sentence is one key with {placeholders} substituted in.
    function _lbl(key, params) {
        var s = getLabel(key);
        Object.keys(params || {}).forEach(function(k) {
            s = s.split('{' + k + '}').join(params[k]);
        });
        return s;
    }

    function init(helpers) {
        getLabel               = helpers.getLabel;
        escapeHtml             = helpers.escapeHtml;
        fixGrammar             = helpers.fixGrammar;
        getIcon                = helpers.getIcon;
        resolveScenePartIcon   = helpers.resolveScenePartIcon;
        formatTextWithDocLinks = helpers.formatTextWithDocLinks;
        // v15.4.6: the renderers can now ask which route they are drawing. See flowPill().
        getRoute               = helpers.getRoute || function() { return ''; };
        getSmartIcon           = helpers.getSmartIcon || getSmartIcon;
    }

    /** Supplied by player5 at init; returns the route this pack was built with. */
    var getRoute = function() { return ''; };

    /** v16.0.1: picks an icon from a sentence's own words (player5's keyword map). */
    var getSmartIcon = function() { return 'check-circle'; };

    /**
     * v16.0.1: true when the traditional (16) player is drawing the cards. The designed
     * text-card layout is only used there; the classic scrolling player keeps its plain
     * paragraphs exactly as before.
     */
    var designed = false;

    function setDesigned(on) {
        designed = !!on;
    }

    /**
     * Split a paragraph into sentences without breaking on common abbreviations
     * ("Mr. Lee", "e.g. a form"). The words are never changed: joining the result with
     * single spaces gives the paragraph back.
     *
     * @param {String} text
     * @return {Array}
     */
    function sentencesOf(text) {
        var t = String(text || '').replace(/\s+/g, ' ').trim();
        if (!t) { return []; }
        var out = [];
        var re = /[.!?]["'\u201d\u2019)]*\s+(?=["'\u201c\u2018(]?[A-Z0-9])/g;
        var start = 0;
        var m;
        while ((m = re.exec(t)) !== null) {
            var head = t.slice(start, m.index);
            if (/(?:^|\s)(?:Mr|Mrs|Ms|Dr|St|Prof|Sr|Jr|No|vs|etc|e\.g|i\.e|approx)$/i.test(head)) {
                continue;
            }
            out.push(t.slice(start, m.index + m[0].length).trim());
            start = m.index + m[0].length;
        }
        if (start < t.length) { out.push(t.slice(start).trim()); }
        return out.filter(Boolean);
    }

    /**
     * Group a paragraph's sentences into two or three tiles, in order. Null when the
     * paragraph reads better as plain text (one sentence, or more than six).
     *
     * @param {Array} ss Sentences.
     * @return {Array|null} Array of arrays of sentences.
     */
    function tilesOf(ss) {
        var n = ss.length;
        if (n < 2 || n > 6) { return null; }
        var groups = n <= 3 ? n : (n === 4 ? 2 : 3);
        var out = [];
        var at = 0;
        for (var g = 0; g < groups; g++) {
            var take = Math.ceil((n - at) / (groups - g));
            out.push(ss.slice(at, at + take));
            at += take;
        }
        return out;
    }

    var TILE_TONES = ['blue', 'green', 'purple'];

    /**
     * v16.0.1: the designed body of a text card for the traditional player.
     *
     * Every word of every paragraph is shown, in order, and each paragraph keeps its
     * `.cc5-prose-para[data-para-index]` element so the narration highlight follows it
     * exactly as before. Only the presentation changes: the first sentence leads in a
     * larger size, and the second paragraph's sentences sit in two or three tiles with
     * an icon each. Nothing is written by AI and nothing needs regenerating, so every
     * saved lesson gets it on first open.
     *
     * @param {Array} paras Paragraphs (plain text).
     * @return {String} HTML.
     */
    function renderDesignedProse(paras) {
        var html = '';
        paras.forEach(function(p, pi) {
            var text = fixGrammar(p);
            var ss = sentencesOf(text);
            if (pi === 0) {
                html += '<div class="cc5-prose-para cc16-ds-hero" data-para-index="0">';
                if (ss.length > 1) {
                    html += '<p class="cc16-ds-lead">' + escapeHtml(ss[0]) + '</p>'
                         +  '<p class="cc16-ds-body">' + escapeHtml(ss.slice(1).join(' ')) + '</p>';
                } else {
                    html += '<p class="cc16-ds-lead">' + escapeHtml(text) + '</p>';
                }
                html += '</div>';
                return;
            }
            var tiles = pi === 1 ? tilesOf(ss) : null;
            if (!tiles) {
                html += '<p class="cc5-prose-para cc16-ds-body" data-para-index="' + pi + '">'
                     +  escapeHtml(text) + '</p>';
                return;
            }
            html += '<div class="cc5-prose-para cc16-ds-tiles cc16-ds-n' + tiles.length + '" data-para-index="' + pi + '">';
            tiles.forEach(function(group, ti) {
                var tt = group.join(' ');
                // v16.0.7: a long tile (three or more sentences, or over about 40 words) reads as
                // two short paragraphs rather than one block. The words are unchanged.
                var words = tt.split(/\s+/).length;
                var cut = group.length >= 2 && (group.length >= 3 || words > 40) ? Math.ceil(group.length / 2) : 0;
                var paras = cut ? [group.slice(0, cut).join(' '), group.slice(cut).join(' ')] : [tt];
                html += '<div class="cc16-ds-tile cc16-ds-' + TILE_TONES[ti % TILE_TONES.length] + '">'
                     +  '<span class="cc16-ds-ico" aria-hidden="true">' + getIcon(getSmartIcon(tt)) + '</span>'
                     +  '<div class="cc16-ds-tile-copy">' + paras.map(function(pt) {
                         return '<p>' + escapeHtml(pt) + '</p>';
                     }).join('') + '</div></div>';
            });
            html += '</div>';
        });
        return html;
    }

    /**
     * The eyebrow pill above a card, in the register of the route that is running.
     *
     * FIX-CC-POLICY-NARRATIVE-LABELS (v15.4.6). These pills were hard-coded to the
     * narrative routes' wording, so a Policy & Compliance learner - reading a course
     * whose entire contract is "plain and exact, no manufactured drama", generated from
     * a system prompt that says "No dramatised breach" and "never a manufactured
     * incident" - was shown:
     *
     *     Scene Setting | What This Means | How to Handle It | Watch Out For |
     *     You Are Ready When You Can…
     *
     * "Scene Setting" over a clause from a code of conduct is the exact register the
     * route removes from the content, reintroduced by the chrome. It is also not what
     * the author was promised: the route advertises six card names on the mode-picker
     * card - Scope & Purpose, What the Policy Says, What You Must Do, Common
     * Misreadings, Compliance at a Glance, Check Your Understanding - and the learner
     * saw five different ones.
     *
     * The pill is a label, not content, so this is a lookup and not a new renderer.
     * Every other route is unchanged: an absent override falls through to the default
     * key, which is what all six of them already used.
     *
     * @param {String} defaultKey The label key the narrative routes use.
     * @param {String} cardType   The card being drawn.
     * @return {String} The resolved, escaped pill text.
     */
    var CC_ROUTE_PILL_LABELS = {
        policy: {
            'hook-scenario':      'policyCardScope',
            'concept-explainer':  'policyCardSays',
            'mental-model':       'policyCardDo',
            'mistakes':           'policyCardMisreadings',
            'competency-summary': 'policyCardGlance',
            'decision-point':     'policyCardCheck'
        }
    };

    function flowPill(defaultKey, cardType) {
        var byRoute = CC_ROUTE_PILL_LABELS[getRoute()];
        var key = (byRoute && byRoute[cardType]) || defaultKey;
        return escapeHtml(getLabel(key));
    }

    // ---------------------------------------------------------------------------
    // SENTENCE BEAT SPLITTER  -  v10.39
    // Breaks a single narrative paragraph into individual sentence "beats" for
    // card-per-sentence display. Returns the original string in a 1-element array
    // if no useful split is found (e.g. AI wrote a single long sentence).
    // ---------------------------------------------------------------------------
    /**
     * 16.4.19: the scene panels as shown. A quotation that runs across two panels (older courses were split that way)
     * is shown whole in the panel where it opens. Only the display changes: the stored panels, which the narration
     * was recorded from, are left as they are.
     *
     * @param {Array} parts
     * @return {Array}
     */
    function shownSceneParts(parts) {
        if (!Array.isArray(parts) || !CcState || typeof CcState.balanceSceneQuotes !== 'function') {
            return parts || [];
        }
        var copy = parts.map(function(p) {
            if (!p || typeof p !== 'object') {
                return p;
            }
            var c = {};
            Object.keys(p).forEach(function(k) {
                c[k] = p[k];
            });
            c.text = p.text || p.content || p.description || p.detail || p.body || p.narrative || '';
            return c;
        });
        var balanced = CcState.balanceSceneQuotes(copy);
        // One panel per stored panel, so each keeps its own picture and voice slot. If the repair would empty a panel,
        // show the panels as stored rather than leave a blank card.
        var emptied = balanced.some(function(c, i) {
            var was = parts[i] && (parts[i].text || parts[i].content || parts[i].description || '');
            return c && String(was).trim() && !String(c.text || '').trim();
        });
        return emptied ? parts : balanced;
    }

    function splitIntoBeats(text) {
        var raw = (text || '').replace(/[\r\n]+/g, ' ').replace(/\s{2,}/g, ' ').trim();
        // Split on ". UpperCase" boundaries (period-space-uppercase = sentence end).
        // Lookahead (?=[A-Z]) keeps the capital on the NEXT segment.
        var parts = raw.split(/\.\s+(?=[A-Z\u201C\u2018"'])/);
        var beats = [];
        for (var i = 0; i < parts.length; i++) {
            var s = parts[i].trim();
            if (!s) continue;
            // Re-attach the period that split() consumed, unless last segment
            if (i < parts.length - 1 && !/[.!?]$/.test(s)) { s += '.'; }
            if (s.length > 12) beats.push(s);
        }
        // Also split on "! " and "? " boundaries and collect those as extra beats
        if (beats.length <= 1) {
            var excParts = raw.split(/[!?]\s+(?=[A-Z])/);
            if (excParts.length >= 2) {
                beats = excParts.map(function(p) { return p.trim(); }).filter(function(p) { return p.length > 12; });
            }
        }
        return beats.length >= 2 ? beats : [raw];
    }

    /**
     * 16.4.4 (Jamie, 25 Dec 2026): the text cards a slide shows, in screen order, so each one can have a
     * picture of its own (card.partImages[i]). Mirrors the renderers: scene parts, mental-model steps and
     * concept insights when the card has them, otherwise the sentence beats of its content on story,
     * concept and applied cards, and each mistake on a mistakes card (16.4.31). Good/avoid and summaries return none.
     *
     * @param {Object} card A slide (one entry of section.cards).
     * @return {Array} Plain strings, one per text card.
     */
    function textParts(card) {
        if (!card || typeof card !== 'object') {
            return [];
        }
        var pick = function(x) {
            if (typeof x === 'string') {
                return x;
            }
            if (!x) {
                return '';
            }
            var t = x.text || x.content || x.description || x.detail || x.body || x.narrative || '';
            return ((x.title ? x.title + '. ' : '') + t).trim();
        };
        var list = function(arr) {
            return arr.map(pick).filter(function(t) {
                return !!t;
            });
        };
        var type = String(card.cardType || '');
        if (type === 'mental-model' && Array.isArray(card.steps) && card.steps.length) {
            return list(card.steps);
        }
        if (Array.isArray(card.sceneParts) && card.sceneParts.length &&
            (type === 'hook-scenario' || type === 'applied-scenario' || type === '')) {
            return list(card.sceneParts);
        }
        if (type === 'concept-explainer' && Array.isArray(card.conceptInsights) && card.conceptInsights.length) {
            return list(card.conceptInsights);
        }
        if (type === 'hook-scenario' || type === 'applied-scenario' || type === 'concept-explainer') {
            var content = card.content || card.bodyText || card.description || '';
            return content ? splitIntoBeats(content) : [];
        }
        // 16.4.31 (Jamie, 26 Dec 2026, "this slide didn't change images for each text card"): each mistake is a text
        // card too, so it has a picture of its own. Same items, same limit of four as renderMistakesCard().
        if (type === 'mistakes') {
            var mitems = (Array.isArray(card.items) && card.items.length) ? card.items :
                (card.errorItems || card.pitfallItems || []);
            return mitems.slice(0, 4).map(function(item) {
                if (typeof item === 'string') {
                    return item.trim();
                }
                var m = (item && (item.mistake || item.error || item.pitfall)) || '';
                var c = (item && item.consequence) || '';
                return (m + (m && c ? '. ' : '') + c).trim();
            }).filter(function(t) {
                return !!t;
            });
        }
        return [];
    }

    // ===========================================================================
    // 1. PERFORMANCE ANCHOR
    // ===========================================================================
    function renderPerformanceAnchor(section) {
        var html = '<div class="cc5-card cc5-performance-anchor-card">';
        html += '<div class="cc5-card-header">' + getIcon('anchor') + '<h4>' + escapeHtml(fixGrammar(section.heading || 'Performance Criteria')) + '</h4></div>';
        html += '<div class="cc5-card-body">';
        if (section.pcStatement)  html += '<p class="cc5-pc-statement">'  + escapeHtml(fixGrammar(section.pcStatement))  + '</p>';
        if (section.elementText)  html += '<p class="cc5-element-text">'  + escapeHtml(fixGrammar(section.elementText))  + '</p>';
        if (section.bodyText)     html += '<p>'                           + escapeHtml(fixGrammar(section.bodyText))     + '</p>';
        if (section.summaryLine)  html += '<p class="cc5-summary-line"><strong>' + escapeHtml(fixGrammar(section.summaryLine)) + '</strong></p>';
        html += '</div></div>';
        return html;
    }

    // ===========================================================================
    // 2. PLAIN ENGLISH
    // ===========================================================================
    function renderPlainEnglish(section) {
        var html = '<div class="cc5-card cc5-plain-english-card">';
        html += '<div class="cc5-card-header">' + getIcon('glasses') + '<h4>' + escapeHtml(fixGrammar(section.heading || 'What This Means on the Job')) + '</h4></div>';
        html += '<div class="cc5-card-body">';
        if (section.bodyText) html += '<p>' + escapeHtml(fixGrammar(section.bodyText)) + '</p>';
        // v10.54: keyPoints rendered as beautiful 4-card grid (not bulleted list)
        if (section.keyPoints && section.keyPoints.length) {
            var kpColors = ['orange', 'green', 'blue', 'purple'];
            var kpIcons  = ['lightbulb', 'check-circle', 'award', 'brain'];
            html += '<div class="cc5-kp-grid">';
            section.keyPoints.forEach(function(pt, idx) {
                var ptText = typeof pt === 'string' ? pt : (pt.text || '');
                if (!ptText) return;
                var colorClass = 'cc5-req-' + kpColors[idx % kpColors.length];
                var icon = kpIcons[idx % kpIcons.length];
                html += '<div class="cc5-requirement-card ' + colorClass + '">';
                html += '<div class="cc5-requirement-icon-circle">' + getIcon(icon) + '</div>';
                html += '<div class="cc5-requirement-content">';
                html += '<p class="cc5-requirement-desc">' + escapeHtml(fixGrammar(ptText)) + '</p>';
                html += '</div>';
                html += '</div>';
            });
            html += '</div>';
        }
        html += '</div></div>';
        return html;
    }

    // ===========================================================================
    // 3. ACTION BREAKDOWN
    // ===========================================================================
    function renderActionBreakdown(section) {
        var html = '<div class="cc5-card cc5-action-breakdown-card">';
        html += '<div class="cc5-card-header">' + getIcon('list-checks') + '<h4>' + escapeHtml(fixGrammar(section.heading || 'Action Breakdown')) + '</h4></div>';
        html += '<div class="cc5-card-body"><div class="cc5-action-grid">';
        if (section.actions && section.actions.length) {
            section.actions.forEach(function(action) {
                html += '<div class="cc5-action-item">';
                html += '<h5>' + escapeHtml(fixGrammar(action.heading || '')) + '</h5>';
                if (action.bullets && action.bullets.length) {
                    html += '<ul>';
                    action.bullets.forEach(function(b) { html += '<li>' + escapeHtml(fixGrammar(b)) + '</li>'; });
                    html += '</ul>';
                }
                html += '</div>';
            });
        }
        if (section.bodyText) html += '<p>' + escapeHtml(fixGrammar(section.bodyText)) + '</p>';
        html += '</div></div></div>';
        return html;
    }

    // ===========================================================================
    // 4. COMPETENCE STANDARD
    // ===========================================================================
    function renderCompetenceStandard(section) {
        var html = '<div class="cc5-card cc5-competence-standard-card">';
        html += '<div class="cc5-card-header">' + getIcon('clipboard-check') + '<h4>' + escapeHtml(fixGrammar(section.heading || 'To Be Competent You Must:')) + '</h4></div>';
        html += '<div class="cc5-card-body">';
        if (section.standardItems && section.standardItems.length) {
            html += '<ul class="cc5-standard-checklist">';
            section.standardItems.forEach(function(item) {
                html += '<li>' + getIcon('check-circle') + ' <span>' + escapeHtml(fixGrammar(typeof item === 'string' ? item : (item.text || ''))) + '</span></li>';
            });
            html += '</ul>';
        }
        if (section.bodyText) html += '<p>' + escapeHtml(fixGrammar(section.bodyText)) + '</p>';
        html += '</div></div>';
        return html;
    }

    // ===========================================================================
    // 5. ROUTE SCENARIO CARD (Workplace scenario-2 without turningPoint)
    // v9.75: Renders optimisationTips[]
    // ===========================================================================
    function renderRouteScenarioCard(section) {
        var html = '<div class="cc5-card cc5-scenario-card">';
        html += '<div class="cc5-card-header">' + getIcon('briefcase') + '<h4>' + escapeHtml(fixGrammar(section.heading || section.title || 'Scenario')) + '</h4></div>';
        html += '<div class="cc5-card-body">';
        if (section.context)     html += '<p class="cc5-scenario-context">' + escapeHtml(fixGrammar(section.context)) + '</p>';
        if (section.bodyText)    html += '<p>'                              + escapeHtml(fixGrammar(section.bodyText)) + '</p>';
        if (section.consequence) html += '<div class="cc5-scenario-consequence"><strong>Consequence:</strong> ' + escapeHtml(fixGrammar(section.consequence)) + '</div>';
        if (section.optimisationTips && section.optimisationTips.length) {
            html += '<div class="cc5-scenario-tips"><h5>' + (getLabel('tipsForHandling') || 'Tips for Handling This') + '</h5><ul class="cc5-tips-list">';
            section.optimisationTips.forEach(function(tip) { html += '<li>' + escapeHtml(fixGrammar(tip)) + '</li>'; });
            html += '</ul></div>';
        }
        html += '</div></div>';
        return html;
    }

    // ===========================================================================
    // 6. COMMON ERRORS
    // ===========================================================================
    function renderCommonErrors(section) {
        var html = '<div class="cc5-card cc5-common-errors-card">';
        html += '<div class="cc5-card-header">' + getIcon('alert-triangle') + '<h4>' + escapeHtml(fixGrammar(section.heading || 'Common Errors')) + '</h4></div>';
        html += '<div class="cc5-card-body">';
        if (section.errorItems && section.errorItems.length) {
            html += '<div class="cc5-error-items">';
            section.errorItems.forEach(function(item) {
                html += '<div class="cc5-error-item">';
                html += '<div class="cc5-error-text">' + getIcon('x-circle') + ' <span>' + escapeHtml(fixGrammar(item.error || '')) + '</span></div>';
                if (item.consequence) html += '<div class="cc5-error-consequence">' + escapeHtml(fixGrammar(item.consequence)) + '</div>';
                html += '</div>';
            });
            html += '</div>';
        }
        if (section.bodyText) html += '<p>' + escapeHtml(fixGrammar(section.bodyText)) + '</p>';
        html += '</div></div>';
        return html;
    }

    // ===========================================================================
    // 7. CONCEPT ANCHOR
    // ===========================================================================
    function renderConceptAnchor(section) {
        var html = '<div class="cc5-card cc5-concept-anchor-card">';
        html += '<div class="cc5-card-header">' + getIcon('lightbulb') + '<h4>' + escapeHtml(fixGrammar(section.heading || 'Core Concept')) + '</h4></div>';
        html += '<div class="cc5-card-body">';
        if (section.conceptDefinition) {
            // v13.94.3: hard-coded English sub-heading over translated body text.
            html += '<div class="cc5-concept-definition"><h5>' + escapeHtml(getLabel('definition')) + '</h5>';
            html += '<p>' + escapeHtml(fixGrammar(section.conceptDefinition)) + '</p></div>';
        }
        if (section.significance) {
            // v13.94.3: whyItMatters already existed in translations.js, unused here.
            html += '<div class="cc5-concept-significance"><h5>' + escapeHtml(getLabel('whyItMatters')) + '</h5>';
            html += '<p>' + escapeHtml(fixGrammar(section.significance)) + '</p></div>';
        }
        var terms = section.keyTerms || [];
        if (terms.length) {
            // v13.94.3: keyTerms already existed in translations.js, unused here.
            html += '<div class="cc5-concept-terms"><h5>' + escapeHtml(getLabel('keyTerms')) + '</h5><dl>';
            terms.forEach(function(t) {
                html += '<dt>' + escapeHtml(fixGrammar(t.term || '')) + '</dt>';
                html += '<dd>' + escapeHtml(fixGrammar(t.definition || '')) + '</dd>';
            });
            html += '</dl></div>';
        }
        if (section.bodyText) html += '<p>' + escapeHtml(fixGrammar(section.bodyText)) + '</p>';
        html += '</div></div>';
        return html;
    }

    // ===========================================================================
    // 8. THEORETICAL FRAMEWORK
    // v9.88 FIX BUG-RENDER-FW-APP: fw.application now rendered
    // ===========================================================================
    function renderTheoreticalFramework(section) {
        var html = '<div class="cc5-card cc5-theoretical-framework-card">';
        html += '<div class="cc5-card-header">' + getIcon('layers') + '<h4>' + escapeHtml(fixGrammar(section.heading || 'Theoretical Framework')) + '</h4></div>';
        html += '<div class="cc5-card-body">';
        if (section.frameworks && section.frameworks.length) {
            section.frameworks.forEach(function(fw) {
                // v15.4.14: a null or a bare string in this array used to throw on
                // `fw.name` and take the WHOLE SLIDE down - renderSlideContent's guard
                // caught it, so the learner got the fallback panel instead of the card,
                // with every other framework on it lost too. One malformed element should
                // cost its own row, not the slide. Found by feeding the renderer the shapes
                // saved manifests actually contain, not by a report.
                if (!fw) { return; }
                if (typeof fw === 'string') {
                    html += '<div class="cc5-framework-item"><h5>'
                         +  escapeHtml(fixGrammar(fw)) + '</h5></div>';
                    return;
                }
                if (typeof fw !== 'object') { return; }
                // A field that is an object rather than a string renders as the literal
                // text "[object Object]" on the card. Coerced to empty instead.
                var _fs = function(v) { return (typeof v === 'string') ? v : ''; };
                html += '<div class="cc5-framework-item"><h5>' + escapeHtml(fixGrammar(_fs(fw.name))) + '</h5>';
                if (_fs(fw.originator))  html += '<p class="cc5-fw-originator"><em>' + escapeHtml(fixGrammar(_fs(fw.originator))) + '</em></p>';
                html += '<p>' + escapeHtml(fixGrammar(_fs(fw.principle) || _fs(fw.description))) + '</p>';
                // v13.84: arrow glyph dropped in favour of a plain label, matching the
                // VET/Workplace/PD routes.
                if (_fs(fw.application)) html += '<p class="cc5-fw-application"><strong>' + escapeHtml(getLabel('application') || 'In practice') + ':</strong> <span>' + escapeHtml(fixGrammar(_fs(fw.application))) + '</span></p>';
                if (_fs(fw.limitation))  html += '<p class="cc5-fw-limitation">'  + getIcon('alert-circle')  + ' <span>' + escapeHtml(fixGrammar(_fs(fw.limitation))) + '</span></p>';
                // v13.84 FIX BUG-RENDER-FW-NEST: this closing tag was missing, so every
                // framework after the first was rendered INSIDE its predecessor —
                // the panel-in-panel-in-card nesting seen on the University route.
                html += '</div>';
            });
        }
        if (section.bodyText) html += '<p>' + escapeHtml(fixGrammar(section.bodyText)) + '</p>';
        html += '</div></div>';
        return html;
    }

    // ===========================================================================
    // 9. ANALYTICAL LENS
    // v9.86: analysisPrompts[] now rendered
    // ===========================================================================
    function renderAnalyticalLens(section) {
        var html = '<div class="cc5-card cc5-analytical-lens-card">';
        html += '<div class="cc5-card-header">' + getIcon('search') + '<h4>' + escapeHtml(fixGrammar(section.heading || 'Analytical Lens')) + '</h4></div>';
        html += '<div class="cc5-card-body">';
        var items = section.cognitiveConsiderations || section.considerations || [];
        if (items.length) {
            html += '<ul class="cc5-considerations-list">';
            items.forEach(function(c) { html += '<li>' + escapeHtml(fixGrammar(typeof c === 'string' ? c : (c.text || c.description || ''))) + '</li>'; });
            html += '</ul>';
        }
        if (section.analysisPrompts && section.analysisPrompts.length) {
            html += '<div class="cc5-analysis-prompts"><h5>' + (getLabel('analysisQuestions') || 'Analysis Questions') + ':</h5><ul>';
            section.analysisPrompts.forEach(function(p) { html += '<li>' + escapeHtml(fixGrammar(p)) + '</li>'; });
            html += '</ul></div>';
        }
        if (section.bodyText) html += '<p>' + escapeHtml(fixGrammar(section.bodyText)) + '</p>';
        html += '</div></div>';
        return html;
    }

    // ===========================================================================
    // 10. ETHICS CONSIDERATIONS
    // ===========================================================================
    function renderEthicsConsiderations(section) {
        var html = '<div class="cc5-card cc5-ethics-considerations-card">';
        html += '<div class="cc5-card-header">' + getIcon('scale') + '<h4>' + escapeHtml(fixGrammar(section.heading || 'Ethics & Legal Considerations')) + '</h4></div>';
        html += '<div class="cc5-card-body">';
        if (section.considerations && section.considerations.length) {
            html += '<div class="cc5-ethics-list">';
            section.considerations.forEach(function(c) {
                // v15.4.14: `typeof null === 'object'` is TRUE, so a null in this array
                // passed the first test and then threw on `c.dimension` - and the else
                // branch threw on `c.text` for the same value. Either way the exception
                // reached renderSlideContent's guard and cost the learner the whole slide,
                // not just the row. A field that is an object rather than a string was the
                // other half: it rendered as the literal text "[object Object]".
                if (!c) { return; }
                var _s = function(v) { return (typeof v === 'string') ? v : ''; };
                if (typeof c === 'string') {
                    html += '<div class="cc5-ethics-item">' + escapeHtml(fixGrammar(c)) + '</div>';
                    return;
                }
                if (typeof c !== 'object') { return; }
                var _dim = _s(c.dimension);
                var _body = _s(c.description) || _s(c.text);
                if (_dim) {
                    html += '<div class="cc5-ethics-item"><strong>' + escapeHtml(fixGrammar(_dim)) + ':</strong> ';
                    html += escapeHtml(fixGrammar(_body)) + '</div>';
                } else if (_body) {
                    html += '<div class="cc5-ethics-item">' + escapeHtml(fixGrammar(_body)) + '</div>';
                }
            });
            html += '</div>';
        }
        if (section.bodyText) html += '<p>' + escapeHtml(fixGrammar(section.bodyText)) + '</p>';
        html += '</div></div>';
        return html;
    }

    // ===========================================================================
    // 11. CASE STUDY
    // v9.65: Always renders criticalReflection block
    // ===========================================================================
    function renderCaseStudy(section) {
        var html = '<div class="cc5-card cc5-case-study-card">';
        html += '<div class="cc5-card-header">' + getIcon('file-text') + '<h4>' + escapeHtml(fixGrammar(section.heading || section.title || 'Case Study')) + '</h4></div>';
        html += '<div class="cc5-card-body">';
        if (section.context)  html += '<p class="cc5-case-context">' + escapeHtml(fixGrammar(section.context)) + '</p>';
        if (section.bodyText) html += '<p>' + escapeHtml(fixGrammar(section.bodyText)) + '</p>';
        if (section.analysisPrompts && section.analysisPrompts.length) {
            html += '<div class="cc5-analysis-prompts"><h5>Analysis Questions:</h5><ul>';
            section.analysisPrompts.forEach(function(p) { html += '<li>' + escapeHtml(fixGrammar(p)) + '</li>'; });
            html += '</ul></div>';
        }
        if (section.keyInsight) {
            // v13.94.3: hard-coded English sub-heading.
            html += '<div class="cc5-key-insight"><h5>' + escapeHtml(getLabel('keyInsight')) + '</h5><p>' + escapeHtml(fixGrammar(section.keyInsight)) + '</p></div>';
        }
        var reflectionText = section.criticalReflection ||
            'How does this case connect to your own professional context? What would you do differently?';
        // v13.94.3: hard-coded English sub-heading.
        html += '<div class="cc5-critical-reflection"><h5>' + escapeHtml(getLabel('criticalReflection')) + '</h5><p>' + escapeHtml(fixGrammar(reflectionText)) + '</p></div>';
        html += '</div></div>';
        return html;
    }

    // ===========================================================================
    // 12. BUSINESS IMPACT
    // ===========================================================================
    function renderBusinessImpact(section) {
        var html = '<div class="cc5-card cc5-business-impact-card">';
        html += '<div class="cc5-card-header">' + getIcon('trending-up') + '<h4>' + escapeHtml(fixGrammar(section.heading || 'Business Impact')) + '</h4></div>';
        html += '<div class="cc5-card-body">';
        if (section.impactStatement) {
            html += '<div class="cc5-impact-statement"><p>' + escapeHtml(fixGrammar(section.impactStatement)) + '</p></div>';
        }
        if (section.keyMetrics && section.keyMetrics.length) {
            // v13.94.3: hard-coded English sub-heading.
            html += '<div class="cc5-key-metrics"><h5>' + escapeHtml(getLabel('keyMetrics')) + '</h5><ul>';
            section.keyMetrics.forEach(function(m) { html += '<li>' + escapeHtml(fixGrammar(m)) + '</li>'; });
            html += '</ul></div>';
        }
        if (section.consequences && section.consequences.length) {
            html += '<ul class="cc5-consequences-list">';
            section.consequences.forEach(function(c) { html += '<li>' + escapeHtml(fixGrammar(c)) + '</li>'; });
            html += '</ul>';
        }
        if (section.bodyText) html += '<p>' + escapeHtml(fixGrammar(section.bodyText)) + '</p>';
        html += '</div></div>';
        return html;
    }

    // ===========================================================================
    // 13. ACTION FRAMEWORK
    // ===========================================================================
    function renderActionFramework(section) {
        var html = '<div class="cc5-card cc5-action-framework-card">';
        html += '<div class="cc5-card-header">' + getIcon('list-checks') + '<h4>' + escapeHtml(fixGrammar(section.heading || 'Action Framework')) + '</h4></div>';
        html += '<div class="cc5-card-body">';
        if (section.steps && section.steps.length) {
            html += '<ol class="cc5-action-steps">';
            section.steps.forEach(function(s) {
                if (typeof s === 'string') {
                    html += '<li>' + escapeHtml(fixGrammar(s)) + '</li>';
                } else {
                    html += '<li class="cc5-action-step-item">';
                    html += '<strong>' + escapeHtml(fixGrammar(s.action || s.text || '')) + '</strong>';
                    if (s.detail)     html += '<p>' + escapeHtml(fixGrammar(s.detail)) + '</p>';
                    if (s.timeframe)  html += '<span class="cc5-step-timeframe">' + escapeHtml(fixGrammar(s.timeframe)) + '</span>';
                    html += '</li>';
                }
            });
            html += '</ol>';
        }
        if (section.bodyText) html += '<p>' + escapeHtml(fixGrammar(section.bodyText)) + '</p>';
        html += '</div></div>';
        return html;
    }

    // ===========================================================================
    // 14. RISK CARD
    // ===========================================================================
    function renderRiskCard(section) {
        var html = '<div class="cc5-card cc5-risk-card">';
        html += '<div class="cc5-card-header">' + getIcon('alert-triangle') + '<h4>' + escapeHtml(fixGrammar(section.heading || 'Risk Assessment')) + '</h4></div>';
        html += '<div class="cc5-card-body">';
        if (section.risks && section.risks.length) {
            html += '<div class="cc5-risk-items">';
            section.risks.forEach(function(r) {
                html += '<div class="cc5-risk-item">';
                html += '<div class="cc5-risk-text">' + getIcon('alert-circle') + ' <span>' + escapeHtml(fixGrammar(r.risk || r.text || '')) + '</span></div>';
                if (r.likelihood)  html += '<div class="cc5-risk-likelihood"><strong>Likelihood:</strong> ' + escapeHtml(fixGrammar(r.likelihood)) + '</div>';
                if (r.impact)      html += '<div class="cc5-risk-impact">'      + escapeHtml(fixGrammar(r.impact))      + '</div>';
                if (r.consequence) html += '<div class="cc5-risk-consequence">' + escapeHtml(fixGrammar(r.consequence)) + '</div>';
                if (r.mitigation)  html += '<div class="cc5-risk-mitigation">'  + getIcon('check-circle') + ' <span>' + escapeHtml(fixGrammar(r.mitigation)) + '</span></div>';
                html += '</div>';
            });
            html += '</div>';
        }
        if (section.bodyText) html += '<p>' + escapeHtml(fixGrammar(section.bodyText)) + '</p>';
        html += '</div></div>';
        return html;
    }

    // ===========================================================================
    // 15. POLICY ALIGNMENT
    // ===========================================================================
    function renderPolicyAlignment(section) {
        var html = '<div class="cc5-card cc5-policy-alignment-card">';
        html += '<div class="cc5-card-header">' + getIcon('file-check') + '<h4>' + escapeHtml(fixGrammar(section.heading || 'Policy & Procedure Alignment')) + '</h4></div>';
        html += '<div class="cc5-card-body">';
        var pols = section.policyItems || section.policies || [];
        if (pols.length) {
            html += '<div class="cc5-policy-items">';
            pols.forEach(function(p) {
                if (typeof p === 'string') {
                    html += '<div class="cc5-policy-item"><p>' + escapeHtml(fixGrammar(p)) + '</p></div>';
                } else {
                    html += '<div class="cc5-policy-item">';
                    if (p.policy)      html += '<div class="cc5-policy-name"><strong>' + escapeHtml(fixGrammar(p.policy)) + '</strong></div>';
                    if (p.requirement) html += '<div class="cc5-policy-requirement">' + escapeHtml(fixGrammar(p.requirement)) + '</div>';
                    if (p.consequence) html += '<div class="cc5-policy-consequence"><em>' + escapeHtml(fixGrammar(p.consequence)) + '</em></div>';
                    if (p.text)        html += '<p>' + escapeHtml(fixGrammar(p.text)) + '</p>';
                    html += '</div>';
                }
            });
            html += '</div>';
        }
        if (section.bodyText) html += '<p>' + escapeHtml(fixGrammar(section.bodyText)) + '</p>';
        html += '</div></div>';
        return html;
    }

    // ===========================================================================
    // 16. SKILL ANCHOR
    // ===========================================================================
    function renderSkillAnchor(section) {
        var html = '<div class="cc5-card cc5-skill-anchor-card">';
        html += '<div class="cc5-card-header">' + getIcon('target') + '<h4>' + escapeHtml(fixGrammar(section.heading || 'Skill Anchor')) + '</h4></div>';
        html += '<div class="cc5-card-body">';
        if (section.skillStatement) {
            html += '<div class="cc5-skill-statement"><p>' + escapeHtml(fixGrammar(section.skillStatement)) + '</p></div>';
        }
        if (section.relevance) {
            // v13.94.3: hard-coded English sub-heading.
            html += '<div class="cc5-skill-relevance"><h5>' + escapeHtml(getLabel('whyThisMatters')) + '</h5>';
            html += '<p>' + escapeHtml(fixGrammar(section.relevance)) + '</p></div>';
        }
        var indicators = section.keyIndicators || [];
        if (indicators.length) {
            // v13.94.3: hard-coded English sub-heading.
            html += '<div class="cc5-skill-indicators"><h5>' + escapeHtml(getLabel('keyIndicators')) + '</h5><ul>';
            indicators.forEach(function(ind) { html += '<li>' + escapeHtml(fixGrammar(typeof ind === 'string' ? ind : (ind.text || ''))) + '</li>'; });
            html += '</ul></div>';
        }
        if (section.bodyText) html += '<p>' + escapeHtml(fixGrammar(section.bodyText)) + '</p>';
        html += '</div></div>';
        return html;
    }

    // ===========================================================================
    // 17. CORE FRAMEWORK
    // ===========================================================================
    function renderCoreFramework(section) {
        var html = '<div class="cc5-card cc5-core-framework-card">';
        html += '<div class="cc5-card-header">' + getIcon('layers') + '<h4>' + escapeHtml(fixGrammar(section.heading || 'Core Framework')) + '</h4></div>';
        html += '<div class="cc5-card-body">';
        var steps = section.frameworkSteps || [];
        if (steps.length) {
            html += '<ol class="cc5-framework-steps">';
            steps.forEach(function(s) {
                html += '<li class="cc5-framework-step"><div class="cc5-framework-step-content">';
                html += '<strong>' + escapeHtml(fixGrammar(s.step || '')) + '</strong>';
                html += '<p>' + (s.explanation ? escapeHtml(fixGrammar(s.explanation)) : '') + '</p>';
                html += '<p class="cc5-framework-example">' + (s.example ? '<em>' + escapeHtml(fixGrammar(s.example)) + '</em>' : '') + '</p>';
                html += '</div></li>';
            });
            html += '</ol>';
        }
        if (section.keyPrinciple) {
            // v13.94.3: keyPrinciple already existed in translations.js, unused here.
            html += '<div class="cc5-key-principle"><h5>' + escapeHtml(getLabel('keyPrinciple')) + '</h5>';
            html += '<p>' + escapeHtml(fixGrammar(section.keyPrinciple)) + '</p></div>';
        }
        if (section.bodyText) html += '<p>' + escapeHtml(fixGrammar(section.bodyText)) + '</p>';
        html += '</div></div>';
        return html;
    }

    // ===========================================================================
    // 18. APPLICATION GUIDE
    // ===========================================================================
    function renderApplicationGuide(section) {
        var html = '<div class="cc5-card cc5-application-guide-card">';
        html += '<div class="cc5-card-header">' + getIcon('compass') + '<h4>' + escapeHtml(fixGrammar(section.heading || 'Application Guide')) + '</h4></div>';
        html += '<div class="cc5-card-body">';
        var apps = section.applications || [];
        if (apps.length) {
            html += '<div class="cc5-application-items">';
            apps.forEach(function(a, idx) {
                html += '<div class="cc5-application-item">';
                html += '<div class="cc5-application-scenario-label">';
                html += '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="9 18 15 12 9 6"/></svg>';
                html += '<span>Scenario ' + (idx + 1) + '</span>';
                html += '</div>';
                html += '<div class="cc5-application-situation"><strong>' + escapeHtml(fixGrammar(a.situation || '')) + '</strong></div>';
                if (a.action)    html += '<div class="cc5-application-action">'    + escapeHtml(fixGrammar(a.action)) + '</div>';
                if (a.rationale) html += '<div class="cc5-application-rationale">' + getIcon('info') + ' <em>' + escapeHtml(fixGrammar(a.rationale)) + '</em></div>';
                html += '</div>';
            });
            html += '</div>';
        }
        if (section.bodyText) html += '<p>' + escapeHtml(fixGrammar(section.bodyText)) + '</p>';
        html += '</div></div>';
        return html;
    }

    // ===========================================================================
    // 19. COMMON PITFALLS
    // ===========================================================================
    function renderCommonPitfalls(section) {
        var html = '<div class="cc5-card cc5-common-pitfalls-card">';
        html += '<div class="cc5-card-header">' + getIcon('alert-triangle') + '<h4>' + escapeHtml(fixGrammar(section.heading || 'Where Experienced Professionals Go Wrong')) + '</h4></div>';
        html += '<div class="cc5-card-body">';
        var pitfalls = section.pitfallItems || [];
        if (pitfalls.length) {
            html += '<div class="cc5-pitfall-items">';
            pitfalls.forEach(function(p) {
                html += '<div class="cc5-pitfall-item"><div class="cc5-pitfall-cols">';
                html += '<div class="cc5-pitfall-negative">';
                html += '<div class="cc5-pitfall-text">' + getIcon('x-circle') + ' <span>' + escapeHtml(fixGrammar(p.pitfall || '')) + '</span></div>';
                if (p.consequence) html += '<div class="cc5-pitfall-consequence">' + escapeHtml(fixGrammar(p.consequence)) + '</div>';
                html += '</div>';
                html += '<div class="cc5-pitfall-positive">';
                if (p.correction) html += '<div class="cc5-pitfall-correction">' + getIcon('check-circle') + ' <span>' + escapeHtml(fixGrammar(p.correction)) + '</span></div>';
                html += '</div>';
                html += '</div></div>';
            });
            html += '</div>';
        }
        if (section.bodyText) html += '<p>' + escapeHtml(fixGrammar(section.bodyText)) + '</p>';
        html += '</div></div>';
        return html;
    }

    // ===========================================================================
    // 20. PD SCENARIO CARD (scenario-2 with turningPoint)
    // v9.88 FIX BUG-RENDER-PD-OPT: optimisationTips[] now rendered
    // ===========================================================================
    function renderPDScenarioCard(section) {
        var html = '<div class="cc5-card cc5-scenario-card cc5-pd-scenario-card">';
        html += '<div class="cc5-card-header">' + getIcon('briefcase') + '<h4>' + escapeHtml(fixGrammar(section.heading || section.title || 'Scenario')) + '</h4></div>';
        html += '<div class="cc5-card-body">';
        if (section.context)       html += '<p class="cc5-scenario-context">'       + escapeHtml(fixGrammar(section.context)) + '</p>';
        if (section.turningPoint)  html += '<div class="cc5-scenario-turning-point"><strong>Turning Point:</strong> ' + escapeHtml(fixGrammar(section.turningPoint)) + '</div>';
        if (section.consequence)   html += '<div class="cc5-scenario-consequence"><strong>Consequence:</strong> '   + escapeHtml(fixGrammar(section.consequence)) + '</div>';
        if (section.reflection) {
            if (typeof section.reflection === 'object' && section.reflection.question) {
                html += '<div class="cc5-scenario-reflection"><strong>Reflection:</strong> ' + escapeHtml(fixGrammar(section.reflection.question)) + '</div>';
                if (section.reflection.sampleAnswers && Array.isArray(section.reflection.sampleAnswers)) {
                    html += '<ul class="cc5-scenario-reflection-answers">';
                    section.reflection.sampleAnswers.forEach(function(ans) { html += '<li>' + escapeHtml(fixGrammar(ans)) + '</li>'; });
                    html += '</ul>';
                }
            } else {
                html += '<div class="cc5-scenario-reflection"><strong>Reflection:</strong> ' + escapeHtml(fixGrammar(section.reflection)) + '</div>';
            }
        }
        if (section.optimisationTips && section.optimisationTips.length) {
            html += '<div class="cc5-optimisation-tips"><h5>' + (getLabel('optimisationTips') || 'Optimisation Tips') + '</h5><ul>';
            section.optimisationTips.forEach(function(tip) { html += '<li>' + escapeHtml(fixGrammar(tip)) + '</li>'; });
            html += '</ul></div>';
        }
        if (section.bodyText) html += '<p>' + escapeHtml(fixGrammar(section.bodyText)) + '</p>';
        html += '</div></div>';
        return html;
    }

    // ===========================================================================
    // UNIFIED 7-CARD LEARNING FLOW (v10.27  -  applies to all 4 routes)
    // Card 1: Hook Scenario    -  scene-setting narrative
    // Card 2: Concept Explainer  -  "what you just saw means..."
    // Card 3: Mental Model     -  numbered step flow (signature UI)
    // Card 4: Applied Scenario  -  "later that day..." continuation
    // Card 5: Decision Point   -  interactive choice inside the story
    // Card 6: Mistakes         -  warning cards grounded in scenario
    // Card 7: Competency Summary  -  achievement checklist
    // ===========================================================================

    function renderHookScenario(section) {
        var html = '<div class="cc5-card cc5-hook-scenario-card">';
        // v13.94.3: flow-badge text was a hard-coded English literal, so a Japanese
        // module showed an English pill above translated prose. Same key the narration
        // uses in cc-state.js buildVoiceoverText().
        html += '<div class="cc5-flow-badge"><span class="cc5-flow-pill cc5-flow-pill-hook">' + flowPill('sceneSetting', 'hook-scenario') + '</span></div>';
        // v13.94.3: emitted unconditionally, but NO prompt asks for `title` on this card
        // type and no code assigns one - only card 6 gets a title. So this rendered a
        // literal <h3></h3> on every hook-scenario card of every VET/Workplace/PD
        // module, and .cc5-unified-title carries `margin: 0 0 14px 0`, i.e. a 14px
        // phantom gap under the flow badge. Guarded the way renderCompetencySummary
        // already guards its own title.
        if (section.title) {
            html += '<h3 class="cc5-unified-title">' + escapeHtml(fixGrammar(section.title)) + '</h3>';
        } else {
            // 16.4.19 (Jamie, 25 Dec 2026, 22:30: "initial scene has no title"): a slide saved without a title shows
            // its menu name as the heading, so it never opens on bare panels.
            html += '<h3 class="cc5-unified-title cc5-title-fallback">' + flowPill('sceneSetting', 'hook-scenario') + '</h3>';
        }

        // v10.43: sceneParts[]  -  named subsection cards with icons (preferred path)
        if (section.sceneParts && section.sceneParts.length) {
            html += '<div class="cc5-scene-parts cc5-scene-parts-hook">';
            var hookUsedIcons = new Set();
            shownSceneParts(section.sceneParts).forEach(function(part, idx) {
                var partText = part.text || part.content || part.description || part.detail || part.body || part.narrative || '';
                var resolvedIcon = resolveScenePartIcon(part.icon, part.title, partText, idx, 'hook-scenario', hookUsedIcons);
                html += '<div class="cc5-scene-part">';
                html += '<div class="cc5-scene-part-icon">';
                html += getIcon(resolvedIcon);
                html += '</div>';
                html += '<div class="cc5-scene-part-body">';
                if (part.title) html += '<div class="cc5-scene-part-title">' + escapeHtml(fixGrammar(part.title)) + '</div>';
                if (partText) html += '<p class="cc5-scene-part-text">' + escapeHtml(fixGrammar(partText)) + '</p>';
                html += '</div>';
                html += '</div>';
            });
            html += '</div>';
        } else {
            var content = section.content || section.bodyText || section.description || '';
            if (content) {
                var beats = splitIntoBeats(content);
                html += '<div class="cc5-scene-parts cc5-scene-parts-hook">';
                beats.forEach(function(beat, idx) {
                    html += '<div class="cc5-scene-part">';
                    html += '<div class="cc5-scene-part-icon" style="font-size:0.82rem;font-weight:700;">' + (idx + 1) + '</div>';
                    html += '<div class="cc5-scene-part-body">';
                    html += '<p class="cc5-scene-part-text">' + escapeHtml(fixGrammar(beat)) + '</p>';
                    html += '</div>';
                    html += '</div>';
                });
                html += '</div>';
            }
        }

        if (section.highlightText) {
            html += '<div class="cc5-scenario-highlight"><span>' + escapeHtml(fixGrammar(section.highlightText)) + '</span></div>';
        }
        html += '</div>';
        return html;
    }

    function renderConceptExplainer(section) {
        var html = '<div class="cc5-card cc5-concept-explainer-card">';
        // v13.94.3: hard-coded English flow badge - see renderHookScenario.
        html += '<div class="cc5-flow-badge"><span class="cc5-flow-pill cc5-flow-pill-concept">' + flowPill('whatThisMeans', 'concept-explainer') + '</span></div>';
        // v13.94.3: emitted unconditionally, but NO prompt asks for `title` on this card
        // type and no code assigns one - only card 6 gets a title. So this rendered a
        // literal <h3></h3> on every concept-explainer card of every VET/Workplace/PD
        // module, and .cc5-unified-title carries `margin: 0 0 14px 0`, i.e. a 14px
        // phantom gap under the flow badge. Guarded the way renderCompetencySummary
        // already guards its own title.
        if (section.title) {
            html += '<h3 class="cc5-unified-title">' + escapeHtml(fixGrammar(section.title)) + '</h3>';
        } else {
            // 16.4.19 (Jamie, 25 Dec 2026, 22:30: "initial scene has no title"): a slide saved without a title shows
            // its menu name as the heading, so it never opens on bare panels.
            html += '<h3 class="cc5-unified-title cc5-title-fallback">' + flowPill('whatThisMeans', 'concept-explainer') + '</h3>';
        }

        // v10.43: conceptInsights[]  -  named insight cards with icons (preferred path)
        // v11.54: Added colour-cycling (blue  ->  green  ->  orange  ->  purple) for visual hierarchy
        if (section.conceptInsights && section.conceptInsights.length) {
            var ciPalette = ['cc5-ci-blue', 'cc5-ci-green', 'cc5-ci-orange', 'cc5-ci-purple'];
            html += '<div class="cc5-concept-insights">';
            section.conceptInsights.forEach(function(insight, idx) {
                var colorClass = ciPalette[idx % ciPalette.length];
                // 16.4.19 (Jamie, 25 Dec 2026, 22:24: "what is the point of those sideways chevrons - they are just
                // using up valuable space"): the same chevron on every card said nothing, so it is gone.
                html += '<div class="cc5-concept-insight ' + colorClass + '">';
                html += '<div class="cc5-ci-body">';
                if (insight.title) html += '<div class="cc5-ci-title">' + escapeHtml(fixGrammar(insight.title)) + '</div>';
                var insightText = insight.text || insight.content || insight.description || '';
                if (insightText) html += '<p class="cc5-ci-text">' + escapeHtml(fixGrammar(insightText)) + '</p>';
                html += '</div>';
                html += '</div>';
            });
            html += '</div>';
        } else {
            // v10.39 / v11.54: Icon-based insight chips (no numbers) for legacy content
            var chipPalette   = ['cc5-chip-blue', 'cc5-chip-green', 'cc5-chip-orange', 'cc5-chip-purple'];
            var content = section.content || section.bodyText || section.description || '';
            if (content) {
                var beats = splitIntoBeats(content);
                html += '<div class="cc5-insight-chips">';
                beats.forEach(function(beat, idx) {
                    html += '<div class="cc5-insight-chip ' + chipPalette[idx % chipPalette.length] + '">';
                    html += '<p>' + escapeHtml(fixGrammar(beat)) + '</p>';
                    html += '</div>';
                });
                html += '</div>';
            }
            if (section.conceptItems && section.conceptItems.length) {
                html += '<div class="cc5-concept-items-grid">';
                section.conceptItems.forEach(function(item) {
                    html += '<div class="cc5-concept-item">';
                    if (item.icon) html += '<div class="cc5-concept-item-icon">' + getIcon(item.icon) + '</div>';
                    html += '<div class="cc5-concept-item-body">';
                    if (item.title) html += '<h5>' + escapeHtml(fixGrammar(item.title)) + '</h5>';
                    if (item.description) html += '<p>' + escapeHtml(fixGrammar(item.description)) + '</p>';
                    html += '</div></div>';
                });
                html += '</div>';
            }
        }

        // v10.97: Legal Link panel  -  audit-visible legislation anchor
        if (section.legalLink && section.legalLink.legislationName) {
            html += '<div class="cc5-legal-link">';
            // v13.94.3: PD carries labelKey 'whatThePrincipleRequires'; v13.96: Workplace
            // carries 'whatThePolicyRequires'. Both set in generator.js.
            var _llKey = section.legalLink.labelKey || 'whatTheLawSays';
            html += '<div class="cc5-legal-link-header">' + getIcon(_llKey === 'whatTheLawSays' ? 'shield-check' : (_llKey === 'whatThePolicyRequires' ? 'clipboard-check' : 'award')) + '<span class="cc5-legal-link-label">' + escapeHtml(getLabel(_llKey)) + '</span></div>';
            html += '<div class="cc5-legal-link-body">';
            html += '<p class="cc5-legal-link-legislation"><strong>' + escapeHtml(fixGrammar(section.legalLink.legislationName)) + '</strong></p>';
            if (section.legalLink.legalObligation) {
                html += '<p class="cc5-legal-link-obligation">' + escapeHtml(fixGrammar(section.legalLink.legalObligation)) + '</p>';
            }
            if (section.legalLink.scenarioConnection) {
                html += '<p class="cc5-legal-link-connection">' + escapeHtml(fixGrammar(section.legalLink.scenarioConnection)) + '</p>';
            }
            html += '</div>';
            html += '</div>';
        }

        html += '</div>';
        return html;
    }

    function renderMentalModel(section) {
        var html = '<div class="cc5-card cc5-mental-model-card">';
        // v13.94.3: hard-coded English flow badge - see renderHookScenario.
        html += '<div class="cc5-flow-badge"><span class="cc5-flow-pill cc5-flow-pill-mental">' + flowPill('howToHandleIt', 'mental-model') + '</span></div>';
        // v13.94.3: emitted unconditionally, but NO prompt asks for `title` on this card
        // type and no code assigns one - only card 6 gets a title. So this rendered a
        // literal <h3></h3> on every mental-model card of every VET/Workplace/PD
        // module, and .cc5-unified-title carries `margin: 0 0 14px 0`, i.e. a 14px
        // phantom gap under the flow badge. Guarded the way renderCompetencySummary
        // already guards its own title.
        if (section.title) {
            html += '<h3 class="cc5-unified-title">' + escapeHtml(fixGrammar(section.title)) + '</h3>';
        } else {
            // 16.4.19 (Jamie, 25 Dec 2026, 22:30: "initial scene has no title"): a slide saved without a title shows
            // its menu name as the heading, so it never opens on bare panels.
            html += '<h3 class="cc5-unified-title cc5-title-fallback">' + flowPill('howToHandleIt', 'mental-model') + '</h3>';
        }
        var steps = section.steps || [];
        if (steps.length) {
            // v10.83: Card layout  -  mirrors scene-parts style with purple palette.
            // Numbers (1, 2, 3) or icons appear in the left icon circle; step title
            // is the uppercase label; detail is the body text.
            html += '<div class="cc5-scene-parts cc5-scene-parts-mental">';
            steps.forEach(function(s, idx) {
                html += '<div class="cc5-scene-part">';
                html += '<div class="cc5-scene-part-icon">';
                // v15.3.10: NUMBERED, always - unless a teacher picked an icon by hand.
                //
                // This was `if (s.icon) getIcon(s.icon)`, and getIcon turns an unknown
                // name into a shield. The model was asked for an icon name and (on
                // General and Policy) never told which names exist, so every step of
                // every mental-model card rendered the same shield. The number fallback
                // below it could never run, because s.icon was never empty.
                //
                // A mental-model card is a process and the prompt lets the model pick
                // the framework - PDCA, GROW, 5 Whys, Diagnose-Test-Correct - so no
                // fixed icon set fits them all. The step NUMBER fits every one of them
                // and tells the learner where they are in the sequence.
                // v15.3.18: NUMBERED. No exception, including for a teacher-set icon.
                //
                // v15.3.10 numbered the steps "unless a teacher picked an icon by hand",
                // and read that choice from `s.icon` - the same field the model writes its
                // own guess into. The two are indistinguishable once they are in one
                // field, so the number appeared only when the model's guess happened not
                // to be a real icon name. A live card showed icons on steps 1 and 2 and
                // numbers on steps 3 and 4.
                //
                // generator.js now strips the model's icon at normalisation, which fixes
                // newly generated packs - but every pack already saved still carries it,
                // and those cards would keep rendering mixed forever. Numbering here fixes
                // the existing ones too.
                //
                // This is also the honest design. A mental-model card is a sequence and
                // the prompt lets the model choose the framework - PDCA, GROW, 5 Whys,
                // Diagnose-Test-Correct - so no icon set fits them all, while the position
                // in the sequence is the one thing every framework has. The step icon
                // pickers have been removed from both card editors to match.
                html += '<span class="cc5-mm-step-number">' + (idx + 1) + '</span>';
                html += '</div>';
                html += '<div class="cc5-scene-part-body">';
                var stepTitle = s.step || s.action || s.title || '';
                if (stepTitle) html += '<div class="cc5-scene-part-title">' + escapeHtml(fixGrammar(stepTitle)) + '</div>';
                var detail = s.detail || s.description || s.explanation || '';
                if (detail) html += '<p class="cc5-scene-part-text">' + escapeHtml(fixGrammar(detail)) + '</p>';
                html += '</div>';
                html += '</div>';
            });
            html += '</div>';
        }
        html += '</div>';
        return html;
    }

    function renderAppliedScenario(section) {
        var html = '<div class="cc5-card cc5-applied-scenario-card">';
        // v13.94.3: hard-coded English flow badge - see renderHookScenario.
        html += '<div class="cc5-flow-badge"><span class="cc5-flow-pill cc5-flow-pill-applied">' + escapeHtml(getLabel('onTheJob')) + '</span></div>';
        html += '<div class="cc5-continuity-banner">';
        html += '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2"><path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71"/><path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71"/></svg>';
        // v13.94.3: hard-coded English continuity banner.
        html += '<span>' + escapeHtml(getLabel('continuingTheScenario')) + '</span>';
        html += '</div>';
        // v13.94.3: emitted unconditionally, but NO prompt asks for `title` on this card
        // type and no code assigns one - only card 6 gets a title. So this rendered a
        // literal <h3></h3> on every applied-scenario card of every VET/Workplace/PD
        // module, and .cc5-unified-title carries `margin: 0 0 14px 0`, i.e. a 14px
        // phantom gap under the flow badge. Guarded the way renderCompetencySummary
        // already guards its own title.
        if (section.title) {
            html += '<h3 class="cc5-unified-title">' + escapeHtml(fixGrammar(section.title)) + '</h3>';
        } else {
            // 16.4.19 (Jamie, 25 Dec 2026, 22:30: "initial scene has no title"): a slide saved without a title shows
            // its menu name as the heading, so it never opens on bare panels.
            html += '<h3 class="cc5-unified-title cc5-title-fallback">' + escapeHtml(getLabel('onTheJob')) + '</h3>';
        }

        if (section.sceneParts && section.sceneParts.length) {
            html += '<div class="cc5-scene-parts cc5-scene-parts-applied">';
            var appliedUsedIcons = new Set();
            shownSceneParts(section.sceneParts).forEach(function(part, idx) {
                var partText = part.text || part.content || part.description || part.detail || part.body || part.narrative || '';
                var resolvedIcon = resolveScenePartIcon(part.icon, part.title, partText, idx, 'applied-scenario', appliedUsedIcons);
                html += '<div class="cc5-scene-part">';
                html += '<div class="cc5-scene-part-icon">';
                html += getIcon(resolvedIcon);
                html += '</div>';
                html += '<div class="cc5-scene-part-body">';
                if (part.title) html += '<div class="cc5-scene-part-title">' + escapeHtml(fixGrammar(part.title)) + '</div>';
                if (partText) html += '<p class="cc5-scene-part-text">' + escapeHtml(fixGrammar(partText)) + '</p>';
                html += '</div>';
                html += '</div>';
            });
            html += '</div>';
        } else {
            var content = section.content || section.bodyText || section.description || '';
            if (content) {
                var beats = splitIntoBeats(content);
                html += '<div class="cc5-scene-parts cc5-scene-parts-applied">';
                beats.forEach(function(beat, idx) {
                    html += '<div class="cc5-scene-part">';
                    html += '<div class="cc5-scene-part-icon" style="font-size:0.82rem;font-weight:700;">' + (idx + 1) + '</div>';
                    html += '<div class="cc5-scene-part-body">';
                    html += '<p class="cc5-scene-part-text">' + escapeHtml(fixGrammar(beat)) + '</p>';
                    html += '</div>';
                    html += '</div>';
                });
                html += '</div>';
            }
        }

        if (section.highlightText) {
            html += '<div class="cc5-scenario-highlight cc5-applied-highlight"><span>' + escapeHtml(fixGrammar(section.highlightText)) + '</span></div>';
        }
        html += '</div>';
        return html;
    }

    function renderDecisionPoint(section) {
        var html = '<div class="cc5-card cc5-decision-point-card">';
        // v13.94.3: yourDecision already existed in translations.js, unused here.
        html += '<div class="cc5-flow-badge"><span class="cc5-flow-pill cc5-flow-pill-decision">' + flowPill('yourDecision', 'decision-point') + '</span></div>';
        html += '<div class="cc5-continuity-banner cc5-activity-banner">';
        html += '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2"><polyline points="9 11 12 14 22 4"/><path d="M21 12v7a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11"/></svg>';
        // v13.94.3: hard-coded English activity banner.
        html += '<span>' + escapeHtml(getLabel('nowCompleteActivityConfirm')) + '</span>';
        html += '</div>';
        // v13.94.3: same unconditional empty <h3> as the other five 7-card renderers -
        // no prompt asks for `title` here either, so this shipped a 14px phantom gap
        // under the flow badge. Guarded to match renderCompetencySummary.
        if (section.title) {
            html += '<h3 class="cc5-unified-title">' + escapeHtml(fixGrammar(section.title)) + '</h3>';
        } else {
            // 16.4.19 (Jamie, 25 Dec 2026, 22:30: "initial scene has no title"): a slide saved without a title shows
            // its menu name as the heading, so it never opens on bare panels.
            html += '<h3 class="cc5-unified-title cc5-title-fallback">' + flowPill('yourDecision', 'decision-point') + '</h3>';
        }
        // v15.3.13: this is the fallback renderer - reached only when a pack yields
        // neither flip cards nor sort items, so there is no three-activity challenge to
        // build. It still has to show all three questions, because the card it is drawing
        // is the same card. Rendered stacked rather than one at a time: there is no
        // activity panel here to page within, and the fold argument that drives the
        // one-at-a-time quiz does not apply to a card with nothing after it.
        var _dpQuestions = (Array.isArray(section.questions) && section.questions.length)
            ? section.questions
            : [{question: section.question || '', options: section.options || []}];
        var letters = ['A', 'B', 'C', 'D'];
        _dpQuestions.forEach(function(_q, _qi) {
        // v15.3.13: each question gets its own wrapper, and it is load-bearing rather
        // than cosmetic. The Try Again handlers scope themselves with
        // closest('.cc5-quiz-question'); without an element to find they fall back to
        // the whole card, and pressing Try Again on question 2 wipes question 1.
        // Stacked rather than one-at-a-time here - this fallback card has no activity
        // panel to page within, and nothing follows it, so the fold argument that drives
        // the challenge quiz does not apply.
        html += '<div class="cc5-quiz-question cc5-quiz-question-stacked" data-q="' + _qi + '">';
        if (_q.question) {
            html += '<p class="cc5-dp-question">'
                 +  (_dpQuestions.length > 1 ? (_qi + 1) + '. ' : '')
                 +  escapeHtml(fixGrammar(_q.question)) + '</p>';
        }
        var opts = shuffleOptions(_q.options || []); // v12.33 FIX-DP-SHUFFLE
        if (opts.length) {
            html += '<div class="cc5-dp-options" data-answered="false">';
            opts.forEach(function(opt, idx) {
                var letter = letters[idx] || String.fromCharCode(65 + idx);
                // v13.86: correctness was conveyed by a background colour plus a CSS ::after
                // glyph on a permanently empty span, on a div with no aria-pressed, no
                // aria-disabled once locked, and feedback in no live region.
                // v15.5.0 FIX-CC-ANSWER-IN-DOM. This element used to carry
                // data-correct="true" on the winning option, the "Correct answer" flag
                // beside it, every option's feedback text, and the URL of every
                // option's feedback narration. All four named the answer, in the
                // markup, before the learner had clicked anything: Elements panel,
                // Ctrl-U, or a screen reader walking the card would all give it away.
                // The plugin's own v15.4.6 note conceded the point - "that last one is
                // not an assessment - the answer is on screen".
                //
                // What ships now is the option text and its manifest index. The
                // verdict, the feedback and the identity of the correct option come
                // back from mod_contentcreator_check_answer after the learner commits,
                // and the handler in player5.js fills the empty nodes below.
                var _oidx = (typeof opt._ccIndex === 'number') ? opt._ccIndex : idx;
                html += '<div class="cc5-dp-option" data-idx="' + idx + '" data-oidx="' + _oidx + '" role="button" tabindex="0" aria-pressed="false">';
                html += '<span class="cc5-dp-option-letter">' + letter + '</span>';
                html += '<div class="cc5-dp-option-body">';
                html += '<span class="cc5-dp-option-text">' + escapeHtml(fixGrammar(opt.text || '')) + '</span>';
                html += '<div class="cc5-dp-feedback" role="status" aria-live="polite" style="display:none;"></div>';
                html += '</div>';
                html += '<span class="cc5-dp-result-icon" aria-hidden="true"></span>';
                html += '<span class="cc5-sr-only cc5-dp-result-text"></span>';
                html += '</div>';
            });
            html += '</div>';
            // v10.36: Try Again button  -  shown only after an incorrect answer; hidden by default
            html += '<div class="cc5-dp-try-again" style="display:none;">';
            // v13.94.3: hard-coded English label AND aria-label; tryAgain already
            // existed in translations.js, unused here.
            html += '<button type="button" class="cc5-dp-try-again-btn" aria-label="' + escapeHtml(getLabel('tryAgain')) + '">';
            html += '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><polyline points="1 4 1 10 7 10"/><path d="M3.51 15a9 9 0 1 0 .49-4.95"/></svg>';
            html += ' ' + escapeHtml(getLabel('tryAgain')) + '</button>';
            html += '</div>';
        }
        html += '</div>';
        });
        html += '</div>';
        return html;
    }

    function renderMistakesCard(section) {
        var html = '<div class="cc5-card cc5-mistakes-card">';
        // v13.94.3: hard-coded English flow badge - see renderHookScenario.
        html += '<div class="cc5-flow-badge"><span class="cc5-flow-pill cc5-flow-pill-mistakes">' + flowPill('watchOutFor', 'mistakes') + '</span></div>';
        // v13.94.3: emitted unconditionally, but NO prompt asks for `title` on this card
        // type and no code assigns one - only card 6 gets a title. So this rendered a
        // literal <h3></h3> on every mistakes card of every VET/Workplace/PD
        // module, and .cc5-unified-title carries `margin: 0 0 14px 0`, i.e. a 14px
        // phantom gap under the flow badge. Guarded the way renderCompetencySummary
        // already guards its own title.
        if (section.title) {
            html += '<h3 class="cc5-unified-title">' + escapeHtml(fixGrammar(section.title)) + '</h3>';
        } else {
            // 16.4.19 (Jamie, 25 Dec 2026, 22:30: "initial scene has no title"): a slide saved without a title shows
            // its menu name as the heading, so it never opens on bare panels.
            html += '<h3 class="cc5-unified-title cc5-title-fallback">' + flowPill('watchOutFor', 'mistakes') + '</h3>';
        }
        html += '<div class="cc5-mistakes-list">';
        var items = section.items || [];
        var legacyItems = section.errorItems || section.pitfallItems || [];
        var allItems = items.length ? items : legacyItems;
        var mistakesUsedIcons = new Set();
        // v16.0.18: at most four mistakes, so they fit the stage without scrolling.
        allItems.slice(0, 4).forEach(function(item) {
            var mistake = typeof item === 'string' ? item : (item.mistake || item.error || item.pitfall || '');
            var cost = typeof item === 'string' ? '' : (item.consequence || '');
            var fix = typeof item === 'string' ? '' : (item.fix || item.instead || item.action || '');
            var fixHead = typeof item === 'string' ? '' : (item.fixTitle || '');
            // 16.4.2: text pasted from a PDF keeps the PDF's line wraps ("and begins\ndigging at full depth"). A line
            // break in the middle of a sentence is a wrap, not a paragraph, so it is read as a space; otherwise the
            // first wrapped line showed in the red box and the rest in a false "Instead" box (Jamie, 25 Dec 2026).
            cost = String(cost).replace(/([^\n.!?:;])[ \t]*\n[ \t]*(?=[a-z])/g, '$1 ');
            // Older courses hold the better move as the second paragraph of the consequence.
            // 16.4.23 (Jamie, 25 Dec 2026, 22:58, "What goes wrong without proper signage": the green "Instead" box
            // held more of the consequence): only a second paragraph that reads as an action is the better move.
            // Anything else stays with the consequence, in the red box.
            if (!fix && cost) {
                var paras = String(cost).split(/\n+/).map(function(t) {
                    return t.trim();
                }).filter(Boolean);
                var actionRe = /^(instead|always|never|make sure|ensure|check|confirm|stop|set up|use|take|plan|place|keep|talk|ask|communicate|before|follow|apply|wear|inspect|review|identify|install|position|report|record|speak|tell|get|walk|look|read|clarify|agree|wait|slow|move|adjust|update|reposition|brief|consult|seek|establish|put|start|treat|test|replace|request)\b/i;
                if (paras.length > 1 && actionRe.test(paras[paras.length - 1])) {
                    cost = paras.slice(0, -1).join('\n');
                    fix = paras[paras.length - 1];
                }
            }
            var xIcon = '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg>';
            var okIcon = '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>';
            html += '<div class="cc5-mistake-item">';
            html += '<div class="cc5-mistake-half cc5-mistake-bad">';
            html += '<div class="cc5-mistake-header"><div class="cc5-mistake-icon">' + xIcon + '</div>';
            html += '<p class="cc5-mistake-text">' + escapeHtml(fixGrammar(mistake)) + '</p></div>';
            if (cost) {
                String(cost).split(/\n+/).forEach(function(cp) {
                    if (cp.trim()) {
                        html += '<p class="cc5-mistake-sub">' + escapeHtml(fixGrammar(cp.trim())) + '</p>';
                    }
                });
            }
            html += '</div>';
            if (fix) {
                html += '<div class="cc5-mistake-half cc5-mistake-good">';
                html += '<div class="cc5-mistake-header"><div class="cc5-mistake-icon">' + okIcon + '</div>';
                html += '<p class="cc5-mistake-text">' + escapeHtml(fixGrammar(fixHead || 'Instead')) + '</p></div>';
                html += '<p class="cc5-mistake-sub">' + escapeHtml(fixGrammar(fix)) + '</p>';
                html += '</div>';
            }
            html += '</div>';
        });
        html += '</div></div>';
        return html;
    }

    function renderCompetencySummary(section) {
        var html = '<div class="cc5-card cc5-competency-summary-card">';
        // v15.1.1: was a hard-coded English literal while all six sibling flow badges went
        // through getLabel() in v13.94.3 - this one card type was missed, so every language
        // showed an English badge on competency-summary (VET/Workplace/PD card 6, and
        // General's Consolidate card). The key already exists in all 52 languages.
        html += '<div class="cc5-flow-badge"><span class="cc5-flow-pill cc5-flow-pill-summary">' + flowPill('youAreReadyWhenYouCan', 'competency-summary') + '</span></div>';
        // v11.02 FIX-COMP-TITLE-DOUBLE: Suppress the title if it essentially duplicates
        // the badge text (old prompts used "You Are Ready When You Can" as the
        // example, so ChatGPT copied it verbatim). Compared against the English forms
        // deliberately: the duplication being guarded against comes from the prompt, which
        // is always English, regardless of the display language of the badge above.
        var _compTitle = (section.title || '').replace(/[^a-zA-Z]/g, '').toLowerCase();
        var _compBadgeDupe = _compTitle === 'youarereadywhenyoucan' || _compTitle === 'youhavethisskillwhenyoucan';
        if (!_compBadgeDupe && section.title) {
            html += '<h3 class="cc5-unified-title">' + escapeHtml(fixGrammar(section.title)) + '</h3>';
        }

        var goodItems = section.goodItems || [];
        var badItems  = section.badItems  || [];

        // v10.43b: Promote legacy items[] to goodItems so old content also uses the
        // dual-column layout rather than the plain checklist fallback.
        if (!goodItems.length && !badItems.length) {
            var legacyItems = section.items || section.standardItems || [];
            if (legacyItems.length) {
                goodItems = legacyItems; // treat all old items as "good" criteria
            }
        }

        if (goodItems.length || badItems.length) {
            // Dual-column layout.  When only goodItems exist (legacy content upgrade),
            // use cc5-dos-donts--single so the column spans the full width.
            var layoutClass = (goodItems.length && badItems.length)
                ? 'cc5-dos-donts'
                : 'cc5-dos-donts cc5-dos-donts--single';
            html += '<div class="' + layoutClass + '">';

            if (goodItems.length) {
                html += '<div class="cc5-dos-column">';
                html += '<div class="cc5-column-header cc5-dos-header">';
                html += '<span class="cc5-list-icon">' + getIcon('check-circle') + '</span>';
                // v13.94.3: hard-coded English column header. Same key the narration uses.
                html += '<strong>' + escapeHtml(getLabel('whatGoodLooksLike')) + '</strong>';
                html += '</div>';
                html += '<ul class="cc5-dos-list">';
                goodItems.forEach(function(item) {
                    var text = typeof item === 'string' ? item : (item.text || item.behaviour || item.criterion || '');
                    // v13.95.8: the benefit line is the mirror of the consequence on the
                    // "What to Avoid" side, so both columns read as a short label plus one
                    // explanatory line. Modules saved before this carry no benefit and
                    // render as a single line exactly as they did.
                    var benefit = (typeof item === 'string') ? '' : (item.benefit || '');
                    html += '<li class="cc5-do-item">';
                    html += '<span class="cc5-list-icon">' + getIcon('check') + '</span>';
                    html += '<span>' + escapeHtml(fixGrammar(text));
                    if (benefit) {
                        html += '<span class="cc5-do-benefit">' + escapeHtml(fixGrammar(benefit)) + '</span>';
                    }
                    html += '</span>';
                    html += '</li>';
                });
                html += '</ul></div>';
            }

            if (badItems.length) {
                html += '<div class="cc5-donts-column">';
                html += '<div class="cc5-column-header cc5-donts-header">';
                html += '<span class="cc5-list-icon">' + getIcon('x-circle') + '</span>';
                // v13.94.3: hard-coded English column header. Same key the narration uses.
                html += '<strong>' + escapeHtml(getLabel('whatToAvoid')) + '</strong>';
                html += '</div>';
                html += '<ul class="cc5-donts-list">';
                badItems.forEach(function(item) {
                    var text = typeof item === 'string' ? item : (item.text || item.criterion || item.behaviour || item.mistake || '');
                    // v13.85: the prompt asks for a 10+ word consequence on every one of
                    // these, and the normaliser now keeps it. Previously only the label
                    // reached the page and the consequence was discarded upstream.
                    var consequence = (typeof item === 'string') ? '' : (item.consequence || '');
                    html += '<li class="cc5-dont-item">';
                    html += '<span class="cc5-list-icon">' + getIcon('x') + '</span>';
                    html += '<span>' + escapeHtml(fixGrammar(text));
                    if (consequence) {
                        html += '<span class="cc5-dont-consequence">' + escapeHtml(fixGrammar(consequence)) + '</span>';
                    }
                    html += '</span>';
                    html += '</li>';
                });
                html += '</ul></div>';
            }

            html += '</div>'; // .cc5-dos-donts
        }

        html += '</div>'; // .cc5-card
        return html;
    }

    // ===========================================================================
    // 21a. DECISION CHALLENGE (v11.10)  -  3-activity challenge replacing the
    // single decision-point card.  Activity 1 = quiz, Activity 2 = flip cards,
    // Activity 3 = category sort (good/bad).  Completion triggers celebration.
    // ===========================================================================
    function renderDecisionChallenge(dpCard, flipItems, sortItems, sortLabels, quizVoiceEnabled) {
        var totalActivities = 1;
        var hasFlip = flipItems && flipItems.length >= 2;
        var hasSort = sortItems && sortItems.length >= 4;
        if (hasFlip) totalActivities++;
        if (hasSort) totalActivities++;

        if (totalActivities === 1 && !hasFlip && !hasSort) {
            return renderDecisionPoint(dpCard);
        }

        var actNum = 0;
        var quizIdx  = ++actNum;
        var flipIdx  = hasFlip ? ++actNum : -1;
        var sortIdx  = hasSort ? ++actNum : -1;

        // v15.3.18: cc5-challenge-at-start hides the progress stepper while panel 0 is
        // showing. The start screen already names the three activities in order, with the
        // same labels, so the stepper above it was the same list twice - and rendered in
        // its inactive grey, which reads as three disabled controls. The class is removed
        // by the panel-transition handler in player5.js the moment the learner starts, so
        // the stepper appears exactly when it starts meaning something.
        var html = '<div class="cc5-card cc5-decision-challenge cc5-challenge-at-start" data-total-activities="' + totalActivities + '">';

        // Decorative corner accent
        html += '<div class="cc5-challenge-corner-accent"></div>';

        // v15.3.18: the badge and the progress stepper share one row.
        //
        // They were stacked, and the stepper is a full-width strip with its own vertical
        // padding, so between the top of the block and the first question there were two
        // bands of chrome and the gap between them. On a laptop that was most of the
        // reason the activity opened below the fold. Side by side - badge left, progress
        // right - they cost one row instead of three, and the stepper reads as a status
        // indicator rather than a control the learner is meant to press.
        html += '<div class="cc5-challenge-head">';
        html += '<div class="cc5-flow-badge"><span class="cc5-flow-pill cc5-flow-pill-decision">';
        html += '<svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2.5"><polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2"/></svg>';
        // v13.94.3: hard-coded English badge.
        html += ' ' + escapeHtml(getLabel('challengeMode')) + '</span></div>';

        // v15.3.13: the "Complete N activities" banner used to sit HERE, directly above the
        // quiz, together with the flow badge and the progress stepper. Three stacked strips
        // of chrome pushed the first question below the fold on a laptop, so the learner
        // arrived at an activity block whose activity they could not see. It has moved onto
        // the start screen below, which is the one place that information is actually
        // needed - before you begin, not while you are answering.

        // Progress stepper with icons
        html += '<div class="cc5-challenge-progress">';

        // Quiz step. v15.3.13: NOT active on render any more - the start screen is panel 0
        // and holds the active class until "Start Activities" is pressed. A stepper that
        // says you are on step 1 while you are still reading the brief is a lie, and the
        // "cc5-done" marking in the next-button handler walks backwards from the active
        // step, so getting this wrong mismarks the whole row.
        html += '<div class="cc5-challenge-step" data-step="' + quizIdx + '">';
        html += '<span class="cc5-step-num"><svg viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><path d="M9.09 9a3 3 0 0 1 5.83 1c0 2-3 3-3 3"/><line x1="12" y1="17" x2="12.01" y2="17"/></svg></span>';
        // v13.94.3: hard-coded English progress-stepper label.
        html += '<span class="cc5-step-label">' + escapeHtml(getLabel('quiz')) + '</span>';
        html += '<span class="cc5-step-status"></span>';
        html += '</div>';

        // Flip step
        if (hasFlip) {
            html += '<div class="cc5-challenge-step-line"></div>';
            html += '<div class="cc5-challenge-step" data-step="' + flipIdx + '">';
            html += '<span class="cc5-step-num"><svg viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" stroke-width="2.5"><rect x="2" y="3" width="20" height="14" rx="2" ry="2"/><line x1="8" y1="21" x2="16" y2="21"/><line x1="12" y1="17" x2="12" y2="21"/></svg></span>';
            // v13.94.3: hard-coded English progress-stepper label.
            html += '<span class="cc5-step-label">' + escapeHtml(getLabel('flipAndLearn')) + '</span>';
            html += '<span class="cc5-step-status"></span>';
            html += '</div>';
        }

        // Sort step
        if (hasSort) {
            html += '<div class="cc5-challenge-step-line"></div>';
            html += '<div class="cc5-challenge-step" data-step="' + sortIdx + '">';
            html += '<span class="cc5-step-num"><svg viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" stroke-width="2.5"><line x1="16" y1="3" x2="16" y2="21"/><polyline points="12 7 16 3 20 7"/><line x1="8" y1="21" x2="8" y2="3"/><polyline points="4 17 8 21 12 17"/></svg></span>';
            // v13.94.3: hard-coded English progress-stepper label.
            html += '<span class="cc5-step-label">' + escapeHtml(getLabel('categorySort')) + '</span>';
            html += '<span class="cc5-step-status"></span>';
            html += '</div>';
        }
        html += '</div>';
        // Closes .cc5-challenge-head opened above the flow badge.
        html += '</div>';

        // -- Panel 0: the start screen (v15.3.13) ------------------------------
        //
        // Asked for after a learner opened an activity block and could not see an
        // activity: the flow badge, the "Complete N activities" banner and the progress
        // stepper together were tall enough to push question 1 under the fold on a
        // laptop. Two things were wrong with that. The obvious one is the scroll. The
        // less obvious one is that NOTHING anywhere told the learner what passing means,
        // and on this plugin it is unusually strict - `completionallactivities` reads
        // "Student must complete all activities at 100%", and _showChallengeComplete only
        // records challengeComplete when pct === 100. A learner who gets two of three
        // right has not half-finished the section; they have not finished it. That is
        // worth saying before they start rather than after they fail.
        //
        // So the chrome moves here, the requirement is stated in the learner's language,
        // and the block opens on one button. The 100% is not a magic number in a string:
        // CC_CHALLENGE_PASS_PCT below is the same constant the completion check uses.
        html += '<div class="cc5-challenge-panel cc5-challenge-start cc5-active" data-panel="0">';
        html += '<div class="cc5-challenge-start-inner">';
        html += '<div class="cc5-challenge-start-icon" aria-hidden="true">';
        html += '<svg viewBox="0 0 24 24" width="34" height="34" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2"/></svg>';
        html += '</div>';
        html += '<h3 class="cc5-challenge-start-title">' + escapeHtml(getLabel('challengeMode')) + '</h3>';
        html += '<p class="cc5-challenge-start-lead">'
             +  _lbl('completeNActivities', {count: '<strong>' + totalActivities + '</strong>'})
             +  '</p>';

        // The requirement, stated plainly and only once.
        html += '<div class="cc5-challenge-start-requirement">';
        html += '<span class="cc5-challenge-start-pct" aria-hidden="true">'
             +  CC_CHALLENGE_PASS_PCT + '%</span>';
        // {pct} is substituted from the shared constant rather than baked into the
        // sentence. It used to be the literal "100%" in all 53 translations, which meant
        // the panel read "100% You need 100% - every activity passed..." and changing the
        // constant - the entire point of having one - produced "80% You need 100%".
        // The big figure beside it is decoration for the eye and is aria-hidden, so a
        // screen reader hears the sentence once.
        html += '<span class="cc5-challenge-start-req-text">'
             +  escapeHtml(_lbl('challengeRequirement', {pct: CC_CHALLENGE_PASS_PCT + '%'}))
             +  '</span>';
        html += '</div>';

        // What the learner is about to do, in order. Same labels as the stepper, so the
        // brief and the progress row cannot drift apart.
        html += '<ol class="cc5-challenge-start-list">';
        var _startSteps = [{n: quizIdx, label: getLabel('quiz')}];
        if (hasFlip) { _startSteps.push({n: flipIdx, label: getLabel('flipAndLearn')}); }
        if (hasSort) { _startSteps.push({n: sortIdx, label: getLabel('categorySort')}); }
        _startSteps.forEach(function(s) {
            html += '<li class="cc5-challenge-start-item">';
            html += '<span class="cc5-challenge-start-num">' + s.n + '</span>';
            html += '<span class="cc5-challenge-start-label">' + escapeHtml(s.label) + '</span>';
            html += '</li>';
        });
        html += '</ol>';

        // Reuses the existing next-button handler (and its class) so there is one
        // panel-transition path, not two.
        //
        // The label is `startNow`, not `startActivities`, and the difference matters. On
        // the prose and stepped routes the activity block is hidden until the learner
        // presses a button already labelled "Start Activities" - so reusing that key put
        // two identically-labelled buttons one click apart, and the second one looked
        // like the first one had not worked.
        html += '<button type="button" class="cc5-challenge-next-btn cc5-challenge-start-btn" '
             +  'data-next="' + quizIdx + '">';
        html += '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><polygon points="5 3 19 12 5 21 5 3"/></svg>';
        html += ' ' + escapeHtml(getLabel('startNow'));
        html += '</button>';
        html += '</div>';
        html += '</div>';

        // -- Activity 1: Quiz --------------------------------------------------
        html += '<div class="cc5-challenge-panel" data-panel="' + quizIdx + '">';
        // v15.4.1: the heading leads, the chips follow.
        //
        // v15.3.18 put the chip row and the heading on one line to save vertical space. On
        // the quiz that line carries four things - Activity n, the read-aloud notice, the
        // heading and "Question 1 of 3" - and they ran into the progress stepper above.
        // The heading is the one thing on this panel a learner needs first, so it goes on
        // its own line at the top and everything else shares the line beneath it.
        // v15.4.2: the AI-authored card title is back.
        //
        // v15.4.1 merged the activity number and the activity name into one pill and made
        // that pill the panel's <h3>. On flip and sort that is the whole heading and it is
        // correct. On the quiz it silently DELETED `dpCard.title` - the only heading the
        // model writes for this panel - because the <h3> it used to occupy was now the
        // pill's wrapper. So the title leads on its own line when the route supplies one,
        // and the pill drops to a plain <span> on the chip row beneath it. When there is no
        // title (VET, Workplace and PD never ask for one) the pill stays the <h3> so the
        // panel still has a real heading in the outline.
        var _dpTitle = dpCard.title ? String(dpCard.title).trim() : '';
        if (_dpTitle) {
            html += '<h3 class="cc5-panel-title">' + escapeHtml(fixGrammar(_dpTitle)) + '</h3>';
        }
        html += '<div class="cc5-panel-header">';
        html += '<' + (_dpTitle ? 'span' : 'h3') + ' class="cc5-panel-title-pill">';
        html += '<span class="cc5-panel-badge cc5-badge-quiz">';
        html += '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M9.09 9a3 3 0 0 1 5.83 1c0 2-3 3-3 3"/><line x1="12" y1="17" x2="12.01" y2="17"/></svg>';
        // v13.94.3: hard-coded English panel badge.
        html += ' ' + escapeHtml(_lbl('activityNumber', {number: quizIdx}))
             +  '<span class="cc5-panel-badge-sep" aria-hidden="true">&middot;</span>'
             +  escapeHtml(getLabel('quiz')) + '</span>';
        html += '</' + (_dpTitle ? 'span' : 'h3') + '>';
        // v13.32: Show "Questions & feedback are read aloud" notice when quiz voiceover is enabled
        if (quizVoiceEnabled) {
            html += '<span class="cc5-quiz-voice-badge">';
            html += '<svg viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"/><path d="M19.07 4.93a10 10 0 0 1 0 14.14"/><path d="M15.54 8.46a5 5 0 0 1 0 7.07"/></svg>';
            html += ' ' + (getLabel('questionsReadAloud') || 'Questions & feedback are read aloud');
            html += '</span>';
        }
        html += '</div>';
        // v13.94.4: guarded, matching the six sibling renderers fixed in v13.94.3.
        // renderDecisionChallenge was missed in that sweep - and it is the PRIMARY
        // decision-point path (renderDecisionPoint is only reached when there are neither
        // flip nor sort items). Only Route 5's prompt asks for `title` on decision-point;
        // VET, Workplace and PD do not, and nothing in the generator assigns it. So every
        // activity block on those three routes emitted an empty <h3> carrying
        // `margin: 0 0 14px 0` - a phantom gap between the Challenge Mode pill and the
        // banner beneath it.
        // v15.3.13: three questions, shown one at a time.
        //
        // normalizeCardSchema folds both decision-point schemas into `questions`, so this
        // loop draws v1 (one entry) and v2 (three) with the same code and never asks which
        // it was handed. `dpCard.questions` is the whole contract with the generator; the
        // fallback below covers a card that reached a renderer without passing through the
        // normaliser, which happens in a couple of preview paths.
        var _questions = Array.isArray(dpCard.questions) && dpCard.questions.length
            ? dpCard.questions
            : (dpCard.question ? [{question: dpCard.question, options: dpCard.options || []}] : []);
        var letters = ['A', 'B', 'C', 'D'];

        // One at a time rather than all three stacked, for the same reason the start
        // screen exists: three questions and twelve options is far below the fold, and a
        // learner who can see question three while answering question one is being invited
        // to skim. The counter tells them how many are left so it does not feel endless.
        if (_questions.length > 1) {
            // aria-atomic: the handler updates only the number inside, and a polite
            // region without it announces just the changed node - a screen-reader user
            // moving to question 2 hears "2", not "Question 2 of 3". Worse in the
            // languages where the placeholders are reordered.
            html += '<div class="cc5-quiz-counter" aria-live="polite" aria-atomic="true">'
                 +  _lbl('questionXofY', {current: '<span class="cc5-quiz-q-idx">1</span>',
                        total: _questions.length})
                 +  '</div>';
        }
        html += '<div class="cc5-quiz-questions" data-total="' + _questions.length
             +  '" data-passed="0">';
        _questions.forEach(function(q, qIdx) {
            html += '<div class="cc5-quiz-question' + (qIdx === 0 ? ' cc5-active' : '')
                 +  '" data-q="' + qIdx + '"' + (qIdx === 0 ? '' : ' hidden aria-hidden="true"') + '>';
            html += '<p class="cc5-dp-question">' + escapeHtml(fixGrammar(q.question || '')) + '</p>';
            var opts = shuffleOptions(q.options || []); // v12.33 FIX-DP-SHUFFLE
            if (opts.length) {
                html += '<div class="cc5-dp-options" data-answered="false">';
                opts.forEach(function(opt, idx) {
                    var letter = letters[idx] || String.fromCharCode(65 + idx);
                    // v13.86: correctness was conveyed by a background colour plus a CSS ::after
                    // glyph on a permanently empty span, on a div with no aria-pressed, no
                    // aria-disabled once locked, and feedback in no live region.
                    // v15.5.0 FIX-CC-ANSWER-IN-DOM. This element used to carry
                    // data-correct="true" on the winning option, the "Correct answer" flag
                    // beside it, every option's feedback text, and the URL of every
                    // option's feedback narration. All four named the answer, in the
                    // markup, before the learner had clicked anything: Elements panel,
                    // Ctrl-U, or a screen reader walking the card would all give it away.
                    // The plugin's own v15.4.6 note conceded the point - "that last one is
                    // not an assessment - the answer is on screen".
                    //
                    // What ships now is the option text and its manifest index. The
                    // verdict, the feedback and the identity of the correct option come
                    // back from mod_contentcreator_check_answer after the learner commits,
                    // and the handler in player5.js fills the empty nodes below.
                    // FIX-CC-QUIZ-WRONG-ANSWER-NO-FEEDBACK (v15.4.19) is preserved: the flag
                    // that names the right answer when the learner did not pick it is still
                    // rendered here, but empty and hidden. The handler fills and reveals it
                    // on the option the SERVER names, which also retires the v15.4.20
                    // two-options-flagged-correct problem - the server returns one index.
                    var _oidx = (typeof opt._ccIndex === 'number') ? opt._ccIndex : idx;
                    html += '<div class="cc5-dp-option" data-idx="' + idx + '" data-oidx="' + _oidx + '" role="button" tabindex="0" aria-pressed="false">';
                    html += '<span class="cc5-dp-option-letter">' + letter + '</span>';
                    html += '<div class="cc5-dp-option-body">';
                    html += '<span class="cc5-dp-option-text">' + escapeHtml(fixGrammar(opt.text || '')) + '</span>';
                    html += '<span class="cc5-dp-correct-flag" style="display:none;"></span>';
                    html += '<div class="cc5-dp-feedback" role="status" aria-live="polite" style="display:none;"></div>';
                    html += '</div>';
                    html += '<span class="cc5-dp-result-icon" aria-hidden="true"></span>';
                    html += '<span class="cc5-sr-only cc5-dp-result-text"></span>';
                    html += '</div>';
                });
                html += '</div>';
                // v15.4.6: NO Try Again in the challenge quiz.
                //
                // "You have a mix of activity completion styles... I would remove the Try
                // Again from the MCQ." The three activities each had their own idea of what
                // finishing means: Category Sort lets a learner through with 5 of 6 and
                // scores them 5 of 6, Flip & Learn always passes once every card is turned,
                // and the quiz refused to advance until the learner had guessed their way to
                // the right answer. That last one is not an assessment - the answer is on
                // screen - and it made the score ring meaningless, because everybody who got
                // to the end had necessarily scored 100%.
                //
                // A question is now answered once. The learner always proceeds; the score
                // records whether they were right. The gate moved to player5.js - see
                // FIX-CC-QUIZ-GATE-INCONSISTENT.
                //
                // v15.7.2: still no Try Again BUTTON, but the gate is back: a wrong answer
                // reopens the question and the learner must find the correct option to
                // go on. The score stays first-attempt. See FIX-CC-QUIZ-MUST-ANSWER-
                // CORRECTLY in player5.js.
                //
                // The prompt that says so. Rendered empty and present from the start,
                // because a live region inserted at the moment it is filled is not
                // announced by most screen readers. The stylesheet hides it while empty.
                html += '<div class="cc5-quiz-retry-prompt" role="status" aria-live="polite"'
                     +  ' aria-atomic="true"></div>';
            }
            // The between-questions button. Its own class, not .cc5-challenge-next-btn:
            // that class means "leave this activity", and this one means "stay here, next
            // question". Sharing it would put the panel-transition handler on a button
            // that must not transition panels.
            if (qIdx < _questions.length - 1) {
                html += '<button type="button" class="cc5-quiz-next-q-btn" data-next-q="'
                     +  (qIdx + 1) + '" disabled>';
                html += '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2"><polyline points="9 18 15 12 9 6"/></svg>';
                html += ' ' + escapeHtml(getLabel('nextQuestion')) + '</button>';
            }
            html += '</div>';
        });
        html += '</div>';
        if (totalActivities > 1) {
            // v15.3.18: cc5-quiz-next-activity is HIDDEN until it is enabled.
            //
            // It was rendered disabled and visible from question one, so a three-question
            // quiz showed "Next Question" and "Next Activity" stacked together while two
            // questions were still unanswered - the second one reading as the way out of
            // an activity the learner has not done. The class it gains on unlock
            // (cc5-enabled, added in the answer handler once every question has passed) is
            // what brings it back, so the button appears exactly when pressing it is the
            // right move.
            html += '<button type="button" class="cc5-challenge-next-btn cc5-quiz-next-activity" data-next="' + (quizIdx + 1) + '" disabled>';
            html += '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2"><polyline points="9 18 15 12 9 6"/></svg>';
            // v13.94.3: hard-coded English button label.
            html += ' ' + escapeHtml(getLabel('nextActivity'));
            html += '</button>';
        }
        html += '</div>';

        // -- Activity 2: Flip Cards --------------------------------------------
        if (hasFlip) {
            html += '<div class="cc5-challenge-panel" data-panel="' + flipIdx + '">';
            // v15.4.1: the activity number and the activity NAME are one pill.
            //
            // They were a pill and a separate heading sitting side by side - "a pill, but
            // Category Sort is text - looks funny". They name the same thing, so they are
            // one object. The <h3> stays as the wrapper so the panel keeps a real heading
            // for a screen reader and for the document outline; it carries no visual style
            // of its own, the pill inside it does.
            html += '<div class="cc5-panel-header">';
            html += '<h3 class="cc5-panel-title-pill">';
            html += '<span class="cc5-panel-badge cc5-badge-flip">';
            html += '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2"><rect x="2" y="3" width="20" height="14" rx="2" ry="2"/><line x1="8" y1="21" x2="16" y2="21"/><line x1="12" y1="17" x2="12" y2="21"/></svg>';
            // v13.94.3: hard-coded English panel badge.
            html += ' ' + escapeHtml(_lbl('activityNumber', {number: flipIdx}))
                 +  '<span class="cc5-panel-badge-sep" aria-hidden="true">&middot;</span>'
                 +  escapeHtml(getLabel('flipAndLearn')) + '</span>';
            html += '</h3>';
            html += '</div>';
            // v13.94.3: the whole Route 5 activity block was hard-coded English - title,
            // instruction, card face labels, progress text and buttons - so a learner on a
            // Japanese module hit a wall of English the moment the prose cards ended. The
            // instruction carries a count, so it is one parameterised key rather than
            // English fragments concatenated around a number.

            html += '<p class="cc5-challenge-instruction">'
                 +  escapeHtml(_lbl('flipInstruction', {count: flipItems.length})) + '</p>';
            html += '<div class="cc5-flip-grid" data-total="' + flipItems.length + '" data-flipped="0">';
            flipItems.forEach(function(item, idx) {
                var flipIcon = resolveScenePartIcon(item.icon || '', item.front || '', item.back || '', idx);
                html += '<div class="cc5-flip-card" data-flip-idx="' + idx + '" data-flipped="false" data-explored="false" role="button" tabindex="0" style="animation-delay:' + (idx * 0.13) + 's">';
                html += '<div class="cc5-flip-inner">';
                html += '<div class="cc5-flip-front">';
                html += '<div class="cc5-flip-front-icon">' + getIcon(flipIcon) + '</div>';
                html += '<div class="cc5-flip-label">';
                html += '<svg viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" stroke-width="2"><path d="M18 11V6a2 2 0 0 0-2-2a2 2 0 0 0-2 2"/><path d="M14 10V4a2 2 0 0 0-2-2a2 2 0 0 0-2 2v2"/><path d="M10 10.5V6a2 2 0 0 0-2-2a2 2 0 0 0-2 2v8"/><path d="M18 8a2 2 0 1 1 4 0v6a8 8 0 0 1-8 8h-2c-2.8 0-4.5-.86-5.99-2.34l-3.6-3.6a2 2 0 0 1 2.83-2.82L7 13"/></svg>';
                // v13.94.3: hard-coded English card-front label.
                html += ' ' + escapeHtml(getLabel('tapToReveal')) + '</div>';
                html += '<p class="cc5-flip-front-text">' + escapeHtml(fixGrammar(item.front || '')) + '</p>';
                html += '</div>';
                html += '<div class="cc5-flip-back">';
                html += '<div class="cc5-flip-back-label">';
                html += '<svg viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" stroke-width="2"><path d="M12 22c5.523 0 10-4.477 10-10S17.523 2 12 2 2 6.477 2 12s4.477 10 10 10z"/><path d="m9 12 2 2 4-4"/></svg>';
                // v13.94.3: hard-coded English card-back label.
                html += ' ' + escapeHtml(getLabel('insight')) + '</div>';
                html += '<p class="cc5-flip-back-text">' + escapeHtml(fixGrammar(item.back || '')) + '</p>';
                html += '</div>';
                html += '</div></div>';
            });
            html += '</div>';
            html += '<div class="cc5-flip-progress-row">';
            html += '<div class="cc5-flip-progress-bar"><div class="cc5-flip-progress-fill" style="width:0%"></div></div>';
            // v13.94.3: 'explored' was a bare English word appended after a number.
            html += '<span class="cc5-flip-progress-text"><span class="cc5-flip-count">0</span> / '
                 +  flipItems.length + ' ' + escapeHtml(getLabel('explored')) + '</span>';
            html += '</div>';
            html += '<div class="cc5-flip-complete-msg cc5-hidden">';
            html += '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2.5"><path d="M22 11.08V12a10 10 0 1 1-5.93-9.14"/><polyline points="22 4 12 14.01 9 11.01"/></svg>';
            // v13.94.3: hard-coded English completion message.
            html += ' ' + escapeHtml(getLabel('allCardsExplored'));
            html += '</div>';
            var nextAfterFlip = hasSort ? sortIdx : -1;
            if (nextAfterFlip > 0) {
                html += '<button type="button" class="cc5-challenge-next-btn" data-next="' + nextAfterFlip + '" disabled>';
                html += '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2"><polyline points="9 18 15 12 9 6"/></svg>';
                // v13.94.3: hard-coded English button label.
            html += ' ' + escapeHtml(getLabel('nextActivity'));
                html += '</button>';
            } else {
                html += '<button type="button" class="cc5-challenge-finish-btn" disabled>';
                html += '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2"><path d="M22 11.08V12a10 10 0 1 1-5.93-9.14"/><polyline points="22 4 12 14.01 9 11.01"/></svg>';
                // v13.94.3: hard-coded English button label.
            html += ' ' + escapeHtml(getLabel('seeResults')) + '</button>';
            }
            html += '</div>';
        }

        // -- Activity 3: Category Sort -----------------------------------------
        if (hasSort) {
            // v13.94.3: when the manifest carries no contrast labels these fell back to
            // English literals, so the two sort columns and both tap buttons read
            // "Good Practice" / "Avoid" in every language.
            var posLabel = (sortLabels && sortLabels.positive) || getLabel('goodPractice');
            var negLabel = (sortLabels && sortLabels.negative) || getLabel('avoidLabel');
            html += '<div class="cc5-challenge-panel" data-panel="' + sortIdx + '">';
            // v15.4.1: one pill - see the note on the flip panel.
            html += '<div class="cc5-panel-header">';
            html += '<h3 class="cc5-panel-title-pill">';
            html += '<span class="cc5-panel-badge cc5-badge-sort">';
            html += '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2"><line x1="16" y1="3" x2="16" y2="21"/><polyline points="12 7 16 3 20 7"/><line x1="8" y1="21" x2="8" y2="3"/><polyline points="4 17 8 21 12 17"/></svg>';
            // v13.94.3: hard-coded English panel badge.
            html += ' ' + escapeHtml(_lbl('activityNumber', {number: sortIdx}))
                 +  '<span class="cc5-panel-badge-sep" aria-hidden="true">&middot;</span>'
                 +  escapeHtml(getLabel('categorySort')) + '</span>';
            html += '</h3>';
            html += '</div>';
            // v13.94.3: hard-coded English title and instruction. The instruction embeds
            // both category names mid-sentence, so it is one parameterised key - the
            // English word order it assumed does not survive translation.

            html += '<p class="cc5-challenge-instruction">'
                 +  _lbl('sortInstruction', {
                        positive: '<strong>' + escapeHtml(posLabel) + '</strong>',
                        negative: '<strong>' + escapeHtml(negLabel) + '</strong>'
                    })
                 +  '</p>';
            html += '<div class="cc5-sort-arena" data-total="' + sortItems.length + '" data-current="0" data-score="0">';

            // Columns
            html += '<div class="cc5-sort-columns">';
            html += '<div class="cc5-sort-column cc5-sort-good" data-category="good">';
            html += '<div class="cc5-sort-header">';
            html += '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2.5"><path d="M22 11.08V12a10 10 0 1 1-5.93-9.14"/><polyline points="22 4 12 14.01 9 11.01"/></svg>';
            html += ' <span>' + escapeHtml(posLabel) + '</span>';
            html += '</div>';
            html += '<div class="cc5-sort-dropzone" data-category="good"></div>';
            html += '</div>';
            html += '<div class="cc5-sort-column cc5-sort-bad" data-category="bad">';
            html += '<div class="cc5-sort-header">';
            html += '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2.5"><circle cx="12" cy="12" r="10"/><line x1="15" y1="9" x2="9" y2="15"/><line x1="9" y1="9" x2="15" y2="15"/></svg>';
            html += ' <span>' + escapeHtml(negLabel) + '</span>';
            html += '</div>';
            html += '<div class="cc5-sort-dropzone" data-category="bad"></div>';
            html += '</div>';
            html += '</div>';

            // Current item card
            html += '<div class="cc5-sort-current-item" style="display:none;">';
            // v13.94.3: hard-coded English "Item n of N" wrapped around live markup. The
            // <span> the sort handler updates is substituted in as {current}, so the two
            // numbers can be ordered however the language needs.
            html += '<div class="cc5-sort-item-badge">'
                 +  _lbl('itemXofY', {current: '<span class="cc5-sort-idx">1</span>', total: sortItems.length})
                 +  '</div>';
            // v15.3.18: the item is DRAGGABLE as well as tappable.
            //
            // The buttons stay - they are the keyboard and screen-reader path, and on a
            // phone they are still the fastest way through six items - but the natural
            // gesture for "put this in that column" is to drag it there, and the activity
            // is called Category Sort. One pointer-event implementation covers mouse,
            // touch and pen; there is no separate mobile path to keep in step.
            //
            // role/tabindex/aria-label make the same element a keyboard control: left and
            // right arrows file it, so a keyboard user is not forced down to the buttons.
            html += '<div class="cc5-sort-item-text cc5-sort-draggable" role="button" tabindex="0"'
                 +  ' aria-label="' + escapeHtml(_lbl('sortItemAria',
                        {positive: posLabel, negative: negLabel})) + '">';
            html += '</div>';
            html += '<div class="cc5-sort-tap-btns">';
            html += '<button type="button" class="cc5-sort-tap cc5-sort-tap-good" data-tap="good">';
            html += '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2.5"><polyline points="20 6 9 17 4 12"/></svg>';
            html += ' <span>' + escapeHtml(posLabel) + '</span>';
            html += '</button>';
            html += '<button type="button" class="cc5-sort-tap cc5-sort-tap-bad" data-tap="bad">';
            html += '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2.5"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>';
            html += ' <span>' + escapeHtml(negLabel) + '</span>';
            html += '</button>';
            html += '</div>';
            // v15.7.2: announced when an item goes in the wrong column. The item stays
            // up until it is filed correctly - see FIX-CC-SORT-MUST-ANSWER-CORRECTLY in
            // player5.js. Present and empty from the start so the live region is
            // registered before it is filled; hidden by the stylesheet while empty.
            html += '<div class="cc5-sort-retry-prompt" role="status" aria-live="polite"'
                 +  ' aria-atomic="true"></div>';
            html += '</div>';

            // Score + progress
            html += '<div class="cc5-sort-score-row">';
            // v13.94.3: hard-coded English score label.
            html += '<span class="cc5-sort-score-label">' + escapeHtml(getLabel('scoreLabel'))
                 +  ': <strong class="cc5-sort-score">0</strong> / ' + sortItems.length + '</span>';
            html += '</div>';
            html += '<div class="cc5-sort-progress-bar"><div class="cc5-sort-progress-fill"></div></div>';

            // Hidden data
            html += '<div class="cc5-sort-items-data" style="display:none;">';
            sortItems.forEach(function(item, idx) {
                html += '<div data-sort-item="' + idx + '" data-category="' + escapeHtml(item.category) + '">' + escapeHtml(item.text) + '</div>';
            });
            html += '</div>';
            html += '</div>';

            html += '<button type="button" class="cc5-challenge-finish-btn" disabled>';
            html += '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2"><path d="M22 11.08V12a10 10 0 1 1-5.93-9.14"/><polyline points="22 4 12 14.01 9 11.01"/></svg>';
            // v13.94.3: hard-coded English button label.
            html += ' ' + escapeHtml(getLabel('seeResults')) + '</button>';
            html += '</div>';
        }

        // -- Completion screen -------------------------------------------------
        html += '<div class="cc5-challenge-complete cc5-hidden">';
        html += '<div class="cc5-confetti-container"></div>';
        html += '<div class="cc5-complete-trophy">';
        html += '<svg viewBox="0 0 64 64" width="48" height="48">';
        html += '<path d="M20 8h24v18c0 6.63-5.37 12-12 12s-12-5.37-12-12V8z" fill="hsl(40 95% 52%)" stroke="hsl(36 90% 42%)" stroke-width="1.5"/>';
        html += '<path d="M20 14h-6a6 6 0 0 0 0 12h6" fill="hsl(42 90% 58%)" stroke="hsl(36 90% 42%)" stroke-width="1.5"/>';
        html += '<path d="M44 14h6a6 6 0 0 1 0 12h-6" fill="hsl(42 90% 58%)" stroke="hsl(36 90% 42%)" stroke-width="1.5"/>';
        html += '<rect x="28" y="38" width="8" height="10" rx="2" fill="hsl(36 80% 45%)" stroke="hsl(36 90% 42%)" stroke-width="1"/>';
        html += '<rect x="22" y="48" width="20" height="5" rx="2.5" fill="hsl(36 70% 40%)" stroke="hsl(36 90% 42%)" stroke-width="1"/>';
        html += '<path d="M26 8v4h12V8" fill="hsl(42 95% 65%)" opacity="0.5"/>';
        html += '</svg>';
        html += '</div>';
        html += '<div class="cc5-challenge-score-ring">';
        html += '<svg viewBox="0 0 120 120" class="cc5-score-svg"><circle class="cc5-score-track" cx="60" cy="60" r="52"/><circle class="cc5-score-fill" cx="60" cy="60" r="52"/></svg>';
        html += '<div class="cc5-challenge-percentage">0%</div>';
        html += '</div>';
        // v13.94.3: hard-coded English completion tally.
        html += '<div class="cc5-challenge-result-text">'
             +  _lbl('nActivitiesComplete', {current: '<span class="cc5-result-correct">0</span>', total: totalActivities})
             +  '</div>';
        html += '<div class="cc5-challenge-actions">';
        html += '<button type="button" class="cc5-challenge-retry-btn">';
        html += '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2"><polyline points="1 4 1 10 7 10"/><path d="M3.51 15a9 9 0 1 0 .49-4.95"/></svg>';
        // v13.94.3: tryAgain already existed in translations.js, unused here.
        html += ' ' + escapeHtml(getLabel('tryAgain')) + '</button>';
        html += '<button type="button" class="cc5-challenge-review-btn">';
        html += '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2"><path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"/><circle cx="12" cy="12" r="3"/></svg>';
        // v13.94.3: hard-coded English button label.
        html += ' ' + escapeHtml(getLabel('reviewAnswers')) + '</button>';
        // v12.57 FIX-CC-CHALLENGE-NEXT: "Continue" button so students can progress to Content 2
        // (the next topic) after completing the Challenge Mode activity. Previously the
        // completion screen only offered "Try Again" and "Review Answers"  -  there was no
        // way to move forward without scrolling up to find the next-slide chevron.
        // The button is always rendered (it will be enabled/hidden by the click handler in
        // player5.js if there is no next slide to navigate to).
        html += '<button type="button" class="cc5-challenge-continue-btn">';
        html += '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2"><path d="M5 12h14"/><polyline points="12 5 19 12 12 19"/></svg>';
        // v13.94.3: hard-coded English button label.
        html += ' ' + escapeHtml(getLabel('continueLabel')) + '</button>';
        html += '</div>';
        html += '</div>';

        html += '</div>';
        return html;
    }

    // ===========================================================================
    // 21b. ROUTE CARD (dispatch  -  calls other card renderers by cardType)
    // ===========================================================================
    // ===========================================================================
    // v13.92: ROUTE 5 - "TOPICS AND TEXT" prose card.
    //
    // ONE renderer serves all four slots. They differ in colour and icon, never in
    // shape: a fixed heading and exactly two short paragraphs.
    //
    // Standing requirements, all four from the owner:
    //   - The heading is FIXED and universal - Overview / Key Concepts /
    //     Examples & Application / Key Takeaways - and NEVER carries the topic name.
    //     It is supplied here, from the card type. Anything the model returned in
    //     `heading` was already deleted in generator.js normalizeCardSchema().
    //   - Colour-coordinated: each slot owns a soft tint, an accent and an icon chip.
    //   - NO left accent rail, and NO nested container. The card IS the container.
    //   - Cards reveal one at a time. Each carries a "Next Card" button; the last
    //     one's button reveals the activity block instead.
    //
    // Sequential-reveal markup contract (player5.js and player5.css depend on it):
    //   .cc5-prose-grid[data-prose-seq]   wrapper, one per section
    //   .cc5-prose-card[data-prose-index] one per card, 0-based
    //   .cc5-prose-card.cc5-prose-hidden  not yet revealed (display:none - it is OUT of
    //                                     the flow; the grid fills left-to-right so no
    //                                     card already on screen changes position, though
    //                                     row 1 can grow taller when card 2 arrives)
    //   .cc5-prose-card.cc5-prose-active  currently being narrated
    //   .cc5-prose-para[data-para-index]  one per paragraph
    //   .cc5-prose-para.cc5-para-focus    the paragraph being read right now
    // ===========================================================================
    // v13.94.3: TOPICSTEXT_HEADINGS - an English heading table that sat behind
    // `(_headKey && getLabel(_headKey)) || TOPICSTEXT_HEADINGS[cardType] || 'Overview'`
    // - has been DELETED, along with those two fallback arms. It was unreachable.
    // getLabel() ends `return labels[key] || UI_LABELS['en'][key] || key`, and a key is
    // always a non-empty string, so getLabel() can never return a falsy value and no
    // `|| fallback` after it can ever run. The table looked like a safety net and was
    // not one: if a key were ever missing from translations.js the card would render the
    // raw key name, and the table would not have stopped it. The fix for a missing key
    // is to add it to translations.js.
    //
    // NOTE the difference from cc-state.js's PROSE_HEADINGS, which is deliberately kept:
    // there the fallback is REACHABLE, because cc-state reaches the label bundle through
    // a resolver the player registers at init, and that resolver is null until it does
    // (and stays null on build-time paths that never start the player).
    //
    // The v13.91 slot names still need mapping, so the key table below keeps them:
    // four map onto the nearest current heading so saved modules built on the old
    // Explanatory Spine still read correctly, and 'mechanism' keeps a heading of its own
    // because folding it into either neighbour would put two identically-headed cards in
    // one saved module. Nothing generates it any more.

    var TOPICSTEXT_ICONS = {
        // Every value here is verified present in cc-icons.js. Do not add one without
        // checking: getIcon() on an unknown name yields no glyph, and the header then
        // renders with a gap where the icon should be.
        'overview':             'book-open',
        'key-concepts':         'lightbulb',
        'examples-application': 'clipboard-list',
        'key-takeaways':        'award',
        'orientation':          'book-open',
        'foundations':          'lightbulb',
        'mechanism':            'puzzle',
        'in-practice':          'clipboard-list',
        'boundaries':           'award'
    };

    // Colour token suffix per slot. The palette itself lives in player5.css as
    // --cc5-prose-{tone}-* custom properties, so a rebrand is a CSS-only change.
    var TOPICSTEXT_TONES = {
        'overview':             'blue',
        'key-concepts':         'violet',
        'examples-application': 'amber',
        'key-takeaways':        'green',
        'orientation':          'blue',
        'foundations':          'violet',
        'mechanism':            'violet',
        'in-practice':          'amber',
        'boundaries':           'green'
    };

    /**
     * v15.3.11: the tone cycle for content-driven subtopic cards.
     *
     * The four slot tones above are keyed by a FIXED card type, which only works while
     * the route has fixed slots. A subtopic card has no type to key on - it is simply
     * the nth subtopic of this topic - so its colour comes from its position.
     *
     * Ten, so a full ten-card topic never repeats a colour. Ordered so that adjacent
     * cards contrast: in a two-column grid, positions 1 and 2 sit side by side and
     * 1 and 3 sit above each other, so a simple light-to-dark ramp would put two near
     * neighbours next to each other.
     */
    var SUBTOPIC_TONES = ['blue', 'violet', 'amber', 'green', 'teal',
        'rose', 'indigo', 'orange', 'cyan', 'plum'];

    /**
     * Clean paragraph strings from whatever shape the card carries.
     *
     * v13.91 shipped cards showing a literal backslash-n on screen, because the model
     * returned the whole card as ONE string with escaped newlines inside it and nothing
     * ever split it. generator.js now normalises this on the way in; this is the second
     * line of defence for manifests saved before that fix.
     *
     * @param {Object} section The prose card.
     * @return {Array} Plain-text paragraphs.
     */
    function proseParagraphsOf(section) {
        var paras = section && section.paragraphs;
        if (typeof paras === 'string') { paras = [paras]; }
        if (!Array.isArray(paras) || !paras.length) {
            // `description` last: getFailedCardSequence() stamps the "AI generation
            // failed - use Regenerate Failed to retry" message there. Without this the
            // author saw a bare "No content yet" and no way to tell a failed card from
            // an empty one.
            var fallback = (section && (section.bodyText || section.text || section.content || section.description)) || '';
            paras = fallback ? [fallback] : [];
        }
        var out = [];
        paras.forEach(function(p) {
            var t = typeof p === 'string' ? p : ((p && (p.text || p.paragraph || p.body)) || '');
            if (!t) { return; }
            // 16.4.2: a PDF's line wraps (a break in the middle of a sentence) are joined, so one sentence is never
            // broken into several paragraphs. A wrap is a break before a lowercase letter; bullets and new sentences stay separate.
            t.replace(/\\r\\n|\\n|\\r/g, '\n')
             .replace(/<br\s*\/?>/gi, '\n')
             .replace(/([^\n.!?:;])[ \t]*\n[ \t]*(?=[a-z])/g, '$1 ')
             .split(/\n+/)
             .forEach(function(part) {
                var c = part.replace(/^\s*(?:[-*•]|\d+[.)])\s+/, '')
                            .replace(/\*\*(.+?)\*\*/g, '$1')
                            .replace(/\s{2,}/g, ' ')
                            .trim();
                if (c) { out.push(c); }
             });
        });
        return out;
    }

    /**
     * Render one Topics-and-Text prose card.
     *
     * @param {Object} section   The card.
     * @param {Object} seqOpts   Sequential-reveal options: { index, total, hasActivities }.
     * @return {String} HTML.
     */
    function renderProseSection(section, seqOpts) {
        var cardType = section.cardType || '';
        var paras = proseParagraphsOf(section);
        var opts = seqOpts || {};
        var index = typeof opts.index === 'number' ? opts.index : 0;
        var total = typeof opts.total === 'number' ? opts.total : 1;
        var isLast = index >= total - 1;

        // v15.3.11: a `subtopic` card is content-driven - it carries its OWN heading and
        // takes its colour and its number from its position in the topic. The fixed
        // slots below keep the behaviour saved modules were built with.
        var isSubtopic = (cardType === 'subtopic');
        var icon = TOPICSTEXT_ICONS[cardType] || 'book-open';
        var tone = isSubtopic
            ? SUBTOPIC_TONES[index % SUBTOPIC_TONES.length]
            : (TOPICSTEXT_TONES[cardType] || 'blue');
        // The heading is never taken from the card. See the block comment above.
        // v13.94.3: the heading was returned as a hard-coded English string, so a module
        // generated in another language rendered (and had TTS read) an English heading
        // over translated prose. Prefer the translated label; fall back to English.
        var _headKeys = {
            'overview': 'proseOverview',
            'key-concepts': 'proseKeyConcepts',
            'examples-application': 'proseExamplesApplication',
            'key-takeaways': 'proseKeyTakeaways',
            'orientation': 'proseOverview',
            'foundations': 'proseKeyConcepts',
            'mechanism': 'proseHowItWorks',
            'in-practice': 'proseExamplesApplication',
            'boundaries': 'proseKeyTakeaways'
        };
        // v13.94.3: dead fallback arms removed - getLabel() cannot return falsy.
        // v15.3.11: a subtopic card uses the heading the model actually wrote. The fixed
        // slots keep the translated label, because their heading is the SLOT's name and
        // taking it from the card would put an English string over translated prose -
        // the v13.94.3 defect.
        var heading = isSubtopic
            ? String(section.title || section.heading || '').trim()
            : getLabel(_headKeys[cardType] || 'proseOverview');
        if (isSubtopic && !heading) {
            // 16.4.57 (route test, 26 Dec 2026): Topics and Text cards saved without a title showed "This section has no
            // content yet..." as the heading of every card, and in the menu, over full paragraphs. Name the card from
            // its own content instead: its first key term, else the start of its first sentence. The empty-card message
            // is kept for a card that really has nothing.
            var kt = (section.keyTerms || [])[0];
            var ktText = kt && (typeof kt === 'string' ? kt : (kt.term || kt.word || kt.title || ''));
            var firstPara = (section.paragraphs || []).map(function(p) {
                return typeof p === 'string' ? p : ((p && (p.text || p.content)) || '');
            }).filter(Boolean)[0] || '';
            var fsm = String(firstPara).match(/^[\s\S]*?[.!?](?=\s|$)/);
            var firstSentence = fsm ? fsm[0] : String(firstPara);
            if (firstSentence.length > 70) {
                firstSentence = firstSentence.slice(0, 70).replace(/\s+\S*$/, '') + '\u2026';
            }
            heading = String(ktText || '').trim();
            if (heading) {
                heading = heading.charAt(0).toUpperCase() + heading.slice(1);
            } else {
                heading = firstSentence.trim() || String(section.topicTitle || '').trim() || getLabel('noContentYet');
            }
        }

        var cls = 'cc5-card cc5-prose-card cc5-prose-' + tone
                + ' cc5-' + escapeHtml(cardType || 'prose') + '-card';
        // Card 0 is visible from the start; the rest wait to be revealed.
        if (index > 0) { cls += ' cc5-prose-hidden'; }

        var html = '<div class="' + cls + '" data-prose-index="' + index + '"'
                 + ' data-prose-tone="' + tone + '"'
                 + (index > 0 ? ' aria-hidden="true"' : '') + '>';
        // v15.3.11: subtopic cards are numbered - "1. Leadership Principles",
        // "2. Leadership Styles". A number is the honest glyph for a sequence of
        // subtopics: there is no icon that means "the third part of this topic", and
        // guessing one from the heading is what produced shields everywhere else.
        var badge = isSubtopic
            ? '<span class="cc5-prose-icon cc5-prose-num">' + (index + 1) + '</span>'
            : '<span class="cc5-prose-icon">' + getIcon(icon) + '</span>';
        html += '<div class="cc5-card-header cc5-prose-header">'
             +  badge
             +  '<h4>' + escapeHtml(heading) + '</h4>'
             // v13.92: green pulsing speaker, top right. Shown ONLY while this card is
             // the one being narrated - player5.js adds .cc5-prose-speaking.
             // v15.3.0: it is also the mute control now, and no longer aria-hidden.
             // Same markup as every other route via renderVoiceoverDot().
             +  renderVoiceoverDot(opts.voiceoverMuted)
             +  '</div>';
        html += '<div class="cc5-card-body cc5-prose-body">';
        if (!paras.length) {
            // Never render an empty shell - name the problem so the author sees which card.
            html += '<p class="cc5-prose-empty">' + escapeHtml(getLabel('noContentYet')) + '</p>';
        } else if (designed) {
            html += renderDesignedProse(paras);
        } else {
            paras.forEach(function(p, pi) {
                html += '<p class="cc5-prose-para" data-para-index="' + pi + '">'
                     +  escapeHtml(fixGrammar(p)) + '</p>';
            });
        }
        // The reveal control. Present on every card; the last card's button opens the
        // activity block when there is one, and is simply omitted when there is not.
        // v15.3.0: one renderer, shared with every other route - see renderStepButton().
        html += renderStepButton(index, isLast, !!opts.hasActivities);
        html += '</div></div>';
        return html;
    }

    function renderRouteCard(section, seqOpts) {
        var cardType = section.cardType || '';
        switch (cardType) {
            // -- Topics and Text: one prose renderer -----------------------------
            // 'subtopic' (v15.3.11) is the content-driven card - its own heading,
            // numbered and coloured by position. The nine names below it are the v13.92
            // fixed slots and the v13.91 ones before them, kept so saved modules render.
            case 'subtopic':
            case 'overview':
            case 'key-concepts':
            case 'examples-application':
            case 'key-takeaways':
            case 'orientation':
            case 'foundations':
            case 'mechanism':
            case 'in-practice':
            case 'boundaries':
                return renderProseSection(section, seqOpts);
            // -- v10.27 unified 7-card types (all routes) ----------------------
            case 'hook-scenario':       return renderHookScenario(section);
            case 'concept-explainer':   return renderConceptExplainer(section);
            case 'mental-model':        return renderMentalModel(section);
            case 'applied-scenario':    return renderAppliedScenario(section);
            case 'decision-point':      return renderDecisionPoint(section);
            case 'mistakes':            return renderMistakesCard(section);
            case 'competency-summary':  return renderCompetencySummary(section);
            // -- legacy card types (backward compat for saved modules) ---------
            case 'performance-anchor':  return renderPerformanceAnchor(section);
            case 'plain-english':       return renderPlainEnglish(section);
            case 'action-breakdown':    return renderActionBreakdown(section);
            case 'competence-standard': return renderCompetenceStandard(section);
            case 'scenario-1':
            case 'scenario-2':          return section.turningPoint ? renderPDScenarioCard(section) : renderRouteScenarioCard(section);
            case 'common-errors':       return renderCommonErrors(section);
            case 'concept-anchor':      return renderConceptAnchor(section);
            case 'theoretical-framework': return renderTheoreticalFramework(section);
            case 'analytical-lens':     return renderAnalyticalLens(section);
            case 'ethics-considerations': return renderEthicsConsiderations(section);
            case 'case-study-1':
            case 'case-study-2':        return renderCaseStudy(section);
            case 'business-impact':     return renderBusinessImpact(section);
            case 'action-framework':    return renderActionFramework(section);
            case 'risk-card':           return renderRiskCard(section);
            case 'policy-alignment':    return renderPolicyAlignment(section);
            case 'skill-anchor':        return renderSkillAnchor(section);
            case 'core-framework':      return renderCoreFramework(section);
            case 'application-guide':   return renderApplicationGuide(section);
            case 'common-pitfalls':     return renderCommonPitfalls(section);
            default:
                var html = '<div class="cc5-card cc5-' + escapeHtml(cardType || 'generic') + '-card">';
                html += '<div class="cc5-card-header">' + getIcon('info') + '<h4>' + escapeHtml(fixGrammar(section.heading || section.title || '')) + '</h4></div>';
                html += '<div class="cc5-card-body">';
                if (section.bodyText) html += '<p>' + escapeHtml(fixGrammar(section.bodyText)) + '</p>';
                html += '</div></div>';
                return html;
        }
    }

    // ===========================================================================
    // 22. BEFORE YOU START CARD (v7.6.8)
    // Interactive pre-task safety checklist; user MUST tick each item
    // ===========================================================================
    function renderBeforeYouStartCard(checklistItems) {
        if (!checklistItems || checklistItems.length === 0) return '';

        var html = '<div class="cc5-beforestart-section" data-checklist-required="true" data-checklist-count="' + checklistItems.length + '">';

        html += '<div class="cc5-layer-header cc5-beforestart-header">';
        html += '<span class="cc5-layer-badge cc5-badge-beforestart">';
        html += '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M9 11l3 3L22 4"/><path d="M21 12v7a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11"/></svg>';
        html += (getLabel('beforeYouStart') || 'Before You Start');
        html += '</span>';
        html += '<span class="cc5-checklist-status" style="display:none;margin-left:auto;font-size:0.75rem;color:var(--cc5-green);font-weight:600;">';
        html += '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2"><path d="M22 11.08V12a10 10 0 1 1-5.93-9.14"/><polyline points="22 4 12 14.01 9 11.01"/></svg> ';
        html += (getLabel('completed') || 'Completed');
        html += '</span>';
        html += '</div>';

        html += '<div class="cc5-beforestart-checklist">';
        html += '<p class="cc5-checklist-instruction" style="font-size:0.875rem;color:var(--cc5-text-muted);margin-bottom:12px;">';
        html += '<span class="cc5-instruction-icon"><svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2"><path d="M9 11l3 3L22 4"/><path d="M21 12v7a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11"/></svg></span>';
        html += (getLabel('checkAllItems') || 'Tick each box to confirm you have completed these pre-start checks');
        html += '</p>';
        html += '<ul class="cc5-checklist-items">';
        checklistItems.forEach(function(item, idx) {
            var itemId   = 'cc5-checklist-' + Date.now() + '-' + idx;
            var itemText = escapeHtml(fixGrammar(typeof item === 'string' ? item : item.text || item.item || ''));
            html += '<li class="cc5-checklist-item cc5-checklist-interactive" data-checked="false">';
            html += '<label class="cc5-check-label" for="' + itemId + '">';
            html += '<input type="checkbox" id="' + itemId + '" class="cc5-checklist-checkbox" />';
            html += '<span class="cc5-check-box">';
            html += '<svg class="cc5-check-empty" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="3" y="3" width="18" height="18" rx="2"/></svg>';
            html += '<svg class="cc5-check-filled" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" style="display:none;"><path d="M9 11l3 3L22 4"/><rect x="3" y="3" width="18" height="18" rx="2"/></svg>';
            html += '</span>';
            html += '<span class="cc5-check-text">' + itemText + '</span>';
            html += '</label>';
            html += '</li>';
        });
        html += '</ul>';
        html += '</div>';

        html += '</div>';
        return html;
    }

    // ===========================================================================
    // 23. DOC ACTIVITY (v7.5.15)
    // Interactive document-based exercise rendered after Quick-Check card
    // ===========================================================================
    function renderDocActivity(docActivity) {
        if (!docActivity || !docActivity.activityType) return '';

        var html = '<div class="cc5-docactivity-section">';

        html += '<div class="cc5-layer-header cc5-docactivity-header">';
        html += '<span class="cc5-layer-badge cc5-badge-docactivity">';
        html += '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/><line x1="16" y1="13" x2="8" y2="13"/><line x1="16" y1="17" x2="8" y2="17"/><line x1="10" y1="9" x2="8" y2="9"/></svg>';
        html += (getLabel('documentActivity') || 'Document Activity');
        html += '</span>';
        if (docActivity.title) {
            html += '<h3 class="cc5-docactivity-title">' + escapeHtml(fixGrammar(docActivity.title)) + '</h3>';
        }
        html += '</div>';

        if (docActivity.scenario || docActivity.instructions) {
            html += '<div class="cc5-docactivity-context">';
            html += '<p>' + escapeHtml(fixGrammar(docActivity.scenario || docActivity.instructions)) + '</p>';
            html += '</div>';
        }

        if (docActivity.questions && docActivity.questions.length > 0) {
            html += '<div class="cc5-docactivity-questions">';
            docActivity.questions.forEach(function(q, idx) {
                html += '<div class="cc5-docactivity-question" data-question-index="' + idx + '">';
                html += '<div class="cc5-question-number">Q' + (idx + 1) + '</div>';
                html += '<div class="cc5-question-content">';
                html += '<p class="cc5-question-text">' + escapeHtml(fixGrammar(q.question || q.text)) + '</p>';
                if (q.options && q.options.length > 0) {
                    html += '<ul class="cc5-question-options">';
                    // v13.36 FIX-QUIZ-CORRECT-HIGHLIGHT: Prefer per-option isCorrect/correct flags.
                    // Only fall back to q.correctAnswer index when NO option has explicit flags.
                    // Prevents AI generating correctAnswer:0 (A) AND isCorrect:true on D from
                    // marking both A and D correct, causing inverted green/red highlight.
                    var anyExplicitCorrect = q.options.some(function(o) { return o.isCorrect || o.correct; });
                    q.options.forEach(function(opt, optIdx) {
                        var isCorrect = anyExplicitCorrect
                            ? !!(opt.isCorrect || opt.correct)
                            : (q.correctAnswer === optIdx);
                        html += '<li class="cc5-option' + (isCorrect ? ' cc5-correct-option' : '') + '" data-correct="' + isCorrect + '">';
                        html += '<span class="cc5-option-letter">' + String.fromCharCode(65 + optIdx) + '</span>';
                        html += '<span class="cc5-option-text">' + escapeHtml(fixGrammar(typeof opt === 'string' ? opt : opt.text)) + '</span>';
                        html += '</li>';
                    });
                    html += '</ul>';
                }
                if (q.explanation || q.feedback) {
                    html += '<div class="cc5-question-explanation" style="display:none;">';
                    html += '<p>' + escapeHtml(fixGrammar(q.explanation || q.feedback)) + '</p>';
                    html += '</div>';
                }
                html += '</div>';
                html += '</div>';
            });
            html += '</div>';
        }

        html += '</div>';
        return html;
    }

    // ===========================================================================
    // 24. ACCENT CARDS (proTip / keyInfo / expertInsight)
    // Note: linkifyPdfSections is a no-op since v7.4.9; formatTextWithDocLinks
    //       is called directly here.
    // ===========================================================================
    function renderAccentCards(section, linkedDocsTracker) {
        var html = '';
        linkedDocsTracker = linkedDocsTracker || {};

        // Amber card: Pro Tip
        if (section.proTip) {
            html += '<div class="cc5-accent-card cc5-accent-card-amber">';
            html += '<div class="cc5-accent-card-icon">';
            html += '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M9.663 17h4.673M12 3v1m6.364 1.636l-.707.707M21 12h-1M4 12H3m3.343-5.657l-.707-.707m2.828 9.9a5 5 0 1 1 7.072 0l-.548.547A3.374 3.374 0 0 0 14 18.469V19a2 2 0 1 1-4 0v-.531c0-.895-.356-1.754-.988-2.386l-.548-.547z"/></svg>';
            html += '</div>';
            html += '<div class="cc5-accent-card-content">';
            html += '<div class="cc5-accent-card-title">' + getLabel('proTip') + '</div>';
            html += '<p class="cc5-accent-card-text">' + formatTextWithDocLinks(section.proTip, linkedDocsTracker) + '</p>';
            html += '</div>';
            html += '</div>';
        }

        // Blue card: Did You Know / Key Information
        if (section.keyInfo || section.didYouKnow) {
            var infoText = section.keyInfo || section.didYouKnow;
            html += '<div class="cc5-accent-card cc5-accent-card-blue">';
            html += '<div class="cc5-accent-card-icon">';
            html += '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="10"/><path d="M12 16v-4"/><path d="M12 8h.01"/></svg>';
            html += '</div>';
            html += '<div class="cc5-accent-card-content">';
            html += '<div class="cc5-accent-card-title">' + getLabel(section.didYouKnow ? 'didYouKnow' : 'keyInfo') + '</div>';
            html += '<p class="cc5-accent-card-text">' + formatTextWithDocLinks(infoText, linkedDocsTracker) + '</p>';
            html += '</div>';
            html += '</div>';
        }

        // Purple card: Expert Insight
        if (section.expertInsight) {
            html += '<div class="cc5-accent-card cc5-accent-card-purple">';
            html += '<div class="cc5-accent-card-icon">';
            html += '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M23 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/></svg>';
            html += '</div>';
            html += '<div class="cc5-accent-card-content">';
            html += '<div class="cc5-accent-card-title">' + getLabel('expertInsight') + '</div>';
            html += '<p class="cc5-accent-card-text">' + formatTextWithDocLinks(section.expertInsight, linkedDocsTracker) + '</p>';
            html += '</div>';
            html += '</div>';
        }

        // v15.4.4: the accent block is narrated, so it has to be findable.
        //
        // These cards are SECTION-level fields - keyTakeaway, proTip, keyInfo,
        // expertInsight - and the narration folds them into the first narrated card's
        // script (see _pushSectionLevelFields in cc-state.js). They render here, above the
        // card grid and outside every `[data-vo-card]` element, so while the voice was
        // reading the key takeaway the highlight sat on the scene-setting card below it:
        // the learner was told to look at one thing and read another.
        //
        // The wrapper is what lets the player light this block for the clip that actually
        // says these words. It is emitted only when there is something in it, so a section
        // with no accent fields gains no empty div.
        if (html) {
            html = '<div class="cc5-accent-cards" data-vo-accent="1">' + html + '</div>';
        }

        return html;
    }

    // =======================================================================
    // v15.3.0: ONE CARD AT A TIME - the shared chrome
    //
    // Topics-and-Text has revealed its cards one at a time since v13.92, and the
    // owner asked for that on every route. The reveal, the gate, the narration
    // seek and ~40 CSS rules already exist and are addressed through
    // `[data-prose-index]`; what did NOT exist was any way for the other nine card
    // renderers to emit the same chrome.
    //
    // Rather than edit nine renderers, the two pieces of chrome are built here and
    // wrapped around whatever a renderer returns. The wrapper carries the index; the
    // inner card is untouched, so every route keeps its own look.
    //
    // The class name says `prose` on a VET hook-scenario, which reads oddly. That is
    // deliberate: revealProseCard(), applyProseGate(), seekProseNarrationToCard() and
    // every CSS rule for the locked/ready/used button states already key off these
    // names. Renaming them buys nothing and touches ~60 sites.
    // =======================================================================

    /**
     * The voiceover dot: shows this card is being narrated, and mutes it.
     *
     * v15.3.0: was a decorative <span aria-hidden="true">. The owner asked for a mute
     * toggle on this same icon - "it keeps playing but maybe they want it muted" - so
     * it is now a real button. Muting sets audio.muted, NOT pause(): the timeline has
     * to keep running or the reveal gate, which unlocks from audio progress, would
     * strand a muted learner on card 1.
     *
     * @param {Boolean} muted Whether narration is currently muted for this learner.
     * @return {String} HTML.
     */
    function renderVoiceoverDot(muted) {
        var isMuted = !!muted;
        var label = getLabel(isMuted ? 'unmuteVoiceover' : 'muteVoiceover');
        var html = '<button type="button" class="cc5-prose-vo-dot cc5-vo-mute-btn'
                 + (isMuted ? ' cc5-vo-muted' : '') + '"'
                 + ' aria-pressed="' + (isMuted ? 'true' : 'false') + '"'
                 + ' title="' + escapeHtml(label) + '"'
                 + ' aria-label="' + escapeHtml(label) + '">';
        html += '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" '
             +  'stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">';
        html += '<polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"/>';
        // The two arcs are the "sound coming out" half and are hidden by CSS when muted;
        // the cross is shown instead. Both are always in the DOM so the toggle is a class
        // change, not a re-render - a re-render would drop focus off the button.
        html += '<g class="cc5-vo-waves"><path d="M15.54 8.46a5 5 0 0 1 0 7.07"/>'
             +  '<path d="M19.07 4.93a10 10 0 0 1 0 14.14"/></g>';
        html += '<g class="cc5-vo-cross"><line x1="23" y1="9" x2="17" y2="15"/>'
             +  '<line x1="17" y1="9" x2="23" y2="15"/></g>';
        html += '</svg></button>';
        return html;
    }

    /**
     * The "Next Card" control that sits at the foot of a stepped card.
     *
     * @param {Number}  index         0-based index of the card this button sits on.
     * @param {Boolean} isLast        Whether this is the final card in the pack.
     * @param {Boolean} hasActivities Whether an activity block follows the last card.
     * @return {String} HTML, or '' when the last card has nothing to advance to.
     */
    function renderStepButton(index, isLast, hasActivities) {
        // v15.4.1: the arrow points DOWN, because that is where the next card is.
        //
        // A rightward arrow says "forward through a sequence", which is true of the slide
        // chevrons at the foot of the page and false here - a stepped card reveals the next
        // one directly BELOW it and scrolls down to it. The same applies to the final
        // button: the activity block is underneath the last card too.
        var arrow = '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" '
                  + 'stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">'
                  + '<line x1="12" y1="5" x2="12" y2="19"/><polyline points="5 12 12 19 19 12"/></svg>';
        if (!isLast) {
            return '<button type="button" class="cc5-prose-next-btn" data-prose-next="' + (index + 1) + '">'
                 + '<span>' + escapeHtml(getLabel('nextCard')) + '</span>' + arrow + '</button>';
        }
        if (hasActivities) {
            return '<button type="button" class="cc5-prose-next-btn cc5-prose-final-btn" data-prose-next="activities">'
                 + '<span>' + escapeHtml(getLabel('startActivities')) + '</span>' + arrow + '</button>';
        }
        return '';
    }

    /**
     * Wrap an already-rendered route card in the stepping envelope.
     *
     * The wrapper is behaviour only - no background, no border, no padding - so the
     * card inside keeps its own appearance on every route. Only the wrapper carries
     * `data-prose-index`, which is what every reveal and gate selector matches on.
     *
     * @param {String}  cardHtml      The rendered card.
     * @param {Object}  opts          {index, isLast, hasActivities, muted, showDot}
     * @return {String} HTML.
     */
    function wrapSteppedCard(cardHtml, opts) {
        var o = opts || {};
        var index = parseInt(o.index, 10);
        if (isNaN(index) || index < 0 || !cardHtml) { return cardHtml || ''; }
        var cls = 'cc5-step-card';
        if (index > 0) { cls += ' cc5-prose-hidden'; }
        var html = '<div class="' + cls + '" data-prose-index="' + index + '"'
                 + (index > 0 ? ' aria-hidden="true"' : '') + '>';
        if (o.showDot) {
            html += '<div class="cc5-step-vo-bar">' + renderVoiceoverDot(o.muted) + '</div>';
        }
        html += cardHtml;
        html += renderStepButton(index, !!o.isLast, !!o.hasActivities);
        html += '</div>';
        return html;
    }

    return {
        init:                      init,
        setDesigned:               setDesigned,
        // v15.3.0: the one-card-at-a-time chrome, shared by every route.
        wrapSteppedCard:           wrapSteppedCard,
        renderVoiceoverDot:        renderVoiceoverDot,
        renderStepButton:          renderStepButton,
        // v13.94.3: the seven unified 7-card renderers and renderProseSection were
        // exported here with ZERO callers anywhere in amd/src - every one of them is
        // reached through renderRouteCard(), which dispatches on cardType internally.
        // Exporting them advertised an entry point nobody used and that nobody should
        // use: calling one directly bypasses the dispatch and the seqOpts renderRouteCard
        // threads into renderProseSection. The functions themselves are untouched.
        // legacy renderers (backward compat)
        renderPerformanceAnchor:   renderPerformanceAnchor,
        renderPlainEnglish:        renderPlainEnglish,
        renderActionBreakdown:     renderActionBreakdown,
        renderCompetenceStandard:  renderCompetenceStandard,
        renderRouteScenarioCard:   renderRouteScenarioCard,
        renderCommonErrors:        renderCommonErrors,
        renderConceptAnchor:       renderConceptAnchor,
        renderTheoreticalFramework: renderTheoreticalFramework,
        renderAnalyticalLens:      renderAnalyticalLens,
        renderEthicsConsiderations: renderEthicsConsiderations,
        renderCaseStudy:           renderCaseStudy,
        renderBusinessImpact:      renderBusinessImpact,
        renderActionFramework:     renderActionFramework,
        renderRiskCard:            renderRiskCard,
        renderPolicyAlignment:     renderPolicyAlignment,
        renderSkillAnchor:         renderSkillAnchor,
        renderCoreFramework:       renderCoreFramework,
        renderApplicationGuide:    renderApplicationGuide,
        renderCommonPitfalls:      renderCommonPitfalls,
        renderPDScenarioCard:      renderPDScenarioCard,
        renderRouteCard:           renderRouteCard,
        renderDecisionChallenge:   renderDecisionChallenge,
        // v15.3.13: exported so player5's completion check and the start screen the
        // learner reads cannot disagree about what passing means.
        CC_CHALLENGE_PASS_PCT:     CC_CHALLENGE_PASS_PCT,
        renderBeforeYouStartCard:  renderBeforeYouStartCard,
        renderDocActivity:         renderDocActivity,
        renderAccentCards:         renderAccentCards,
        textParts:                 textParts
    };
});
