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
 * Knowledge check question renderers: the 20 question types shared with scormquiz.app.
 *
 * A renderer draws a question WITHOUT its answer key (the server strips it), collects the
 * learner's answer, and after the server has marked it, shows what was right using the key the
 * server sends back. Nothing here decides a score.
 *
 * @module     mod_contentcreator/cc-questions
 * @copyright  2026 LMS-Labs
 * @license    http://www.gnu.org/copyleft/gpl.html GNU GPL v3 or later
 */
define(['mod_contentcreator/cc-dnd', 'mod_contentcreator/cc-sfx'], function(DnD, Sfx) {
    'use strict';

    var esc = function(t) {
        return String(t === null || t === undefined ? '' : t).replace(/[&<>"']/g, function(c) {
            return {'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'}[c];
        });
    };

    /** Font Awesome icon markup. */
    var fa = function(name, extra) {
        return '<i class="fa-solid fa-' + name + (extra ? ' ' + extra : '') + '" aria-hidden="true"></i>';
    };

    var TYPE_ICON = {
        single: 'circle-dot', multiple: 'square-check', 'image_cards': 'table-cells-large', 'true_false': 'toggle-on',
        'multi_true_false': 'list-check', 'odd_one_out': 'shapes', matching: 'right-left', 'category_sort': 'layer-group',
        ordering: 'arrow-down-1-9', swipe: 'hand-pointer', 'flip_cards': 'clone', 'fill_gap': 'i-cursor', 'drag_words': 'arrows-up-down-left-right',
        'select_words': 'highlighter', 'dropdown_gaps': 'square-caret-down', hotspot: 'crosshairs', 'label_diagram': 'tags',
        slider: 'sliders', 'risk_matrix': 'table-cells', scenario: 'code-branch', 'spot_mistake': 'magnifying-glass'
    };

    /**
     * Split a gap passage into text and gap numbers.
     *
     * @param {String} passage
     * @return {Array} Strings and numbers (gap index, 0-based).
     */
    var splitGaps = function(passage) {
        var out = [];
        var re = /\[\[(\d+)\]\]/g;
        var last = 0;
        var m;
        var n = 0;
        while ((m = re.exec(passage))) {
            out.push(passage.slice(last, m.index));
            out.push(n++);
            last = m.index + m[0].length;
        }
        out.push(passage.slice(last));
        return out;
    };

    /**
     * Render one question.
     *
     * @param {Object} q The question as the learner may see it.
     * @param {HTMLElement} root Where to draw it.
     * @param {Object} ctx {S: strings, onChange: function}.
     * @return {Object} {ok, response, mark, lock, instruction}
     */
    var render = function(q, root, ctx) {
        var S = ctx.S;
        var changed = function() {
            if (ctx.onChange) {
                ctx.onChange();
            }
        };
        var locked = false;
        var r;

        /* ---------- Choice family ---------- */
        var choice = function(multi, opts, label) {
            var sel = {};
            root.innerHTML = '<div class="cc16-q-opts" role="' + (multi ? 'group' : 'radiogroup') + '" aria-label="' +
                esc(label || S.answers) + '">' + opts.map(function(o, oi) {
                    return '<button type="button" class="cc16-q-opt' + (multi ? ' cc16-q-opt--sq' : '') + '" role="' +
                        (multi ? 'checkbox' : 'radio') + '" aria-checked="false" data-id="' + esc(o.id) + '">' +
                        // v16.0.18: a lettered key (A, B, C...) like the AI Learning Activities and scormquiz players.
                        '<span class="cc16-q-key' + (multi ? ' is-box' : '') + '" aria-hidden="true">' +
                        String.fromCharCode(65 + (oi % 26)) + '</span><span class="cc16-q-mk">' + fa('check') + '</span><span class="cc16-q-txt">' + esc(o.text) +
                        '<span class="cc16-q-outcome" hidden></span></span></button>';
                }).join('') + '</div>';
            var btns = root.querySelectorAll('.cc16-q-opt');
            btns.forEach(function(b) {
                b.addEventListener('click', function() {
                    if (locked) {
                        return;
                    }
                    var id = b.getAttribute('data-id');
                    if (multi) {
                        sel[id] = !sel[id];
                        b.setAttribute('aria-checked', sel[id] ? 'true' : 'false');
                    } else {
                        sel = {};
                        sel[id] = true;
                        btns.forEach(function(x) {
                            x.setAttribute('aria-checked', x === b ? 'true' : 'false');
                        });
                    }
                    changed();
                });
            });
            var ids = function() {
                return Object.keys(sel).filter(function(k) {
                    return sel[k];
                });
            };
            return {
                ok: function() {
                    return ids().length > 0;
                },
                response: function() {
                    return {ids: ids()};
                },
                mark: function(res) {
                    var key = res.reveal || {};
                    btns.forEach(function(b) {
                        var id = b.getAttribute('data-id');
                        var o = (key.options || []).filter(function(x) {
                            return x.id === id;
                        })[0] || {};
                        var right = q.type === 'scenario' ? o.score === 1 : !!o.correct;
                        if (right) {
                            b.classList.add('is-right');
                        } else if (sel[id]) {
                            b.classList.add('is-wrong');
                        }
                        // Scenario shows what happens next; other types show why each right or picked option is so.
                        var why = q.type === 'scenario' ? (sel[id] ? o.outcome : '') : ((right || sel[id]) ? o.reason : '');
                        if (why) {
                            var oc = b.querySelector('.cc16-q-outcome');
                            oc.hidden = false;
                            oc.textContent = why;
                        }
                    });
                    // What the others share (odd one out) and the corrected step (spot the mistake).
                    var note = q.type === 'odd_one_out' ? key.shared : (q.type === 'spot_mistake' ? key.fix : '');
                    if (note) {
                        var n = document.createElement('p');
                        n.className = 'cc16-q-note';
                        n.innerHTML = '<b>' + esc(q.type === 'odd_one_out' ? S.qShared : S.qFix) + '</b> ' + esc(note);
                        root.appendChild(n);
                    }
                }
            };
        };

        switch (q.type) {
            case 'single':
            case 'odd_one_out':
            case 'scenario':
                r = choice(false, q.options);
                r.instruction = q.type === 'odd_one_out' ? S.qOddOneOut : S.qChooseOne;
                break;
            case 'spot_mistake':
                r = choice(false, q.options.map(function(o, i) {
                    return {id: o.id, text: (i + 1) + '. ' + o.text};
                }));
                r.instruction = S.qSpotMistake;
                break;
            case 'multiple':
                r = choice(true, q.options);
                r.instruction = q.selectCount ? S.qSelectN.replace('{$a}', q.selectCount) : S.qSelectAll;
                break;
            case 'image_cards': (function() {
                var sel = '';
                root.innerHTML = '<div class="cc16-q-imgs" role="radiogroup" aria-label="' + esc(S.answers) + '">' +
                    q.options.map(function(o) {
                        return '<button type="button" class="cc16-q-img" role="radio" aria-checked="false" data-id="' +
                            esc(o.id) + '">' + (o.image ? '<img src="' + esc(o.image) + '" alt="' + esc(o.alt || o.caption) +
                            '">' : '<span class="cc16-q-img-ph" aria-hidden="true">' + fa('image') + '</span>') +
                            '<span class="cc16-q-img-cap">' + esc(o.caption) + '</span></button>';
                    }).join('') + '</div>';
                var btns = root.querySelectorAll('.cc16-q-img');
                btns.forEach(function(b) {
                    b.addEventListener('click', function() {
                        if (locked) {
                            return;
                        }
                        sel = b.getAttribute('data-id');
                        btns.forEach(function(x) {
                            x.setAttribute('aria-checked', x === b ? 'true' : 'false');
                        });
                        changed();
                    });
                });
                r = {
                    instruction: S.qChoosePicture,
                    ok: function() {
                        return !!sel;
                    },
                    response: function() {
                        return {ids: sel ? [sel] : []};
                    },
                    mark: function(res) {
                        btns.forEach(function(b) {
                            var o = (res.reveal.options || []).filter(function(x) {
                                return x.id === b.getAttribute('data-id');
                            })[0] || {};
                            if (o.correct) {
                                b.classList.add('is-right');
                            } else if (b.getAttribute('data-id') === sel) {
                                b.classList.add('is-wrong');
                            }
                        });
                    }
                };
            })();
                break;
            case 'true_false': (function() {
                var val = null;
                root.innerHTML = '<p class="cc16-q-statement">' + esc(q.statement) + '</p><div class="cc16-q-opts cc16-q-opts--two"' +
                    ' role="radiogroup" aria-label="' + esc(S.answers) + '">' +
                    '<button type="button" class="cc16-q-opt cc16-q-opt--big" role="radio" aria-checked="false" data-v="1">' +
                    fa('check') + esc(S.qTrue) + '</button>' +
                    '<button type="button" class="cc16-q-opt cc16-q-opt--big" role="radio" aria-checked="false" data-v="0">' +
                    fa('xmark') + esc(S.qFalse) + '</button></div>';
                var btns = root.querySelectorAll('.cc16-q-opt');
                btns.forEach(function(b) {
                    b.addEventListener('click', function() {
                        if (locked) {
                            return;
                        }
                        val = b.getAttribute('data-v') === '1';
                        btns.forEach(function(x) {
                            x.setAttribute('aria-checked', x === b ? 'true' : 'false');
                        });
                        changed();
                    });
                });
                r = {
                    instruction: S.qTrueOrFalse,
                    ok: function() {
                        return val !== null;
                    },
                    response: function() {
                        return {value: val};
                    },
                    mark: function(res) {
                        btns.forEach(function(b) {
                            var v = b.getAttribute('data-v') === '1';
                            if (v === res.reveal.answer) {
                                b.classList.add('is-right');
                            } else if (v === val) {
                                b.classList.add('is-wrong');
                            }
                        });
                    }
                };
            })();
                break;
            case 'multi_true_false': (function() {
                var map = {};
                root.innerHTML = '<div class="cc16-q-rows">' + q.statements.map(function(s) {
                    return '<div class="cc16-q-row" data-id="' + esc(s.id) + '"><span class="cc16-q-row-txt">' + esc(s.text) +
                        '</span><span class="cc16-q-seg" role="radiogroup" aria-label="' + esc(s.text) + '">' +
                        '<button type="button" role="radio" aria-checked="false" data-v="true">' + esc(S.qTrue) + '</button>' +
                        '<button type="button" role="radio" aria-checked="false" data-v="false">' + esc(S.qFalse) +
                        '</button></span></div>';
                }).join('') + '</div>';
                root.querySelectorAll('.cc16-q-row').forEach(function(row) {
                    row.querySelectorAll('button').forEach(function(b) {
                        b.addEventListener('click', function() {
                            if (locked) {
                                return;
                            }
                            map[row.getAttribute('data-id')] = b.getAttribute('data-v');
                            row.querySelectorAll('button').forEach(function(x) {
                                x.setAttribute('aria-checked', x === b ? 'true' : 'false');
                            });
                            changed();
                        });
                    });
                });
                r = {
                    instruction: S.qEachTrueFalse,
                    ok: function() {
                        return Object.keys(map).length === q.statements.length;
                    },
                    response: function() {
                        return {map: map};
                    },
                    mark: function(res) {
                        root.querySelectorAll('.cc16-q-row').forEach(function(row) {
                            row.classList.add(res.parts[row.getAttribute('data-id')] ? 'is-right' : 'is-wrong');
                        });
                    }
                };
            })();
                break;
            case 'matching': (function() {
                root.innerHTML = '<div class="cc16-q-dnd"><div class="cc16-q-match">' + q.lefts.map(function(l) {
                    return '<div class="cc16-q-match-row" data-id="' + esc(l.id) + '"><div class="cc16-q-match-l">' + esc(l.text) +
                        '</div>' + fa('arrow-right-long', 'cc16-q-match-arrow') + '<div class="cc16-slot" role="button" tabindex="0" ' +
                        'data-t="' + esc(l.id) + '" aria-label="' + esc(S.qMatchFor.replace('{$a}', l.text)) + '"><span ' +
                        'class="cc16-slot-items"></span><span class="cc16-slot-ph">' + esc(S.qDropHere) + '</span></div></div>';
                }).join('') + '</div><div class="cc16-q-bank" role="group" aria-label="' + esc(S.qChoices) + '"><span ' +
                    'class="cc16-eyebrow">' + esc(S.qChoices) + '</span><div class="cc16-q-bank-items"></div></div></div>';
                var bank = root.querySelector('.cc16-q-bank-items');
                var pieces = q.rights.map(function(x) {
                    var b = document.createElement('button');
                    b.type = 'button';
                    b.className = 'cc16-q-chip';
                    b.setAttribute('data-id', x.id);
                    b.textContent = x.text;
                    bank.appendChild(b);
                    return b;
                });
                var targets = Array.prototype.slice.call(root.querySelectorAll('.cc16-slot'));
                var bd = DnD.board({bank: bank, pieces: pieces, targets: targets, locked: function() {
                    return locked;
                }, capacity: function() {
                    return 1;
                }, change: changed, say: ctx.say, hintArmed: S.qTapSlot,
                pieceLabel: function(p) {
                    return p.textContent;
                }, targetLabel: function(t) {
                    return S.qPlacedIn.replace('{$a}', t.getAttribute('aria-label'));
                }, autoPlace: null});
                var map = function() {
                    var m = {};
                    targets.forEach(function(t) {
                        var p = t.querySelector('.cc16-piece');
                        if (p) {
                            m[t.getAttribute('data-t')] = p.getAttribute('data-id');
                        }
                    });
                    return m;
                };
                r = {
                    instruction: S.qMatchEach,
                    ok: function() {
                        return Object.keys(map()).length === q.lefts.length;
                    },
                    response: function() {
                        return {map: map()};
                    },
                    mark: function(res) {
                        root.querySelectorAll('.cc16-q-match-row').forEach(function(row) {
                            var id = row.getAttribute('data-id');
                            var ok = res.parts[id];
                            row.querySelector('.cc16-slot').classList.add(ok ? 'is-right' : 'is-wrong');
                            if (!ok) {
                                var p = (res.reveal.pairs || []).filter(function(x) {
                                    return x.id === id;
                                })[0];
                                if (p) {
                                    row.insertAdjacentHTML('beforeend', '<span class="cc16-q-fix">' + esc(p.right) + '</span>');
                                }
                            }
                        });
                        pieces.forEach(function(p) {
                            p.disabled = true;
                        });
                    }
                };
                void bd;
            })();
                break;
            case 'category_sort': (function() {
                // 16.4.46: with two groups and one of them negative ("Not part of ..."), the other is the positive one.
                var negName = /^\s*(un|not\b|no\b|don'?t|never|avoid|wrong|incorrect|false|bad|hazard|danger|myth)/i;
                var pairTone = q.categories.length === 2 && q.categories.filter(function(c) {
                    return c.tone === 'bad' || (!c.tone && negName.test(c.name));
                }).length === 1;
                root.innerHTML = '<div class="cc16-q-dnd"><div class="cc16-q-buckets">' + q.categories.map(function(c, ci) {
                    // 16.4.0: a group with a tone (converted from the old Do's / Don'ts activity) is drawn as the old
                    // activity drew it: a green tick or a red cross in an outlined tile before the heading.
                    // 16.4.45: groups named like Safe / Unsafe get that tone too; any other group gets a colour of
                    // its own, so the buckets are told apart at a glance.
                    var tone = c.tone === 'good' || c.tone === 'bad' ? c.tone : '';
                    if (!tone && /^\s*(un|not\b|no\b|don'?t|never|avoid|wrong|incorrect|false|bad|hazard|danger|myth)/i.test(c.name)) {
                        tone = 'bad';
                    } else if (!tone && /^\s*(safe|yes\b|do\b|do'?s\b|right|correct|true|good|fact)/i.test(c.name)) {
                        tone = 'good';
                    }
                    if (!tone && pairTone) {
                        tone = 'good';
                    }
                    return '<div class="cc16-q-bucket cc16-slot' + (tone ? ' cc16-q-bucket--' + tone : ' cc16-q-bucket--c' + (ci % 4)) +
                        '" role="button" tabindex="0" data-t="' + esc(c.id) + '" aria-label="' +
                        esc(S.qAddTo.replace('{$a}', c.name)) + '"><b class="cc16-q-bucket-h">' +
                        (tone ? '<span class="cc16-q-tone" aria-hidden="true">' + fa(tone === 'good' ? 'check' : 'xmark') +
                        '</span>' : '') + esc(c.name) + '</b>' +
                        '<span class="cc16-slot-items"></span></div>';
                }).join('') + '</div><div class="cc16-q-bank" role="group" aria-label="' + esc(S.qItems) + '"><span ' +
                    'class="cc16-eyebrow">' + esc(S.qItems) + '</span><div class="cc16-q-bank-items"></div></div></div>';
                var bank = root.querySelector('.cc16-q-bank-items');
                var pieces = q.items.map(function(it) {
                    var b = document.createElement('button');
                    b.type = 'button';
                    b.className = 'cc16-q-chip';
                    b.setAttribute('data-id', it.id);
                    b.textContent = it.text;
                    bank.appendChild(b);
                    return b;
                });
                var targets = Array.prototype.slice.call(root.querySelectorAll('.cc16-slot'));
                DnD.board({bank: bank, pieces: pieces, targets: targets, locked: function() {
                    return locked;
                }, capacity: function() {
                    return 99;
                }, change: changed, say: ctx.say, hintArmed: S.qTapGroup,
                pieceLabel: function(p) {
                    return p.textContent;
                }, targetLabel: function(t) {
                    return S.qPlacedIn.replace('{$a}', t.getAttribute('aria-label'));
                }, autoPlace: null});
                var map = function() {
                    var m = {};
                    targets.forEach(function(t) {
                        t.querySelectorAll('.cc16-piece').forEach(function(p) {
                            m[p.getAttribute('data-id')] = t.getAttribute('data-t');
                        });
                    });
                    return m;
                };
                r = {
                    instruction: S.qSortEach,
                    ok: function() {
                        return Object.keys(map()).length === q.items.length;
                    },
                    response: function() {
                        return {map: map()};
                    },
                    mark: function(res) {
                        pieces.forEach(function(p) {
                            var id = p.getAttribute('data-id');
                            p.classList.add(res.parts[id] ? 'is-right' : 'is-wrong');
                            p.disabled = true;
                            if (!res.parts[id]) {
                                var it = (res.reveal.items || []).filter(function(x) {
                                    return x.id === id;
                                })[0];
                                var cat = it ? (res.reveal.categories || []).filter(function(c) {
                                    return c.id === it.categoryId;
                                })[0] : null;
                                if (cat) {
                                    p.insertAdjacentHTML('beforeend', '<small class="cc16-q-fix">' + esc(cat.name) + '</small>');
                                }
                            }
                        });
                    }
                };
            })();
                break;
            case 'ordering': (function() {
                var text = {};
                q.steps.forEach(function(s) {
                    text[s.id] = s.text;
                });
                root.innerHTML = '<ol class="cc16-q-ord" aria-label="' + esc(S.qOrder) + '">' + q.steps.map(function(s) {
                    return '<li class="cc16-q-ord-item" data-id="' + esc(s.id) + '"><span class="cc16-q-ord-grip" aria-hidden="true">' +
                        fa('grip-vertical') + '</span><span class="cc16-q-ord-n"></span><span class="cc16-q-ord-txt">' + esc(s.text) +
                        '</span><button type="button" class="cc16-btn cc16-btn--ghost cc16-btn--icon" data-mv="-1" aria-label="' +
                        esc(S.qMoveUp) + '">' + fa('arrow-up') + '</button><button type="button" class="cc16-btn cc16-btn--ghost ' +
                        'cc16-btn--icon" data-mv="1" aria-label="' + esc(S.qMoveDown) + '">' + fa('arrow-down') + '</button></li>';
                }).join('') + '</ol>';
                var list = root.querySelector('ol');
                var items = function() {
                    return Array.prototype.slice.call(list.children);
                };
                var tidy = function() {
                    items().forEach(function(li, i, all) {
                        li.querySelector('.cc16-q-ord-n').textContent = i + 1;
                        li.querySelector('[data-mv="-1"]').disabled = locked || i === 0;
                        li.querySelector('[data-mv="1"]').disabled = locked || i === all.length - 1;
                    });
                };
                var move = function(li, to) {
                    var all = items();
                    var from = all.indexOf(li);
                    if (to < 0 || to >= all.length || to === from) {
                        return;
                    }
                    if (to > from) {
                        list.insertBefore(li, all[to].nextSibling);
                    } else {
                        list.insertBefore(li, all[to]);
                    }
                    tidy();
                    Sfx.play('drop');
                    if (ctx.say) {
                        ctx.say(S.qNowPlace.replace('{$a}', to + 1));
                    }
                    changed();
                };
                items().forEach(function(li) {
                    li.querySelectorAll('[data-mv]').forEach(function(b) {
                        b.addEventListener('click', function() {
                            move(li, items().indexOf(li) + (+b.getAttribute('data-mv')));
                            // The button that was pressed stays where the step went, so keyboard focus is kept.
                            var again = li.querySelector('[data-mv="' + b.getAttribute('data-mv') + '"]');
                            (again && !again.disabled ? again : li.querySelector('[data-mv]:not(:disabled)') || li).focus();
                        });
                    });
                    DnD.draggable(li.querySelector('.cc16-q-ord-grip'), {piece: li, targets: function() {
                        return items().filter(function(x) {
                            return x !== li;
                        });
                    }, locked: function() {
                        return locked;
                    }, onDrop: function(t) {
                        move(li, items().indexOf(t));
                    }});
                });
                tidy();
                r = {
                    instruction: S.qOrder,
                    ok: function() {
                        return true;
                    },
                    response: function() {
                        return {ids: items().map(function(li) {
                            return li.getAttribute('data-id');
                        })};
                    },
                    mark: function(res) {
                        items().forEach(function(li) {
                            li.classList.add(res.parts[li.getAttribute('data-id')] ? 'is-right' : 'is-wrong');
                        });
                        tidy();
                        if (!res.correct) {
                            root.insertAdjacentHTML('beforeend', '<div class="cc16-q-answer">' + fa('check') + ' ' +
                                esc(S.qRightOrder) + ' ' + (res.reveal.steps || []).map(function(s, i) {
                                    return (i + 1) + '. ' + esc(s.text);
                                }).join(' &middot; ') + '</div>');
                        }
                    }
                };
            })();
                break;
            case 'fill_gap':
            case 'dropdown_gaps': (function() {
                var bits = splitGaps(q.passage);
                root.innerHTML = '<div class="cc16-q-passage">' + bits.map(function(b) {
                    if (typeof b === 'string') {
                        return esc(b);
                    }
                    if (q.type === 'fill_gap') {
                        return '<input type="text" class="cc16-q-gapin" data-g="' + b + '" aria-label="' +
                            esc(S.qGapN.replace('{$a}', b + 1)) + '" autocomplete="off" spellcheck="false">';
                    }
                    return '<span class="cc16-select cc16-select--inline"><select data-g="' + b + '" aria-label="' +
                        esc(S.qGapN.replace('{$a}', b + 1)) + '"><option value="">&nbsp;</option>' +
                        (q.choices[b] || []).map(function(c) {
                            return '<option>' + esc(c) + '</option>';
                        }).join('') + '</select></span>';
                }).join('') + '</div>';
                var fields = root.querySelectorAll('[data-g]');
                fields.forEach(function(f) {
                    f.addEventListener(f.tagName === 'SELECT' ? 'change' : 'input', changed);
                });
                var texts = function() {
                    var t = [];
                    fields.forEach(function(f) {
                        t[+f.getAttribute('data-g')] = f.value;
                    });
                    return t;
                };
                r = {
                    instruction: q.type === 'fill_gap' ? S.qTypeGaps : S.qChooseGaps,
                    ok: function() {
                        return texts().every(function(t) {
                            return String(t || '').trim() !== '';
                        });
                    },
                    response: function() {
                        return {texts: texts()};
                    },
                    mark: function(res) {
                        fields.forEach(function(f) {
                            var i = f.getAttribute('data-g');
                            var ok = res.parts[i];
                            (f.tagName === 'SELECT' ? f.parentNode : f).classList.add(ok ? 'is-right' : 'is-wrong');
                            f.disabled = true;
                            if (!ok && res.reveal.gaps && res.reveal.gaps[i]) {
                                var host = f.tagName === 'SELECT' ? f.parentNode : f;
                                host.insertAdjacentHTML('afterend', '<span class="cc16-q-fix">' + esc(res.reveal.gaps[i].answer) +
                                    '</span>');
                            }
                        });
                    }
                };
            })();
                break;
            case 'drag_words': (function() {
                var bits = splitGaps(q.passage);
                root.innerHTML = '<div class="cc16-q-dnd"><div class="cc16-q-passage">' + bits.map(function(b) {
                    if (typeof b === 'string') {
                        return esc(b);
                    }
                    return '<span class="cc16-q-gap cc16-slot" role="button" tabindex="0" data-t="' + b + '" aria-label="' +
                        esc(S.qGapN.replace('{$a}', b + 1)) + '"><span class="cc16-slot-items"></span></span>';
                }).join('') + '</div><div class="cc16-q-bank" role="group" aria-label="' + esc(S.qWordBank) + '"><span ' +
                    'class="cc16-eyebrow">' + esc(S.qWordBank) + '</span><div class="cc16-q-bank-items"></div></div></div>';
                var bank = root.querySelector('.cc16-q-bank-items');
                var pieces = q.bank.map(function(w, k) {
                    var b = document.createElement('button');
                    b.type = 'button';
                    b.className = 'cc16-q-chip';
                    b.setAttribute('data-w', k);
                    b.textContent = w;
                    bank.appendChild(b);
                    return b;
                });
                var targets = Array.prototype.slice.call(root.querySelectorAll('.cc16-slot'));
                DnD.board({bank: bank, pieces: pieces, targets: targets, locked: function() {
                    return locked;
                }, capacity: function() {
                    return 1;
                }, change: changed, say: ctx.say, hintArmed: S.qTapSlot,
                // A tap on a word fills the next empty gap, so a phone never needs dragging.
                autoPlace: function() {
                    return targets.filter(function(t) {
                        return !t.querySelector('.cc16-piece');
                    })[0] || null;
                }, pieceLabel: function(p) {
                    return p.textContent;
                }, targetLabel: function(t) {
                    return S.qPlacedIn.replace('{$a}', t.getAttribute('aria-label'));
                }});
                var texts = function() {
                    return targets.map(function(t) {
                        var p = t.querySelector('.cc16-piece');
                        return p ? p.textContent : '';
                    });
                };
                r = {
                    instruction: S.qDragWords,
                    ok: function() {
                        return texts().every(function(t) {
                            return t !== '';
                        });
                    },
                    response: function() {
                        return {texts: texts()};
                    },
                    mark: function(res) {
                        targets.forEach(function(t, i) {
                            var ok = res.parts[String(i)];
                            t.classList.add(ok ? 'is-right' : 'is-wrong');
                            if (!ok && res.reveal.gaps[i]) {
                                t.insertAdjacentHTML('afterend', '<span class="cc16-q-fix">' + esc(res.reveal.gaps[i].answer) + '</span>');
                            }
                        });
                        pieces.forEach(function(p) {
                            p.disabled = true;
                        });
                    }
                };
            })();
                break;
            case 'select_words': (function() {
                var picked = {};
                var draw = function(res) {
                    root.innerHTML = '<p class="cc16-q-sw">' + q.tokens.map(function(t, i) {
                        // Punctuation is part of the sentence, not a word to pick: it sits on the word before.
                        if (/^[^\w\u00C0-\uFFFF]+$/.test(t)) {
                            return '<span class="cc16-q-sw-p">' + esc(t) + '</span>';
                        }
                        var cls = 'cc16-q-sw-w';
                        if (res) {
                            if (i in res.parts) {
                                cls += res.parts[i] ? ' is-right' : (picked[i] ? ' is-wrong' : ' is-missed');
                            }
                        }
                        return '<button type="button" class="' + cls + '" data-t="' + i + '" aria-pressed="' + (!!picked[i]) + '"' +
                            (res ? ' disabled' : '') + '>' + esc(t) + '</button>';
                    }).reduce(function(all, html, i) {
                        return all + (i && html.indexOf('cc16-q-sw-p') < 0 ? ' ' : '') + html;
                    }, '') + '</p>' + meta(res);
                    root.querySelectorAll('[data-t]').forEach(function(b) {
                        b.addEventListener('click', function() {
                            if (locked) {
                                return;
                            }
                            var i = +b.getAttribute('data-t');
                            picked[i] = !picked[i];
                            b.setAttribute('aria-pressed', picked[i] ? 'true' : 'false');
                            var m = root.querySelector('.cc16-q-sw-meta');
                            if (m) {
                                m.outerHTML = meta(null);
                            }
                            changed();
                        });
                    });
                };
                // 16.4.45 (Jamie, 26 Dec 2026, "I don't even understand this activity type"): say how many to pick and
                // how many are picked; after marking, a key explains the colours.
                var meta = function(res) {
                    var n = Object.keys(picked).filter(function(k) {
                        return picked[k];
                    }).length;
                    if (res) {
                        return '<div class="cc16-q-sw-meta cc16-q-sw-key"><span class="is-right">' + fa('check') + ' ' +
                            esc(S.qSwKeyRight) + '</span><span class="is-wrong">' + fa('xmark') + ' ' + esc(S.qSwKeyWrong) +
                            '</span><span class="is-missed">' + fa('circle', 'regular') + ' ' + esc(S.qSwKeyMissed) + '</span></div>';
                    }
                    return '<div class="cc16-q-sw-meta"><span class="cc16-q-sw-count' + (q.pick && n === q.pick ? ' is-done' : '') +
                        '">' + fa(q.pick && n === q.pick ? 'circle-check' : 'hand-pointer') + ' ' +
                        esc(q.pick ? S.qSwPicked.replace('{$a->n}', n).replace('{$a->m}', q.pick) : S.qSwPickedAny.replace('{$a}', n)) +
                        '</span></div>';
                };
                draw();
                r = {
                    instruction: S.qSelectWords,
                    ok: function() {
                        return Object.keys(picked).some(function(k) {
                            return picked[k];
                        });
                    },
                    response: function() {
                        return {indexes: Object.keys(picked).filter(function(k) {
                            return picked[k];
                        }).map(Number)};
                    },
                    mark: function(res) {
                        draw(res);
                    }
                };
            })();
                break;
            case 'hotspot':
            case 'label_diagram': (function() {
                var sel = '';
                var map = {};
                var labels = q.labels || [];
                var pending = '';
                root.innerHTML = '<div class="cc16-q-diagram"><div class="cc16-q-diagram-svg">' + q.diagram.svg + '</div>' +
                    q.diagram.targets.map(function(t, i) {
                        return '<button type="button" class="cc16-q-pin" data-id="' + esc(t.id) + '" style="left:' + (+t.x) +
                            '%;top:' + (+t.y) + '%" aria-label="' + esc(S.qSpotN.replace('{$a}', i + 1)) + '"><span>' + (i + 1) +
                            '</span></button>';
                    }).join('') + '</div>' + (q.type === 'label_diagram' ? '<div class="cc16-q-bank"><span class="cc16-eyebrow">' +
                    esc(S.qLabels) + '</span>' + labels.map(function(l) {
                        return '<button type="button" class="cc16-q-chip" data-l="' + esc(l.id) + '" aria-pressed="false">' +
                            esc(l.text) + '</button>';
                    }).join('') + '</div>' : '');
                var pins = root.querySelectorAll('.cc16-q-pin');
                var chips = root.querySelectorAll('[data-l]');
                var labelText = {};
                labels.forEach(function(l) {
                    labelText[l.id] = l.text;
                });
                var paint = function() {
                    pins.forEach(function(p) {
                        var id = p.getAttribute('data-id');
                        p.classList.toggle('is-selected', q.type === 'hotspot' ? id === sel : !!map[id]);
                        var tag = p.querySelector('.cc16-q-pin-label');
                        if (q.type === 'label_diagram') {
                            if (map[id]) {
                                if (!tag) {
                                    p.insertAdjacentHTML('beforeend', '<span class="cc16-q-pin-label"></span>');
                                    tag = p.querySelector('.cc16-q-pin-label');
                                }
                                tag.textContent = labelText[map[id]];
                            } else if (tag) {
                                tag.remove();
                            }
                        }
                    });
                    var used = {};
                    Object.keys(map).forEach(function(k) {
                        used[map[k]] = true;
                    });
                    chips.forEach(function(c) {
                        var id = c.getAttribute('data-l');
                        c.classList.toggle('is-used', !!used[id]);
                        c.setAttribute('aria-pressed', id === pending ? 'true' : 'false');
                    });
                };
                chips.forEach(function(c) {
                    c.addEventListener('click', function() {
                        if (locked) {
                            return;
                        }
                        pending = c.getAttribute('data-l');
                        paint();
                    });
                });
                pins.forEach(function(p) {
                    p.addEventListener('click', function() {
                        if (locked) {
                            return;
                        }
                        var id = p.getAttribute('data-id');
                        if (q.type === 'hotspot') {
                            sel = id;
                        } else if (pending) {
                            Object.keys(map).forEach(function(k) {
                                if (map[k] === pending) {
                                    delete map[k];
                                }
                            });
                            map[id] = pending;
                            pending = '';
                        } else {
                            delete map[id];
                        }
                        paint();
                        changed();
                    });
                });
                r = {
                    instruction: q.type === 'hotspot' ? S.qHotspot : S.qLabelDiagram,
                    ok: function() {
                        return q.type === 'hotspot' ? !!sel : Object.keys(map).length === q.diagram.targets.length;
                    },
                    response: function() {
                        return q.type === 'hotspot' ? {ids: sel ? [sel] : []} : {map: map};
                    },
                    mark: function(res) {
                        pins.forEach(function(p) {
                            var id = p.getAttribute('data-id');
                            var t = (res.reveal.diagram.targets || []).filter(function(x) {
                                return x.id === id;
                            })[0] || {};
                            if (q.type === 'hotspot') {
                                if (id === res.reveal.correctTargetId) {
                                    p.classList.add('is-right');
                                } else if (id === sel) {
                                    p.classList.add('is-wrong');
                                }
                            } else {
                                p.classList.add(res.parts[id] ? 'is-right' : 'is-wrong');
                            }
                            var tag = p.querySelector('.cc16-q-pin-label');
                            if (!tag) {
                                p.insertAdjacentHTML('beforeend', '<span class="cc16-q-pin-label"></span>');
                                tag = p.querySelector('.cc16-q-pin-label');
                            }
                            tag.textContent = t.label || '';
                            p.disabled = true;
                        });
                        chips.forEach(function(c) {
                            c.disabled = true;
                        });
                    }
                };
            })();
                break;
            case 'slider': (function() {
                var val = null;
                var mid = q.min + Math.round((q.max - q.min) / 2 / q.step) * q.step;
                root.innerHTML = '<div class="cc16-q-slider"><output class="cc16-q-slider-val">&ndash;</output>' +
                    '<div class="cc16-q-slider-track"><input type="range" min="' + q.min + '" max="' + q.max + '" step="' + q.step +
                    '" value="' + mid + '" aria-label="' + esc(S.qYourEstimate) + '"><span class="cc16-q-slider-ans" hidden></span>' +
                    '</div><div class="cc16-q-slider-scale"><span>' + q.min + '</span><label>' + esc(S.qOrType) +
                    ' <input type="number" min="' + q.min + '" max="' + q.max + '" step="' + q.step + '" class="cc16-field ' +
                    'cc16-field--num"> ' + esc(q.unit || '') + '</label><span>' + q.max + '</span></div></div>';
                var range = root.querySelector('input[type=range]');
                var num = root.querySelector('input[type=number]');
                var out = root.querySelector('output');
                var set = function(v, from) {
                    val = v;
                    out.textContent = v + (q.unit ? ' ' + q.unit : '');
                    if (from === 'range') {
                        num.value = v;
                    } else {
                        range.value = v;
                    }
                    changed();
                };
                range.addEventListener('input', function() {
                    set(Number(range.value), 'range');
                });
                // 16.4.48: the thumb starts in the middle. A learner who taps or clicks it there (or presses a key on
                // it) chooses that value too; before this, the middle could not be given without moving away and back.
                ['change', 'pointerup', 'keyup'].forEach(function(ev) {
                    range.addEventListener(ev, function() {
                        if (!locked && val === null) {
                            set(Number(range.value), 'range');
                        }
                    });
                });
                num.addEventListener('input', function() {
                    if (num.value !== '') {
                        set(Number(num.value), 'num');
                    }
                });
                r = {
                    instruction: S.qSlider,
                    ok: function() {
                        return val !== null;
                    },
                    response: function() {
                        return {value: val};
                    },
                    mark: function(res) {
                        out.classList.add(res.correct ? 'is-right' : 'is-wrong');
                        range.disabled = true;
                        num.disabled = true;
                        var k = res.reveal;
                        var lo = Math.max(0, (k.answer - k.tolerance - k.min) / (k.max - k.min) * 100);
                        var hi = Math.min(100, (k.answer + k.tolerance - k.min) / (k.max - k.min) * 100);
                        var m = root.querySelector('.cc16-q-slider-ans');
                        m.hidden = false;
                        m.style.left = lo + '%';
                        m.style.width = Math.max(1.5, hi - lo) + '%';
                        m.textContent = k.answer + (k.unit ? ' ' + k.unit : '');
                    }
                };
            })();
                break;
            case 'risk_matrix': (function() {
                // v16.0.5: the question states the hazard and what could happen, the learner answers
                // two plain questions (how likely, how bad), and the grid shows the rating that gives.
                var L = 0;
                var C = 0;
                var lik = [S.rmRare, S.rmUnlikely, S.rmPossible, S.rmLikely, S.rmAlmostCertain];
                var con = [S.rmInsignificant, S.rmMinor, S.rmModerate, S.rmMajor, S.rmCatastrophic];
                var rate = function(l, c) {
                    var s = l * c;
                    return s >= 15 ? ['extreme', S.rmExtreme] : s >= 8 ? ['high', S.rmHigh] : s >= 4 ? ['medium', S.rmMedium] :
                        ['low', S.rmLow];
                };
                var scale = function(names, key, cur, ans, label) {
                    return '<div class="cc16-q-rm-step"><span class="cc16-q-rm-lab" id="cc16-rm-' + key + '">' + esc(label) +
                        '</span><div class="cc16-q-rm-seg" role="radiogroup" aria-labelledby="cc16-rm-' + key + '">' +
                        names.map(function(n, i) {
                            var v = i + 1;
                            return '<button type="button" role="radio" class="cc16-q-rm-opt' + (cur === v ? ' is-on' : '') +
                                (ans === v ? ' is-answer' : '') + '" data-' + key + '="' + v + '" aria-checked="' + (cur === v) +
                                '"' + (locked ? ' disabled' : '') + '>' + esc(n) + '</button>';
                        }).join('') + '</div></div>';
                };
                var draw = function(res) {
                    var rv = res && res.reveal ? res.reveal : null;
                    var h = (q.hazard ? '<div class="cc16-q-statement cc16-q-rm-haz"><b>' + fa('triangle-exclamation') + ' ' +
                        esc(S.rmHazard) + '</b> ' + esc(q.hazard) + '</div>' : '') +
                        (q.risk ? '<div class="cc16-q-statement cc16-q-rm-risk"><b>' + esc(S.rmWhatCouldHappen) + '</b> ' +
                        esc(q.risk) + '</div>' : '') +
                        '<div class="cc16-q-rm-steps">' +
                        scale(lik, 'pl', L, rv ? rv.likelihood : 0, S.rmHowLikely) +
                        scale(con, 'pc', C, rv ? rv.consequence : 0, S.rmHowBad) + '</div>';
                    h += '<div class="cc16-q-rm-wrap"><div class="cc16-q-rm" aria-hidden="true"><div></div>' + con.map(function(c) {
                        var short = c.length > 9 ? c.slice(0, 6).replace(/\s+$/, '') + '.' : c;
                        return '<div class="cc16-q-rm-h"><span class="cc16-q-rm-full">' + esc(c) +
                            '</span><span class="cc16-q-rm-short">' + esc(short) + '</span></div>';
                    }).join('');
                    for (var l = 5; l >= 1; l--) {
                        h += '<div class="cc16-q-rm-h cc16-q-rm-y">' + esc(lik[l - 1]) + '</div>';
                        for (var c = 1; c <= 5; c++) {
                            var rt = rate(l, c);
                            var ans = rv && l === rv.likelihood && c === rv.consequence;
                            h += '<div class="cc16-q-rm-c cc16-q-rm--' + rt[0] + (ans ? ' is-answer' : '') +
                                (L === l && C === c ? ' is-picked' : '') + '">' + esc(rt[1]) + '</div>';
                        }
                    }
                    h += '<div></div><div class="cc16-q-rm-axis">' + esc(S.rmConsequence) + ' ' + fa('arrow-right') + '</div></div>' +
                        '<p class="cc16-q-rm-result" aria-live="polite">' + (L && C ? esc(S.rmYourRating.replace('{$a}',
                        rate(L, C)[1])) : esc(S.rmPickBoth)) + '</p></div>';
                    root.innerHTML = h;
                    root.querySelectorAll('[data-pl], [data-pc]').forEach(function(b) {
                        b.addEventListener('click', function() {
                            if (locked) {
                                return;
                            }
                            var which = b.hasAttribute('data-pl') ? 'pl' : 'pc';
                            if (which === 'pl') {
                                L = +b.getAttribute('data-pl');
                            } else {
                                C = +b.getAttribute('data-pc');
                            }
                            draw();
                            changed();
                            var f = root.querySelector('[data-' + which + '="' + (which === 'pl' ? L : C) + '"]');
                            if (f) {
                                f.focus();
                            }
                        });
                    });
                };
                draw();
                r = {
                    instruction: S.qRiskMatrix,
                    ok: function() {
                        return L > 0 && C > 0;
                    },
                    response: function() {
                        return {likelihood: L, consequence: C};
                    },
                    mark: function(res) {
                        draw(res);
                    }
                };
            })();
                break;
            case 'swipe': (function() {
                // 16.4.45 (Jamie, 26 Dec 2026, "the safe could be a green outline ... the unsafe one can be a red one"):
                // each side gets a tone from its label; with no clear word, left is the "no" side, right the "yes" side.
                var NEG = /\b(un|not|no|don'?t|never|avoid|wrong|incorrect|false|bad|risk|hazard|danger|reject|fail|myth|stop)/i;
                var POS = /\b(safe|yes|do|right|correct|true|good|ok|okay|accept|pass|fact|keep|go)\b/i;
                var tone = function(label, side) {
                    var t = String(label || '');
                    if (NEG.test(t)) {
                        return 'bad';
                    }
                    if (POS.test(t)) {
                        return 'good';
                    }
                    return side === 'left' ? 'bad' : 'good';
                };
                var tl = tone(q.leftLabel, 'left');
                var tr = tone(q.rightLabel, 'right');
                if (tl === tr) {
                    tl = 'bad';
                    tr = 'good';
                }
                var map = {};
                var idx = 0;
                var fly = false;
                var draw = function(res) {
                    var h = '<div class="cc16-q-swipe">';
                    if (idx < q.cards.length && !res) {
                        var c = q.cards[idx];
                        h += '<div class="cc16-q-deck" tabindex="0" aria-label="' + esc(c.text) + '">' +
                            (idx + 1 < q.cards.length ? '<div class="cc16-q-card is-under">' + esc(q.cards[idx + 1].text) + '</div>' : '') +
                            '<div class="cc16-q-card" aria-live="polite"><span class="cc16-q-stamp cc16-q-stamp--l cc16-q-stamp--' + tl + '">' + esc(q.leftLabel) +
                            '</span><span class="cc16-q-stamp cc16-q-stamp--r cc16-q-stamp--' + tr + '">' + esc(q.rightLabel) + '</span>' +
                            '<span class="cc16-q-card-t">' + esc(c.text) + '</span></div></div>' +
                            '<div class="cc16-q-swipe-btns"><button type="button" class="cc16-btn cc16-btn--secondary ' +
                            'cc16-q-side cc16-q-side--' + tl + '" data-s="left">' +
                            fa('arrow-left') + ' ' + esc(q.leftLabel) + '</button><button type="button" ' +
                            'class="cc16-btn cc16-btn--secondary cc16-q-side cc16-q-side--' + tr + '" data-s="right">' +
                            esc(q.rightLabel) + ' ' + fa('arrow-right') +
                            '</button></div><span class="cc16-q-hint">' + esc(S.qCardNofM.replace('{$a->n}', idx + 1)
                            .replace('{$a->m}', q.cards.length)) + '</span>';
                    }
                    if (idx > 0 && !res && !locked) {
                        h += '<button type="button" class="cc16-btn cc16-btn--ghost" data-undo="1">' + fa('rotate-left') + ' ' +
                            esc(S.qUndo) + '</button>';
                    }
                    h += '<div class="cc16-q-tally">' + q.cards.filter(function(c) {
                        return map[c.id];
                    }).map(function(c) {
                        var st = res ? (res.parts[c.id] ? ' is-right' : ' is-wrong') : '';
                        return '<span class="cc16-q-tag cc16-q-tag--' + (map[c.id] === 'left' ? tl : tr) + st + '">' + (res ? fa(res.parts[c.id] ? 'check' : 'xmark') + ' ' : '') +
                            esc(c.text) + ' &rarr; ' + esc(map[c.id] === 'left' ? q.leftLabel : q.rightLabel) + '</span>';
                    }).join('') + '</div></div>';
                    root.innerHTML = h;
                    fly = false;
                    root.querySelectorAll('[data-s]').forEach(function(b) {
                        b.addEventListener('click', function() {
                            send(b.getAttribute('data-s'));
                        });
                    });
                    var undo = root.querySelector('[data-undo]');
                    if (undo) {
                        undo.addEventListener('click', function() {
                            idx--;
                            delete map[q.cards[idx].id];
                            Sfx.play('select');
                            draw();
                            changed();
                            var d = root.querySelector('.cc16-q-deck');
                            if (d) {
                                d.focus();
                            }
                        });
                    }
                    var deck = root.querySelector('.cc16-q-deck');
                    var card = root.querySelector('.cc16-q-card:not(.is-under)');
                    if (deck) {
                        deck.addEventListener('keydown', function(e) {
                            if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
                                e.preventDefault();
                                e.stopPropagation();
                                send(e.key === 'ArrowLeft' ? 'left' : 'right');
                            }
                        });
                    }
                    if (card && !res) {
                        var x0 = null;
                        var lean = function(dx) {
                            var k = Math.min(1, Math.abs(dx) / 110);
                            card.style.transform = 'translateX(' + dx + 'px) rotate(' + (dx / 18) + 'deg)';
                            card.style.setProperty('--cc16-lean-l', dx < 0 ? k : 0);
                            card.style.setProperty('--cc16-lean-r', dx > 0 ? k : 0);
                        };
                        card.addEventListener('pointerdown', function(e) {
                            if (fly) {
                                return;
                            }
                            x0 = e.clientX;
                            card.style.transition = 'none';
                            card.setPointerCapture(e.pointerId);
                        });
                        card.addEventListener('pointermove', function(e) {
                            if (x0 !== null) {
                                lean(e.clientX - x0);
                            }
                        });
                        var end = function(e) {
                            if (x0 === null) {
                                return;
                            }
                            var dx = e.clientX - x0;
                            x0 = null;
                            card.style.transition = '';
                            if (Math.abs(dx) > 90) {
                                send(dx > 0 ? 'right' : 'left');
                            } else {
                                lean(0);
                                card.style.transform = '';
                            }
                        };
                        card.addEventListener('pointerup', end);
                        card.addEventListener('pointercancel', end);
                    }
                };
                var send = function(side) {
                    if (locked || fly || idx >= q.cards.length) {
                        return;
                    }
                    var card = root.querySelector('.cc16-q-card:not(.is-under)');
                    if (!card) {
                        return;
                    }
                    fly = true;
                    Sfx.play('drop');
                    var sign = side === 'right' ? 1 : -1;
                    card.style.setProperty('--cc16-lean-l', sign < 0 ? 1 : 0);
                    card.style.setProperty('--cc16-lean-r', sign > 0 ? 1 : 0);
                    card.style.transition = 'transform .28s cubic-bezier(.2,0,0,1), opacity .28s';
                    card.style.transform = 'translateX(' + (sign * 520) + 'px) rotate(' + (sign * 18) + 'deg)';
                    card.style.opacity = '0';
                    var reduce = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
                    setTimeout(function() {
                        go(side);
                    }, reduce ? 0 : 260);
                };
                var go = function(side) {
                    map[q.cards[idx].id] = side;
                    idx++;
                    draw();
                    changed();
                    var d = root.querySelector('.cc16-q-deck');
                    if (d) {
                        d.focus();
                    }
                };
                draw();
                r = {
                    instruction: S.qSwipe,
                    ok: function() {
                        return Object.keys(map).length === q.cards.length;
                    },
                    response: function() {
                        return {map: map};
                    },
                    mark: function(res) {
                        draw(res);
                    }
                };
            })();
                break;
            case 'flip_cards': (function() {
                // 16.4.0: the old Flip & Learn as a question type. Each card turns over on select (Enter or Space
                // with the keyboard); a point for every card opened, and every card must be opened to finish.
                var opened = {};
                var total = q.cards.length;
                root.innerHTML = '<div class="cc16-q-flips" role="group" aria-label="' + esc(S.answers) + '">' +
                    q.cards.map(function(c) {
                        return '<button type="button" class="cc16-q-flip" aria-pressed="false" data-id="' + esc(c.id) + '">' +
                            '<span class="cc16-q-flip-in"><span class="cc16-q-flip-face cc16-q-flip-f">' + esc(c.front) +
                            '</span><span class="cc16-q-flip-face cc16-q-flip-b" aria-hidden="true">' + esc(c.back) + '</span></span>' +
                            '<span class="cc16-q-flip-ck" aria-hidden="true">' + fa('check') + '</span></button>';
                    }).join('') + '</div><span class="cc16-q-hint" data-flip-count aria-live="polite"></span>';
                var btns = root.querySelectorAll('.cc16-q-flip');
                var count = root.querySelector('[data-flip-count]');
                var n = function() {
                    return Object.keys(opened).length;
                };
                var tally = function() {
                    count.textContent = S.qFlipCount.replace('{$a->n}', n()).replace('{$a->m}', total);
                };
                tally();
                btns.forEach(function(b) {
                    b.addEventListener('click', function() {
                        var flipped = !b.classList.contains('is-flipped');
                        b.classList.toggle('is-flipped', flipped);
                        b.setAttribute('aria-pressed', flipped ? 'true' : 'false');
                        b.querySelector('.cc16-q-flip-f').setAttribute('aria-hidden', flipped ? 'true' : 'false');
                        b.querySelector('.cc16-q-flip-b').setAttribute('aria-hidden', flipped ? 'false' : 'true');
                        if (!opened[b.getAttribute('data-id')]) {
                            opened[b.getAttribute('data-id')] = true;
                            b.classList.add('is-opened');
                            Sfx.play('select');
                            tally();
                            changed();
                        }
                    });
                });
                tally();
                r = {
                    instruction: S.qFlipCards,
                    ok: function() {
                        return n() >= total;
                    },
                    response: function() {
                        return {ids: Object.keys(opened)};
                    },
                    mark: function(res) {
                        btns.forEach(function(b) {
                            if ((res.parts || {})[b.getAttribute('data-id')]) {
                                b.classList.add('is-right');
                            }
                        });
                    }
                };
            })();
                break;
            default:
                root.innerHTML = '<p>' + esc(S.qUnsupported) + '</p>';
                r = {
                    ok: function() {
                        return false;
                    },
                    response: function() {
                        return {};
                    },
                    mark: function() {
                        return;
                    }
                };
        }
        r.lock = function() {
            locked = true;
            root.querySelectorAll('button, select, input').forEach(function(el) {
                el.disabled = true;
            });
        };
        return r;
    };

    return {
        render: render,
        icon: function(type) {
            return TYPE_ICON[type] || 'circle-question';
        },
        types: Object.keys(TYPE_ICON),
        esc: esc
    };
});
