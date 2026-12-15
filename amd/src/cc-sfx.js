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
 * Small sound effects for knowledge check questions, made with Web Audio (no sound files).
 *
 * Sounds never play while the lesson narration is playing, are silenced by the learner's switch,
 * and can be switched off for a whole activity by the teacher.
 *
 * @module     mod_contentcreator/cc-sfx
 * @copyright  2026 LMS-Labs
 * @license    http://www.gnu.org/copyleft/gpl.html GNU GPL v3 or later
 */
define([], function() {
    'use strict';

    var ctx = null;
    var enabled = true;
    var narrating = function() {
        return false;
    };
    var lastHover = 0;
    var KEY = 'cc16sfx';

    try {
        enabled = window.localStorage.getItem(KEY) !== 'off';
    } catch (e) {
        enabled = true;
    }

    var audio = function() {
        if (!ctx) {
            var C = window.AudioContext || window.webkitAudioContext;
            if (!C) {
                return null;
            }
            ctx = new C();
        }
        if (ctx.state === 'suspended') {
            ctx.resume();
        }
        return ctx;
    };

    var tone = function(freq, start, dur, o) {
        var a = audio();
        if (!a) {
            return;
        }
        o = o || {};
        var t = a.currentTime + start;
        var osc = a.createOscillator();
        var g = a.createGain();
        osc.type = o.type || 'sine';
        osc.frequency.setValueAtTime(freq, t);
        if (o.glide) {
            osc.frequency.exponentialRampToValueAtTime(o.glide, t + dur);
        }
        g.gain.setValueAtTime(0.0001, t);
        g.gain.exponentialRampToValueAtTime(o.gain || 0.08, t + 0.008);
        g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
        osc.connect(g);
        g.connect(a.destination);
        osc.start(t);
        osc.stop(t + dur + 0.02);
    };

    var chord = function(notes, step, dur, type, gain) {
        notes.forEach(function(f, i) {
            tone(f, i * step, dur, {type: type || 'triangle', gain: gain || 0.08});
        });
    };

    var play = function(name) {
        if (!enabled || narrating()) {
            return;
        }
        try {
            switch (name) {
                case 'hover':
                    if (performance.now() - lastHover < 80) {
                        return;
                    }
                    lastHover = performance.now();
                    tone(2400, 0, 0.03, {gain: 0.02});
                    break;
                case 'select':
                    tone(880, 0, 0.07, {type: 'triangle', gain: 0.07, glide: 1100});
                    break;
                case 'pick':
                    tone(520, 0, 0.08, {gain: 0.07, glide: 780});
                    break;
                case 'drop':
                    tone(700, 0, 0.09, {type: 'triangle', gain: 0.08, glide: 420});
                    tone(1400, 0.02, 0.05, {gain: 0.025});
                    break;
                case 'correct':
                    chord([659, 880, 1318], 0.07, 0.35, 'triangle', 0.09);
                    break;
                case 'streak':
                    chord([880, 1108, 1318, 1760], 0.05, 0.25, 'triangle', 0.07);
                    break;
                case 'perfect':
                    chord([523, 659, 784, 1046, 1318, 1568], 0.09, 0.8, 'triangle', 0.09);
                    setTimeout(function() {
                        chord([1046, 1318, 1568, 2093], 0.06, 0.9, 'sine', 0.06);
                    }, 650);
                    break;
                case 'tick':
                    tone(1200, 0, 0.025, {gain: 0.04});
                    break;
                case 'partial':
                    chord([660, 784], 0.09, 0.16);
                    break;
                case 'wrong':
                    tone(330, 0, 0.18, {type: 'sine', gain: 0.09, glide: 220});
                    tone(247, 0.12, 0.22, {type: 'sine', gain: 0.07, glide: 196});
                    break;
                case 'next':
                    tone(600, 0, 0.06, {gain: 0.05, glide: 900});
                    break;
                case 'complete':
                    chord([523, 659, 784, 1046], 0.11, 0.6, 'triangle', 0.09);
                    break;
                default:
                    break;
            }
        } catch (e) {
            // A browser that cannot make the sound simply stays quiet.
            enabled = enabled && true;
        }
    };

    return {
        play: play,
        isOn: function() {
            return enabled;
        },
        set: function(on) {
            enabled = !!on;
            try {
                window.localStorage.setItem(KEY, on ? 'on' : 'off');
            } catch (e) {
                // Storage can be blocked; the choice then lasts for this page only.
                enabled = !!on;
            }
        },
        /** Supply a function that says whether lesson narration is playing, so sounds wait their turn. */
        narrating: function(fn) {
            narrating = fn;
        }
    };
});
