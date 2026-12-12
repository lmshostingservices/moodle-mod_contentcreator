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
 * Player 16: the traditional e-learning player around the card player.
 *
 * The page no longer scrolls. A fixed player fills the space under Moodle's header: the LMS
 * Labs lesson menu on the left, a top bar, one screen at a time in the stage, and a bottom bar
 * with Back, the narration and Next.
 *
 * player5 still does all the teaching work - rendering cards, narration, the reveal gates,
 * activities and marking. This module drives it from outside: it shows only the card in play,
 * presses player5's own Next Card / Next Slide buttons, and mirrors their locked state, so every
 * rule player5 enforces (listen to continue, dwell time, full score) still applies unchanged.
 *
 * On top it adds what the card player never had: knowledge checks in 20 question types marked on
 * the server, a glossary, learner notes and bookmarks, learner display options and a results page
 * scored per performance criterion.
 *
 * @module     mod_contentcreator/cc-player-shell
 * @copyright  2026 LMS-Labs
 * @license    http://www.gnu.org/copyleft/gpl.html GNU GPL v3 or later
 */
define(['core/ajax', 'core/notification', 'mod_contentcreator/cc-questions'], function(Ajax, Notification, Q) {
    'use strict';

    var esc = Q.esc;
    var fa = function(name, style) {
        return '<i class="fa-' + (style || 'solid') + ' fa-' + name + '" aria-hidden="true"></i>';
    };
    var LS = {
        get: function(k) {
            try {
                return JSON.parse(window.localStorage.getItem('cc16:' + k));
            } catch (e) {
                return null;
            }
        },
        set: function(k, v) {
            try {
                window.localStorage.setItem('cc16:' + k, JSON.stringify(v));
            } catch (e) {
                // Storage can be full or blocked; the player works without it.
            }
        }
    };
    var call = function(method, args) {
        return Ajax.call([{methodname: 'mod_contentcreator_' + method, args: args}])[0];
    };
    var QUOTES = [
        ['qt1', 'Helen Hayes'], ['qt2', 'Benjamin Franklin'], ['qt3', 'Confucius'], ['qt4', 'Leonardo da Vinci'],
        ['qt5', 'B. B. King'], ['qt6', 'Lao Tzu']
    ];

    /**
     * AA-safe shade of a brand colour: darkened until white text on it is at least 4.5:1.
     *
     * @param {String} hex
     * @return {String}
     */
    var strongShade = function(hex) {
        var m = /^#?([0-9a-f]{6})$/i.exec(String(hex || '').trim());
        if (!m) {
            return '#0f6cbf';
        }
        var c = [0, 2, 4].map(function(i) {
            return parseInt(m[1].substr(i, 2), 16);
        });
        var lum = function(rgb) {
            return rgb.map(function(v) {
                v /= 255;
                return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4);
            }).reduce(function(a, v, i) {
                return a + v * [0.2126, 0.7152, 0.0722][i];
            }, 0);
        };
        for (var s = 0; s < 40 && 1.05 / (lum(c) + 0.05) < 4.5; s++) {
            c = c.map(function(v) {
                return Math.round(v * 0.97);
            });
        }
        return '#' + c.map(function(v) {
            return ('0' + v.toString(16)).slice(-2);
        }).join('');
    };

    /**
     * The shell.
     *
     * @param {jQuery} $container player5's container.
     * @param {Object} cfg Page config from view.php.
     */
    var Shell = function($container, cfg) {
        this.cfg = cfg;
        this.S = cfg.strings || {};
        this.cmid = cfg.cmid;
        this.player = null;
        this.extras = {config: cfg.defaults || {}, questions: [], glossary: [], glossaryviewed: [], notes: [], criteria: []};
        this.state = {
            collapsed: !!LS.get('collapsed'), overlay: false, sheet: false, layer: null, layerTopic: null, qi: 0,
            peek: null, drawer: null, pop: null, glq: '', speed: LS.get('speed') || 1, trans: false, lastKey: ''
        };
        this.opts = Object.assign({text: 'md', theme: 'auto', captions: null, readable: false, calm: false},
            LS.get('opts:' + this.cmid) || {});
        this.notes = {};
        this.answers = {};
        this.qrender = null;
        this.build($container);
    };

    Shell.prototype = {

        /* ------------------------------------------------------------------ */
        /* Building and sizing                                                 */
        /* ------------------------------------------------------------------ */

        build: function($container) {
            var self = this;
            var S = this.S;
            var root = document.createElement('div');
            root.className = 'cc16 mds-premium';
            root.id = 'cc16';
            root.setAttribute('data-cmid', this.cmid);
            root.innerHTML =
                '<aside class="cc16-menu" aria-label="' + esc(S.contents) + '"><div class="cc16-m-handle" aria-hidden="true">' +
                '</div><nav class="cc16-m-panel" aria-label="' + esc(S.lessonContents) + '"></nav><div class="cc16-m-strip"></div>' +
                '</aside><div class="cc16-scrim" data-act="closeMenu"></div><header class="cc16-top"></header>' +
                '<main class="cc16-stage"><div class="cc16-screen"><div class="cc16-screen-in"></div>' +
                '<section class="cc16-layer" hidden tabindex="-1"></section><div class="cc16-caption" aria-hidden="true" hidden>' +
                '<span></span></div></div></main><footer class="cc16-bar"></footer><div class="cc16-live sr-only" ' +
                'aria-live="polite"></div>';
            var host = $container[0];
            host.parentNode.insertBefore(root, host);
            root.querySelector('.cc16-screen-in').appendChild(host);
            this.root = root;
            this.screenIn = root.querySelector('.cc16-screen-in');
            this.layer = root.querySelector('.cc16-layer');
            this.applyBrand(this.cfg.brandcolour || '');
            this.applyOpts();
            // Size from the player's own width (inside a narrow course page or drawer this is
            // what matters, not the window).
            if (window.ResizeObserver) {
                new window.ResizeObserver(function() {
                    self.mode();
                }).observe(root);
            }
            window.addEventListener('resize', function() {
                self.fit();
                self.avoidToggle();
            });
            this.fit();
            this.mode();
            root.addEventListener('click', function(e) {
                self.onClick(e);
            });
            root.addEventListener('input', function(e) {
                self.onInput(e);
            });
            document.addEventListener('keydown', function(e) {
                self.onKey(e);
            });
            document.addEventListener('fullscreenchange', function() {
                root.classList.toggle('cc16--fullscreen', document.fullscreenElement === root);
                self.fit();
                self.top();
            });
            this.quoteTimer = window.setInterval(function() {
                self.rotateQuote();
            }, 60000);
            this.paintChrome();
            call('extras_get', {cmid: this.cmid}).then(function(r) {
                self.extras = JSON.parse(r.json);
                (self.extras.notes || []).forEach(function(n) {
                    self.notes[n.key] = n;
                });
                if (self.opts.captions === null) {
                    self.opts.captions = !!self.extras.config.captions;
                }
                // Start counting milestones from what is already done, so a learner coming back
                // to a finished topic is not congratulated again.
                self.prevDone = null;
                self.extrasReady = true;
                self.sync();
                return null;
            }).catch(function() {
                // Learning works without the extras; they are additions.
                self.extrasReady = true;
                return null;
            });
        },

        applyBrand: function(hex) {
            if (!/^#[0-9a-f]{6}$/i.test(hex)) {
                return;
            }
            this.root.style.setProperty('--cc16-accent', hex);
            this.root.style.setProperty('--cc16-strong', strongShade(hex));
        },

        /** Make the player fill the window under Moodle's fixed header. */
        fit: function() {
            var nav = document.querySelector('.navbar.fixed-top, nav.navbar');
            var navh = nav && getComputedStyle(nav).position === 'fixed' ? nav.getBoundingClientRect().height : 0;
            // Moodle 5.x pins activity navigation (Previous / Next) in a sticky footer; keep the
            // player's own bottom bar above it.
            var foot = 0;
            document.querySelectorAll('#sticky-footer, .stickyfooter, [data-region="sticky-footer"]').forEach(function(e) {
                var st = getComputedStyle(e);
                var r = e.getBoundingClientRect();
                if ((st.position === 'fixed' || st.position === 'sticky') && st.display !== 'none' && r.height > 0 &&
                        r.top < window.innerHeight - 1) {
                    foot = Math.max(foot, r.height);
                }
            });
            var h = document.fullscreenElement === this.root ? window.innerHeight :
                Math.max(520, window.innerHeight - navh - 24 - foot);
            this.root.style.setProperty('--cc16-frame-h', h + 'px');
            this.navh = navh;
        },

        /**
         * Moodle's floating course-index button can sit over the player's bottom bar on phones
         * (Moodle 5.3). Move the bar's controls clear of it rather than leave Back underneath.
         */
        avoidToggle: function() {
            var bar = this.root.querySelector('.cc16-bar');
            var tg = document.querySelector('.drawer-toggles .drawer-left-toggle, .drawer-left-toggle');
            if (!bar) {
                return;
            }
            bar.style.paddingLeft = '';
            if (!tg) {
                return;
            }
            var a = tg.getBoundingClientRect();
            var b = bar.getBoundingClientRect();
            if (a.width && a.right > b.left && a.left < b.right && a.bottom > b.top && a.top < b.bottom) {
                bar.style.paddingLeft = Math.round(a.right - b.left + 8) + 'px';
            }
        },

        /** Bring the whole player into view, just under Moodle's header. */
        scrollIntoPlace: function(instant) {
            var r = this.root.getBoundingClientRect();
            if (Math.abs(r.top - this.navh - 12) > 8) {
                window.scrollTo({top: window.scrollY + r.top - this.navh - 12,
                    behavior: instant || this.opts.calm ? 'auto' : 'smooth'});
            }
        },

        mode: function() {
            var w = this.root.clientWidth;
            var cl = this.root.classList;
            var was = this.root.className;
            cl.toggle('cc16--phone', w < 768);
            cl.toggle('cc16--mid', w >= 768 && w < 1100);
            cl.toggle('cc16--collapsed', w >= 1100 && this.state.collapsed);
            cl.toggle('cc16--narrow', w < 1000);
            if (w >= 768) {
                this.state.sheet = false;
            }
            if (!(w >= 768 && w < 1100)) {
                this.state.overlay = false;
            }
            cl.toggle('cc16--overlay', this.state.overlay);
            cl.toggle('cc16--sheet', this.state.sheet);
            if (was !== this.root.className && this.player) {
                this.menu();
            }
        },

        applyOpts: function() {
            var cl = this.root.classList;
            cl.toggle('cc16--text-lg', this.opts.text === 'lg');
            cl.toggle('cc16--text-xl', this.opts.text === 'xl');
            cl.toggle('cc16--readable', !!this.opts.readable);
            cl.toggle('cc16--calm', !!this.opts.calm);
            var dark = this.opts.theme === 'dark' ||
                (this.opts.theme === 'auto' && document.documentElement.getAttribute('data-bs-theme') === 'dark');
            cl.toggle('mds-dark', dark);
            // Player 5's own dark tokens follow [data-theme="dark"] on an ancestor of .cc5-player.
            if (dark) {
                this.root.setAttribute('data-theme', 'dark');
            } else {
                this.root.removeAttribute('data-theme');
            }
            LS.set('opts:' + this.cmid, this.opts);
        },

        /* ------------------------------------------------------------------ */
        /* Driving player5                                                     */
        /* ------------------------------------------------------------------ */

        attach: function(player) {
            var self = this;
            this.player = player;
            // player5 brings a newly revealed card into view with scrollIntoView, written for a
            // page that scrolls. Inside the fixed player that would scroll the whole Moodle page
            // and push the player's own top bar under the site header, so for anything in the
            // stage only the stage scrolls.
            if (!Element.prototype.cc16Patched) {
                var orig = Element.prototype.scrollIntoView;
                Element.prototype.scrollIntoView = function() {
                    var box = this.closest ? this.closest('.cc16-screen-in, .cc16-scroll, .cc16-dbody') : null;
                    if (box && box !== this) {
                        var er = this.getBoundingClientRect();
                        var br = box.getBoundingClientRect();
                        var opt = arguments[0];
                        if (opt && typeof opt === 'object' && opt.block === 'nearest') {
                            // Only as far as needed, so a question's prompt stays in view above its feedback.
                            if (er.bottom > br.bottom - 8) {
                                box.scrollTop += Math.min(er.bottom - br.bottom + 16, er.top - br.top - 8);
                            } else if (er.top < br.top) {
                                box.scrollTop -= br.top - er.top + 16;
                            }
                            return;
                        }
                        var top = er.top - br.top + box.scrollTop - 16;
                        box.scrollTop = this.classList && this.classList.contains('cc5-slide-topbar') ? 0 : Math.max(0, top);
                        return;
                    }
                    orig.apply(this, arguments);
                };
                Element.prototype.cc16Patched = true;
            }
            var wrap = function(name, after) {
                var orig = player[name];
                if (typeof orig !== 'function') {
                    return;
                }
                player[name] = function() {
                    var out = orig.apply(player, arguments);
                    try {
                        after.apply(self, arguments);
                    } catch (e) {
                        window.console.error('[cc16] ' + name, e);
                    }
                    return out;
                };
            };
            wrap('render', function() {
                this.onRender();
            });
            wrap('revealProseCard', function() {
                this.state.peek = null;
                this.queueSync();
            });
            wrap('revealProseActivities', function() {
                this.state.peek = null;
                this.queueSync();
            });
            wrap('markSectionComplete', function() {
                this.queueSync();
            });
            // Anything player5 changes in the stage (a gate unlocking, a dwell finishing, an
            // activity completing) may change what Next can do.
            if (window.MutationObserver) {
                new window.MutationObserver(function() {
                    self.queueSync();
                }).observe(this.screenIn, {subtree: true, childList: true, attributes: true,
                    attributeFilter: ['disabled', 'class', 'aria-disabled', 'hidden']});
            }
            this.audioTimer = window.setInterval(function() {
                self.tickAudio();
            }, 250);
            this.onRender();
            // The player is the page: bring it fully into view under Moodle's header from the
            // first screen, so the menu and bottom bar are never below the fold.
            window.setTimeout(function() {
                self.fit();
                self.scrollIntoPlace(true);
                self.avoidToggle();
            }, 60);
            // Moodle places its own floating buttons after page load and moves them on scroll.
            window.setTimeout(function() {
                self.avoidToggle();
            }, 800);
            window.addEventListener('scroll', function() {
                self.avoidToggle();
            }, {passive: true});
        },

        onRender: function() {
            var p = this.player;
            var key = p.currentView + ':' + p.currentTopicId + ':' + p.currentSlideIndex;
            if (key !== this.state.lastKey) {
                this.state.lastKey = key;
                this.state.peek = null;
                this.screenIn.scrollTop = 0;
                var body = this.screenIn.querySelector('.cc5-slide-body');
                if (body) {
                    body.scrollTop = 0;
                }
                if (p.currentView === 'slides') {
                    this.screenIn.classList.remove('cc16-enter');
                    void this.screenIn.offsetWidth;
                    this.screenIn.classList.add('cc16-enter');
                }
            }
            this.sync();
        },

        queueSync: function() {
            var self = this;
            if (this.syncPending) {
                return;
            }
            this.syncPending = true;
            window.requestAnimationFrame(function() {
                self.syncPending = false;
                self.sync();
            });
        },

        /** Sections of any topic, exactly as player5 expands them (learning and activity slides). */
        sectionsOf: function(topicId) {
            var p = this.player;
            var keep = p.currentTopicId;
            p.currentTopicId = topicId;
            var out = [];
            try {
                out = p.getCurrentSections() || [];
            } finally {
                p.currentTopicId = keep;
            }
            return out;
        },

        topics: function() {
            return (this.player && this.player.manifest && this.player.manifest.topics) || [];
        },

        /** Questions for a check: one topic's, or the final check's. */
        checkQuestions: function(topicId) {
            var cfg = this.extras.config || {};
            var all = this.extras.questions || [];
            if (topicId === '__final__') {
                if (cfg.place === 'final') {
                    return all;
                }
                // 'both': after the topic checks, a final round of what this learner got wrong
                // (plus any question written for no particular topic).
                return all.filter(function(q) {
                    return !q.topicid || (cfg.place === 'both' && q.attempt && q.attempt.best < 1);
                });
            }
            if (cfg.place === 'final') {
                return [];
            }
            return all.filter(function(q) {
                return String(q.topicid) === String(topicId);
            });
        },

        /** Every screen, in the order the player shows them. */
        items: function() {
            var self = this;
            var S = this.S;
            var out = [{kind: 'start', title: S.welcome, key: 'start', group: null}];
            this.topics().forEach(function(t, ti) {
                var group = S.topicN.replace('{$a}', ti + 1) + ' · ' + (t.title || '');
                self.sectionsOf(t.id).forEach(function(s, si) {
                    out.push({kind: s.slideType === 'activity' ? 'activity' : 'content', title: s.displayTitle || s.title,
                        topicId: t.id, ti: ti, index: si, slideId: s.slideId || s.id, group: group,
                        key: t.id + '/' + (s.slideId || s.id), pcs: self.sectionCodes(s)});
                });
                var qs = self.checkQuestions(t.id);
                if (qs.length) {
                    out.push({kind: 'check', title: S.knowledgeCheck, topicId: t.id, ti: ti, group: group,
                        key: 'check:' + t.id, count: qs.length});
                }
            });
            var fq = this.checkQuestions('__final__');
            if (fq.length) {
                out.push({kind: 'check', title: S.finalCheck, topicId: '__final__', group: S.finalCheck,
                    key: 'check:__final__', count: fq.length});
            }
            out.push({kind: 'finish', title: S.yourResults, key: 'finish', group: null});
            return out;
        },

        sectionCodes: function(s) {
            var c = [];
            if (s.pcNumber) {
                c.push(String(s.pcNumber));
            }
            if (s.pcMapping && s.pcMapping.pcNumber) {
                c.push(String(s.pcMapping.pcNumber));
            }
            (s.performanceCriteria || []).forEach(function(x) {
                c.push(String(typeof x === 'object' ? (x.code || '') : x));
            });
            return c.map(function(x) {
                return x.replace(/^PC\s*/i, '');
            }).filter(function(x, i, a) {
                return /^\d+(\.\d+)+$/.test(x) && a.indexOf(x) === i;
            });
        },

        checkDone: function(topicId) {
            var qs = this.checkQuestions(topicId);
            return qs.length > 0 && qs.every(function(q) {
                return !!q.attempt;
            });
        },

        isDone: function(it, items) {
            var p = this.player;
            if (it.kind === 'start') {
                return p.currentView !== 'topics' || this.state.layer !== null || p.calculateOverallProgress() > 0;
            }
            if (it.kind === 'content' || it.kind === 'activity') {
                return p.isSectionComplete(it.slideId);
            }
            if (it.kind === 'check') {
                return this.checkDone(it.topicId);
            }
            var self = this;
            return (items || this.items()).every(function(x) {
                return x.kind === 'finish' || x.kind === 'start' || self.isDone(x);
            });
        },

        currentIndex: function(items) {
            var p = this.player;
            var st = this.state;
            for (var i = 0; i < items.length; i++) {
                var it = items[i];
                if (st.layer === 'check' && it.kind === 'check' && it.topicId === st.layerTopic) {
                    return i;
                }
                if (st.layer === 'finish' && it.kind === 'finish') {
                    return i;
                }
                if (!st.layer && p.currentView === 'slides' && (it.kind === 'content' || it.kind === 'activity') &&
                        String(it.topicId) === String(p.currentTopicId) && it.index === p.currentSlideIndex) {
                    return i;
                }
            }
            return 0;
        },

        isStaff: function() {
            return !!(this.cfg.isStaff || (this.player && (this.player.canEdit || this.player.editMode)));
        },

        reachable: function(i, items, cur) {
            if (this.isStaff() || !(this.extras.config || {}).linear || i <= cur) {
                return true;
            }
            if (this.isDone(items[i], items)) {
                return true;
            }
            for (var k = 1; k < i; k++) {
                if (!this.isDone(items[k], items)) {
                    return false;
                }
            }
            return true;
        },

        /* ------------------------------------------------------------------ */
        /* Painting                                                            */
        /* ------------------------------------------------------------------ */

        paintChrome: function() {
            this.root.querySelector('.cc16-top').innerHTML = '';
            this.root.querySelector('.cc16-bar').innerHTML = '';
        },

        sync: function() {
            if (!this.player) {
                return;
            }
            var items = this.items();
            var cur = this.currentIndex(items);
            this.model = {items: items, cur: cur};
            this.stageClasses();
            this.menu();
            this.top();
            this.bar();
            this.glossaryMarks();
            this.celebrateIfNeeded(items);
            this.drawer(true);
        },

        stageClasses: function() {
            var cl = this.root.classList;
            var p = this.player;
            var acts = this.screenIn.querySelector('.cc5-prose-activities');
            var actsShown = !!acts && !acts.classList.contains('cc5-prose-hidden');
            cl.toggle('cc16--topics', p.currentView === 'topics' && !this.state.layer);
            cl.toggle('cc16--slides', p.currentView === 'slides' && !this.state.layer);
            cl.toggle('cc16--activities', actsShown && this.state.peek === null);
            cl.toggle('cc16--peek', this.state.peek !== null);
            cl.toggle('cc16--layer', !!this.state.layer);
            var img = this.screenIn.querySelector('.cc5-slide-image-container img');
            cl.toggle('cc16--has-image', !!img);
            this.screenIn.querySelectorAll('[data-cc16-peek]').forEach(function(el) {
                el.removeAttribute('data-cc16-peek');
            });
            if (this.state.peek !== null) {
                var c = this.screenIn.querySelector('.cc5-prose-grid [data-prose-index="' + this.state.peek + '"]');
                if (c) {
                    c.setAttribute('data-cc16-peek', '1');
                }
            }
            this.layer.hidden = !this.state.layer;
        },

        ring: function(p, r, sw) {
            var c = 2 * Math.PI * r;
            var size = r * 2 + sw * 2;
            return '<svg viewBox="0 0 ' + size + ' ' + size + '" aria-hidden="true"><circle class="cc16-ring-bg" cx="' + (r + sw) +
                '" cy="' + (r + sw) + '" r="' + r + '" stroke-width="' + sw + '"/><circle class="cc16-ring-fg" cx="' + (r + sw) +
                '" cy="' + (r + sw) + '" r="' + r + '" stroke-width="' + sw + '" stroke-dasharray="' + c.toFixed(1) +
                '" stroke-dashoffset="' + (c * (1 - p / 100)).toFixed(1) + '"/></svg>';
        },

        percent: function(items) {
            var self = this;
            var n = 0;
            var d = 0;
            items.forEach(function(it) {
                if (it.kind === 'start' || it.kind === 'finish') {
                    return;
                }
                n++;
                if (self.isDone(it, items)) {
                    d++;
                }
            });
            return n ? Math.round(d / n * 100) : 0;
        },

        menu: function() {
            if (!this.model) {
                return;
            }
            var self = this;
            var S = this.S;
            var items = this.model.items;
            var cur = this.model.cur;
            var pct = this.percent(items);
            var phoneish = this.root.classList.contains('cc16--phone') || this.root.classList.contains('cc16--mid');
            var kinds = [['content', S.screens], ['activity', S.activities], ['check', S.questions]];
            var counts = kinds.map(function(k) {
                var n = 0;
                var d = 0;
                items.forEach(function(it) {
                    if (it.kind === k[0]) {
                        n += it.kind === 'check' ? it.count : 1;
                        if (it.kind === 'check') {
                            d += self.checkQuestions(it.topicId).filter(function(q) {
                                return !!q.attempt;
                            }).length;
                        } else if (self.isDone(it, items)) {
                            d++;
                        }
                    }
                });
                return [k[0], k[1], d, n];
            }).filter(function(x) {
                return x[3] > 0;
            });
            var cfg = this.cfg;
            var h = '<div class="cc16-m-head"><div class="cc16-m-brand">' + (cfg.logo ? '<img class="cc16-m-logo" src="' +
                esc(cfg.logo) + '" alt="' + esc(cfg.siteName || '') + '">' : '<div class="cc16-m-title">' +
                esc(cfg.activityName || '') + '</div>') + (cfg.slogan ? '<div class="cc16-m-slogan">' + esc(cfg.slogan) + '</div>' : '') +
                '</div><button type="button" class="cc16-btn cc16-btn--ghost cc16-btn--icon" data-act="hideMenu" aria-label="' +
                esc(phoneish ? S.closeContents : S.hideContents) + '" title="' + esc(S.hideContents) + ' (M)">' +
                fa(phoneish ? 'xmark' : 'angles-left') + '</button></div>';
            h += '<div class="cc16-m-prog"><div class="cc16-ring" role="img" aria-label="' + esc(S.pctComplete.replace('{$a}', pct)) +
                '">' + this.ring(pct, 44, 6) + '<div class="cc16-ring-lbl"><b>' + pct + '%</b><small>' + esc(S.complete) +
                '</small></div></div><div class="cc16-m-counts">' + counts.map(function(c) {
                    return '<div class="cc16-m-count cc16-k-' + c[0] + '"><div><span>' + esc(c[1]) + '</span><span>' + c[2] + ' / ' + c[3] +
                        '</span></div><i><b style="width:' + (c[3] ? c[2] / c[3] * 100 : 0) + '%"></b></i></div>';
                }).join('') + '</div></div>';
            h += '<div class="cc16-m-list">';
            var g;
            var first = true;
            items.forEach(function(it, i) {
                if (it.group !== g) {
                    if (g !== undefined) {
                        h += '</div>';
                    }
                    g = it.group;
                    h += '<div class="cc16-m-group">';
                    if (g) {
                        var inG = [];
                        items.forEach(function(x, k) {
                            if (x.group === g) {
                                inG.push(k);
                            }
                        });
                        var dn = inG.filter(function(k) {
                            return self.isDone(items[k], items);
                        }).length;
                        h += '<div class="cc16-m-ghead"><b>' + esc(g) + '</b><span>' + dn + ' / ' + inG.length + '</span><i><b style="width:' +
                            (dn / inG.length * 100) + '%"></b></i></div>';
                    }
                }
                var isCur = i === cur;
                var done = self.isDone(it, items);
                var rc = self.reachable(i, items, cur);
                var st = done ? '<span class="cc16-st is-done">' + fa('check') + '</span>' :
                    isCur ? '<span class="cc16-st is-cur">' + fa('play') + '</span>' :
                    rc ? '<span class="cc16-st"></span>' : '<span class="cc16-st is-lock">' + fa('lock') + '</span>';
                var sub = '';
                if (it.kind !== 'start' && it.kind !== 'finish') {
                    var lab = {content: S.kindContent, activity: S.kindActivity, check: S.kindQuiz}[it.kind];
                    var det = it.kind === 'check' ? S.nQuestions.replace('{$a}', it.count) : S.screenN.replace('{$a}', it.index + 1);
                    if (it.pcs && it.pcs.length) {
                        det += ' · PC ' + it.pcs.join(', ');
                    }
                    sub = '<span class="cc16-m-sub"><span class="cc16-badge cc16-k-' + it.kind + '">' + esc(lab) + '</span><em>' +
                        esc(det) + '</em></span>';
                }
                var note = self.notes[it.key];
                var marks = (note && note.bookmarked ? fa('star') : '') + (note && note.note ? fa('note-sticky') : '');
                h += '<button type="button" class="cc16-m-row' + (first ? ' is-first' : '') + (i > 0 && done &&
                    self.isDone(items[i - 1], items) ? ' is-prevdone' : '') + '" data-go="' + i + '"' +
                    (isCur ? ' aria-current="step"' : '') + (rc ? '' : ' aria-disabled="true"') + '>' + st +
                    '<span class="cc16-m-t"><b>' + esc(it.title) + (marks ? '<span class="cc16-m-marks">' + marks + '</span>' : '') +
                    '</b>' + sub + '</span><span class="sr-only">' + esc(done ? S.done : isCur ? S.youAreHere : rc ? '' : S.locked) +
                    '</span></button>';
                first = false;
            });
            h += '</div></div>';
            if ((this.extras.config || {}).quote !== false) {
                var q = QUOTES[(this.qi || 0) % QUOTES.length];
                h += '<div class="cc16-m-quote"><div class="cc16-m-qh">' + fa('quote-left') + ' ' + esc(S.foodForThought) + '</div>' +
                    '<p>' + esc(S[q[0]]) + '</p><small>' + esc(q[1]) + '</small><div class="cc16-m-timer"><i></i></div></div>';
            }
            var panel = this.root.querySelector('.cc16-m-panel');
            var list = panel.querySelector('.cc16-m-list');
            var sc = list ? list.scrollTop : null;
            panel.innerHTML = h;
            list = panel.querySelector('.cc16-m-list');
            if (sc !== null) {
                list.scrollTop = sc;
            }
            var row = list.querySelector('[aria-current]');
            if (row && list.clientHeight) {
                var lr = list.getBoundingClientRect();
                var rr = row.getBoundingClientRect();
                if (rr.top < lr.top + 40 || rr.bottom > lr.bottom - 8) {
                    // Bring the current row in with its topic heading, as the lesson-menu spec asks.
                    var grp = row.closest('.cc16-m-group');
                    var gr = grp ? grp.getBoundingClientRect() : null;
                    list.scrollTop += gr && rr.bottom - gr.top < lr.height - 16 ? gr.top - lr.top - 4 : rr.top - lr.top - 96;
                }
            }
            // The strip: a mini ring and a dot per screen.
            var s = '<button type="button" class="cc16-btn cc16-btn--secondary cc16-btn--icon" data-act="showMenu" aria-label="' +
                esc(S.showContents) + '" title="' + esc(S.showContents) + ' (M)">' + fa('angles-right') + '</button>' +
                '<div class="cc16-mini" role="img" aria-label="' + esc(S.pctComplete.replace('{$a}', pct)) + '">' +
                this.ring(pct, 20, 4) + '<b>' + pct + '%</b></div><div class="cc16-dots">';
            var lg;
            items.forEach(function(it, i) {
                var cls = 'cc16-dot' + (self.isDone(it, items) ? ' is-done' : '') + (i === cur ? ' is-cur' : '') +
                    (it.group !== lg && i > 0 ? ' is-sep' : '');
                lg = it.group;
                s += '<button type="button" class="' + cls + '" data-go="' + i + '" title="' + esc(it.title) + '" aria-label="' +
                    esc(it.title) + '"' + (self.reachable(i, items, cur) ? '' : ' aria-disabled="true"') + '>' +
                    (self.isDone(it, items) ? fa('check') : (i + 1)) + '</button>';
            });
            s += '</div>';
            this.root.querySelector('.cc16-m-strip').innerHTML = s;
        },

        rotateQuote: function() {
            var self = this;
            var p = this.root.querySelector('.cc16-m-quote p');
            if (!p) {
                return;
            }
            p.style.opacity = 0;
            window.setTimeout(function() {
                self.qi = (self.qi || 0) + 1;
                var q = QUOTES[self.qi % QUOTES.length];
                p.textContent = self.S[q[0]];
                p.nextElementSibling.textContent = q[1];
                p.style.opacity = 1;
            }, 450);
        },

        top: function() {
            if (!this.model) {
                return;
            }
            var S = this.S;
            var items = this.model.items;
            var it = items[this.model.cur];
            var pct = this.percent(items);
            var counted = items.filter(function(x) {
                return x.kind !== 'start' && x.kind !== 'finish';
            });
            var self = this;
            var dn = counted.filter(function(x) {
                return self.isDone(x, items);
            }).length;
            var topic = it.ti !== undefined ? this.topics()[it.ti] : null;
            var eyebrow = topic ? S.topicNofM.replace('{$a->n}', it.ti + 1).replace('{$a->m}', this.topics().length) + ' · ' +
                (topic.title || '') : (it.kind === 'check' && it.topicId === '__final__' ? S.finalCheck : (this.cfg.activityName || ''));
            var title = it.kind === 'start' ? (this.cfg.activityName || S.welcome) : it.title;
            var staff = this.isStaff() || this.cfg.canManage || this.cfg.canReview;
            var noteCount = Object.keys(this.notes).filter(function(k) {
                return self.notes[k].note;
            }).length;
            var x = this.extras.config || {};
            var h = '<button type="button" class="cc16-btn cc16-btn--secondary cc16-btn--sm cc16-contents-btn" data-act="showMenu" ' +
                'aria-label="' + esc(S.contentsNofM.replace('{$a->n}', dn).replace('{$a->m}', counted.length)) + '">' + fa('list-ul') +
                ' <span class="cc16-hide-phone">' + esc(S.contents) + ' </span>' + dn + '/' + counted.length + '</button>' +
                '<div class="cc16-title"><small>' + esc(eyebrow) + '</small><b>' + esc(title) + '</b></div>' +
                '<div class="cc16-prog" aria-hidden="true"><div class="cc16-track"><i style="width:' + pct + '%"></i></div><span>' + pct +
                '%</span></div>';
            if (x.glossary !== false && (this.extras.glossary || []).length) {
                h += '<button type="button" class="cc16-btn cc16-btn--ghost cc16-btn--icon cc16-hide-phone" data-act="gloss" aria-label="' +
                    esc(S.glossary) + '" title="' + esc(S.glossary) + ' (G)" aria-expanded="' + (this.state.drawer === 'gloss') + '">' +
                    fa('book-open') + '</button>';
            }
            if (x.notes !== false) {
                h += '<button type="button" class="cc16-btn cc16-btn--ghost cc16-btn--icon" data-act="notes" aria-label="' +
                    esc(S.myNotesN.replace('{$a}', noteCount)) + '" title="' + esc(S.myNotes) + ' (N)" aria-expanded="' +
                    (this.state.drawer === 'notes') + '">' + fa('note-sticky', 'regular') + (noteCount ? '<em class="cc16-cnt">' +
                    noteCount + '</em>' : '') + '</button>';
            }
            if (this.player && this.player.voiceoverEnabled) {
                var muted = !!this.player.voiceoverMuted;
                h += '<button type="button" class="cc16-btn cc16-btn--ghost cc16-btn--icon" data-act="mute" aria-pressed="' + muted +
                    '" aria-label="' + esc(muted ? S.narrationOn : S.narrationOff) + '" title="' + esc(S.narration) + '">' +
                    fa(muted ? 'volume-xmark' : 'volume-high') + '</button>';
            }
            if (staff) {
                h += '<button type="button" class="cc16-btn cc16-btn--ghost cc16-btn--icon" data-act="teacher" aria-label="' +
                    esc(S.teacherTools) + '" title="' + esc(S.teacherTools) + '" aria-expanded="' + (this.state.pop === 'teacher') +
                    '">' + fa('chalkboard-user') + '</button>';
            }
            if (this.root.requestFullscreen) {
                var fs = document.fullscreenElement === this.root;
                h += '<button type="button" class="cc16-btn cc16-btn--ghost cc16-btn--icon cc16-hide-phone" data-act="fullscreen" ' +
                    'aria-label="' + esc(fs ? S.exitFullScreen : S.fullScreen) + '" title="' + esc(fs ? S.exitFullScreen : S.fullScreen) +
                    '">' + fa(fs ? 'compress' : 'expand') + '</button>';
            }
            h += '<button type="button" class="cc16-btn cc16-btn--ghost cc16-btn--icon" data-act="opts" aria-label="' +
                esc(S.yourOptions) + '" title="' + esc(S.yourOptions) + '" aria-expanded="' + (this.state.pop === 'opts') + '">' +
                fa('sliders') + '</button>';
            this.root.querySelector('.cc16-top').innerHTML = h;
        },

        /* ------------------------------------------------------------------ */
        /* What Next and Back do                                               */
        /* ------------------------------------------------------------------ */

        /** The element player5 would use to go forward from here, and why it may be locked. */
        forward: function() {
            var p = this.player;
            var S = this.S;
            var st = this.state;
            if (st.layer === 'check') {
                return {kind: 'check'};
            }
            if (st.layer === 'finish') {
                return {kind: 'finish'};
            }
            if (p.currentView !== 'slides') {
                return {kind: 'start', label: p.calculateOverallProgress() > 0 ? S.continue : S.start};
            }
            var grid = this.screenIn.querySelector('.cc5-prose-grid[data-prose-seq]');
            var acts = this.screenIn.querySelector('.cc5-prose-activities');
            var actsShown = !!acts && !acts.classList.contains('cc5-prose-hidden');
            var active = grid ? grid.querySelector('.cc5-prose-active') : null;
            var realNext = this.screenIn.querySelector('.cc5-slide-nav [data-action="next"]');
            if (st.peek !== null) {
                return {kind: 'peek'};
            }
            if (grid && active && !actsShown) {
                var btn = active.querySelector('.cc5-prose-next-btn');
                if (btn && !btn.classList.contains('cc5-prose-btn-used')) {
                    var lockedCard = btn.disabled || btn.classList.contains('cc5-prose-btn-locked');
                    if (lockedCard && (this.extras.config || {}).gatenarration === false) {
                        // The teacher has chosen not to hold learners on the narration.
                        lockedCard = false;
                    }
                    return {kind: 'card', el: btn, locked: lockedCard,
                        reason: lockedCard ? (p.voiceoverEnabled && !p.voiceoverMuted ? S.gateListen : S.gateRead) : '',
                        label: btn.getAttribute('data-prose-next') === 'activities' ? S.toActivity : S.next};
                }
            }
            var sections = p.getCurrentSections();
            var last = p.currentSlideIndex >= sections.length - 1;
            var lockedSlide = !realNext || realNext.disabled;
            var reason = '';
            if (lockedSlide) {
                reason = actsShown || (sections[p.currentSlideIndex] || {}).slideType === 'activity' ? S.gateActivity :
                    (p.voiceoverEnabled && !p.voiceoverMuted ? S.gateListen : S.gateRead);
            }
            return {kind: 'slide', el: realNext, locked: lockedSlide, reason: reason, last: last,
                label: last ? S.finishTopic : S.next};
        },

        bar: function() {
            if (!this.model) {
                return;
            }
            var S = this.S;
            var p = this.player;
            var f = this.forward();
            this.fwd = f;
            var it = this.model.items[this.model.cur];
            var h = '<button type="button" class="cc16-btn cc16-btn--secondary cc16-prev" data-act="prev"' +
                (this.model.cur === 0 && !this.state.layer ? ' disabled' : '') + '>' + fa('chevron-left') + '<span>' + esc(S.back) +
                '</span></button><div class="cc16-narr">';
            var learning = p.currentView === 'slides' && !this.state.layer && it.kind === 'content';
            if (learning && p.voiceoverEnabled) {
                var a = p.currentAudio;
                var playing = a && !a.paused;
                var t = a ? a.currentTime || 0 : 0;
                var d = a && isFinite(a.duration) ? a.duration : 0;
                h += '<button type="button" class="cc16-btn cc16-btn--ghost cc16-btn--icon" data-act="play" aria-label="' +
                    esc(playing ? S.pauseNarration : S.playNarration) + '"' + (p.voiceoverMuted ? ' disabled' : '') + '>' +
                    fa(playing ? 'pause' : 'play') + '</button><div class="cc16-scrub" role="progressbar" aria-label="' +
                    esc(S.narrationPosition) + '" aria-valuemin="0" aria-valuemax="100" aria-valuenow="' +
                    (d ? Math.round(t / d * 100) : 0) + '"><i style="width:' + (d ? t / d * 100 : 0) + '%"></i></div>' +
                    '<span class="cc16-time">' + this.fmt(t) + ' / ' + this.fmt(d) + '</span><button type="button" ' +
                    'class="cc16-btn cc16-btn--ghost cc16-btn--sm cc16-speed" data-act="speed" aria-label="' + esc(S.narrationSpeed) +
                    '">' + this.state.speed + '×</button><span class="cc16-cap">' + (p.voiceoverMuted ? fa('volume-xmark') + ' ' +
                    esc(S.narrationIsOff) : esc(this.captionLine() || '')) + '</span>';
            } else if (this.state.layer === 'check') {
                var ans = this.answers[this.curQuestion() ? this.curQuestion().id : 0];
                h += '<span class="cc16-cap cc16-cap--hint">' + fa('circle-question', 'regular') + ' ' +
                    esc(ans ? S.answerSaved : S.chooseThenCheck) + '</span>';
            } else {
                h += '<span class="cc16-cap"></span>';
            }
            h += '</div>';
            var nextLabel = S.next;
            var disabled = false;
            var reason = '';
            if (f.kind === 'card' || f.kind === 'slide') {
                disabled = f.locked;
                reason = f.reason;
                nextLabel = f.label;
                if (f.kind === 'slide' && f.last) {
                    var tid = p.currentTopicId;
                    if (this.checkQuestions(tid).length && !this.checkDone(tid)) {
                        nextLabel = S.knowledgeCheck;
                    }
                }
            } else if (f.kind === 'start') {
                nextLabel = f.label;
            } else if (f.kind === 'check') {
                var q = this.curQuestion();
                var done = q && this.answers[q.id];
                disabled = !done;
                reason = done ? '' : S.gateAnswer;
                nextLabel = S.next;
            }
            if (reason) {
                h += '<span class="cc16-gate">' + fa('lock') + ' ' + esc(reason) + '</span>';
            }
            if (f.kind === 'finish') {
                h += '<a class="cc16-btn cc16-btn--primary cc16-next" href="' + esc(this.cfg.courseUrl || '#') + '"><span>' +
                    esc(S.returnToCourse) + '</span>' + fa('arrow-right') + '</a>';
            } else {
                h += '<button type="button" class="cc16-btn cc16-btn--primary cc16-next" data-act="next"' +
                    (disabled ? ' disabled aria-describedby="cc16-gate-' + this.cmid + '"' : '') + '><span>' + esc(nextLabel) +
                    '</span>' + fa('chevron-right') + '</button>';
            }
            h += '<span class="sr-only" id="cc16-gate-' + this.cmid + '">' + esc(reason) + '</span>';
            var bar = this.root.querySelector('.cc16-bar');
            var hadFocus = bar.contains(document.activeElement) ? document.activeElement.getAttribute('data-act') : null;
            bar.innerHTML = h;
            if (hadFocus) {
                var fb = bar.querySelector('[data-act="' + hadFocus + '"]');
                if (fb && !fb.disabled) {
                    fb.focus({preventScroll: true});
                }
            }
        },

        fmt: function(s) {
            s = Math.max(0, Math.round(s || 0));
            return Math.floor(s / 60) + ':' + ('0' + s % 60).slice(-2);
        },

        /** The sentence being narrated, estimated from the clip's position over the card's text. */
        captionLine: function() {
            var p = this.player;
            var a = p.currentAudio;
            var card = this.screenIn.querySelector('.cc5-prose-active') || this.screenIn.querySelector('.cc5-slide-body');
            if (!card) {
                return '';
            }
            var text = Array.prototype.map.call(card.querySelectorAll('p, li'), function(n) {
                return n.textContent.trim();
            }).join(' ');
            var sentences = text.match(/[^.!?]+[.!?]+/g) || (text ? [text] : []);
            if (!sentences.length) {
                return '';
            }
            var frac = a && isFinite(a.duration) && a.duration ? a.currentTime / a.duration : 0;
            return sentences[Math.min(sentences.length - 1, Math.floor(frac * sentences.length))].trim();
        },

        tickAudio: function() {
            var p = this.player;
            if (!p) {
                return;
            }
            var a = p.currentAudio;
            if (a && a.playbackRate !== this.state.speed) {
                try {
                    a.playbackRate = this.state.speed;
                } catch (e) {
                    // Some browsers refuse rates while loading.
                }
            }
            var playing = !!(a && !a.paused);
            var key = playing + ':' + (a ? Math.floor((a.currentTime || 0) * 2) : -1);
            if (key !== this.lastAudioKey) {
                this.lastAudioKey = key;
                var cap = this.root.querySelector('.cc16-caption');
                var line = playing ? this.captionLine() : '';
                if (cap) {
                    cap.hidden = !(this.opts.captions && line && !this.state.layer);
                    cap.querySelector('span').textContent = line;
                }
                if (this.model) {
                    this.bar();
                }
                var tr = this.root.querySelector('.cc16-trans [data-line]');
                if (tr) {
                    this.drawer(true);
                }
            }
        },

        next: function() {
            this.armed = true;
            var f = this.fwd || this.forward();
            var p = this.player;
            var self = this;
            this.scrollIntoPlace();
            if (f.kind === 'peek') {
                var grid = this.screenIn.querySelector('.cc5-prose-grid[data-prose-seq]');
                var active = grid ? +(grid.querySelector('.cc5-prose-active') || {getAttribute: function() {
                    return 0;
                }}).getAttribute('data-prose-index') : 0;
                var nextPeek = this.state.peek + 1;
                this.state.peek = nextPeek >= active && !this.screenIn.querySelector('.cc5-prose-activities:not(.cc5-prose-hidden)') ?
                    null : nextPeek;
                if (this.state.peek !== null && nextPeek > active) {
                    this.state.peek = null;
                }
                this.sync();
                return;
            }
            if (f.kind === 'start') {
                var items = this.model.items;
                for (var i = 1; i < items.length; i++) {
                    if (!this.isDone(items[i], items) && this.reachable(i, items, this.model.cur)) {
                        this.go(i);
                        return;
                    }
                }
                this.go(1);
                return;
            }
            if (f.kind === 'card' && !f.locked) {
                if (f.el.disabled || f.el.classList.contains('cc5-prose-btn-locked')) {
                    f.el.disabled = false;
                    f.el.classList.remove('cc5-prose-btn-locked');
                }
                f.el.click();
                return;
            }
            if (f.kind === 'slide' && !f.locked && f.el) {
                var tid = String(p.currentTopicId);
                var wasLast = f.last;
                f.el.click();
                if (wasLast) {
                    // player5 has finished the topic and gone back to its topics page. A
                    // traditional player carries on: the topic's knowledge check, then the next topic.
                    window.setTimeout(function() {
                        self.afterTopic(tid);
                    }, 30);
                }
                return;
            }
            if (f.kind === 'check') {
                this.nextQuestion();
            }
        },

        afterTopic: function(tid) {
            if (this.checkQuestions(tid).length && !this.checkDone(tid)) {
                this.openCheck(tid);
                return;
            }
            this.continueFrom('check:' + tid, tid);
        },

        /** Go to the first unfinished screen after the given topic. */
        continueFrom: function(key, tid) {
            var items = this.items();
            var start = -1;
            for (var i = 0; i < items.length; i++) {
                if (items[i].key === key || (items[i].topicId !== undefined && String(items[i].topicId) === String(tid))) {
                    start = i;
                }
            }
            for (var k = start + 1; k < items.length; k++) {
                if (items[k].kind === 'finish' || !this.isDone(items[k], items)) {
                    this.go(k, true);
                    return;
                }
            }
            this.go(items.length - 1, true);
        },

        prev: function() {
            var p = this.player;
            var st = this.state;
            if (st.layer === 'check' && st.qi > 0) {
                st.qi--;
                this.renderCheck();
                return;
            }
            if (st.layer) {
                this.go(Math.max(0, this.model.cur - 1));
                return;
            }
            if (p.currentView === 'slides') {
                var grid = this.screenIn.querySelector('.cc5-prose-grid[data-prose-seq]');
                var acts = this.screenIn.querySelector('.cc5-prose-activities:not(.cc5-prose-hidden)');
                var active = grid ? grid.querySelector('.cc5-prose-active') : null;
                var ai = active ? +active.getAttribute('data-prose-index') : 0;
                var cur = st.peek !== null ? st.peek : (acts ? ai + 1 : ai);
                if (grid && cur > 0) {
                    st.peek = cur - 1;
                    this.sync();
                    this.screenIn.scrollTop = 0;
                    return;
                }
                var realPrev = this.screenIn.querySelector('.cc5-slide-nav [data-action="prev"]');
                if (realPrev && !realPrev.disabled && p.currentSlideIndex > 0) {
                    realPrev.click();
                    return;
                }
            }
            this.go(Math.max(0, this.model.cur - 1));
        },

        go: function(i, force) {
            this.armed = true;
            var items = this.model ? this.model.items : this.items();
            var it = items[i];
            if (!it || (!force && !this.reachable(i, items, this.model.cur))) {
                return;
            }
            var p = this.player;
            this.state.overlay = false;
            this.state.sheet = false;
            this.state.pop = null;
            this.mode();
            if (it.kind === 'check') {
                this.openCheck(it.topicId);
                return;
            }
            if (it.kind === 'finish') {
                this.openLayer('finish');
                return;
            }
            this.state.layer = null;
            this.state.peek = null;
            if (it.kind === 'start') {
                p.currentView = 'topics';
                p.render();
                return;
            }
            if (p.currentView === 'slides' && String(p.currentTopicId) === String(it.topicId) && p.navigateToSlide) {
                p.navigateToSlide(it.index);
                this.sync();
                return;
            }
            p.currentView = 'slides';
            p.currentTopicId = it.topicId;
            p.currentSlideIndex = it.index;
            p.voiceoverPlayed = false;
            p.tutorialShown = true;
            if (p.saveSessionState) {
                p.saveSessionState();
            }
            p.render();
        },

        /* ------------------------------------------------------------------ */
        /* Knowledge checks                                                    */
        /* ------------------------------------------------------------------ */

        openLayer: function(kind) {
            var p = this.player;
            if (p.currentAudio) {
                try {
                    p.currentAudio.pause();
                } catch (e) {
                    // Already gone.
                }
            }
            this.state.layer = kind;
            this.state.peek = null;
            if (kind === 'finish') {
                this.renderFinish();
            }
            this.sync();
            this.layer.focus({preventScroll: true});
        },

        openCheck: function(topicId) {
            this.state.layerTopic = topicId;
            var qs = this.checkQuestions(topicId);
            var firstOpen = 0;
            for (var i = 0; i < qs.length; i++) {
                if (!qs[i].attempt) {
                    firstOpen = i;
                    break;
                }
            }
            this.state.qi = firstOpen;
            this.state.layer = 'check';
            this.renderCheck();
            this.openLayer('check');
        },

        curQuestion: function() {
            return this.checkQuestions(this.state.layerTopic)[this.state.qi];
        },

        renderCheck: function() {
            var self = this;
            var S = this.S;
            var qs = this.checkQuestions(this.state.layerTopic);
            var row = qs[this.state.qi];
            if (!row) {
                return;
            }
            var q = row.question;
            var typeName = S['type_' + q.type] || q.type;
            var pcs = String(row.pc || '').split(',').filter(Boolean);
            var topicTitle = '';
            this.topics().forEach(function(t) {
                if (String(t.id) === String(row.topicid)) {
                    topicTitle = t.title;
                }
            });
            this.layer.innerHTML = '<div class="cc16-pad"><div class="cc16-pad-head"><div class="cc16-eyebrow">' +
                '<span class="cc16-hide-phone">' + esc(this.state.layerTopic === '__final__' ? S.finalCheck : S.knowledgeCheck) +
                ' · </span>' +
                esc(S.questionNofM.replace('{$a->n}', this.state.qi + 1).replace('{$a->m}', qs.length)) +
                ' <span class="cc16-badge cc16-badge--outline cc16-k-check">' + fa(Q.icon(q.type)) + ' ' + esc(typeName) + '</span>' +
                pcs.map(function(c) {
                    return '<span class="cc16-pc">PC ' + esc(c) + '</span>';
                }).join('') + (topicTitle && this.state.layerTopic === '__final__' ? '<span class="cc16-pc">' + esc(topicTitle) +
                '</span>' : '') + '</div><div class="cc16-qdots">' + qs.map(function(x, i) {
                    var a = self.answers[x.id] || (x.attempt ? {fraction: x.attempt.first} : null);
                    return '<span class="' + (i === self.state.qi ? 'is-cur' : a ? (a.fraction >= 1 ? 'is-right' : 'is-wrong') : '') +
                        '"></span>';
                }).join('') + '</div></div><div class="cc16-scroll"><p class="cc16-q-prompt" id="cc16-qprompt">' +
                esc(q.prompt) + '</p><div class="cc16-q-body"></div><div class="cc16-q-fb" aria-live="polite"></div>' +
                '<div class="cc16-q-foot"><span class="cc16-q-hint"></span><span class="cc16-grow"></span>' +
                (q.hint ? '<button type="button" class="cc16-btn cc16-btn--ghost" data-q="hint">' + fa('lightbulb', 'regular') + ' ' +
                esc(S.showHint) + '</button>' : '') + '<button type="button" class="cc16-btn cc16-btn--secondary" data-q="retry" hidden>' +
                fa('rotate-left') + ' ' + esc(S.tryAgain) + '</button><button type="button" class="cc16-btn cc16-btn--primary" ' +
                'data-q="check" disabled>' + esc(S.checkAnswer) + '</button></div></div></div>';
            var body = this.layer.querySelector('.cc16-q-body');
            var check = this.layer.querySelector('[data-q="check"]');
            var r = Q.render(q, body, {S: S, onChange: function() {
                check.disabled = !r.ok();
            }});
            this.qrender = r;
            // Types that are already answerable as shown (ordering, sliders) start enabled.
            check.disabled = !r.ok();
            this.layer.querySelector('.cc16-q-hint').innerHTML = r.instruction ? fa('circle-info') + ' ' + esc(r.instruction) : '';
            var prior = this.answers[row.id];
            if (prior && prior.reveal) {
                r.mark(prior);
                r.lock();
                this.showFeedback(prior, row);
            } else if (row.attempt && !prior) {
                this.layer.querySelector('.cc16-q-fb').innerHTML = '<div class="cc16-alert cc16-alert--info">' + fa('circle-info') +
                    '<div><b>' + esc(S.alreadyAnswered) + '</b>' + esc(S.firstTryScore.replace('{$a}',
                    Math.round(row.attempt.first * 100))) + '</div></div>';
                this.answers[row.id] = {fraction: row.attempt.first, correct: row.attempt.first >= 1, previous: true};
                if ((this.extras.config || {}).retry) {
                    this.layer.querySelector('[data-q="retry"]').hidden = false;
                }
            }
            this.queueSync();
        },

        showFeedback: function(res, row) {
            var S = this.S;
            var full = res.correct;
            var cls = full ? 'success' : res.fraction > 0 ? 'warning' : 'danger';
            var head = full ? S.correct : res.fraction > 0 ? S.partlyRight : S.notQuite;
            // Feedback written as "Correct. ..." would repeat the heading straight above it.
            var said = String(res.feedback || '');
            if (said.toLowerCase().indexOf(String(head).toLowerCase()) === 0) {
                said = said.slice(String(head).length).replace(/^[\s.!:,-]+/, '');
            }
            this.layer.querySelector('.cc16-q-fb').innerHTML = '<div class="cc16-alert cc16-alert--' + cls + '">' +
                fa(full ? 'circle-check' : 'circle-exclamation') + '<div><b>' + esc(head) +
                (res.max > 1 ? ' · ' + res.points + ' / ' + res.max : '') + '</b>' + esc(said) + '</div></div>';
            this.layer.querySelector('[data-q="check"]').hidden = true;
            this.layer.querySelector('[data-q="retry"]').hidden = full || !(this.extras.config || {}).retry;
            this.layer.querySelector('.cc16-q-hint').innerHTML = '';
            var fb = this.layer.querySelector('.cc16-q-fb');
            window.setTimeout(function() {
                fb.scrollIntoView({block: 'nearest'});
            }, 30);
            if (row && !row.attempt) {
                row.attempt = {first: res.fraction, best: res.fraction, count: 1};
            }
        },

        submitAnswer: function() {
            var self = this;
            var row = this.curQuestion();
            var r = this.qrender;
            if (!row || !r || !r.ok()) {
                return;
            }
            var btn = this.layer.querySelector('[data-q="check"]');
            btn.disabled = true;
            r.lock();
            call('extras_submit_answer', {cmid: this.cmid, questionid: row.id, response: JSON.stringify(r.response())})
                .then(function(out) {
                    var res = JSON.parse(out.json);
                    self.answers[row.id] = res;
                    r.mark(res);
                    self.showFeedback(res, row);
                    self.live(res.correct ? self.S.correct : self.S.notQuite);
                    self.sync();
                    var nb = self.root.querySelector('.cc16-next');
                    if (nb) {
                        nb.focus({preventScroll: true});
                    }
                    return null;
                }).catch(function(e) {
                    btn.disabled = false;
                    Notification.exception(e);
                });
        },

        nextQuestion: function() {
            var qs = this.checkQuestions(this.state.layerTopic);
            if (this.state.qi < qs.length - 1) {
                this.state.qi++;
                this.renderCheck();
                this.layer.scrollTop = 0;
                return;
            }
            var tid = this.state.layerTopic;
            this.state.layer = null;
            if (tid === '__final__') {
                this.go(this.items().length - 1, true);
                return;
            }
            this.continueFrom('check:' + tid, tid);
        },

        /* ------------------------------------------------------------------ */
        /* Results                                                             */
        /* ------------------------------------------------------------------ */

        renderFinish: function() {
            var self = this;
            var S = this.S;
            var cfg = this.extras.config || {};
            var all = this.extras.questions || [];
            var got = 0;
            var n = 0;
            var per = {};
            all.forEach(function(q) {
                var a = self.answers[q.id];
                var first = a && !a.previous ? (q.attempt ? q.attempt.first : a.fraction) : (q.attempt ? q.attempt.first : null);
                String(q.pc || '').split(',').filter(Boolean).forEach(function(c) {
                    per[c] = per[c] || [0, 0, 0];
                    per[c][1]++;
                    if (first !== null && first !== undefined) {
                        per[c][0] += first;
                        per[c][2]++;
                    }
                });
                n++;
                if (first !== null && first !== undefined) {
                    got += first;
                }
            });
            var score = n ? Math.round(got / n * 100) : null;
            var pct = this.percent(this.items());
            var pass = cfg.passmark || 80;
            var crit = this.extras.criteria || [];
            var rows = crit.filter(function(c) {
                return per[c.code];
            }).map(function(c) {
                var v = per[c.code];
                var r = v[2] ? Math.round(v[0] / v[1] * 100) : null;
                var col = r === null ? '' : r >= pass ? 'is-good' : 'is-low';
                return '<tr><th scope="row">' + (c.kind === 'pc' ? 'PC ' : '') + esc(c.code) + '</th><td>' + esc(c.text) + '</td><td>' +
                    '<span class="cc16-badge cc16-badge--score ' + col + '">' + (r === null ? esc(S.notYet) : r + '%') + '</span></td></tr>';
            }).join('');
            this.layer.innerHTML = '<div class="cc16-pad"><div class="cc16-pad-head cc16-pad-head--stack"><div class="cc16-eyebrow">' +
                esc(pct >= 100 ? S.moduleComplete : S.yourProgress) + '</div><h2 class="cc16-h2">' + esc(S.yourResults) + '</h2></div>' +
                '<div class="cc16-scroll"><div class="cc16-fin"><div class="cc16-fin-ring"><div class="cc16-ring cc16-ring--lg" ' +
                'role="img" aria-label="' + esc(S.pctComplete.replace('{$a}', pct)) + '">' + this.ring(pct, 72, 8) +
                '<div class="cc16-ring-lbl"><b>' + pct + '%</b><small>' + esc(S.complete) + '</small></div></div>' +
                (score !== null ? '<div class="cc16-fin-score"><span>' + esc(S.firstTryScoreLabel) + '</span><b>' + score + '%</b></div>' +
                '<p>' + esc(score >= pass ? S.metPassMark.replace('{$a}', pass) : S.passMarkIs.replace('{$a}', pass)) + '</p>' : '') +
                '</div><div>' + (rows ? '<table class="cc16-table"><thead><tr><th>' + esc(S.criterion) + '</th><th>' +
                esc(S.whatItCovers) + '</th><th>' + esc(S.score) + '</th></tr></thead><tbody>' + rows + '</tbody></table>' :
                '<div class="cc16-empty">' + fa('clipboard-check') + esc(S.noChecksYet) + '</div>') +
                '<div class="cc16-row"><button type="button" class="cc16-btn cc16-btn--secondary" data-act="review">' +
                fa('rotate-left') + ' ' + esc(S.reviewTopics) + '</button>' + (Object.keys(this.notes).length ?
                '<button type="button" class="cc16-btn cc16-btn--secondary" data-act="notes">' + fa('note-sticky', 'regular') + ' ' +
                esc(S.myNotes) + '</button>' : '') + '</div></div></div></div></div>';
        },

        /* ------------------------------------------------------------------ */
        /* Glossary                                                            */
        /* ------------------------------------------------------------------ */

        glossaryMarks: function() {
            var terms = (this.extras.config || {}).glossary === false ? [] : (this.extras.glossary || []);
            if (!terms.length || this.state.layer || this.player.currentView !== 'slides') {
                return;
            }
            var body = this.screenIn.querySelector('.cc5-slide-body');
            if (!body) {
                return;
            }
            // Each card is shown on its own, so the first use of a term is marked once per card.
            var scopes = Array.prototype.slice.call(body.querySelectorAll('.cc5-prose-card, .cc5-prose-activities'));
            if (!scopes.length) {
                scopes = [body];
            }
            var sorted = terms.map(function(t, i) {
                return [t.term, i];
            }).sort(function(a, b) {
                return b[0].length - a[0].length;
            });
            var escRe = function(s) {
                return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
            };
            scopes.forEach(function(scope) {
                if (scope.getAttribute('data-cc16-gl')) {
                    return;
                }
                scope.setAttribute('data-cc16-gl', '1');
                var used = {};
                var walker = document.createTreeWalker(scope, window.NodeFilter.SHOW_TEXT, {acceptNode: function(n) {
                    var el = n.parentNode;
                    if (!n.nodeValue.trim() || el.closest('button, a, input, select, textarea, script, style, .cc16-gl, ' +
                            '.cc5-decision-challenge, h1, h2, h3, h4')) {
                        return window.NodeFilter.FILTER_REJECT;
                    }
                    return window.NodeFilter.FILTER_ACCEPT;
                }});
                var nodes = [];
                while (walker.nextNode()) {
                    nodes.push(walker.currentNode);
                }
                nodes.forEach(function(node) {
                    sorted.forEach(function(t) {
                        if (used[t[1]] || !node.parentNode) {
                            return;
                        }
                        var re = new RegExp('(^|[^\\w])(' + escRe(t[0]) + ')(?=[^\\w]|$)', 'i');
                        var m = re.exec(node.nodeValue);
                        if (!m) {
                            return;
                        }
                        used[t[1]] = true;
                        var start = m.index + m[1].length;
                        var after = node.splitText(start);
                        after.splitText(m[2].length);
                        var b = document.createElement('button');
                        b.type = 'button';
                        b.className = 'cc16-gl';
                        b.setAttribute('data-gl', t[1]);
                        b.setAttribute('aria-haspopup', 'dialog');
                        b.setAttribute('aria-expanded', 'false');
                        b.textContent = after.nodeValue;
                        after.parentNode.replaceChild(b, after);
                        node = b.nextSibling && b.nextSibling.nodeType === 3 ? b.nextSibling : node;
                    });
                });
            });
        },

        glPop: function(btn) {
            var S = this.S;
            var old = this.root.querySelector('.cc16-glpop');
            if (old) {
                old.remove();
            }
            this.root.querySelectorAll('.cc16-gl[aria-expanded="true"]').forEach(function(b) {
                b.setAttribute('aria-expanded', 'false');
            });
            if (!btn) {
                return;
            }
            var t = this.extras.glossary[+btn.getAttribute('data-gl')];
            if (!t) {
                return;
            }
            this.markTermSeen(t.term);
            btn.setAttribute('aria-expanded', 'true');
            var d = document.createElement('div');
            d.className = 'cc16-glpop';
            d.setAttribute('role', 'dialog');
            d.setAttribute('aria-label', S.glossary + ': ' + t.term);
            d.innerHTML = '<div class="cc16-eyebrow">' + fa('book-open') + ' ' + esc(S.glossary) + '</div><h4>' + esc(t.term) +
                (t.expansion ? ' <small>' + esc(t.expansion) + '</small>' : '') + '</h4><p>' + esc(t.definition) + '</p>' +
                (t.example ? '<div class="cc16-glpop-ex">' + esc(t.example) + '</div>' : '') + '<div class="cc16-row">' +
                ((this.extras.config || {}).notes !== false ? '<button type="button" class="cc16-btn cc16-btn--secondary cc16-btn--sm" ' +
                'data-glnote="' + btn.getAttribute('data-gl') + '">' + fa('note-sticky', 'regular') + ' ' + esc(S.addToNotes) +
                '</button>' : '') + '<button type="button" class="cc16-btn cc16-btn--ghost cc16-btn--sm" data-act="gloss">' +
                fa('list') + ' ' + esc(S.allTerms) + '</button></div>';
            this.root.appendChild(d);
            var pr = this.root.getBoundingClientRect();
            var br = btn.getBoundingClientRect();
            var x = Math.min(Math.max(12, br.left - pr.left - 20), pr.width - d.offsetWidth - 12);
            var y = br.bottom - pr.top + 8;
            if (y + d.offsetHeight > pr.height - 12) {
                y = br.top - pr.top - d.offsetHeight - 8;
            }
            d.style.left = x + 'px';
            d.style.top = Math.max(8, y) + 'px';
            var f = d.querySelector('button');
            if (f) {
                f.focus({preventScroll: true});
            }
        },

        markTermSeen: function(term) {
            var seen = this.extras.glossaryviewed || (this.extras.glossaryviewed = []);
            if (seen.indexOf(term) < 0) {
                seen.push(term);
                call('extras_log_term', {cmid: this.cmid, term: term}).catch(function() {
                    return null;
                });
            }
        },

        /* ------------------------------------------------------------------ */
        /* Drawers: glossary, notes, transcript                               */
        /* ------------------------------------------------------------------ */

        screenKey: function() {
            var it = this.model.items[this.model.cur];
            return {key: it.key, title: it.title};
        },

        drawer: function(refresh) {
            var S = this.S;
            var self = this;
            var old = this.root.querySelector('.cc16-drawer');
            var kind = this.state.drawer;
            if (refresh && old && old.getAttribute('data-kind') === 'notes' && old.contains(document.activeElement)) {
                // Never redraw under a learner who is typing.
                var keyNow = this.screenKey().key;
                if (old.getAttribute('data-key') === keyNow) {
                    return;
                }
            }
            if (old) {
                old.remove();
            }
            if (!kind || !this.model) {
                return;
            }
            var h = '';
            var d = document.createElement('aside');
            d.className = 'cc16-drawer';
            d.setAttribute('data-kind', kind);
            if (kind === 'gloss') {
                var q = (this.state.glq || '').toLowerCase();
                var seen = this.extras.glossaryviewed || [];
                var list = (this.extras.glossary || []).filter(function(t) {
                    return !q || (t.term + ' ' + (t.expansion || '') + ' ' + t.definition).toLowerCase().indexOf(q) > -1;
                });
                var L = '';
                h = '<header><h3>' + fa('book-open') + ' ' + esc(S.glossary) + '</h3><span class="cc16-badge">' +
                    esc(S.lookedUpNofM.replace('{$a->n}', seen.length).replace('{$a->m}', (this.extras.glossary || []).length)) +
                    '</span><button type="button" class="cc16-btn cc16-btn--ghost cc16-btn--icon cc16-btn--sm" data-act="closeDrawer" ' +
                    'aria-label="' + esc(S.close) + '">' + fa('xmark') + '</button></header><div class="cc16-dbody"><div class="cc16-search">' +
                    fa('magnifying-glass') + '<input type="search" class="cc16-field" id="cc16-glq-' + this.cmid + '" value="' +
                    esc(this.state.glq) + '" placeholder="' + esc(S.searchTerms) + '" aria-label="' + esc(S.searchTerms) + '"></div>' +
                    (list.length ? list.map(function(t) {
                        var l = t.term.charAt(0).toUpperCase();
                        var sep = l !== L ? '<div class="cc16-gl-letter">' + esc(l) + '</div>' : '';
                        L = l;
                        return sep + '<div class="cc16-gl-item"><b>' + esc(t.term) + (seen.indexOf(t.term) > -1 ? ' ' + fa('circle-check') :
                            '') + '</b>' + (t.expansion ? '<p class="cc16-gl-exp">' + esc(t.expansion) + '</p>' : '') + '<p>' +
                            esc(t.definition) + '</p></div>';
                    }).join('') : '<div class="cc16-empty">' + fa('magnifying-glass') + esc(S.noTermsMatch) + '</div>') + '</div>';
            } else if (kind === 'notes') {
                var sk = this.screenKey();
                var cur = this.notes[sk.key] || {};
                var keys = Object.keys(this.notes);
                var bms = keys.filter(function(k) {
                    return self.notes[k].bookmarked;
                });
                var notes = keys.filter(function(k) {
                    return self.notes[k].note;
                });
                var idx = {};
                this.model.items.forEach(function(it, i) {
                    idx[it.key] = i;
                });
                var card = function(k, star) {
                    var n = self.notes[k];
                    return '<button type="button" class="cc16-note-card" data-go="' + (idx[k] !== undefined ? idx[k] : 0) + '"><b>' +
                        (star ? fa('star') : '') + '<span>' + esc(n.title || k) + '</span></b>' + (n.note && !star ? '<p>' + esc(n.note) +
                        '</p>' : '') + '</button>';
                };
                d.setAttribute('data-key', sk.key);
                h = '<header><h3>' + fa('note-sticky', 'regular') + ' ' + esc(S.myNotes) + '</h3><button type="button" ' +
                    'class="cc16-btn cc16-btn--ghost cc16-btn--icon cc16-btn--sm" data-act="closeDrawer" aria-label="' + esc(S.close) +
                    '">' + fa('xmark') + '</button></header><div class="cc16-dbody"><div class="cc16-note-cur"><div class="cc16-note-top"><b>' +
                    esc(S.thisScreen.replace('{$a}', sk.title)) + '</b><button type="button" class="cc16-btn cc16-btn--ghost cc16-btn--icon ' +
                    'cc16-btn--sm cc16-star" data-act="bookmark" aria-pressed="' + !!cur.bookmarked + '" aria-label="' +
                    esc(cur.bookmarked ? S.removeBookmark : S.bookmarkScreen) + '">' + fa('star', cur.bookmarked ? 'solid' : 'regular') +
                    '</button></div><textarea class="cc16-note-area" id="cc16-note-' + this.cmid + '" aria-label="' + esc(S.noteForScreen) +
                    '" placeholder="' + esc(S.notePlaceholder) + '" maxlength="4000">' + esc(cur.note || '') + '</textarea>' +
                    '<div class="cc16-note-status" aria-live="polite"></div></div><div class="cc16-sec-h"><span>' + esc(S.bookmarks) +
                    '</span><span>' + bms.length + '</span></div>' + (bms.length ? '<div class="cc16-note-list">' + bms.map(function(k) {
                        return card(k, true);
                    }).join('') + '</div>' : '<div class="cc16-empty">' + fa('star', 'regular') + esc(S.noBookmarks) + '</div>') +
                    '<div class="cc16-sec-h"><span>' + esc(S.allNotes) + '</span><span>' + notes.length + '</span></div>' +
                    (notes.length ? '<div class="cc16-note-list">' + notes.map(function(k) {
                        return card(k, false);
                    }).join('') + '</div>' : '<div class="cc16-empty">' + fa('note-sticky', 'regular') + esc(S.noNotes) + '</div>') +
                    '</div><footer><span class="cc16-small">' + fa('lock') + ' ' + esc(S.notesPrivate) + '</span><span class="cc16-grow">' +
                    '</span><button type="button" class="cc16-btn cc16-btn--secondary cc16-btn--sm" data-act="copyNotes"' +
                    (notes.length ? '' : ' disabled') + '>' + fa('copy', 'regular') + ' ' + esc(S.copyAll) + '</button></footer>';
            } else if (kind === 'trans') {
                var paras = Array.prototype.map.call(this.screenIn.querySelectorAll('.cc5-slide-body .cc5-card h4, ' +
                    '.cc5-slide-body .cc5-card p'), function(n) {
                    return [n.tagName, n.textContent.trim()];
                }).filter(function(x) {
                    return x[1];
                });
                var line = this.captionLine();
                h = '<header><h3>' + fa('closed-captioning') + ' ' + esc(S.transcript) + '</h3><button type="button" ' +
                    'class="cc16-btn cc16-btn--ghost cc16-btn--icon cc16-btn--sm" data-act="closeDrawer" aria-label="' + esc(S.close) +
                    '">' + fa('xmark') + '</button></header><div class="cc16-dbody cc16-trans">' + (paras.length ? paras.map(function(x) {
                        return x[0] === 'H4' ? '<h4>' + esc(x[1]) + '</h4>' : '<p data-line' + (line && x[1].indexOf(line) > -1 ?
                            ' class="is-on"' : '') + '>' + esc(x[1]) + '</p>';
                    }).join('') : '<div class="cc16-empty">' + esc(S.noTranscript) + '</div>') + '</div>';
            }
            d.innerHTML = h;
            this.root.appendChild(d);
        },

        saveNote: function(patch) {
            var self = this;
            var sk = this.screenKey();
            var n = Object.assign({key: sk.key, title: sk.title, note: '', bookmarked: 0}, this.notes[sk.key] || {}, patch);
            if (!n.note && !n.bookmarked) {
                delete this.notes[sk.key];
            } else {
                this.notes[sk.key] = n;
            }
            window.clearTimeout(this.noteTimer);
            var status = this.root.querySelector('.cc16-note-status');
            if (status) {
                status.textContent = this.S.saving;
            }
            this.noteTimer = window.setTimeout(function() {
                call('extras_save_note', {cmid: self.cmid, screenkey: n.key, title: n.title, note: n.note || '',
                    bookmarked: !!n.bookmarked}).then(function() {
                    var st = self.root.querySelector('.cc16-note-status');
                    if (st) {
                        st.innerHTML = fa('check') + ' ' + esc(self.S.saved);
                    }
                    self.top();
                    self.menu();
                    return null;
                }).catch(function(e) {
                    var st = self.root.querySelector('.cc16-note-status');
                    if (st) {
                        st.textContent = self.S.notSaved;
                    }
                    window.console.error(e);
                });
            }, patch.bookmarked !== undefined ? 0 : 700);
        },

        /* ------------------------------------------------------------------ */
        /* Pop-overs: options, teacher tools, shortcuts                       */
        /* ------------------------------------------------------------------ */

        pop: function() {
            var S = this.S;
            var old = this.root.querySelector('.cc16-pop');
            if (old) {
                old.remove();
            }
            if (!this.state.pop) {
                return;
            }
            var o = this.opts;
            var seg = function(key, label, vals, current) {
                return '<div class="cc16-opt-row"><b>' + esc(label) + '</b><div class="cc16-seg" role="group" aria-label="' + esc(label) +
                    '">' + vals.map(function(v) {
                        return '<button type="button" data-' + key + '="' + v[0] + '" aria-pressed="' + (String(current) === String(v[0])) +
                            '">' + esc(v[1]) + '</button>';
                    }).join('') + '</div></div>';
            };
            var sw = function(key, label, small) {
                return '<div class="cc16-opt-row cc16-opt-row--sw"><span><b>' + esc(label) + '</b><small>' + esc(small) + '</small></span>' +
                    '<button type="button" class="cc16-switch" role="switch" aria-checked="' + !!o[key] + '" data-opt="' + key +
                    '" aria-label="' + esc(label) + '"></button></div>';
            };
            var h = '';
            if (this.state.pop === 'opts') {
                h = '<h3>' + esc(S.yourOptions) + '<button type="button" class="cc16-btn cc16-btn--ghost cc16-btn--icon cc16-btn--sm" ' +
                    'data-act="closePop" aria-label="' + esc(S.close) + '">' + fa('xmark') + '</button></h3>' +
                    seg('opttext', S.textSize, [['md', S.textDefault], ['lg', S.textLarge], ['xl', S.textXl]], o.text) +
                    seg('opttheme', S.appearance, [['auto', S.matchMoodle], ['light', S.light], ['dark', S.dark]], o.theme) +
                    (this.player && this.player.voiceoverEnabled ? seg('speed', S.narrationSpeed, [[0.75, '0.75×'], [1, '1×'],
                        [1.25, '1.25×'], [1.5, '1.5×'], [2, '2×']], this.state.speed) +
                        sw('captions', S.captions, S.captionsHelp) : '') +
                    sw('readable', S.easierReading, S.easierReadingHelp) + sw('calm', S.reduceMotion, S.reduceMotionHelp) +
                    '<div class="cc16-opt-row cc16-row">' + ((this.extras.glossary || []).length ? '<button type="button" ' +
                    'class="cc16-btn cc16-btn--secondary cc16-btn--sm" data-act="gloss">' + fa('book-open') + ' ' + esc(S.glossary) +
                    '</button>' : '') + '<button type="button" class="cc16-btn cc16-btn--secondary cc16-btn--sm" data-act="trans">' +
                    fa('closed-captioning') + ' ' + esc(S.transcript) + '</button><button type="button" class="cc16-btn cc16-btn--ghost ' +
                    'cc16-btn--sm" data-act="keys">' + fa('keyboard', 'regular') + ' ' + esc(S.shortcuts) + '</button></div>';
            } else if (this.state.pop === 'keys') {
                h = '<h3>' + esc(S.shortcuts) + '<button type="button" class="cc16-btn cc16-btn--ghost cc16-btn--icon cc16-btn--sm" ' +
                    'data-act="closePop" aria-label="' + esc(S.close) + '">' + fa('xmark') + '</button></h3><div class="cc16-keys">' +
                    [['→', S.next], ['←', S.back], ['K', S.playPause], ['M', S.contents], ['N', S.myNotes],
                        ['G', S.glossary], ['T', S.transcript], ['C', S.captions], ['?', S.shortcuts], ['Esc', S.close]]
                        .map(function(k) {
                            return '<kbd>' + esc(k[0]) + '</kbd><span>' + esc(k[1]) + '</span>';
                        }).join('') + '</div>';
            } else if (this.state.pop === 'teacher') {
                var editBtn = this.screenIn.querySelector('.cc5-edit-slide-btn');
                h = '<h3>' + esc(S.teacherTools) + '<button type="button" class="cc16-btn cc16-btn--ghost cc16-btn--icon cc16-btn--sm" ' +
                    'data-act="closePop" aria-label="' + esc(S.close) + '">' + fa('xmark') + '</button></h3><div class="cc16-menu-list">' +
                    (editBtn ? '<button type="button" data-act="editScreen">' + fa('pen') + '<span><b>' + esc(S.editScreen) + '</b><small>' +
                    esc(S.editScreenHelp) + '</small></span></button>' : '') +
                    (this.cfg.urls.checks ? '<a href="' + esc(this.cfg.urls.checks) + '">' + fa('list-check') + '<span><b>' +
                    esc(S.checksAndGlossary) + '</b><small>' + esc(S.checksAndGlossaryHelp) + '</small></span></a>' : '') +
                    (this.cfg.urls.insights ? '<a href="' + esc(this.cfg.urls.insights) + '">' + fa('chart-column') + '<span><b>' +
                    esc(S.classInsights) + '</b><small>' + esc(S.classInsightsHelp) + '</small></span></a>' : '') +
                    (this.cfg.urls.builder ? '<a href="' + esc(this.cfg.urls.builder) + '">' + fa('wand-magic-sparkles') + '<span><b>' +
                    esc(S.openBuilder) + '</b><small>' + esc(S.openBuilderHelp) + '</small></span></a>' : '') +
                    (!editBtn && this.cfg.canManage ? '<p class="cc16-small">' + esc(S.turnEditingOn) + '</p>' : '') + '</div>';
            }
            var d = document.createElement('div');
            d.className = 'cc16-pop';
            d.setAttribute('role', 'dialog');
            d.innerHTML = h;
            this.root.appendChild(d);
        },

        /* ------------------------------------------------------------------ */
        /* Celebrations                                                        */
        /* ------------------------------------------------------------------ */

        celebrateIfNeeded: function(items) {
            var self = this;
            if (!this.extrasReady) {
                return;
            }
            var doneTopics = {};
            this.topics().forEach(function(t) {
                var mine = items.filter(function(it) {
                    return String(it.topicId) === String(t.id);
                });
                doneTopics[t.id] = mine.length > 0 && mine.every(function(it) {
                    return self.isDone(it, items);
                });
            });
            // Celebrate only what the learner finishes in this visit, never what loads as already done.
            if (this.prevDone && this.armed) {
                Object.keys(doneTopics).forEach(function(id) {
                    if (doneTopics[id] && !self.prevDone[id]) {
                        var ti = 0;
                        self.topics().forEach(function(t, i) {
                            if (String(t.id) === String(id)) {
                                ti = i;
                            }
                        });
                        self.celebrate(self.S.topicNComplete.replace('{$a}', ti + 1), self.topics()[ti].title, false);
                    }
                });
            }
            this.prevDone = doneTopics;
        },

        celebrate: function(title, sub, big) {
            var self = this;
            if ((this.extras.config || {}).celebrate === false) {
                return;
            }
            var old = this.root.querySelector('.cc16-toast');
            if (old) {
                old.remove();
            }
            var t = document.createElement('div');
            t.className = 'cc16-toast';
            t.setAttribute('role', 'status');
            t.innerHTML = '<span class="cc16-toast-ic">' + fa(big ? 'trophy' : 'flag-checkered') + '</span><span><b>' + esc(title) +
                '</b><small>' + esc(sub || '') + '</small></span>';
            this.root.appendChild(t);
            window.setTimeout(function() {
                t.remove();
            }, 3800);
            if (this.opts.calm || (window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches)) {
                return;
            }
            var c = document.createElement('div');
            c.className = 'cc16-confetti';
            var cols = [getComputedStyle(this.root).getPropertyValue('--cc16-strong'), '#f0ad4e', '#0f6cbf', '#6f42c1', '#357a32'];
            for (var k = 0; k < (big ? 120 : 60); k++) {
                var i = document.createElement('i');
                i.style.left = Math.random() * 100 + '%';
                i.style.background = cols[k % cols.length];
                i.style.setProperty('--dy', (300 + Math.random() * 500) + 'px');
                i.style.setProperty('--dx', (Math.random() * 160 - 80) + 'px');
                i.style.setProperty('--r', (Math.random() * 720) + 'deg');
                i.style.animationDelay = Math.random() * 0.4 + 's';
                c.appendChild(i);
            }
            this.root.appendChild(c);
            window.setTimeout(function() {
                c.remove();
            }, 2600);
            self.live(title);
        },

        live: function(text) {
            var l = this.root.querySelector('.cc16-live');
            l.textContent = '';
            window.setTimeout(function() {
                l.textContent = text;
            }, 50);
        },

        /* ------------------------------------------------------------------ */
        /* Events                                                              */
        /* ------------------------------------------------------------------ */

        onClick: function(e) {
            var self = this;
            var t = e.target;
            var p = this.player;
            if (!p) {
                return;
            }
            var opt = t.closest('[data-opt],[data-opttext],[data-opttheme],[data-speed]');
            if (opt && opt.closest('.cc16-pop')) {
                if (opt.hasAttribute('data-opt')) {
                    var k = opt.getAttribute('data-opt');
                    this.opts[k] = !this.opts[k];
                } else if (opt.hasAttribute('data-opttext')) {
                    this.opts.text = opt.getAttribute('data-opttext');
                } else if (opt.hasAttribute('data-opttheme')) {
                    this.opts.theme = opt.getAttribute('data-opttheme');
                } else {
                    this.state.speed = +opt.getAttribute('data-speed');
                    LS.set('speed', this.state.speed);
                }
                this.applyOpts();
                var sel = '[' + opt.getAttributeNames().filter(function(n) {
                    return n.indexOf('data-') === 0;
                })[0] + '="' + (opt.getAttribute('data-opt') || opt.getAttribute('data-opttext') || opt.getAttribute('data-opttheme') ||
                    opt.getAttribute('data-speed')) + '"]';
                this.pop();
                this.bar();
                var f = this.root.querySelector('.cc16-pop ' + sel);
                if (f) {
                    f.focus({preventScroll: true});
                }
                return;
            }
            if (this.state.pop && !t.closest('.cc16-pop') && !t.closest('[data-act="opts"],[data-act="teacher"]')) {
                this.state.pop = null;
                this.pop();
                this.top();
            }
            var gl = t.closest('.cc16-gl');
            if (gl) {
                e.preventDefault();
                e.stopPropagation();
                this.glPop(gl.getAttribute('aria-expanded') === 'true' ? null : gl);
                return;
            }
            var gn = t.closest('[data-glnote]');
            if (gn) {
                var term = this.extras.glossary[+gn.getAttribute('data-glnote')];
                var curNote = (this.notes[this.screenKey().key] || {}).note || '';
                this.saveNote({note: (curNote ? curNote + '\n\n' : '') + term.term + ': ' + term.definition});
                this.glPop(null);
                this.state.drawer = 'notes';
                this.drawer();
                this.top();
                return;
            }
            if (!t.closest('.cc16-glpop')) {
                this.glPop(null);
            }
            var q = t.closest('[data-q]');
            if (q && this.layer.contains(q)) {
                var what = q.getAttribute('data-q');
                if (what === 'check') {
                    this.submitAnswer();
                } else if (what === 'retry') {
                    var row = this.curQuestion();
                    delete this.answers[row.id];
                    row.attempt = row.attempt || null;
                    var keep = row.attempt;
                    row.attempt = null;
                    this.renderCheck();
                    row.attempt = keep;
                } else if (what === 'hint') {
                    var hintEl = this.layer.querySelector('.cc16-q-hint');
                    hintEl.innerHTML = fa('lightbulb') + ' ' + esc(this.curQuestion().question.hint);
                    q.hidden = true;
                }
                return;
            }
            var go = t.closest('[data-go]');
            if (go && this.root.contains(go)) {
                if (go.getAttribute('aria-disabled') === 'true') {
                    return;
                }
                this.go(+go.getAttribute('data-go'));
                return;
            }
            var a = t.closest('[data-act]');
            if (!a || !this.root.contains(a)) {
                return;
            }
            var act = a.getAttribute('data-act');
            var cl = this.root.classList;
            switch (act) {
                case 'next':
                    this.next();
                    break;
                case 'prev':
                    this.prev();
                    break;
                case 'play':
                    var aud = p.currentAudio;
                    if (aud && !aud.paused) {
                        var pb = this.screenIn.querySelector('.cc5-voiceover-pause-btn');
                        if (pb) {
                            pb.click();
                        } else {
                            aud.pause();
                        }
                    } else {
                        var vb = this.screenIn.querySelector('.cc5-voiceover-btn-large');
                        if (aud && aud.paused && aud.currentTime > 0 && !aud.ended) {
                            aud.play();
                            p._narrationActive = true;
                        } else if (vb && !vb.disabled) {
                            vb.click();
                        }
                    }
                    window.setTimeout(function() {
                        self.bar();
                    }, 100);
                    break;
                case 'speed':
                    var speeds = [0.75, 1, 1.25, 1.5, 2];
                    this.state.speed = speeds[(speeds.indexOf(this.state.speed) + 1) % speeds.length];
                    LS.set('speed', this.state.speed);
                    this.bar();
                    break;
                case 'mute':
                    if (p.toggleVoiceoverMute) {
                        p.toggleVoiceoverMute();
                    }
                    this.sync();
                    break;
                case 'fullscreen':
                    if (document.fullscreenElement) {
                        document.exitFullscreen();
                    } else {
                        this.root.requestFullscreen().catch(function() {
                            return null;
                        });
                    }
                    break;
                case 'opts':
                case 'teacher':
                case 'keys':
                    this.state.pop = this.state.pop === act ? null : act;
                    this.pop();
                    this.top();
                    var first = this.root.querySelector('.cc16-pop button, .cc16-pop a');
                    if (first) {
                        first.focus({preventScroll: true});
                    }
                    break;
                case 'closePop':
                    this.state.pop = null;
                    this.pop();
                    this.top();
                    break;
                case 'editScreen':
                    var eb = this.screenIn.querySelector('.cc5-edit-slide-btn');
                    this.state.pop = null;
                    this.pop();
                    if (eb) {
                        eb.click();
                    }
                    break;
                case 'gloss':
                case 'notes':
                case 'trans':
                    var kind = act;
                    this.state.drawer = this.state.drawer === kind ? null : kind;
                    this.state.pop = null;
                    this.pop();
                    this.glPop(null);
                    this.drawer();
                    this.top();
                    var focusEl = this.root.querySelector('.cc16-drawer textarea, .cc16-drawer input, .cc16-drawer button');
                    if (focusEl) {
                        focusEl.focus({preventScroll: true});
                    }
                    break;
                case 'closeDrawer':
                    this.state.drawer = null;
                    this.drawer();
                    this.top();
                    break;
                case 'bookmark':
                    var curN = this.notes[this.screenKey().key] || {};
                    this.saveNote({bookmarked: curN.bookmarked ? 0 : 1});
                    this.drawer();
                    this.menu();
                    break;
                case 'copyNotes':
                    var txt = (this.cfg.activityName || '') + '\n\n' + Object.keys(this.notes).filter(function(k2) {
                        return self.notes[k2].note;
                    }).map(function(k2) {
                        return self.notes[k2].title + '\n' + self.notes[k2].note;
                    }).join('\n\n');
                    var done = function() {
                        a.innerHTML = fa('check') + ' ' + esc(self.S.copied);
                    };
                    if (navigator.clipboard) {
                        navigator.clipboard.writeText(txt).then(done, done);
                    }
                    break;
                case 'hideMenu':
                    if (cl.contains('cc16--phone')) {
                        this.state.sheet = false;
                    } else if (cl.contains('cc16--mid')) {
                        this.state.overlay = false;
                    } else {
                        this.state.collapsed = true;
                        LS.set('collapsed', true);
                    }
                    this.mode();
                    break;
                case 'showMenu':
                    if (cl.contains('cc16--phone')) {
                        this.state.sheet = true;
                    } else if (cl.contains('cc16--mid')) {
                        this.state.overlay = true;
                    } else {
                        this.state.collapsed = false;
                        LS.set('collapsed', false);
                    }
                    this.mode();
                    this.menu();
                    var curRow = this.root.querySelector('.cc16-m-panel [aria-current]');
                    if (curRow && (this.state.sheet || this.state.overlay)) {
                        curRow.focus({preventScroll: true});
                    }
                    break;
                case 'closeMenu':
                    this.state.sheet = false;
                    this.state.overlay = false;
                    this.mode();
                    break;
                case 'review':
                    this.state.layer = null;
                    this.go(0, true);
                    break;
            }
        },

        onInput: function(e) {
            var t = e.target;
            if (t.classList.contains('cc16-note-area')) {
                this.saveNote({note: t.value});
            } else if (t.type === 'search' && t.closest('.cc16-drawer')) {
                this.state.glq = t.value;
                var pos = t.selectionStart;
                this.drawer();
                var f = this.root.querySelector('.cc16-drawer input[type=search]');
                if (f) {
                    f.focus();
                    f.setSelectionRange(pos, pos);
                }
            }
        },

        onKey: function(e) {
            if (!this.player || !this.root.isConnected) {
                return;
            }
            var t = e.target;
            var typing = /INPUT|SELECT|TEXTAREA/.test(t.tagName) || t.isContentEditable;
            if (document.querySelector('.modal.show, .cc5-modal-overlay, .cc5-edit-modal')) {
                return;
            }
            if (e.key === 'Escape') {
                if (this.root.querySelector('.cc16-glpop')) {
                    this.glPop(null);
                } else if (this.state.pop) {
                    this.state.pop = null;
                    this.pop();
                    this.top();
                } else if (this.state.drawer) {
                    this.state.drawer = null;
                    this.drawer();
                    this.top();
                } else if (this.state.sheet || this.state.overlay) {
                    this.state.sheet = false;
                    this.state.overlay = false;
                    this.mode();
                }
                return;
            }
            if (typing || e.altKey || e.ctrlKey || e.metaKey) {
                return;
            }
            // Only when the player is what the learner is working in.
            if (!this.root.contains(t) && t !== document.body) {
                return;
            }
            var k = e.key;
            if (k === 'ArrowRight') {
                var nb = this.root.querySelector('.cc16-next');
                if (nb && !nb.disabled) {
                    e.preventDefault();
                    this.next();
                }
            } else if (k === 'ArrowLeft') {
                e.preventDefault();
                this.prev();
            } else if (k === 'm' || k === 'M') {
                var cl = this.root.classList;
                var hidden = cl.contains('cc16--collapsed') || cl.contains('cc16--mid') && !this.state.overlay ||
                    cl.contains('cc16--phone') && !this.state.sheet;
                this.onClick({target: this.root.querySelector(hidden ? '[data-act="showMenu"]' : '[data-act="hideMenu"]')});
            } else if (k === 'n' || k === 'N') {
                this.state.drawer = this.state.drawer === 'notes' ? null : 'notes';
                this.drawer();
                this.top();
            } else if (k === 'g' || k === 'G') {
                this.state.drawer = this.state.drawer === 'gloss' ? null : 'gloss';
                this.drawer();
                this.top();
            } else if (k === 't' || k === 'T') {
                this.state.drawer = this.state.drawer === 'trans' ? null : 'trans';
                this.drawer();
                this.top();
            } else if (k === 'c' || k === 'C') {
                this.opts.captions = !this.opts.captions;
                this.applyOpts();
                this.lastAudioKey = '';
            } else if (k === 'k' || k === 'K') {
                var pb = this.root.querySelector('[data-act="play"]:not(:disabled)');
                if (pb) {
                    pb.click();
                }
            } else if (k === '?') {
                this.state.pop = this.state.pop === 'keys' ? null : 'keys';
                this.pop();
            }
        }
    };

    return {
        /**
         * Build the shell around player5's container. Call before the Player is constructed.
         *
         * @param {jQuery} $container
         * @param {Object} cfg
         * @return {Shell}
         */
        mount: function($container, cfg) {
            return new Shell($container, cfg);
        },
        strongShade: strongShade
    };
});
