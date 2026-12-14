/* eslint-env node */
/**
 * v16.0.7: course time is the sum of the real narration, not a fixed formula.
 *
 * Run:  node tests/js/test-time-estimate.js      (exit 0 = pass, 1 = fail)
 *
 * Pins cc-time-estimate.js: measured clips first, then voiced words at 2.5 a second, then
 * reading words at 200 a minute, a 20-second floor per slide, 2 minutes per activity,
 * 45 seconds per knowledge-check question, and the rounding the learner sees. Also checks
 * player5 no longer carries the old formula.
 *
 * @package    mod_contentcreator
 * @copyright  2026 LMS-Labs
 * @license    http://www.gnu.org/copyleft/gpl.html GNU GPL v3 or later
 */

'use strict';

const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ROOT = path.resolve(__dirname, '..', '..');
const SRC = path.join(ROOT, 'amd', 'src');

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

let T = null;
vm.runInNewContext(fs.readFileSync(path.join(SRC, 'cc-time-estimate.js'), 'utf8'), {
    define: function(deps, factory) { T = factory(); }
});

const URL = 'https://site.example/pluginfile.php/12/mod_contentcreator/voiceovers/8/';
const words = function(n) { return new Array(n + 1).join('word ').trim(); };
const text = function(s) { return s.script || ''; };

console.log('cc-time-estimate');

// 1. A measured clip is used as is.
let e = T.estimate([{id: 't1', sections: [{id: 's1', voiceoverUrl: URL + 'voiceover_s1.ogg', script: words(500)}]}],
    {voiced: true, clips: {'voiceover_s1.ogg': 61.4}, text: text});
check('measured clip length is used, not the word count', Math.abs(e.seconds - 61.4) < 0.01, String(e.seconds));
check('topic marked as measured', e.topics[0].measured === true);

// 2. No measurement: voiced words at 2.5 a second.
e = T.estimate([{id: 't1', sections: [{id: 's1', voiceoverUrl: URL + 'voiceover_s1.ogg', script: words(150)}]}],
    {voiced: true, clips: {}, text: text});
check('unmeasured voiced slide = words / 2.5', Math.abs(e.seconds - 60) < 0.01, String(e.seconds));
check('topic marked as not measured', e.topics[0].measured === false);

// 3. No voiceover: reading at 200 words a minute.
e = T.estimate([{id: 't1', sections: [{id: 's1', script: words(400)}]}], {voiced: false, text: text});
check('no voiceover = words at 200 wpm', Math.abs(e.seconds - 120) < 0.01, String(e.seconds));

// 4. Floor of 20 seconds a slide.
e = T.estimate([{id: 't1', sections: [{id: 's1', script: words(3)}]}], {voiced: true, text: text});
check('a near-empty slide still counts 20 s', e.seconds === 20, String(e.seconds));

// 5. Per-card narration: every card measured, summed; one unmeasured card falls back to words.
const perCard = {id: 's1', script: words(250), cards: [
    {voiceoverUrl: URL + 'voiceover_s1_c0.ogg'}, {voiceoverUrl: URL + 'voiceover_s1_c1.ogg'}, {title: 'no clip'}]};
e = T.estimate([{id: 't1', sections: [perCard]}],
    {voiced: true, clips: {'voiceover_s1_c0.ogg': 30, 'voiceover_s1_c1.ogg': 25.5}, text: text});
check('per-card clips are summed', Math.abs(e.seconds - 55.5) < 0.01, String(e.seconds));
e = T.estimate([{id: 't1', sections: [perCard]}], {voiced: true, clips: {'voiceover_s1_c0.ogg': 30}, text: text});
check('one unmeasured card -> whole slide from words', Math.abs(e.seconds - 100) < 0.01, String(e.seconds));

// 6. Placeholder URLs never match a measurement.
check('pregenerated sentinel is not a stored file', T.fileOf('pregenerated') === '');
check('data: URL is not a stored file', T.fileOf('data:audio/ogg;base64,AAAA') === '');
check('file name read from URL with query', T.fileOf(URL + 'de-DE_voiceover_s1.ogg?time=1') === 'de-DE_voiceover_s1.ogg');

// 7. Activities, questions, final check.
e = T.estimate([
    {id: 't1', sections: [{id: 's1', script: words(150), activity: {activityType: 'mcq'}}, {id: 's2', script: words(150)}]},
    {id: 't2', sections: [{id: 's3', script: words(150)}]}
], {voiced: true, text: text, questions: function(id) { return id === 't1' ? 4 : 0; }, finalQuestions: 2});
check('activity adds 2 min, question 45 s, final check counted',
    Math.abs(e.seconds - (60 * 3 + 120 + 4 * 45 + 2 * 45)) < 0.01, String(e.seconds));
check('topic row counts slides incl. activity slide', e.topics[0].slides === 3 && e.topics[0].activities === 1);
check('topic row counts questions', e.topics[0].questions === 4);

// 7b. Per-section rows, and the v16 decision-point card counts as the activity.
e = T.estimate([{id: 't1', sections: [
    {id: 's1', script: words(150), cards: [{cardType: 'tiles'}, {cardType: 'decision-point'}]},
    {id: 's2', script: words(300)}]}], {voiced: true, text: text});
check('section rows carry their own time (decision point = +2 min)',
    e.topics[0].sections.length === 2 && Math.abs(e.topics[0].sections[0].seconds - 180) < 0.01 &&
    e.topics[0].sections[0].activity === true && Math.abs(e.topics[0].sections[1].seconds - 120) < 0.01,
    JSON.stringify(e.topics[0].sections));

// 8. Time left skips finished slides.
e = T.estimate([{id: 't1', sections: [{id: 's1', script: words(150), activity: {activityType: 'mcq'}}, {id: 's2', script: words(150)}]}],
    {voiced: true, text: text, isDone: function(id) { return id === 's1_learning' || id === 's1_activity'; }});
check('time left = unfinished slides only', Math.abs(e.left - 60) < 0.01 && Math.abs(e.seconds - 240) < 0.01,
    e.left + ' / ' + e.seconds);

// 9. Narration speed.
e = T.estimate([{id: 't1', sections: [{id: 's1', script: words(300)}]}], {voiced: true, text: text, speed: 1.5});
check('1.5x narration shortens voiced time', Math.abs(e.seconds - 80) < 0.01, String(e.seconds));

// 10. Rounding.
check('topic rounds to nearest minute', T.minutes(7 * 60 + 29) === 7 && T.minutes(7 * 60 + 31) === 8);
check('total rounds to the minute, like time left', T.minutes(63 * 60 + 20, true) === 63 && T.minutes(63 * 60 + 40) === 64);
check('never 0 minutes', T.minutes(5) === 1);

// 11. The old formula is gone from player5.
const p5 = fs.readFileSync(path.join(SRC, 'player5.js'), 'utf8');
check('player5 no longer uses the fixed 20-min-a-slide formula', p5.indexOf('ccTotalLearning * 1200') === -1);
check('player5 uses CcTime for the course time', /CcTime\.minutes\(ccTime\.seconds, true\)/.test(p5));

console.log('\n' + (checks - failures) + '/' + checks + ' passed');
process.exit(failures ? 1 : 0);
