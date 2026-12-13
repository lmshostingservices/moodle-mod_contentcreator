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
 * Drag and drop for knowledge check questions.
 *
 * One engine for every "put this there" question. A piece can be dragged with a mouse or a finger,
 * or picked up with a tap (or Enter) and then dropped by tapping (or pressing Enter on) its target,
 * so nothing needs dragging. Pieces keep their place in the page when they move, so keyboard focus
 * is never lost.
 *
 * @module     mod_contentcreator/cc-dnd
 * @copyright  2026 LMS-Labs
 * @license    http://www.gnu.org/copyleft/gpl.html GNU GPL v3 or later
 */
define(['mod_contentcreator/cc-sfx'], function(Sfx) {
    'use strict';

    /**
     * Make an element draggable.
     *
     * @param {HTMLElement} el The piece.
     * @param {Object} o {targets: function(): HTMLElement[], onDrop: function(target), onStart, onEnd, locked: function()}
     */
    var draggable = function(el, o) {
        var pid = -1;
        var sx = 0;
        var sy = 0;
        var dragging = false;
        var ghost = null;
        var over = null;
        var ox = 0;
        var oy = 0;
        // The piece that moves, which may be bigger than the handle that is held (ordering).
        var piece = o.piece || el;
        var host = el.closest('.cc16') || document.body;
        var at = function(x, y) {
            var hit = document.elementFromPoint(x, y);
            return o.targets().filter(function(t) {
                return t === hit || t.contains(hit);
            })[0] || null;
        };
        el.addEventListener('pointerdown', function(e) {
            if ((e.button !== undefined && e.button !== 0) || (o.locked && o.locked())) {
                return;
            }
            pid = e.pointerId;
            sx = e.clientX;
            sy = e.clientY;
            var r = piece.getBoundingClientRect();
            ox = e.clientX - r.left;
            oy = e.clientY - r.top;
            try {
                el.setPointerCapture(pid);
            } catch (err) {
                pid = -1;
            }
        });
        el.addEventListener('pointermove', function(e) {
            if (e.pointerId !== pid) {
                return;
            }
            if (!dragging && Math.hypot(e.clientX - sx, e.clientY - sy) > 6) {
                dragging = true;
                var r = piece.getBoundingClientRect();
                ghost = piece.cloneNode(true);
                ghost.removeAttribute('id');
                ghost.classList.add('cc16-ghost');
                ghost.style.width = r.width + 'px';
                host.appendChild(ghost);
                piece.classList.add('is-dragging');
                host.classList.add('is-dragging-piece');
                Sfx.play('pick');
                if (o.onStart) {
                    o.onStart();
                }
            }
            if (dragging && ghost) {
                ghost.style.transform = 'translate(' + (e.clientX - ox) + 'px,' + (e.clientY - oy) + 'px) rotate(-2deg) scale(1.03)';
                var t = at(e.clientX, e.clientY);
                if (t !== over) {
                    if (over) {
                        over.classList.remove('is-over');
                    }
                    if (t) {
                        t.classList.add('is-over');
                    }
                    over = t;
                }
            }
        });
        var finish = function(e, cancelled) {
            if (e.pointerId !== pid) {
                return;
            }
            pid = -1;
            if (!dragging) {
                return;
            }
            dragging = false;
            if (ghost) {
                ghost.remove();
            }
            ghost = null;
            piece.classList.remove('is-dragging');
            host.classList.remove('is-dragging-piece');
            if (over) {
                over.classList.remove('is-over');
            }
            var t = cancelled ? null : at(e.clientX, e.clientY);
            over = null;
            // The click that follows a drag must not also count as a tap.
            el.setAttribute('data-dragged', '1');
            setTimeout(function() {
                el.removeAttribute('data-dragged');
            }, 0);
            if (t) {
                o.onDrop(t);
            }
            if (o.onEnd) {
                o.onEnd();
            }
        };
        el.addEventListener('pointerup', function(e) {
            finish(e, false);
        });
        el.addEventListener('pointercancel', function(e) {
            finish(e, true);
        });
    };

    /**
     * A bank of pieces and a set of targets.
     *
     * @param {Object} o {bank: HTMLElement, pieces: HTMLElement[], targets: HTMLElement[],
     *   capacity: function(target): number, locked: function(): boolean, change: function(), say: function(text),
     *   pieceLabel: function(piece): string, targetLabel: function(target): string}
     * @return {Object} {where, place, unplace, all}
     */
    var board = function(o) {
        var armed = null;
        var slotOf = function(t) {
            return t.querySelector('.cc16-slot-items') || t;
        };
        var arm = function(p) {
            if (armed) {
                armed.classList.remove('is-armed');
                armed.setAttribute('aria-pressed', 'false');
            }
            armed = p;
            if (p) {
                p.classList.add('is-armed');
                p.setAttribute('aria-pressed', 'true');
                o.targets.forEach(function(t) {
                    t.classList.add('is-ready');
                });
                if (o.say) {
                    o.say(o.pieceLabel(p) + '. ' + (o.hintArmed || ''));
                }
            } else {
                o.targets.forEach(function(t) {
                    t.classList.remove('is-ready');
                });
            }
        };
        var where = function(p) {
            return o.targets.filter(function(t) {
                return slotOf(t).contains(p);
            })[0] || null;
        };
        var unplace = function(p) {
            if (where(p) === null) {
                return;
            }
            o.bank.appendChild(p);
            p.classList.remove('is-placed');
            Sfx.play('pick');
            o.change();
        };
        var place = function(p, t) {
            if (o.locked()) {
                return;
            }
            var slot = slotOf(t);
            var cap = o.capacity(t);
            var held = Array.prototype.filter.call(slot.children, function(c) {
                return c.classList.contains('cc16-piece') && c !== p;
            });
            // A full target sends its oldest piece back to the bank.
            while (held.length >= cap) {
                var back = held.shift();
                o.bank.appendChild(back);
                back.classList.remove('is-placed');
            }
            slot.appendChild(p);
            p.classList.add('is-placed');
            arm(null);
            Sfx.play('drop');
            if (o.say) {
                o.say(o.pieceLabel(p) + ' ' + o.targetLabel(t));
            }
            o.change();
            if (p.isConnected) {
                p.focus();
            }
        };
        o.pieces.forEach(function(p) {
            p.classList.add('cc16-piece');
            p.setAttribute('aria-pressed', 'false');
            p.addEventListener('click', function() {
                if (p.getAttribute('data-dragged') || o.locked()) {
                    return;
                }
                if (armed === p) {
                    arm(null);
                    return;
                }
                if (where(p)) {
                    // A tap on a placed piece takes it back.
                    unplace(p);
                    return;
                }
                if (o.autoPlace) {
                    var t = o.autoPlace(p);
                    if (t) {
                        place(p, t);
                        return;
                    }
                }
                Sfx.play('select');
                arm(p);
            });
            draggable(p, {
                targets: function() {
                    return o.targets;
                },
                locked: o.locked,
                onDrop: function(t) {
                    place(p, t);
                },
                onStart: function() {
                    arm(null);
                }
            });
        });
        o.targets.forEach(function(t) {
            t.addEventListener('click', function(e) {
                if (o.locked()) {
                    return;
                }
                if (e.target.closest && e.target.closest('.cc16-piece')) {
                    return;
                }
                if (armed) {
                    place(armed, t);
                }
            });
            t.addEventListener('keydown', function(e) {
                if ((e.key === 'Enter' || e.key === ' ') && e.target === t && armed) {
                    e.preventDefault();
                    place(armed, t);
                }
            });
        });
        return {
            where: where,
            place: place,
            unplace: unplace,
            arm: arm
        };
    };

    return {draggable: draggable, board: board};
});
