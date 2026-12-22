/**
 * The ChatGPT prompt file asks for slides only.
 *
 * v16.4.0. The file used to ask for a decision-point card carrying three quiz questions,
 * a three-term key-term deck and Do/Don't lists - the material the three built-in
 * activities (Quiz, Flip and Learn, Category Sort) were made from. Activities are now
 * written afterwards by the plugin's own AI, on the teacher's Knowledge checks page, so a
 * file that still described them asked ChatGPT for work nothing would use and told the
 * teacher about activities that no longer exist for a new course.
 *
 * This suite checks, on every route: no mention of the old activities is left in the file,
 * every stated card count agrees, and the API path's own prompt is untouched (the plugin
 * still writes a decision-point there). It also checks that a pasted slides-only reply
 * parses and switches the old activities off for the build.
 *
 * @package    mod_contentcreator
 * @copyright  2026 LMS-Labs
 * @license    http://www.gnu.org/copyleft/gpl.html GNU GPL v3 or later
 */

'use strict';

const fs = require('fs');
const path = require('path');
const vm = require('vm');

const SRC = path.join(__dirname, '..', '..', 'amd', 'src');

function loadAmd(file, deps) {
    let exported;
    const sandbox = {
        define: function(d, factory) { exported = factory.apply(null, deps); },
        window: {}, document: {}, console: {log: function() {}, warn: function() {}, error: function() {}},
        setTimeout: setTimeout, fetch: function() { return Promise.resolve(); }
    };
    vm.createContext(sandbox);
    vm.runInContext(fs.readFileSync(path.join(SRC, file), 'utf8'), sandbox, {filename: file});
    return exported;
}

const St = {createLogger: function() { return {log() {}, warn() {}, error() {}, debug() {}}; }};
const CardQuality = loadAmd('card-quality.js', []);
const Prompts = loadAmd('prompts.js', [{}, St, CardQuality]);
const Generator = loadAmd('generator.js', [Prompts, St, {}, {}]);
const generatorSrc = fs.readFileSync(path.join(SRC, 'generator.js'), 'utf8');

let fails = 0;
let checks = 0;
function ok(cond, msg) {
    checks++;
    if (!cond) { fails++; console.log('  FAIL  ' + msg); }
}

const ROUTES = ['vet', 'general', 'workplace', 'pd', 'policy', 'topicstext', 'university'];
const LEFTOVER = /decision-point|Flip and Learn|Category Sort|\bQuiz\b|activity block|Card 7|THREE QUESTIONS|schemaVersion|questions\[|seven-card|7-card/i;

console.log('prompt file is slides only');
ROUTES.forEach(function(mode) {
    const file = Prompts.buildChatGptPromptFile(mode, {mode: mode}, 'CTX', 'TOPICS');
    const left = file.split('\n').filter(function(l) { return LEFTOVER.test(l); });
    // goodItems / badItems are the summary slide's own Do and Don't lists on the numbered routes;
    // only Topics and Text used them for the Category Sort, so only there must they be gone.
    if (mode === 'topicstext') { left.push.apply(left, file.split('\n').filter(function(l) { return /goodItems|badItems/.test(l); })); }
    ok(left.length === 0, mode + ': no old activity wording left (' + left.length + ' line(s): ' + (left[0] || '').slice(0, 80) + ')');

    // Every "exactly N cards" in the file must say the same N.
    const counts = {};
    file.replace(/exactly (\d+) cards/g, function(m, n) { counts[n] = true; return m; });
    const distinct = Object.keys(counts);
    if (mode === 'topicstext') {
        ok(/between 6 and 10 cards/.test(file), mode + ': says six to ten cards, one per subtopic');
    } else {
        ok(distinct.length === 1, mode + ': one card count throughout (' + distinct.join(',') + ')');
        const before = Prompts.getCardCountForMode(mode);
        ok(distinct[0] === String(before - 1), mode + ': count is the old count less one (' + distinct[0] + ' vs ' + before + ')');
    }
    ok(/"cards"/.test(file) && /=== NEXT ===/.test(file), mode + ': still asks for the cards envelope and separators');
    ok(!/^\s*decision-point:\s*\d+-\d+ words/m.test(file), mode + ': no decision-point word range');

    // The card totals sentence must quote a range the remaining lines support.
    const rng = [];
    file.replace(/^ {2}[a-z0-9-]+:\s*(\d+)-(\d+) words\s*$/gm, function(m, a, b) { rng.push([+a, +b]); return m; });
    const q = file.match(/from about (\d+) to (\d+) words of visible/);
    if (rng.length && q) {
        ok(+q[1] === Math.min.apply(null, rng.map(function(r) { return r[0]; }))
            && +q[2] === Math.max.apply(null, rng.map(function(r) { return r[1]; })),
        mode + ': totals sentence matches the remaining cards');
    }
});

console.log('API path is unchanged');
ROUTES.forEach(function(mode) {
    const api = Prompts.getSystemPromptForMode(mode);
    ok(/decision-point/.test(api), mode + ': plugin\'s own prompt still has the decision-point');
});

console.log('pasted slides-only reply');
const six = JSON.stringify({subtopicLabel: 'A', cards: [
    {cardType: 'hook-scenario'}, {cardType: 'concept-explainer'}, {cardType: 'mental-model'},
    {cardType: 'applied-scenario'}, {cardType: 'mistakes'}, {cardType: 'competency-summary'}
]});
const blocks = Generator.parseChatGPTJSONBlocks(six + '\n=== NEXT ===\n' + six);
ok(blocks.length === 2 && blocks[0].length === 6, 'a six-card reply parses as two blocks of six');
ok(/_packHasDp/.test(generatorSrc) && /enabled: false/.test(generatorSrc),
    'generator switches the old activities off when the pasted pack has no decision-point');

console.log(fails ? ('FAIL  ' + fails + ' of ' + checks) : ('PASS  ' + checks + ' checks'));
process.exit(fails ? 1 : 0);
