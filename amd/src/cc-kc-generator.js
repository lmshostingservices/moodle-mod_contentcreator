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
 * The knowledge-check question writer: the AI prompt/spec for all 20 types, and the plan/write/
 * save pipeline that turns a teacher's settings (types, counts, placement) into real questions
 * mapped to the course's own criteria.
 *
 * v16.3.57 FIX-CC-ACTIVITIES-FLOW: this used to live only inside cc-checks-admin.js, so the
 * questions could only ever be written from that page, after a teacher opened it by hand. Pulled
 * out here, unchanged in behaviour, so builder.js can run the exact same pipeline itself right
 * after a successful generation - the settings are decided before Generate, the questions are
 * written as part of the one run, and checks.php goes back to being review/approve-only.
 *
 * @module     mod_contentcreator/cc-kc-generator
 * @copyright  2026 LMS-Labs
 * @license    http://www.gnu.org/copyleft/gpl.html GNU GPL v3 or later
 */
define(['core/ajax', 'mod_contentcreator/cc-state'], function(Ajax, CcState) {
    'use strict';

    var call = function(method, args) {
        return Ajax.call([{methodname: 'mod_contentcreator_' + method, args: args}])[0];
    };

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
        '- Write in the language given. For Australian English (en-AU, the default), use Australian spelling: organise, ' +
        'minimise, authorised, colour, centre, licence (noun).\n' +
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

    /**
     * The credit cost of a planned set of slots: 3 free per topic, 2 credits each one after
     * that - the server's own rule (see ask()'s comment below), mirrored here so builder.js can
     * quote the SAME number before Generate (bible point 213) that cc-checks-admin.js already
     * quotes after it, rather than inventing a second formula that can drift from this one.
     *
     * @param {Array} slots From plan().
     * @return {Object} {n, credits} - n is the billable (non-free) slot count.
     */
    var extras = function(slots) {
        var per = {};
        slots.forEach(function(s) {
            per[s.topicid || ''] = (per[s.topicid || ''] || 0) + 1;
        });
        var n = 0;
        Object.keys(per).forEach(function(k) {
            n += Math.max(0, per[k] - 3);
        });
        return {n: n, credits: n * 2};
    };

    /** Rows in the counts table: criteria per topic, or topics. Mirrors store::criteria()/topics(). */
    var rows = function(cfg, criteria, topics) {
        var topicIndex = function(id) {
            for (var i = 0; i < topics.length; i++) {
                if (String(topics[i].id) === String(id)) {
                    return i;
                }
            }
            return 999;
        };
        if (cfg.per === 'topic' || !criteria.some(function(c) {
            return c.kind === 'pc';
        })) {
            return topics.map(function(t, i) {
                return {key: 'T:' + t.id, code: String(i + 1), text: t.title, topicid: t.id};
            });
        }
        return criteria.map(function(c) {
            return {key: c.code, code: c.code, text: c.text, topicid: c.topicid};
        }).sort(function(a, b) {
            return topicIndex(a.topicid) - topicIndex(b.topicid) || a.code.localeCompare(b.code, undefined, {numeric: true});
        });
    };

    /** Every planned question slot: which criterion or topic, and which type. */
    var plan = function(cfg, criteria, topics) {
        var r = rows(cfg, criteria, topics);
        var types = (cfg.types || []).slice();
        var count = function(key) {
            var c = cfg.counts || {};
            return c[key] !== undefined ? c[key] : cfg.defaultcount;
        };
        var slots = [];
        r.forEach(function(row) {
            for (var k = 0; k < count(row.key); k++) {
                slots.push({key: row.key, code: row.code, text: row.text, topicid: row.topicid});
            }
        });
        slots.forEach(function(s, i) {
            s.type = types.length ? types[i % types.length] : null;
        });
        return slots;
    };

    /**
     * Send one prompt to the question writer and return its parsed JSON.
     *
     * @param {Object} o {ajaxUrl, sesskey, cmid, language, qcount, topicid, user} (user = the user prompt)
     * @return {Promise}
     */
    var ask = function(o) {
        var fd = new FormData();
        fd.append('action', 'generate_slide');
        fd.append('sesskey', o.sesskey);
        fd.append('cmid', o.cmid);
        fd.append('slidetype', 'cc_extras_questions');
        // The server works out the credits from this count: 3 free per topic, then 2 each.
        fd.append('qcount', String(o.qcount || 0));
        // The service prices questions per topic and refuses a batch with no topic key.
        fd.append('subtopickey', 'kc_' + String(o.topicid || 'all').replace(/[^A-Za-z0-9_-]/g, '_'));
        fd.append('route', 'general');
        fd.append('language', o.language || 'en-AU');
        fd.append('systemprompt', SYSTEM);
        fd.append('userprompt', o.user);
        return fetch(o.ajaxUrl, {method: 'POST', body: fd, credentials: 'same-origin'}).then(function(res) {
            return CcState.readJson(res, 'knowledge check questions');
        }).then(function(out) {
            if (!out || !out.success) {
                throw new Error((out && out.error) || ('Could not write the knowledge check for ' + (o.label || 'this topic')));
            }
            var txt = String(out.content || '').replace(/^```(json)?/i, '').replace(/```\s*$/, '').trim();
            return JSON.parse(txt.slice(txt.indexOf('{'), txt.lastIndexOf('}') + 1));
        });
    };

    /** Ask the AI for one topic's questions through the plugin's own proxy (credits or Bring your own AI). */
    var writeFor = function(o) {
        var cfg = o.cfg;
        var topic = o.topic;
        var slots = o.slots;
        var allTopicsText = o.allTopicsText || '';
        var perPc = cfg.per !== 'topic';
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
        var user = 'Write exactly ' + slots.length + ' questions in ' + o.language + ' for the topic "' +
            (topic ? topic.title : o.title) + '".\n\n' + (perPc ? 'Questions needed per performance criterion:\n' +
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
            }).join('\n') + '\n\n<content>\n' + ((topic && topic.text) || allTopicsText) + '\n</content>';
        return ask({
            ajaxUrl: o.ajaxUrl, sesskey: o.sesskey, cmid: o.cmid, language: o.language,
            qcount: slots.length, topicid: topic ? topic.id : '', label: topic ? topic.title : '', user: user
        }).then(function(data) {
            return (data.questions || []).map(function(q) {
                var codes = (q.mapping || []).map(function(c) {
                    return String(c).replace(/^PC\s*/i, '');
                });
                return {id: 0, topicid: topic ? topic.id : '', pc: codes.join(','), approved: 0, question: q};
            });
        });
    };

    /** One rewrite for each question that still fails a quality gate after it was saved. */
    var rewriteFlagged = function(o) {
        var questions = o.questions;
        var todo = questions.filter(function(q) {
            return !q.approved && (q.issues || []).some(function(i) {
                return i.level === 'block';
            }) && !(q.issues || []).some(function(i) {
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
                return '- ' + x.code;
            }).join('\n') + '\n\nQuestion:\n' + JSON.stringify(q.question) + '\n\nThe JSON for the type:\n' +
                q.question.type + ': ' + SPEC[q.question.type];
            return ask({
                ajaxUrl: o.ajaxUrl, sesskey: o.sesskey, cmid: o.cmid, language: o.language,
                qcount: 0, topicid: q.topicid, user: user
            }).then(function(data) {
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
    };

    /**
     * The full pipeline: plan every question slot from the teacher's saved settings, write each
     * topic's questions, save them, then rewrite anything that failed a quality gate and save
     * again. Mirrors cc-checks-admin.js's manual "Generate" button exactly, just reusable.
     *
     * @param {Object} o {cmid, ajaxUrl, sesskey, cfg, criteria, topics, language, onProgress}
     *   onProgress(topicTitle, index, total) is called before each topic is written.
     * @return {Promise} Resolves with {made: n, errors: [...]} - never rejects: a topic that
     *   fails to write is skipped and recorded in errors, so one bad topic never blocks the rest.
     */
    var generateAll = function(o) {
        var slots = plan(o.cfg, o.criteria, o.topics);
        if (!slots.length) {
            return Promise.resolve({made: 0, errors: []});
        }
        var allTopicsText = o.topics.map(function(t) {
            return t.text;
        }).join('\n');
        var byTopic = {};
        slots.forEach(function(s) {
            (byTopic[s.topicid || ''] = byTopic[s.topicid || ''] || []).push(s);
        });
        // 16.4.0: batches of at most BATCH questions per request (same reason and same rule as
        // cc-checks-admin.js generate(): the 60-per-request cap, and the topic key kept on every batch
        // so the service still gives each topic exactly 3 free questions across all its requests).
        var BATCH = 10;
        var keys = [];
        Object.keys(byTopic).forEach(function(tk) {
            var list = byTopic[tk];
            for (var p = 0; p < list.length; p += BATCH) {
                keys.push({topic: tk, slots: list.slice(p, p + BATCH)});
            }
        });
        var made = [];
        var errors = [];
        var topicByKey = function(key) {
            for (var i = 0; i < o.topics.length; i++) {
                if (String(o.topics[i].id) === String(key)) {
                    return o.topics[i];
                }
            }
            return null;
        };
        var i = 0;
        var step = function() {
            if (i >= keys.length) {
                return call('extras_teacher_save', {cmid: o.cmid, questions: JSON.stringify(made.map(function(q) {
                    return {id: 0, topicid: q.topicid || '', pc: q.pc || '', approved: 0, override: 0, question: q.question};
                })), replaceall: false}).then(function() {
                    return call('extras_teacher_get', {cmid: o.cmid});
                }).then(function(r) {
                    // 16.4.0: one top-up pass for rows that came back short (see cc-checks-admin.js topUp()).
                    var d0 = JSON.parse(r.json);
                    var perPc = o.cfg.per !== 'topic' && (o.criteria || []).some(function(c) {
                        return c.kind === 'pc';
                    });
                    var have = {};
                    d0.questions.forEach(function(q) {
                        if (perPc) {
                            String(q.pc || '').split(',').filter(Boolean).forEach(function(c) {
                                have[c] = (have[c] || 0) + 1;
                            });
                        } else {
                            have['T:' + (q.topicid || '')] = (have['T:' + (q.topicid || '')] || 0) + 1;
                        }
                    });
                    var seen = {};
                    var missing = slots.filter(function(s) {
                        var k = perPc ? s.code : s.key;
                        seen[k] = (seen[k] || 0) + 1;
                        return seen[k] > (have[k] || 0);
                    });
                    if (!missing.length) {
                        return r;
                    }
                    var byT = {};
                    missing.forEach(function(s) {
                        (byT[s.topicid || ''] = byT[s.topicid || ''] || []).push(s);
                    });
                    var extra = [];
                    return Object.keys(byT).reduce(function(chain, tk) {
                        return chain.then(function() {
                            return writeFor({
                                cfg: o.cfg, topic: topicByKey(tk), slots: byT[tk].slice(0, BATCH), allTopicsText: allTopicsText,
                                ajaxUrl: o.ajaxUrl, sesskey: o.sesskey, cmid: o.cmid, language: o.language
                            }).then(function(qs) {
                                extra = extra.concat(qs);
                            }).catch(function(e) {
                                errors.push(String(e && e.message || e));
                            });
                        });
                    }, Promise.resolve()).then(function() {
                        if (!extra.length) {
                            return r;
                        }
                        made = made.concat(extra);
                        return call('extras_teacher_save', {cmid: o.cmid, questions: JSON.stringify(extra.map(function(q) {
                            return {id: 0, topicid: q.topicid || '', pc: q.pc || '', approved: 0, override: 0, question: q.question};
                        })), replaceall: false}).then(function() {
                            return call('extras_teacher_get', {cmid: o.cmid});
                        });
                    });
                }).then(function(r) {
                    var d = JSON.parse(r.json);
                    return rewriteFlagged({
                        questions: d.questions, ajaxUrl: o.ajaxUrl, sesskey: o.sesskey, cmid: o.cmid, language: o.language
                    }).then(function() {
                        return call('extras_teacher_save', {cmid: o.cmid, questions: JSON.stringify(d.questions.map(function(q) {
                            return {id: q.id || 0, topicid: q.topicid || '', pc: q.pc || '', approved: q.approved ? 1 : 0,
                                override: q.override ? 1 : 0, question: q.question};
                        })), replaceall: true});
                    });
                }).then(function() {
                    return {made: made.length, errors: errors};
                }).catch(function(e) {
                    errors.push(String(e && e.message || e));
                    return {made: made.length, errors: errors};
                });
            }
            var job = keys[i++];
            var topic = topicByKey(job.topic);
            if (o.onProgress) {
                o.onProgress(topic ? topic.title : '', i, keys.length);
            }
            return writeFor({
                cfg: o.cfg, topic: topic, slots: job.slots, allTopicsText: allTopicsText,
                ajaxUrl: o.ajaxUrl, sesskey: o.sesskey, cmid: o.cmid, language: o.language
            }).then(function(qs) {
                made = made.concat(qs);
                return step();
            }).catch(function(e) {
                errors.push(String(e && e.message || e));
                return step();
            });
        };
        return step();
    };

    return {
        SPEC: SPEC,
        SYSTEM: SYSTEM,
        rows: rows,
        plan: plan,
        extras: extras,
        ask: ask,
        writeFor: writeFor,
        rewriteFlagged: rewriteFlagged,
        generateAll: generateAll
    };
});
