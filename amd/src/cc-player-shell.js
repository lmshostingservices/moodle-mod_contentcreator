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
define(['core/ajax', 'core/notification', 'mod_contentcreator/cc-questions', 'mod_contentcreator/cc-sfx',
    'mod_contentcreator/cc-time-estimate', 'mod_contentcreator/cc-icons'],
    function(Ajax, Notification, Q, Sfx, Time, Icons) {
    'use strict';

    var esc = Q.esc;
    var fa = function(name, style) {
        return '<i class="fa-' + (style || 'solid') + ' fa-' + name + '" aria-hidden="true"></i>';
    };
    /**
     * v16.0.1: split narration text into sentences without breaking after "Mr." or "e.g.",
     * so a caption never stops part-way through a name.
     *
     * @param {String} text
     * @return {Array}
     */
    var splitSentences = function(text) {
        var t = String(text || '').replace(/\s+/g, ' ').trim();
        var out = [];
        var re = /[.!?]["'\u201d\u2019)]*\s+(?=["'\u201c\u2018(]?[A-Z0-9])/g;
        var start = 0;
        var m;
        while ((m = re.exec(t)) !== null) {
            if (/(?:^|\s)(?:Mr|Mrs|Ms|Dr|St|Prof|Sr|Jr|No|vs|etc|e\.g|i\.e|approx)$/i.test(t.slice(start, m.index))) {
                continue;
            }
            // 16.4.19: keep everything the match consumed up to the space, so a closing quote or bracket after the full
            // stop stays with its sentence ("...spot on.”"). It used to keep only the full stop and drop the quote.
            out.push(t.slice(start, m.index + m[0].length).trim());
            start = m.index + m[0].length;
        }
        if (start < t.length) {
            out.push(t.slice(start).trim());
        }
        return out.filter(Boolean);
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

    /**
     * The live Moodle site theme's own primary colour, read off the page itself (same
     * technique builder.js's getMoodlePrimaryColor() already uses for the wizard's header-colour
     * default) - used ONLY as the fallback when a course has no explicit brandcolour set, so the
     * player's accent follows the real site theme instead of always defaulting to a fixed blue.
     * Returns '' (never a made-up colour) when nothing can be read, so callers fall through to
     * the existing hardcoded CSS default unchanged.
     *
     * @return {String}
     */
    var getLiveThemePrimaryColor = function() {
        try {
            var cs = getComputedStyle(document.documentElement);
            var primary = (cs.getPropertyValue('--primary') || '').trim();
            if (/^#[0-9A-Fa-f]{6}$/.test(primary)) {
                return primary;
            }
            primary = (cs.getPropertyValue('--bs-primary') || '').trim();
            if (/^#[0-9A-Fa-f]{6}$/.test(primary)) {
                return primary;
            }
            var tempBtn = document.createElement('button');
            tempBtn.className = 'btn btn-primary';
            tempBtn.style.display = 'none';
            document.body.appendChild(tempBtn);
            var bg = getComputedStyle(tempBtn).backgroundColor;
            document.body.removeChild(tempBtn);
            var m = /rgb\((\d+),\s*(\d+),\s*(\d+)\)/.exec(bg || '');
            if (m) {
                return '#' + [m[1], m[2], m[3]].map(function(v) {
                    var h = parseInt(v, 10).toString(16);
                    return h.length === 1 ? '0' + h : h;
                }).join('');
            }
        } catch (e) {
            // Ignore errors; caller falls through to the hardcoded CSS default.
        }
        return '';
    };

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
            peek: null, drawer: null, pop: null, glq: '', speed: LS.get('speed') || 1, trans: false, lastKey: '',
            open: {}, goCard: null, review: false
        };
        this.opts = Object.assign({text: 'md', theme: 'auto', captions: null, readable: false, calm: false},
            LS.get('opts:' + this.cmid) || {});
        this.notes = {};
        this.answers = {};
        // v16.0.3: topics a learner is going over again ("must pass each topic"), with the
        // screens seen and questions answered in this round.
        this.rounds = LS.get('rounds:' + this.cmid + ':' + (cfg.userid || 0)) || {};
        // A teacher sent this learner back through a topic: start a fresh round with the screens unseen.
        var sb = this;
        (cfg.sendBack || []).forEach(function(tid) {
            var old = sb.rounds[tid];
            sb.rounds[tid] = {n: (old && old.n ? old.n : 1) + 1, seen: {}, answered: {}, sentBack: true};
        });
        if ((cfg.sendBack || []).length) {
            LS.set('rounds:' + this.cmid + ':' + (cfg.userid || 0), this.rounds);
        }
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
            root.className = 'cc16 mds-premium cc16--loading';
            root.id = 'cc16';
            root.setAttribute('data-cmid', this.cmid);
            root.innerHTML =
                '<aside class="cc16-menu" aria-label="' + esc(S.contents) + '"><div class="cc16-m-handle" aria-hidden="true">' +
                '</div><nav class="cc16-m-panel" aria-label="' + esc(S.lessonContents) + '"></nav><div class="cc16-m-strip"></div>' +
                '</aside><div class="cc16-scrim" data-act="closeMenu"></div><header class="cc16-top"></header>' +
                '<main class="cc16-stage"><div class="cc16-screen"><div class="cc16-skel" aria-hidden="true"><i></i><i></i><i></i>' +
                '<i></i><i></i></div><div class="cc16-screen-in"></div>' +
                '<section class="cc16-layer" hidden tabindex="-1"></section><div class="cc16-caption" aria-hidden="true" hidden>' +
                '<span></span></div></div></main><footer class="cc16-bar"></footer><div class="cc16-live sr-only" ' +
                'aria-live="polite"></div>';
            var host = $container[0];
            host.parentNode.insertBefore(root, host);
            root.querySelector('.cc16-screen-in').appendChild(host);
            this.root = root;
            this.screenIn = root.querySelector('.cc16-screen-in');
            this.layer = root.querySelector('.cc16-layer');
            // 24 Dec 2026 (Jamie): when a course has no explicit brand colour, the player now
            // follows the SITE's own live theme colour (same read technique builder.js already
            // uses) instead of always defaulting to a fixed blue - this is what makes hover and
            // every other --cc16-accent/--cc16-strong-derived colour match the site, magenta
            // included, rather than a hardcoded brand that happens to also be blue.
            this.applyBrand(this.cfg.brandcolour || getLiveThemePrimaryColor());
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
            // v16.0.5: re-fit when the page around the player changes (a theme top bar or drawer
            // sliding in or out), so nothing of the page covers the player or pushes it off screen.
            var refit = function() {
                window.clearTimeout(self.refitT);
                self.refitT = window.setTimeout(function() {
                    var was = self.frameh;
                    var top = self.navh;
                    self.fit();
                    if (self.frameh !== was || self.navh !== top) {
                        self.scrollIntoPlace(true);
                    }
                }, 60);
            };
            if (window.ResizeObserver) {
                var ro = new window.ResizeObserver(refit);
                ro.observe(document.body);
                var sc0 = this.scroller();
                if (sc0) {
                    ro.observe(sc0);
                }
            }
            document.addEventListener('transitionend', function(e) {
                if (!root.contains(e.target)) {
                    refit();
                }
            }, true);
            // v16.0.5: a picture that finishes loading can change a slide's height: fit it again.
            root.addEventListener('load', function(e) {
                if (e.target && e.target.tagName === 'IMG') {
                    self.autoFit();
                }
            }, true);
            this.foldThemeNav();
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
                var on = document.fullscreenElement === root;
                root.classList.toggle('cc16--fullscreen', on);
                // v16.0.20: fullscreen is the normal view scaled up in ratio, so the contents list stays as it was.
                if (!on && self.fsWasCollapsed !== undefined) {
                    self.state.collapsed = self.fsWasCollapsed;
                    self.fsWasCollapsed = undefined;
                }
                // v16.3.53 FIX-CC-FS-EXIT-TINY: band() measures window.innerHeight and walks
                // elementFromPoint to find what, if anything, pins itself over the player. On
                // exiting fullscreen the browser's own window/viewport restore is not always
                // finished by the time this event fires - on some browsers and OSes the
                // fullscreenchange event is dispatched a frame or more before the window has
                // actually resized back down (and, on the Premium SaaS theme, before its own
                // top bar has reflowed back into the page). band() then measures the
                // transitional, still-shrinking layout, fit() bakes that one bad reading into
                // --cc16-frame-h as an inline style, and nothing afterwards re-measures it -
                // exactly the same class of bug as v16.0.7's overlay-popup case, where a single
                // bad band() reading was captured and never corrected. A window resize fixes
                // it (which is why nobody caught this with a maximised dev-tools window), but a
                // learner who exits fullscreen and does nothing else is left with a tiny frame.
                // Exiting is the only direction this is seen on, so only exit is deferred:
                // entering fullscreen forces the element to 100%x100% immediately and is not
                // subject to the same restore lag.
                if (on) {
                    self.fit();
                    self.mode();
                    self.top();
                } else {
                    requestAnimationFrame(function() {
                        requestAnimationFrame(function() {
                            self.fit();
                            self.mode();
                            self.top();
                        });
                    });
                }
            });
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
                // v16.0.7: the welcome page's course time includes the knowledge checks, which
                // only arrive now; repaint it if that is what the learner is looking at.
                var p = self.player;
                if (p && p.currentView === 'topics' && (self.extras.questions || []).length && p.render) {
                    p.render();
                }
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
            var strong = strongShade(hex);
            this.root.style.setProperty('--cc16-strong', strong);
            this.root.style.setProperty('--cc16-bar', strong);
            // v16.0.5: the lesson menu is a light tint of the company colour, with a slightly
            // deeper tint for its edge.
            var mix = function(c, p) {
                var n = parseInt(c.slice(1), 16);
                var ch = [n >> 16, (n >> 8) & 255, n & 255].map(function(v) {
                    return Math.round(255 - (255 - v) * p).toString(16).padStart(2, '0');
                });
                return '#' + ch.join('');
            };
            this.root.style.setProperty('--cc16-brand-tint', mix(strong, 0.08));
            this.root.style.setProperty('--cc16-brand-edge', mix(strong, 0.18));
        },

        /**
         * The element that scrolls the page. Boost scrolls the window; some themes (LMS Labs
         * Premium SaaS among them) fix the page shell and scroll an inner region instead, so
         * the player has to measure and scroll that region, not the window.
         */
        scroller: function() {
            var e = this.root.parentElement;
            while (e && e !== document.body && e !== document.documentElement) {
                var oy = getComputedStyle(e).overflowY;
                if ((oy === 'auto' || oy === 'scroll') && e.clientHeight > 0 && e.clientHeight < window.innerHeight + 1) {
                    return e;
                }
                e = e.parentElement;
            }
            return null;
        },

        /** The visible band the player may use: under any fixed header, above any fixed footer. */
        band: function() {
            var sc = this.scroller();
            var top = 0;
            var bottom = window.innerHeight;
            if (sc) {
                var r = sc.getBoundingClientRect();
                top = Math.max(0, r.top);
                bottom = Math.min(bottom, r.top + sc.clientHeight);
            } else {
                var nav = document.querySelector('.navbar.fixed-top, nav.navbar');
                if (nav && getComputedStyle(nav).position === 'fixed') {
                    top = nav.getBoundingClientRect().bottom;
                }
            }
            // v16.0.5: anything the page slides over the top of the band (the Premium SaaS theme's top
            // bar coming back down, a sticky page header) pushes the band down below it.
            var rr = this.root.getBoundingClientRect();
            var x = Math.round(rr.left + Math.min(rr.width, window.innerWidth) / 2);
            for (var k = 0; k < 4 && x > 0; k++) {
                var hit = document.elementFromPoint(x, Math.min(window.innerHeight - 1, top + 1));
                if (!hit || this.root.contains(hit) || (sc && sc.contains(hit))) {
                    break;
                }
                // Only something pinned over the page (fixed or sticky) covers the player;
                // ordinary page content above it simply scrolls away.
                var pin = hit;
                while (pin && pin !== document.body) {
                    var pp = getComputedStyle(pin).position;
                    if (pp === 'fixed' || pp === 'sticky') {
                        break;
                    }
                    pin = pin.parentElement;
                }
                if (!pin || pin === document.body) {
                    break;
                }
                // v16.0.7: a pinned element taller than half the window is an overlay (the
                // "Slide paused" focus popup's backdrop, a Moodle modal), not a header. Taking
                // it for one shrank the player to half height, and it stayed that way after the
                // popup closed.
                var pr = pin.getBoundingClientRect();
                if (pr.height > window.innerHeight / 2) {
                    break;
                }
                var hb = pr.bottom;
                if (hb <= top + 1) {
                    break;
                }
                top = hb;
            }
            // Moodle 5.x pins activity navigation (Previous / Next) in a footer that floats over
            // the page; keep the player's own bottom bar above it.
            document.querySelectorAll('#sticky-footer, .stickyfooter, [data-region="sticky-footer"]').forEach(function(e) {
                var st = getComputedStyle(e);
                var fr = e.getBoundingClientRect();
                if ((st.position === 'fixed' || st.position === 'sticky') && st.display !== 'none' && fr.height > 0 &&
                        fr.top < bottom - 1 && fr.top > top) {
                    bottom = fr.top;
                }
            });
            return {top: top, bottom: bottom, sc: sc};
        },

        /**
         * v16.0.1: the LMS Labs Premium SaaS theme opens its own site and course navigation
         * down the left. Beside the lesson menu that made two left-hand menus side by side,
         * which read as one jumbled list. Fold it to its icon strip while the player is open.
         * Only this page is affected: the learner's saved choice in the theme is not touched,
         * and its own button still opens it.
         */
        foldThemeNav: function() {
            document.body.classList.add('cc16-page');
            var html = document.documentElement;
            if (document.getElementById('ll-sidebar') && !html.classList.contains('ll-collapsed')) {
                html.classList.add('ll-collapsed');
            }
        },

        /** The window's visible edges, narrowed to the page's own scroll area where the theme clips the page. */
        edgeLimits: function() {
            var lim = {l: 0, r: document.documentElement.clientWidth, b: window.innerHeight};
            for (var pe = this.root.parentElement; pe && pe !== document.body && pe !== document.documentElement;
                    pe = pe.parentElement) {
                var pcs = window.getComputedStyle(pe);
                var per = pe.getBoundingClientRect();
                if (pcs.overflowX !== 'visible') {
                    lim.l = Math.max(lim.l, per.left + pe.clientLeft);
                    lim.r = Math.min(lim.r, per.left + pe.clientLeft + pe.clientWidth);
                }
                if (pcs.overflowY !== 'visible') {
                    lim.b = Math.min(lim.b, per.top + pe.clientTop + pe.clientHeight);
                }
            }
            // 16.4.2 (Jamie, 25 Dec 2026, "when I open the course index the player loses all its proper sizing"): an
            // open Moodle drawer (the course index on the left, the blocks drawer on the right) is the edge of the room,
            // not a gap to leave. Measured from the drawer, the space beside it is ordinary padding and the player
            // fills it, as it does with the drawer closed. Phones are left alone: there the drawer covers the page.
            if (!this.root.classList.contains('cc16--phone')) {
                var rr = this.root.getBoundingClientRect();
                document.querySelectorAll('.drawer.drawer-left.show, .drawer.drawer-right.show').forEach(function(dr) {
                    var dcs = window.getComputedStyle(dr);
                    var drr = dr.getBoundingClientRect();
                    if (dcs.display === 'none' || dcs.visibility === 'hidden' || drr.width < 40 || drr.height < 100) {
                        return;
                    }
                    if (dr.classList.contains('drawer-left') && drr.right <= rr.left + 2) {
                        lim.l = Math.max(lim.l, drr.right);
                    } else if (dr.classList.contains('drawer-right') && drr.left >= rr.right - 2) {
                        lim.r = Math.min(lim.r, drr.left);
                    }
                });
            }
            return lim;
        },

        /** Make the player fill the visible band, so the whole frame is above the fold. */
        fit: function() {
            // V16.3.77 FIX-CC-EDITMODE-SIZING (Jamie, 25 Dec 2026, 09:33-09:35): every rule
            // below this point assumes the player is embedded in a VIEWING context (student,
            // teacher-viewing, fullscreen) where claiming the whole band is correct. Moodle's
            // own course Edit mode is not a viewing context - the page also shows the
            // activity's own settings/edit controls, in a layout this code has never measured
            // - and claiming/trimming to a custom height here can both overlap that control
            // (pulling the frame up under it) and leave dead space below it (computing too
            // short a height), reported as two separate-looking bugs that share this one cause.
            // Rather than teach this function a new layout to measure, it simply does not run
            // its custom sizing at all while Moodle's own Edit mode is on - the frame falls
            // back to its plain CSS size (the existing 520px floor / natural content height).
            // `editing` is Moodle core's own long-standing body class for this state.
            if (document.body.classList.contains('editing')) {
                this.root.style.marginLeft = '';
                this.root.style.marginRight = '';
                this.root.style.marginTop = '';
                this.root.style.marginBottom = '';
                this.root.style.zoom = '';
                this.root.style.width = '';
                this.root.style.boxSizing = '';
                this.root.style.padding = '';
                this.root.style.background = '';
                // 16.4.0 (Jamie, 25 Dec 2026, screenshot of a grey strip under the player in Edit mode): with no height
                // at all the frame fell back to the stylesheet's fixed 760px whatever the window, leaving a gap above the
                // pinned bottom bar on a tall window and running under it on a short one. Give it the same height as in
                // viewing mode (the room under the page header), and none of the edge pulls and trims that clashed
                // with Moodle's editing controls (the reason for v16.3.77).
                var be = this.band();
                // 16.4.54 (Jamie, 26 Dec 2026, site owner view: a gap between the slide and the bottom bar): the frame
                // was the whole band tall but starts below the band's top (the page's own padding and editing
                // controls), so it ran past the bottom of the window and the page scrolled. Take the gap above it
                // off, measured from the top of the page so the scroll position does not change the answer.
                var sce = this.scroller();
                var soe = sce ? sce.scrollTop : (window.pageYOffset || 0);
                var gte = Math.max(0, Math.round(this.root.getBoundingClientRect().top + soe - be.top));
                var barE = this.root.querySelector('.cc16-bar');
                var barHe = (barE && barE.offsetHeight) || 56;
                this.root.style.setProperty('--cc16-frame-h', Math.max(520, Math.floor(be.bottom - be.top) - gte - barHe) + 'px');
                this.pinBar();
                return;
            }
            // v16.3.15: undo last time's edge-to-edge shift so the page's own padding can be measured.
            this.root.style.marginLeft = '';
            this.root.style.marginRight = '';
            this.root.style.marginTop = '';
            this.root.style.marginBottom = '';
            var b = this.band();
            var fs = document.fullscreenElement === this.root;
            var h;
            if (fs) {
                // v16.0.20: fullscreen is the normal view scaled up in ratio: the same width AND height it had on the
                // page, zoomed to the screen and centred, so every slide breaks exactly as it does in the normal view.
                var nw = Math.max(640, this.normalW || 1280);
                var nh = Math.max(420, this.normalH || 700);
                // v16.3.55 FIX-CC-FULLSCREEN-ZOOM-FLOOR: this used to be
                // Math.max(0.5, ...), a floor meant to stop the frame getting
                // too small to read on a tiny screen. But on anything
                // narrower than nw/2 (320px when nw is the 640px minimum)
                // the floor FORCES a bigger zoom than window.innerWidth /
                // nw actually allows, so the scaled frame is wider than the
                // screen and the fullscreen view clips/scrolls horizontally
                // - exactly the "full screen, must never change" rule this
                // code is supposed to guarantee. Fitting the screen always
                // wins over a minimum legible size, so there is no floor:
                // z is only ever the ratio that actually fits both axes.
                var z = Math.min(window.innerWidth / nw, window.innerHeight / nh);
                // The browser forces a fullscreen element to 100% x 100%, so the player is held to its normal
                // size and centred with padding instead.
                // v16.2.14: scaled to the screen, then given the whole screen: the frame is as tall and as wide as the
                // display (in zoomed units), so there are no bars above and below. The slides fit themselves to the room.
                this.root.style.zoom = String(z);
                this.root.style.boxSizing = 'border-box';
                this.root.style.padding = '0';
                this.root.style.background = '#fff';
                h = Math.max(nh, Math.floor(window.innerHeight / z));
            } else {
                this.root.style.zoom = '';
                this.root.style.width = '';
                this.root.style.boxSizing = '';
                this.root.style.padding = '';
                this.root.style.background = '';
                // v16.3.55 FIX-CC-FRAME-HEIGHT-FLOOR: this floor used to be
                // 420, but the CSS frame (.cc16) carries its own
                // min-height: 520px. When the visible band was under
                // 520px tall, the CSS floor silently won and the frame
                // rendered 520px tall while this.frameh (and the
                // cc16--short threshold, and --cc16-frame-h itself) still
                // held the smaller, wrong number - every later layout
                // decision was then made against a height the frame
                // wasn't actually at. The two floors must be the same
                // number so the JS-tracked height always matches what's
                // on screen.
                h = Math.max(520, Math.floor(b.bottom - b.top));
            }
            this.root.style.setProperty('--cc16-frame-h', h + 'px');
            // v16.3.28: how far the frame sits below the top of the band measured from the TOP OF THE PAGE, not from
            // wherever the page happens to be scrolled to. Reading it from the scrolled position made the frame's size
            // depend on the scroll offset: sometimes 12 px too tall (cut off at the bottom), sometimes 49 px too short.
            var scr0 = this.scroller();
            var so = scr0 ? scr0.scrollTop : (window.pageYOffset || 0);
            var rr0 = this.root.getBoundingClientRect();
            var gt0 = Math.round(rr0.top + so - b.top);
            // v16.3.75 FIX-CC-OVERTRIM-GATE: this safety trim used to be skipped whenever the top
            // gap (gt0) was within 0-64px, on the assumption that a small top gap meant band()'s
            // height must already be right. That holds when the gap is small BECAUSE the frame
            // sits flush under the page header - but a small gt0 only says the gap is small, not
            // why. On a course format with its own content above the player (format_aicourse's
            // sticky hero banner: reported live on a real client site, Moodle 5.3.1, not
            // reproducible on the clean test site which has no such banner), the top gap can land
            // inside that same 0-64px window for an unrelated reason - there just isn't much page
            // chrome there - while the horizontal gaps are too wide for the flush-pull below to
            // engage. band()'s height was then computed as if the frame's rendered top would be
            // near the header, but the banner pushes it lower, and the frame runs past the fold by
            // exactly the difference - with the one correction built to catch that silently skipped
            // by the same small-gap check. The trim's own internal guards (`over > 0`,
            // `rr0.top > b.top + 13`) already ensure it only acts on genuine, non-trivial overflow,
            // so gating it on the top gap too was redundant whenever it was right, and wrong
            // whenever the frame overflowed anyway.
            if (!fs) {
                // v16.0.17: when the page cannot scroll the player up under the header (a theme's
                // breadcrumb row sits above it and the page is no taller than the player), the
                // frame would run past the fold. Measure where it really ends and trim it.
                var over = Math.ceil(rr0.bottom - (b.bottom - 8));
                if (over > 0 && rr0.top > b.top + 13) {
                    h = Math.max(420, h - over);
                    this.root.style.setProperty('--cc16-frame-h', h + 'px');
                }
            }
            // v16.3.15: fill the whole space the page gives the player. Pull the frame out to the window's left and
            // right edges and up under the top bar when the page only adds ordinary padding around it (up to 64 px),
            // and take the bottom gap away too. A theme's left drawer is much wider than that, so it is left alone.
            var flush = false;
            if (!fs && !this.root.classList.contains('cc16--phone')) {
                var fr = this.root.getBoundingClientRect();
                // The visible room is bounded by the page's own scroll area, not just the window: the Premium SaaS theme
                // clips its page a few pixels in from the window edge and puts its scrollbar there.
                var lim = this.edgeLimits();
                var gl = Math.round(fr.left - lim.l);
                var gr = Math.round(lim.r - fr.right);
                var gt = gt0;
                if (gl >= 0 && gl <= 64 && gr >= 0 && gr <= 64 && gt >= 0 && gt <= 64) {
                    this.root.style.marginLeft = (-gl) + 'px';
                    this.root.style.marginRight = (-gr) + 'px';
                    this.root.style.marginTop = (-gt) + 'px';
                    this.root.style.marginBottom = '0';
                    // v16.3.28: the frame is pulled up to the top of the band, so it is exactly the band's height:
                    // adding the pulled-up gap made it that much taller than the room, and cut the bottom bar off.
                    this.root.style.setProperty('--cc16-frame-h', h + 'px');
                    // The page's scrollbar can vanish once the frame fits (and come back), which moves the right edge:
                    // measure again and settle on the window's real edges, then take any small gap at the bottom.
                    var r2 = this.root.getBoundingClientRect();
                    var mL = -gl;
                    var mR = -gr;
                    for (var pass = 0; pass < 4; pass++) {
                        lim = this.edgeLimits();
                        r2 = this.root.getBoundingClientRect();
                        var dl = Math.round(r2.left - lim.l);
                        var dr = Math.round(r2.right - lim.r);
                        if ((dl === 0 && dr === 0) || Math.abs(dl) > 40 || Math.abs(dr) > 40) {
                            break;
                        }
                        mL -= dl;
                        mR += dr;
                        this.root.style.marginLeft = mL + 'px';
                        this.root.style.marginRight = mR + 'px';
                    }
                    r2 = this.root.getBoundingClientRect();
                    var db = Math.round(lim.b - r2.bottom);
                    if (so === 0 && db > 0 && db <= 24) {
                        h = h + db;
                        this.root.style.setProperty('--cc16-frame-h', h + 'px');
                    }
                    flush = true;
                } else if (gl >= 0 && gl <= 64 && gr >= 0 && gr <= 64) {
                    // v16.3.60 (Jamie, 24 Dec 2026): gt alone can fail this check for a reason that
                    // isn't a stray gap at all - a teacher (or anyone not in the student role) keeps
                    // the ordinary Moodle course header and this activity's own tabs/toolbar above the
                    // player, which the student's immersive view hides. That content is real and
                    // should stay put, so the top is left exactly where the page puts it. But the
                    // frame was ALSO sitting inset by the page's left/right padding in that case, which
                    // has nothing to do with the header above it - so the player looked narrower and
                    // boxed-in for a teacher than for a student on the very same screen. Pull just the
                    // sides out when they alone qualify, independently of whether the top does.
                    this.root.style.marginLeft = (-gl) + 'px';
                    this.root.style.marginRight = (-gr) + 'px';
                    var r2h = this.root.getBoundingClientRect();
                    var mLh = -gl;
                    var mRh = -gr;
                    for (var passh = 0; passh < 4; passh++) {
                        lim = this.edgeLimits();
                        r2h = this.root.getBoundingClientRect();
                        var dlh = Math.round(r2h.left - lim.l);
                        var drh = Math.round(r2h.right - lim.r);
                        if ((dlh === 0 && drh === 0) || Math.abs(dlh) > 40 || Math.abs(drh) > 40) {
                            break;
                        }
                        mLh -= dlh;
                        mRh += drh;
                        this.root.style.marginLeft = mLh + 'px';
                        this.root.style.marginRight = mRh + 'px';
                    }
                    this.root.classList.add('cc16--flush-h');
                } else {
                    this.root.classList.remove('cc16--flush-h');
                }
                if (flush) {
                    // The full flush below already covers (and removes) the horizontal-only case.
                    this.root.classList.remove('cc16--flush-h');
                }
            }
            // v16.3.40 (Jamie, 22 Dec 2026): the page keeps room at its bottom for Moodle's Previous / Next footer, which the
            // player hides, so a white strip was left under the bottom bar. Measure what trails the frame in the page's
            // scroll area and, when it is only padding or margin (64 px at most), take it back.
            if (!fs && !this.root.classList.contains('cc16--phone')) {
                var scEl = this.scroller();
                var rb = this.root.getBoundingClientRect();
                var tail;
                if (scEl) {
                    var sr = scEl.getBoundingClientRect();
                    tail = scEl.scrollHeight - (rb.bottom - sr.top - scEl.clientTop + scEl.scrollTop);
                } else {
                    var de = document.documentElement;
                    tail = de.scrollHeight - (rb.bottom + (window.pageYOffset || 0));
                }
                var padSum = 0;
                for (var an = this.root.parentElement; an && an !== document.documentElement; an = an.parentElement) {
                    var acs = window.getComputedStyle(an);
                    padSum += (parseFloat(acs.paddingBottom) || 0) + (parseFloat(acs.marginBottom) || 0);
                    if (an === scEl) {
                        break;
                    }
                }
                tail = Math.round(tail);
                if (tail >= 8 && tail <= 72 && padSum >= tail - 4) {
                    this.root.style.marginBottom = (-tail) + 'px';
                }
            }
            this.root.classList.toggle('cc16--flush', flush);
            // The page's scrollbar can appear or vanish after the frame is sized, moving the edges: look again shortly
            // and refit (at most three times in a row) until the frame sits exactly on the visible edges.
            if (flush) {
                var self = this;
                window.clearTimeout(this.edgeTimer);
                this.edgeTimer = window.setTimeout(function() {
                    var er = self.root.getBoundingClientRect();
                    var off = Math.abs(Math.round(er.right - self.edgeLimits().r));
                    if (off > 1 && off <= 64 && (self.edgeTries || 0) < 3) {
                        self.edgeTries = (self.edgeTries || 0) + 1;
                        self.fit();
                    } else {
                        self.edgeTries = 0;
                    }
                }, 350);
            }
            this.frameh = h;
            this.root.classList.toggle('cc16--short', h < 800);
            this.navh = b.top;
            // A screen with a picture fills the stage, so the picture is a tall frame (about 4:5)
            // rather than a strip as tall as its card's text.
            var st = this.root.querySelector('.cc16-stage');
            if (st) {
                var cs = window.getComputedStyle(st);
                var sh = Math.max(0, Math.floor(st.clientHeight - parseFloat(cs.paddingTop) - parseFloat(cs.paddingBottom)));
                if (sh && this.stageh !== sh) {
                    this.stageh = sh;
                    this.root.style.setProperty('--cc16-stage-h', sh + 'px');
                }
            }
            this.pinBar();
        },

        /**
         * 16.3.74 FIX-CC-BAR-PIN: pins the Back/Continue bar to the real viewport bottom instead
         * of leaving it inside the frame's own grid row. The frame's total height (--cc16-frame-h)
         * is a best-effort read of the surrounding page chrome done above in fit()/band() - right
         * most of the time, but wrong often enough (an unfamiliar theme, a course format with its
         * own sticky elements, a sticky-footer selector that doesn't match this site's markup)
         * that a client has reported the frame running taller than the visible window, taking the
         * bar with it below the fold. Reported: client site, Moodle 5.3.1, real course page -
         * reproducible there, not on the clean test site, consistent with page-chrome-dependent
         * mis-measurement rather than a bug in the player's own content.
         *
         * Rather than keep chasing every theme/format combination that can throw fit()'s band()
         * off, the bar is taken out of that dependency entirely: fixed to the window, horizontally
         * aligned to the stage column (not the menu sidebar, which is a separate grid column), and
         * clear of Moodle's own sticky activity-navigation footer using the exact same selector
         * fit()/band() already matches against. It is correct even when --cc16-frame-h is wrong,
         * because it no longer reads that value at all.
         *
         * Known trade-off: .cc16-toast (the celebration/milestone toast) still positions itself
         * with `bottom: calc(var(--cc16-bar-h) + 16px)` relative to the frame's own bottom edge,
         * so in the specific case where --cc16-frame-h is wrong AND a toast fires, the toast can
         * sit slightly away from the now independently-positioned bar. Left as-is for 16.3.74 -
         * cosmetic, and far better than Back/Continue being unreachable.
         */
        pinBar: function() {
            var bar = this.root.querySelector('.cc16-bar');
            if (!bar) {
                return;
            }
            if (document.fullscreenElement === this.root) {
                // Fullscreen already lays the bar out inside the zoomed frame; leave it alone.
                bar.style.position = '';
                bar.style.left = '';
                bar.style.width = '';
                bar.style.bottom = '';
                this.root.classList.remove('cc16--bar-below');
                this.root.style.removeProperty('--cc16-bar-below');
                return;
            }
            var stage = this.root.querySelector('.cc16-stage');
            var r = (stage || this.root).getBoundingClientRect();
            if (!r.width) {
                return;
            }
            var foot = 0;
            document.querySelectorAll('#sticky-footer, .stickyfooter, [data-region="sticky-footer"]').forEach(function(e) {
                var st = getComputedStyle(e);
                var fr = e.getBoundingClientRect();
                if ((st.position === 'fixed' || st.position === 'sticky') && st.display !== 'none' && fr.height > 0 &&
                        fr.top < window.innerHeight - 1) {
                    foot = Math.max(foot, window.innerHeight - fr.top);
                }
            });
            bar.style.left = Math.round(r.left) + 'px';
            bar.style.width = Math.round(r.width) + 'px';
            // 16.4.56: the bar sits directly under the frame. Pinned to the window's bottom it floated free of a frame
            // that ends higher up (site owner view, scrolled: the slide stopped 36px above the bar). It is pinned to the
            // window only while the frame runs past it.
            var barH0 = bar.offsetHeight || 56;
            foot = Math.max(foot, Math.round(window.innerHeight - r.bottom - barH0));
            bar.style.bottom = foot + 'px';
            // 16.4.0: the stage used to reserve the bar's full height (56px) at its foot whether or not the
            // pinned bar was over it. When the frame ends above the bar, as it does on most desktop pages, that
            // left a band of empty space under every slide and question: the main reason a picture stopped
            // short of the bar and the last line of a question was clipped (measured on Harbourline, 25 Dec 2026).
            // Reserve only what the bar really covers, never more than its own height.
            // Reserve what the bar covers, however much that is (the frame can run a little past the bottom of the
            // window when the page is scrolled), but always leave the stage room for a slide.
            var barH = bar.offsetHeight || 56;
            var barTop = window.innerHeight - foot - barH;
            var over = Math.max(0, Math.min(Math.ceil(r.bottom - barTop), Math.max(barH, Math.floor(r.height) - 320)));
            // 16.4.2 (Jamie, 25 Dec 2026, "there is a tiny gap at the bottom of the image"): fit() rounds heights down,
            // so the frame could stop a pixel short of the pinned bar (measured: frame 888px, bar 889px, at 1920x945).
            // A frame that stops 1-4px short is grown to meet the bar; the bar sits on top, so meeting it is safe.
            var short = barTop - r.bottom;
            if (short > 0.01 && short <= 4) {
                var fh = parseFloat(this.root.style.getPropertyValue('--cc16-frame-h'));
                if (fh > 0) {
                    this.root.style.setProperty('--cc16-frame-h', Math.ceil(fh + short) + 'px');
                }
            }
            // 16.4.58 (Jamie, 27 Dec 2026, screenshots on Casey and CB: an empty corner under the left menu): since
            // 16.4.56 the bar sits under the frame rather than over its last 56px, so the menu, which ends with the
            // frame, stopped short of the bar's bottom. Carry the menu down beside the bar by exactly that much.
            var rootR = this.root.getBoundingClientRect();
            var below = Math.round((barTop + barH) - rootR.bottom);
            if (below > 0 && below <= barH + 8 && !this.root.classList.contains('cc16--phone')) {
                this.root.classList.add('cc16--bar-below');
                this.root.style.setProperty('--cc16-bar-below', below + 'px');
            } else {
                this.root.classList.remove('cc16--bar-below');
                this.root.style.removeProperty('--cc16-bar-below');
            }
            if (this.barOver !== over) {
                this.barOver = over;
                this.root.style.setProperty('--cc16-bar-over', over + 'px');
                // The stage just gained or lost room: size the slide again once things settle (scrolling calls this on
                // every frame). fit() calls back here, and the value is then unchanged, so this does not loop.
                window.clearTimeout(this.barRefit);
                this.barRefit = window.setTimeout(this.fit.bind(this), 150);
            }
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

        /** Bring the whole player into view, just under the header, in whatever scrolls. */
        scrollIntoPlace: function(instant) {
            var b = this.band();
            var r = this.root.getBoundingClientRect();
            var d = r.top - b.top - 12;
            if (Math.abs(d) > 8) {
                var how = instant || this.opts.calm ? 'auto' : 'smooth';
                if (b.sc) {
                    b.sc.scrollTo({top: b.sc.scrollTop + d, behavior: how});
                } else {
                    window.scrollTo({top: window.scrollY + d, behavior: how});
                }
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
            // 16.3.74: menu width (--cc16-menu-w) can change here independently of a fit() pass;
            // re-sync the pinned bar's left/width so it stays aligned with the stage column.
            this.pinBar();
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
            // v16.0.7: the player's course time counts this shell's knowledge-check questions.
            player.cc16Shell = this;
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
                        if (this.classList && this.classList.contains('cc5-slide-topbar')) {
                            box.scrollTop = 0;
                            return;
                        }
                        // Already fully in view: leave the scroll alone, so the first card's top edge is never
                        // nudged under the stage edge (16.3.44). Otherwise keep 24px of air above the card.
                        if (er.top >= br.top + 8 && er.bottom <= br.bottom - 8) {
                            return;
                        }
                        box.scrollTop = Math.max(0, er.top - br.top + box.scrollTop - 24);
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
            // 16.4.2: opening or closing a Moodle drawer changes the room; fit again once its slide has finished.
            if (window.MutationObserver) {
                var drawerFit = 0;
                var drawerObs = new window.MutationObserver(function() {
                    window.clearTimeout(drawerFit);
                    drawerFit = window.setTimeout(function() {
                        self.fit();
                    }, 400);
                });
                document.querySelectorAll('.drawer').forEach(function(dr) {
                    drawerObs.observe(dr, {attributes: true, attributeFilter: ['class']});
                });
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
            // 16.4.0: scrolling the page moves the frame against the pinned bar.
            // 16.4.42: Moodle's drawer layout scrolls #page, not the window, and a window listener never heard it:
            // after a scroll inside #page the bar's reserved space stayed stale and the bottom of a Knowledge Check
            // (feedback, Try again) sat behind the bar. Listen in the capture phase, so a scroll of any element
            // counts, at most once a frame; scrolls inside the player's own panes don't move the frame.
            var pinQueued = false;
            document.addEventListener('scroll', function(e) {
                var t = e.target;
                if (t && t.nodeType === 1 && self.root.contains(t)) {
                    return;
                }
                self.avoidToggle();
                if (pinQueued) {
                    return;
                }
                pinQueued = true;
                window.requestAnimationFrame(function() {
                    pinQueued = false;
                    self.pinBar();
                });
            }, {passive: true, capture: true});
            // v16.0.7: the player may already have drawn its classic overview before this shell
            // was attached; draw the welcome page in its place.
            if (player.currentView === 'topics' && player.render) {
                player.render();
            }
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

        /**
         * 16.4.0 (Jamie, 25 Dec 2026): knowledge checks sit after each PC page, not after the whole Element.
         * True when questions are counted per criterion and the check is not final-only; with "per topic"
         * counting the questions carry no PC, so they stay at the end of the Element.
         *
         * @returns {Boolean}
         */
        perPcChecks: function() {
            var cfg = this.extras.config || {};
            return cfg.place !== 'final' && cfg.per !== 'topic';
        },

        /** 16.4.0: the PC a section belongs to for check placement (its first criterion code), or ''. */
        sectionPc: function(s) {
            var c = this.sectionCodes(s);
            return c.length ? c[0] : '';
        },

        /** 16.4.0: the PCs of a topic in the order its pages show them. Cached per screen list. */
        pcOrder: function(topicId) {
            var cache = this.pcOrderCache || (this.pcOrderCache = {});
            var k = String(topicId);
            if (!cache[k]) {
                var self = this;
                var out = [];
                this.sectionsOf(topicId).forEach(function(s) {
                    var c = self.sectionPc(s);
                    if (c && out.indexOf(c) < 0) {
                        out.push(c);
                    }
                });
                cache[k] = out;
            }
            return cache[k];
        },

        /**
         * 16.4.0: which check a question belongs to: 'topic::PC' after that PC's page, the topic id for the
         * end of the Element, or '__final__'. A question mapped to several PCs goes with the one shown last;
         * a PC with no page of its own falls back to the end of the Element.
         *
         * @param {Object} q A question row.
         * @returns {String}
         */
        checkIdOf: function(q) {
            var tid = String(q.topicid || '');
            if (!tid) {
                return '__final__';
            }
            if (!this.perPcChecks()) {
                return tid;
            }
            var order = this.pcOrder(tid);
            var best = -1;
            String(q.pc || '').split(',').filter(Boolean).forEach(function(c) {
                best = Math.max(best, order.indexOf(c.replace(/^PC\s*/i, '')));
            });
            return best >= 0 ? tid + '::' + order[best] : tid;
        },

        /** 16.4.0: the topic a check id belongs to. */
        topicOfCheck: function(cid) {
            return String(cid).split('::')[0];
        },

        /** 16.4.0: is a screen covered by a check (a PC check covers its PC's pages, a topic check the whole topic)? */
        inScope: function(it, cid) {
            cid = String(cid);
            if (cid.indexOf('::') > -1) {
                return it.scope === cid;
            }
            return String(it.topicId) === cid;
        },

        /** Questions for a check: a PC's, an Element's leftovers, or the final check's. */
        checkQuestions: function(topicId) {
            var cfg = this.extras.config || {};
            var all = this.extras.questions || [];
            var self = this;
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
            var mine = all.filter(function(q) {
                return self.checkIdOf(q) === String(topicId);
            });
            // v16.0.3: a learner going over a topic again meets its questions in a new order.
            var r = this.mastery() ? this.rounds[topicId] : null;
            if (r && mine.length > 1) {
                var k = (r.n || 1) % mine.length;
                mine = mine.slice(k).concat(mine.slice(0, k));
            }
            return mine;
        },

        /** Every screen, in the order the player shows them. */
        items: function() {
            var self = this;
            var S = this.S;
            var out = [{kind: 'start', title: S.welcome, key: 'start', group: null}];
            var tn = 0;
            this.pcOrderCache = {};
            var perPc = this.perPcChecks();
            this.topics().forEach(function(t, ti) {
                var group = S.topicN.replace('{$a}', ti + 1) + ' · ' + (t.title || '');
                var secs = self.sectionsOf(t.id);
                secs.forEach(function(s, si) {
                    tn++;
                    var pc = perPc ? self.sectionPc(s) : '';
                    out.push({kind: s.slideType === 'activity' ? 'activity' : 'content', title: s.displayTitle || s.title, tn: tn,
                        topicId: t.id, ti: ti, index: si, slideId: s.slideId || s.id, group: group,
                        key: t.id + '/' + (s.slideId || s.id), pcs: self.sectionCodes(s),
                        scope: pc ? String(t.id) + '::' + pc : String(t.id)});
                    // 16.4.0: a PC's check straight after the last page of that PC.
                    var nextPc = si + 1 < secs.length && perPc ? self.sectionPc(secs[si + 1]) : null;
                    if (pc && pc !== nextPc) {
                        var cid = String(t.id) + '::' + pc;
                        var pq = self.checkQuestions(cid);
                        if (pq.length) {
                            out.push({kind: 'check', title: S.knowledgeCheck, topicId: t.id, checkId: cid, pc: pc, ti: ti,
                                group: group, key: 'check:' + cid, count: pq.length});
                        }
                    }
                });
                // Anything not tied to a PC page stays at the end of the Element.
                var qs = self.checkQuestions(t.id);
                if (qs.length) {
                    out.push({kind: 'check', title: S.knowledgeCheck, topicId: t.id, checkId: String(t.id), ti: ti, group: group,
                        key: 'check:' + t.id, count: qs.length});
                }
            });
            var fq = this.checkQuestions('__final__');
            if (fq.length) {
                out.push({kind: 'check', title: S.finalCheck, topicId: '__final__', checkId: '__final__', group: S.finalCheck,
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
            var all = qs.length > 0 && qs.every(function(q) {
                return !!q.attempt;
            });
            if (!all || !this.mastery() || topicId === '__final__') {
                return all;
            }
            var r = this.rounds[topicId];
            if (r && qs.some(function(q) {
                return !(r.answered || {})[q.id];
            })) {
                return false;
            }
            return this.topicPassed(topicId);
        },

        /** v16.0.3: is "must pass each topic" on for this learner? Staff preview freely. */
        mastery: function() {
            return !!(this.extras.config || {}).mastery && !this.isStaff();
        },

        saveRounds: function() {
            LS.set('rounds:' + this.cmid + ':' + (this.cfg.userid || 0), this.rounds);
        },

        /** The topic's score from each question's latest answer, or null while any is unanswered. */
        topicScore: function(topicId) {
            var qs = this.checkQuestions(topicId);
            if (!qs.length) {
                return null;
            }
            var got = 0;
            for (var i = 0; i < qs.length; i++) {
                var q = qs[i];
                var a = this.answers[q.id];
                var f = a && !a.previous ? a.fraction : (q.attempt ? (typeof q.attempt.last === 'number' ? q.attempt.last :
                    q.attempt.first) : null);
                if (f === null || f === undefined) {
                    return null;
                }
                got += f;
            }
            return Math.round(got / qs.length * 100);
        },

        topicPassed: function(topicId) {
            var sc = this.topicScore(topicId);
            return sc !== null && sc >= ((this.extras.config || {}).passmark || 80);
        },

        inReview: function(topicId) {
            return this.mastery() && !!this.rounds[topicId];
        },

        /**
         * 16.4.0: the review round a screen is part of: its PC check's round, or its topic check's round.
         *
         * @param {Object} it A screen.
         * @returns {Object|null}
         */
        reviewRound: function(it) {
            if (!this.mastery()) {
                return null;
            }
            return this.rounds[it.scope] || this.rounds[String(it.topicId)] || null;
        },

        /** Is a question still to be answered in the current round of a topic being gone over again? */
        roundOpen: function(row) {
            // v16.3.5: a Try again round is open whether or not "must pass each topic" is on (staff previews too).
            var r = this.rounds[this.checkIdOf(row)] || null;
            return !!r && !(r.answered || {})[row.id];
        },

        isDone: function(it, items, plain) {
            var p = this.player;
            if (it.kind === 'start') {
                return p.currentView !== 'topics' || this.state.layer !== null || p.calculateOverallProgress() > 0;
            }
            if (it.kind === 'content' || it.kind === 'activity') {
                // v16.0.3: going over a topic again, its screens count as still to do.
                var rs = this.reviewRound(it);
                if (!plain && rs && !(rs.seen || {})[it.key]) {
                    return false;
                }
                return p.isSectionComplete(it.slideId);
            }
            if (it.kind === 'check') {
                return this.checkDone(it.checkId);
            }
            var self = this;
            return (items || this.items()).every(function(x) {
                return x.kind === 'finish' || x.kind === 'start' || self.isDone(x, null, plain);
            });
        },

        currentIndex: function(items) {
            var p = this.player;
            var st = this.state;
            for (var i = 0; i < items.length; i++) {
                var it = items[i];
                if ((st.layer === 'check' || st.layer === 'repeat') && it.kind === 'check' && String(it.checkId) === String(st.layerTopic)) {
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
            // A completed item is always available for review, even when a later
            // mastery check blocks progress to unfinished items.
            if (this.isStaff() || i <= cur || this.isDone(items[i], items)) {
                return true;
            }
            if (this.mastery()) {
                // v16.0.3: a topic whose check is not passed keeps every later topic closed.
                for (var m = 1; m < i; m++) {
                    var c = items[m];
                    // 16.4.0: with a check after each PC the next PC is in the same topic, so the old
                    // "different topic" test is gone: an earlier check sits before every screen it guards.
                    if (c.kind === 'check' && c.checkId !== '__final__' && !this.isDone(c, items)) {
                        return false;
                    }
                }
            }
            if (!(this.extras.config || {}).linear) {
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
            if (this.state.peek === null) {
                this.state.review = false;
            }
            var items = this.items();
            var cur = this.currentIndex(items);
            this.model = {items: items, cur: cur};
            this.root.classList.remove('cc16--loading');
            // v16.0.1: Moodle's Previous / Next footer and the theme's header settle after the
            // player first measures, so measure again on every screen change.
            this.fit();
            if (this.state.goCard && this.state.goCard.i === cur) {
                var want = this.state.goCard.k;
                this.state.goCard = null;
                if (want > 0) {
                    var g2 = this.screenIn.querySelector('.cc5-prose-grid[data-prose-seq] .cc5-prose-active');
                    var a2 = g2 ? +g2.getAttribute('data-prose-index') : 0;
                    var ac2 = this.screenIn.querySelector('.cc5-prose-activities:not(.cc5-prose-hidden)');
                    if (want <= a2) {
                        this.state.peek = want === a2 && !ac2 ? null : want;
                    }
                }
            }
            this.stageClasses();
            this.textHeavy();
            this.scrollCue();
            this.tidyCards();
            this.titleIcons();
            this.enterEffect();
            this.subCards();
            this.menu();
            this.top();
            this.bar();
            this.glossaryMarks();
            this.celebrateIfNeeded(items);
            this.drawer(true);
            this.autoFit();
            this.cardPicture();
        },

        /**
         * v16.2.5: each card shows its own picture. A card with a picture of its own (card.image) swaps it in;
         * card 0, and any card still waiting for its picture, shows the topic picture. Activity screens have none.
         */
        cardPicture: function() {
            var sc = this.screenIn;
            if (!sc || !this.player || !this.player.findSectionById) {
                return;
            }
            var img = sc.querySelector('.cc5-slide-image');
            var box = sc.querySelector('.cc5-slide-image-container[data-section-id]');
            if (!img || !box) {
                return;
            }
            var hit = this.player.findSectionById(box.getAttribute('data-section-id'));
            if (!hit || !hit.section || !hit.section.cards) {
                return;
            }
            var sec = hit.section;
            var grid = sc.querySelector('.cc5-prose-grid[data-prose-seq]');
            var act = grid ? grid.querySelector('.cc5-prose-active') : null;
            var k = this.state.peek !== null ? this.state.peek : (act ? +act.getAttribute('data-prose-index') : 0);
            var card = sec.cards[k];
            // 16.4.49 (Jamie, 26 Dec 2026, "every single image can be re-prompted and recreated, or their own image
            // uploaded"): the editor's picture buttons act on the picture on screen. Record which one that is: a text
            // card's own picture, one side of a comparison, or the topic picture.
            var pIdx = this.partNow || 0;
            var tgt = {sectionId: String(sec.id), k: null, part: null, side: '', at: Date.now()};
            if (card && Array.isArray(card.partImages) && card.partImages.length) {
                tgt.k = k;
                tgt.part = this.state.peek === null ? pIdx : card.partImages.length - 1;
            } else if (card && (k > 0 || (card.image && card.image.url))) {
                tgt.k = k;
            }
            // 16.4.0: a good-versus-bad card shows both of its pictures, one per side, each labelled.
            var split = box.querySelector('.cc16-img-split');
            var dual = card && card.image && card.image.url && card.imageBad && card.imageBad.url;
            if (dual) {
                tgt.k = k;
                tgt.part = null;
                tgt.side = 'good';
            }
            this.player.picTarget = tgt;
            if (dual) {
                var dk = card.image.url + '|' + card.imageBad.url;
                if (!split || split.getAttribute('data-k') !== dk) {
                    if (split) {
                        split.remove();
                    }
                    var S16 = this.S;
                    var self16 = this;
                    var t16 = card.title || '';
                    split = document.createElement('div');
                    split.className = 'cc16-img-split';
                    split.setAttribute('data-k', dk);
                    // 16.4.49: an editor can change either side's picture on its own.
                    var edit16 = function(side) {
                        return self16.player.canEdit ? '<button type="button" class="cc16-img-edit" data-side="' + side +
                            '" data-section-id="' + esc(String(sec.id)) + '">' + fa('pen') + ' ' + esc(S16.changePic) +
                            '</button>' : '';
                    };
                    split.innerHTML = '<figure class="cc16-img-side cc16-img-side--good"><img src="' + esc(card.image.url) +
                        '" alt="' + esc(t16 + ': ' + S16.rightWay) + '"><figcaption>' + fa('check') + ' ' + esc(S16.rightWay) +
                        '</figcaption>' + edit16('good') + '</figure><figure class="cc16-img-side cc16-img-side--bad"><img src="' +
                        esc(card.imageBad.url) + '" alt="' + esc(t16 + ': ' + S16.wrongWay) + '"><figcaption>' + fa('xmark') +
                        ' ' + esc(S16.wrongWay) + '</figcaption>' + edit16('bad') + '</figure>';
                    box.appendChild(split);
                }
                return;
            }
            if (split) {
                split.remove();
            }
            var own = card && card.image && card.image.url;
            var want = own ? card.image.url : (sec.image && sec.image.url) || '';
            // 16.4.4 (Jamie, 25 Dec 2026): each text card has a picture of its own; the one being read is shown.
            var pi = this.partNow || 0;
            var parts = card && Array.isArray(card.partImages) ? card.partImages : [];
            // 16.4.50 (Jamie, 26 Dec 2026, "the last image that was shown would be fine"): a card shown again with
            // Back (review) shows its last text card's picture, as it looked when the learner left it.
            if (this.state.peek !== null) {
                pi = -1;
                for (var pj = parts.length - 1; pj >= 0; pj--) {
                    if (parts[pj] && parts[pj].url) {
                        pi = pj;
                        break;
                    }
                }
            }
            var partPic = pi >= 0 ? (parts[pi] && parts[pi].url ? parts[pi] : parts[0]) : null;
            if (partPic && partPic.url) {
                want = partPic.url;
            }
            if (!want || img.getAttribute('data-cc16-src') === want) {
                return;
            }
            var first = !img.getAttribute('data-cc16-src');
            img.setAttribute('data-cc16-src', want);
            // 16.4.3 (Jamie, 25 Dec 2026, "the image should animate in, then after it finishes the heading and first
            // card"): while a new slide's picture is loading and fading in, the slide's text waits (picBusy()).
            var self = this;
            var swapId = (this.picSwapId || 0) + 1;
            this.picSwapId = swapId;
            this.picSwap = !first;
            var done = function() {
                if (self.picSwapId === swapId) {
                    self.picSwap = false;
                }
            };
            window.setTimeout(done, 3000);
            if (first && img.getAttribute('src') !== want) {
                // 16.4.5: a freshly drawn slide that shows a text card's own picture switches before it is seen, not
                // after the topic picture has already faded in: the picture stays behind player5's gate until it loads.
                var root5 = sc.querySelector('.cc5-player');
                if (root5) {
                    root5.classList.add('cc5-img-pending');
                    var lift = function() {
                        root5.classList.remove('cc5-img-pending');
                    };
                    img.addEventListener('load', lift, {once: true});
                    img.addEventListener('error', lift, {once: true});
                    window.setTimeout(lift, 3000);
                }
                img.src = want;
            }
            var pre = new Image();
            pre.onerror = done;
            pre.onload = function() {
                // 16.4.50 (Jamie, 26 Dec 2026, "the new image won't load in"): a picture that finishes loading after a
                // newer one was asked for is dropped. Before, a slow earlier picture could land last and stay on screen,
                // and every later swap to the right picture was then skipped as "already showing".
                if (self.picSwapId !== swapId) {
                    return;
                }
                self.picShape(pre, want);
                // v16.3.45: each card's picture fades in over the previous one. 16.4.3: .6s, so the text can follow it.
                if (first || !img.parentNode) {
                    img.src = want;
                    done();
                    return;
                }
                var old = img.parentNode.querySelector('.cc16-img-fade');
                if (old) {
                    old.parentNode.removeChild(old);
                }
                var top = img.cloneNode(false);
                top.className = (img.className ? img.className + ' ' : '') + 'cc16-img-fade';
                top.removeAttribute('data-cc16-src');
                top.style.opacity = '0';
                top.style.transition = 'opacity .6s ease-in-out';
                top.style.pointerEvents = 'none';
                top.src = want;
                img.parentNode.appendChild(top);
                window.requestAnimationFrame(function() {
                    window.requestAnimationFrame(function() {
                        top.style.opacity = '1';
                    });
                });
                window.setTimeout(done, 620);
                window.setTimeout(function() {
                    if (self.picSwapId === swapId) {
                        img.src = want;
                    }
                    if (top.parentNode) {
                        top.parentNode.removeChild(top);
                    }
                }, 700);
            };
            pre.src = want;
        },

        /**
         * 16.4.3: is the slide's picture still arriving? True while player5's first-load gate is up, or while
         * cardPicture() is loading and fading in the next slide's picture.
         *
         * @param {Element} root5 The .cc5-player element.
         * @return {boolean}
         */
        /**
         * 16.4.13 (Jamie, 25 Dec 2026, 20:00-20:22): the picture column is a set width, never fitted to the text and
         * never changed by opening the menu or course index; the picture is cropped evenly from the sides to stay
         * centred, with no blur. The width itself lives in CSS (square: the slide's height, at most half its width).
         * Kept as no-ops so older callers stay harmless.
         */
        picShape: function() {
            this.root.classList.remove('cc16--pic-wide');
        },

        /** 16.4.13: no longer used (the picture width is fixed in CSS). */
        picFit: function() {
            this.root.style.removeProperty('--cc16-pic-w');
        },

        /**
         * 16.4.10: Play after Back seeks a one-clip topic to the slide on screen. (16.4.17: restored; 16.4.13 deleted it
         * by mistake, so bar Play threw and stayed dead.)
         *
         * @param {HTMLAudioElement} aud
         */
        seekSharedClipToPeek: function(aud) {
            var p = this.player;
            var sync = p && p._proseSync;
            if (!aud || !sync || sync.audio !== aud || this.state.peek === null || !sync.segments || !sync.bounds) {
                return;
            }
            var k = this.state.peek;
            var voIndex = k;
            if (sync.segmentsUseCardArrayIndex) {
                var el = this.screenIn.querySelector('.cc5-prose-grid [data-prose-index="' + k + '"]');
                var mapped = el ? parseInt(el.getAttribute('data-vo-card'), 10) : NaN;
                if (!isNaN(mapped)) {
                    voIndex = mapped;
                }
            }
            for (var i = 0; i < sync.segments.length; i++) {
                if (sync.segments[i] && sync.segments[i].cardIndex === voIndex) {
                    var start = i === 0 ? 0 : sync.bounds[i - 1];
                    if (isFinite(start) && start >= 0) {
                        try {
                            aud.currentTime = Math.max(0.01, start);
                        } catch (e) {
                            return;
                        }
                        sync.lastSeg = i;
                        sync.holdFor = null;
                        sync.skipPlayMark = true;
                        return true;
                    }
                    return false;
                }
            }
            return false;
        },

        /**
         * 16.4.19: the pauses in a narration clip (silences of at least 0.2s (breaths included; the aligner may leave those unmatched)), found once per clip by decoding it.
         * Returns null until they are known; the clip is fetched with the learner's login (pluginfile) or from memory
         * (a cut clip).
         *
         * @param {HTMLAudioElement} a
         * @return {Array|null} [{s, e}] in seconds, or null while they are being found.
         */
        clipPauses: function(a) {
            var src = a && (a.currentSrc || a.src);
            if (!src) {
                return null;
            }
            this.pauseMap = this.pauseMap || {};
            var known = this.pauseMap[src];
            if (known) {
                return known.pauses || null;
            }
            this.pauseMap[src] = {};
            var Ctx = window.AudioContext || window.webkitAudioContext;
            if (!Ctx || !window.fetch) {
                this.pauseMap[src] = {pauses: []};
                return null;
            }
            var self = this;
            window.fetch(src, {credentials: 'same-origin'}).then(function(r) {
                return r.ok ? r.arrayBuffer() : Promise.reject(new Error('http ' + r.status));
            }).then(function(buf) {
                var ctx = new Ctx();
                return new Promise(function(res, rej) {
                    var pr = ctx.decodeAudioData(buf, res, rej);
                    if (pr && pr.catch) {
                        pr.catch(rej);
                    }
                }).then(function(ab) {
                    try {
                        ctx.close();
                    } catch (e) {
                        // Already closed.
                    }
                    return ab;
                });
            }).then(function(ab) {
                var d = ab.getChannelData(0);
                var win = Math.max(1, Math.round(ab.sampleRate * 0.02));
                var levels = [];
                for (var i = 0; i < d.length; i += win) {
                    var sq = 0;
                    var end = Math.min(i + win, d.length);
                    for (var j = i; j < end; j++) {
                        sq += d[j] * d[j];
                    }
                    levels.push(Math.sqrt(sq / (end - i)));
                }
                var sorted = levels.slice().sort(function(x, y) {
                    return x - y;
                });
                var loud = sorted[Math.floor(sorted.length * 0.9)] || 0;
                var quiet = Math.max(0.004, loud * 0.08);
                var pauses = [];
                var run = 0;
                for (var k = 0; k <= levels.length; k++) {
                    if (k < levels.length && levels[k] < quiet) {
                        run++;
                        continue;
                    }
                    if (run * 0.02 >= 0.2) {
                        pauses.push({s: (k - run) * 0.02, e: k * 0.02});
                    }
                    run = 0;
                }
                self.pauseMap[src] = {pauses: pauses};
            }).catch(function() {
                self.pauseMap[src] = {pauses: []};
            });
            return null;
        },

        /**
         * 16.4.19: when each step starts in the clip, snapped to the nearest real pause after which the voice resumes.
         * Null when the pauses are not known yet or cannot be matched; the caller then uses word shares.
         *
         * @param {HTMLAudioElement} a
         * @param {Array} steps With .start, a word-share fraction.
         * @param {Number} s0 Window start (seconds).
         * @param {Number} s1 Window end (seconds).
         * @return {Array|null} Start time of each step in seconds.
         */
        cardStartsFromPauses: function(a, steps, s0, s1) {
            if (!steps || steps.length < 2 || !(s1 > s0)) {
                return null;
            }
            var key = (a.currentSrc || a.src) + '|' + s0.toFixed(2) + '|' + s1.toFixed(2) + '|' + steps.length;
            this.snapCache = this.snapCache || {};
            if (this.snapCache[key] !== undefined) {
                return this.snapCache[key];
            }
            var pauses = this.clipPauses(a);
            if (!pauses) {
                return null;
            }
            var out = this.alignCards(steps, pauses, s0, s1);
            this.snapCache[key] = out;
            return out;
        },

        /**
         * 16.4.25 (Jamie, 25 Dec 2026, 22:28-22:49: cards "a little bit out", "about 10 seconds late"): a small aligner.
         * The script is known: the slide heading, each card's title and every comma and full stop. Those breaks are
         * matched, in order, to the real pauses in the recording (full stops and titles must match a pause, commas may),
         * with each break's expected time taken from its place in the script. A card starts at the pause matched to the
         * last full stop of the card before it.
         *
         * @param {Array} steps With .el (the card) and .words.
         * @param {Array} pauses [{s, e}] seconds, in order.
         * @param {Number} s0 Window start.
         * @param {Number} s1 Window end.
         * @return {Array|null} Start time of each step, or null when the script cannot be matched.
         */
        alignCards: function(steps, pauses, s0, s1) {
            var titleSel = '.cc5-scene-part-title, .cc5-ci-title, .cc5-column-header, .cc5-mistake-header .cc5-mistake-text, h4, h5';
            var breaks = [];
            var chars = 0;
            var addText = function(text, step, isTitle) {
                var t = String(text || '').replace(/\s+/g, ' ').trim();
                if (!t) {
                    return;
                }
                var re = /[^.,;:!?]+([.,;:!?]+|$)/g;
                var m;
                while ((m = re.exec(t)) !== null) {
                    if (!m[0]) {
                        re.lastIndex++;
                        continue;
                    }
                    chars += m[0].trim().length + 1;
                    var punct = m[1] || '';
                    var hard = isTitle || /[.!?:]/.test(punct) || (punct === '' && re.lastIndex >= t.length);
                    breaks.push({at: chars, hard: hard, step: step});
                    if (re.lastIndex >= t.length) {
                        break;
                    }
                }
            };
            var heading = this.screenIn && this.screenIn.querySelector('.cc5-slide-body .cc5-unified-title');
            if (heading) {
                addText(heading.textContent, -1, true);
            }
            var cardStartChar = [];
            steps.forEach(function(st, k) {
                cardStartChar.push(chars);
                var el = st.el;
                var tEl = el && el.querySelector(titleSel);
                var title = tEl ? tEl.textContent : '';
                var all = el ? (el.textContent || '') : '';
                var body = title && all.indexOf(title) > -1 ? all.replace(title, ' ') : all;
                if (title) {
                    addText(title, k, true);
                }
                addText(body, k, false);
            });
            var B = breaks.length;
            var inWin = pauses.filter(function(p) {
                return p.e > s0 + 0.2 && p.s < s1 - 0.2;
            });
            var P = inWin.length;
            if (!B || !P || !chars) {
                return null;
            }
            var span = s1 - s0;
            // Speaking rate: characters per second of speech (the window minus its pauses).
            var pauseTime = inWin.reduce(function(acc, p) {
                return acc + Math.min(p.e, s1) - Math.max(p.s, s0);
            }, 0);
            var rate = chars / Math.max(1, span - pauseTime);
            // Path search. State (i, j): break i matched to pause j. A step from (i', j') to (i, j) costs the breaks
            // skipped between them (full stops dearly, commas cheaply), the pauses left unmatched, and how far the speech
            // time between the two pauses is from what the characters between the two breaks need at this rate.
            var node = function(i, j) {
                return {i: i, j: j, cost: 1e9, from: null};
            };
            var nodes = [];
            var start = node(-1, -1);
            start.cost = 0;
            var timeOf = function(j) {
                return j < 0 ? s0 : inWin[j].e;
            };
            var charsOf = function(i) {
                return i < 0 ? 0 : breaks[i].at;
            };
            var speechBetween = function(j0, j1) {
                var t = (j1 < 0 ? s0 : inWin[j1].s) - timeOf(j0);
                for (var q = j0 + 1; q < j1; q++) {
                    t -= inWin[q].e - inWin[q].s;
                }
                return t;
            };
            var skipCost = function(i0, i1) {
                var c = 0;
                for (var q = i0 + 1; q < i1; q++) {
                    c += breaks[q].hard ? 6 : 0.15;
                }
                return c;
            };
            // A breath (a short pause with no punctuation) may go unmatched cheaply; a long one should not.
            var unmatched = function(j0, j1) {
                var c = 0;
                for (var q = j0 + 1; q < j1; q++) {
                    c += inWin[q].e - inWin[q].s < 0.3 ? 0.15 : 0.5;
                }
                return c;
            };
            var all = [start];
            for (var i = 0; i < B; i++) {
                nodes.push([]);
                for (var j = 0; j < P; j++) {
                    var nd = node(i, j);
                    for (var a2 = all.length - 1; a2 >= 0; a2--) {
                        var pr = all[a2];
                        if (pr.i >= i || pr.j >= j || i - pr.i > 8 || j - pr.j > 10) {
                            continue;
                        }
                        var need = (charsOf(i) - charsOf(pr.i)) / rate;
                        var got = speechBetween(pr.j, j);
                        if (got <= 0) {
                            continue;
                        }
                        var c = pr.cost + skipCost(pr.i, i) + unmatched(pr.j, j) +
                            Math.abs(got - need) / Math.max(0.8, 0.2 * need) +
                            (breaks[i].hard && inWin[j].e - inWin[j].s < 0.28 ? 0.6 : 0);
                        if (c < nd.cost) {
                            nd.cost = c;
                            nd.from = pr;
                        }
                    }
                    if (nd.from) {
                        nodes[i].push(nd);
                        all.push(nd);
                    }
                }
            }
            // The path may end on any node; what is left (breaks, pauses) is charged as skipped or unmatched.
            var best = start;
            var bestCost = skipCost(-1, B) + unmatched(-1, P);
            all.forEach(function(nd) {
                if (nd === start) {
                    return;
                }
                var c = nd.cost + skipCost(nd.i, B) + unmatched(nd.j, P);
                if (c < bestCost) {
                    bestCost = c;
                    best = nd;
                }
            });
            var matched = new Array(B).fill(null);
            for (var cur = best; cur && cur.i >= 0; cur = cur.from) {
                matched[cur.i] = inWin[cur.j].e;
            }
            var starts = [s0];
            var prev = s0;
            for (var k = 1; k < steps.length; k++) {
                var at = null;
                for (var q = B - 1; q >= 0; q--) {
                    if (breaks[q].at <= cardStartChar[k] && breaks[q].step === k - 1) {
                        at = matched[q];
                        break;
                    }
                }
                if (at === null) {
                    at = s0 + span * cardStartChar[k] / chars;
                }
                at = Math.max(at, prev + 0.3);
                starts.push(at);
                prev = at;
            }
            return starts;
        },

        picBusy: function(root5) {
            return !!(this.picSwap || (root5 && root5.classList.contains('cc5-img-pending')));
        },

        /**
         * v16.0.5: the page fills the stage, and a card that would run below the fold has its
         * type stepped down until it fits (never below 90%). Phones and very long slides scroll instead.
         */
        autoFit: function() {
            var sc = this.screenIn;
            if (!sc) {
                return;
            }
            var phone = this.root.classList.contains('cc16--phone');
            var act = sc.querySelector('.cc5-prose-active');
            var key = [this.model ? this.model.cur : -1, this.state.layer || '', this.state.peek,
                act ? act.getAttribute('data-prose-index') : '', phone, this.frameh || 0,
                Math.round(sc.clientWidth / 8), this.root.classList.contains('cc16--pic-wide')].join('|');
            var fresh = key !== this.fitKey;
            if (fresh) {
                this.fitKey = key;
                // v16.1.4: a new slide always opens at its top. A learner who had scrolled down to read the
                // last slide (on a phone, almost every slide) used to land part-way down the next one, with
                // its picture and title already scrolled away.
                var navKey = [this.model ? this.model.cur : -1, this.state.layer || '', this.state.peek,
                    act ? act.getAttribute('data-prose-index') : ''].join('|');
                if (this.lastNav !== navKey) {
                    var firstNav = this.lastNav === undefined;
                    this.lastNav = navKey;
                    if (!firstNav) {
                        sc.scrollTop = 0;
                        this.root.scrollTop = 0;
                    }
                }
                // v16.1.0: a slide only gives up its picture once its entrance has settled; cards that are
                // still arriving can look taller than they will be.
                var self0 = this;
                this.settled = false;
                this.picFitted = false;
                window.clearTimeout(this.settleT);
                this.settleT = window.setTimeout(function() {
                    self0.settled = true;
                    self0.autoFit();
                }, 1100);
                this.setFit(1);
                // v16.0.7: a new screen starts with the normal spacing; it is tightened below if it needs room.
                if (this.dense) {
                    this.dense = false;
                    this.root.classList.remove('cc16--dense');
                }
            }
            if (phone || this.state.layer) {
                return;
            }
            // v16.0.5: a short slide grows to fill the stage (up to 150%), a long one shrinks to fit it,
            // so every slide uses the space and nothing goes below the fold.
            var body = sc.querySelector('.cc5-slide-body');
            // Watch the slide's body: it settles after this first pass (pictures, fonts, the
            // entrance animation), and every change in its size must be fitted again.
            if (body && body !== this.fitBody && window.ResizeObserver) {
                var me = this;
                this.fitBody = body;
                if (this.fitRo) {
                    this.fitRo.disconnect();
                }
                this.fitRo = new window.ResizeObserver(function() {
                    window.requestAnimationFrame(function() {
                        me.autoFit();
                    });
                });
                this.fitRo.observe(body);
                this.fitRo.observe(sc);
            }
            var over0 = function() {
                return sc.scrollHeight > sc.clientHeight + 2 || (body && body.scrollHeight > body.clientHeight + 2);
            };
            if (fresh || this.settled && !this.picFitted) {
                // 16.4.4: the picture's width is settled first, at the designed text size.
                this.picFitted = !!this.settled;
                this.picFit(over0);
            }
            if (fresh && body && body.children.length) {
                var kids = Array.prototype.filter.call(body.children, function(k) {
                    return k.offsetParent !== null && k.getBoundingClientRect().height > 0;
                });
                if (kids.length) {
                    var h = kids[kids.length - 1].getBoundingClientRect().bottom - kids[0].getBoundingClientRect().top;
                    var room = sc.clientHeight - 96;
                    var cap = 1.3;
                    var grow = h > 0 ? Math.min(cap, Math.floor(room / h * 0.94 * 20) / 20) : 1;
                    if (grow > 1) {
                        this.setFit(grow);
                    }
                }
            }
            var over = function() {
                return sc.scrollHeight > sc.clientHeight + 2 || (body && body.scrollHeight > body.clientHeight + 2);
            };
            // v16.1.0: growing a short slide must never cost it its picture: if the grown type overflows, step
            // it back toward the designed size first. Only a slide that still overflows at 100% gets the dense
            // layout, and only then can it give up its picture.
            for (var g = 0; g < 8 && (this.fitv || 1) > 1 && over(); g++) {
                this.setFit(Math.max(1, Math.round(((this.fitv || 1) - 0.05) * 100) / 100));
            }
            // v16.0.7: a long slide gets room before its type is touched: tighter padding and gaps and a
            // wider text column (the picture narrows), so the words stay the size they were designed at.
            if (!this.dense && over()) {
                this.dense = true;
                this.root.classList.add('cc16--dense');
            }
            // v16.0.20: a slide that still does not fit gives up its picture before its type is touched, so the
            // words get the whole width. Layout only: nothing is trimmed, whatever the length.
            if (fresh && this.nopic) {
                this.nopic = false;
                this.textHeavy();
                this.root.classList.toggle('cc16--has-image', this.imageReady());
            }
            // v16.1.2: a slide never loses its picture (every content slide has one). A slide that still
            // does not fit takes the slim portrait picture and scrolls instead.
            if (this.settled && this.dense && over() && this.root.classList.contains('cc16--has-image')) {
                this.root.classList.add('cc16--text-heavy', 'cc16--slim');
            }
            // v16.0.7: never below 90% (reading text 15 px or more); anything longer scrolls.
            var v = this.fitv || 1;
            for (var i = 0; i < 14 && v > 0.9 && over(); i++) {
                v = Math.round((v - 0.05) * 100) / 100;
                this.setFit(v);
            }
            // v16.3.47: a slide that still does not fit at 90% must be reachable, not cut off. Its body scrolls
            // (the wheel and touch can reach the last card); a slide that fits keeps the body unscrollable.
            if (body) {
                if (body.scrollHeight > body.clientHeight + 2) {
                    body.style.setProperty('overflow-y', 'auto', 'important');
                } else {
                    body.style.removeProperty('overflow-y');
                }
            }
        },

        setFit: function(v) {
            if (this.fitv !== v) {
                this.fitv = v;
                this.root.style.setProperty('--cc16-fit', String(v));
            }
        },

        /**
         * v16.0.1: a card's small grey label is dropped when it only repeats the card's title
         * ("You are ready when you can…" above "You're ready when you can").
         */
        /**
         * v16.0.18: a small ringed icon before each slide title says what kind of slide it is, so a learner
         * learns the pattern: story, concept, how to handle it, applied scenario, mistakes, summary, activity.
         */
        titleIcons: function() {
            // v16.3.85 FIX-TITLE-ICON-MISMATCH (bible, Jamie 25 Dec 2026): this used to pick the
            // icon purely from the card's fixed TYPE (one of 6, regardless of what the AI-written
            // title actually said), so a hook-scenario card with a title about, say, a hazard or
            // a supervisor conversation still always got the generic book-open icon - the icon
            // never reflected the real content, just the slide's structural stage. cc-icons.js
            // already has a keyword-based matcher (getContextualSlideIcon) used elsewhere in this
            // plugin for scene-part icons, but it was never wired in here. Now: try the content-
            // aware match first (title + card text), and only fall back to the old fixed-by-type
            // icon when nothing in the title/text matches a known keyword.
            var MAP = {
                'cc5-hook-scenario-card': ['book-open', 'M2 5.5C4 4.5 7 4.5 12 7c5-2.5 8-2.5 10-1.5V19c-2-1-5-1-10 1.5C7 18 4 18 2 19zM12 7v13'],
                'cc5-concept-explainer-card': ['lightbulb', 'M9 18h6M10 21h4M12 3a6 6 0 0 0-3.5 10.9c.6.5 1 1.2 1 2V16h5v-.1c0-.8.4-1.5 1-2A6 6 0 0 0 12 3z'],
                'cc5-mental-model-card': ['steps', 'M4 6h6v4H4zM14 14h6v4h-6zM10 8h4a2 2 0 0 1 2 2v4'],
                'cc5-applied-scenario-card': ['briefcase', 'M4 8h16v11H4zM9 8V5.5h6V8M4 13h16'],
                'cc5-mistakes-card': ['warning', 'M12 3.5l9.5 16.5h-19zM12 10v4.5M12 17.2v.1'],
                'cc5-competency-summary-card': ['check', 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM7.8 12.3l3 3 5.4-6']
            };
            var self = this;
            this.screenIn.querySelectorAll('.cc5-card').forEach(function(card) {
                var key = Object.keys(MAP).filter(function(k) {
                    return card.classList.contains(k);
                })[0];
                var head = card.querySelector('.cc5-unified-title, .cc5-challenge-start-title');
                if (!head || !key || head.querySelector('.cc16-ti')) {
                    return;
                }
                var titleText = head.textContent || '';
                var cardText = (card.textContent || '').slice(0, 400);
                var matchedName = (Icons && Icons.getContextualSlideIcon) ?
                    Icons.getContextualSlideIcon(titleText, cardText) : null;
                var svg;
                var iconName;
                if (matchedName && Icons.hasIcon(matchedName)) {
                    iconName = matchedName;
                    svg = Icons.getIcon(matchedName);
                } else {
                    iconName = MAP[key][0];
                    svg = '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" ' +
                        'stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="' + MAP[key][1] + '"/></svg>';
                }
                var ico = document.createElement('span');
                ico.className = 'cc16-ti cc16-ti--' + iconName;
                ico.setAttribute('aria-hidden', 'true');
                ico.innerHTML = svg;
                head.insertBefore(ico, head.firstChild);
                self.titleIconSeen = true;
            });
        },

        tidyCards: function() {
            var norm = function(t) {
                return String(t || '').toLowerCase().replace(/you['\u2019]re/g, 'you are').replace(/[^a-z]/g, '');
            };
            this.screenIn.querySelectorAll('.cc5-flow-pill').forEach(function(pill) {
                var card = pill.closest('.cc5-card');
                var head = card ? card.querySelector('.cc5-unified-title, .cc5-challenge-start-title') : null;
                var badge = pill.closest('.cc5-flow-badge') || pill;
                var a = norm(pill.textContent);
                var b = head ? norm(head.textContent) : '';
                var dupe = !!(b && a && (a === b || a.indexOf(b) === 0 || b.indexOf(a) === 0));
                // Only touch the page when something changes: every change here is seen by the
                // observer that redraws the player, so an unconditional write would loop.
                if (badge.hidden !== dupe) {
                    badge.hidden = dupe;
                }
            });
            this.screenIn.querySelectorAll('.cc5-prose-header h4:not(.cc16-h)').forEach(function(h) {
                h.classList.add('cc16-h');
            });
            // The LMS Labs Premium SaaS theme hides a heading that contains the page title, so a
            // card called "Principles of active listening" vanished in an activity called "Active
            // listening". Its marker stays, so the theme does not hide it again.
            this.root.querySelectorAll('[data-ll-dupe]').forEach(function(h) {
                if (h.style.display) {
                    h.style.display = '';
                }
            });
        },

        /**
         * v16.0.1: a new screen or card fades and rises into place (its tiles one after another),
         * once per change of what is on show. Off with reduced motion or Calm mode, by CSS.
         */
        enterEffect: function() {
            var grid = this.screenIn.querySelector('.cc5-prose-grid[data-prose-seq]');
            var act = grid ? grid.querySelector('.cc5-prose-active') : null;
            var acts = this.screenIn.querySelector('.cc5-prose-activities:not(.cc5-prose-hidden)');
            var shown = this.state.peek !== null ? 'p' + this.state.peek : acts ? 'a' : (act ? act.getAttribute('data-prose-index') : '-');
            var key = (this.state.layer || '') + '|' + this.model.cur + '|' + shown;
            if (key === this.viewKey) {
                return;
            }
            var first = this.viewKey === undefined;
            this.viewKey = key;
            if (first) {
                return;
            }
            var el = this.state.layer ? this.layer :
                this.state.peek !== null && grid ? grid.querySelector('[data-cc16-peek]') :
                acts || (act || this.screenIn.querySelector('.cc5-slide-body'));
            if (!el) {
                return;
            }
            el.classList.remove('cc16-fx-enter');
            // 16.4.2 (Jamie, 25 Dec 2026, "the image should animate in, then after it finishes, and not at the same
            // time, the heading and first card can animate in"): on a slide with a picture, the heading and text wait,
            // hidden, until the picture has faded in (.35s), then come in. A fail-safe shows them after 4s regardless.
            var root5 = !this.state.layer && this.screenIn.querySelector('.cc5-player');
            var hasImg = root5 && this.screenIn.querySelector('.cc5-slide-image-wrapper img.cc5-slide-image');
            if (!hasImg) {
                void el.offsetWidth;
                el.classList.add('cc16-fx-enter');
                return;
            }
            el.classList.add('cc16-await-img');
            var key2 = this.viewKey;
            var self = this;
            var waited = 0;
            var go = function() {
                if (self.viewKey !== key2) {
                    el.classList.remove('cc16-await-img');
                    return;
                }
                if (self.picBusy(root5) && waited < 3600) {
                    waited += 50;
                    window.setTimeout(go, 50);
                    return;
                }
                window.setTimeout(function() {
                    el.classList.remove('cc16-await-img');
                    void el.offsetWidth;
                    el.classList.add('cc16-fx-enter');
                }, 380);
            };
            // 16.4.3: cardPicture() runs later in the same render; look once it has had its turn.
            window.setTimeout(go, 0);
        },

        /**
         * v16.0.11: when a slide is taller than the stage (older courses, whose text was written
         * before the player had a fixed frame), show a soft "more below" cue at the bottom edge
         * until the learner has scrolled to the end, so nobody misses the last card.
         */
        /**
         * v16.0.12: the mistakes card names its two columns once, above the cards, so each card
         * does not have to say "Mistake" and "What happens" again.
         */
        mistakeHead: function() {
            var list = this.screenIn && this.screenIn.querySelector('.cc5-mistakes-card .cc5-mistakes-list');
            if (!list || list.previousElementSibling && list.previousElementSibling.classList.contains('cc16-mist-head')) {
                return;
            }
            var h = document.createElement('div');
            h.className = 'cc16-mist-head';
            h.setAttribute('aria-hidden', 'true');
            h.innerHTML = '<span>' + esc(this.S.colMistake || 'Mistake') + '</span><span></span><span>' +
                esc(this.S.colHappens || 'What happens') + '</span>';
            list.parentNode.insertBefore(h, list);
        },

        /**
         * v16.0.14: the small cards inside a slide (scene parts, insights, mistakes, do and don't
         * columns) arrive one at a time, in step with the narration, and the one being read carries
         * a small voice-bars badge. Nothing is rewritten: it only controls when each card shows.
         * The time for each card is its share of the slide's narration, by word count, so it works
         * on old audio (one clip per topic) as well as on per-card clips.
         */
        subSel: '.cc5-scene-part, .cc5-concept-insight, .cc5-insight-chip, .cc5-mistake-item, .cc5-dos-column, ' +
            '.cc5-donts-column',
        subLeaf: '.cc5-do-item, .cc5-dont-item, .cc5-checklist-checkbox, .cc5-sequence-step, .cc5-mistake-half',
        subIcon: '.cc5-scene-part-icon, .cc5-ci-icon, .cc5-mistake-icon, .cc5-list-icon, .cc5-checkbox-indicator',

        /** v16.0.15: a light swish as a new card slides in. Quiet, short, and silent when motion is reduced. */
        swish: function() {
            try {
                if (this.player && this.player.voiceoverEnabled === false) {
                    return;
                }
                if (window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
                    return;
                }
                var AC = window.AudioContext || window.webkitAudioContext;
                if (!AC) {
                    return;
                }
                var ctx = this.swishCtx || (this.swishCtx = new AC());
                if (ctx.state === 'suspended') {
                    ctx.resume();
                }
                var now = ctx.currentTime;
                var len = Math.floor(ctx.sampleRate * 0.45);
                var buf = ctx.createBuffer(1, len, ctx.sampleRate);
                var d = buf.getChannelData(0);
                for (var k = 0; k < len; k++) {
                    d[k] = Math.random() * 2 - 1;
                }
                var src = ctx.createBufferSource();
                src.buffer = buf;
                var bp = ctx.createBiquadFilter();
                bp.type = 'bandpass';
                bp.Q.value = 0.9;
                bp.frequency.setValueAtTime(500, now);
                bp.frequency.exponentialRampToValueAtTime(3200, now + 0.38);
                var g = ctx.createGain();
                g.gain.setValueAtTime(0.0001, now);
                g.gain.exponentialRampToValueAtTime(0.045, now + 0.12);
                g.gain.exponentialRampToValueAtTime(0.0001, now + 0.42);
                src.connect(bp);
                bp.connect(g);
                g.connect(ctx.destination);
                src.start(now);
                src.stop(now + 0.45);
            } catch (e) {
                // Sound is a nicety; never break the lesson over it.
            }
        },

        subStop: function() {
            if (this.subTimer) {
                clearInterval(this.subTimer);
                this.subTimer = null;
            }
            this.subFor = null;
            this.subU = null;
        },

        /**
         * 16.4.2 (Jamie, 25 Dec 2026, "make all text cards the same height so everything looks even"): the items of a
         * good / avoid list, and the halves of the mistake cards, take the height of the tallest one, so rows line up
         * across both columns whatever the text length. Measured again on every resize.
         *
         * @param {Element} scope The slide body.
         */
        evenCards: function(scope) {
            var sets = [
                scope.querySelectorAll('.cc5-dos-donts .cc5-do-item, .cc5-dos-donts .cc5-dont-item'),
                scope.querySelectorAll('.cc5-mistakes-list .cc5-mistake-half')
            ];
            var phone = this.root.classList.contains('cc16--phone');
            sets.forEach(function(list) {
                var items = Array.prototype.slice.call(list);
                items.forEach(function(e) {
                    e.style.minHeight = '';
                });
                if (phone || items.length < 2) {
                    return;
                }
                // offsetHeight, not getBoundingClientRect: the slide is scaled with zoom, and min-height is in the
                // element's own (unscaled) pixels.
                var tallest = items.reduce(function(m, e) {
                    return Math.max(m, e.offsetHeight);
                }, 0);
                if (tallest > 0) {
                    items.forEach(function(e) {
                        e.style.minHeight = Math.ceil(tallest) + 'px';
                    });
                }
            });
            if (!this.evenWired) {
                this.evenWired = true;
                var self = this;
                var t = 0;
                window.addEventListener('resize', function() {
                    window.clearTimeout(t);
                    t = window.setTimeout(function() {
                        if (self.subFor) {
                            self.evenCards(self.subFor);
                        }
                    }, 150);
                });
            }
        },

        subCards: function() {
            var self = this;
            var scope = this.state.layer ? null : this.state.peek !== null ?
                this.screenIn.querySelector('[data-cc16-peek]') :
                (this.screenIn.querySelector('.cc5-prose-active') || this.screenIn.querySelector('.cc5-slide-body'));
            if (!scope || this.screenIn.querySelector('.cc5-prose-activities:not(.cc5-prose-hidden)')) {
                this.subStop();
                return;
            }
            if (scope === this.subFor) {
                return;
            }
            this.subStop();
            this.evenCards(scope);
            // v16.0.18: each card on a slide takes the next colour in a fixed order, so neighbours never
            // match and a learner sees the same pattern on every slide. Heading, shade and outline all come
            // from the one colour. Mistakes stay red, do columns green, don't columns red.
            var TONE = ['blue', 'green', 'purple', 'orange', 'cyan'];
            var ti = 0;
            Array.prototype.forEach.call(scope.querySelectorAll(this.subSel + ', .cc16-ds-tile'), function(e) {
                if (e.offsetHeight <= 0 || e.closest('.cc5-prose-hidden')) {
                    return;
                }
                if (e.matches('.cc5-mistake-item')) {
                    e.removeAttribute('data-cc16-tone');
                } else if (e.matches('.cc5-donts-column')) {
                    e.setAttribute('data-cc16-tone', 'red');
                } else if (e.matches('.cc5-dos-column')) {
                    e.setAttribute('data-cc16-tone', 'green');
                } else {
                    e.setAttribute('data-cc16-tone', TONE[ti % TONE.length]);
                    ti++;
                }
            });
            // The steps: the smallest repeating thing on the slide. A card that holds a list is not a step
            // itself; each item in it is, and the card appears with its first item.
            var steps = [];
            var boxes = [];
            Array.prototype.forEach.call(scope.querySelectorAll(this.subSel + ', ' + this.subLeaf), function(e) {
                if (e.offsetHeight <= 0 || e.closest('.cc5-prose-hidden')) {
                    return;
                }
                if (e.matches(self.subLeaf)) {
                    steps.push({el: e, box: e.closest(self.subSel), words: 0});
                } else if (!e.querySelector(self.subLeaf)) {
                    steps.push({el: e, box: null, words: 0});
                } else {
                    boxes.push(e);
                }
            });
            if (!steps.length) {
                scope.setAttribute('data-cc16-subs', '1');
                return;
            }
            var wc = function(e) {
                return (e.textContent || '').trim().split(/\s+/).length;
            };
            steps.forEach(function(s) {
                s.words = Math.max(6, wc(s.el));
            });
            // The heading of a card with a list is read before its first item.
            boxes.forEach(function(bx) {
                var first = steps.filter(function(s) {
                    return s.box === bx;
                })[0];
                if (first) {
                    var head = bx.querySelector('.cc5-column-header');
                    first.words += head ? wc(head) : 0;
                }
            });
            var sum = steps.reduce(function(a, s) {
                return a + s.words;
            }, 0);
            var acc = 0;
            steps.forEach(function(s) {
                s.start = acc / sum;
                acc += s.words;
                s.el.classList.add('cc16-sub-has');
                s.icon = s.el.querySelector(self.subIcon);
            });
            // 16.4.25: the clip already playing when this slide opened (the previous slide's, in its last moment) is not
            // this slide's narration. Read as this slide's, its position (the end) showed every card at once for half a
            // second before the new clip began, then hid them again (Jamie: cards "appear, disappear, then animate in").
            var carried = this.player && this.player.currentAudio && !this.player.currentAudio.paused ?
                this.player.currentAudio : null;
            var st = {steps: steps, boxes: boxes, shown: 0, born: Date.now(), now: -1, eq: null, win: null, carried: carried,
                carriedSrc: carried ? (carried.currentSrc || carried.src) : null};
            this.subFor = scope;
            this.subU = st;
            // 16.4.4: the text card being read decides which of the slide's pictures is shown.
            // 16.4.31: each mistake is a text card with its own picture; its red and green halves share it.
            var partEls = Array.prototype.slice.call(scope.querySelectorAll(
                '.cc5-scene-part, .cc5-concept-insight, .cc5-insight-chip, .cc5-mistake-item'));
            this.partNow = 0;
            var showPart = function(el) {
                var pi = partEls.indexOf(el);
                if (pi < 0 && el && el.closest) {
                    pi = partEls.indexOf(el.closest('.cc5-mistake-item'));
                }
                if (pi >= 0 && pi !== self.partNow && self.subU === st) {
                    self.partNow = pi;
                    self.cardPicture();
                }
            };
            // 16.4.2: the cards are now in the shell's hands; the CSS that kept them hidden until this point lets go.
            scope.setAttribute('data-cc16-subs', '1');
            var body5 = scope.closest('.cc5-slide-body');
            if (body5) {
                body5.setAttribute('data-cc16-subs', '1');
            }
            var whole = this.state.peek !== null;
            var showBox = function(bx) {
                if (bx && bx.classList.contains('cc16-sub-wait')) {
                    bx.classList.remove('cc16-sub-wait');
                    bx.classList.remove('cc16-sub-in');
                    void bx.offsetWidth;
                    bx.classList.add('cc16-sub-in');
                }
            };
            var show = function(i) {
                var s = steps[i];
                if (i > 0 || st.started) {
                    self.swish();
                }
                showBox(s.box);
                s.el.classList.remove('cc16-sub-wait');
                s.el.classList.remove('cc16-sub-in');
                void s.el.offsetWidth;
                s.el.classList.add('cc16-sub-in');
                if (!whole) {
                    showPart(s.el);
                    // 16.4.50 (Jamie, 26 Dec 2026): a text card that appears below the fold is brought into view.
                    self.revealInView(s.el);
                }
                self.scrollCue();
            };
            var hide = function(i) {
                var s = steps[i];
                s.el.classList.remove('cc16-sub-in');
                s.el.classList.add('cc16-sub-wait');
            };
            var fixBoxes = function(upto) {
                // A card with a list is hidden until one of its items has been reached.
                boxes.forEach(function(bx) {
                    var reached = steps.some(function(s, k) {
                        return s.box === bx && k <= upto;
                    });
                    if (!reached) {
                        bx.classList.remove('cc16-sub-in');
                        bx.classList.add('cc16-sub-wait');
                    }
                });
            };
            if (!whole) {
                // 16.4.2 (Jamie, 25 Dec 2026, "the first text card is still animating in before the image"): every
                // card waits, including the first, until the slide's picture has faded in; then the first card comes
                // in. One sequence, owned here: picture, then card 1, then the rest with the narration.
                steps.forEach(function(s, i) {
                    hide(i);
                });
                fixBoxes(-1);
                var root5 = this.screenIn.querySelector('.cc5-player');
                var hasImg = !!this.screenIn.querySelector('.cc5-slide-image-wrapper img.cc5-slide-image');
                var waited = 0;
                var firstIn = function() {
                    if (self.subU !== st) {
                        return;
                    }
                    if (hasImg && self.picBusy(root5) && waited < 3500) {
                        waited += 50;
                        window.setTimeout(firstIn, 50);
                        return;
                    }
                    // The picture's own fade takes .35s; the card follows it.
                    window.setTimeout(function() {
                        if (self.subU === st && steps[0].el.classList.contains('cc16-sub-wait')) {
                            fixBoxes(0);
                            show(0);
                        }
                    }, hasImg ? 380 : 0);
                };
                window.setTimeout(firstIn, 0);
            }
            st.shown = whole ? steps.length : 1;
            var mark = function(idx) {
                if (idx === st.now) {
                    return;
                }
                st.now = idx;
                steps.forEach(function(s, i) {
                    s.el.classList.toggle('cc16-sub-now', i === idx);
                    if (s.icon) {
                        s.icon.classList.toggle('cc16-icon-now', i === idx);
                    }
                });
                if (st.eq && st.eq.parentNode) {
                    st.eq.parentNode.removeChild(st.eq);
                }
                st.eq = null;
                if (idx >= 0) {
                    st.eq = document.createElement('span');
                    st.eq.className = 'cc16-eq';
                    st.eq.setAttribute('aria-hidden', 'true');
                    st.eq.innerHTML = '<i></i><i></i><i></i><i></i>';
                    steps[idx].el.appendChild(st.eq);
                }
            };
            this.subTimer = setInterval(function() {
                var ps = self.player && self.player._proseSync;
                var a = ps && ps.audio;
                if (!a && self.player && self.player.currentAudio) {
                    // A card with its own clip: the clip is the card's whole window.
                    a = self.player.currentAudio;
                    ps = null;
                }
                // The clip that was still playing when this slide was built belongs to the last slide (auto-advance
                // builds the new slide as the old clip finishes). Ignore it until its source changes or it ends. An old
                // clip's tail never lasts two seconds, so after that it is this slide's own clip (a slide built late,
                // say in a background tab) and is used again; before 16.4.26 such a slide never showed its later cards.
                if (!ps && a && st.carried) {
                    if ((a.currentSrc || a.src) !== st.carriedSrc || a.ended || a.paused ||
                        Date.now() - st.born > 2000) {
                        st.carried = null;
                    } else {
                        a = null;
                    }
                }
                var playing = !!a && !a.paused && !a.ended && a.currentTime > 0;
                // 16.4.33 (Jamie, 26 Dec 2026, "I've paused the voiceover ... the animated voiceover graphic is still
                // playing"): the bars on the card being read stand still while the voice is paused.
                self.root.classList.toggle('cc16-vo-still', !playing);
                if (playing) {
                    st.started = true;
                    var t = a.currentTime;
                    var s0 = 0;
                    var s1 = a.duration;
                    if (ps && ps.bounds && ps.bounds.length && ps.lastSeg !== undefined && ps.lastSeg >= 0 &&
                        ps.bounds[ps.lastSeg] > 0) {
                        s0 = ps.lastSeg > 0 ? ps.bounds[ps.lastSeg - 1] : 0;
                        s1 = ps.bounds[ps.lastSeg];
                    }
                    if (!(s1 > s0) || !isFinite(s1) || t < s0 - 1 || t > s1 + 1) {
                        // No usable window: read at about 2.4 words a second from when playing began.
                        s0 = st.win !== null && st.win !== undefined ? st.win : t;
                        st.win = s0;
                        s1 = s0 + sum / 2.4;
                    }
                    // 16.4.13 (Jamie, 25 Dec 2026, 20:06: "voiceover playing on third card before card visible"): a card
                    // comes in a little BEFORE the voice reaches it, never after. Timings estimated from word counts
                    // (one clip for the whole topic) get a bigger lead than a card's own clip.
                    var lead = (ps && ps.estimated !== false && !ps.exact ? 2.5 : 0.8) / Math.max(1, s1 - s0);
                    var f = Math.min(0.999, Math.max(0, (t - s0) / (s1 - s0) + lead));
                    var idx = 0;
                    // 16.4.19 (Jamie, 25 Dec 2026, 22:28: "some of them are just a little bit out"): a card's start
                    // inside the slide's clip is snapped to the real pause in the recording nearest its word-share
                    // estimate, so the card comes in 0.5s before the voice reaches it. Word shares alone drift: the
                    // voice reads headings and titles first, pauses longer between cards than inside one, and long
                    // words and figures take longer to say.
                    var snapped = self.cardStartsFromPauses(a, steps, s0, s1);
                    if (snapped) {
                        while (idx < steps.length - 1 && t + 0.5 >= snapped[idx + 1]) {
                            idx++;
                        }
                    } else {
                        while (idx < steps.length - 1 && f >= steps[idx + 1].start) {
                            idx++;
                        }
                    }
                    // Steps not yet reached stay out of sight; steps reached come in. Seeking works the same way.
                    steps.forEach(function(s, k) {
                        var waiting = s.el.classList.contains('cc16-sub-wait');
                        if (k <= idx && waiting) {
                            show(k);
                        } else if (k > idx && !waiting) {
                            hide(k);
                        }
                    });
                    fixBoxes(idx);
                    st.shown = idx + 1;
                    mark(idx);
                    showPart(steps[idx].el);
                } else {
                    mark(-1);
                    if (st.started && !(a && a.ended)) {
                        // Paused (a tab switch, the Pause button): everything stays exactly as it was.
                        return;
                    }
                    if (a && a.ended && st.started) {
                        // The narration finished: nothing is left hidden.
                        for (var q = 0; q < steps.length; q++) {
                            if (steps[q].el.classList.contains('cc16-sub-wait')) {
                                show(q);
                            }
                        }
                        st.shown = steps.length;
                        return;
                    }
                    // v16.2.1: a slide that can be narrated holds on its first step until Play is pressed;
                    // the rest arrive one at a time with the voice. Only a silent slide reveals on a timer.
                    var playBtn = self.root.querySelector('[data-act="play"]');
                    if (playBtn && !playBtn.disabled && !whole) {
                        return;
                    }
                    // Nobody has started the narration: the steps arrive one by one, a beat apart.
                    if (st.shown < steps.length && Date.now() - st.born > 900 + (st.shown - 1) * 450) {
                        show(st.shown);
                        st.shown++;
                    }
                }
            }, 150);
        },

        /**
         * v16.0.12: a slide with a lot of words gives up its picture, so the text gets the whole
         * width and fits without scrolling. Layout only: no words are changed or removed.
         */
        textHeavy: function() {
            // Only the card on screen counts: the body also holds the section's other cards.
            var card = this.screenIn && (this.screenIn.querySelector('.cc5-prose-active .cc5-card') ||
                this.screenIn.querySelector('.cc5-slide-body .cc5-card'));
            var n = card ? (card.textContent || '').replace(/\s+/g, ' ').trim().length : 0;
            if (card && card.closest('.cc5-prose-activities')) {
                n = 0;
            }
            var heavy = n > this.heavyAt;
            this.root.classList.toggle('cc16--text-heavy', heavy);
            // v16.0.14: a long slide keeps its picture, as a slim portrait; only a slide with no usable
            // picture gives up the column.
            var slim = heavy && this.imageReady();
            this.root.classList.toggle('cc16--slim', slim);
            if (heavy && !slim) {
                // The player already knows how to lay out a screen without a picture.
                this.root.classList.remove('cc16--has-image');
            }
        },

        /**
         * 16.4.50 (Jamie, 26 Dec 2026, "when the text cards go below the fold line ... can it auto scroll?"): while the
         * voice reads, the text card that has just appeared is scrolled into view if it sits below the visible area.
         * A learner who has scrolled by hand in the last few seconds is left where they are.
         *
         * @param {Element} el The text card just shown.
         */
        revealInView: function(el) {
            var self = this;
            if (!el || !this.screenIn) {
                return;
            }
            if (!this._scrollWatch) {
                this._scrollWatch = true;
                var mark = function() {
                    self.userScrollAt = Date.now();
                };
                ['wheel', 'touchmove', 'keydown'].forEach(function(ev) {
                    self.root.addEventListener(ev, mark, {passive: true});
                });
            }
            if (Date.now() - (this.userScrollAt || 0) < 4000) {
                return;
            }
            this.revealAt = Date.now();
            window.setTimeout(function() {
                var sc = el.parentElement;
                while (sc && sc !== self.root && !(sc.scrollHeight > sc.clientHeight + 4 &&
                        /auto|scroll/.test(window.getComputedStyle(sc).overflowY))) {
                    sc = sc.parentElement;
                }
                if (!sc || sc === self.root) {
                    return;
                }
                var r = el.getBoundingClientRect();
                var b = sc.getBoundingClientRect();
                var below = r.bottom - (b.bottom - 16);
                if (below > 4) {
                    var d = Math.min(below, r.top - b.top - 16);
                    if (d > 4) {
                        sc.scrollTo({top: sc.scrollTop + d, behavior: self.opts.calm ? 'auto' : 'smooth'});
                    }
                }
            }, 120);
        },

        /**
         * 16.4.52 (Jamie, 26 Dec 2026, "your scroll for more icon is terrible"): no label. Auto-scroll (revealInView)
         * brings each new card into view; this cue only appears when text is still hidden below once that has had
         * its chance: a single card taller than the screen, a learner who scrolled back up, or review mode after
         * Back. It is a soft fade over the bottom of the text column with a small round arrow in the theme colour.
         * The arrow is a real button that only scrolls: the old pill let the click fall through to the card under
         * it, which restarted that card's voice and looked like the slide had reset.
         */
        scrollCue: function() {
            var sc = this.screenIn;
            var stage = sc && sc.parentNode;
            if (!stage) {
                return;
            }
            var self = this;
            var cue = stage.querySelector(':scope > .cc16-more');
            if (!cue) {
                cue = document.createElement('div');
                cue.className = 'cc16-more';
                cue.innerHTML = '<button type="button" class="cc16-more-btn" tabindex="-1" aria-label="' +
                    esc(this.S.scrollMore || 'Show more below') + '">' + fa('chevron-down') + '</button>';
                stage.appendChild(cue);
                cue.querySelector('.cc16-more-btn').addEventListener('click', function(e) {
                    e.preventDefault();
                    e.stopPropagation();
                    var s = self.cueScroller;
                    if (s) {
                        self.userScrollAt = Date.now();
                        s.scrollTo({top: s.scrollTop + Math.round(s.clientHeight * 0.8),
                            behavior: self.opts.calm ? 'auto' : 'smooth'});
                    }
                });
                sc.addEventListener('scroll', function() {
                    self.scrollCue();
                }, {passive: true});
            }
            // Sit over the text column only, never over the picture beside it.
            var col = sc.querySelector('.cc5-slide-body') || sc;
            var sr = stage.getBoundingClientRect();
            var cr = col.getBoundingClientRect();
            var scr = sc.getBoundingClientRect();
            cue.style.left = Math.max(0, cr.left - sr.left) + 'px';
            cue.style.right = Math.max(0, sr.right - Math.min(cr.right, scr.right)) + 'px';
            cue.style.bottom = Math.max(0, sr.bottom - Math.min(cr.bottom, scr.bottom)) + 'px';
            // 16.4.50: on a slide the text column scrolls on its own (.cc5-slide-body), not the screen around it.
            var scroller = col !== sc && col.scrollHeight > col.clientHeight + 4 ? col : sc;
            this.cueScroller = scroller;
            if (scroller !== sc && !scroller.hasAttribute('data-cc16-cue')) {
                scroller.setAttribute('data-cc16-cue', '1');
                scroller.addEventListener('scroll', function() {
                    self.scrollCue();
                }, {passive: true});
            }
            // Only text the learner can already see counts: cards still waiting their turn keep their space in the
            // layout (so scrollHeight says "more") but there is nothing to read there yet.
            var limit = scroller.getBoundingClientRect().bottom - 8;
            var more = scroller.scrollHeight - scroller.clientHeight - scroller.scrollTop > 10 &&
                Array.prototype.some.call(scroller.querySelectorAll('p, li, h3, h4, h5, .cc5-column-header'), function(el) {
                    if (el.closest('.cc5-prose-hidden, .cc16-sub-wait, [hidden], .cc16-more')) {
                        return false;
                    }
                    var r = el.getBoundingClientRect();
                    return r.height > 0 && r.bottom > limit;
                });
            // Give auto-scroll its turn first; look again once it has finished.
            var wait = 900 - (Date.now() - (this.revealAt || 0));
            if (more && wait > 0) {
                window.clearTimeout(this.cueT);
                this.cueT = window.setTimeout(function() {
                    self.scrollCue();
                }, wait + 20);
            }
            var on = more && wait <= 0 && !this.root.classList.contains('cc16--layer');
            cue.classList.toggle('is-on', on);
            cue.querySelector('.cc16-more-btn').tabIndex = on ? 0 : -1;
        },

        /**
         * v16.0.13: one dot for each card on the slide, in the footer. Filled for cards already
         * read, ringed for the one on screen, and a tap on a read card brings it back (the same
         * route as the menu's card list). Nothing here changes any text.
         */
        dots: function() {
            var grid = this.screenIn && this.screenIn.querySelector('.cc5-prose-grid[data-prose-seq]');
            if (!grid || this.state.layer) {
                return '';
            }
            var cards = grid.querySelectorAll(':scope > [data-prose-index]');
            if (cards.length < 2) {
                return '';
            }
            var S = this.S;
            var act = grid.querySelector('.cc5-prose-active');
            var ai = act ? +act.getAttribute('data-prose-index') : 0;
            var acts = this.screenIn.querySelector('.cc5-prose-activities');
            var actsShown = !!acts && !acts.classList.contains('cc5-prose-hidden');
            var view = this.state.peek !== null ? this.state.peek : (actsShown ? -1 : ai);
            // V16.3.78 FIX-CC-DOTS-NUMBERED (Jamie, 25 Dec 2026, 09:39): "the progress square
            // dots... is pretty useless... change it from square dots to numbered circles."
            // Every dot now shows its own card number so a learner can actually tell which
            // card they're on and how many are left, instead of reading a row of identical
            // marks. Colour is handled entirely by CSS (.cc16-cd / .is-cur / .is-done) reading
            // the live theme's own accent colour - nothing here picks a colour.
            var h = '<div class="cc16-cds" role="group" aria-label="' + esc(S.cardsOnScreen) + '">';
            cards.forEach(function(c) {
                var k = +c.getAttribute('data-prose-index');
                var here = k === view;
                var open = k <= ai;
                h += '<button type="button" class="cc16-cd' + (here ? ' is-cur' : '') + (k < ai || (k === ai && actsShown) ? ' is-done' : '') +
                    '" data-card="' + k + '"' + (here ? ' aria-current="true"' : '') + (open ? '' : ' aria-disabled="true" tabindex="-1"') +
                    ' aria-label="' + esc(S.cardN.replace('{$a}', k + 1)) + '"><span aria-hidden="true">' + (k + 1) + '</span></button>';
            });
            if (acts) {
                // v16.0.15: the activity is the last screen of the topic, so it has its own dot.
                var ao = actsShown || ai >= cards.length - 1;
                h += '<button type="button" class="cc16-cd cc16-cd--act' + (view === -1 ? ' is-cur' : '') + '" data-card="acts"' +
                    (view === -1 ? ' aria-current="true"' : '') + (ao ? '' : ' aria-disabled="true" tabindex="-1"') +
                    ' aria-label="' + esc(S.kindActivity) + '">' + fa('trophy') + '</button>';
            }
            return h + '</div>';
        },

        /**
         * v16.0.13: click a card that is on screen to hear it again. Only the card's own saved
         * clip is played; nothing is generated, so it can never spend credits.
         */
        replayCard: function(ev) {
            var t = ev.target;
            if (!t || !t.closest || !this.screenIn || this.state.layer) {
                return;
            }
            if (t.closest('a, button, input, select, textarea, label, summary, [role="button"], .cc5-prose-activities')) {
                return;
            }
            var sel = window.getSelection && window.getSelection();
            if (sel && String(sel).length) {
                return;
            }
            var vo = t.closest('[data-vo-card]');
            var p = this.player;
            if (!vo || !this.screenIn.contains(vo) || !p || !p.voiceoverEnabled || p.voiceoverMuted ||
                !vo.closest('.cc5-prose-active, [data-cc16-peek]')) {
                return;
            }
            var btn = this.screenIn.querySelector('.cc5-voiceover-btn-large[data-section-id]');
            var section = btn && p.findSectionForNarration ? p.findSectionForNarration(btn.getAttribute('data-section-id')) : null;
            var idx = parseInt(vo.getAttribute('data-vo-card'), 10);
            if (section && !isNaN(idx) && p.playPreparedCardNarration) {
                p.playPreparedCardNarration(section, idx);
                var self = this;
                window.setTimeout(function() {
                    self.bar();
                }, 150);
            }
        },

        /**
         * 16.4.42: on a page reached with Back (a "peek"), start THAT page's own saved clip. Per-card narration is
         * keyed to the furthest card the learner reached, so the player's own Play button started the later
         * page's voice there (measured: slide 2 reached with Back played voiceover_c2, slide 3's clip). Nothing is
         * generated, so this never spends credits.
         *
         * @return {Boolean} True when a clip for the peeked page was started.
         */
        playPeekCard: function() {
            var p = this.player;
            if (this.state.peek === null || !this.screenIn || !p || !p.playPreparedCardNarration ||
                    !p.voiceoverEnabled || p.voiceoverMuted) {
                return false;
            }
            var box = this.screenIn.querySelector('.cc5-prose-grid [data-prose-index="' + this.state.peek + '"]');
            var vo = box ? (box.matches('[data-vo-card]') ? box : box.querySelector('[data-vo-card]')) : null;
            var btn = this.screenIn.querySelector('.cc5-voiceover-btn-large[data-section-id]');
            var section = btn && p.findSectionForNarration ? p.findSectionForNarration(btn.getAttribute('data-section-id')) : null;
            var idx = vo ? parseInt(vo.getAttribute('data-vo-card'), 10) : NaN;
            if (!section || isNaN(idx)) {
                return false;
            }
            return p.playPreparedCardNarration(section, idx) !== false;
        },

        heavyAt: 560,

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
            cl.toggle('cc16--has-image', this.imageReady());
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

        /**
         * True only when the screen's picture has actually loaded. A slot whose picture is
         * missing, still loading or broken must not take half the card: the screen's own
         * cards get the full width instead. A broken picture is dropped for learners.
         */
        imageReady: function() {
            if (this.nopic) {
                return false;
            }
            var self = this;
            var box = this.screenIn.querySelector('.cc5-slide-image-container');
            var img = box && box.querySelector('img');
            if (!img) {
                return false;
            }
            if (img.loading === 'lazy') {
                img.loading = 'eager';
            }
            if (img.complete) {
                if (img.naturalWidth > 0) {
                    return true;
                }
                if (!this.isStaff() && !box.classList.contains('cc16-img-failed')) {
                    box.classList.add('cc16-img-failed');
                }
                return false;
            }
            if (!img.cc16Wait) {
                img.cc16Wait = true;
                var again = function() {
                    var ok = self.imageReady();
                    self.root.classList.toggle('cc16--has-image', ok);
                    self.root.classList.toggle('cc16--slim', ok && self.root.classList.contains('cc16--text-heavy'));
                };
                img.addEventListener('load', again);
                img.addEventListener('error', again);
            }
            return false;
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
                if (self.isDone(it, items, true)) {
                    d++;
                }
            });
            return n ? Math.round(d / n * 100) : 0;
        },

        /** v16.0.1: how many cards a screen steps through (its activity block not counted). */
        cardCount: function(it) {
            var sec = (this.sectionsOf(it.topicId) || [])[it.index] || {};
            return (sec.cards || []).filter(function(c) {
                return c && c.cardType && c.cardType !== 'decision-point';
            }).length;
        },

        /** v16.0.5: does this topic end with an activity (which counts as a slide)? */
        hasActivity: function(it) {
            if (this.player && this.player.activitiesEnabled === false) {
                return false;
            }
            var sec = (this.sectionsOf(it.topicId) || [])[it.index] || {};
            return (sec.cards || []).some(function(c) {
                return c && c.cardType === 'decision-point';
            });
        },

        /** v16.0.5: slides in a topic: its learning slides plus the activity. */
        slidesIn: function(it) {
            return this.cardCount(it) + (this.hasActivity(it) ? 1 : 0);
        },

        /* ------------------------------------------------------------------ */
        /* v16.0.7: the welcome page                                           */
        /* ------------------------------------------------------------------ */

        /**
         * How long each topic takes, from the player's course time (real narration lengths).
         * Cached until the manifest, the check questions or the narration speed change.
         *
         * @return {Object} {bySection: {sectionId: seconds}, total, est}
         */
        times: function() {
            var p = this.player;
            if (!p || !p.courseTime) {
                return {bySection: {}, total: 0, est: null};
            }
            var stamp = [this.extrasReady ? 1 : 0, this.state.speed, (this.extras.questions || []).length].join('|');
            if (this.timeCache && this.timeCache.m === p.manifest && this.timeCache.stamp === stamp) {
                return this.timeCache.v;
            }
            var est = p.courseTime();
            var by = {};
            est.topics.forEach(function(row) {
                (row.sections || []).forEach(function(s) {
                    by[String(s.id)] = s.seconds;
                });
            });
            var v = {bySection: by, total: est.seconds, est: est};
            this.timeCache = {m: p.manifest, stamp: stamp, v: v};
            return v;
        },

        /** Seconds of one learner topic (a learning screen and its activity). */
        topicSeconds: function(it) {
            var sec = (this.sectionsOf(it.topicId) || [])[it.index] || {};
            return this.times().bySection[String(sec.id)] || 0;
        },

        /** "7 min", "1 hr", "1 hr 5 min". */
        fmtMin: function(seconds, isTotal) {
            var S = this.S;
            var m = Time.minutes(seconds, isTotal);
            if (m < 60) {
                return S.wlMin.replace('{$a}', m);
            }
            var h = Math.floor(m / 60);
            var r = m % 60;
            return r ? S.wlHrMin.replace('{$a->h}', h).replace('{$a->m}', r) : S.wlHr.replace('{$a}', h);
        },

        /** Seconds still to do: unfinished topics and unfinished knowledge checks. */
        secondsLeft: function(items) {
            var self = this;
            var left = 0;
            items.forEach(function(it) {
                if (it.tn && !self.isDone(it, items)) {
                    left += self.topicSeconds(it);
                } else if (it.kind === 'check' && !self.isDone(it, items)) {
                    left += (it.count || 0) * Time.QUESTION_SECONDS;
                }
            });
            return left;
        },

        /**
         * v16.0.18: up to three mapping pills in the header (PC, KE, PE) saying what this slide is mapped to.
         * Each pill lists its codes (first two, then +N); the full list and meaning are in the tooltip.
         *
         * @param {Object} it The current item.
         * @return {String}
         */
        mapPills: function(it) {
            if (!it || !it.topicId) {
                return '';
            }
            var sec = (this.sectionsOf(it.topicId) || [])[it.index];
            if (!sec) {
                return '';
            }
            var codes = this.mapCodes(sec);
            var defs = [['pc', 'PC', 'Performance criteria'], ['ke', 'KE', 'Knowledge evidence'], ['pe', 'PE', 'Performance evidence']];
            var out = '';
            defs.forEach(function(d) {
                var list = codes[d[0]] || [];
                if (!list.length) {
                    return;
                }
                var shown = list.slice(0, 2).join(', ') + (list.length > 2 ? ' +' + (list.length - 2) : '');
                out += '<span class="cc16-map cc16-map--' + d[0] + '" tabindex="0" title="' + esc(d[2] + ': ' + list.join(', ')) +
                    '" aria-label="' + esc(d[2] + ': ' + list.join(', ')) + '"><b>' + d[1] + '</b> ' + esc(shown) + '</span>';
            });
            return out ? '<div class="cc16-maps">' + out + '</div>' : '';
        },

        /**
         * v16.3.38: a code list with each run of three or more consecutive numbers collapsed, so
         * KE15, KE16 ... KE32 reads "KE15-KE32" instead of filling the card.
         *
         * @param {Array} list Codes such as ["KE1", "KE2", "KE3"].
         * @return {String}
         */
        rangeCodes: function(list) {
            var out = [];
            var run = [];
            var flush = function() {
                if (run.length >= 3) {
                    out.push(run[0].raw + '\u2013' + run[run.length - 1].raw);
                } else {
                    run.forEach(function(r) {
                        out.push(r.raw);
                    });
                }
                run = [];
            };
            (list || []).forEach(function(raw) {
                var m = /^([A-Za-z]*)(\d+)$/.exec(raw);
                if (!m) {
                    flush();
                    out.push(raw);
                    return;
                }
                var cur = {raw: raw, pre: m[1], n: parseInt(m[2], 10)};
                var last = run[run.length - 1];
                if (last && (last.pre !== cur.pre || cur.n !== last.n + 1)) {
                    flush();
                }
                run.push(cur);
            });
            flush();
            return out.join(', ');
        },

        /** A section's PC, KE and PE codes, as {pc: [], ke: [], pe: []}. */
        mapCodes: function(sec) {
            var cm = sec.coversMappings || {};
            var flat = function(list) {
                var out = [];
                (Array.isArray(list) ? list : []).forEach(function(x) {
                    var v = String(x && typeof x === 'object' ? (x.code || x.id || x.number || '') : x).trim();
                    if (v && out.indexOf(v) < 0) {
                        out.push(v);
                    }
                });
                return out;
            };
            var pc = this.sectionCodes(sec);
            flat(cm.pc).forEach(function(v) {
                if (pc.indexOf(v) < 0) {
                    pc.push(v);
                }
            });
            return {pc: pc, ke: flat(cm.ke), pe: flat(cm.pe)};
        },

        /**
         * The welcome page: the course, how long it takes, what is next, and a card per topic.
         * player5 puts this in its topics view when the v16 player is on.
         *
         * @return {String}
         */
        welcomeHtml: function() {
            var self = this;
            var S = this.S;
            var p = this.player;
            var items = this.items();
            var tops = items.filter(function(x) {
                return x.tn;
            });
            var t = this.times();
            var doneN = tops.filter(function(x) {
                return self.isDone(x, items);
            }).length;
            var acts = 0;
            var mapped = false;
            var cards = tops.map(function(it) {
                var i = items.indexOf(it);
                var sec = (self.sectionsOf(it.topicId) || [])[it.index] || {};
                var codes = self.mapCodes(sec);
                if (codes.pc.length || codes.ke.length || codes.pe.length) {
                    mapped = true;
                }
                var hasAct = self.hasActivity(it);
                if (hasAct) {
                    acts++;
                }
                return {it: it, i: i, codes: codes, act: hasAct, slides: self.slidesIn(it), secs: self.topicSeconds(it),
                    done: self.isDone(it, items), open: self.reachable(i, items, 0)};
            });
            // What the big button does: the first thing not yet done that the learner can open.
            var next = null;
            for (var k = 1; k < items.length; k++) {
                if (items[k].kind !== 'finish' && !this.isDone(items[k], items) && this.reachable(k, items, 0)) {
                    next = k;
                    break;
                }
            }
            var nextIt = next !== null ? items[next] : null;
            var linear = items.some(function(x, i) {
                return i > 0 && !self.reachable(i, items, 0);
            }) || !!(this.extras.config || {}).linear;
            var label;
            if (!nextIt) {
                label = S.reviewTopics;
                next = tops.length ? items.indexOf(tops[0]) : 0;
            } else if (nextIt.tn) {
                label = (doneN ? S.wlContinueN : S.wlStartN).replace('{$a}', nextIt.tn);
            } else {
                label = S.continue + ': ' + nextIt.title;
            }
            var upNextKey = nextIt && nextIt.tn ? nextIt.key : null;
            var avg = tops.length ? t.total / Math.max(1, tops.length) : 0;
            var intro = (linear ? S.wlIntroOrder : S.wlIntroFree) + (avg ? ' ' + S.wlEachAbout.replace('{$a}', this.fmtMin(avg)) : '') +
                (tops.length && acts * 2 >= tops.length ? ' ' + S.wlActivityNote : '');
            var pct = tops.length ? Math.round(doneN / tops.length * 100) : 0;
            var listen = p && p.voiceoverEnabled && p.progressionMode === 'voiceover';
            var chip = function(icon, text) {
                return '<span class="cc16-wl-chip">' + fa(icon) + esc(text) + '</span>';
            };

            var h = '<div class="cc16-wl">';
            h += '<div class="cc16-wl-head"><section class="cc16-wl-hero" aria-labelledby="cc16-wl-h1">';
            // V16.3.71: "Welcome, {firstname}" (Jamie, 25 Dec 2026, 09:10) - only the eyebrow
            // label changes; the <h1> below stays the activity name, matching the approved
            // mockup. Falls back to the plain "Welcome" string when there is no first name
            // (guest, or a site that strips it) rather than ever showing "Welcome, ".
            var welcomeLabel = this.cfg.userFirstName ? S.wlWelcomeName.replace('{$a}', this.cfg.userFirstName) : S.welcome;
            h += '<div class="cc16-eyebrow">' + esc(welcomeLabel) + '</div>';
            h += '<h1 id="cc16-wl-h1" class="cc16-wl-h1">' + esc(this.cfg.activityName || S.welcome) + '</h1>';
            h += '<div class="cc16-wl-chips">' + chip('list-ul', tops.length === 1 ? S.wlOneTopic : S.wlNTopics.replace('{$a}', tops.length));
            if (t.total) {
                h += chip('clock', S.wlAbout.replace('{$a}', this.fmtMin(t.total, true)));
            }
            if (acts) {
                h += chip('star', acts === 1 ? S.wlOneActivity : S.wlNActivities.replace('{$a}', acts));
            }
            h += '</div><p class="cc16-wl-intro">' + esc(intro) + '</p>';
            h += '<div class="cc16-wl-cta"><button type="button" class="cc16-btn cc16-btn--primary cc16-btn--lg" data-go="' + next + '">' +
                esc(label) + ' ' + fa('arrow-right') + '</button></div></section>';
            h += '<aside class="cc16-wl-side">';
            if (listen) {
                h += '<div class="cc16-wl-listen"><span class="cc16-wl-listen-i" aria-hidden="true">' + fa('volume-high') + '</span>' +
                    '<div><b>' + esc(S.wlListenTitle) + '</b><span>' + esc(S.wlListenBody) + '</span></div></div>';
            }
            h += '<div class="cc16-wl-prog"><div class="cc16-wl-ring" style="--p:' + pct + '" aria-hidden="true"><b>' + pct + '%</b></div>' +
                '<div class="cc16-wl-prog-b"><div class="cc16-wl-prog-t"><b>' + esc(S.wlYourProgress) + '</b><span>' +
                esc(S.nOfMTopics.replace('{$a->n}', doneN).replace('{$a->m}', tops.length)) + '</span></div>' +
                '<div class="cc16-wl-bar" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="' + pct +
                '" aria-label="' + esc(S.wlYourProgress) + '"><i style="width:' + pct + '%"></i></div>';
            if (pct >= 100) {
                h += '<span class="cc16-wl-left">' + esc(S.moduleComplete) + '</span>';
            } else if (doneN && t.total) {
                h += '<span class="cc16-wl-left">' + esc(S.wlLeft.replace('{$a}', this.fmtMin(this.secondsLeft(items)))) + '</span>';
            }
            h += '</div>';
            h += '</div></aside></div>';
            // 16.4.0: narrations that still read out a print header pasted in with the source text. The text on the
            // slides was cleaned on upgrade; re-recording costs credits, so the teacher decides (Jamie, 25 Dec 2026).
            var voJunk = this.cfg.canManage && p && p.manifest && Array.isArray(p.manifest.printJunkVoice) ?
                p.manifest.printJunkVoice.length : 0;
            if (voJunk) {
                h += '<div class="cc16-alert cc16-alert--warning cc16-wl-vojunk" role="status">' + fa('microphone-lines') +
                    '<div><p>' + esc(S.voJunk.replace('{$a}', voJunk)) + '</p><button type="button" class="cc16-btn ' +
                    'cc16-btn--secondary cc16-btn--sm" data-act="cleanvo">' + fa('rotate') + ' ' +
                    esc(S.voJunkBtn.replace('{$a}', voJunk)) + '</button></div></div>';
            }

            // 16.4.2 (Jamie, 25 Dec 2026): the small sentence beside TOPICS is gone; the cards already show time and mapping.
            h += '<div class="cc16-wl-sh"><h2>' + esc(S.screens) + '</h2></div><ol class="cc16-wl-grid">';
            cards.forEach(function(c) {
                var it = c.it;
                var isNext = it.key === upNextKey;
                var state = c.done ? 'done' : isNext ? 'next' : !c.open ? 'lock' : 'todo';
                var status = c.done ? S.done : isNext ? S.wlUpNext : !c.open ? S.locked : S.wlNotStarted;
                var badge = c.done ? fa('check') : !c.open ? fa('lock') : esc(String(it.tn));
                var meta = '';
                if (c.secs) {
                    meta += '<span>' + fa('clock', 'regular') + esc(self.fmtMin(c.secs)) + '</span>';
                }
                meta += '<span>' + fa('display') + esc(c.slides === 1 ? S.wlOneSlide : S.nCards.replace('{$a}', c.slides)) + '</span>';
                if (c.act) {
                    meta += '<span>' + fa('star', 'regular') + esc(S.wlOneActivity) + '</span>';
                }
                var tags = '';
                [['pc', S.wlPc, S.wlPcFull], ['ke', S.wlKe, S.wlKeFull], ['pe', S.wlPe, S.wlPeFull]].forEach(function(m) {
                    if (c.codes[m[0]].length) {
                        tags += '<span class="cc16-wl-tag" title="' + esc(m[2]) + '"><abbr title="' + esc(m[2]) + '">' + esc(m[1]) +
                            '</abbr> ' + esc(self.rangeCodes(c.codes[m[0]])) + '</span>';
                    }
                });
                h += '<li class="cc16-wl-card is-' + state + '"><button type="button" class="cc16-wl-cardbtn" data-go="' + c.i + '"' +
                    (c.open ? '' : ' aria-disabled="true"') + '>' +
                    '<span class="cc16-wl-ctop"><span class="cc16-wl-num" aria-hidden="true">' + badge + '</span>' +
                    '<span class="cc16-wl-status">' + esc(status) + '</span></span>' +
                    '<span class="cc16-wl-title">' + esc(it.title) + '</span>' +
                    '<span class="cc16-wl-meta">' + meta + '</span>' +
                    (tags ? '<span class="cc16-wl-tags">' + tags + '</span>' : '') +
                    '<span class="cc16-wl-cbar" aria-hidden="true"><i style="width:' + (c.done ? 100 : 0) + '%"></i></span>' +
                    '</button></li>';
            });
            h += '</ol></div>';
            return h;
        },

        /** v16.0.5: which slide of the topic on screen is showing, as {n, m}, or null. */
        slidePos: function() {
            var grid = this.screenIn.querySelector('.cc5-prose-grid[data-prose-seq]');
            if (!grid || this.state.layer) {
                return null;
            }
            var cardsN = grid.querySelectorAll(':scope > [data-prose-index]').length;
            var actBlock = this.screenIn.querySelector('.cc5-prose-activities');
            var actOn = !!actBlock && !actBlock.classList.contains('cc5-prose-hidden') && this.state.peek === null;
            var m = cardsN + (actBlock ? 1 : 0);
            var actEl = grid.querySelector('.cc5-prose-active');
            var shown = actOn ? m - 1 : this.state.peek !== null ? this.state.peek : (actEl ? +actEl.getAttribute('data-prose-index') : 0);
            return m > 1 ? {n: shown + 1, m: m} : null;
        },

        /**
         * v16.0.1: the current screen's cards, as sub-items under its menu row: done, the one
         * on screen, still to come. Read from the screen itself, so the titles are exactly the
         * headings the learner sees. A card not yet reached cannot be opened from here, as
         * moving on still waits for the narration.
         */
        cardRows: function(screenDone) {
            var S = this.S;
            var grid = this.screenIn.querySelector('.cc5-prose-grid[data-prose-seq]');
            if (!grid) {
                return '';
            }
            var cards = grid.querySelectorAll(':scope > [data-prose-index]');
            if (cards.length < 2) {
                return '';
            }
            var act = grid.querySelector('.cc5-prose-active');
            var ai = act ? +act.getAttribute('data-prose-index') : 0;
            var acts = this.screenIn.querySelector('.cc5-prose-activities');
            var actsShown = !!acts && !acts.classList.contains('cc5-prose-hidden');
            var view = this.state.peek !== null ? this.state.peek : (actsShown ? -1 : ai);
            var h = '<div class="cc16-m-cards" role="group" aria-label="' + esc(S.cardsOnScreen) + '">';
            cards.forEach(function(c) {
                var k = +c.getAttribute('data-prose-index');
                var head = c.querySelector('.cc5-unified-title, .cc5-prose-header h4, h3, h4');
                var pill = c.querySelector('.cc5-flow-pill, .cc5-unified-pill, .cc5-card-pill');
                var title = ((head && head.textContent) || (pill && pill.textContent) || S.cardN.replace('{$a}', k + 1)).trim();
                var done = !!screenDone || k < ai || (k === ai && actsShown);
                var here = k === view;
                // A completed screen is reviewable in full. The cards after the last
                // reached card are locked only while the learner is still progressing.
                var open = !!screenDone || k <= ai;
                h += '<button type="button" class="cc16-m-card' + (here ? ' is-cur' : '') + (done ? ' is-done' : '') + '"' +
                    ' data-card="' + k + '"' + (here ? ' aria-current="true"' : '') + (open ? '' : ' aria-disabled="true"') + '>' +
                    '<span class="cc16-m-cst" aria-hidden="true">' + (here ? '<span class="cc16-cdot is-here"></span>' : done ? fa('check') : '<span class="cc16-cdot"></span>') +
                    '</span>' +
                    '<span class="cc16-m-ct">' + esc(title) + '</span>' +
                    '<span class="sr-only">' + esc(done ? S.done : here ? S.youAreHere : open ? '' : S.locked) + '</span></button>';
            });
            if (acts) {
                h += '<button type="button" class="cc16-m-card cc16-m-card--act' + (view === -1 ? ' is-cur' : '') + '" data-card="acts"' +
                    (view === -1 ? ' aria-current="true"' : '') + (actsShown || screenDone ? '' : ' aria-disabled="true"') + '>' +
                    '<span class="cc16-m-cst" aria-hidden="true">' + (view === -1 ? '<span class="cc16-cdot is-here"></span>' : screenDone ? fa('check') :
                    '<span class="cc16-cdot"></span>') + '</span>' +
                    '<span class="cc16-m-ct">' + esc(S.kindActivity) + '</span></button>';
            }
            return h + '</div>';
        },

        /**
         * v16.0.1: the cards of a screen that is not on show, read from the lesson. A card of a
         * finished screen opens that card; on a screen not finished yet only its first card can
         * be opened, as moving on still waits for the narration.
         */
        savedCardRows: function(it, i, rc) {
            var S = this.S;
            var sec = (this.sectionsOf(it.topicId) || [])[it.index] || {};
            var cards = (sec.cards || []).filter(function(c) {
                return c && c.cardType && c.cardType !== 'decision-point';
            });
            if (cards.length + (this.hasActivity(it) ? 1 : 0) < 2) {
                return '';
            }
            var done = this.isDone(it, this.model.items);
            var h = '<div class="cc16-m-cards" role="group" aria-label="' + esc(S.cardsOnScreen) + '">';
            cards.forEach(function(c, k) {
                var title = String(c.title || c.heading || '').trim() || S.cardN.replace('{$a}', k + 1);
                var open = rc && (done || k === 0);
                h += '<button type="button" class="cc16-m-card' + (done ? ' is-done' : '') + '" data-gocard="' + i + ':' + k + '"' +
                    (open ? '' : ' aria-disabled="true"') + '>' +
                    '<span class="cc16-m-cst" aria-hidden="true">' + (done ? fa('check') : '<span class="cc16-cdot"></span>') + '</span>' +
                    '<span class="cc16-m-ct">' + esc(title) + '</span>' +
                    '<span class="sr-only">' + esc(done ? S.done : open ? '' : S.locked) + '</span></button>';
            });
            if (this.hasActivity(it)) {
                h += '<button type="button" class="cc16-m-card cc16-m-card--act' + (done ? ' is-done' : '') + '" data-go="' + i + '"' +
                    (rc && done ? '' : ' aria-disabled="true"') + '><span class="cc16-m-cst" aria-hidden="true">' +
                    (done ? fa('check') : '<span class="cc16-cdot"></span>') + '</span><span class="cc16-m-ct">' + esc(S.kindActivity) +
                    '</span></button>';
            }
            return h + '</div>';
        },

        /**
         * v16.0.1: the progress ring fills from where it was to where it is now, and its number
         * counts up with it. The menu is redrawn on every step, so the ring is drawn at the old
         * value and moved on in the next frame, which is what lets the transition run.
         */
        animateRing: function(from, to) {
            var self = this;
            this.lastPct = to;
            var fg = this.root.querySelector('.cc16-m-panel .cc16-ring-fg');
            var num = this.root.querySelector('.cc16-m-panel .cc16-ring-n');
            if (!fg || from === to) {
                return;
            }
            var c = +fg.getAttribute('stroke-dasharray');
            var calm = this.opts.calm || (window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
            if (calm) {
                fg.setAttribute('stroke-dashoffset', (c * (1 - to / 100)).toFixed(1));
                num.textContent = to + '%';
                return;
            }
            window.requestAnimationFrame(function() {
                fg.setAttribute('stroke-dashoffset', (c * (1 - to / 100)).toFixed(1));
            });
            var start = null;
            var step = function(t) {
                if (start === null) {
                    start = t;
                }
                var k = Math.min(1, (t - start) / 600);
                var e = 1 - Math.pow(1 - k, 3);
                if (num.isConnected) {
                    num.textContent = Math.round(from + (to - from) * e) + '%';
                }
                if (k < 1 && self.lastPct === to) {
                    window.requestAnimationFrame(step);
                }
            };
            window.requestAnimationFrame(step);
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
            var tops = items.filter(function(it) {
                return it.tn;
            });
            var dn = tops.filter(function(it) {
                return self.isDone(it, items, true);
            }).length;
            // v16.0.1: what was already finished the last time the menu was drawn, so a tick that
            // has just been earned can pop in once.
            var seen = this.doneSeen;
            var nowDone = {};
            var cfg = this.cfg;
            var last = typeof this.lastPct === 'number' ? this.lastPct : pct;
            var themeLogo = document.querySelector('img.ll-logo');
            var logoSrc = cfg.logo || (themeLogo ? themeLogo.src : '');
            var h = '<div class="cc16-m-top"><div class="cc16-m-head">' +
                '<div class="cc16-m-brand">' + (logoSrc ? '<img class="cc16-m-logo" src="' +
                esc(logoSrc) + '" alt="' + esc(cfg.siteName || '') + '">' : '') + '</div>' +
                '<button type="button" class="cc16-btn cc16-btn--ghost cc16-btn--icon" data-act="hideMenu" aria-label="' +
                esc(phoneish ? S.closeContents : S.hideContents) + '" title="' + esc(S.hideContents) + ' (M)">' +
                fa('xmark') + '</button></div>' +
                '<div class="cc16-m-title">' + esc(cfg.activityName || '') + '</div>';
            h += '<div class="cc16-m-prog"><div class="cc16-ring" role="img" aria-label="' + esc(S.pctComplete.replace('{$a}', pct)) +
                '">' + this.ring(last, 41, 2) + '<b class="cc16-ring-n">' + last + '%</b></div><div class="cc16-m-progt"><b>' +
                esc(S.nOfMTopics.replace('{$a->n}', dn).replace('{$a->m}', tops.length) + ' ' + S.complete) + '</b><span>' +
                esc(pct >= 100 ? S.moduleComplete : this.times().total ? S.wlLeft.replace('{$a}', this.fmtMin(this.secondsLeft(items))) : '') +
                '</span></div></div>';
            h += '</div>';
            h += '<div class="cc16-m-list cc16-m-list--v5">';
            // v16.0.5 lesson menu: numbered topics (each learning screen), the current one opened
            // to its slides; knowledge checks and results as their own rows. The lesson's own
            // groupings get a small heading only when there is more than one of them.
            var g;
            var multi = this.topics().length > 1;
            var pos = this.slidePos();
            items.forEach(function(it, i) {
                if (it.kind === 'start') {
                    // v16.0.7: the welcome page is the first row, so it can always be found again.
                    var atStart = i === cur;
                    h += '<div class="cc16-m-group"><div class="cc16-m-item is-start' + (atStart ? ' is-cur' : '') + '">' +
                        '<button type="button" class="cc16-m-row" data-go="' + i + '"' + (atStart ? ' aria-current="step"' : '') + '>' +
                        '<span class="cc16-m-num is-start' + (atStart ? ' is-cur' : '') + '" aria-hidden="true">' + fa('house') + '</span>' +
                        '<span class="cc16-m-t"><b>' + esc(S.welcome) + '</b><span class="cc16-m-sub">' + esc(S.wlCourseOverview) +
                        '</span></span></button></div></div>';
                    return;
                }
                if (it.group !== g) {
                    if (g !== undefined) {
                        h += '</div>';
                    }
                    g = it.group;
                    var gName = it.ti !== undefined && self.topics()[it.ti] ? self.topics()[it.ti].title || g : g;
                    h += '<div class="cc16-m-group">' + (g && multi && it.ti !== undefined ?
                        '<div class="cc16-m-sect">' + esc(gName) + '</div>' : '');
                }
                var isCur = i === cur;
                var done = self.isDone(it, items);
                var rc = self.reachable(i, items, cur);
                if (done) {
                    nowDone[it.key] = true;
                }
                var fresh = done && seen && !seen[it.key];
                var kindCls = it.kind === 'check' ? ' is-check' : it.kind === 'finish' ? ' is-finish' : '';
                var badge = done ? fa('check') : it.kind === 'check' ? fa('clipboard-check') : it.kind === 'finish' ? fa('trophy') :
                    esc(String(it.tn || ''));
                var st = '<span class="cc16-m-num' + kindCls + (done ? ' is-done' : isCur ? ' is-cur' : rc ? '' : ' is-lock') +
                    (fresh ? ' is-new' : '') + '" aria-hidden="true">' + badge + '</span>';
                var meta = '';
                var bar = '';
                if (it.tn) {
                    var n = self.slidesIn(it);
                    if (isCur && pos) {
                        meta = S.cardNofM.replace('{$a->n}', pos.n).replace('{$a->m}', pos.m);
                        bar = '<span class="cc16-m-bar" aria-hidden="true"><i style="width:' + Math.round(pos.n / pos.m * 100) +
                            '%"></i></span>';
                    } else if (done) {
                        // The green tick says it; screen readers hear "Done" from the row's label.
                        meta = '';
                    } else {
                        // v16.0.7: slides and time, as on the welcome page.
                        var tsec = self.topicSeconds(it);
                        meta = (n === 1 ? S.wlOneSlide : S.nCards.replace('{$a}', n)) + (tsec ? ' · ' + self.fmtMin(tsec) : '');
                    }
                } else if (it.kind === 'check') {
                    // 16.4.0: a PC's own check says which PC it checks.
                    meta = (it.pc ? 'PC ' + it.pc + ' · ' : '') + S.nQuestions.replace('{$a}', it.count);
                }
                var note = self.notes[it.key];
                var marks = (note && note.bookmarked ? fa('bookmark') : '') + (note && note.note ? fa('note-sticky', 'regular') : '');
                var drop = it.kind === 'content' && self.slidesIn(it) > 1;
                var opened = drop && (self.state.open[it.key] !== undefined ? self.state.open[it.key] : isCur);
                h += '<div class="cc16-m-item' + kindCls + (drop ? ' has-drop' : '') + (opened ? ' is-open' : '') +
                    (isCur ? ' is-cur' : '') + (done ? ' is-done' : '') + (rc ? '' : ' is-lock') + '">';
                h += '<button type="button" class="cc16-m-row" data-go="' + i + '"' + (isCur ? ' aria-current="step"' : '') +
                    (rc ? '' : ' aria-disabled="true"') + '>' + st + '<span class="cc16-m-t"><b>' + esc(it.title) + '</b>' +
                    (meta ? '<span class="cc16-m-sub">' + esc(meta) + '</span>' : '') + bar + '</span>' +
                    (marks ? '<span class="cc16-m-marks" aria-hidden="true">' + marks + '</span>' : '') +
                    (rc || done ? '' : '<span class="cc16-m-lock" aria-hidden="true">' + fa('lock') + '</span>') +
                    '<span class="sr-only">' + esc(done ? S.done : isCur ? S.youAreHere : rc ? '' : S.locked) + '</span></button>';
                if (drop) {
                    h += '<button type="button" class="cc16-m-drop" data-drop="' + esc(it.key) + '" aria-expanded="' +
                        (opened ? 'true' : 'false') + '" aria-label="' + esc((opened ? S.hideCards : S.showCards) + ': ' + it.title) +
                        '">' + fa('chevron-down') + '</button>';
                }
                if (opened) {
                    h += isCur ? self.cardRows(done) : self.savedCardRows(it, i, rc);
                }
                h += '</div>';
            });
            h += '</div></div>';
            var panel = this.root.querySelector('.cc16-m-panel');
            var list = panel.querySelector('.cc16-m-list');
            var sc = list ? list.scrollTop : null;
            panel.innerHTML = h;
            this.doneSeen = nowDone;
            this.animateRing(last, pct);
            list = panel.querySelector('.cc16-m-list');
            if (sc !== null) {
                list.scrollTop = sc;
            }
            var row = list.querySelector('[aria-current]');
            if (row && list.clientHeight) {
                // v16.0.14: when the topic being played changes, its heading glides to the top of the menu
                // instead of sitting wherever it happened to be. Scrolling by hand is left alone between changes.
                var curKey = row.getAttribute('data-go');
                var grp = row.closest('.cc16-m-group');
                var lr = list.getBoundingClientRect();
                var rr = row.getBoundingClientRect();
                var changed = this.menuCurKey !== curKey;
                this.menuCurKey = curKey;
                var onResults = items[cur] && items[cur].kind === 'finish';
                if (onResults) {
                    // v16.0.22: on the results screen show the whole list from the top.
                    list.scrollTop = 0;
                } else if (grp && (changed || rr.top < lr.top + 40 || rr.bottom > lr.bottom - 8)) {
                    var target = list.scrollTop + grp.getBoundingClientRect().top - lr.top - 4;
                    var calm = this.root.classList.contains('cc16--calm') ||
                        (window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
                    if (changed && !calm && list.scrollTo && sc !== null) {
                        list.scrollTo({top: Math.max(0, target), behavior: 'smooth'});
                    } else {
                        list.scrollTop = Math.max(0, target);
                    }
                }
            }
            // The strip: a mini ring and a dot per screen.
            var s = '<button type="button" class="cc16-btn cc16-btn--secondary cc16-btn--icon" data-act="showMenu" aria-label="' +
                esc(S.showContents) + '" title="' + esc(S.showContents) + ' (M)">' + fa('angles-right') + '</button>' +
                '<div class="cc16-mini" role="img" aria-label="' + esc(S.pctComplete.replace('{$a}', pct)) + '">' +
                this.ring(pct, 20, 4) + '<b>' + pct + '%</b></div><div class="cc16-dots">';
            var lg;
            items.forEach(function(it, i) {
                if (it.kind === 'start') {
                    return;
                }
                var cls = 'cc16-dot' + (self.isDone(it, items) ? ' is-done' : '') + (i === cur ? ' is-cur' : '') +
                    (it.group !== lg && lg !== undefined ? ' is-sep' : '');
                lg = it.group;
                s += '<button type="button" class="' + cls + '" data-go="' + i + '" title="' + esc(it.title) + '" aria-label="' +
                    esc(it.title) + '"' + (self.reachable(i, items, cur) ? '' : ' aria-disabled="true"') + '>' +
                    (self.isDone(it, items) ? fa('check') : it.tn ? it.tn : it.kind === 'check' ? fa('clipboard-check') :
                    fa('trophy')) + '</button>';
            });
            s += '</div>';
            this.root.querySelector('.cc16-m-strip').innerHTML = s;
        },

        top: function() {
            if (!this.model) {
                return;
            }
            var S = this.S;
            var items = this.model.items;
            var it = items[this.model.cur];
            var counted = items.filter(function(x) {
                return x.kind !== 'start' && x.kind !== 'finish';
            });
            var self = this;
            var dn = counted.filter(function(x) {
                return self.isDone(x, items);
            }).length;
            var topic = it.ti !== undefined ? this.topics()[it.ti] : null;
            // v16.0.5: each learning screen is a topic to the learner ("Topic 2 of 8"). The lesson's
            // own groupings are named only when there is more than one.
            var tTotal = items.filter(function(x) {
                return x.tn;
            }).length;
            var groupName = topic && this.topics().length > 1 ? (topic.title || '') : '';
            var eyebrow = it.tn ? S.topicNofM.replace('{$a->n}', it.tn).replace('{$a->m}', tTotal) + (groupName ? ' · ' + groupName : '') :
                (it.kind === 'start' ? S.welcome : it.kind === 'check' && it.topicId === '__final__' ? S.finalCheck :
                (groupName || this.cfg.activityName || ''));
            var title = it.kind === 'start' ? (this.cfg.activityName || S.welcome) : it.title;
            if ((it.kind === 'content' || it.kind === 'activity') && this.reviewRound(it)) {
                eyebrow += ' · ' + S.reviewing;
            }
            // v16.0.5: "Slide 3 of 7". The activity at the end of a topic is a slide too.
            var pos = it.kind === 'content' ? this.slidePos() : null;
            if (pos) {
                eyebrow += ' · ' + S.cardNofM.replace('{$a->n}', pos.n).replace('{$a->m}', pos.m);
            }
            var staff = this.isStaff() || this.cfg.canManage || this.cfg.canReview;
            var noteCount = Object.keys(this.notes).filter(function(k) {
                return self.notes[k].note;
            }).length;
            var x = this.extras.config || {};
            var h = '<button type="button" class="cc16-btn cc16-btn--secondary cc16-btn--sm cc16-contents-btn" data-act="showMenu" ' +
                'aria-label="' + esc(S.contentsNofM.replace('{$a->n}', dn).replace('{$a->m}', counted.length)) + '">' + fa('list-ul') +
                ' <span class="cc16-hide-phone">' + esc(S.contents) + ' </span>' + dn + '/' + counted.length + '</button>' +
                // v16.0.7: one click back to the welcome page from anywhere.
                '<button type="button" class="cc16-btn cc16-btn--ghost cc16-btn--icon" data-act="home" aria-label="' + esc(S.welcome) +
                '" title="' + esc(S.welcome) + '"' + (it.kind === 'start' ? ' aria-current="page"' : '') + '>' + fa('house') + '</button>' +
                '<div class="cc16-title"><small>' + esc(eyebrow) + '</small><b>' + esc(title) + '</b></div>' + this.mapPills(it);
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
            if (st.layer === 'repeat') {
                return {kind: 'repeat', label: this.triesRemain(st.layerTopic) ? S.tryAgainGo : S.repeatGo};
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
            var actStart = this.screenIn.querySelector('.cc16-act-shell:not(.cc16-act-started) [data-action="start-legacy-activity"]');
            if (actStart) {
                return {kind: 'actStart', el: actStart, locked: false, reason: '', label: S.kcIntroStartShort};
            }
            // v16.0.7: a timed-reading course holds the learner on a timer, not the narration, so
            // it never says "Listen to continue".
            var listenGate = p.voiceoverEnabled && !p.voiceoverMuted && p.progressionMode !== 'timed';
            if (grid && active && !actsShown) {
                var btn = active.querySelector('.cc5-prose-next-btn');
                if (btn && !btn.classList.contains('cc5-prose-btn-used')) {
                    var lockedCard = btn.disabled || btn.classList.contains('cc5-prose-btn-locked');
                    if (lockedCard && (this.extras.config || {}).gatenarration === false) {
                        // The teacher has chosen not to hold learners on the narration.
                        lockedCard = false;
                    }
                    return {kind: 'card', el: btn, locked: lockedCard,
                        reason: lockedCard ? (listenGate ? S.gateListen : S.gateRead) : '',
                        label: btn.getAttribute('data-prose-next') === 'activities' ? S.toActivity : S.next};
                }
            }
            var sections = p.getCurrentSections();
            var last = p.currentSlideIndex >= sections.length - 1;
            var lockedSlide = !realNext || realNext.disabled;
            var reason = '';
            if (lockedSlide) {
                reason = actsShown || (sections[p.currentSlideIndex] || {}).slideType === 'activity' ? S.gateActivity :
                    (listenGate ? S.gateListen : S.gateRead);
            }
            return {kind: 'slide', el: realNext, locked: lockedSlide, reason: reason, last: last,
                label: last ? S.finishTopic : S.next};
        },

        /**
         * v16.3.58 FIX-CC-PAUSE-RACE: tag a narration audio element exactly once with
         * native play/pause/ended listeners that repaint this shell's own bottom-bar icon
         * the moment the BROWSER itself reports the audio's real state changed - instead
         * of this shell guessing, via a timer, when the legacy player5 engine's own click
         * handling has settled. Covers every path that can change playback (this shell's
         * own button, a keyboard shortcut, player5's internal auto-advance/resume logic,
         * autoplay being blocked), not just the one click handler in onClick().
         */
        wireAudioBarSync: function(aud) {
            if (!aud || aud._cc16BarWired) {
                return;
            }
            aud._cc16BarWired = true;
            var self = this;
            ['play', 'pause', 'ended'].forEach(function(evt) {
                aud.addEventListener(evt, function() {
                    // 16.4.33: a pause that was not a slide change or the clip ending is the learner's (the pause
                    // button, the "Slide paused" prompt); a play clears it.
                    if (evt === 'play') {
                        self._userPaused = false;
                    } else if (evt === 'pause' && !aud._ccNavStopped && !aud.ended) {
                        self._userPaused = true;
                    }
                    self.bar();
                });
            });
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
                '</span></button>' + this.dots() + '<div class="cc16-narr">';
            var learning = p.currentView === 'slides' && !this.state.layer && it.kind === 'content';
            if (learning && p.voiceoverEnabled) {
                var a = p.currentAudio;
                this.wireAudioBarSync(a);
                var playing = a && !a.paused;
                var t = a ? a.currentTime || 0 : 0;
                var d = a && isFinite(a.duration) ? a.duration : 0;
                h += '<button type="button" class="cc16-btn cc16-btn--ghost cc16-btn--icon" data-act="play" aria-label="' +
                    esc(playing ? S.pauseNarration : S.playNarration) + '"' + (p.voiceoverMuted ? ' disabled' : '') + '>' +
                    fa(playing ? 'pause' : 'play') + '</button>' +
                    // v16.0.1: position and time only once there is a clip; "0:00 / 0:00" said nothing.
                    (d ? '<div class="cc16-scrub" role="progressbar" aria-label="' + esc(S.narrationPosition) +
                    '" aria-valuemin="0" aria-valuemax="100" aria-valuenow="' + Math.round(t / d * 100) + '"><i style="width:' +
                    (t / d * 100) + '%"></i></div><span class="cc16-time">' + this.fmt(t) + ' / ' + this.fmt(d) + '</span>' : '') +
                    '<button type="button" ' +
                    'class="cc16-btn cc16-btn--ghost cc16-btn--sm cc16-speed" data-act="speed" aria-label="' + esc(S.narrationSpeed) +
                    '">' + this.state.speed + '×</button>' +
                    // v16.0.5: no captions; the words are on the card. Play and speed sit in the centre.
                    (p.voiceoverMuted ? '<span class="cc16-cap">' + fa('volume-xmark') + ' ' + esc(S.narrationIsOff) + '</span>' : '');
            } else if (this.state.layer === 'check' && !this.state.kcIntro) {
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
                // 16.4.0: on the last page a check covers (a PC's last page, or the topic's) Next says so.
                if (f.kind === 'slide' && this.checkAfterCurrent()) {
                    nextLabel = S.knowledgeCheck;
                }
            } else if (f.kind === 'peek') {
                if (this.peekIsLast() && this.checkAfterCurrent()) {
                    nextLabel = S.knowledgeCheck;
                }
            } else if (f.kind === 'start' || f.kind === 'repeat' || f.kind === 'actStart') {
                nextLabel = f.label;
            } else if (f.kind === 'check' && this.state.kcIntro) {
                nextLabel = S.kcIntroStartShort;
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
            // v16.0.1: when narration finishes and Next unlocks, the button glows once.
            var unlocked = this.nextLocked === true && !disabled && (f.kind === 'card' || f.kind === 'slide');
            this.nextLocked = disabled;
            var bar = this.root.querySelector('.cc16-bar');
            // 16.4.2 (Jamie, 25 Dec 2026, "sometimes doesn't register as a click and the button flashes"): the audio
            // ticker calls bar() several times a second while narration plays, and rewriting the whole bar replaced the
            // play button under the pointer: a press and release on two different buttons is no click, and the hover
            // style reset each time (the flash). Now the bar is only rebuilt when something other than the time and
            // progress changed; those two are updated in place.
            var key = h.replace(/aria-valuenow="\d+"/, '').replace(/<i style="width:[^"]*"><\/i>/, '')
                .replace(/<span class="cc16-time">[^<]*<\/span>/, '');
            if (key === this.barKey && !unlocked && bar.firstChild) {
                var sc = bar.querySelector('.cc16-scrub');
                var tm = bar.querySelector('.cc16-time');
                var mNow = h.match(/aria-valuenow="(\d+)"/);
                var mW = h.match(/<i style="width:([^"]*)"><\/i>/);
                var mT = h.match(/<span class="cc16-time">([^<]*)<\/span>/);
                if (sc && mNow) {
                    sc.setAttribute('aria-valuenow', mNow[1]);
                }
                if (sc && mW && sc.firstElementChild) {
                    sc.firstElementChild.style.width = mW[1];
                }
                if (tm && mT) {
                    tm.textContent = mT[1].replace(/&nbsp;/g, '\u00a0');
                }
                return;
            }
            this.barKey = key;
            var hadFocus = bar.contains(document.activeElement) ? document.activeElement.getAttribute('data-act') : null;
            bar.innerHTML = h;
            if (unlocked) {
                var nb = bar.querySelector('.cc16-next');
                if (nb) {
                    nb.classList.add('cc16-fx-ready');
                }
            }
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
            var sentences = splitSentences(text);
            if (!sentences.length) {
                return '';
            }
            var frac = a && isFinite(a.duration) && a.duration ? a.currentTime / a.duration : 0;
            return sentences[Math.min(sentences.length - 1, Math.floor(frac * sentences.length))].trim();
        },

        /**
         * v16.0.15: the question and its answers sit on the left; the feedback the learner is given and
         * the result sit on the right. player5 puts the feedback inside the chosen answer, so it is
         * mirrored into a panel beside the question.
         */
        quizFb: function() {
            var q = this.screenIn && this.screenIn.querySelector('.cc5-quiz-question.cc5-active');
            if (!q || this.root.classList.contains('cc16--phone')) {
                return;
            }
            var panel = q.querySelector(':scope > .cc16-fb');
            if (!panel) {
                panel = document.createElement('aside');
                panel.className = 'cc16-fb';
                panel.setAttribute('aria-live', 'polite');
                q.appendChild(panel);
            }
            var chosen = q.querySelector('.cc5-dp-option.cc5-selected, .cc5-dp-option.cc5-correct, .cc5-dp-option.cc5-incorrect, ' +
                '.cc5-dp-option.cc5-wrong, .cc5-dp-option.cc5-chosen');
            var fb = null;
            q.querySelectorAll('.cc5-dp-feedback').forEach(function(f) {
                if (!fb && f.style.display !== 'none' && f.offsetParent !== null || (!fb && f.textContent.trim() && f.style.display === 'block')) {
                    fb = f;
                }
            });
            var html = '';
            if (fb && fb.textContent.trim()) {
                var opt = fb.closest('.cc5-dp-option');
                var rt = opt && opt.querySelector('.cc5-dp-result-text');
                var good = !!rt && /^\s*correct/i.test(rt.textContent);
                var fbText = fb.textContent.trim().replace(/^\s*(correct|incorrect|not quite)[.!:]?\s*/i, '');
                html = '<div class="cc16-fb-in' + (good ? ' is-good' : ' is-bad') + '"><div class="cc16-fb-head"><span class="cc16-fb-badge">' +
                    '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" ' +
                    'stroke-linejoin="round" aria-hidden="true">' + (good ? '<path d="M5 13l4 4L19 7"/>' : '<path d="M6 6l12 12M18 6L6 18"/>') +
                    '</svg></span><b>' + esc(good ? (this.S.fbRight || 'Correct') : (this.S.fbWrong || 'Not quite')) + '</b></div>' +
                    (fbText ? '<p>' + esc(fbText) + '</p>' : '') + '</div>';
            } else {
                html = '<div class="cc16-fb-empty">' + esc(this.S.fbHint || 'Choose an answer to see your feedback.') + '</div>';
            }
            if (panel.getAttribute('data-h') !== html) {
                panel.setAttribute('data-h', html);
                panel.innerHTML = html;
            }
        },

        tickAudio: function() {
            this.quizFb();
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
                    // v16.0.1: the caption now sits in the bottom bar only, so it is never shown twice.
                    cap.hidden = true;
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

        /** v16.0.1: open one of the current screen's cards (or its activities) from the menu. */
        showCard: function(which) {
            this.pauseVoiceoverForNavigation();
            var grid = this.screenIn.querySelector('.cc5-prose-grid[data-prose-seq]');
            var act = grid ? grid.querySelector('.cc5-prose-active') : null;
            var ai = act ? +act.getAttribute('data-prose-index') : 0;
            var acts = this.screenIn.querySelector('.cc5-prose-activities:not(.cc5-prose-hidden)');
            if (which === 'acts') {
                this.state.peek = null;
                // v16.2.12: on a screen already finished, the activities block is still folded away
                // after a reload, so the menu's Activity entry did nothing. Open it.
                var hiddenActs = this.screenIn.querySelector('.cc5-prose-activities.cc5-prose-hidden');
                if (hiddenActs && grid && this.player && typeof this.player.revealProseActivities === 'function' &&
                        this.player.container && typeof this.player.container.find === 'function') {
                    this.player.revealProseActivities(this.player.container.find('.cc5-prose-grid[data-prose-seq]').first());
                }
            } else {
                var k = +which;
                this.state.peek = k === ai && !acts ? null : k;
            }
            this.sync();
            this.screenIn.scrollTop = 0;
            if (this.root.classList.contains('cc16--phone')) {
                this.state.sheet = false;
                this.mode();
            }
        },

        next: function() {
            this.armed = true;
            this.lastAct = Date.now();
            this.lastActTopic = this.model && this.model.items[this.model.cur] ? this.model.items[this.model.cur].topicId : '';
            this.lastActKey = this.model && this.model.items[this.model.cur] ? this.model.items[this.model.cur].key : '';
            var f = this.fwd || this.forward();
            var p = this.player;
            var self = this;
            this.scrollIntoPlace();
            if (f.kind === 'peek') {
                this.pauseVoiceoverForNavigation();
                var peekListening = this._wasListening;
                // 16.4.33 (Jamie, 26 Dec 2026): going back over a topic already finished, its slides are shown as
                // "peeks". Next on the LAST one used to drop back to the topic's own place and then run on into the
                // next topic, skipping the Knowledge Check. Now it carries on as from any last slide: the check that
                // follows (done or not), otherwise the next item in the course.
                if (this.peekIsLast() && this.state.review &&
                        this.screenIn.querySelector('.cc5-prose-activities.cc5-prose-hidden')) {
                    // 16.4.50: a slide reached with Back keeps its order going forward: its activity comes next.
                    this.state.review = false;
                    this.showCard('acts');
                    this.continueIfListening(peekListening);
                    return;
                }
                if (this.peekIsLast()) {
                    var ckAfter = this.checkAfterCurrent();
                    this.state.peek = null;
                    if (ckAfter) {
                        if (!this.afterScope(ckAfter.checkId)) {
                            this.openCheck(ckAfter.checkId);
                        }
                    } else {
                        this.go(Math.min(this.model.items.length - 1, this.model.cur + 1), true);
                    }
                    return;
                }
                var grid = this.screenIn.querySelector('.cc5-prose-grid[data-prose-seq]');
                var active = grid ? +(grid.querySelector('.cc5-prose-active') || {getAttribute: function() {
                    return 0;
                }}).getAttribute('data-prose-index') : 0;
                var nextPeek = this.state.peek + 1;
                if (this.state.review && nextPeek > active) {
                    // 16.4.50: on a slide reached with Back the live card is the first one, so Next steps through the
                    // rest in review rather than dropping back to the first card and replaying it.
                    this.state.peek = nextPeek;
                    this.sync();
                    this.continueIfListening(peekListening);
                    return;
                }
                this.state.peek = nextPeek >= active && !this.screenIn.querySelector('.cc5-prose-activities:not(.cc5-prose-hidden)') ?
                    null : nextPeek;
                if (this.state.peek !== null && nextPeek > active) {
                    this.state.peek = null;
                }
                this.sync();
                // 16.4.42: a learner who was listening hears the next page's own voiceover, as on any Next.
                this.continueIfListening(peekListening);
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
            if (f.kind === 'actStart' && f.el) {
                this.pauseVoiceoverForNavigation();
                f.el.click();
                this.sync();
                return;
            }
            if (f.kind === 'card' && !f.locked) {
                this.pauseVoiceoverForNavigation();
                if (f.el.disabled || f.el.classList.contains('cc5-prose-btn-locked')) {
                    f.el.disabled = false;
                    f.el.classList.remove('cc5-prose-btn-locked');
                }
                if (this._wasListening) {
                    p._narrationActive = true;
                }
                f.el.click();
                return;
            }
            if (f.kind === 'repeat') {
                this.startRepeat(this.state.layerTopic);
                return;
            }
            if (f.kind === 'slide' && !f.locked && f.el) {
                this.pauseVoiceoverForNavigation();
                var tid = String(p.currentTopicId);
                var wasLast = f.last;
                // 16.4.33 (Jamie, 26 Dec 2026, "When I get to the final slide ... it opens up slide 1 of the next topic.
                // So the knowledge checks are all getting ignored"): Next on the last page a check covers always opens
                // that check, also when it was done before (it opens showing the answers given). It used to skip a
                // check already done and carry on into the next topic.
                var nextCk = this.checkAfterCurrent();
                var pcCheck = wasLast ? null : nextCk;
                this.markSeen();
                var listening = this._wasListening;
                if (listening) {
                    p._narrationActive = true;
                }
                f.el.click();
                if (listening && !wasLast && !pcCheck) {
                    // Next was pressed while the voice was still going: carry on talking on the new slide.
                    var seqAtPress = this.navSeq;
                    window.setTimeout(function() {
                        // 16.4.33: only if the learner has not pressed Back, Next or Pause since.
                        if (self.navSeq !== seqAtPress || self._userPaused) {
                            return;
                        }
                        var a = p.currentAudio;
                        var btn = self.screenIn && self.screenIn.querySelector('.cc5-voiceover-btn-large:not(:disabled)');
                        if (btn && p.voiceoverEnabled && !p.voiceoverMuted && !(a && !a.paused)) {
                            btn.click();
                            self.bar();
                        }
                    }, 700);
                }
                if (wasLast) {
                    // player5 has finished the topic and gone back to its topics page. A
                    // traditional player carries on: the topic's knowledge check, then the next topic.
                    window.setTimeout(function() {
                        if (nextCk && !self.afterScope(nextCk.checkId)) {
                            self.openCheck(nextCk.checkId);
                            return;
                        }
                        if (!nextCk) {
                            self.afterTopic(tid);
                        }
                    }, 30);
                } else if (pcCheck) {
                    // 16.4.0: the last page of a PC inside the topic: its check opens over the next page,
                    // which is where the learner carries on once the check is done.
                    window.setTimeout(function() {
                        if (!self.afterScope(pcCheck.checkId)) {
                            self.openCheck(pcCheck.checkId);
                        }
                    }, 30);
                }
                return;
            }
            if (f.kind === 'check' && this.state.kcIntro) {
                this.pauseVoiceoverForNavigation();
                this.startCheck();
                return;
            }
            if (f.kind === 'check') {
                this.pauseVoiceoverForNavigation();
                this.nextQuestion();
            }
        },

        /**
         * Stop the current slide's narration before a learner changes screens or cards.
         * Keep the audio position intact so returning to that slide can resume it.
         */
        pauseVoiceoverForNavigation: function() {
            var p = this.player;
            if (!p) {
                return;
            }
            // v16.3.39: remember whether the learner was listening, so Next can hand that on. Pausing clears the
            // flag the next card reads, and the next slide's voiceover then never started if this one was unfinished.
            // 16.4.33: never "listening" once the learner has paused; every navigation gets a new number, so a
            // delayed start queued by an earlier Next cannot fire on the slide the learner has since moved to.
            this.navSeq = (this.navSeq || 0) + 1;
            this._wasListening = !this._userPaused &&
                (p._narrationActive === true || !!(p.currentAudio && !p.currentAudio.paused));
            // 16.4.2 (Jamie, 25 Dec 2026, "the next button is not stopping the current voiceover ... it needs to be a
            // clear slate"): pausing only player5's currentAudio left other narration sources talking (the slide's
            // section clip behind prose sync, a feedback clip), and a paused clip kept its place. Leaving a slide now
            // stops every one of them and rewinds it, so the new slide starts from the beginning of its own voiceover.
            // 16.4.5 (Jamie, 25 Dec 2026, "the next button and next slide is very buggy"): the clip behind prose sync is
            // the WHOLE topic's narration. Rewinding it to 0:00 fired its timeupdate, which brought the topic's first
            // card back for a moment before the new card's voice started (the slide flipped new, old, new in 0.7s).
            // That clip is only paused; moving to the new card jumps it forward to that card's own start.
            var shared = p._proseSync && p._proseSync.audio;
            var stopClip = function(a) {
                if (a && typeof a.pause === 'function') {
                    try {
                        a._ccNavStopped = true;
                        a.pause();
                        if (a === shared) {
                            return;
                        }
                        a.currentTime = 0;
                    } catch (e) {
                        // A detached clip has nothing left to stop.
                        return;
                    }
                }
            };
            stopClip(p.currentAudio);
            stopClip(p._proseSync && p._proseSync.audio);
            stopClip(p._quizFbAudio);
            if (this.root) {
                Array.prototype.forEach.call(this.root.querySelectorAll('audio'), stopClip);
            }
            if (typeof window !== 'undefined' && window.speechSynthesis && window.speechSynthesis.speaking) {
                window.speechSynthesis.cancel();
            }
            if (typeof p.pauseNarrationRun === 'function') {
                p.pauseNarrationRun();
                return;
            }
            if (p.currentAudio && !p.currentAudio.paused) {
                p.currentAudio.pause();
            }
            p._narrationActive = false;
            p._narrationToken = (p._narrationToken || 0) + 1;
            if (p.container && typeof p.container.find === 'function') {
                p.container.find('.cc5-voiceover-btn-large')
                    .removeClass('cc5-playing cc5-loading cc5-attention');
                p.container.find('.cc5-voiceover-pause-btn').hide();
            }
        },

        afterTopic: function(tid) {
            // 16.4.0: a topic can now hold several checks (one after each PC, then any leftovers). The first
            // one still to do opens; a check whose round is under review sends the learner back over its
            // own pages first, as the single end-of-topic check always did.
            var items = this.items();
            for (var c = 0; c < items.length; c++) {
                var ck = items[c];
                if (ck.kind !== 'check' || ck.checkId === '__final__' || String(ck.topicId) !== String(tid) ||
                        this.isDone(ck, items)) {
                    continue;
                }
                if (this.afterScope(ck.checkId, items)) {
                    return;
                }
            }
            this.continueFrom('check:' + tid, tid);
        },

        /**
         * 16.4.0: the pages covered by a check are finished; open that check (or, while its round is under
         * review, the first of its pages not yet gone over again).
         *
         * @param {String} cid The check id.
         * @param {Array} items The screen list.
         * @returns {Boolean} True when something was opened.
         */
        afterScope: function(cid, items) {
            items = items || this.items();
            if (this.inReview(cid)) {
                for (var i = 0; i < items.length; i++) {
                    var it = items[i];
                    if (this.inScope(it, cid) && (it.kind === 'content' || it.kind === 'activity') && !this.isDone(it, items)) {
                        this.go(i, true);
                        return true;
                    }
                }
            }
            if (this.checkQuestions(cid).length && !this.checkDone(cid)) {
                this.openCheck(cid);
                return true;
            }
            return false;
        },

        /**
         * 16.4.0: the check that follows the current page, when that page is the last one it covers and the
         * check is still to do. Null otherwise.
         *
         * @returns {Object|null}
         */
        pendingCheckAfterCurrent: function() {
            var items = this.model ? this.model.items : this.items();
            var cur = this.model ? this.model.cur : this.currentIndex(items);
            var nx = items[cur + 1];
            if (nx && nx.kind === 'check' && nx.checkId !== '__final__' && !this.isDone(nx, items)) {
                return nx;
            }
            return null;
        },

        /**
         * 16.4.33: the check that comes straight after the current page in the course order, done or not.
         *
         * @returns {Object|null}
         */
        peekIsLast: function() {
            if (this.state.peek === null || !this.screenIn) {
                return false;
            }
            var cards = this.screenIn.querySelectorAll('.cc5-prose-grid[data-prose-seq] [data-prose-index]');
            var max = -1;
            Array.prototype.forEach.call(cards, function(c) {
                max = Math.max(max, +c.getAttribute('data-prose-index'));
            });
            return max >= 0 && this.state.peek >= max;
        },

        checkAfterCurrent: function() {
            var items = this.model ? this.model.items : this.items();
            var cur = this.model ? this.model.cur : this.currentIndex(items);
            var nx = items[cur + 1];
            return nx && nx.kind === 'check' && nx.checkId !== '__final__' && this.checkQuestions(nx.checkId).length ? nx : null;
        },

        /** v16.0.3: the current screen has been gone over again. */
        markSeen: function() {
            var it = this.model && this.model.items[this.model.cur];
            var r = it && (it.kind === 'content' || it.kind === 'activity') ? this.reviewRound(it) : null;
            if (r) {
                r.seen = r.seen || {};
                if (!r.seen[it.key]) {
                    r.seen[it.key] = true;
                    this.saveRounds();
                }
            }
        },

        /** v16.0.3: below the pass mark with "must pass each topic" on. */
        failedTopic: function(tid) {
            if (!this.mastery() || tid === '__final__') {
                return false;
            }
            var qs = this.checkQuestions(tid);
            var r = this.rounds[tid];
            var answered = qs.length > 0 && qs.every(function(q) {
                return r ? !!(r.answered || {})[q.id] : !!q.attempt;
            });
            return answered && !this.topicPassed(tid);
        },

        /** Which try at a topic's questions comes next: one more than the most any question has had. */
        nextTry: function(tid) {
            var n = 0;
            this.checkQuestions(tid).forEach(function(q) {
                n = Math.max(n, q.attempt ? (q.attempt.count || 1) : 0);
            });
            return n + 1;
        },

        renderRepeat: function(tid) {
            var S = this.S;
            var self = this;
            var qs = this.checkQuestions(tid);
            var pass = (this.extras.config || {}).passmark || 80;
            var score = this.topicScore(tid) || 0;
            var tryn = this.nextTry(tid);
            // v16.0.18: N tries at the questions, then back through the topic, then N tries again.
            var maxTries = Math.max(1, (this.extras.config || {}).attempts || 3);
            var usedTries = tryn - 1;
            var again = usedTries % maxTries !== 0;
            var left = maxTries - (usedTries % maxTries);
            var weak = {};
            qs.forEach(function(q) {
                var a = self.answers[q.id];
                var f = a && !a.previous ? a.fraction : (q.attempt ? (typeof q.attempt.last === 'number' ? q.attempt.last :
                    q.attempt.first) : 0);
                if (f < 1) {
                    String(q.pc || '').split(',').filter(Boolean).forEach(function(c) {
                        weak[c] = true;
                    });
                }
            });
            var crit = (this.extras.criteria || []).filter(function(c) {
                return weak[c.code];
            });
            var topic = '';
            this.topics().forEach(function(t) {
                if (String(t.id) === self.topicOfCheck(tid)) {
                    topic = t.title || '';
                }
            });
            if (String(tid).indexOf('::') > -1) {
                topic = 'PC ' + String(tid).split('::')[1] + (topic ? ' · ' + topic : '');
            }
            var stat = function(v, label) {
                return '<div class="cc16-stat"><div><b>' + esc(v) + '</b><span>' + esc(label) + '</span></div></div>';
            };
            this.layer.innerHTML = '<div class="cc16-pad cc16-repeat"><div class="cc16-eyebrow">' + esc(S.knowledgeCheck) +
                (topic ? ' · ' + esc(topic) : '') + '</div><h2 class="cc16-h2">' + esc(again ? S.tryAgainHead : S.repeatHead) + '</h2>' +
                '<p class="cc16-lead">' + esc((again ? S.tryAgainBody : S.backBody).replace('{$a->score}', score)
                    .replace('{$a->pass}', pass).replace('{$a->left}', left).replace(/\{\$a->n\}/g, maxTries)) + '</p>' +
                '<div class="cc16-stats">' + stat(score + '%', S.score) + stat(pass + '%', S.passMarkLabel) +
                stat(String(((tryn - 1) % maxTries) + 1) + ' / ' + maxTries, S.nextTry) + '</div>' +
                (crit.length ? '<h3 class="cc16-h3">' + esc(S.repeatFocus) + '</h3><ul class="cc16-focus">' +
                crit.map(function(c) {
                    return '<li><span class="cc16-pc">' + (c.kind === 'pc' ? 'PC ' : '') + esc(c.code) + '</span><span>' +
                        esc(c.text) + '</span></li>';
                }).join('') + '</ul>' : '') +
                (tryn > maxTries ? '<div class="cc16-alert cc16-alert--info">' + fa('circle-info') + '<div>' + esc(S.repeatTrainer) +
                '</div></div>' : '') + '</div>';
        },

        /** v16.0.18: are there tries left before the learner goes back through the topic? */
        triesRemain: function(tid) {
            var n = Math.max(1, (this.extras.config || {}).attempts || 3);
            return (this.nextTry(tid) - 1) % n !== 0;
        },

        openRepeat: function(tid) {
            this.state.layerTopic = tid;
            this.renderRepeat(tid);
            this.openLayer('repeat');
        },

        /** Start a new round: back to the topic's first screen; its questions are asked again after. */
        startRepeat: function(tid) {
            var self = this;
            var n = this.nextTry(tid);
            var again = this.triesRemain(tid);
            var seenAll = {};
            if (again) {
                // A retry straight at the questions: the topic's screens stay counted as seen.
                this.items().forEach(function(it) {
                    if (self.inScope(it, tid)) {
                        seenAll[it.key] = true;
                    }
                });
            }
            this.rounds[tid] = {n: n, seen: seenAll, answered: {}};
            this.saveRounds();
            this.checkQuestions(tid).forEach(function(q) {
                if (self.answers[q.id] && !self.answers[q.id].previous && q.attempt) {
                    q.attempt.last = self.answers[q.id].fraction;
                    q.attempt.count = (q.attempt.count || 1);
                }
                delete self.answers[q.id];
            });
            if (again) {
                this.state.qi = 0;
                this.state.kcIntro = false;
                this.state.layerTopic = tid;
                this.state.layer = 'check';
                this.renderCheck();
                this.openLayer('check');
                return;
            }
            this.stopKc();
            this.state.layer = null;
            this.armed = true;
            this.lastAct = Date.now();
            var items = this.items();
            for (var i = 0; i < items.length; i++) {
                // 16.4.0: back to the first page this check covers (a PC's first page for a PC check).
                if (this.inScope(items[i], tid) && (items[i].kind === 'content' || items[i].kind === 'activity')) {
                    this.go(i, true);
                    return;
                }
            }
        },

        /** Go to the first unfinished screen after the given topic. */
        continueFrom: function(key, tid) {
            var items = this.items();
            var start = -1;
            // 16.4.0: a PC's check sits in the middle of its topic, so carry on from that exact screen.
            // Only when the key is not found does the last screen of the topic stand in for it.
            for (var j = 0; j < items.length; j++) {
                if (items[j].key === key) {
                    start = j;
                }
            }
            for (var i = 0; start < 0 && i < items.length; i++) {
                if (items[i].topicId !== undefined && String(items[i].topicId) === String(this.topicOfCheck(tid))) {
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

        /**
         * 16.4.42 (Jamie, 26 Dec 2026, "do a full code check of the back and next button under both conditions"):
         * Back and Next behave the same. Paused stays paused; listening carries on with the new position's OWN
         * voiceover once it is on screen. Pressing Back, Next or Pause again within 700ms cancels it (navSeq).
         *
         * @param {Boolean} listening Whether the learner was listening when they pressed the button.
         */
        continueIfListening: function(listening) {
            var self = this;
            var p = this.player;
            if (!listening) {
                return;
            }
            p._narrationActive = true;
            var seqAtPress = this.navSeq;
            window.setTimeout(function() {
                if (self.navSeq !== seqAtPress || self._userPaused) {
                    return;
                }
                var a = p.currentAudio;
                if (a && !a.paused) {
                    return;
                }
                if (self.state.peek !== null) {
                    // A page reached with Back plays its own clip; a topic narrated as one clip is placed first.
                    if (a && self.seekSharedClipToPeek(a)) {
                        a._ccNavStopped = false;
                        a.play();
                    } else {
                        self.playPeekCard();
                    }
                    self.bar();
                    return;
                }
                var btn = self.screenIn && self.screenIn.querySelector('.cc5-voiceover-btn-large:not(:disabled)');
                if (btn && p.voiceoverEnabled && !p.voiceoverMuted) {
                    btn.click();
                    self.bar();
                }
            }, 700);
        },

        prev: function() {
            var p = this.player;
            var st = this.state;
            // 16.4.2: Back gives the same clean slate as Next: whatever is talking stops and rewinds.
            // 16.4.42: and, like Next, a learner who was listening hears the earlier page's own voiceover.
            this.pauseVoiceoverForNavigation();
            var listening = this._wasListening;
            this._wasListening = false;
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
                    this.pauseVoiceoverForNavigation();
                    st.peek = cur - 1;
                    st.review = true;
                    this.sync();
                    this.screenIn.scrollTop = 0;
                    this.continueIfListening(listening);
                    return;
                }
                // Use the player's slide index directly. The classic previous button is
                // hidden by the new shell; depending on theme/browser, clicking that hidden
                // control can fail to repaint the stage and leave a blank screen.
                if (p.currentSlideIndex > 0 && typeof p.navigateToSlide === 'function') {
                    this.pauseVoiceoverForNavigation();
                    p.navigateToSlide(p.currentSlideIndex - 1);
                    // 16.4.50 (Jamie, 26 Dec 2026: Back "shouldn't re-go through everything ... it should just be like
                    // a review mode"): the slide before opens on its LAST card, every text card already showing and its
                    // last picture on screen. Before, it was drawn afresh and replayed from its first text card.
                    this.pauseVoiceoverForNavigation();
                    var g2 = this.screenIn.querySelector('.cc5-prose-grid[data-prose-seq]');
                    var last = -1;
                    if (g2) {
                        g2.querySelectorAll(':scope > [data-prose-index]').forEach(function(c) {
                            last = Math.max(last, +c.getAttribute('data-prose-index'));
                        });
                    }
                    if (last >= 0) {
                        st.peek = last;
                        st.review = true;
                    }
                    this.sync();
                    this.screenIn.scrollTop = 0;
                    this.continueIfListening(listening);
                    return;
                }
                var realPrev = this.screenIn.querySelector('.cc5-slide-nav [data-action="prev"]');
                if (realPrev && !realPrev.disabled && p.currentSlideIndex > 0) {
                    this.pauseVoiceoverForNavigation();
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
            this.pauseVoiceoverForNavigation();
            var p = this.player;
            this.state.overlay = false;
            this.state.sheet = false;
            this.state.pop = null;
            this.mode();
            if (it.kind === 'check') {
                this.openCheck(it.checkId);
                return;
            }
            if (it.kind === 'finish') {
                this.openLayer('finish');
                return;
            }
            this.stopKc();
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
            // 16.4.21 (Jamie, 25 Dec 2026, 22:45: "start the knowledge check button doesn't stop the voiceover from the
            // last slide"): opening a check, results or finish screen stops every narration source, as Next does.
            // Pausing only currentAudio left the topic's one-clip narration and the narration run going behind it.
            this.pauseVoiceoverForNavigation();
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
            if (this.failedTopic(topicId)) {
                this.openRepeat(topicId);
                return;
            }
            this.state.layerTopic = topicId;
            var qs = this.checkQuestions(topicId);
            var firstOpen = 0;
            for (var i = 0; i < qs.length; i++) {
                if (!qs[i].attempt || this.roundOpen(qs[i])) {
                    firstOpen = i;
                    break;
                }
            }
            this.state.qi = firstOpen;
            // v16.0.5: a check the learner has not started opens on its start screen.
            var self = this;
            this.state.kcIntro = !qs.some(function(q) {
                return q.attempt || self.answers[q.id];
            });
            this.state.layer = 'check';
            this.renderCheck();
            this.openLayer('check');
        },

        curQuestion: function() {
            return this.checkQuestions(this.state.layerTopic)[this.state.qi];
        },

        /**
         * v16.0.5: the knowledge check's start screen: every question with its type, what the
         * learner will do and its criteria, then the pass mark and a Start button.
         *
         * @param {Array} qs The check's questions.
         */
        renderCheckIntro: function(qs) {
            var S = this.S;
            var cfg = this.extras.config || {};
            var tid = this.state.layerTopic;
            var groupName = '';
            var self16 = this;
            this.topics().forEach(function(t) {
                if (String(t.id) === self16.topicOfCheck(tid)) {
                    groupName = t.title;
                }
            });
            if (String(tid).indexOf('::') > -1) {
                // 16.4.0: a PC's own check names its PC.
                groupName = 'PC ' + String(tid).split('::')[1] + (groupName ? ' · ' + groupName : '');
            }
            var INSTR = {single: 'qChooseOne', scenario: 'qChooseOne', 'odd_one_out': 'qOddOneOut', 'spot_mistake': 'qSpotMistake',
                multiple: 'qSelectAll', 'image_cards': 'qChoosePicture', 'true_false': 'qTrueOrFalse',
                'multi_true_false': 'qEachTrueFalse', matching: 'qMatchEach', 'category_sort': 'qSortEach', ordering: 'qOrder',
                'fill_gap': 'qTypeGaps', 'dropdown_gaps': 'qChooseGaps', 'drag_words': 'qDragWords', 'select_words': 'qSelectWords',
                hotspot: 'qHotspot', 'label_diagram': 'qLabelDiagram', slider: 'qSlider', 'risk_matrix': 'qRiskMatrix', swipe: 'qSwipe',
                'flip_cards': 'qFlipCards'};
            var TONES = ['blue', 'green', 'purple', 'orange', 'cyan', 'pink'];
            var n = qs.length;
            var mins = Math.max(1, Math.round(n * 0.75));
            var lead = n === 1 ? S.kcIntroLead1 : S.kcIntroLead.replace('{$a->n}', n).replace('{$a->m}', mins);
            var hints = cfg.hints !== false && qs.some(function(r) {
                return r.question && r.question.hint;
            });
            // Up to eight questions are listed one by one; a longer check is summed up by type.
            var byType = [];
            if (n > 8) {
                var seen = {};
                qs.forEach(function(r) {
                    var t = (r.question || {}).type;
                    if (!seen[t]) {
                        seen[t] = {type: t, n: 0, pcs: {}};
                        byType.push(seen[t]);
                    }
                    seen[t].n++;
                    String(r.pc || '').split(',').filter(Boolean).forEach(function(c) {
                        seen[t].pcs[c] = 1;
                    });
                });
            }
            var rows = n > 8 ? byType.map(function(g, i) {
                return '<li class="cc16-kci-q cc16-tone-' + TONES[i % TONES.length] + '"><span class="cc16-kci-n">' + g.n +
                    '</span><span class="cc16-kci-ic" aria-hidden="true">' + fa(Q.icon(g.type)) + '</span><span class="cc16-kci-t">' +
                    '<b>' + esc(S['type_' + g.type] || g.type) + '</b><span>' + esc(S[INSTR[g.type]] || '') + '</span></span></li>';
            }).join('') : qs.map(function(r, i) {
                var q = r.question || {};
                var pcs = String(r.pc || '').split(',').filter(Boolean);
                return '<li class="cc16-kci-q cc16-tone-' + TONES[i % TONES.length] + '"><span class="cc16-kci-n">' + (i + 1) +
                    '</span><span class="cc16-kci-ic" aria-hidden="true">' + fa(Q.icon(q.type)) + '</span><span class="cc16-kci-t">' +
                    '<b>' + esc(S['type_' + q.type] || q.type) + '</b><span>' + esc(S[INSTR[q.type]] || '') + '</span></span>' +
                    pcs.map(function(c) {
                        return '<span class="cc16-pc">PC ' + esc(c) + '</span>';
                    }).join('') + '</li>';
            }).join('');
            this.layer.innerHTML = '<div class="cc16-kci"><div class="cc16-eyebrow">' +
                esc((tid === '__final__' ? S.finalCheck : (groupName ? groupName + ' · ' : '') + S.knowledgeCheck)) + '</div>' +
                '<h2 class="cc16-kci-h">' + esc(S.kcIntroTitle) + '</h2><p class="cc16-kci-lead">' + esc(lead) + '</p>' +
                '<div class="cc16-kci-chips"><span>' + fa('bullseye') + ' ' + esc(S.kcIntroPass.replace('{$a}', cfg.passmark || 80)) +
                '</span><span>' + fa('flag-checkered') + ' ' + esc(S.kcIntroFirst) + '</span>' +
                (hints ? '<span>' + fa('lightbulb', 'regular') + ' ' + esc(S.kcIntroHints) + '</span>' : '') + '</div>' +
                '<ol class="cc16-kci-list' + ((n > 8 ? byType.length : n) > 4 ? ' is-two' : '') + (n > 8 ? ' is-types' : '') + '">' + rows +
                '</ol>' +
                '<button type="button" class="cc16-btn cc16-btn--primary cc16-btn--lg cc16-kci-go" data-act="kcStart">' + fa('play') +
                ' ' + esc(S.kcIntroStart) + '</button></div>';
            this.queueSync();
        },

        /**
         * v16.0.5: a question that is taller than the stage shrinks (never its buttons), step by
         * step, only as far as it must, so the prompt, answers and feedback are on screen together.
         */
        fitQuestion: function() {
            var sc = this.layer ? this.layer.querySelector('.cc16-scroll') : null;
            var root = this.root;
            if (!sc || root.classList.contains('cc16--phone')) {
                return;
            }
            var set = function(v) {
                root.style.setProperty('--cc16-qfit', String(v));
            };
            var v = 1;
            set(v);
            for (var i = 0; i < 8 && v > 0.9 && sc.scrollHeight > sc.clientHeight + 2; i++) {
                v = Math.round((v - 0.05) * 100) / 100;
                set(v);
            }
        },

        /** v16.0.5: leave the check's start screen for its first question. */
        startCheck: function() {
            this.pauseVoiceoverForNavigation();
            this.state.kcIntro = false;
            this.renderCheck();
            this.paintChrome();
            var first = this.layer.querySelector('.cc16-q-body button, .cc16-q-body input, .cc16-q-body [tabindex]');
            if (first) {
                first.focus();
            }
        },

        /**
         * v16.3.6: read a knowledge-check question or its feedback aloud in the lesson's own voice.
         * Uses the same site-wide voice cache as the slides. The first narration for each question is
         * covered by the question's own billing key, so it costs nothing extra; learners only play
         * clips that already exist, staff generate them on first view.
         *
         * @param {String} text Plain text to speak.
         * @param {String} key Short alphanumeric key that names this clip.
         * @param {Number} qid Question id.
         */
        /**
         * The instruction shown under a question of this type (the same wording cc-questions shows).
         *
         * @param {String} type Question type.
         * @return {String} Instruction, or empty.
         */
        kcInstr: function(type) {
            var map = {single: 'qChooseOne', scenario: 'qChooseOne', 'odd_one_out': 'qOddOneOut', 'spot_mistake': 'qSpotMistake',
                multiple: 'qSelectAll', 'image_cards': 'qChoosePicture', 'true_false': 'qTrueOrFalse',
                'multi_true_false': 'qEachTrueFalse', matching: 'qMatchEach', 'category_sort': 'qSortEach', ordering: 'qOrder',
                'fill_gap': 'qTypeGaps', 'dropdown_gaps': 'qChooseGaps', 'drag_words': 'qDragWords', 'select_words': 'qSelectWords',
                hotspot: 'qHotspot', 'label_diagram': 'qLabelDiagram', slider: 'qSlider', 'risk_matrix': 'qRiskMatrix', swipe: 'qSwipe',
                'flip_cards': 'qFlipCards'};
            return (map[type] && this.S[map[type]]) || '';
        },

        speakKc: function(text, key, qid, ahead) {
            var self = this;
            var p = this.player;
            if (!ahead) {
                this.stopKc();
            }
            text = String(text || '').replace(/\s+/g, ' ').trim();
            if (!text || !p || !p.voiceoverEnabled || p.voiceoverMuted) {
                return;
            }
            this.kcCache = this.kcCache || {};
            if (ahead) {
                // 16.4.23: fetched in advance (the next question's prompt) so it plays at once when that question opens.
                if (this.kcCache[key] || (this.kcAhead && this.kcAhead[key])) {
                    return;
                }
                this.kcAhead = this.kcAhead || {};
                this.kcAhead[key] = true;
                call('generate_voiceover', {cmid: this.cmid, text: text, sectionId: key,
                    language: p.activeLang || p.voiceLanguage || '', subtopicKey: 'kc' + qid,
                    voice: String(p.voiceName || '').replace(/[^A-Za-z]/g, '')}).then(function(d) {
                    if (d && d.success && d.audioContent) {
                        self.kcCache[key] = d.audioContent;
                    }
                    return null;
                }).catch(function() {
                    return null;
                });
                return;
            }
            var token = ++this.kcToken;
            var play = function(b64) {
                if (token !== self.kcToken) {
                    return;
                }
                var a = new window.Audio('data:audio/ogg;base64,' + b64);
                a.playbackRate = self.state.speed || 1;
                self.kcAudio = a;
                a.play().catch(function() {
                    // Autoplay refused: stay silent, the text is on screen.
                    return null;
                });
            };
            if (this.kcCache[key]) {
                play(this.kcCache[key]);
                return;
            }
            call('generate_voiceover', {
                cmid: this.cmid,
                text: text,
                sectionId: key,
                language: p.activeLang || p.voiceLanguage || '',
                subtopicKey: 'kc' + qid,
                voice: String(p.voiceName || '').replace(/[^A-Za-z]/g, '')
            }).then(function(d) {
                if (d && d.success && d.audioContent) {
                    self.kcCache[key] = d.audioContent;
                    play(d.audioContent);
                }
                return null;
            }).catch(function() {
                return null;
            });
        },

        hash: function(t) {
            var h = 0;
            String(t || '').split('').forEach(function(c) {
                h = ((h << 5) - h + c.charCodeAt(0)) | 0;
            });
            return h;
        },

        stopKc: function() {
            this.kcToken = (this.kcToken || 0) + 1;
            if (this.kcAudio) {
                try {
                    this.kcAudio.pause();
                } catch (e) {
                    // Nothing to stop.
                }
                this.kcAudio = null;
            }
        },

        renderCheck: function() {
            var self = this;
            var S = this.S;
            var qs = this.checkQuestions(this.state.layerTopic);
            if (this.state.kcIntro && qs.length) {
                this.renderCheckIntro(qs);
                // 16.4.23: the first question's voice is fetched while the learner reads the start screen.
                var firstQ = qs[0].question || qs[0];
                if (firstQ && firstQ.prompt) {
                    var fp = String(firstQ.prompt).trim();
                    if (fp.split(/\s+/).length <= 4 && this.kcInstr(firstQ.type)) {
                        fp = fp.replace(/[.!?]*$/, '.') + ' ' + this.kcInstr(firstQ.type);
                    }
                    this.speakKc(fp, 'kcq' + qs[0].id, qs[0].id, true);
                }
                return;
            }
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
                    var a = self.answers[x.id] || (x.attempt && !self.roundOpen(x) ? {fraction: x.attempt.first} : null);
                    return '<span class="' + (i === self.state.qi ? 'is-cur' : a ? (a.fraction >= 1 ? 'is-right' : 'is-wrong') : '') +
                        '"></span>';
                }).join('') + '</div></div><div class="cc16-scroll"><p class="cc16-q-prompt" id="cc16-qprompt">' +
                esc(q.prompt) + '</p><div class="cc16-q-body"></div><span class="sr-only" role="status" data-q="say"></span><div class="cc16-q-fb" aria-live="polite" data-empty="' + esc(S.feedbackHere) + '"></div>' +
                '<div class="cc16-q-foot"><span class="cc16-q-hint"></span><span class="cc16-grow"></span>' +
                (q.hint ? '<button type="button" class="cc16-btn cc16-btn--ghost" data-q="hint">' + fa('lightbulb', 'regular') + ' ' +
                esc(S.showHint) + '</button>' : '') + '<button type="button" class="cc16-btn cc16-btn--secondary" data-q="retry" hidden>' +
                fa('rotate-left') + ' ' + esc(S.tryAgain) + '</button><button type="button" class="cc16-btn cc16-btn--primary" ' +
                'data-q="check" disabled>' + esc(S.checkAnswer) + '</button></div></div></div>';
            var body = this.layer.querySelector('.cc16-q-body');
            var check = this.layer.querySelector('[data-q="check"]');
            var say = this.layer.querySelector('[data-q="say"]');
            // 16.4.0 (Jamie, 25 Dec 2026): Flip cards use the full width with no feedback box beside them, and are
            // marked by themselves once every card is open: a simple "Correct" bar appears under the cards.
            var wide = q.type === 'flip_cards';
            var autoMarked = false;
            this.layer.querySelector('.cc16-scroll').classList.toggle('cc16-scroll--wide', wide);
            check.hidden = wide;
            Sfx.narrating(function() {
                return Array.prototype.some.call(document.querySelectorAll('audio'), function(a) {
                    return !a.paused && !a.ended;
                });
            });
            var r = Q.render(q, body, {S: S, say: function(t) {
                say.textContent = '';
                window.setTimeout(function() {
                    say.textContent = t;
                }, 30);
            }, onChange: function() {
                check.disabled = !r.ok();
                if (wide && !autoMarked && r.ok()) {
                    autoMarked = true;
                    self.submitAnswer();
                }
            }});
            this.qrender = r;
            window.requestAnimationFrame(this.fitQuestion.bind(this));
            // Types that are already answerable as shown (ordering, sliders) start enabled.
            check.disabled = !r.ok();
            this.layer.querySelector('.cc16-q-hint').innerHTML = r.instruction ? fa('circle-info') + ' ' + esc(r.instruction) : '';
            var prior = this.answers[row.id];
            if (prior && prior.reveal) {
                r.mark(prior);
                r.lock();
                this.showFeedback(prior, row);
            } else if (row.attempt && !prior && !this.roundOpen(row)) {
                this.layer.querySelector('.cc16-q-fb').innerHTML = '<div class="cc16-alert cc16-alert--info">' + fa('circle-info') +
                    '<div><b>' + esc(S.alreadyAnswered) + '</b>' + esc(S.firstTryScore.replace('{$a}',
                    Math.round(row.attempt.first * 100))) + '</div></div>';
                this.answers[row.id] = {fraction: row.attempt.first, correct: row.attempt.first >= 1, previous: true};
                if ((this.extras.config || {}).retry) {
                    this.layer.querySelector('[data-q="retry"]').hidden = false;
                }
            }
            this.queueSync();
            // 16.4.26: a question whose prompt is only its type's name ("Flip & Learn", "Category Sort") also reads the
            // instruction under it, so the learner hears what to do (it said only the two-word name).
            var spokenQ = function(qq, instr) {
                var pr = String(qq.prompt || '').trim();
                if (instr && pr.split(/\s+/).length <= 4) {
                    pr = pr.replace(/[.!?]*$/, '.') + ' ' + instr;
                }
                return pr;
            };
            this.speakKc(spokenQ(q, r.instruction), 'kcq' + row.id, row.id);
            var nextRow = qs[this.state.qi + 1];
            var nextQ = nextRow && (nextRow.question || nextRow);
            if (nextQ && nextQ.prompt) {
                this.speakKc(spokenQ(nextQ, this.kcInstr(nextQ.type)), 'kcq' + nextRow.id, nextRow.id, true);
            }
        },

        showFeedback: function(res, row) {
            var S = this.S;
            var full = res.correct;
            Sfx.play(full ? 'correct' : (res.fraction > 0 ? 'partial' : 'wrong'));
            // Wrong is amber, never red, the same as the wrong answer's own colour (red is kept for destructive actions).
            var cls = full ? 'success' : 'warning';
            var head = full ? S.correct : res.fraction > 0 ? S.partlyRight : S.notQuite;
            // Feedback written as "Correct. ..." would repeat the heading straight above it.
            var said = String(res.feedback || '');
            // v16.0.5: a risk-matrix answer states the rating from the grid first, so the words can never
            // disagree with what the grid shows.
            var rq = row && row.question;
            var rv = res.reveal;
            if (rq && rq.type === 'risk_matrix' && rv && rv.likelihood && rv.consequence) {
                var lik = [S.rmRare, S.rmUnlikely, S.rmPossible, S.rmLikely, S.rmAlmostCertain];
                var con = [S.rmInsignificant, S.rmMinor, S.rmModerate, S.rmMajor, S.rmCatastrophic];
                var sc = rv.likelihood * rv.consequence;
                var band = sc >= 15 ? S.rmExtreme : sc >= 8 ? S.rmHigh : sc >= 4 ? S.rmMedium : S.rmLow;
                said = S.rmSummary.replace('{$a->l}', lik[rv.likelihood - 1]).replace('{$a->c}', con[rv.consequence - 1])
                    .replace('{$a->r}', String(band).toLowerCase()) + (said ? ' ' + said : '');
            }
            // 16.4.0: as the old quiz does, the reason for the learner's own answer goes in the feedback on the right
            // rather than inside the answer, when the question has no feedback of its own.
            var scroll = this.layer.querySelector('.cc16-scroll');
            var picked = this.layer.querySelectorAll('.cc16-q-opt[aria-checked="true"] .cc16-q-outcome:not([hidden])');
            if (scroll) {
                scroll.classList.toggle('cc16-q-why-moved', !said && picked.length > 0);
            }
            if (!said && picked.length) {
                said = Array.prototype.map.call(picked, function(o) {
                    return o.textContent.trim();
                }).filter(Boolean).join(' ');
            }
            if (said.toLowerCase().indexOf(String(head).toLowerCase()) === 0) {
                said = said.slice(String(head).length).replace(/^[\s.!:,-]+/, '');
            }
            // 16.4.49 (Jamie, 26 Dec 2026): dropping a repeated "Correct," left "these activities..." in lower case.
            said = String(said || '').replace(/^(["'\u2018\u201c(]?)(\p{Ll})/u, function(m, q, c) {
                return q + c.toUpperCase();
            });
            // 16.4.20 (Jamie, 25 Dec 2026, 22:43: "I didn't hear the voiceover reading out the feedback, it only said
            // correct"): the voice reads exactly the feedback shown. It used to be worked out before the feedback
            // shown fell back to the reason on the learner's own answer, so on those questions it said only "Correct".
            var spoken = said;
            window.requestAnimationFrame(this.fitQuestion.bind(this));
            // v16.0.5: once the answer is marked a hint has nothing left to help with.
            var hintBtn = this.layer.querySelector('[data-q="hint"]');
            if (hintBtn) {
                hintBtn.hidden = true;
            }
            // v16.0.1: a right answer's tick pops with a small burst; a wrong one gives a gentle shake.
            // 16.4.45: three or more right first time in a row earns a streak chip; any slip starts the count again.
            if (!(res && res.previous)) {
                this.streak = full ? (this.streak || 0) + 1 : 0;
            }
            var streakHtml = full && !(res && res.previous) && this.streak >= 3 ? '<span class="cc16-streak">' + fa('fire') +
                ' ' + esc(S.qStreak.replace('{$a}', this.streak)) + '</span>' : '';
            this.layer.querySelector('.cc16-q-fb').innerHTML = '<div class="cc16-alert cc16-alert--' + cls +
                (full ? ' cc16-fx-right' : res.fraction > 0 ? '' : ' cc16-fx-wrong') + '">' +
                fa(full ? 'circle-check' : 'circle-exclamation') + '<div><b>' + esc(head) +
                (res.max > 1 ? ' · ' + res.points + ' / ' + res.max : '') + '</b>' + streakHtml + esc(said) + '</div></div>';
            if (full && !(res && res.previous)) {
                this.confetti(this.layer.querySelector('.cc16-q-fb .cc16-alert'), false);
                // A check passed with this answer: a shower, once per check per visit.
                var tidc = this.state.layerTopic;
                var qsc = tidc ? this.checkQuestions(tidc) : [];
                var selfc = this;
                var allDone = qsc.length && qsc.every(function(x) {
                    var a = selfc.answers[x.id];
                    return a && !a.previous;
                });
                this._showered = this._showered || {};
                if (allDone && !this._showered[tidc] && this.topicPassed(tidc)) {
                    this._showered[tidc] = true;
                    window.setTimeout(function() {
                        selfc.confetti(null, true);
                    }, 450);
                }
            }
            if (!(res && res.previous)) {
                this.speakKc(head + '. ' + spoken, 'kcf' + (row ? row.id : 0) + (full ? 'r' : res.fraction > 0 ? 'p' : 'w') +
                    Math.abs(this.hash(spoken)), row ? row.id : 0);
            }
            this.layer.querySelector('[data-q="check"]').hidden = true;
            this.layer.querySelector('[data-q="retry"]').hidden = full || !(this.extras.config || {}).retry;
            this.layer.querySelector('.cc16-q-hint').innerHTML = '';
            var fb = this.layer.querySelector('.cc16-q-fb');
            var layer = this.layer;
            // 16.4.0: bring the whole feedback clear of the sticky footer (Try again). Measured, and measured again once
            // the question has re-fitted, because a single early scroll could leave its last line under the footer.
            var clear = function() {
                var scroller = fb.closest('.cc16-scroll');
                if (!scroller || !fb.firstElementChild) {
                    return;
                }
                var foot = layer.querySelector('.cc16-q-foot');
                var limit = foot && window.getComputedStyle(foot).display !== 'none' ? foot.getBoundingClientRect().top :
                    scroller.getBoundingClientRect().bottom;
                var over = fb.getBoundingClientRect().bottom - (limit - 12);
                if (over > 0) {
                    scroller.scrollTop += over;
                }
            };
            window.setTimeout(clear, 30);
            window.setTimeout(clear, 400);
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
                    var rd = self.rounds[row.topicid] || null;
                    if (rd) {
                        rd.answered = rd.answered || {};
                        rd.answered[row.id] = true;
                        self.saveRounds();
                    }
                    if (row.attempt) {
                        row.attempt.last = res.fraction;
                        row.attempt.count = res.attempt || row.attempt.count;
                    }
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
            if (this.failedTopic(tid)) {
                this.openRepeat(tid);
                return;
            }
            if (this.mastery() && this.rounds[tid]) {
                delete this.rounds[tid];
                this.saveRounds();
            }
            this.stopKc();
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
            // The results screen is the celebration: clear any "Topic complete" toast and
            // start the screen at the top.
            var toast = this.root.querySelector('.cc16-toast:not(.cc16-toast--big)');
            if (toast) {
                toast.remove();
            }
            window.requestAnimationFrame(function() {
                self.layer.scrollTop = 0;
            });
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
            // v16.0.22: the results screen: a hero card (filled ring, pass message, chips, actions), one
            // card per topic with its score and the try it passed on, then the criteria table.
            var items = this.items();
            // "Topics" here are the numbered screens the contents list counts, so the chip, the cards and the list agree.
            var screens = items.filter(function(x) {
                return x.tn;
            });
            var dn = screens.filter(function(x) {
                return self.isDone(x, items);
            }).length;
            var passed = score !== null && score >= pass;
            var chips = [S.nOfMTopics.replace('{$a->n}', dn).replace('{$a->m}', screens.length)];
            if (score !== null) {
                chips.push(S.firstTryScoreLabel + ': ' + score + '%');
                chips.push(S.passMarkLabel + ': ' + pass + '%');
            }
            var palette = ['blue', 'green', 'purple', 'orange', 'cyan'];
            var anyScore = false;
            var failTid = null;
            var tcards = screens.map(function(x, xi) {
                var cls = 'cc16-rs-t cc16-rs-t--' + palette[xi % palette.length];
                var head = '<div class="' + cls + '"><div class="cc16-rs-th"><span class="cc16-rs-n">' + (xi + 1) + '</span>';
                var title = '<div class="cc16-rs-tt">' + esc(x.title || '') + '</div>';
                // The topic's check score sits on the last numbered screen of that topic.
                var lastOfTopic = screens.filter(function(y) {
                    return y.topicId === x.topicId;
                }).pop() === x;
                // 16.4.0: a PC page with its own check shows that check's score on its own card.
                var lastOfScope = x.scope && x.scope.indexOf('::') > -1 && screens.filter(function(y) {
                    return y.scope === x.scope;
                }).pop() === x;
                var cid = lastOfScope && self.checkQuestions(x.scope).length ? x.scope :
                    (lastOfTopic && self.checkQuestions(x.topicId).length ? String(x.topicId) : null);
                var ts = cid !== null ? self.topicScore(cid) : null;
                if (ts === null) {
                    var ok = self.isDone(x, items);
                    return head + '<b>' + (ok ? '100' : '0') + '%</b></div>' + title +
                        '<div class="cc16-rs-bar" aria-hidden="true"><i style="width:' + (ok ? 100 : 0) + '%"></i></div><div class="cc16-rs-tn">' +
                        esc(ok ? S.resTopicComplete : S.resNotFinished) + '</div></div>';
                }
                anyScore = true;
                if (ts < pass && failTid === null) {
                    failTid = cid;
                }
                var tried = Math.max(1, self.nextTry(cid) - 1);
                // v16.3.4: a learner can take any topic's questions again, not only review the topic.
                return head + '<b>' + ts + '%</b></div>' + title +
                    '<div class="cc16-rs-bar" aria-hidden="true"><i style="width:' + Math.min(100, ts) + '%"></i></div>' +
                    // 16.4.49: card colours rotate, so "below the pass mark" is its own amber note, on any card.
                    (ts >= pass ? '<div class="cc16-rs-tn">' + esc(S.resPassedTry.replace('{$a}', tried)) + '</div>' :
                        '<div class="cc16-rs-tn cc16-rs-tn--below">' + fa('triangle-exclamation') + ' ' + esc(S.resBelowPass) + '</div>') +
                    '<button type="button" class="cc16-btn cc16-btn--secondary cc16-btn--sm cc16-rs-retry" data-act="retryTopic" ' +
                    'data-tid="' + esc(String(cid)) + '">' + fa('rotate-left') + ' ' + esc(S.tryAgain) + '</button></div>';
            }).join('');
            this.layer.innerHTML = '<div class="cc16-pad cc16-fin2"><section class="cc16-rs-hero"><div class="cc16-rs-ring">' +
                '<div class="cc16-ring cc16-ring--stat" role="img" aria-label="' + esc(S.pctComplete.replace('{$a}', pct)) + '">' +
                this.ring(0, 60, 10) + '</div><div class="cc16-rs-pct"><b data-count="' + pct + '" data-suffix="%">' + pct + '%</b><span>' +
                esc(S.complete) + '</span></div></div><div class="cc16-rs-main"><div class="cc16-eyebrow">' +
                esc(pct >= 100 ? S.moduleComplete : S.yourProgress) + '</div><h2 class="cc16-h2">' +
                esc(pct >= 100 && passed ? S.resWellDone : S.yourResults) + '</h2>' +
                (score !== null ? '<p class="cc16-fin-note">' + esc(passed ? S.metPassMark.replace('{$a}', pass) :
                S.passMarkIs.replace('{$a}', pass)) + '</p>' : '') +
                '<div class="cc16-rs-chips">' + chips.map(function(c) {
                    return '<span>' + esc(c) + '</span>';
                }).join('') + '</div><div class="cc16-row">' + (failTid !== null ? '<button type="button" class="cc16-btn cc16-btn--primary" ' +
                'data-act="retryTopic" data-tid="' + esc(String(failTid)) + '">' + fa('rotate-left') + ' ' + esc(S.tryAgain) +
                '</button>' : '') + '<button type="button" class="cc16-btn cc16-btn--secondary" data-act="review">' +
                fa('rotate-left') + ' ' + esc(S.reviewTopics) + '</button>' + (Object.keys(this.notes).length ?
                '<button type="button" class="cc16-btn cc16-btn--secondary" data-act="notes">' + fa('note-sticky', 'regular') + ' ' +
                esc(S.myNotes) + '</button>' : '') + '</div></div></section>' +
                (tcards ? '<section class="cc16-rs-sec"><div class="cc16-rs-sh"><h3>' + esc(S.resTopics) + '</h3><span>' +
                esc(anyScore ? S.resFirstTryNote : '') + '</span></div><div class="cc16-rs-grid">' + tcards + '</div></section>' : '') +
                (rows ? '<section class="cc16-rs-sec cc16-rs-crit"><h3>' + esc(S.resCriteria) + '</h3><table class="cc16-table"><thead><tr><th>' +
                esc(S.criterion) + '</th><th>' + esc(S.whatItCovers) + '</th><th>' + esc(S.score) + '</th></tr></thead><tbody>' +
                rows + '</tbody></table></section>' : '') + '</div>';
            var fg = this.layer.querySelector('.cc16-ring-fg');
            var calm = this.opts.calm || (window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
            var c = +fg.getAttribute('stroke-dasharray');
            var nums = this.layer.querySelectorAll('[data-count]');
            if (calm) {
                fg.setAttribute('stroke-dashoffset', (c * (1 - pct / 100)).toFixed(1));
                return;
            }
            window.requestAnimationFrame(function() {
                fg.setAttribute('stroke-dashoffset', (c * (1 - pct / 100)).toFixed(1));
            });
            var start = null;
            var tick = function(t) {
                if (start === null) {
                    start = t;
                }
                var k = Math.min(1, (t - start) / 900);
                var e = 1 - Math.pow(1 - k, 3);
                nums.forEach(function(el) {
                    el.textContent = Math.round(+el.getAttribute('data-count') * e) + el.getAttribute('data-suffix');
                });
                if (k < 1) {
                    window.requestAnimationFrame(tick);
                }
            };
            window.requestAnimationFrame(tick);
            // 16.4.45: a pass is celebrated with a confetti shower as the ring fills (once per visit).
            if (passed && !this._finShower) {
                this._finShower = true;
                var selff = this;
                window.setTimeout(function() {
                    selff.confetti(null, true);
                }, 700);
            }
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
                        [1.25, '1.25×'], [1.5, '1.5×'], [2, '2×']], this.state.speed) : '') +
                    sw('readable', S.easierReading, S.easierReadingHelp) + sw('calm', S.reduceMotion, S.reduceMotionHelp) +
                    '<div class="cc16-opt-row cc16-opt-row--sw"><span><b>' + esc(S.sfxOn) + '</b><small>' + esc(S.sfxHelp) +
                    '</small></span><button type="button" class="cc16-switch" role="switch" aria-checked="' + Sfx.isOn() +
                    '" data-sfx="1" aria-label="' + esc(S.sfxOn) + '"></button></div>' +
                    '<div class="cc16-opt-row cc16-row">' + ((this.extras.glossary || []).length ? '<button type="button" ' +
                    'class="cc16-btn cc16-btn--secondary cc16-btn--sm" data-act="gloss">' + fa('book-open') + ' ' + esc(S.glossary) +
                    '</button>' : '') + '<button type="button" class="cc16-btn cc16-btn--secondary cc16-btn--sm" data-act="trans">' +
                    fa('closed-captioning') + ' ' + esc(S.transcript) + '</button><button type="button" class="cc16-btn cc16-btn--ghost ' +
                    'cc16-btn--sm" data-act="keys">' + fa('keyboard', 'regular') + ' ' + esc(S.shortcuts) + '</button></div>';
            } else if (this.state.pop === 'keys') {
                h = '<h3>' + esc(S.shortcuts) + '<button type="button" class="cc16-btn cc16-btn--ghost cc16-btn--icon cc16-btn--sm" ' +
                    'data-act="closePop" aria-label="' + esc(S.close) + '">' + fa('xmark') + '</button></h3><div class="cc16-keys">' +
                    [['→', S.next], ['←', S.back], ['K', S.playPause], ['M', S.contents], ['N', S.myNotes],
                        ['G', S.glossary], ['T', S.transcript], ['?', S.shortcuts], ['Esc', S.close]]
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
                    // 16.4.49 (Jamie, 26 Dec 2026): the unit mapping, with CSV and PDF.
                    (this.cfg.urls.mapping ? '<a href="' + esc(this.cfg.urls.mapping) + '">' + fa('sitemap') + '<span><b>' +
                    esc(S.mapping) + '</b><small>' + esc(S.mappingHelp) + '</small></span></a>' : '') +
                    (this.cfg.urls.builder ? '<a href="' + esc(this.cfg.urls.builder) + '">' + fa('wand-magic-sparkles') + '<span><b>' +
                    esc(S.openBuilder) + '</b><small>' + esc(S.openBuilderHelp) + '</small></span></a>' : '') +
                    // v16.0.7: the lesson's behaviour settings (listening, timing, scores, topic order),
                    // which until now were only on the classic overview page.
                    (this.cfg.canManage && this.player && this.player.showSettingsModal ? '<button type="button" data-act="behaviour">' +
                    fa('sliders') + '<span><b>' + esc(S.behaviourSettings) + '</b><small>' + esc(S.behaviourSettingsHelp) +
                    '</small></span></button>' : '') +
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
            // v16.0.5: a topic is a learning screen (its slides and its activity), and finishing
            // one is what gets celebrated: "Topic 3 complete".
            var doneTopics = {};
            items.forEach(function(it) {
                if (it.tn) {
                    doneTopics[it.key] = self.isDone(it, items, true);
                }
            });
            // Celebrate only what the learner finishes in this visit, never what loads as already done.
            // v16.0.1: saved progress can arrive after the first check, which made a finished topic
            // look newly finished. So a topic also has to be the one the learner is working in, and
            // they must have acted in the lesson (not the menu or options) in the last few seconds.
            var acted = this.lastAct && Date.now() - this.lastAct < 5000;
            var curKey = this.model && this.model.items[this.model.cur] ? this.model.items[this.model.cur].key : '';
            if (this.prevDone && this.armed && acted) {
                items.forEach(function(it) {
                    if (it.tn && doneTopics[it.key] && !self.prevDone[it.key] && (it.key === curKey || it.key === self.lastActKey)) {
                        self.celebrate(self.S.topicNComplete.replace('{$a}', it.tn), it.title, false);
                    }
                });
            }
            this.prevDone = doneTopics;
            // v16.0.1: one quiet "Halfway there" note when the learner passes 50% in this visit.
            var pct = this.percent(items);
            if (this.armed && typeof this.prevPctC === 'number' && this.prevPctC < 50 && pct >= 50 && pct < 100) {
                this.celebrate(this.S.halfwayThere, this.S.halfwaySub, false, true);
            }
            this.prevPctC = pct;
        },

        /**
         * 16.4.45 (Jamie, 26 Dec 2026, "bells and whistles ... confetti"): a short burst of confetti from an element,
         * in the site's own colour plus green and gold. Skipped with reduced motion, the calm option or celebrations
         * turned off for the course.
         *
         * @param {Element} from Where the burst starts.
         * @param {Boolean} big A shower over the whole player (a check passed) instead of a small burst.
         */
        confetti: function(from, big) {
            if ((this.extras.config || {}).celebrate === false || this.opts.calm ||
                    (window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches)) {
                return;
            }
            var host = this.root;
            var hr = host.getBoundingClientRect();
            var r = from ? from.getBoundingClientRect() : hr;
            var ox = big ? hr.width / 2 : r.left - hr.left + Math.min(r.width, 160) / 2;
            var oy = big ? hr.height * 0.35 : r.top - hr.top + 18;
            var accent = getComputedStyle(host).getPropertyValue('--cc16-strong') || '#0f6cbf';
            var colours = [accent.trim(), '#357a32', '#f0ad4e', '#5d955b', '#ffd166'];
            var box = document.createElement('div');
            box.className = 'cc16-confetti' + (big ? ' is-big' : '');
            box.setAttribute('aria-hidden', 'true');
            var n = big ? 90 : 28;
            var html = '';
            for (var i = 0; i < n; i++) {
                var a = (big ? Math.random() * 360 : -150 + Math.random() * 120) * Math.PI / 180;
                var d = (big ? 180 : 70) + Math.random() * (big ? 260 : 110);
                html += '<i style="left:' + Math.round(ox) + 'px;top:' + Math.round(oy) + 'px;--dx:' +
                    Math.round(Math.cos(a) * d) + 'px;--dy:' + Math.round(Math.sin(a) * d) + 'px;--r:' +
                    Math.round(Math.random() * 720 - 360) + 'deg;--d:' + Math.round(Math.random() * 120) + 'ms;background:' +
                    colours[i % colours.length] + (i % 3 ? '' : ';border-radius:50%') + '"></i>';
            }
            box.innerHTML = html;
            host.appendChild(box);
            window.setTimeout(function() {
                box.remove();
            }, big ? 2200 : 1400);
        },

        celebrate: function(title, sub, big, quiet) {
            var self = this;
            if ((this.extras.config || {}).celebrate === false) {
                return;
            }
            // The results screen is its own celebration: a small toast would sit on top of it.
            var curIt = this.model && this.model.items ? this.model.items[this.model.cur] : null;
            if (!big && (this.state.layer === 'finish' || (curIt && curIt.kind === 'finish'))) {
                this.live(title);
                return;
            }
            var old = this.root.querySelector('.cc16-toast');
            if (old) {
                old.remove();
            }
            var t = document.createElement('div');
            t.className = 'cc16-toast' + (big ? ' cc16-toast--big' : '');
            t.setAttribute('role', 'status');
            t.innerHTML = '<span class="cc16-toast-ic">' + fa(big ? 'trophy' : quiet ? 'person-running' : 'flag-checkered') + '</span><span><b>' + esc(title) +
                '</b><small>' + esc(sub || '') + '</small></span>';
            this.root.appendChild(t);
            window.setTimeout(function() {
                t.remove();
            }, 3800);
            if (quiet || this.opts.calm || (window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches)) {
                this.live(title);
                return;
            }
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
            // v16.0.1: remember when the learner last acted in the lesson itself, for celebrateIfNeeded.
            if (!t.closest('.cc16-menu, .cc16-pop, .cc16-drawer, .cc16-top')) {
                this.lastAct = Date.now();
                var cit = this.model && this.model.items[this.model.cur];
                this.lastActTopic = cit ? cit.topicId : '';
                this.lastActKey = cit ? cit.key : '';
            }
            var p = this.player;
            if (!p) {
                return;
            }
            var sfx = t.closest('[data-sfx]');
            if (sfx && sfx.closest('.cc16-pop')) {
                Sfx.set(!Sfx.isOn());
                Sfx.play('select');
                this.pop();
                var sfxsw = this.root.querySelector('.cc16-pop [data-sfx]');
                if (sfxsw) {
                    sfxsw.focus({preventScroll: true});
                }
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
            var drop = t.closest('[data-drop]');
            if (drop && this.root.contains(drop)) {
                var dk = drop.getAttribute('data-drop');
                this.state.open[dk] = drop.getAttribute('aria-expanded') !== 'true';
                this.menu();
                var again = this.root.querySelector('.cc16-m-panel [data-drop="' + dk.replace(/"/g, '\\"') + '"]');
                if (again) {
                    again.focus({preventScroll: true});
                }
                return;
            }
            var gc = t.closest('[data-gocard]');
            if (gc && this.root.contains(gc)) {
                if (gc.getAttribute('aria-disabled') !== 'true') {
                    var parts = gc.getAttribute('data-gocard').split(':');
                    this.state.goCard = {i: +parts[0], k: +parts[1]};
                    this.go(+parts[0]);
                }
                return;
            }
            var card = t.closest('[data-card]');
            if (!card) {
                this.replayCard(e);
            }
            if (card && this.root.contains(card)) {
                if (card.getAttribute('aria-disabled') !== 'true') {
                    this.showCard(card.getAttribute('data-card'));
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
                case 'cleanvo':
                    a.disabled = true;
                    call('clean_voiceover', {cmid: this.cmid}).then(function() {
                        var box = a.closest('.cc16-wl-vojunk');
                        if (box) {
                            box.className = 'cc16-alert cc16-alert--success cc16-wl-vojunk';
                            box.querySelector('div').textContent = this.S.voJunkDone;
                        }
                        // Load the cleaned scripts, so each narration is recorded again when it next plays.
                        window.setTimeout(function() {
                            window.location.reload();
                        }, 1500);
                    }.bind(this)).catch(function(e) {
                        a.disabled = false;
                        Notification.exception(e);
                    });
                    break;
                case 'next':
                case 'prev':
                    // 16.4.2 (Jamie, 25 Dec 2026, "every time I click Next weird things happen"): one press could arrive
                    // twice (the bar was rebuilt under the pointer), jumping a step and replaying the cards. A second
                    // Back or Next within 450ms is the same press.
                    if (this.navAt && Date.now() - this.navAt < 450) {
                        break;
                    }
                    this.navAt = Date.now();
                    if (act === 'next') {
                        this.next();
                    } else {
                        this.prev();
                    }
                    break;
                case 'play':
                    // v16.3.58 FIX-CC-PAUSE-RACE: root cause of "click once, doesn't stop" -
                    // this button used to repaint its own icon only on a blind
                    // window.setTimeout(..., 100) after the click, guessing the underlying
                    // player5 engine would have settled by then. HTMLMediaElement.pause()/
                    // .play() flip .paused SYNCHRONOUSLY, so for 100ms after a genuine pause
                    // the icon kept showing "pause" (i.e. "still playing") even though the
                    // audio had already stopped. A learner who, seeing no feedback, clicked
                    // the SAME spot again inside that window hit the icon's stale branch:
                    // aud.paused was by then true, so the second click's logic read it as
                    // "resume" and called aud.play() again - RE-STARTING the narration the
                    // first click had just stopped. That looked exactly like "the pause
                    // button is buggy": one press that silently undid itself.
                    // Fix: repaint immediately (reflects the true, already-synchronous
                    // state), not after a guessed delay, and wire the real audio element's
                    // own play/pause/ended events (wireAudioBarSync, called from bar()) so
                    // the icon is always event-driven, including the one genuinely async
                    // path - starting a brand-new card's narration for the first time.
                    if (this._playBtnBusy) {
                        break;
                    }
                    this._playBtnBusy = true;
                    // 16.4.17: whatever happens below, the button must never stay locked (a throw here once left
                    // Play dead for the rest of the visit).
                    window.setTimeout(function() {
                        self._playBtnBusy = false;
                    }, 400);
                    var aud = p.currentAudio;
                    if (aud && !aud.paused) {
                        // 16.4.33: the learner paused. Next and Back then leave the new slide quiet too (it used to
                        // read "was listening" from a flag the pause did not always clear, and talked on).
                        this._userPaused = true;
                        var pb = this.screenIn.querySelector('.cc5-voiceover-pause-btn');
                        if (pb) {
                            pb.click();
                        } else {
                            aud.pause();
                        }
                        p._narrationActive = false;
                    } else {
                        this._userPaused = false;
                        var vb = this.screenIn.querySelector('.cc5-voiceover-btn-large');
                        // 16.4.9: on a slide reached with Back, a topic narrated as one clip plays from THAT slide's
                        // own part, not from wherever the clip was paused (a later slide) or from the topic's start.
                        var placed = this.seekSharedClipToPeek(aud);
                        // 16.4.33 (Jamie, 26 Dec 2026, "can't be clicking the next button and the voiceover from the
                        // previous slide plays"): a clip paused by the learner on THIS slide resumes where it stopped.
                        // A clip that was stopped by leaving a slide belongs to that slide (a topic narrated as one
                        // clip is still sitting at the old slide's place), so Play starts this slide's own voice.
                        if (aud && aud.paused && aud.currentTime > 0 && !aud.ended && (placed || !aud._ccNavStopped)) {
                            aud._ccNavStopped = false;
                            aud.play();
                            p._narrationActive = true;
                        } else if (this.playPeekCard()) {
                            p._narrationActive = true;
                        } else if (vb && !vb.disabled) {
                            vb.click();
                        }
                    }
                    self.bar();
                    // Safety net only, for the one path above that can be async (starting a
                    // card's narration for the first time, before p.currentAudio even
                    // exists yet) - the event listeners wired in bar() are what actually
                    // keep the icon correct from here on, this is a fallback in case they
                    // are not attached in time.
                    window.setTimeout(function() {
                        self._playBtnBusy = false;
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
                        this.normalW = Math.floor(this.root.getBoundingClientRect().width);
                        this.normalH = Math.floor(this.frameh || this.root.getBoundingClientRect().height);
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
                case 'behaviour':
                    this.state.pop = null;
                    this.pop();
                    this.player.showSettingsModal();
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
                case 'home':
                    this.go(0, true);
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
                case 'kcStart':
                    this.startCheck();
                    break;
                case 'retryTopic':
                    this.startRepeat(a.getAttribute('data-tid'));
                    break;
                case 'review':
                    this.stopKc();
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
