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
 * Teacher page: knowledge checks (types, counts per criterion or topic, placement), question
 * review, the glossary and player settings.
 *
 * @module     mod_contentcreator/cc-checks-admin
 * @copyright  2026 LMS-Labs
 * @license    http://www.gnu.org/copyleft/gpl.html GNU GPL v3 or later
 */
define(['core/ajax', 'core/notification', 'core/config', 'mod_contentcreator/cc-questions', 'mod_contentcreator/cc-state'],
function(Ajax, Notification, Config, Q, CcState) {
    'use strict';

    var esc = Q.esc;
    /** 16.4.37: a glossary text box grows to fit its text, so nothing is cut off behind a scrollbar. */
    var autosize = function(t) {
        t.style.height = 'auto';
        t.style.height = (t.scrollHeight + 2) + 'px';
    };
    var fa = function(n, style) {
        return '<i class="fa-' + (style || 'solid') + ' fa-' + n + '" aria-hidden="true"></i>';
    };
    var FAMILY = {
        single: 'Choice', multiple: 'Choice', 'image_cards': 'Choice', 'true_false': 'Choice', 'multi_true_false': 'Choice',
        'odd_one_out': 'Choice', matching: 'Interactive', 'category_sort': 'Interactive', ordering: 'Interactive',
        swipe: 'Interactive', 'flip_cards': 'Interactive', 'fill_gap': 'Text', 'drag_words': 'Text', 'select_words': 'Text', 'dropdown_gaps': 'Text',
        hotspot: 'Visual', 'label_diagram': 'Visual', slider: 'Visual', 'risk_matrix': 'Workplace', scenario: 'Workplace',
        'spot_mistake': 'Workplace'
    };
    var FAMILY_COLOUR = {Choice: '#0f6cbf', Interactive: '#6f42c1', Text: '#008196', Visual: '#c4581b', Workplace: '#357a32'};

    /** The JSON each type must follow, given to the AI word for word. */
    var SPEC = {
        single: '{"type":"single","options":[{"id":"a","text":"...","correct":true,"reason":"why right or why tempting"},...3 to 5, ' +
            'exactly one correct]}',
        multiple: '{"type":"multiple","options":[{"id":"a","text":"...","correct":true,"reason":"..."},...4 to 6, two or more ' +
            'correct and at least one wrong]}',
        'image_cards': '{"type":"image_cards","options":[{"id":"a","caption":"...","alt":"...","correct":true},...exactly 4, one correct]}',
        'true_false': '{"type":"true_false","statement":"...","answer":true}',
        'multi_true_false': '{"type":"multi_true_false","statements":[{"id":"a","text":"...","answer":true},...3 to 5]}',
        'odd_one_out': '{"type":"odd_one_out","options":[{"id":"a","text":"...","correct":false,"reason":"..."},...exactly 4, ' +
            'the odd one is correct:true],"shared":"what the other three have in common"}',
        matching: '{"type":"matching","pairs":[{"id":"a","left":"...","right":"..."},...3 to 5, every right side different]}',
        'category_sort': '{"type":"category_sort","categories":[{"id":"c1","name":"..."},...2 to 4],"items":[{"id":"a",' +
            '"text":"...","categoryId":"c1"},...4 to 8]}',
        ordering: '{"type":"ordering","steps":[{"id":"a","text":"..."},...3 to 6 in the CORRECT order]}',
        swipe: '{"type":"swipe","leftLabel":"Unsafe","rightLabel":"Safe","cards":[{"id":"a","text":"...","side":"left|right"},' +
            '...4 to 6]}',
        // 16.4.0: Flip cards, the old Flip & Learn as a type. A point for every card opened.
        'flip_cards': '{"type":"flip_cards","cards":[{"id":"a","front":"a term or short prompt","back":"what it means, ' +
            'in one or two sentences from the content"},...4 to 8]}',
        'fill_gap': '{"type":"fill_gap","passage":"text with [[1]] and [[2]]","gaps":[{"answer":"...","alternatives":["..."]}]}',
        'drag_words': '{"type":"drag_words","passage":"text with [[1]] and [[2]]","gaps":[{"answer":"..."}],' +
            '"distractors":["2 to 3 wrong words"]}',
        'select_words': '{"type":"select_words","prompt":"names WHAT to select and HOW MANY, e.g. Select the three checks Jake makes ' +
            'before digging (never ask to complete or fill in the sentence: it is already complete)","passage":"one or two ' +
            'complete sentences from the content; each of the 2 to 4 words or short phrases to select is in **double asterisks**, ' +
            'and the other words are plausible but not the thing asked for"}',
        'dropdown_gaps': '{"type":"dropdown_gaps","passage":"text with [[1]]","gaps":[{"answer":"...","distractors":["...","..."]}]}',
        hotspot: '{"type":"hotspot","diagram":{"svg":"<svg viewBox=\\"0 0 400 300\\">flat shapes, no text, no scripts</svg>",' +
            '"targets":[{"id":"t1","label":"...","x":0-100,"y":0-100},...3 to 5]},"correctTargetId":"t1"}',
        'label_diagram': '{"type":"label_diagram","diagram":{"svg":"<svg viewBox=\\"0 0 400 300\\">...</svg>","targets":' +
            '[{"id":"t1","label":"...","x":0-100,"y":0-100},...3 to 5]}}',
        slider: '{"type":"slider","min":0,"max":100,"step":1,"answer":50,"tolerance":5,"unit":"..."}',
        'risk_matrix': '{"type":"risk_matrix","hazard":"the hazard in the situation","risk":"what could happen to whom because ' +
            'of it","likelihood":1-5,"consequence":1-5}',
        scenario: '{"type":"scenario","options":[{"id":"a","text":"...","outcome":"what happens next","score":1},' +
            '...3 or 4, exactly one scores 1, others 0 or 0.5]}',
        'spot_mistake': '{"type":"spot_mistake","options":[{"id":"a","text":"step","correct":false},...4 to 6 steps in order, ' +
            'the one wrong step has correct:true],"fix":"the corrected step"}'
    };

    var SYSTEM = 'You are an assessment designer for workplace and vocational training. You write excellent, ' +
        'self-marking knowledge check questions from the training content you are given.\n\nRules:\n' +
        '- Every question must be answerable from the content alone. Never invent facts, figures, laws or rules.\n' +
        '- The prompt alone tells the learner exactly what to do and what counts as right: a learner who reads only the ' +
        'prompt knows what to pick, sort, type or find, and how many. select_words: say WHAT to select and how many; the ' +
        'sentence is already complete, so never ask to complete or fill it. slider: ask for one number that the content ' +
        'states, and say the unit. fill_gap: each gap has one clear answer from the content; list real alternatives.\n' +
        '- Plain, friendly language at the learner\'s level. Keep options and cards under 12 words so they fit on a phone.\n' +
        '- Wrong options are plausible: real misconceptions, never jokes.\n' +
        '- feedbackCorrect says why it is right. feedbackIncorrect kindly teaches the right answer.\n' +
        '- hint nudges without giving the answer away.\n' +
        '- Scenario questions are realistic situations a worker in this job would face.\n' +
        '- Map every question to the criteria codes it assesses in "mapping" (for example "1.2").\n' +
        '- For diagrams: a simple, flat SVG with viewBox="0 0 400 300", no text, no scripts, no images, with target ' +
        'points given as percentages that sit on the shapes they describe.\n' +
        '- For gap types: mark gaps [[1]], [[2]] in order and give exactly one gap entry per marker.\n' +
        '- risk_matrix: only for content about workplace hazards and safety. "hazard" names the hazard and "risk" says ' +
        'what could happen to whom because of it. likelihood (1 rare to 5 almost certain) and consequence (1 insignificant ' +
        'to 5 catastrophic) must follow from the content. Rating = likelihood x consequence: 15+ extreme, 8-14 high, ' +
        '4-7 medium, below 4 low; the feedback must name that same rating. If the content has no workplace hazard, ' +
        'write a scenario question instead.\n' +
        '- Every wrong option is a real misconception, and each option has a short "reason": why it is right, or why it is ' +
        'tempting but wrong. The question never contains its own answer. Never write "all of the above", "none of the ' +
        'above" or "both A and B". Options are different from each other, similar in length, and the right one is not ' +
        'always the longest. Do not start steps with numbers.\n' +
        '- Choose all that apply (multiple): at least two right answers and at least one wrong one. odd_one_out: put what ' +
        'the other options share in "shared". spot_mistake: put the corrected step in "fix". true_false: avoid always, ' +
        'never, all, none and only. category_sort: every category gets at least one item and items clearly belong to one ' +
        'category. swipe: cards for both sides. flip_cards: each back explains its front in the content\'s own words. ' +
        'drag_words: add one or two distractor words.\n' +
        '- Never write hotspot, label_diagram or image_cards: they need real pictures a teacher adds.\n' +
        '- Return ONLY a JSON object: {"questions":[...]} with no markdown and no commentary.\n\n' +
        'Every question has these fields: "type", "prompt", "hint", "feedbackCorrect", "feedbackIncorrect", "mapping" ' +
        '(array of criteria codes), plus the fields of its type.';

    var call = function(method, args) {
        return Ajax.call([{methodname: 'mod_contentcreator_' + method, args: args}])[0];
    };

    var App = function(cmid) {
        this.cmid = cmid;
        this.cfgPage = JSON.parse(document.getElementById('cc16-admin-config-' + cmid).textContent);
        this.S = this.cfgPage.strings;
        this.PS = this.cfgPage.playerStrings;
        this.el = document.getElementById('cc16-admin-' + cmid);
        this.tab = 'checks';
        this.open = {};
        this.busy = '';
        this.dirtyGlossary = false;
        var self = this;
        this.el.addEventListener('click', function(e) {
            self.onClick(e);
        });
        this.el.addEventListener('input', function(e) {
            self.onInput(e);
        });
        this.el.addEventListener('change', function(e) {
            self.onInput(e, true);
        });
        this.load();
    };

    App.prototype = {
        load: function() {
            var self = this;
            return call('extras_teacher_get', {cmid: this.cmid}).then(function(r) {
                var d = JSON.parse(r.json);
                self.cfg = d.config;
                // 16.4.0: the server's per-row ceiling (store::MAXPER); this page keeps no copy of it.
                self.maxper = parseInt(d.maxper, 10) || 20;
                self.questions = d.questions;
                self.questions.forEach(function(q) {
                    // A question approved before it was flagged stays approved: the teacher already said yes.
                    q.override = !!q.approved && self.blocked(q);
                });
                self.glossary = d.glossary;
                self.glossarycustom = d.glossarycustom;
                self.criteria = d.criteria;
                self.topics = d.topics;
                self.language = d.language;
                self.title = d.title;
                self.render();
                return null;
            }).catch(Notification.exception);
        },

        /** Whether a question failed a quality gate that keeps it from learners. */
        blocked: function(q) {
            return (q.issues || []).some(function(i) {
                return i.level === 'block';
            });
        },

        /** Rows in the counts table: criteria per topic, or topics. */
        rows: function() {
            var self = this;
            if (this.cfg.per === 'topic' || !this.criteria.some(function(c) {
                return c.kind === 'pc';
            })) {
                return this.topics.map(function(t, i) {
                    return {key: 'T:' + t.id, code: String(i + 1), text: t.title, topicid: t.id};
                });
            }
            return this.criteria.map(function(c) {
                return {key: c.code, code: c.code, text: c.text, topicid: c.topicid};
            }).sort(function(a, b) {
                return self.topicIndex(a.topicid) - self.topicIndex(b.topicid) || a.code.localeCompare(b.code, undefined,
                    {numeric: true});
            });
        },

        topicIndex: function(id) {
            for (var i = 0; i < this.topics.length; i++) {
                if (String(this.topics[i].id) === String(id)) {
                    return i;
                }
            }
            return 999;
        },

        count: function(key) {
            var c = this.cfg.counts || {};
            return c[key] !== undefined ? c[key] : this.cfg.defaultcount;
        },

        /** Every planned question: which criterion or topic, and which type. */
        /** v16.0.18: 3 questions per topic are free; each one after that costs 2 credits, whatever its type. */
        extras: function(slots) {
            var per = {};
            slots.forEach(function(s) {
                per[s.topicid || ''] = (per[s.topicid || ''] || 0) + 1;
            });
            var n = 0;
            Object.keys(per).forEach(function(k) {
                n += Math.max(0, per[k] - 3);
            });
            return {n: n, credits: n * 2};
        },

        plan: function() {
            var self = this;
            var types = this.cfg.types.slice();
            var slots = [];
            this.rows().forEach(function(r) {
                for (var k = 0; k < self.count(r.key); k++) {
                    slots.push({key: r.key, code: r.code, text: r.text, topicid: r.topicid});
                }
            });
            // 16.4.38: every ticked type in turn. The old (i * 7 + ...) % n stepped by 7, so with 7, 14 or 21
            // types ticked it only ever reached 3 to 6 of them (21 ticked, 40 questions: 6 types).
            slots.forEach(function(s, i) {
                s.type = types.length ? types[i % types.length] : null;
            });
            return slots;
        },

        render: function() {
            var S = this.S;
            var nq = this.questions.length;
            var pending = this.questions.filter(function(q) {
                return !q.approved;
            }).length;
            var h = '<div id="cc16-admin-flash" aria-live="polite">' + this.flashHtml() + '</div>' + this.flowHtml() +
                '<p class="cc16-lead">' + esc(S.lead) + '</p><div class="cc16-tabs" role="tablist">' +
                [['checks', S.tabChecks, ''], ['questions', S.tabQuestions, nq + (pending ? ' · ' + pending + ' ' +
                    S.notApproved.toLowerCase() : '')], ['glossary', S.tabGlossary, this.glossary.length], ['player', S.tabPlayer, '']]
                .map(function(t) {
                    return '<button type="button" role="tab" data-tab="' + t[0] + '" aria-selected="' + (this.tab === t[0]) + '">' +
                        esc(t[1]) + (t[2] !== '' ? ' <span class="cc16-badge">' + esc(t[2]) + '</span>' : '') + '</button>';
                }, this).join('') + '</div><div class="cc16-tabpanel" role="tabpanel">';
            if (this.tab === 'checks') {
                h += this.renderChecks();
            } else if (this.tab === 'questions') {
                h += this.renderQuestions();
            } else if (this.tab === 'glossary') {
                h += this.renderGlossary();
            } else {
                h += this.renderPlayer();
            }
            h += '</div>';
            var sc = window.scrollY;
            this.el.innerHTML = h;
            this.el.querySelectorAll('textarea.cc16-gl-auto').forEach(autosize);
            window.scrollTo(0, sc);
        },

        /**
         * 16.4.0: what a manifest topic is called on this page. On a unit of competency it is an Element (each
         * PC page is what the player calls a topic, Jamie 25 Dec 2026); on other routes it stays a topic.
         *
         * @param {Boolean} heading True for the column heading, false for "Element 2" / "Topic 2".
         * @param {*} n The number, when not a heading.
         * @returns {String}
         */
        unitLabel: function(heading, n) {
            var S = this.S;
            var vet = (this.criteria || []).some(function(c) {
                return c.kind === 'pc';
            });
            if (heading) {
                return vet ? S.colElement : S.colTopic;
            }
            return (vet ? S.elementN : S.topicN).replace('{$a}', n);
        },

        /**
         * 16.4.0: one − n + stepper, used by every row and by "Set every row to". Minus is disabled at 0
         * and plus at the server's ceiling, so the limit is visible rather than silently ignored.
         *
         * @param {String} key Row key, or 'all' for the row setter.
         * @param {Number} n Current value.
         * @param {String} label What the number counts, for screen readers.
         * @returns {String}
         */
        stepper: function(key, n, label) {
            var max = this.maxper || 20;
            var k = esc(key);
            var S = this.S;
            return '<span class="cc16-stepper" role="group" aria-label="' + esc(label) + '">' +
                '<button type="button" data-dec="' + k + '" aria-label="' + esc(S.fewer || '-') + '"' + (n <= 0 ? ' disabled' : '') +
                '>' + fa('minus') + '</button><output aria-live="polite">' + n + '</output>' +
                '<button type="button" data-inc="' + k + '" aria-label="' + esc(S.more || '+') + '"' + (n >= max ? ' disabled' : '') +
                '>' + fa('plus') + '</button></span>';
        },

        sw: function(key, label, help) {
            return '<div class="cc16-sw-row"><span><b>' + esc(label) + '</b><small>' + esc(help) + '</small></span>' +
                '<button type="button" class="cc16-switch" role="switch" aria-checked="' + !!this.cfg[key] + '" data-sw="' + key +
                '" aria-label="' + esc(label) + '"></button></div>';
        },

        renderChecks: function() {
            var self = this;
            var S = this.S;
            var types = this.cfgPage.types;
            var sel = this.cfg.types;
            var slots = this.plan();
            var rows = this.rows();
            var perPc = this.cfg.per !== 'topic' && this.criteria.some(function(c) {
                return c.kind === 'pc';
            });
            var h = '<div class="cc16-grid2 cc16-grid2--stack"><div>';
            h += '<section class="cc16-card"><header><span class="cc16-step">1</span><div class="cc16-grow"><h2>' + esc(S.step1) +
                '</h2><p>' + esc(S.step1Help.replace('{$a}', types.length)) + '</p></div><span class="cc16-badge">' +
                esc(S.nSelected.replace('{$a->n}', sel.length).replace('{$a->total}', types.length)) +
                '</span></header><div class="cc16-quick">' + [['rec', S.quickRecommended], ['all', S.quickAll.replace('{$a}', types.length)],
                    ['choice', S.quickChoice], ['inter', S.quickInteractive]].map(function(b) {
                    return '<button type="button" class="cc16-btn cc16-btn--secondary cc16-btn--sm" data-quick="' + b[0] + '">' +
                        esc(b[1]) + '</button>';
                }).join('') + '<button type="button" class="cc16-btn cc16-btn--ghost cc16-btn--sm" data-quick="none">' +
                esc(S.quickClear) + '</button></div><div class="cc16-qt-grid" role="group" aria-label="' + esc(S.step1) + '">' +
                types.map(function(t) {
                    var fam = FAMILY[t.id];
                    return '<button type="button" class="cc16-qt" role="checkbox" aria-checked="' + (sel.indexOf(t.id) > -1) +
                        '" data-qt="' + t.id + '" style="--kc:' + FAMILY_COLOUR[fam] + '"><span class="cc16-qt-ic">' + fa(Q.icon(t.id)) +
                        '</span><span><b>' + esc(t.name) + '</b><small>' + esc(t.blurb) + '</small><span class="cc16-qt-fam">' +
                        esc(S['family_' + fam]) + '</span></span><span class="cc16-qt-ck">' + fa('check') + '</span></button>';
                }).join('') + '</div>' + (sel.length ? '' : '<div class="cc16-alert cc16-alert--warning" style="margin-top:12px">' +
                fa('triangle-exclamation') + '<div>' + esc(S.selectOneType) + '</div></div>') + '</section>';
            h += '<section class="cc16-card"><header><span class="cc16-step">2</span><div class="cc16-grow"><h2>' + esc(S.step2) +
                '</h2><p>' + esc(S.step2Help) + '</p></div></header>';
            if (this.criteria.some(function(c) {
                return c.kind === 'pc';
            })) {
                h += '<div class="cc16-choices" role="radiogroup" aria-label="' + esc(S.step2) + '">' + [['pc', S.perPc, S.perPcHelp],
                    ['topic', S.perTopic, S.perTopicHelp]].map(function(c) {
                    return '<button type="button" class="cc16-choice" role="radio" aria-checked="' + (self.cfg.per === c[0]) +
                        '" data-per="' + c[0] + '"><span class="cc16-choice-rd"></span><span><b>' + esc(c[1]) + '</b><small>' +
                        esc(c[2]) + '</small></span></button>';
                }).join('') + '</div>';
            }
            // 16.4.0: "Set every row to" is the same stepper as each row (0 to the server's ceiling),
            // not four fixed buttons that stopped at 3 (Jamie, 25 Dec 2026).
            h += '<div class="cc16-row cc16-row--setall"><span class="cc16-small" id="cc16-setall-lbl-' + this.cmid + '">' +
                esc(S.setEveryRow) + '</span>' + this.stepper('all', this.cfg.defaultcount, S.setEveryRow) +
                '</div><table class="cc16-ctab"><thead><tr><th>' + esc(perPc ? S.colCode : this.unitLabel(true)) + '</th><th>' +
                esc(perPc ? S.colCriterion : this.unitLabel(true)) + '</th><th>' + esc(S.colQuestions) + '</th></tr></thead><tbody>';
            var lastTopic = null;
            rows.forEach(function(r) {
                if (perPc && r.topicid !== lastTopic) {
                    lastTopic = r.topicid;
                    var ti = self.topicIndex(r.topicid);
                    h += '<tr class="is-el"><td colspan="3">' + esc(ti < 999 ? self.unitLabel(false, ti + 1) + ' · ' +
                        self.topics[ti].title : S.final) + '</td></tr>';
                }
                h += '<tr><td class="cc16-code">' + esc(perPc ? 'PC ' + r.code : r.code) + '</td><td class="cc16-txt">' + esc(r.text) +
                    '</td><td>' + self.stepper(r.key, self.count(r.key), (perPc ? 'PC ' + r.code : r.code)) + '</td></tr>';
            });
            h += '</tbody></table></section>';
            h += '<section class="cc16-card"><header><span class="cc16-step">3</span><div class="cc16-grow"><h2>' + esc(S.step3) +
                '</h2><p>' + esc(S.step3Help) + '</p></div></header><div class="cc16-choices" role="radiogroup" aria-label="' +
                esc(S.placement) + '">' + [['topic', S.placeTopic, S.placeTopicHelp], ['final', S.placeFinal, S.placeFinalHelp],
                    ['both', S.placeBoth, S.placeBothHelp]].map(function(c) {
                    return '<button type="button" class="cc16-choice" role="radio" aria-checked="' + (self.cfg.place === c[0]) +
                        '" data-place="' + c[0] + '"><span class="cc16-choice-rd"></span><span><b>' + esc(c[1]) + '</b><small>' +
                        esc(c[2]) + '</small></span></button>';
                }).join('') + '</div><div class="cc16-range"><b>' + esc(S.passMark) + '</b><output>' + this.cfg.passmark +
                '%</output><input type="range" min="50" max="100" step="5" value="' + this.cfg.passmark + '" data-pass="1" ' +
                'aria-label="' + esc(S.passMark) + '"></div>' + (this.cfg.mastery ? '<div class="cc16-range"><b>' + esc(S.attempts) +
                '</b><output>' + this.cfg.attempts + '</output><input type="range" min="1" max="10" step="1" value="' +
                this.cfg.attempts + '" data-attempts="1" aria-label="' + esc(S.attempts) + '"></div><p class="cc16-help">' +
                esc(S.attemptsHelp) + '</p>' : '') + this.sw('enabled', S.enabled, S.enabledHelp) +
                this.sw('shuffle', S.shuffle, S.shuffleHelp) + this.sw('retry', S.retry, S.retryHelp) +
                this.sw('mastery', S.mastery, S.masteryHelp) +
                this.sw('hints', S.hints, S.hintsHelp) + '</section></div>';
            // Summary.
            var covered = 0;
            var total = 0;
            if (perPc) {
                rows.forEach(function(r) {
                    total++;
                    if (self.count(r.key) > 0) {
                        covered++;
                    }
                });
            }
            var place = {topic: S.placeTopic, final: S.placeFinal, both: S.placeBoth}[this.cfg.place];
            // 16.4.37 (Jamie, 26 Dec 2026): the plan is a full-width card under the settings, not a narrow side
            // column with its own scrollbar. Headline figures, the type mix, then every question grouped by
            // criterion - all visible at once.
            var mins = Math.max(1, Math.round(slots.length * 0.75));
            var cost = this.extras(slots);
            var firstDraw = !this._pvShown;
            this._pvShown = true;
            var pct = total ? Math.round(covered / total * 100) : 100;
            var tile = function(icon, tone, value, label, sub) {
                return '<div class="cc16-pv-tile cc16-pv-' + tone + '"><span class="cc16-pv-ic">' + fa(icon) + '</span><div>' +
                    '<b class="cc16-pv-val">' + value + '</b><span class="cc16-pv-lbl">' + esc(label) + '</span>' +
                    (sub ? '<span class="cc16-pv-sub">' + esc(sub) + '</span>' : '') + '</div></div>';
            };
            var typeCount = {};
            slots.forEach(function(sl) {
                if (sl.type) {
                    typeCount[sl.type] = (typeCount[sl.type] || 0) + 1;
                }
            });
            var groups = [];
            var gi = {};
            slots.forEach(function(sl) {
                var k = sl.code || sl.key || '';
                if (!(k in gi)) {
                    gi[k] = groups.length;
                    groups.push({code: k, text: sl.text || '', items: []});
                }
                groups[gi[k]].items.push(sl);
            });
            h += '<section class="cc16-card cc16-pv' + (firstDraw ? ' cc16-pv--anim' : '') + '"><header><span class="cc16-step">4</span><div class="cc16-grow"><h2>' +
                esc(S.planPreview) + '</h2><p>' + esc(place) + ' · ' + esc(S.passMark) + ' ' +
                this.cfg.passmark + '%</p></div></header>' +
                '<div class="cc16-pv-tiles">' +
                tile('list-check', 'blue', slots.length, slots.length === 1 ? S.nQuestionsPlannedOne.replace(/^1\s*/, '') :
                    S.nQuestionsPlanned.replace('{$a}', '').trim(), mins === 1 ? S.aboutMinutesOne : S.aboutMinutes.replace('{$a}', mins)) +
                (perPc ? '<div class="cc16-pv-tile cc16-pv-' + (covered < total ? 'amber' : 'green') + '"><span class="cc16-pv-ring" ' +
                    'style="--p:' + pct + '"><i>' + pct + '%</i></span><div><b class="cc16-pv-val">' + covered + ' / ' + total +
                    '</b><span class="cc16-pv-lbl">' + esc(S.pcsCovered) + '</span></div></div>' : '') +
                tile('coins', 'purple', cost.credits, S.costRow, cost.n ? S.costExtra.replace('{$a->n}', cost.n)
                    .replace('{$a->c}', cost.credits) : S.costNote) +
                tile('shapes', 'teal', Object.keys(typeCount).length, S.typesInUse, '') + '</div>' +
                (perPc && covered < total ? '<div class="cc16-alert cc16-alert--warning">' + fa('triangle-exclamation') + '<div>' +
                    esc(S.pcsUncovered.replace('{$a}', total - covered)) + '</div></div>' : '') +
                '<div class="cc16-pv-types">' + Object.keys(typeCount).sort(function(a, b) {
                    return typeCount[b] - typeCount[a];
                }).map(function(t) {
                    return '<span class="cc16-pv-type">' + fa(Q.icon(t)) + ' ' + esc(self.PS['type_' + t]) + '<b>' + typeCount[t] +
                        '</b></span>';
                }).join('') + '</div>' +
                '<div class="cc16-lx-eyebrow cc16-pv-eyebrow">' + esc(S.firstQuestions) + '</div><div class="cc16-pv-groups">' +
                groups.map(function(g, n) {
                    return '<div class="cc16-pv-group" style="animation-delay:' + (200 + Math.min(n, 12) * 40) + 'ms"><div class="cc16-pv-ghead"><code>' +
                        esc(perPc ? 'PC ' + g.code : self.unitLabel(false, g.code)) + '</code><span>' + g.items.length + '</span></div>' +
                        (g.text ? '<p>' + esc(g.text) + '</p>' : '') + '<ol>' + g.items.map(function(sl) {
                            return '<li>' + (sl.type ? fa(Q.icon(sl.type)) + ' ' + esc(self.PS['type_' + sl.type]) : '<em>' +
                                esc(S.noTypeSelected) + '</em>') + '</li>';
                        }).join('') + '</ol></div>';
                }).join('') + '</div>' +
                '<div class="cc16-pv-actions">' +
                (this.busy ? '<p class="cc16-status" role="status">' + fa('spinner', 'solid fa-spin') + ' ' + esc(this.busy) + '</p>' :
                    '<p class="cc16-small">' + esc(S.generateHelp) + '</p>') +
                '<button type="button" class="cc16-btn cc16-btn--secondary" data-act="saveConfig">' + esc(S.saveSettings) + '</button>' +
                '<button type="button" class="cc16-btn cc16-btn--primary" data-act="generate"' +
                (slots.length && sel.length && !this.busy ? '' : ' disabled') + '>' + fa('wand-magic-sparkles') + ' ' +
                esc(slots.length === 1 ? S.generateOne : S.generate.replace('{$a}', slots.length)) + '</button></div>' +
                '<div id="cc16-admin-msg" aria-live="polite"></div></section></div>';
            return h;
        },

        /** A short, human summary of the answer key. */
        keyText: function(q) {
            var PS = this.PS;
            var list = function(a) {
                return a.join(' · ');
            };
            switch (q.type) {
                case 'single': case 'multiple': case 'odd_one_out': case 'spot_mistake':
                    return list(q.options.filter(function(o) {
                        return o.correct;
                    }).map(function(o) {
                        return o.text;
                    }));
                case 'image_cards':
                    return list(q.options.filter(function(o) {
                        return o.correct;
                    }).map(function(o) {
                        return o.caption;
                    }));
                case 'true_false':
                    return q.answer ? PS.qTrue : PS.qFalse;
                case 'multi_true_false':
                    return list(q.statements.map(function(s) {
                        return s.text + ': ' + (s.answer ? PS.qTrue : PS.qFalse);
                    }));
                case 'matching':
                    return list(q.pairs.map(function(p) {
                        return p.left + ' → ' + p.right;
                    }));
                case 'category_sort':
                    var cat = {};
                    q.categories.forEach(function(c) {
                        cat[c.id] = c.name;
                    });
                    return list(q.items.map(function(i) {
                        return i.text + ' → ' + cat[i.categoryId];
                    }));
                case 'ordering':
                    return list(q.steps.map(function(s, i) {
                        return (i + 1) + '. ' + s.text;
                    }));
                case 'fill_gap': case 'drag_words': case 'dropdown_gaps':
                    return list(q.gaps.map(function(g, i) {
                        return (i + 1) + ': ' + g.answer;
                    }));
                case 'select_words':
                    return list((q.passage.match(/\*\*(.+?)\*\*/g) || []).map(function(m) {
                        return m.replace(/\*/g, '');
                    }));
                case 'hotspot':
                    return list(q.diagram.targets.filter(function(t) {
                        return t.id === q.correctTargetId;
                    }).map(function(t) {
                        return t.label;
                    }));
                case 'label_diagram':
                    return list(q.diagram.targets.map(function(t) {
                        return t.label;
                    }));
                case 'slider':
                    return q.answer + ' ' + (q.unit || '') + ' ± ' + q.tolerance;
                case 'risk_matrix':
                    return PS.rmLikely + ' ' + q.likelihood + ' × ' + PS.rmConsequence + ' ' + q.consequence;
                case 'scenario':
                    return list(q.options.filter(function(o) {
                        return o.score === 1;
                    }).map(function(o) {
                        return o.text;
                    }));
                case 'swipe':
                    return list(q.cards.map(function(c) {
                        return c.text + ' → ' + (c.side === 'left' ? q.leftLabel : q.rightLabel);
                    }));
                case 'flip_cards':
                    return list(q.cards.map(function(c) {
                        return c.front + ' → ' + c.back;
                    }));
            }
            return '';
        },

        renderQuestions: function() {
            var self = this;
            var S = this.S;
            if (!this.questions.length) {
                return '<section class="cc16-card"><div class="cc16-empty">' + fa('clipboard-question') + esc(S.noQuestions) +
                    '</div></section>';
            }
            var pending = this.questions.filter(function(q) {
                return !q.approved;
            }).length;
            var h = '<section class="cc16-card"><header><div class="cc16-grow"><h2>' + esc(S.questionsTitle) + '</h2><p>' +
                esc(S.questionsHelp) + '</p></div>' + (pending ? '<button type="button" class="cc16-btn cc16-btn--primary" ' +
                'data-act="approveAll">' + fa('check-double') + ' ' + esc(S.approveAll) + ' (' + pending + ')</button>' : '') +
                '</header><div class="cc16-qlist">';
            var groups = {};
            this.questions.forEach(function(q, i) {
                var g = q.topicid || '';
                (groups[g] = groups[g] || []).push([q, i]);
            });
            Object.keys(groups).sort(function(a, b) {
                return self.topicIndex(a) - self.topicIndex(b);
            }).forEach(function(g) {
                var ti = self.topicIndex(g);
                h += '<div class="cc16-sec-h"><span>' + esc(ti < 999 ? self.unitLabel(false, ti + 1) + ' · ' +
                    self.topics[ti].title : S.final) + '</span><span>' + groups[g].length + '</span></div>';
                groups[g].forEach(function(pair) {
                    var q = pair[0];
                    var i = pair[1];
                    var open = self.open[i];
                    var qq = q.question;
                    h += '<article class="cc16-qitem"><header data-toggle="' + i + '" role="button" tabindex="0" aria-expanded="' + !!open +
                        '"><span class="cc16-badge cc16-badge--outline cc16-k-check">' + fa(Q.icon(qq.type)) + ' ' +
                        esc(self.PS['type_' + qq.type]) + '</span><b>' + esc(qq.prompt) + '</b>' + String(q.pc || '').split(',')
                        .filter(Boolean).map(function(c) {
                            return '<span class="cc16-pc">PC ' + esc(c) + '</span>';
                        }).join('') + '<span class="cc16-badge" style="' + (q.approved ? 'background:var(--cc16-ok-bg);color:' +
                        'var(--cc16-ok-text)' : 'background:var(--cc16-warn-bg);color:var(--cc16-warn-text)') + '">' +
                        esc(q.approved ? S.approved : (self.blocked(q) ? S.needsReview : S.notApproved)) + '</span></header>';
                    if (open) {
                        h += '<div class="cc16-qitem-body">' + ((q.issues || []).length ? '<div class="cc16-issues" role="note"><b>' +
                            esc(S.issuesTitle) + '</b><ul>' + q.issues.map(function(it) {
                                return '<li class="cc16-issue--' + esc(it.level) + '">' + esc(S['issue_' + it.code] || it.code) + '</li>';
                            }).join('') + '</ul></div>' : '') + '<div class="cc16-key"><b>' + esc(S.answerKey) + ':</b> ' +
                            esc(self.keyText(qq)) + '</div><div style="display:grid;gap:8px;margin-top:12px">' +
                            [['prompt', S.fieldPrompt], ['hint', S.fieldHint], ['feedbackCorrect', S.fieldRight],
                                ['feedbackIncorrect', S.fieldWrong]].map(function(f) {
                                return '<label class="cc16-small"><span>' + esc(f[1]) + '</span><textarea class="cc16-field" rows="2" ' +
                                    'data-qf="' + i + ':' + f[0] + '" style="min-height:60px;padding:8px 12px">' + esc(qq[f[0]] || '') +
                                    '</textarea></label>';
                            }).join('') + '<details><summary class="cc16-small">JSON</summary><textarea class="cc16-field" rows="8" ' +
                            'data-qjson="' + i + '" style="font-family:monospace;font-size:13px;padding:8px 12px">' +
                            esc(JSON.stringify(qq, null, 2)) + '</textarea></details></div><div class="cc16-row">' +
                            '<button type="button" class="cc16-btn cc16-btn--secondary cc16-btn--sm" data-approve="' + i + '">' +
                            fa(q.approved ? 'eye-slash' : 'check') + ' ' + esc(q.approved ? S.unapprove : S.approve) + '</button>' +
                            '<button type="button" class="cc16-btn cc16-btn--secondary cc16-btn--sm" data-saveq="' + i + '">' +
                            esc(S.save) + '</button><span class="cc16-grow"></span><button type="button" class="cc16-btn ' +
                            'cc16-btn--danger cc16-btn--sm" data-delete="' + i + '">' + fa('trash-can', 'regular') + ' ' + esc(S.delete) +
                            '</button></div></div>';
                    }
                    h += '</article>';
                });
            });
            return h + '</div><div id="cc16-admin-msg" aria-live="polite"></div></section>';
        },

        renderGlossary: function() {
            var S = this.S;
            var tones = ['blue', 'green', 'purple', 'teal', 'orange', 'pink'];
            // 16.4.37 (Jamie, 26 Dec 2026): one card per term instead of a four-column table of cramped boxes;
            // definition and example grow to fit, so long ones are never cut off.
            var glFirst = !this._glShown;
            this._glShown = true;
            var h = '<section class="cc16-card cc16-gl' + (glFirst ? ' cc16-gl--anim' : '') + '"><header><div class="cc16-grow"><h2>' + esc(S.glossaryTitle) + '</h2><p>' +
                esc(S.glossaryHelp) + '</p></div><span class="cc16-gl-badge">' + fa(this.glossarycustom ? 'pen' : 'wand-magic-sparkles') +
                ' ' + esc(this.glossarycustom ? S.glossaryCustom : S.glossaryFromCards) + '</span></header>' +
                '<div class="cc16-gl-grid">' + this.glossary.map(function(t, i) {
                    var ini = String(t.term || '?').trim().charAt(0).toUpperCase() || '?';
                    return '<article class="cc16-gl-item cc16-gl-' + tones[i % tones.length] + '" style="animation-delay:' + Math.min(i, 16) * 30 + 'ms">' +
                        '<div class="cc16-gl-head"><span class="cc16-gl-ini" aria-hidden="true">' + esc(ini) + '</span>' +
                        '<label class="cc16-gl-f cc16-gl-term"><span>' + esc(S.term) + '</span><input class="cc16-field" data-g="' + i +
                        ':term" value="' + esc(t.term) + '"></label><label class="cc16-gl-f"><span>' + esc(S.expansion) +
                        '</span><input class="cc16-field" data-g="' + i + ':expansion" value="' + esc(t.expansion) + '"></label>' +
                        '<button type="button" class="cc16-btn cc16-btn--ghost cc16-btn--icon cc16-btn--sm cc16-gl-del" data-gdel="' + i +
                        '" aria-label="' + esc(S.delete + ': ' + (t.term || '')) + '">' + fa('trash-can', 'regular') + '</button></div>' +
                        '<label class="cc16-gl-f"><span>' + esc(S.definition) + '</span><textarea class="cc16-field cc16-gl-auto" rows="2" ' +
                        'data-g="' + i + ':definition">' + esc(t.definition) + '</textarea></label>' +
                        '<label class="cc16-gl-f cc16-gl-ex"><span>' + fa('quote-left') + ' ' + esc(S.example) + '</span><textarea ' +
                        'class="cc16-field cc16-gl-auto" rows="2" data-g="' + i + ':example">' + esc(t.example) + '</textarea></label>' +
                        '</article>';
                }).join('') + '<button type="button" class="cc16-gl-add" data-act="addTerm">' + fa('plus') + '<span>' +
                esc(S.addTerm) + '</span></button></div>' +
                '<div class="cc16-pv-actions"><button type="button" class="cc16-btn cc16-btn--secondary" data-act="writeGlossary"' +
                (this.busy ? ' disabled' : '') + '>' + fa('wand-magic-sparkles') + ' ' + esc(S.writeGlossary) + '</button>' +
                (this.glossarycustom ? '<button type="button" class="cc16-btn cc16-btn--ghost" data-act="resetGlossary">' +
                esc(S.resetGlossary) + '</button>' : '') + '<span class="cc16-grow"></span>' +
                '<button type="button" class="cc16-btn cc16-btn--primary" data-act="saveGlossary">' + fa('floppy-disk', 'regular') + ' ' +
                esc(S.save) + '</button></div>' +
                (this.busy ? '<p class="cc16-status" role="status">' + fa('spinner', 'solid fa-spin') + ' ' + esc(this.busy) + '</p>' : '') +
                '<div id="cc16-admin-msg" aria-live="polite"></div></section>';
            return h;
        },

        renderPlayer: function() {
            var S = this.S;
            return '<section class="cc16-card" style="max-width:820px"><header><div class="cc16-grow"><h2>' + esc(S.playerTitle) +
                '</h2><p>' + esc(S.playerHelp) + '</p></div></header>' + this.sw('linear', S.linear, S.linearHelp) +
                this.sw('gatenarration', S.gatenarration, S.gatenarrationHelp) + this.sw('celebrate', S.celebrate, S.celebrateHelp) +
                this.sw('glossary', S.glossary, S.glossaryOnHelp) + this.sw('notes', S.notes, S.notesHelp) +
                '<div class="cc16-row"><button type="button" class="cc16-btn cc16-btn--primary" data-act="saveConfig">' +
                esc(S.saveSettings) + '</button><a class="cc16-btn cc16-btn--secondary" href="' + esc(this.cfgPage.viewUrl) + '">' +
                fa('eye', 'regular') + ' ' + esc(S.viewAsLearner) + '</a></div><div id="cc16-admin-msg" aria-live="polite"></div></section>';
        },

        msg: function(kind, text) {
            // v16.3.41: kept and drawn at the top of every tab, so a result is never lost when the page switches tab.
            this.flash = {kind: kind, text: text};
            var m = this.el.querySelector('#cc16-admin-flash');
            if (m) {
                m.innerHTML = this.flashHtml();
                // The message sits at the top, and the button that caused it is far down the page.
                if (m.scrollIntoView) {
                    m.scrollIntoView({block: 'nearest', behavior: 'smooth'});
                }
            }
        },

        flashHtml: function() {
            var f = this.flash;
            if (!f) {
                return '';
            }
            return '<div class="cc16-alert cc16-alert--' + f.kind + '" style="margin-bottom:12px">' +
                fa(f.kind === 'success' ? 'circle-check' : 'circle-exclamation') + '<div>' + esc(f.text) + '</div></div>';
        },

        flowHtml: function() {
            var S = this.S;
            if (!this.cfgPage.flow || this.flowDismissed || this.questions.length) {
                return '';
            }
            return '<div class="cc16-alert cc16-alert--info" style="margin-bottom:12px">' + fa('circle-info') +
                '<div><b>' + esc(S.flowTitle) + '</b><br>' + esc(S.flowText) + ' <a href="' + esc(this.cfgPage.viewUrl) + '">' +
                esc(S.flowSkip) + '</a></div></div>';
        },

        saveConfig: function(silent) {
            var self = this;
            return call('extras_teacher_save', {cmid: this.cmid, config: JSON.stringify(this.cfg)}).then(function(r) {
                self.cfg = JSON.parse(r.json).config || self.cfg;
                if (!silent) {
                    self.msg('success', self.S.saved);
                }
                return null;
            }).catch(Notification.exception);
        },

        saveQuestions: function(list, replaceall) {
            var self = this;
            return call('extras_teacher_save', {cmid: this.cmid, questions: JSON.stringify(list.map(function(q) {
                return {id: q.id || 0, topicid: q.topicid || '', pc: q.pc || '', approved: q.approved ? 1 : 0,
                    override: q.override ? 1 : 0, question: q.question};
            })), replaceall: !!replaceall}).then(function() {
                return self.load();
            });
        },

        /** Ask the AI for one topic's questions through the plugin's own proxy (credits or Bring your own AI). */
        writeFor: function(topic, slots) {
            var perPc = this.cfg.per !== 'topic';
            var counts = {};
            slots.forEach(function(s) {
                counts[s.code] = (counts[s.code] || 0) + 1;
            });
            var types = [];
            slots.forEach(function(s) {
                if (s.type && types.indexOf(s.type) < 0) {
                    types.push(s.type);
                }
            });
            var user = 'Write exactly ' + slots.length + ' questions in ' + this.language + ' for the topic "' +
                (topic ? topic.title : this.title) + '".\n\n' + (perPc ? 'Questions needed per performance criterion:\n' +
                Object.keys(counts).map(function(c) {
                    var s = slots.filter(function(x) {
                        return x.code === c;
                    })[0];
                    return '- ' + c + ' (' + s.text + '): ' + counts[c];
                }).join('\n') : 'Cover the whole topic evenly.') + '\n\nUse these question types, in roughly this order, ' +
                'one question each: ' + slots.map(function(s) {
                    return s.type;
                }).join(', ') + '.\n\nThe JSON for each type:\n' + types.map(function(t) {
                    return t + ': ' + SPEC[t];
                }).join('\n') + '\n\n<content>\n' + ((topic && topic.text) || this.topics.map(function(t) {
                    return t.text;
                }).join('\n')) + '\n</content>';
            return this.ask(user, topic ? topic.title : '', slots.length, topic ? topic.id : '').then(function(data) {
                return (data.questions || []).map(function(q) {
                    var codes = (q.mapping || []).map(function(c) {
                        return String(c).replace(/^PC\s*/i, '');
                    });
                    return {id: 0, topicid: topic ? topic.id : '', pc: codes.join(','), approved: 0, question: q};
                });
            });
        },

        /**
         * 16.4.0: one extra pass for rows that came back short. The writer can return fewer questions than asked,
         * and the server drops any it cannot repair, so a plan of 25 used to save 21 with nothing said
         * (25 Dec 2026). Each short row is asked for exactly what it is missing, once; anything still
         * missing after that is reported rather than retried forever.
         *
         * @param {Array} slots The plan that was asked for.
         * @returns {Promise}
         */
        topUp: function(slots) {
            var self = this;
            var perPc = this.cfg.per !== 'topic' && this.criteria.some(function(c) {
                return c.kind === 'pc';
            });
            var have = {};
            this.questions.forEach(function(q) {
                if (perPc) {
                    String(q.pc || '').split(',').filter(Boolean).forEach(function(c) {
                        have[c] = (have[c] || 0) + 1;
                    });
                } else {
                    var k = 'T:' + (q.topicid || '');
                    have[k] = (have[k] || 0) + 1;
                }
            });
            var missing = [];
            var seen = {};
            slots.forEach(function(s) {
                var k = perPc ? s.code : s.key;
                seen[k] = (seen[k] || 0) + 1;
                if (seen[k] > (have[k] || 0)) {
                    missing.push(s);
                }
            });
            if (!missing.length) {
                return Promise.resolve(null);
            }
            var byTopic = {};
            missing.forEach(function(s) {
                (byTopic[s.topicid || ''] = byTopic[s.topicid || ''] || []).push(s);
            });
            var extra = [];
            var keys = Object.keys(byTopic);
            var i = 0;
            var next = function() {
                if (i >= keys.length) {
                    return extra.length ? self.saveQuestions(self.questions.concat(extra), true) : Promise.resolve(null);
                }
                var tk = keys[i++];
                var topic = self.topics[self.topicIndex(tk)] || null;
                return self.writeFor(topic, byTopic[tk].slice(0, 10)).then(function(qs) {
                    extra = extra.concat(qs);
                    return next();
                }).catch(function(e) {
                    self.genErrors.push(String(e.message || e));
                    return next();
                });
            };
            return next();
        },

        /** Send one prompt to the question writer and return its parsed JSON. */
        ask: function(user, label, qcount, topicid) {
            var S = this.S;
            var fd = new FormData();
            fd.append('action', 'generate_slide');
            fd.append('sesskey', Config.sesskey);
            fd.append('cmid', this.cmid);
            fd.append('slidetype', 'cc_extras_questions');
            // The server works out the credits from this count: 3 free per topic, then 2 each.
            fd.append('qcount', String(qcount || 0));
            // The service prices questions per topic and refuses a batch with no topic key.
            fd.append('subtopickey', 'kc_' + String(topicid || 'all').replace(/[^A-Za-z0-9_-]/g, '_'));
            fd.append('route', 'general');
            fd.append('language', this.language || 'en-AU');
            fd.append('systemprompt', SYSTEM);
            fd.append('userprompt', user);
            return fetch(this.cfgPage.ajaxUrl, {method: 'POST', body: fd, credentials: 'same-origin'}).then(function(res) {
                return CcState.readJson(res, 'knowledge check questions');
            }).then(function(out) {
                if (!out || !out.success) {
                    throw new Error((out && out.error) || S.genFailed.replace('{$a}', label));
                }
                var txt = String(out.content || '').replace(/^```(json)?/i, '').replace(/```\s*$/, '').trim();
                return JSON.parse(txt.slice(txt.indexOf('{'), txt.lastIndexOf('}') + 1));
            });
        },

        /**
         * One rewrite for each question that failed a quality gate. A question that still fails stays
         * "Needs your review" for the teacher; nothing is retried again.
         */
        fixFlagged: function() {
            var self = this;
            var todo = this.questions.filter(function(q) {
                return !q.approved && self.blocked(q) && !q.issues.some(function(i) {
                    return i.code === 'needspicture';
                });
            });
            var i = 0;
            var next = function() {
                if (i >= todo.length) {
                    return Promise.resolve(null);
                }
                var q = todo[i++];
                var user = 'Rewrite this knowledge check question so it passes these checks. Keep the same type, topic and ' +
                    'meaning. Fix every problem. Write exactly one question.\n\nProblems:\n' + q.issues.filter(function(x) {
                    return x.level === 'block';
                }).map(function(x) {
                    return '- ' + (self.S['issue_' + x.code] || x.code);
                }).join('\n') + '\n\nQuestion:\n' + JSON.stringify(q.question) + '\n\nThe JSON for the type:\n' +
                    q.question.type + ': ' + SPEC[q.question.type];
                return self.ask(user, '', 0, q.topicid).then(function(data) {
                    var nq = (data.questions || [])[0];
                    if (nq && nq.type === q.question.type) {
                        nq.mapping = nq.mapping || q.question.mapping;
                        q.question = nq;
                    }
                    return next();
                }).catch(function() {
                    return next();
                });
            };
            return next();
        },

        /**
         * The rows of a plan that the existing questions do not already cover (16.4.36).
         *
         * @param {Array} slots The full plan.
         * @returns {Array} The slots still missing a question.
         */
        missingSlots: function(slots) {
            var perPc = this.cfg.per !== 'topic' && this.criteria.some(function(c) {
                return c.kind === 'pc';
            });
            var have = {};
            this.questions.forEach(function(q) {
                if (perPc) {
                    String(q.pc || '').split(',').filter(Boolean).forEach(function(c) {
                        have[c] = (have[c] || 0) + 1;
                    });
                } else {
                    var k = 'T:' + (q.topicid || '');
                    have[k] = (have[k] || 0) + 1;
                }
            });
            var seen = {};
            return slots.filter(function(s) {
                var k = perPc ? s.code : s.key;
                seen[k] = (seen[k] || 0) + 1;
                return seen[k] > (have[k] || 0);
            });
        },

        /**
         * 16.4.36: when questions already exist, ask with three plain choices: add only the questions
         * the new counts still need, replace every question, or cancel (which changes nothing).
         */
        askReplaceOrFill: function() {
            var self = this;
            var S = this.S;
            var have = this.questions.length;
            var need = this.missingSlots(this.plan()).length;
            var old = document.querySelector('.cc16-ask');
            if (old) {
                old.remove();
            }
            var body = need ? S.askFillBody.replace('{$a->have}', have).replace('{$a->need}', need) :
                S.askFullBody.replace('{$a}', have);
            var wrap = document.createElement('div');
            wrap.className = 'cc16-ask';
            wrap.innerHTML = '<div class="cc16-ask-box" role="dialog" aria-modal="true" aria-labelledby="cc16-ask-h">' +
                '<h2 id="cc16-ask-h">' + esc(S.askTitle.replace('{$a}', have)) + '</h2><p>' + esc(body) + '</p>' +
                '<div class="cc16-ask-foot">' +
                '<button type="button" class="cc16-btn cc16-btn--ghost" data-ask="cancel">' + esc(S.cancel) + '</button>' +
                '<button type="button" class="cc16-btn cc16-btn--secondary" data-ask="replace">' +
                esc(S.askReplace.replace('{$a}', have)) + '</button>' +
                (need ? '<button type="button" class="cc16-btn cc16-btn--primary" data-ask="fill">' +
                    esc(need === 1 ? S.askFillOne : S.askFill.replace('{$a}', need)) + '</button>' : '') +
                '</div></div>';
            var close = function() {
                document.removeEventListener('keydown', onKey);
                wrap.remove();
            };
            var onKey = function(e) {
                if (e.key === 'Escape') {
                    close();
                }
            };
            wrap.addEventListener('click', function(e) {
                var b = e.target.closest('[data-ask]');
                if (!b && e.target !== wrap) {
                    return;
                }
                var a = b ? b.getAttribute('data-ask') : 'cancel';
                close();
                if (a === 'replace') {
                    self.generate('replace');
                } else if (a === 'fill') {
                    self.generate('fill');
                }
            });
            document.addEventListener('keydown', onKey);
            document.body.appendChild(wrap);
            var first = wrap.querySelector('[data-ask="fill"]') || wrap.querySelector('[data-ask="cancel"]');
            first.focus();
        },

        generate: function(mode) {
            var self = this;
            var S = this.S;
            var slots = this.plan();
            if (mode === 'fill') {
                slots = this.missingSlots(slots);
            }
            var byTopic = {};
            slots.forEach(function(s) {
                (byTopic[s.topicid || ''] = byTopic[s.topicid || ''] || []).push(s);
            });
            // 16.4.0: one request per batch of at most BATCH questions, not one per topic. With up to 20 per
            // criterion a topic can need 100+ questions, past the 60-per-request cap in ajax.php and past
            // what the model reliably writes in one answer. Every batch keeps the topic's own key, so the
            // service still gives that topic exactly 3 free questions in total (it counts across requests).
            var BATCH = 10;
            var jobs = [];
            Object.keys(byTopic).forEach(function(tk) {
                var list = byTopic[tk];
                var parts = Math.ceil(list.length / BATCH);
                for (var p = 0; p < parts; p++) {
                    jobs.push({topic: tk, slots: list.slice(p * BATCH, (p + 1) * BATCH), part: p + 1, parts: parts});
                }
            });
            var keys = jobs;
            var made = [];
            var i = 0;
            var step = function() {
                if (i >= keys.length) {
                    var keep = mode === 'add' || mode === 'fill' ? self.questions : [];
                    return self.saveQuestions(keep.concat(made), true).then(function() {
                        return self.topUp(mode === 'fill' ? self.plan() : slots);
                    }).then(function() {
                        return self.fixFlagged();
                    }).then(function() {
                        return self.saveQuestions(self.questions, true);
                    }).then(function() {
                        self.busy = '';
                        var failed = self.genErrors && self.genErrors.length;
                        self.tab = made.length ? 'questions' : 'checks';
                        self.render();
                        if (made.length) {
                            self.msg('success', S.genDone.replace('{$a}', made.length));
                        } else {
                            self.msg('danger', S.error.replace('{$a}', failed ? self.genErrors[0] : S.genNone));
                        }
                        return null;
                    });
                }
                var job = keys[i++];
                var topic = self.topics[self.topicIndex(job.topic)] || null;
                var label = topic ? topic.title : S.final;
                if (job.parts > 1) {
                    label += ' (' + job.part + '/' + job.parts + ')';
                }
                self.busy = S.generating.replace('{$a}', label);
                self.render();
                return self.writeFor(topic, job.slots).then(function(qs) {
                    made = made.concat(qs);
                    return step();
                }).catch(function(e) {
                    self.genErrors.push(String(e.message || e));
                    self.msg('danger', S.error.replace('{$a}', e.message || e));
                    return step();
                });
            };
            this.genErrors = [];
            this.saveConfig(true).then(step).catch(function(e) {
                self.busy = '';
                self.render();
                Notification.exception(e);
            });
        },

        writeGlossary: function() {
            var self = this;
            var S = this.S;
            this.busy = S.writeGlossary;
            this.render();
            var fd = new FormData();
            fd.append('action', 'generate_slide');
            fd.append('sesskey', Config.sesskey);
            fd.append('cmid', this.cmid);
            fd.append('slidetype', 'cc_extras_glossary');
            fd.append('route', 'general');
            fd.append('language', this.language || 'en-AU');
            fd.append('systemprompt', 'You write clear glossaries for workplace training. Pick the 15 to 40 terms a new ' +
                'learner most needs from the content: jargon, acronyms, legal and technical words. Define each in one or two ' +
                'plain sentences using only what the content says, and give a short workplace example. Write in the language ' +
                'given; for Australian English (en-AU, the default) use Australian spelling (organise, minimise, authorised, ' +
                'colour). Return ONLY JSON: ' +
                '{"terms":[{"term":"...","expansion":"full form for an acronym, else empty","definition":"...","example":"..."}]}');
            fd.append('userprompt', 'Language: ' + this.language + '\n\n<content>\n' + this.topics.map(function(t) {
                return t.text;
            }).join('\n').slice(0, 30000) + '\n</content>');
            fetch(this.cfgPage.ajaxUrl, {method: 'POST', body: fd, credentials: 'same-origin'}).then(function(r) {
                return CcState.readJson(r, 'glossary terms');
            }).then(function(out) {
                if (!out || !out.success) {
                    throw new Error((out && out.error) || 'failed');
                }
                var txt = String(out.content || '');
                var data = JSON.parse(txt.slice(txt.indexOf('{'), txt.lastIndexOf('}') + 1));
                var have = {};
                self.glossary.forEach(function(t) {
                    have[t.term.toLowerCase()] = true;
                });
                (data.terms || []).forEach(function(t) {
                    if (t && t.term && !have[String(t.term).toLowerCase()]) {
                        self.glossary.push({term: t.term, expansion: t.expansion || '', definition: t.definition || '',
                            example: t.example || ''});
                    }
                });
                self.busy = '';
                self.dirtyGlossary = true;
                self.render();
                self.msg('success', S.nTerms.replace('{$a}', self.glossary.length));
                return null;
            }).catch(function(e) {
                self.busy = '';
                self.render();
                self.msg('danger', S.error.replace('{$a}', e.message || e));
            });
        },

        onInput: function(e, committed) {
            var t = e.target;
            if (t.hasAttribute('data-attempts')) {
                this.cfg.attempts = +t.value;
                t.previousElementSibling.textContent = t.value;
                return;
            }
            if (t.hasAttribute('data-pass')) {
                this.cfg.passmark = +t.value;
                t.previousElementSibling.textContent = t.value + '%';
                if (committed) {
                    this.render();
                }
            } else if (t.hasAttribute('data-g')) {
                var p = t.getAttribute('data-g').split(':');
                this.glossary[+p[0]][p[1]] = t.value;
                this.dirtyGlossary = true;
                if (t.tagName === 'TEXTAREA') {
                    autosize(t);
                }
            } else if (t.hasAttribute('data-qf')) {
                var f = t.getAttribute('data-qf').split(':');
                this.questions[+f[0]].question[f[1]] = t.value;
            } else if (t.hasAttribute('data-qjson') && committed) {
                try {
                    this.questions[+t.getAttribute('data-qjson')].question = JSON.parse(t.value);
                    t.style.borderColor = '';
                } catch (err) {
                    t.style.borderColor = 'var(--cc16-red)';
                }
            }
        },

        onClick: function(e) {
            var self = this;
            var b = e.target.closest('button, [data-toggle]');
            if (!b || !this.el.contains(b)) {
                return;
            }
            var S = this.S;
            var d = function(k) {
                return b.getAttribute('data-' + k);
            };
            if (d('tab')) {
                this.tab = d('tab');
                this.render();
            } else if (d('qt')) {
                var i = this.cfg.types.indexOf(d('qt'));
                if (i > -1) {
                    this.cfg.types.splice(i, 1);
                } else {
                    this.cfg.types.push(d('qt'));
                }
                this.rerender(b);
            } else if (d('quick')) {
                var all = this.cfgPage.types.map(function(t) {
                    return t.id;
                });
                var m = {rec: this.cfgPage.recommended, all: all, none: [],
                    choice: all.filter(function(t) {
                        return FAMILY[t] === 'Choice';
                    }), inter: all.filter(function(t) {
                        return FAMILY[t] === 'Interactive' || FAMILY[t] === 'Workplace';
                    })}[d('quick')];
                this.cfg.types = m.slice();
                this.render();
            } else if (d('per')) {
                this.cfg.per = d('per');
                this.render();
            } else if (d('place')) {
                this.cfg.place = d('place');
                this.render();
            } else if (d('inc') || d('dec')) {
                var key = d('inc') || d('dec');
                var step = d('inc') ? 1 : -1;
                var max = this.maxper || 20;
                if (key === 'all') {
                    // The row setter moves every row to one shared value, then remembers it as the default.
                    var v = Math.max(0, Math.min(max, (+this.cfg.defaultcount || 0) + step));
                    var c3 = this.cfg.counts = this.cfg.counts || {};
                    this.rows().forEach(function(r) {
                        c3[r.key] = v;
                    });
                    this.cfg.defaultcount = v;
                    this.render();
                } else {
                    var counts = this.cfg.counts || (this.cfg.counts = {});
                    counts[key] = Math.max(0, Math.min(max, this.count(key) + step));
                    this.rerender(b);
                }
            } else if (d('sw')) {
                this.cfg[d('sw')] = !this.cfg[d('sw')];
                this.rerender(b);
            } else if (d('toggle') !== null) {
                this.open[d('toggle')] = !this.open[d('toggle')];
                this.render();
            } else if (d('approve') !== null) {
                var q = this.questions[+d('approve')];
                if (!q.approved && this.blocked(q)) {
                    Notification.confirm(S.needsReview, S.approveAnywayHelp, S.approveAnyway, S.cancel, function() {
                        q.approved = 1;
                        q.override = true;
                        self.saveQuestions(self.questions, true);
                    });
                    return;
                }
                q.approved = q.approved ? 0 : 1;
                this.saveQuestions(this.questions, true);
            } else if (d('saveq') !== null) {
                this.saveQuestions(this.questions, true).then(function() {
                    self.msg('success', S.saved);
                    return null;
                }).catch(Notification.exception);
            } else if (d('delete') !== null) {
                this.questions.splice(+d('delete'), 1);
                this.open = {};
                this.saveQuestions(this.questions, true);
            } else if (d('gdel') !== null) {
                this.glossary.splice(+d('gdel'), 1);
                this.dirtyGlossary = true;
                this.render();
            } else if (d('act')) {
                switch (d('act')) {
                    case 'saveConfig':
                        this.saveConfig();
                        break;
                    case 'generate':
                        if (this.questions.length) {
                            // 16.4.36: Moodle's confirm() shows its second button as "Cancel" on current
                            // versions but still runs its callback, so Cancel used to ADD a full new set of
                            // questions (and spend credits). Three real choices, and Cancel does nothing.
                            this.askReplaceOrFill();
                        } else {
                            this.generate('replace');
                        }
                        break;
                    case 'approveAll':
                        var skipped = 0;
                        this.questions.forEach(function(x) {
                            if (self.blocked(x) && !x.approved) {
                                skipped++;
                                return;
                            }
                            x.approved = 1;
                        });
                        this.saveQuestions(this.questions, true).then(function() {
                            if (skipped) {
                                self.msg('warning', S.flaggedSkipped.replace('{$a}', skipped));
                            }
                            return null;
                        });
                        break;
                    case 'addTerm':
                        this.glossary.push({term: '', expansion: '', definition: '', example: ''});
                        this.render();
                        var inputs = this.el.querySelectorAll('[data-g$=":term"]');
                        if (inputs.length) {
                            inputs[inputs.length - 1].focus();
                        }
                        break;
                    case 'writeGlossary':
                        this.writeGlossary();
                        break;
                    case 'resetGlossary':
                        call('extras_teacher_save', {cmid: this.cmid, glossary: '[]'}).then(function() {
                            return self.load();
                        }).catch(Notification.exception);
                        break;
                    case 'saveGlossary':
                        call('extras_teacher_save', {cmid: this.cmid, glossary: JSON.stringify(this.glossary.filter(function(t) {
                            return t.term && t.definition;
                        }))}).then(function() {
                            self.dirtyGlossary = false;
                            return self.load();
                        }).then(function() {
                            self.msg('success', S.saved);
                            return null;
                        }).catch(Notification.exception);
                        break;
                }
            }
        },

        /** Redraw and put focus back on the control the teacher used. */
        rerender: function(b) {
            var attrs = ['data-qt', 'data-inc', 'data-dec', 'data-sw'];
            var sel = null;
            attrs.forEach(function(a) {
                if (b.hasAttribute(a)) {
                    sel = '[' + a + '="' + b.getAttribute(a) + '"]';
                }
            });
            this.render();
            if (sel) {
                var f = this.el.querySelector(sel);
                if (f) {
                    f.focus({preventScroll: true});
                }
            }
        }
    };

    return {
        init: function(cmid) {
            return new App(cmid);
        }
    };
});
