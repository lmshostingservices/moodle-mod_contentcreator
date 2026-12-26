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
 * Class insights: filter, search and sort the learners table.
 *
 * @module     mod_contentcreator/cc-insights
 * @copyright  2026 LMS-Labs
 * @license    http://www.gnu.org/copyleft/gpl.html GNU GPL v3 or later
 */
define([], function() {
    'use strict';

    return {
        init: function(rootid) {
            var root = document.getElementById(rootid);
            if (!root) {
                return;
            }
            // 16.4.40: headline numbers count up once on load (skipped with reduced motion). The final text is
            // always exactly what the server wrote.
            var still = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
            if (!still) {
                root.querySelectorAll('[data-count]').forEach(function(el) {
                    var text = el.textContent;
                    var m = text.match(/\d+/);
                    if (!m || +m[0] === 0) {
                        return;
                    }
                    var to = +m[0];
                    var t0 = null;
                    var step = function(t) {
                        t0 = t0 === null ? t : t0;
                        var k = Math.min(1, (t - t0) / 700);
                        var eased = 1 - Math.pow(1 - k, 3);
                        el.textContent = k < 1 ? text.replace(m[0], String(Math.round(to * eased))) : text;
                        if (k < 1) {
                            window.requestAnimationFrame(step);
                        }
                    };
                    window.requestAnimationFrame(step);
                });
            }
            var tbody = root.querySelector('.cc16-ltab tbody');
            if (!tbody) {
                return;
            }
            var empty = root.querySelector('[data-empty]');
            var state = {filter: 'all', q: '', sort: 'name', dir: 1};
            var apply = function() {
                var rows = Array.prototype.slice.call(tbody.querySelectorAll('tr'));
                rows.sort(function(a, b) {
                    var k = state.sort;
                    var x = a.getAttribute('data-' + k);
                    var y = b.getAttribute('data-' + k);
                    var r = k === 'name' ? x.localeCompare(y) : (+x) - (+y);
                    return r * state.dir;
                });
                var shown = 0;
                rows.forEach(function(r) {
                    tbody.appendChild(r);
                    var ok = (state.filter === 'all' || r.getAttribute('data-' + state.filter) === '1') &&
                        (!state.q || r.getAttribute('data-name').indexOf(state.q) > -1);
                    r.hidden = !ok;
                    if (ok) {
                        shown++;
                    }
                });
                empty.hidden = shown > 0;
            };
            root.addEventListener('click', function(e) {
                var b = e.target.closest('[data-filter],[data-sort]');
                if (!b) {
                    return;
                }
                if (b.hasAttribute('data-filter')) {
                    state.filter = b.getAttribute('data-filter');
                    root.querySelectorAll('[data-filter]').forEach(function(x) {
                        x.setAttribute('aria-pressed', x === b ? 'true' : 'false');
                    });
                } else {
                    var k = b.getAttribute('data-sort');
                    state.dir = state.sort === k ? -state.dir : (k === 'name' || k === 'days' ? 1 : -1);
                    state.sort = k;
                }
                apply();
            });
            root.addEventListener('input', function(e) {
                if (e.target.hasAttribute('data-search')) {
                    state.q = e.target.value.trim().toLowerCase();
                    apply();
                }
            });
            apply();
        }
    };
});
