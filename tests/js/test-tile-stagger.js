/* eslint-env node */
/**
 * v16.0.7: the tiles of a card come in one at a time as the narration reaches them.
 *
 * Run:  node tests/js/test-tile-stagger.js      (exit 0 = pass, 1 = fail)
 *
 * Lifts the REAL staggerTiles() out of player5.js by its source text and runs it on a fake
 * prose grid (jsdom + jQuery): one card whose second paragraph has four equal tiles, narrated
 * as segment 1 between 10 s and 30 s.
 *
 * @package    mod_contentcreator
 * @copyright  2026 LMS-Labs
 * @license    http://www.gnu.org/copyleft/gpl.html GNU GPL v3 or later
 */

'use strict';

const fs = require('fs');
const path = require('path');
let JSDOM;
let jqueryFactory;
try {
    JSDOM = require('jsdom').JSDOM;
    jqueryFactory = require('jquery');
} catch (error) {
    console.log('SKIP: jsdom/jquery not installed - runtime assertions not run');
}

const ROOT = path.resolve(__dirname, '..', '..');
const src = fs.readFileSync(path.join(ROOT, 'amd', 'src', 'player5.js'), 'utf8');

let failures = 0;
let checks = 0;
/**
 * @param {String} label
 * @param {Boolean} ok
 * @param {String} [detail]
 */
function check(label, ok, detail) {
    checks++;
    if (ok) { console.log('  ok   ' + label); return; }
    failures++;
    console.log('  FAIL ' + label + (detail ? '\n         ' + detail : ''));
}

const start = src.indexOf('staggerTiles: function(state, t, idx, all) {');
check('player5 defines staggerTiles', start > -1);
const end = src.indexOf('\n        },\n', start);
const body = src.slice(start + 'staggerTiles: '.length, end + '\n        }'.length);

if (JSDOM && jqueryFactory) {
    const dom = new JSDOM('<div id="g"><div data-prose-index="0">' +
        '<div class="cc5-prose-para" data-para-index="0">Lead</div>' +
        '<div class="cc5-prose-para cc16-ds-tiles" data-para-index="1">' +
        ['a', 'b', 'c', 'd'].map(function(c) {
            return '<div class="cc16-ds-tile">' + c.repeat(100) + '</div>';
        }).join('') + '</div></div></div>');
    const $ = jqueryFactory(dom.window);
    // eslint-disable-next-line no-new-func
    const staggerTiles = new Function('$', 'CC_STEP_SEL', 'return ' + body)($, '[data-prose-index]');

    const state = {
        $grid: $('#g'),
        segments: [{kind: 'para', cardIndex: 0, paraIndex: 0}, {kind: 'para', cardIndex: 0, paraIndex: 1}],
        bounds: [10, 30]
    };
    const shown = function(t, idx, all) {
        staggerTiles(state, t, idx, all);
        return dom.window.document.querySelectorAll('.cc16-ds-tile:not(.cc16-tile-wait)').length;
    };

    console.log('tile stagger');
    check('before the voice reaches the tiles: none shown', shown(5, 0, false) === 0);
    check('as the tile paragraph starts: first tile', shown(10, 1, false) === 1);
    check('quarter way: second tile', shown(15, 1, false) === 2);
    check('three quarters: all four', shown(25, 1, false) === 4);
    check('narration ended or failed: all shown', shown(0, 0, true) === 4);
    check('no timing known: all shown', (function() {
        state.bounds = null;
        return shown(0, 0, false) === 4;
    })());
}

console.log('\n' + (checks - failures) + '/' + checks + ' passed');
process.exit(failures ? 1 : 0);
